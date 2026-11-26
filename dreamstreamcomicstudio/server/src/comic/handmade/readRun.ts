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
import { pageEnds, solveOrder, type JoinScores, type OrderPage } from '../../../../shared/comic/handmade/order.js';
import { quoteHandmadeRead } from '../../../../shared/comic/handmade/readQuote.js';
import { hash16, nameIdOf, READ_LEASE_MS, READ_PARALLEL, readKeyOf, storyPhotos } from '../../../../shared/comic/handmade/reading.js';
import { buildSource, isTheEnd, pageTextsOf, sourceHashOf, sourceScript, wordsOf, wordsToCheck } from '../../../../shared/comic/handmade/source.js';
import type { BookName, HandmadeBook, HandmadeOrderItem, PageRead } from '../../../../shared/comic/handmade/types.js';
import { STRIP_LINES_MAX, type SpendEstimate } from '../../../../shared/comic/models.js';
import { logger } from '../../lib/logger.js';
import { costFormatter, costViewFor, governCard, governDollars } from '../costText.js';
import { billedLlm, newTextSpendTracker, recordTextSpend, spendIsByok, type RunActionOptions, type StartedAction } from '../jobs.js';
import { screenBookText, takeAppealSlot } from '../safety/index.js';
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

const normTitle = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** The book's photos in the order the writing says, with suspected gaps, after the cover; other photos keep their places at the end. */
const storyOrderItems = (book: HandmadeBook, solved: string[], gaps: number[], unread: string[]): HandmadeOrderItem[] => {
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
  for (const id of unread) items.push({ photoId: id });
  const placed = new Set(items.flatMap((it) => ('photoId' in it ? [it.photoId] : [])));
  for (const it of book.order) if ('photoId' in it && !placed.has(it.photoId)) items.push({ photoId: it.photoId });
  return items;
};

// ── Read ─────────────────────────────────────────────────────────────────────

export async function runHandmadeRead(ctx: StudioContext, action: ReadAction, opts: RunActionOptions): Promise<StartedAction> {
  const book = ctx.session.doc.handmade;
  const route = resolveTextRoute('vision', ctx.keys);
  if (!book || !route) {
    const text = say(ctx, opts, handmadeReadUnavailable(ctx) ?? 'This comic has no handmade book to read.', 'warn');
    return finished({ status: 'blocked', message: text, code: book ? 'NO_TEXT_KEY' : 'NOT_FOUND' });
  }
  if (reading.has(ctx.session) || (book.status === 'reading' && (book.read?.leaseUntil ?? 0) > Date.now())) {
    return finished({ status: 'blocked', message: 'Your book is being read right now. The words appear as each page is read.', code: 'CONFLICT' });
  }
  const model = readModelOf(route.model);
  const byok = route.key.byok;
  const fmt = costFormatter(costViewFor(opts.caps ?? ctx.caps));
  const photoIds = photoIdsOf(action.photoIds);
  const quote = quoteHandmadeRead(book, { byok, model, photoIds });
  if (!quote.pageIds.length && !quote.cover && !quote.work.orderPages) {
    if (quote.waiting.length) return finished({ status: 'blocked', message: `Waiting for ${plural(quote.waiting.length, 'photo')} to be straightened first.`, code: 'NOT_READY' });
    return finished({ status: 'nothing', message: 'Every page is read already. Nothing was spent.', nextSteps: [] });
  }

  const runAt = Date.now();
  const prior = book.status === 'reading' || book.status === 'interrupted' ? 'collecting' : book.status;
  const lease = () => ({ startedAt: runAt, leaseUntil: Date.now() + READ_LEASE_MS, model });
  ctx.session.commit([{ op: 'handmade_status', status: 'reading', read: lease() }], { origin: 'job', label: 'Read the book' });
  // Captured now: a Stop pressed during this read stays pressed even if a later request resets the session abort.
  const signal = ctx.session.abort.signal;
  reading.set(ctx.session, true);
  const tracker = newTextSpendTracker();
  const llm = billedLlm(ctx, { stage: 'read', operation: 'comic.handmade.read', tracker });
  const call = { llm, model, signal };
  const total = quote.pageIds.length;
  const counts = { pages: 0, failed: 0, unreadable: 0, cover: 0, strips: 0, agreed: 0, gaps: 0, orderCall: 0, attempted: 0 };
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
        try {
          if (!photo || !flat) throw new StudioError('NOT_READY', 'The cover is not straight yet.', { status: 409 });
          const dataUrl = await ctx.assets.loadDataUrl(flat.path);
          const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
          const pixels = await flatPixels(bytes).catch(() => undefined);
          const cover = await readCover(call, { dataUrl, w: flat.w ?? 1536, h: flat.h ?? 2048 }, { salt: ctx.projectId, photoId: photo.id, key: readKeyOf(photo, model), ...(pixels ? { pixels } : {}) });
          ctx.session.commit([{ op: 'handmade_cover_read', cover }], { origin: 'job' });
          counts.cover = 1;
          end(true);
        } catch (err) {
          end(false);
          if (isBilling(err)) billingStop = true;
          else if (!isCancel(err)) logger.warn('comic_handmade_cover_read_failed', { projectId: ctx.projectId, code: (err as StudioError)?.code });
        }
        renew();
      }

      // 2. The story pages, three at a time; each lands as its own op.
      let k = 0;
      await pool(
        quote.pageIds,
        READ_PARALLEL,
        async (id) => {
          if (halted()) return;
          const photo = photoById(ctx.session.doc.handmade, id);
          const flat = currentFlat(photo);
          if (!photo || !flat) return;
          counts.attempted += 1;
          k += 1;
          const end = activity(ctx, `Reading page ${k} of ${total}`);
          const key = readKeyOf(photo, model);
          try {
            const dataUrl = await ctx.assets.loadDataUrl(flat.path);
            const r = await readPage(call, { dataUrl, w: flat.w ?? 1536, h: flat.h ?? 2048 });
            for (const n of r.names) names.set(nameIdOf(n), names.get(nameIdOf(n)) ?? n);
            const read: PageRead = { ...r.read, key, model };
            ctx.session.commit([{ op: 'handmade_page_read', photoId: id, read }], { origin: 'job' });
            if (read.status === 'ready') counts.pages += 1;
            else counts.unreadable += 1;
            end(true);
          } catch (err) {
            end(false);
            if (isCancel(err)) return;
            if (isBilling(err)) {
              billingStop = true;
              return;
            }
            counts.failed += 1;
            // Not charged (billedLlm released the hold): the tile asks for a retake or another try.
            const failed: PageRead = { key, model, status: 'failed', kind: 'story', startsMid: false, endsMid: false, lines: [], why: 'error' };
            ctx.session.commit([{ op: 'handmade_page_read', photoId: id, read: failed }], { origin: 'job' });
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

      // 4. The story order from the writing (the cover first, a missing page marked).
      if (!halted() && quote.work.orderPages > 1) {
        const now = ctx.session.doc.handmade!;
        const coverTitle = now.cover?.title?.text ? normTitle(now.cover.title.text) : '';
        const story = storyPhotos(now);
        const read = story.filter((p) => p.read?.status === 'ready');
        const unread = story.filter((p) => p.read?.status !== 'ready').map((p) => p.id);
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
        const solved = solveOrder(pages, scores);
        counts.gaps = solved.gaps.length;
        const known = new Map((now.names ?? []).map((n) => [n.id, n.name]));
        for (const [id, name] of names) if (!known.has(id)) known.set(id, name);
        const bookNames: BookName[] = [...known].map(([id, name]) => ({ id, name }));
        ctx.session.commit([{ op: 'handmade_story', order: storyOrderItems(now, solved.order, solved.gaps, unread), joins: solved.joins, names: bookNames }], { origin: 'job', label: 'Put the pages in order' });
      } else if (names.size) {
        const now = ctx.session.doc.handmade!;
        const known = new Map((now.names ?? []).map((n) => [n.id, n.name]));
        for (const [id, name] of names) if (!known.has(id)) known.set(id, name);
        ctx.session.commit([{ op: 'handmade_story', order: now.order, names: [...known].map(([id, name]) => ({ id, name })) }], { origin: 'job' });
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
      recordTextSpend(ctx, tracker, 'read', photoIds ? (total === 1 ? 'Read a page again' : `Read ${plural(total, 'page')} again`) : `Read the book (${plural(total + (quote.cover ? 1 : 0), 'photo')})`);
      // The book in words: what was read, what to check, what it cost (worded for this person).
      const toCheck = now ? wordsToCheck(now).length : 0;
      const parts = [
        counts.pages ? `Read ${plural(counts.pages, 'page')}${counts.cover ? ' and the cover' : ''}` : counts.cover ? 'Read the cover' : '',
        counts.failed + counts.unreadable ? `${plural(counts.failed + counts.unreadable, 'page')} couldn't be read (not charged when the reading failed)` : '',
        counts.gaps ? (counts.gaps === 1 ? 'a page may be missing' : `${counts.gaps} pages may be missing`) : '',
        toCheck ? `${plural(toCheck, 'word')} to check` : ''
      ].filter(Boolean);
      const cost = tracker.calls ? ` (${fmt.approx(tracker.usd)})` : '';
      const stopped = signal.aborted ? ' Stopped: the pages already read are kept.' : billingStop ? ' Stopped: there was no more credit for reading.' : '';
      if (parts.length || stopped) say(ctx, opts, `${parts.join('; ') || 'Nothing was read'}${cost}.${stopped}`, counts.failed || billingStop ? 'warn' : 'success', runAt);
      // Counts and milliseconds only: never a word of the story.
      logger.info('comic_handmade_read', {
        projectId: ctx.projectId,
        byok,
        ms: Date.now() - started,
        pages: counts.pages,
        cover: counts.cover,
        failed: counts.failed,
        unreadable: counts.unreadable,
        strips: counts.strips,
        agreed: counts.agreed,
        orderCall: counts.orderCall,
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

// ── Confirm ──────────────────────────────────────────────────────────────────

/** Story pages in windows of up to four (the check's unit), each with its page numbers. */
const pageWindows = (pages: { page: number; text: string }[]): { text: string; pages: number[] }[] => {
  const out: { text: string; pages: number[] }[] = [];
  for (let i = 0; i < pages.length; i += 4) {
    const group = pages.slice(i, i + 4).filter((p) => p.text.trim());
    if (group.length) out.push({ text: group.map((p) => p.text).join('\n\n'), pages: group.map((p) => p.page) });
  }
  return out;
};

const pagesWords = (pages: number[]) => (pages.length === 1 ? `page ${pages[0]}` : `pages ${pages.slice(0, -1).join(', ')} and ${pages[pages.length - 1]}`);

export async function runHandmadeConfirm(ctx: StudioContext, action: ConfirmAction, opts: RunActionOptions): Promise<StartedAction> {
  const doc = ctx.session.doc;
  const book = doc.handmade;
  if (!book) return finished({ status: 'blocked', message: 'This comic has no handmade book.', code: 'NOT_FOUND' });
  if (book.status === 'reading' || reading.has(ctx.session)) return finished({ status: 'blocked', message: 'Your book is still being read. Its words can be confirmed once every page is in.', code: 'CONFLICT' });
  const src = buildSource(book);
  if (!src.words) throw new StudioError('NOT_READY', 'There are no words to use yet. Read the book first.', { status: 409 });
  const hash = sourceHashOf(src);
  const rating = ctx.rating ?? effectiveRating(doc, (opts.caps ?? ctx.caps ?? DEFAULT_CAPS).ratingCeiling).rating;
  const second = action.secondLook === true;
  const pages = pageTextsOf(book);
  let windows = pageWindows(pages);
  if (second) {
    // The appeal: only the pages the check stopped, each on its own, looked at by another model.
    if (!book.check || book.check.hash !== hash) throw new StudioError('CONFLICT', 'The words changed since the check. Confirm them again first.', { status: 409, retryable: true });
    if (!takeAppealSlot(ctx)) throw new StudioError('RATE_LIMIT', "You've asked for 5 second looks today. Try again tomorrow, or change those words now.", { status: 429 });
    windows = pages.filter((p) => book.check!.blockedPages.includes(p.page) && p.text.trim()).map((p) => ({ text: p.text, pages: [p.page] }));
  }
  const started = Date.now();
  const end = activity(ctx, second ? 'Asking for a second look' : 'Checking the words');
  const screened = await screenBookText(ctx, windows.map((w) => w.text), rating, { second });
  end(!screened.blocked.length);
  const blockedPages = [...new Set(screened.blocked.flatMap((i) => windows[i]?.pages ?? []))].sort((a, b) => a - b);
  logger.info('comic_handmade_confirm', { projectId: ctx.projectId, windows: windows.length, blocked: screened.blocked.length, unchecked: screened.unchecked, second, words: src.words, ms: Date.now() - started });
  if (blockedPages.length) {
    ctx.session.commit([{ op: 'handmade_status', status: book.status === 'confirmed' ? 'confirmed' : 'review', check: { blockedPages, at: Date.now(), hash, ...(second ? { second: true as const } : {}) } }], { origin: 'job', label: 'Check the words' });
    const message = second
      ? `The second look agrees: some words on ${pagesWords(blockedPages)} can't be made into a comic here. Change those words and confirm again.`
      : `Some words on ${pagesWords(blockedPages)} can't be made into a comic here. Change those words, or ask for a second look.`;
    return finished({ status: 'blocked', message, code: 'CONTENT_POLICY' });
  }

  const title = (src.title || book.cover?.title?.text || '').trim().slice(0, 120);
  const ops: DocOp[] = [{ op: 'source', patch: { script: sourceScript(src), updatedAt: Date.now() } }];
  const brief: Record<string, string> = {};
  if (title && (!doc.brief.title || doc.brief.title === 'Untitled comic')) brief.title = title;
  if (!doc.brief.audience) brief.audience = 'kids';
  if (Object.keys(brief).length) ops.push({ op: 'brief', patch: brief });
  if (!doc.book.titlePage) ops.push({ op: 'book', patch: { titlePage: true } });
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
