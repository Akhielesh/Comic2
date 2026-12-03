// The Storyboard step of a handmade book on the server (action handmade_plan; jobs.ts planPages delegates here for a
// confirmed book): every one of the child's words in order, each scene starting a new page.
//
// A small text step the family asks for directly: the quote is shared/comic/handmade/planQuote.ts, the same function the
// button prices with, and jobs.ts runFeatureAction gates it like Read. The book is arranged in parts (whole scenes, about
// four pages each), one writer call each through billedLlm (stage plan): the planner returns spans, code fills the words
// (verbatim.ts). A part the planner cannot arrange after one repair round is laid out simply by the deterministic adapter,
// so "Every word is here" never depends on a model. Each part's pages land after the pages already there (the plan cards
// appear one after another, and a line moved meanwhile stays moved). A stop or a failure part-way puts the storyboard
// back as it was; what the calls cost settles to actuals. A refusal or a dead key keeps its own words; the balance check
// runs before the planner on every path that starts it.

import { newId, type Card, type ComicDoc, type Page } from '../../../../shared/comic/doc.js';
import type { DocOp, StudioAction } from '../../../../shared/comic/ops.js';
import { speakerCastId } from '../../../../shared/comic/handmade/cast.js';
import { quoteHandmadePlan } from '../../../../shared/comic/handmade/planQuote.js';
import { buildSource, type SourceBook } from '../../../../shared/comic/handmade/source.js';
import { coverageOf, pagesOfPlan, planPartsOf, type PlacedPage, type VerbatimContext } from '../../../../shared/comic/handmade/verbatim.js';
import { planInputHashOf } from '../../../../shared/comic/doc.js';
import { effectiveRating } from '../../../../shared/comic/safety.js';
import type { SpendEstimate } from '../../../../shared/comic/models.js';
import { logger } from '../../lib/logger.js';
import { costFormatter, costViewFor, governDollars } from '../costText.js';
import {
  billedLlm,
  budgetOf,
  commitWithMessage,
  pendingUsdOf,
  holdPendingSpend,
  newTextSpendTracker,
  planCreditShort,
  recordTextSpend,
  spendIsByok,
  type ActionOutcome,
  type RunActionOptions,
  type StartedAction
} from '../jobs.js';
import { resolveTextRoute } from '../textModels.js';
import { StudioError, type StudioContext } from '../types.js';
import { writeVerbatimPart } from '../writer.js';
import { buildHandmadeCast } from './build.js';

type PlanAction = Extract<StudioAction, { type: 'handmade_plan' }>;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const hasArt = (p: Page) => !!p.render.asset?.path || p.render.history.length > 0;

/** Storyboards being made now, per session: a double tap never plans (or pays) twice. */
const planning = new WeakMap<object, true>();

const pagesArg = (raw: unknown): number | undefined => {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 60) throw new StudioError('BAD_REQUEST', 'How many pages?', { status: 400 });
  return raw;
};

/** Pages already drawn refuse a new storyboard (the drawings could land on the wrong words). */
const drawnRefusal = (doc: ComicDoc): string | null => {
  const drawn = doc.pages.filter(hasArt).sort((a, b) => a.n - b.n);
  if (!drawn.length) return null;
  return `${drawn.length === 1 ? `Page ${drawn[0].n} is` : 'Some pages are'} drawn already, so the storyboard isn't made again (the drawings could land on the wrong words). Fix a word in Check, or move a line here: both are free.`;
};

/** Why the storyboard cannot be made at all (checked before any quote or gate), or null. */
export const handmadePlanUnavailable = (ctx: StudioContext): string | null => {
  const doc = ctx.session.doc;
  if (!doc.handmade) return 'This comic has no handmade book.';
  if (!resolveTextRoute('writer', ctx.keys)) return 'Making the storyboard needs an AI key: connect an OpenRouter or Gemini key in Settings → API keys.';
  return drawnRefusal(doc) ?? quoteHandmadePlan(doc, { byok: false }).blocked;
};

/** What a failure inside the storyboard becomes: a refusal or a dead key keeps its own words (never "try again"). */
const failureOf = (err: unknown): StudioError => {
  if (err instanceof StudioError && (!err.retryable || err.code === 'SAFETY_BLOCKED' || err.code === 'RATE_LIMIT' || err.code === 'TIMEOUT' || err.code === 'BILLING_DENIED')) return err;
  return new StudioError('PROVIDER_ERROR', "Couldn't make the storyboard. Try again.", { status: 502, retryable: true });
};

/** The storyboard as the server prices it (the same function as the button). */
export async function estimateHandmadePlanAction(ctx: StudioContext, action: PlanAction): Promise<SpendEstimate> {
  const route = resolveTextRoute('writer', ctx.keys);
  return quoteHandmadePlan(ctx.session.doc, { byok: route?.key.byok ?? spendIsByok(ctx.keys), pages: pagesArg(action.pages) }).estimate;
}

/** The planner's context for a book: the cast it may name and who each speaker of the words is. */
export const verbatimContextOf = (doc: ComicDoc, src: SourceBook, range?: { from: number; to: number }): VerbatimContext => {
  const book = doc.handmade!;
  return {
    src,
    castIds: new Set(doc.cast.map((c) => c.id)),
    speakerCast: (id) => speakerCastId(doc, book, id),
    castNames: new Map(doc.cast.map((c) => [c.id, c.name])),
    ...(range ? { range } : {})
  };
};

/**
 * Makes the storyboard now (after the gate: the caller already decided this spend may run). Returns the outcome the
 * action or the director reports.
 *
 * `signal`: what stops the storyboard between parts and inside the planner call. Stop (the session) by default; a
 * Director draft passes its turn's signal joined to Stop, so its deadline and a shutdown (drainStudioSessions) stop it
 * too, and the storyboard is put back as it was (no later part is bought or kept).
 */
export async function planHandmadeBook(ctx: StudioContext, opts: RunActionOptions, args: { pages?: number; signal?: AbortSignal }): Promise<ActionOutcome> {
  const before = ctx.session.doc;
  const book = before.handmade;
  if (!book) throw new StudioError('NOT_FOUND', 'This comic has no handmade book.', { status: 404 });
  if (planning.has(ctx.session)) throw new StudioError('CONFLICT', 'The storyboard is being made right now. Its pages appear as each part is ready.', { status: 409, retryable: true });
  const refused = drawnRefusal(before);
  if (refused) throw new StudioError('CONFLICT', refused, { status: 409 });
  const route = resolveTextRoute('writer', ctx.keys);
  if (!route) throw new StudioError('NO_TEXT_KEY', handmadePlanUnavailable(ctx) ?? 'Making the storyboard needs an AI key.', { status: 400 });
  // One storyboard at a time, from here (a second tab, or the director during a tap, is refused above).
  planning.set(ctx.session, true);
  try {
    return await planGuarded(ctx, opts, args, before, route.key.byok);
  } finally {
    planning.delete(ctx.session);
  }
}

async function planGuarded(ctx: StudioContext, opts: RunActionOptions, args: { pages?: number; signal?: AbortSignal }, before: ComicDoc, byok: boolean): Promise<ActionOutcome> {
  // The cast first (free): the planner names the cast members the child drew.
  try {
    await buildHandmadeCast(ctx, { origin: opts.origin });
  } catch (err) {
    if (!(err instanceof StudioError) || err.status >= 500) logger.warn('comic_handmade_build_before_plan_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
  }
  const doc = ctx.session.doc;
  const src = buildSource(doc.handmade!);
  const quote = quoteHandmadePlan(doc, { byok, pages: args.pages, src });
  if (quote.blocked) throw new StudioError('NOT_READY', quote.blocked, { status: 409 });
  const fmt = costFormatter(costViewFor(opts.caps ?? ctx.caps));
  // The budget governs the storyboard on every path (the director's plan included, which has no approval card): past
  // it nothing is planned and nothing is spent.
  const budget = budgetOf(doc.settings);
  if (budget !== undefined && !opts.budgetApproved && Math.round((doc.spend.totalUsd + pendingUsdOf(ctx.session) + quote.estimate.usd) * 1e4) / 1e4 > budget + 1e-9) {
    throw new StudioError('BUDGET_EXCEEDED', `The storyboard (${fmt.approx(quote.estimate.usd)}) would go past this comic's budget. Raise the budget in Settings to make it. Nothing was spent.`, { status: 402 });
  }
  // credit-safety.md: the balance check before the planner runs, on every path (the tap, "Draft it for me", Plan the
  // pages and the director's plan_pages): room for the quote and one repair round a part, as for the page plan. A known
  // shortfall plans nothing and posts the one "Not enough credit" card.
  const short = await planCreditShort(ctx, opts, { what: "your book's storyboard", usd: 2 * quote.estimate.usd });
  if (short) return short;
  const rating = ctx.rating ?? effectiveRating(doc, ctx.caps?.ratingCeiling).rating;
  const parts = planPartsOf(src, quote.pages);
  const signal = args.signal ?? ctx.session.abort.signal;
  const release = holdPendingSpend(ctx.session, quote.estimate.usd);
  const tracker = newTextSpendTracker();
  const llm = billedLlm(ctx, { stage: 'plan', operation: 'comic.handmade.plan', tracker });
  const started = Date.now();
  const restore = { pages: before.pages, planStatus: before.planStatus, pageCount: before.format.pageCount };
  let committed = false;
  let simply = 0;
  let repaired = 0;
  const idOf = (kind: 'page' | 'panel' | 'line') => newId(kind === 'page' ? 'pg' : kind === 'panel' ? 'pn' : 'ln');
  let pages: Page[] = [];
  try {
    if (doc.format.pageCount !== quote.pages) ctx.session.commit([{ op: 'format', patch: { pageCount: quote.pages } }], { origin: 'job' });
    for (let i = 0; i < parts.length; i += 1) {
      if (signal.aborted) throw new StudioError('CANCELLED', 'Stopped.', { status: 409 });
      const part = parts[i];
      const label = parts.length > 1 ? `Arranging part ${i + 1} of ${parts.length}` : 'Arranging the storyboard';
      const id = newId('act');
      ctx.session.emit({ type: 'activity', id, label, phase: 'start', cost: 'text' });
      let placed: PlacedPage[];
      try {
        const out = await writeVerbatimPart({ doc: ctx.session.doc, llm, ctx: verbatimContextOf(ctx.session.doc, src, { from: part.from, to: part.to }), pages: part.pages, part: i + 1, parts: parts.length, rating, signal });
        // Stopped while the planner answered (a reply that came back anyway): this part is paid for, never kept.
        if (signal.aborted) throw new StudioError('CANCELLED', 'Stopped.', { status: 409 });
        if (out.arranged === 'simply') simply += 1;
        if (out.attempts > 1) repaired += 1;
        placed = out.pages;
        ctx.session.emit({ type: 'activity', id, label, phase: 'end', ok: true, cost: 'text' });
      } catch (err) {
        ctx.session.emit({ type: 'activity', id, label, phase: 'end', ok: false, cost: 'text' });
        throw err;
      }
      // This part's pages land after the ones already there (the cards appear one after another; the pages that
      // landed keep their ids). The words come from the source alone.
      const kept = committed ? ctx.session.doc.pages : [];
      const added = pagesOfPlan(placed, src, idOf, kept.length + 1);
      pages = [...kept, ...added];
      ctx.session.commit([{ op: 'pages', pages }], { origin: 'job', label: 'Storyboard' });
      pages = ctx.session.doc.pages;
      committed = true;
    }
  } catch (err) {
    // Nothing half-made stays: the storyboard is put back as it was.
    if (committed) ctx.session.commit([{ op: 'pages', pages: restore.pages }, { op: 'plan_status', status: restore.planStatus }], { origin: 'job' });
    if (ctx.session.doc.format.pageCount !== restore.pageCount) ctx.session.commit([{ op: 'format', patch: { pageCount: restore.pageCount } }], { origin: 'job' });
    release();
    recordTextSpend(ctx, tracker, 'plan', 'Storyboard (stopped)');
    logger.info('comic_handmade_plan', { projectId: ctx.projectId, ok: false, code: (err as StudioError)?.code, parts: parts.length, ms: Date.now() - started, calls: tracker.calls });
    if (err instanceof StudioError && err.code === 'CANCELLED') return { status: 'blocked', message: 'Stopped: the storyboard is as it was.', code: 'CANCELLED' };
    const failure = failureOf(err);
    if (failure.code === 'BILLING_DENIED') {
      // The balance ran out part-way (the director's draft waits for a top-up): said in the conversation, blocked.
      const text = `${failure.userMessage} The storyboard is as it was.`;
      commitWithMessage(ctx, opts, [], text, [{ type: 'notice', id: newId('card'), tone: 'warn', text }]);
      return { status: 'blocked', message: text, code: 'BILLING_DENIED' };
    }
    throw failure;
  }
  release();
  recordTextSpend(ctx, tracker, 'plan', `Storyboard (${plural(pages.length, 'page')})`);
  const after = ctx.session.doc;
  const coverage = coverageOf(after, src);
  // "Arranged simply" when every part, or at least half of them, was laid out by the adapter (one rule: the card,
  // the message and the log say the same).
  const arranged = simply === parts.length || (simply > 0 && simply >= parts.length / 2) ? ('simply' as const) : undefined;
  const choices = after.handmade?.text;
  const card: Card = {
    type: 'handmade_plan',
    id: newId('card'),
    pages: pages.length,
    words: src.words,
    ...(arranged ? { arranged } : {}),
    // The word choices it was planned with (a later change asks for a re-plan instead of counting words).
    ...(choices?.tags === 'drop' ? { tags: 'drop' as const } : {}),
    ...(choices?.spelling === 'tidy' ? { spelling: 'tidy' as const } : {})
  };
  const cost = tracker.calls ? ` (${fmt.approx(tracker.usd)})` : '';
  const kept = coverage && coverage.changed === 0 ? `every one of the book's ${src.words.toLocaleString('en-US')} words in order` : `${src.words.toLocaleString('en-US')} words`;
  const text = governDollars(
    `Here's the storyboard: ${plural(pages.length, 'page')}, ${kept}${src.scenes.length > 1 ? `, each part on a new page` : ''}${cost}.${simply ? ` ${arranged ? 'It is' : 'Some of it is'} arranged simply, so every word stays.` : ''} Move a line or change who says it for free.`,
    costViewFor(opts.caps ?? ctx.caps)
  );
  const ops: DocOp[] = [
    { op: 'plan_status', status: 'draft' },
    { op: 'handmade_status', status: 'planned' }
  ];
  commitWithMessage(ctx, opts, ops, text, [card], [], 'Storyboard');
  ctx.session.commit([{ op: 'plan_input_hash', hash: planInputHashOf(ctx.session.doc) }], { origin: 'job' });
  logger.info('comic_handmade_plan', { projectId: ctx.projectId, ok: true, pages: pages.length, parts: parts.length, simply, repaired, words: src.words, ms: Date.now() - started, calls: tracker.calls, arranged: arranged ?? 'model' });
  return { status: 'done', message: `Storyboard: ${plural(pages.length, 'page')}, every word of the book kept in order.` };
}

export async function runHandmadePlan(ctx: StudioContext, action: PlanAction, opts: RunActionOptions): Promise<StartedAction> {
  const pages = pagesArg(action?.pages);
  const quote = quoteHandmadePlan(ctx.session.doc, { byok: resolveTextRoute('writer', ctx.keys)?.key.byok ?? spendIsByok(ctx.keys), pages });
  const fmt = costFormatter(costViewFor(opts.caps ?? ctx.caps));
  const work = planHandmadeBook(ctx, opts, { pages });
  const done = ctx.track(work).then(
    () => undefined,
    (err) => {
      // The failure in words, in the conversation (a tap's outcome message is not shown).
      const text = err instanceof StudioError ? err.userMessage : "Couldn't make the storyboard. Try again.";
      commitWithMessage(ctx, opts, [], text, [{ type: 'notice', id: newId('card'), tone: 'warn', text }]);
    }
  );
  return {
    outcome: { status: 'started', message: governDollars(`Making the storyboard: ${plural(quote.pages, 'page')} (${fmt.approx(quote.estimate.usd)}).`, costViewFor(opts.caps ?? ctx.caps)), estimate: quote.estimate },
    done
  };
}
