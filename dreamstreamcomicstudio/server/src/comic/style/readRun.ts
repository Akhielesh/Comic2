// The style read on the server (style-from-drawings.md § What I learned from your drawings; actions/style.ts registers
// it as read_style). A small paid text step the member asks for directly ("Read my drawings · ≈X", which states its
// cost) or approves as the first row of a plan of work (workPlan.ts). The quote is shared priceBook.ts estimateStyleRead,
// the one price function the card, the plan row and the Director's draft quote with; jobs.ts runFeatureAction gates it
// like every feature spend (the balance check always runs).
//
// The run: the drawings are measured first when the set changed ($0, measure.ts), the profile goes to 'reading' with a
// 2-minute lease (renewed before the call; a restart marks an expired read 'failed', session.ts recoveryOps), the quote
// is held as spend under way, and one vision call (read.ts) goes through billedLlm (reserve, settle to actuals). The
// result lands on the live profile as one server op (style_profile): status 'read' for the set it read ('stale' when the
// set moved meanwhile), with the person's own corrections carried per axis. A provider failure leaves the profile
// 'failed' and costs nothing; an answer with nothing usable in words leaves it 'failed' too, and its one call (never a
// second: no repair round, so never more than the quote) counts and is said so. A Stop or no more credit puts it back as
// it was. The same drawings again, or some of them (one style picked, a drawing left out), cost nothing: the profile
// says 'read' for them, so nothing is called (owner decision 8).
//
// The run's end (what it learned and the Look card, or why not) is always its own assistant message: a read the
// Director started outlives the turn that started it, so it posts after that turn's reply (jobs.ts afterDirectorTurn).
//
// Published art (the read says so) is used as inspiration only (owner decision 10): the strength is set to 'inspired',
// and the sanitizer refuses 'exact' while the profile says so.
//
// Privacy: logs carry counts and enums only, never a trait, a word of the drawings or a path.

import { newId, type Card, type ComicDoc, type Msg, type StyleProfile, type StyleTrait } from '../../../../shared/comic/doc.js';
import type { DocOp, StudioAction } from '../../../../shared/comic/ops.js';
import type { SpendEstimate } from '../../../../shared/comic/models.js';
import { quoteStyleReadOf, styleReadCurrent } from '../../../../shared/comic/style/readQuote.js';
import { styleSamplesOn } from '../../../../shared/comic/capabilities.js';
import { handSamplesOf, profileKeyOf } from '../../../../shared/comic/style/sampleSet.js';
import { lookName, profileStatus, readSamplesOf } from '../../../../shared/comic/style/traits.js';
import { plainCopy } from '../../../../shared/comic/voice.js';
import { logger } from '../../lib/logger.js';
import { costFormatter, costViewFor, governCard, governDollars } from '../costText.js';
import { readModelOf } from '../handmade/readRun.js';
import { afterDirectorTurn, billedLlm, holdPendingSpend, newTextSpendTracker, recordTextSpend, spendIsByok, type RunActionOptions, type StartedAction } from '../jobs.js';
import { resolveTextRoute } from '../textModels.js';
import { StudioError, type StudioContext } from '../types.js';
import { voiceFor } from '../voice.js';
import { measureStyleSamples } from './measure.js';
import { readImageOf, readStyle, type ReadImage, type StyleReading } from './read.js';

type ReadStyleAction = Extract<StudioAction, { type: 'read_style' }>;

/** How long a read holds the profile before a restart may call it failed (renewed before the model call). */
export const STYLE_READ_LEASE_MS = 2 * 60_000;

const finished = (outcome: StartedAction['outcome']): StartedAction => ({ outcome, done: Promise.resolve() });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const drawingsWord = (n: number) => (n === 1 ? 'your drawing' : `your ${n} drawings`);

/** Reads running now, per session: a double tap or a second device never reads (or pays) twice. */
const reading = new WeakMap<object, true>();
/** True while this session reads its drawings (tests, the Director's honesty). */
export const styleReadRunning = (ctx: Pick<StudioContext, 'session'>): boolean => reading.has(ctx.session);

/** The set as it is now has a read (the same drawings again cost nothing): shared/comic/style/readQuote.ts. */
export { styleReadCurrent };

/** Why the drawings cannot be read at all (checked before any quote, gate or spend), or null. */
export const styleReadUnavailable = (ctx: Pick<StudioContext, 'session' | 'caps' | 'keys'>): string | null => {
  const doc = ctx.session.doc;
  if (!styleSamplesOn(ctx.caps)) return 'Learning the style from your drawings isn’t available yet.';
  if (doc.handmade) return 'A handmade book is drawn from its own pages; its look is set on the bench.';
  if (!handSamplesOf(doc).length) return 'Add a drawing to Style first: I learn the look from your drawings.';
  if (doc.style.lead !== 'samples') return 'Let your drawings lead the look first (Style → Your drawings), then I can learn from them.';
  if (!resolveTextRoute('vision', ctx.keys)) return 'Learning from your drawings needs an AI key: connect a Gemini or OpenRouter key in Settings → API keys.';
  return null;
};

/**
 * Drawings in Style and no look chosen yet (no preset, spec, name or drawn looks): a draft lets the drawings lead
 * (directorDraft.ts), so it never picks a preset over them. Only drawings count: a reference photo (RefAsset.photo, the
 * upload check's verdict) is not the person's hand, so photos alone never lead or get read. Flag checks are the caller's.
 */
export const drawingsWouldLead = (doc: Pick<ComicDoc, 'style' | 'handmade'>): boolean => {
  const s = doc.style;
  return !doc.handmade && s.lead !== 'samples' && !s.spec?.trim() && !s.name?.trim() && !s.presetId && !s.options.length && handSamplesOf(doc).some((r) => r.photo !== true);
};

/**
 * The read as the server prices it: the one price function (shared readQuote.ts quoteStyleReadOf, over estimateStyleRead)
 * on the drawings the read would send, with the reading route's own model and key. $0 when the set as it is now is read
 * already. The Look card quotes the same function with the default reading model, so a price that grew asks again.
 */
export const quoteStyleRead = (ctx: Pick<StudioContext, 'session' | 'keys'>, doc: ComicDoc = ctx.session.doc): SpendEstimate => {
  const route = resolveTextRoute('vision', ctx.keys);
  return quoteStyleReadOf(doc, { byok: route?.key.byok ?? spendIsByok(ctx.keys), ...(route ? { model: readModelOf(route.model) } : {}) });
};

/**
 * The read a "Draft it for me" runs before its writer, priced: the drawings lead (or will, drawingsWouldLead), the set as
 * it is now has no read, and a reading model is there. Null when no read would run (or it would cost nothing). The draft's
 * planning quote (routes/comic.ts draftPlanQuote) adds it, so the price stated is the price run.
 */
export const draftStyleRead = (ctx: Pick<StudioContext, 'session' | 'caps' | 'keys'>, doc: ComicDoc = ctx.session.doc): SpendEstimate | null => {
  if (!styleSamplesOn(ctx.caps) || doc.handmade) return null;
  if (doc.style.lead !== 'samples' && !drawingsWouldLead(doc)) return null;
  if (!handSamplesOf(doc).length || styleReadCurrent(doc) || doc.style.profile?.status === 'reading') return null;
  if (!resolveTextRoute('vision', ctx.keys)) return null;
  const quote = quoteStyleRead(ctx, doc);
  return quote.usd > 0 ? quote : null;
};

/** The direct ask's estimate (jobs.ts runFeatureAction gates against it). */
export async function estimateStyleReadAction(ctx: StudioContext, _action: ReadStyleAction): Promise<SpendEstimate> {
  return quoteStyleRead(ctx);
}

const activity = (ctx: StudioContext, label: string) => {
  const id = newId('act');
  ctx.session.emit({ type: 'activity', id, label, phase: 'start', cost: 'text' });
  return (ok: boolean) => ctx.session.emit({ type: 'activity', id, label, phase: 'end', ok, cost: 'text' });
};

const isCode = (err: unknown, code: string) => err instanceof StudioError && err.code === code;

const wordsAndCards = (ctx: StudioContext, opts: RunActionOptions, text: string, tone: 'info' | 'warn' | 'success', extra: Card[]): { words: string; cards: Card[] } => {
  const view = costViewFor(opts.caps ?? ctx.caps);
  const words = governDollars(plainCopy(text, voiceFor(ctx, ctx.session.doc)), view);
  return { words, cards: [governCard({ type: 'notice', id: newId('card'), tone, text: words }, view), ...extra] };
};

const postMessage = (ctx: StudioContext, words: string, cards: Card[], runAt?: number) => {
  const msg: Msg = { id: newId('msg'), role: 'assistant', text: words, at: Date.now(), cards, ...(runAt ? { runAt } : {}) };
  ctx.session.commit([{ op: 'message', msg }], { origin: 'job' });
};

/** The start's own answer (why it cannot run): into the director's message while its turn collects, else a new message. */
const say = (ctx: StudioContext, opts: RunActionOptions, text: string, tone: 'info' | 'warn' | 'success'): string => {
  const { words, cards } = wordsAndCards(ctx, opts, text, tone, []);
  if (opts.collectCard) for (const c of cards) opts.collectCard(c);
  else postMessage(ctx, words, cards);
  return words;
};

/**
 * The run's answer once it is under way (what it learned and the Look card under the words, or why not): always a new
 * assistant message. A Director turn that started the read has copied its cards by then, so it posts after that turn's
 * reply; a tap, a plan row or a draft (which holds the session's lock itself) posts at once.
 */
const sayLate = async (ctx: StudioContext, opts: RunActionOptions, text: string, tone: 'info' | 'warn' | 'success', extra: Card[], runAt: number): Promise<void> => {
  const { words, cards } = wordsAndCards(ctx, opts, text, tone, extra);
  const post = () => postMessage(ctx, words, cards, runAt);
  if (opts.collectCard) await afterDirectorTurn(ctx.session, post);
  else post();
};

/** The profile with its status as it reads without a read under way (a Stop or no credit puts it back). */
const settledProfile = (p: StyleProfile): StyleProfile => {
  const { leaseUntil: _lease, ...rest } = p;
  const status = profileStatus({ ...rest, status: 'measured' });
  return { ...rest, status: status ?? 'measured' };
};

const commitProfile = (ctx: StudioContext, profile: StyleProfile, label?: string) =>
  ctx.session.commit([{ op: 'style_profile', fps: [], profile }], { origin: 'job', ...(label ? { label } : {}) });

/**
 * The read on the live profile: its read fields replaced, its status 'read' for the set it read ('stale' when the set
 * moved meanwhile), the lease and "Looks right" cleared (new words to check). The person's own words ("Say it your way")
 * and struck traits carry to the same axis; the Look's own name stays.
 */
export const withReading = (live: StyleProfile, r: StyleReading, o: { key: string; paths: readonly string[]; at: number; model: string }): StyleProfile => {
  const old = new Map((live.traits ?? []).map((t) => [t.axis, t]));
  const traits = r.traits.map((t): StyleTrait => {
    const was = old.get(t.axis);
    return { ...t, ...(was?.custom ? { custom: was.custom } : {}), ...(was?.off ? { off: true as const } : {}) };
  });
  const { leaseUntil: _l, confirmedAt: _c, groups: _g, published: _p, notDrawings: _n, summary: _s, figures: _f, ...rest } = live;
  const covered = live.key === o.key || (live.samples.length > 0 && live.samples.every((p) => o.paths.includes(p)) && profileKeyOf(live.samples.map((path) => ({ path }))) === live.key);
  return {
    ...rest,
    status: covered ? 'read' : 'stale',
    readKey: o.key,
    readPaths: [...o.paths],
    readAt: o.at,
    readModel: o.model,
    medium: r.medium,
    finish: r.finish,
    colour: r.colour,
    traits,
    never: r.never,
    ...(r.summary ? { summary: r.summary } : {}),
    ...(r.groups ? { groups: r.groups } : {}),
    ...(r.published ? { published: true as const } : {}),
    ...(r.notDrawings ? { notDrawings: r.notDrawings } : {}),
    ...(r.figures?.length ? { figures: r.figures } : {})
  };
};

/** What the read found, in one line ("Marker & crayon, a naive finish: 6 things to check"). */
const learnedWords = (p: StyleProfile, n: number, cost: string): string => {
  const head = `I studied ${drawingsWord(n)}${cost ? ` (${cost})` : ''}: ${lookName(p)}${p.finish ? `, a ${p.finish} finish` : ''}.`;
  const rows = (p.traits ?? []).length;
  const parts = [head, rows ? `Here is what I learned, in ${plural(rows, 'line')} you can change.` : 'I couldn’t put the details into words this time.'];
  if (p.published) parts.push('These look like published art, so I’ll use them as inspiration only.');
  else if (p.groups && p.groups.length > 1) parts.push('They look like two styles: pick the one that should lead.');
  if (p.notDrawings?.length) parts.push(p.notDrawings.length === 1 ? 'One picture looks like a photo or writing, not a drawing.' : `${p.notDrawings.length} pictures look like photos or writing, not drawings.`);
  return parts.join(' ');
};

export async function runStyleRead(ctx: StudioContext, _action: ReadStyleAction, opts: RunActionOptions): Promise<StartedAction> {
  const why = styleReadUnavailable(ctx);
  const route = resolveTextRoute('vision', ctx.keys);
  if (why || !route) {
    const text = say(ctx, opts, why ?? 'Learning from your drawings needs an AI key.', 'warn');
    return finished({ status: 'blocked', message: text, code: why && route ? 'NOT_AVAILABLE' : 'NO_TEXT_KEY' });
  }
  const start = ctx.session.doc.style.profile;
  // Thrown, so a tap hears it (a UI tap's outcome message is not shown).
  if (reading.has(ctx.session) || (start?.status === 'reading' && (start.leaseUntil ?? 0) > Date.now())) {
    throw new StudioError('CONFLICT', 'I’m looking at your drawings right now. What I learn appears in a moment.', { status: 409, retryable: true });
  }
  // The same drawings again: nothing is called, nothing is spent.
  if (styleReadCurrent(ctx.session.doc)) {
    return finished({ status: 'nothing', message: 'I learned from these drawings already. Nothing was spent.', nextSteps: [] });
  }
  reading.set(ctx.session, true);
  const runAt = opts.runAt ?? Date.now();
  const model = readModelOf(route.model);
  const byok = route.key.byok;
  const fmt = costFormatter(costViewFor(opts.caps ?? ctx.caps));
  // Captured now: a Stop pressed during this read stays pressed even if a later request resets the session abort. A step
  // of a plan of work reads under the plan's own Stop (RunActionOptions.signal).
  const signal = opts.signal ?? ctx.session.abort.signal;
  const quote = quoteStyleRead(ctx);
  const release = holdPendingSpend(ctx.session, quote.usd);
  const tracker = newTextSpendTracker();
  const started = Date.now();
  const samples = readSamplesOf(ctx.session.doc);
  const readPaths = handSamplesOf(ctx.session.doc).map((r) => r.path);
  const key = profileKeyOf(readPaths.map((path) => ({ path })));
  const counts = { sent: 0, unreadable: 0, traits: 0, dropped: 0, attempts: 0 };
  let ended: 'read' | 'failed' | 'stopped' | 'billing' | 'nothing' = 'nothing';
  const lease = () => {
    const live = ctx.session.doc.style.profile;
    if (live) commitProfile(ctx, { ...live, status: 'reading', leaseUntil: Date.now() + STYLE_READ_LEASE_MS });
  };

  const work = (async () => {
    const end = activity(ctx, 'Looking at your drawings');
    try {
      // The measured profile first ($0): the read lands on it, and its numbers go in as hints.
      if (ctx.session.doc.style.profile?.key !== key) await measureStyleSamples(ctx);
      if (!ctx.session.doc.style.profile) {
        ended = 'failed';
        end(false);
        return;
      }
      lease();
      const images: { image: ReadImage; ref: (typeof samples)[number] }[] = [];
      for (const ref of samples) {
        if (signal.aborted) break;
        const image = await ctx.assets
          .loadDataUrl(ref.path)
          .then(readImageOf)
          .catch(() => null);
        if (image) images.push({ image, ref });
        else counts.unreadable += 1;
      }
      if (signal.aborted) throw new StudioError('CANCELLED', 'Stopped.', { status: 499 });
      if (!images.length) {
        ended = 'failed';
        end(false);
        return;
      }
      counts.sent = images.length;
      lease();
      const llm = billedLlm(ctx, { stage: 'style_read', operation: 'comic.style.read', tracker });
      const { reading: found, attempts } = await readStyle({ llm, model, signal }, images, ctx.session.doc.style.profile);
      counts.attempts = attempts;
      counts.traits = found.traits.length;
      counts.dropped = found.dropped;
      const live = ctx.session.doc.style.profile;
      // Nothing usable in words (every line dropped; one call, no repair round): the measured words stay, and the
      // notice says the call counted.
      if (!live || !found.traits.length) {
        ended = 'failed';
        end(false);
        return;
      }
      const next = withReading(live, found, { key, paths: readPaths, at: Date.now(), model: tracker.model ?? model });
      const ops: DocOp[] = [{ op: 'style_profile', fps: [], profile: next }];
      // Published art is inspiration only (owner decision 10).
      if (next.published && ctx.session.doc.style.lead === 'samples' && ctx.session.doc.style.strength !== 'inspired') ops.push({ op: 'style_lead', lead: 'samples', strength: 'inspired' });
      ctx.session.commit(ops, { origin: 'job', label: 'Learn the style from your drawings' });
      ended = 'read';
      end(true);
    } catch (err) {
      end(false);
      if (isCode(err, 'CANCELLED') || signal.aborted) ended = 'stopped';
      else if (isCode(err, 'BILLING_DENIED')) ended = 'billing';
      else {
        ended = 'failed';
        logger.warn('comic_style_read_failed', { projectId: ctx.projectId, code: (err as StudioError)?.code ?? 'error' });
      }
    } finally {
      reading.delete(ctx.session);
      release();
      const live = ctx.session.doc.style.profile;
      // A failed read says so on the card ("Read again"); a Stop or no credit puts the profile back as it was.
      if (live && live.status === 'reading') {
        commitProfile(ctx, ended === 'failed' ? { ...settledProfile(live), status: 'failed' } : settledProfile(live));
      }
      recordTextSpend(ctx, tracker, 'style_read', counts.sent === 1 ? 'Learn the style from your drawing' : `Learn the style from your ${counts.sent} drawings`);
      const cost = tracker.calls ? fmt.approx(tracker.usd) : '';
      const now = ctx.session.doc.style.profile;
      // Logged before posting: a post that waits for a Director turn's reply must not hold the log back.
      const outcome = ended;
      // Counts and enums only: never a trait, a word of the drawings or a path.
      logger.info('comic_style_read', {
        projectId: ctx.projectId,
        byok,
        ms: Date.now() - started,
        outcome: ended,
        samples: samples.length,
        sent: counts.sent,
        unreadable: counts.unreadable,
        traits: counts.traits,
        dropped: counts.dropped,
        attempts: counts.attempts,
        calls: tracker.calls,
        published: ended === 'read' && !!ctx.session.doc.style.profile?.published,
        groups: ended === 'read' ? (ctx.session.doc.style.profile?.groups?.length ?? 0) : 0
      });
      if (outcome === 'read' && now) {
        await sayLate(ctx, opts, learnedWords(now, counts.sent, cost), 'success', [{ type: 'look', id: newId('card') }], runAt);
      } else if (outcome === 'failed' && counts.sent) {
        const charged = tracker.usd > 0;
        await sayLate(
          ctx,
          opts,
          `I measured your lines and colours, but couldn’t put the details into words just now${charged ? ` (the reading model’s time still counts: ${cost})` : ' (not charged)'}. Read again for the details.`,
          'warn',
          [],
          runAt
        );
      } else if (outcome === 'failed') {
        await sayLate(ctx, opts, 'I couldn’t open your drawings to study them. Nothing was spent.', 'warn', [], runAt);
      } else if (outcome === 'billing') {
        await sayLate(ctx, opts, 'Stopped: there was no more credit for studying your drawings. Nothing was learned this time.', 'warn', [], runAt);
      } else if (outcome === 'stopped') {
        await sayLate(ctx, opts, `Stopped before I finished looking at your drawings${cost ? ` (${cost})` : '. Nothing was spent'}.`, 'info', [], runAt);
      }
    }
  })();
  const done = ctx.track(work).then(
    () => undefined,
    () => undefined
  );
  const message = governDollars(`Looking at ${drawingsWord(samples.length)} (${fmt.approx(quote.usd)}).`, costViewFor(opts.caps ?? ctx.caps));
  return { outcome: { status: 'started', message, estimate: quote }, done, stoppedOnCredit: () => ended === 'billing' };
}
