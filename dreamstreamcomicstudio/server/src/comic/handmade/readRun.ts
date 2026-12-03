// The Read and Confirm steps of a handmade book on the server (actions/handmade.ts registers them).
//
// Read: a small text step the family asks for directly. The quote is shared/comic/handmade/readQuote.ts, the same
// function the Read button prices with, and jobs.ts runFeatureAction gates it like every feature spend. The run reads
// the cover, then the story pages three at a time (comicTextCapacity runs them), committing one op per page the moment
// it is read, so the words type in on every device. Then a second look at uncertain lines, then the order from the
// writing. Each call goes through billedLlm (reserve, settle to the provider's actuals): a page the provider failed to
// read costs nothing, a Stop keeps the finished pages and starts nothing new. A lease (renewed with every page) lets a
// restart say "interrupted"; a resume reads only pages whose key changed, so nothing is paid for twice.
//
// Confirm: free. The words as the family checked them become the comic's source (doc.source.script, scenes apart with
// "* * *"), its title and title page, and a name-free description of the cover; the platform text check runs first,
// page by page, and what it stops is said with the page's number and an appeal (a second look on another model).

import { newId, type Msg } from '../../../../shared/comic/doc.js';
import type { DocOp, StudioAction } from '../../../../shared/comic/ops.js';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { effectiveRating } from '../../../../shared/comic/safety.js';
import { currentFlat, handmadeCoverAlt, photoById } from '../../../../shared/comic/handmade/book.js';
import { maskInBackground } from './flatten.js';
import { pageEnds, solveOrder, type JoinScores, type OrderPage } from '../../../../shared/comic/handmade/order.js';
import { quoteHandmadeRead } from '../../../../shared/comic/handmade/readQuote.js';
import { familyOrdered, hash16, isPicturePage, nameIdOf, READ_LEASE_MS, READ_PARALLEL, readKeyOf, storyPhotos } from '../../../../shared/comic/handmade/reading.js';
import { buildSource, isTheEnd, normTitle, pageTextsOf, sourceHashOf, sourceScript, wordsOf, wordsToCheck } from '../../../../shared/comic/handmade/source.js';
import type { BookName, CoverRead, HandmadeBook, HandmadeOrderItem, PageRead } from '../../../../shared/comic/handmade/types.js';
import { STRIP_LINES_MAX, type SpendEstimate } from '../../../../shared/comic/models.js';
import { logger } from '../../lib/logger.js';
import { costFormatter, costViewFor, governCard, governDollars } from '../costText.js';
import { billedLlm, holdPendingSpend, newTextSpendTracker, recordTextSpend, spendIsByok, type RunActionOptions, type StartedAction, type TextSpendTracker } from '../jobs.js';
import { commitAdaptNotes, screenBookText, secondLookBookText } from '../safety/index.js';
import { blockedCopy, pagesWords } from '../../../../shared/comic/handmade/copy.js';
import { resolveTextRoute } from '../textModels.js';
import { StudioError, type StudioContext } from '../types.js';
import { flatPixels, needsSecondLook, readCover, readOrder, readPage, readStrips, stripImage, withSecondLook } from './read.js';

type ReadAction = Extract<StudioAction, { type: 'handmade_read' }>;
type ConfirmAction = Extract<StudioAction, { type: 'handmade_confirm' }>;

const finished = (outcome: StartedAction['outcome']): StartedAction => ({ outcome, done: Promise.resolve() });
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Reads running now, per session: a double tap or a second device never reads (or pays) twice. */
const reading = new WeakMap<object, true>();
/** True while this session reads its book (tests, the director's honesty). */
export const handmadeReadRunning = (ctx: Pick<StudioContext, 'session'>): boolean => reading.has(ctx.session);

/** The reading model's id as keys and readings name it (an OpenRouter id; Gemini direct drops the prefix). */
export const readModelOf = (model: string): string => (model.includes('/') ? model : `google/${model}`);

const photoIdsOf = (raw: unknown): string[] | undefined => {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length > 24 || !raw.every((x) => typeof x === 'string' && SAFE_ID.test(x))) throw new StudioError('BAD_REQUEST', 'Which pages?', { status: 400 });
  return raw.length ? [...new Set(raw as string[])] : undefined;
};

/** Why the book cannot be read at all (checked before any quote or gate), or null. */
export const handmadeReadUnavailable = (ctx: StudioContext): string | null => {
  if (!ctx.session.doc.handmade) return 'This comic has no handmade book to read.';
  if (!resolveTextRoute('vision', ctx.keys)) return 'Reading the book needs an AI key: connect a Gemini or OpenRouter key in Settings → API keys.';
  return null;
};

/** The read as the server prices it (the same function as the Read button, with the route's own model and key). */
export async function estimateHandmadeReadAction(ctx: StudioContext, action: ReadAction): Promise<SpendEstimate> {
  const book = ctx.session.doc.handmade;
  if (!book) throw new StudioError('BAD_REQUEST', 'This comic has no handmade book to read.', { status: 400 });
  const route = resolveTextRoute('vision', ctx.keys);
  return quoteHandmadeRead(book, { byok: route?.key.byok ?? spendIsByok(ctx.keys), ...(route ? { model: readModelOf(route.model) } : {}), photoIds: photoIdsOf(action.photoIds) }).estimate;
}

/** A small pool: at most `limit` at once, in order; nothing new starts once `halted`. */
async function pool<T>(items: T[], limit: number, fn: (item: T, i: number) => Promise<void>, halted: () => boolean): Promise<void> {
  let next = 0;
  const lanes = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (next < items.length && !halted()) {
      const i = next;
      next += 1;
      await fn(items[i], i);
    }
  });
  await Promise.all(lanes);
}

const activity = (ctx: StudioContext, label: string) => {
  const id = newId('act');
  ctx.session.emit({ type: 'activity', id, label, phase: 'start', cost: 'text' });
  return (ok: boolean) => ctx.session.emit({ type: 'activity', id, label, phase: 'end', ok, cost: 'text' });
};

const isCancel = (err: unknown) => err instanceof StudioError && err.code === 'CANCELLED';
const isBilling = (err: unknown) => err instanceof StudioError && err.code === 'BILLING_DENIED';

/** A reply in the conversation (a notice for the director's message, or a new assistant message for a tap). */
const say = (ctx: StudioContext, opts: RunActionOptions, text: string, tone: 'info' | 'warn' | 'success', runAt?: number) => {
  const view = costViewFor(opts.caps ?? ctx.caps);
  const words = governDollars(text, view);
  const card = governCard({ type: 'notice', id: newId('card'), tone, text: words }, view);
  if (opts.collectCard) {
    opts.collectCard(card);
    return words;
  }
  const msg: Msg = { id: newId('msg'), role: 'assistant', text: words, at: Date.now(), cards: [card], ...(runAt ? { runAt } : {}) };
  ctx.session.commit([{ op: 'message', msg }], { origin: 'job' });
  return words;
};

// ── Order ────────────────────────────────────────────────────────────────────

const keyOfItem = (it: HandmadeOrderItem) => ('photoId' in it ? it.photoId : `gap:${it.gapId}`);
const sameOrder = (a: HandmadeOrderItem[], b: HandmadeOrderItem[]) => a.length === b.length && a.every((it, i) => keyOfItem(it) === keyOfItem(b[i]));

/**
 * The book's photos in the order the writing says, with suspected gaps, after the cover. Pages the order could not be
 * found for (not read, failed, a picture page with no words) keep their places: each goes straight after the page it
 * followed before. Other photos keep their places at the end.
 */
const storyOrderItems = (book: HandmadeBook, solved: string[], gaps: number[], keep: string[]): HandmadeOrderItem[] => {
  const was = new Map(book.order.filter((it): it is { gapId: string; state: 'suspected' | 'dismissed' | 'continue' } => 'gapId' in it).map((g) => [g.gapId, g.state]));
  const items: HandmadeOrderItem[] = [];
  if (book.coverPhotoId) items.push({ photoId: book.coverPhotoId });
  solved.forEach((id, k) => {
    items.push({ photoId: id });
    if (gaps.includes(k)) {
      const gapId = `g_${hash16(`${id}>${solved[k + 1] ?? ''}`).slice(0, 12)}`;
      // The family's answer to the same gap stands.
      items.push({ gapId, state: was.get(gapId) ?? 'suspected' });
    }
  });
  const kept = new Set(keep);
  for (const id of book.order.flatMap((it) => ('photoId' in it && kept.has(it.photoId) ? [it.photoId] : []))) {
    const at = book.order.findIndex((it) => 'photoId' in it && it.photoId === id);
    // The nearest page before it that is placed already.
    let after = -1;
    for (let j = at - 1; j >= 0 && after < 0; j -= 1) {
      const it = book.order[j];
      if ('photoId' in it) after = items.findIndex((x) => 'photoId' in x && x.photoId === it.photoId);
    }
    const to = after >= 0 ? after + 1 : book.coverPhotoId ? 1 : 0;
    items.splice(Math.min(to, items.length), 0, { photoId: id });
  }
  const placed = new Set(items.flatMap((it) => ('photoId' in it ? [it.photoId] : [])));
  for (const it of book.order) if ('photoId' in it && !placed.has(it.photoId)) items.push({ photoId: it.photoId });
  return items;
};

const mergedNames = (book: HandmadeBook, found: Map<string, string>): BookName[] => {
  const known = new Map((book.names ?? []).map((n) => [n.id, n.name]));
  for (const [id, name] of found) if (!known.has(id)) known.set(id, name);
  return [...known].map(([id, name]) => ({ id, name }));
};

// ── Read ─────────────────────────────────────────────────────────────────────

const FAILED_COVER = (key: string, model: string, photoId: string, prev?: CoverRead): CoverRead => ({
  ...(prev && prev.photoId === photoId ? prev : { figures: [], objects: [] }),
  key,
  model,
  photoId,
  failed: true
});

const addInto = (into: TextSpendTracker, from: TextSpendTracker) => {
  if (!from.calls) return;
  into.usd = Math.round((into.usd + from.usd) * 1e4) / 1e4;
  into.calls += from.calls;
  into.byok = from.byok;
  into.estimated = into.estimated || from.estimated;
  into.model = from.model ?? into.model;
};

export async function runHandmadeRead(ctx: StudioContext, action: ReadAction, opts: RunActionOptions): Promise<StartedAction> {
  const book = ctx.session.doc.handmade;
  const route = resolveTextRoute('vision', ctx.keys);
  if (!book || !route) {
    const text = say(ctx, opts, handmadeReadUnavailable(ctx) ?? 'This comic has no handmade book to read.', 'warn');
    return finished({ status: 'blocked', message: text, code: book ? 'NO_TEXT_KEY' : 'NOT_FOUND' });
  }
  // Thrown, so a tap hears it (a UI tap's outcome message is not shown).
  if (reading.has(ctx.session) || (book.status === 'reading' && (book.read?.leaseUntil ?? 0) > Date.now())) {
    throw new StudioError('CONFLICT', 'Your book is being read right now. The words appear as each page is read.', { status: 409, retryable: true });
  }
  const model = readModelOf(route.model);
  const byok = route.key.byok;
  const fmt = costFormatter(costViewFor(opts.caps ?? ctx.caps));
  const photoIds = photoIdsOf(action.photoIds);
  const quote = quoteHandmadeRead(book, { byok, model, photoIds });
  if (!quote.pageIds.length && !quote.cover && !quote.work.orderPages) {
    if (quote.waiting.length) throw new StudioError('NOT_READY', `Waiting for ${plural(quote.waiting.length, 'photo')} to be straightened first.`, { status: 409, retryable: true });
    return finished({ status: 'nothing', message: 'Every page is read already. Nothing was spent.', nextSteps: [] });
  }

  const runAt = Date.now();
  const prior = book.status === 'reading' || book.status === 'interrupted' ? 'collecting' : book.status;
  const readingIds = [...quote.pageIds, ...(quote.cover && book.coverPhotoId ? [book.coverPhotoId] : [])];
  const lease = () => ({ startedAt: runAt, leaseUntil: Date.now() + READ_LEASE_MS, model, ...(readingIds.length ? { photoIds: readingIds } : {}) });
  ctx.session.commit([{ op: 'handmade_status', status: 'reading', read: lease() }], { origin: 'job', label: 'Read the book' });
  // Captured now: a Stop pressed during this read stays pressed even if a later request resets the session abort.
  const signal = ctx.session.abort.signal;
  reading.set(ctx.session, true);
  // The quote counts as spend under way until the read's one spend entry lands: other spends are gated against it.
  const release = holdPendingSpend(ctx.session, quote.estimate.usd);
  const tracker = newTextSpendTracker();
  const callWith = (t: TextSpendTracker) => ({ llm: billedLlm(ctx, { stage: 'read', operation: 'comic.handmade.read', tracker: t }), model, signal });
  const call = callWith(tracker);
  const total = quote.pageIds.length;
  const counts = { pages: 0, pictures: 0, failedFree: 0, failedCharged: 0, unreadable: 0, cover: 0, coverFailed: 0, strips: 0, agreed: 0, gaps: 0, orderCall: 0, kept: 0 };
  let billingStop = false;
  const halted = () => signal.aborted || billingStop;
  const started = Date.now();

  const renew = () => {
    if (ctx.session.doc.handmade?.status === 'reading') ctx.session.commit([{ op: 'handmade_status', status: 'reading', read: lease() }], { origin: 'job' });
  };

  const work = (async () => {
    const names = new Map<string, string>();
    try {
      // 1. The cover first: its title tells the title page apart.
      if (quote.cover && book.coverPhotoId && !halted()) {
        const end = activity(ctx, 'Reading the cover');
        const photo = photoById(ctx.session.doc.handmade, book.coverPhotoId);
        const flat = currentFlat(photo);
        const key = photo ? readKeyOf(photo, model) : '';
        try {
          if (!photo || !flat) throw new StudioError('NOT_READY', 'The cover is not straight yet.', { status: 409 });
          const dataUrl = await ctx.assets.loadDataUrl(flat.path);
          const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
          const pixels = await flatPixels(bytes).catch(() => undefined);
          const known = (ctx.session.doc.handmade?.names ?? []).map((n) => n.name);
          const cover = await readCover(call, { dataUrl, w: flat.w ?? 1536, h: flat.h ?? 2048 }, { salt: ctx.projectId, photoId: photo.id, key, names: known, ...(pixels ? { pixels } : {}) });
          ctx.session.commit([{ op: 'handmade_cover_read', cover }], { origin: 'job' });
          counts.cover = 1;
          end(true);
          // The by-line's box is known now: the shared copy of the cover hides the name (free, while the pages read).
          if (cover.byline) void ctx.track(maskInBackground(ctx, 'read'));
        } catch (err) {
          end(false);
          if (isBilling(err)) billingStop = true;
          else if (!isCancel(err)) {
            logger.warn('comic_handmade_cover_read_failed', { projectId: ctx.projectId, code: (err as StudioError)?.code });
            // The cover tile says so and offers to read it again (nothing found is stored as found).
            if (photo && key) {
              counts.coverFailed = 1;
              ctx.session.commit([{ op: 'handmade_cover_read', cover: FAILED_COVER(key, model, photo.id, ctx.session.doc.handmade?.cover) }], { origin: 'job' });
            }
          }
        }
        renew();
      }

      // 2. The story pages, three at a time; each lands as its own op, and each is metered on its own (what a page that
      //    could not be read cost is known exactly).
      let k = 0;
      await pool(
        quote.pageIds,
        READ_PARALLEL,
        async (id) => {
          if (halted()) return;
          const photo = photoById(ctx.session.doc.handmade, id);
          const flat = currentFlat(photo);
          if (!photo || !flat) return;
          k += 1;
          const end = activity(ctx, `Reading page ${k} of ${total}`);
          const key = readKeyOf(photo, model);
          const own = newTextSpendTracker();
          try {
            const dataUrl = await ctx.assets.loadDataUrl(flat.path);
            const r = await readPage(callWith(own), { dataUrl, w: flat.w ?? 1536, h: flat.h ?? 2048 });
            for (const n of r.names) names.set(nameIdOf(n), names.get(nameIdOf(n)) ?? n);
            const read: PageRead = { ...r.read, key, model };
            ctx.session.commit([{ op: 'handmade_page_read', photoId: id, read }], { origin: 'job' });
            if (read.status !== 'ready') counts.unreadable += 1;
            else if (isPicturePage(read)) counts.pictures += 1;
            else counts.pages += 1;
            end(true);
          } catch (err) {
            end(false);
            if (isCancel(err)) return;
            if (isBilling(err)) {
              billingStop = true;
              return;
            }
            // A provider error releases its hold (not charged); an answer that could not be used, or a timeout, still
            // counts for the model's time, and the summary says which.
            if (own.usd > 0) counts.failedCharged += 1;
            else counts.failedFree += 1;
            const failed: PageRead = { key, model, status: 'failed', kind: 'story', startsMid: false, endsMid: false, lines: [], why: 'error' };
            ctx.session.commit([{ op: 'handmade_page_read', photoId: id, read: failed }], { origin: 'job' });
          } finally {
            addInto(tracker, own);
          }
          renew();
        },
        halted
      );

      // 3. A second look at uncertain lines, all in one strip.
      if (!halted() && quote.pageIds.length) {
        const now = ctx.session.doc.handmade!;
        const picks: { photoId: string; lineId: string; flatPath: string; box: [number, number, number, number] }[] = [];
        for (const p of storyPhotos(now)) {
          if (!quote.pageIds.includes(p.id) || p.read?.status !== 'ready') continue;
          const flat = currentFlat(p);
          if (!flat) continue;
          for (const l of p.read.lines) if (picks.length < STRIP_LINES_MAX && needsSecondLook(l)) picks.push({ photoId: p.id, lineId: l.id, flatPath: flat.path, box: l.box });
        }
        if (picks.length) {
          const end = activity(ctx, `Looking again at ${plural(picks.length, 'unclear line')}`);
          try {
            const flats = new Map<string, Buffer>();
            for (const pk of picks) {
              if (flats.has(pk.flatPath)) continue;
              const url = await ctx.assets.loadDataUrl(pk.flatPath);
              flats.set(pk.flatPath, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
            }
            const img = await stripImage(picks.map((pk) => ({ flat: flats.get(pk.flatPath)!, box: pk.box })));
            const seconds = await readStrips(call, img, picks.length);
            counts.strips = picks.length;
            const byPhoto = new Map<string, Map<string, string | null>>();
            picks.forEach((pk, i) => {
              if (!byPhoto.has(pk.photoId)) byPhoto.set(pk.photoId, new Map());
              byPhoto.get(pk.photoId)!.set(pk.lineId, seconds[i] ?? null);
            });
            const ops: DocOp[] = [];
            for (const [photoId, lines] of byPhoto) {
              const read = photoById(ctx.session.doc.handmade, photoId)?.read;
              if (!read || read.status !== 'ready') continue;
              // A line the family touched meanwhile is theirs.
              const next = read.lines.map((l) => (lines.has(l.id) && !l.edited && !l.checked ? withSecondLook(l, lines.get(l.id) ?? null) : l));
              counts.agreed += next.filter((l, i) => l.agree && !read.lines[i].agree).length;
              ops.push({ op: 'handmade_page_read', photoId, read: { ...read, lines: next } });
            }
            if (ops.length) ctx.session.commit(ops, { origin: 'job' });
            end(true);
          } catch (err) {
            end(false);
            if (isBilling(err)) billingStop = true;
            else if (!isCancel(err)) logger.warn('comic_handmade_strip_read_failed', { projectId: ctx.projectId, code: (err as StudioError)?.code, lines: picks.length });
          }
        }
      }

      // 4. The story order from the writing (the cover first, a missing page marked). An order the family set is final:
      //    it is never solved again, and new pages stay where they are.
      const familyNow = () => familyOrdered(ctx.session.doc.handmade!);
      if (!halted() && quote.work.orderPages > 1 && !familyNow()) {
        const now = ctx.session.doc.handmade!;
        const coverTitle = now.cover?.title?.text ? normTitle(now.cover.title.text) : '';
        const story = storyPhotos(now);
        // Pages with words take part; the rest (not read, failed, a picture page) keep their places.
        const read = story.filter((p) => p.read?.status === 'ready' && !(isPicturePage(p.read) && p.read.kind === 'drawing'));
        const keep = story.filter((p) => !read.includes(p)).map((p) => p.id);
        const pages: OrderPage[] = read.map((p) => {
          const lines = p.read!.lines;
          const text = lines.filter((l) => l.kind === 'text' || l.kind === 'the_end').map((l) => l.text);
          const words = wordsOf(text.join(' '));
          const last = [...lines].reverse().find((l) => l.kind !== 'break');
          return {
            photoId: p.id,
            ...(p.captureRank !== undefined ? { captureRank: p.captureRank } : {}),
            ...(p.read!.pageNumberSeen ? { pageNumberSeen: p.read!.pageNumberSeen } : {}),
            startsMid: p.read!.startsMid,
            endsMid: p.read!.endsMid,
            repeatsTitle: lines.some((l) => l.kind === 'title') || (!!coverTitle && !!lines[0] && normTitle(lines[0].text) === coverTitle),
            blank: p.read!.kind === 'blank' || words.length < 3,
            endsBook: !!last && (last.kind === 'the_end' || isTheEnd(last.text)),
            ...(p.recipe.half && p.captureRank !== undefined ? { spread: { key: `r${p.captureRank}`, half: p.recipe.half } } : {})
          };
        });
        let scores: JoinScores | null = null;
        if (pages.length > 1 && !pages.every((p) => p.pageNumberSeen)) {
          const end = activity(ctx, 'Putting the pages in order');
          try {
            scores = await readOrder(
              call,
              pages.map((p) => {
                const ph = read.find((x) => x.id === p.photoId)!;
                const ends = pageEnds(wordsOf(ph.read!.lines.filter((l) => l.kind !== 'break').map((l) => l.text).join(' ')));
                return { photoId: p.photoId, ...ends };
              })
            );
            counts.orderCall = 1;
            end(true);
          } catch (err) {
            end(false);
            if (isBilling(err)) billingStop = true;
            // The call failed: the capture order stands (reversed when the cues say so).
          }
        }
        const latest = ctx.session.doc.handmade!;
        // The family moved a page (or answered a gap) while the order was being read: theirs stands.
        if (!sameOrder(latest.order, now.order) || familyNow()) {
          counts.kept = 1;
          if (names.size) ctx.session.commit([{ op: 'handmade_story', order: latest.order, names: mergedNames(latest, names) }], { origin: 'job' });
        } else {
          const solved = solveOrder(pages, scores);
          counts.gaps = solved.gaps.length;
          ctx.session.commit(
            [{ op: 'handmade_story', order: storyOrderItems(now, solved.order, solved.gaps, keep), joins: solved.joins, names: mergedNames(now, names), solved: solved.order }],
            { origin: 'job', label: 'Put the pages in order' }
          );
        }
      } else if (names.size) {
        const now = ctx.session.doc.handmade!;
        counts.kept = familyOrdered(now) ? 1 : 0;
        ctx.session.commit([{ op: 'handmade_story', order: now.order, names: mergedNames(now, names) }], { origin: 'job' });
      }
    } catch (err) {
      logger.error('comic_handmade_read_failed', { projectId: ctx.projectId, code: (err as StudioError)?.code });
    } finally {
      reading.delete(ctx.session);
      const now = ctx.session.doc.handmade;
      if (now) {
        // Pages this read never got to (a Stop, no more credit): "Pick up where it stopped" reads only those.
        const left = quote.pageIds.filter((id) => {
          const p = photoById(now, id);
          return !!p && (!p.read || p.read.key !== readKeyOf(p, model));
        }).length;
        const anyRead = storyPhotos(now).some((p) => p.read?.status === 'ready');
        const status = halted() && left > 0 ? 'interrupted' : anyRead ? 'review' : prior;
        ctx.session.commit([{ op: 'handmade_status', status, read: null }], { origin: 'job' });
      }
      release();
      recordTextSpend(ctx, tracker, 'read', photoIds ? (total === 1 ? 'Read a page again' : `Read ${plural(total, 'page')} again`) : `Read the book (${plural(total + (quote.cover ? 1 : 0), 'photo')})`);
      const summary = summaryOf(now, counts, { cost: tracker.calls ? fmt.approx(tracker.usd) : '', stopped: signal.aborted ? 'user' : billingStop ? 'billing' : null });
      if (summary) say(ctx, opts, summary.text, summary.tone, runAt);
      // Counts and milliseconds only: never a word of the story.
      logger.info('comic_handmade_read', {
        projectId: ctx.projectId,
        byok,
        ms: Date.now() - started,
        pages: counts.pages,
        pictures: counts.pictures,
        cover: counts.cover,
        coverFailed: counts.coverFailed,
        failed: counts.failedFree + counts.failedCharged,
        failedCharged: counts.failedCharged,
        unreadable: counts.unreadable,
        strips: counts.strips,
        agreed: counts.agreed,
        orderCall: counts.orderCall,
        orderKept: counts.kept,
        gaps: counts.gaps,
        calls: tracker.calls,
        stoppedBy: signal.aborted ? 'user' : billingStop ? 'billing' : null
      });
    }
  })();
  const done = ctx.track(work).then(
    () => undefined,
    () => undefined
  );
  const what = [total ? plural(total, 'page') : '', quote.cover ? 'the cover' : ''].filter(Boolean).join(' and ') || 'the order';
  return { outcome: { status: 'started', message: governDollars(`Reading ${what} (${fmt.approx(quote.estimate.usd)}).`, costViewFor(opts.caps ?? ctx.caps)), estimate: quote.estimate }, done };
}

type ReadCounts = { pages: number; pictures: number; failedFree: number; failedCharged: number; unreadable: number; cover: number; coverFailed: number; gaps: number };

/** The read in words: what was read, what could not be, what to check, what it cost (worded for this person later). */
const summaryOf = (book: HandmadeBook | undefined, c: ReadCounts, o: { cost: string; stopped: 'user' | 'billing' | null }): { text: string; tone: 'warn' | 'success' } | null => {
  const toCheck = book ? wordsToCheck(book).length : 0;
  const failed = c.failedFree + c.failedCharged;
  const parts = [
    c.pages ? `Read ${plural(c.pages, 'page')}${c.cover ? ' and the cover' : ''}` : c.cover ? 'Read the cover' : '',
    c.pictures ? `${plural(c.pictures, 'picture page')} with no words` : '',
    c.coverFailed ? "I couldn't read the cover" : '',
    c.unreadable ? `${plural(c.unreadable, 'page')} too blurry or dark to read` : '',
    failed
      ? `${plural(failed, 'page')} couldn't be read${c.failedCharged ? ` (the reading model's time on ${c.failedCharged === failed ? (failed === 1 ? 'it' : 'them') : c.failedCharged === 1 ? 'one of them' : `${c.failedCharged} of them`} still counts)` : ' (not charged)'}`
      : '',
    c.gaps ? (c.gaps === 1 ? 'a page may be missing' : `${c.gaps} pages may be missing`) : '',
    toCheck ? `${plural(toCheck, 'word')} to check` : ''
  ].filter(Boolean);
  const stopped = o.stopped === 'user' ? ' Stopped: the pages already read are kept.' : o.stopped === 'billing' ? ' Stopped: there was no more credit for reading.' : '';
  if (!parts.length && !stopped) return null;
  const text = `${parts.join('; ') || 'Nothing was read'}${o.cost ? ` (${o.cost})` : ''}.${stopped}`;
  return { text, tone: failed || c.coverFailed || c.unreadable || o.stopped === 'billing' ? 'warn' : 'success' };
};

// ── Confirm ──────────────────────────────────────────────────────────────────

interface ConfirmWindow {
  text: string;
  /** Story pages from 1; 0 is the title. */
  pages: number[];
}

/** Story pages in windows of up to four (the check's unit), each with its page numbers; the title is its own window. */
const pageWindows = (pages: { page: number; text: string }[], title: string): ConfirmWindow[] => {
  const out: ConfirmWindow[] = title ? [{ text: title, pages: [0] }] : [];
  for (let i = 0; i < pages.length; i += 4) {
    const group = pages.slice(i, i + 4).filter((p) => p.text.trim());
    if (group.length) out.push({ text: group.map((p) => p.text).join('\n\n'), pages: group.map((p) => p.page) });
  }
  return out;
};

const sortedPages = (pages: Iterable<number>) => [...new Set(pages)].sort((a, b) => a - b);

export async function runHandmadeConfirm(ctx: StudioContext, action: ConfirmAction, opts: RunActionOptions): Promise<StartedAction> {
  const doc = ctx.session.doc;
  const book = doc.handmade;
  if (!book) return finished({ status: 'blocked', message: 'This comic has no handmade book.', code: 'NOT_FOUND' });
  // Thrown, so a tap hears it (a UI tap's outcome message is not shown).
  if (book.status === 'reading' || reading.has(ctx.session)) throw new StudioError('CONFLICT', 'Your book is still being read. Its words can be confirmed once every page is in.', { status: 409, retryable: true });
  const src = buildSource(book);
  if (!src.words) throw new StudioError('NOT_READY', 'There are no words to use yet. Read the book first.', { status: 409 });
  const hash = sourceHashOf(src);
  const rating = ctx.rating ?? effectiveRating(doc, (opts.caps ?? ctx.caps ?? DEFAULT_CAPS).ratingCeiling).rating;
  const second = action.secondLook === true;
  // The title the comic will carry: the family's title line, else the cover's (unless they chose to leave it out). It is
  // checked like every other word before it goes on the brief and the cover.
  const title = (src.title || (action.noTitle === true ? '' : book.cover?.title?.text) || '').trim().slice(0, 120);
  const pages = pageTextsOf(book);
  let windows = pageWindows(pages, title);
  const prior = book.check && book.check.hash === hash ? book.check : null;
  if (second) {
    // The appeal: only the windows the check stopped that a second look can clear, each page on its own, on another model.
    if (!prior) throw new StudioError('CONFLICT', 'The words changed since the check. Confirm them again first.', { status: 409, retryable: true });
    const open = prior.blockedPages.filter((n) => !(prior.finalPages ?? []).includes(n));
    if (!open.length) throw new StudioError('CONFLICT', 'A second look cannot change this. Change those words and confirm again.', { status: 409 });
    windows = [...(open.includes(0) && title ? [{ text: title, pages: [0] }] : []), ...pages.filter((p) => open.includes(p.page) && p.text.trim()).map((p) => ({ text: p.text, pages: [p.page] }))];
  }
  const started = Date.now();
  const end = activity(ctx, second ? 'Asking for a second look' : 'Checking the words');
  const asked = windows.map((w) => ({ text: w.text, where: w.pages[0] === 0 ? 'the title' : pagesWords(w.pages) }));
  let screened: Awaited<ReturnType<typeof screenBookText>>;
  try {
    screened = second ? await secondLookBookText(ctx, asked, rating) : await screenBookText(ctx, asked, rating);
  } catch (err) {
    end(false);
    throw err;
  }
  end(!screened.blocked.length);
  const pagesAt = (idx: number[]) => idx.flatMap((i) => windows[i]?.pages ?? []);
  // After a second look the final pages stay stopped as they were; the rest are what it says now.
  const blockedPages = sortedPages([...(second && prior ? prior.finalPages ?? [] : []), ...pagesAt(screened.blocked)]);
  const finalPages = sortedPages([...(second && prior ? prior.finalPages ?? [] : []), ...pagesAt(screened.final)]);
  logger.info('comic_handmade_confirm', { projectId: ctx.projectId, windows: windows.length, blocked: screened.blocked.length, unchecked: screened.unchecked, second, words: src.words, ms: Date.now() - started });
  if (blockedPages.length) {
    // A second look that could not look at every page leaves the rest open to another try.
    const agreed = second && !screened.unchecked;
    const check = { blockedPages, ...(finalPages.length ? { finalPages } : {}), at: Date.now(), hash, ...(agreed ? { second: true as const } : {}) };
    ctx.session.commit([{ op: 'handmade_status', status: book.status === 'confirmed' ? 'confirmed' : 'review', check }], { origin: 'job', label: 'Check the words' });
    return finished({ status: 'blocked', message: blockedCopy({ pages: blockedPages, second: agreed, final: finalPages }), code: 'CONTENT_POLICY' });
  }

  // Over-rating scenes the writer adapts within the rating (neutral locators, as a pasted script gets).
  if (screened.adaptNotes.length) commitAdaptNotes(ctx, sourceScript(src), screened.adaptNotes, screened.categories);
  const ops: DocOp[] = [{ op: 'source', patch: { script: sourceScript(src), updatedAt: Date.now() } }];
  const brief: Record<string, string> = {};
  if (title && (!doc.brief.title || doc.brief.title === 'Untitled comic')) brief.title = title;
  if (!doc.brief.audience) brief.audience = 'kids';
  if (Object.keys(brief).length) ops.push({ op: 'brief', patch: brief });
  if (title && !doc.book.titlePage) ops.push({ op: 'book', patch: { titlePage: true } });
  const readerAlt = handmadeCoverAlt(book, ctx.projectId);
  const cover: Record<string, string> = {};
  if (title && doc.cover.title !== title) cover.title = title;
  if (doc.cover.readerAlt !== readerAlt) cover.readerAlt = readerAlt;
  if (Object.keys(cover).length) ops.push({ op: 'cover', patch: cover });
  ops.push({ op: 'handmade_status', status: 'confirmed', confirmed: { at: Date.now(), words: src.words, hash }, check: null });
  ctx.session.commit(ops, { origin: opts.origin ?? 'user', label: 'These are the words' });
  const message = `These are the words: ${plural(src.words, 'word')}${src.scenes.length > 1 ? ` in ${plural(src.scenes.length, 'part')}` : ''}${title ? `, under the title “${title}”` : ''}.`;
  return finished({ status: 'done', message });
}
