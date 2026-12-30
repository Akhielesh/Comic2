// Plan of work (docs/features/live-agent.md § Plan of work): one Approve, then the Director carries the whole run.
//
// Pure. The stored shapes live in doc.ts (ComicDoc.workPlan, the `work_plan` card); this file derives a plan's steps
// from the comic as it stands, decides the run's next move (nextStep: run the next step, stop, or done) and words the
// rows, the stops and the progress line. The server prices the steps (server/src/comic/workPlan.ts) and runs them, one
// after another off each step's completion; the client renders the card and the ActivityLine from the same functions.
//
// Kinds: 'run' is the comic's own steps (read, plan, cast sheets, pages, cover, ready). 'book' is a Simple start's picture book
// (KID-4, docs/features/simple-creation.md § Make my comic): the same steps without "Ready to publish", worded as a book
// ("Write the story", "Character pictures (2)"), and its character pictures row covers one more friend in its at-most
// (`room`), so a story that brings one in never stops the run. Everything else here (the card, the stepper, nextStep)
// is kind-agnostic.
//
// 'read' (STY-2, docs/features/style-from-drawings.md § What I learned): when the person's drawings lead and the set has
// no current read, both kinds open with the paid style read, so the pages are drawn from what it learned. The server
// asks for it (`styleRead`: the flag is on and a reading model is there); without it the steps are as before.
//
// Stops (the owner's rule: no stop after the one Approve unless the plan grows, or the person asked for a checkpoint):
//   stopped    the person pressed Stop (Resume continues under the same approval);
//   grew       a step still to run now has more to do than approved, or new cast needs sheets the plan did not have;
//   price      the next paid step's fresh quote is over its approved quote × 1.15 + $0.01 (jobs.ts quoteIsStale), or
//              the steps still to run are over their approved sum by the same tolerance, or what the run spent plus
//              what is left would pass the approved ceiling;
//   budget     the next paid step would cross the comic's budget cap;
//   checkpoint the person ticked "Show me first" on the next step.
// The balance check ('credit') and a failed step ('failed') are outcomes of running a step, not of nextStep.
//
// The one offer (docs/features/simple-creation.md § One offer): until a comic is drawn, the Book card is the only thing that
// starts a paid run of it. offerOpen says it is up, offerWaits says what it waits for (a question, a look, the writer), and
// every button that would draw the comic outside it, in the chat and on the board, reads them. Nothing of it is stored.

import type { Card, ComicDoc, Msg, NextStep, WorkPlan, WorkPlanStopReason, WorkStep, WorkStepKind } from './doc.js';
import { bookOf } from './doc.js';
import { bookOfferStands } from './finish.js';
import { splitHeldBack } from './pagePlanCheck.js';
import { coverNeedsDraw, pageTargets, sheetTargets } from './plan.js';
import { buildSettleIndex, settleOf, type SettleIndex } from './settle.js';
import { styleReadDue } from './style/traits.js';

const round4 = (n: number) => Math.round(n * 10_000) / 10_000;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ── Money tolerance (one rule with jobs.ts quoteIsStale) ─────────────────────

export const PRICE_TOLERANCE = { ratio: 1.15, plusUsd: 0.01 } as const;

/** The most a run may spend for an approved amount: × 1.15 + $0.01. */
export const ceilingFor = (usd: number): number => round4(Math.max(0, usd) * PRICE_TOLERANCE.ratio + PRICE_TOLERANCE.plusUsd);

/** A fresh price moved past the approved one by more than the tolerance. */
export const priceMoved = (approvedUsd: number, freshUsd: number): boolean => round4(freshUsd) > ceilingFor(approvedUsd);

/** The quoted total of a plan's rows (what the card's footer says first). */
export const planTotalUsd = (steps: readonly WorkStep[]): number => round4(steps.reduce((sum, s) => sum + s.usd, 0));

/** The honest upper bound of a plan's rows (a row's maxUsd when it has one). */
export const planMaxUsd = (steps: readonly WorkStep[]): number => round4(steps.reduce((sum, s) => sum + Math.max(s.usd, s.maxUsd ?? 0), 0));

/** A row that costs something. */
export const isPaidStep = (step: Pick<WorkStep, 'usd' | 'maxUsd'>): boolean => step.usd > 0 || (step.maxUsd ?? 0) > 0;

/** A plan that is still the comic's open business: offered, running or paused. */
export const isPlanLive = (plan: Pick<WorkPlan, 'status'> | null | undefined): boolean =>
  !!plan && (plan.status === 'proposed' || plan.status === 'running' || plan.status === 'paused');

/** The rows still to run (not done), in order. */
export const remainingSteps = (plan: Pick<WorkPlan, 'steps'>): WorkStep[] => plan.steps.filter((s) => s.status !== 'done');

// ── The one offer ────────────────────────────────────────────────────────────

/** The comic's offer is up with something paid still to do: nothing else may start drawing it. */
export const offerOpen = (doc: Pick<ComicDoc, 'pages' | 'workPlan'>): boolean =>
  bookOfferStands(doc) && doc.workPlan!.steps.some((s) => s.status !== 'done' && isPaidStep(s));

/** What the Book card waits for, so it shows one line instead of its Approve. */
export type OfferWait = 'writing' | 'looks' | 'question';

export const OFFER_WAIT_WORDS: Readonly<Record<OfferWait, string>> = {
  writing: 'I’m writing the pages now. The card comes back with the price.',
  looks: 'Your book waits for your look.',
  question: 'Your book waits for your answer.'
};

const listOf = <T>(v: readonly T[] | undefined | null): readonly T[] => (Array.isArray(v) ? v : []);
const LOOK_BUSY: ReadonlySet<string> = new Set(['queued', 'rendering']);

/** A paid rewrite of the pages, waiting for its button (server jobs.ts planPages asks before it replaces a plan). */
const asksToRewrite = (action: unknown): boolean =>
  !!action && typeof action === 'object' && (action as { type?: unknown }).type === 'plan_pages' && (action as { replaces?: unknown }).replaces === true;

const cardAsksToRewrite = (card: Card): boolean => {
  if (card.type === 'notice') return listOf(card.fixes).some((f) => asksToRewrite(f?.action));
  if (card.type === 'options') return !listOf(card.answered).length && listOf(card.choices).some((c) => asksToRewrite(c?.action));
  return false;
};

/** One of the drawn looks is the comic's look now: the choice is made. */
const lookPicked = (doc: ComicDoc): boolean => {
  const { status, spec, options } = doc.style;
  return status === 'locked' && !!spec && listOf(options).some((o) => o?.spec === spec);
};

/**
 * What the offered book waits for, or null when its Approve is ready: the writer is at work on the pages (`live.planning`,
 * StudioSession.planning), a price or a choice of looks is open, or another paid question is. Never stored: answer it, pick
 * a look, or send another message, and the card is back by itself. The server asks the same function before an Approve
 * spends, so a stale tab cannot approve a book that is changing.
 *
 * Only what came after the card counts: messages are read from the newest back to the one that carries the offer, and the
 * person's own message ends the search (a newer message is their answer).
 */
export const offerWaits = (doc: ComicDoc, live: { planning?: boolean } = {}): OfferWait | null => {
  const plan = doc?.workPlan;
  if (!plan || plan.status !== 'proposed') return null;
  if (live.planning) return 'writing';
  if (plan.kind !== 'book') return null;
  if (doc.gate?.status === 'open') return doc.gate.action?.type === 'render_style_options' ? 'looks' : 'question';
  if (listOf(doc.style?.options).some((o) => LOOK_BUSY.has(o?.render?.status))) return 'looks';
  const conv = listOf(doc.conversation);
  let index: SettleIndex | null = null;
  const isLive = (m: Msg, c: Card): boolean => {
    index ??= buildSettleIndex(doc);
    const state = settleOf(index, m, c)?.state;
    return state === 'open' || state === 'live';
  };
  for (let i = conv.length - 1; i >= 0; i -= 1) {
    const m = conv[i];
    if (!m) continue;
    if (m.role === 'user') return null;
    const cards = listOf(m.cards).filter((c): c is Card => !!c && typeof c === 'object');
    const steps: readonly NextStep[] = listOf(m.nextSteps);
    const offered = cards.some((c) => c.type === 'work_plan' && c.planId === plan.id);
    if (cards.some((c) => c.type === 'style_choice' && isLive(m, c)) && listOf(doc.style?.options).some((o) => o?.render?.status === 'ready') && !lookPicked(doc)) return 'looks';
    if (offered) return null;
    if (cards.some((c) => c.type === 'style_presets' && !c.picked && isLive(m, c)) && doc.style?.status !== 'locked') return 'looks';
    if (cards.some(cardAsksToRewrite) || steps.some((s) => asksToRewrite(s?.action))) return 'question';
  }
  return null;
};

/** What the Book card shows of the comic, as one string: pages, look, characters and the parts of the book. */
export const offerFaceOf = (doc: ComicDoc): string => {
  const { premieredAt: _p, ...book } = bookOf(doc);
  const style = doc.style;
  return JSON.stringify([
    doc.pages.length || doc.format.pageCount,
    [style.name ?? '', style.presetId ?? '', style.spec ?? '', style.lead ?? '', style.board?.path ?? ''],
    doc.cast.map((c) => [c.id, c.name, c.tier]),
    book
  ]);
};

/** The rows of two offers say the same work: the same kinds, in order, with the same counts. */
const sameRows = (a: readonly Pick<WorkStep, 'kind' | 'count'>[], b: readonly Pick<WorkStep, 'kind' | 'count'>[]): boolean =>
  a.length === b.length && a.every((s, i) => s.kind === b[i].kind && (s.count ?? 0) === (b[i].count ?? 0));

/** A fresh offer differs from the one on the card in what it does or what it costs (past the money tolerance, either way). */
export const offerDiffers = (before: Pick<WorkPlan, 'steps'>, now: Pick<WorkPlan, 'steps'>): boolean => {
  const [was, is] = [planTotalUsd(before.steps), planTotalUsd(now.steps)];
  return !sameRows(before.steps, now.steps) || priceMoved(was, is) || priceMoved(is, was);
};

/**
 * What the reply that moved the card says about its price, or null when it is the same money: "12 pages now, so it went
 * from about $1.90 to $2.60." `cost` is the reader's own cost words (a share of usage never becomes dollars).
 */
export const wasLine = (was: WorkPlan['was'], nowUsd: number, cost: (usd: number) => string): string | null => {
  if (!was) return null;
  const [from, to] = [cost(was.usd), cost(nowUsd)];
  if (from === to) return null;
  const why =
    was.reason === 'pages' && was.n
      ? `${plural(was.n, 'page')} now, so it`
      : was.reason === 'characters' && was.n
        ? `${plural(was.n, 'character')} to draw now, so it`
        : was.reason === 'look'
          ? 'With the new look it'
          : 'The price';
  return `${why} went from ${from} to ${to}.`;
};

// ── Derivation: the 'run' kind ───────────────────────────────────────────────

/** One step a comic needs now, before it is priced. */
export interface StepNeed {
  kind: WorkStepKind;
  count?: number;
  /** More items than `count` the row's at-most covers (priced into its maxUsd; planGrew allows them). */
  room?: number;
}

/** What the server adds to a kind's steps: `styleRead` (the drawings can be read: flag on, a reading model). */
export interface PlanNeedOpts {
  styleRead?: boolean;
}

/** The page count a plan would be written for. */
const plannedPageCount = (doc: Pick<ComicDoc, 'format'>): number => Math.max(1, Math.round(doc.format.pageCount || 1));

/** The cover is still to draw: missing or out of date, and the person has not said the comic has none. */
export const coverStillToDraw = (doc: ComicDoc): boolean => bookOf(doc).cover !== 'none' && coverNeedsDraw(doc);

/**
 * The comic's own steps as it stands, in run order: read the drawings (they lead, the set has no current read, and
 * there is something to draw with it), write the page plan (none yet), draw the cast sheets that are missing, draw the
 * pages that are undrawn or out of date (never the ones the plan-fit check holds back), draw the cover when it is
 * missing or out of date, then "Ready to publish". Empty when there is nothing to do. A handmade book has its own
 * one-approval flow on its bench and never gets a run plan.
 */
export const runStepsFor = (doc: ComicDoc, opts: PlanNeedOpts = {}): StepNeed[] => {
  if (doc.handmade) return [];
  const needs: StepNeed[] = [];
  const planned = doc.planStatus !== 'none' && doc.pages.length > 0;
  if (!planned) needs.push({ kind: 'plan', count: plannedPageCount(doc) });
  const sheets = sheetTargets(doc).length;
  if (sheets) needs.push({ kind: 'sheets', count: sheets });
  const pages = planned ? splitHeldBack(doc, pageTargets(doc).map((p) => p.id)).draw.length : plannedPageCount(doc);
  if (pages) needs.push({ kind: 'pages', count: pages });
  if (coverStillToDraw(doc)) needs.push({ kind: 'cover' });
  const reads = opts.styleRead && needs.length ? styleReadDue(doc) : 0;
  if (reads) needs.unshift({ kind: 'read', count: reads });
  if (needs.length) needs.push({ kind: 'ready' });
  return needs;
};

// ── Derivation: the 'book' kind ──────────────────────────────────────────────

/** How many more character pictures a book's at-most covers (the owner's "at most covers one extra sheet"). */
export const BOOK_SHEET_ROOM = 1;

/**
 * A Simple start's picture book, as it stands: write the story (none yet), the character pictures still missing
 * (artwork cast never needs one: sheetTargets skips it), the pages, the cover. No "Ready to publish" row: the book is
 * ready when its cover is. When the person's drawings lead and are not read yet, "Study your drawings" comes first.
 * A book whose story is still to write and whose cast is empty (an idea alone) gets the hero's picture row the writer's
 * cast will need, with the same room: the writer adds the hero and a friend after Make it!, and that is the book the
 * person approved, not a grown plan (planGrew would stop on a sheets row the plan never had).
 */
export const bookPlanFor = (doc: ComicDoc, opts: PlanNeedOpts = {}): StepNeed[] => {
  const needs = runStepsFor(doc, opts).filter((n) => n.kind !== 'ready');
  const writes = needs.findIndex((n) => n.kind === 'plan');
  if (writes >= 0 && !doc.cast.length && !needs.some((n) => n.kind === 'sheets')) needs.splice(writes + 1, 0, { kind: 'sheets', count: 1 });
  return needs.map((n) => (n.kind === 'sheets' ? { ...n, room: BOOK_SHEET_ROOM } : n));
};

// ── Words ────────────────────────────────────────────────────────────────────

/** A book row's label: "Study your drawings", "Write the story", "Character pictures (2)", "Draw 4 pages", "Cover". */
const bookStepLabel = (kind: WorkStepKind, n: number): string => {
  switch (kind) {
    case 'read':
      return n === 1 ? 'Study your drawing' : 'Study your drawings';
    case 'plan':
      return 'Write the story';
    case 'sheets':
      return `Character pictures (${n})`;
    case 'pages':
      return `Draw ${plural(n, 'page')}`;
    case 'cover':
      return 'Cover';
    default:
      return 'Finishing up';
  }
};

/**
 * A row's label: "Learn the style from your 3 drawings", "Plan 8 pages", "Character pictures (3)", "Draw 8 pages", "Cover",
 * "Ready to publish" (a book's own words).
 */
export const stepLabel = (kind: WorkStepKind, count?: number, planKind: WorkPlan['kind'] = 'run'): string => {
  const n = Math.max(1, count ?? 1);
  if (planKind === 'book') return bookStepLabel(kind, n);
  switch (kind) {
    case 'read':
      return n === 1 ? 'Learn the style from your drawing' : `Learn the style from your ${n} drawings`;
    case 'plan':
      return `Plan ${plural(n, 'page')}`;
    case 'sheets':
      return `Character pictures (${n})`;
    case 'pages':
      return `Draw ${plural(n, 'page')}`;
    case 'cover':
      return 'Cover';
    case 'ready':
    default:
      return 'Ready to publish';
  }
};

/** What a row adds in small print, when it says something the label does not. */
export const stepDetail = (step: Pick<WorkStep, 'kind'>): string | null => {
  if (step.kind === 'pages') return 'Balloons are placed as each page lands (free)';
  if (step.kind === 'plan') return 'Story, panels and words for every page';
  if (step.kind === 'read') return 'Lines, colours and faces, in words you can change';
  return null;
};

/**
 * What a row does, as the object of a sentence: "writing the pages", "the character pictures", "drawing 8 pages", "the cover"
 * ("Not enough credit, so I haven't started drawing 8 pages").
 */
export const stepNoun = (step: Pick<WorkStep, 'kind' | 'count'>): string => {
  switch (step.kind) {
    case 'read':
      return step.count === 1 ? 'reading your drawing' : 'reading your drawings';
    case 'plan':
      return 'writing the pages';
    case 'sheets':
      return step.count === 1 ? 'the character picture' : 'the character pictures';
    case 'pages':
      return `drawing ${plural(Math.max(1, step.count ?? 1), 'page')}`;
    case 'cover':
      return 'the cover';
    case 'ready':
    default:
      return 'the last step';
  }
};

/** The live line while a row runs: "Drawing pages". */
export const runningLabel = (kind: WorkStepKind): string => {
  switch (kind) {
    case 'read':
      return 'Looking at your drawings';
    case 'plan':
      return 'Writing the pages';
    case 'sheets':
      return 'Drawing the characters';
    case 'pages':
      return 'Drawing pages';
    case 'cover':
      return 'Drawing the cover';
    case 'ready':
    default:
      return 'Finishing up';
  }
};

/** Whether a row offers "Show me first": a paid row after another row (Approve is the first row's checkpoint). */
export const checkpointable = (plan: Pick<WorkPlan, 'steps'>, step: WorkStep): boolean => isPaidStep(step) && plan.steps.indexOf(step) > 0;

/** The checkpoint toggle's words, named after what the person would see: "Show me the plan before drawing". */
export const checkpointLabel = (plan: Pick<WorkPlan, 'steps'>, step: WorkStep): string => {
  const before = plan.steps[plan.steps.indexOf(step) - 1];
  switch (before?.kind) {
    case 'read':
      return 'Show me what you learned first';
    case 'plan':
      return 'Show me the plan before drawing';
    case 'sheets':
      return 'Show me the cast before drawing';
    case 'pages':
      return 'Show me the pages first';
    default:
      return 'Ask me before this step';
  }
};

/** Why a run stopped, as a short headline (the card, the settled line and the run's message). */
export const stopHeadline = (reason: WorkPlanStopReason): string => {
  switch (reason) {
    case 'grew':
      return 'There is more to draw now';
    case 'price':
      return 'Prices moved';
    case 'credit':
      return 'Not enough left';
    case 'budget':
      return 'Budget reached';
    case 'checkpoint':
      return 'You asked to look first';
    case 'failed':
      return 'A step didn’t finish';
    case 'style_check':
      return 'Page 1 missed your drawings';
    case 'stopped':
    default:
      return 'Paused';
  }
};

/** The progress the ActivityLine shows: "Step 3 of 5 · Drawing pages" (index is 1-based; the step running or next). */
export const progressOf = (plan: Pick<WorkPlan, 'steps'>): { index: number; total: number; label: string; step: WorkStep | null } => {
  const total = plan.steps.length;
  const at = plan.steps.findIndex((s) => s.status !== 'done');
  if (at < 0) return { index: total, total, label: 'Done', step: null };
  const step = plan.steps[at];
  return { index: at + 1, total, label: runningLabel(step.kind), step };
};

// ── The next move ────────────────────────────────────────────────────────────

/** What the server measured right before the next step. */
export interface StepFacts {
  /** The comic's needs as it stands now (runStepsFor). */
  needs: readonly StepNeed[];
  /** Fresh charged quotes of the rows still to run, by row id (a row without one keeps its approved quote). */
  fresh: Readonly<Record<string, number>>;
  /** The person pressed Stop. */
  stopped?: boolean;
  /** The next paid row fits the comic's budget cap (false stops; undefined: no cap). */
  budgetFits?: boolean;
  /** The row whose checkpoint the person already passed (a Resume or an Approve right at it). */
  passCheckpoint?: string;
}

export type NextMove =
  | { kind: 'run'; step: WorkStep }
  | { kind: 'stop'; reason: Exclude<WorkPlanStopReason, 'credit' | 'failed'>; step: WorkStep }
  | { kind: 'done' };

/** Kinds whose appearance mid-run means the plan grew even when the plan had no such row (new cast to draw). */
const GROWS_WHEN_NEW: ReadonlySet<WorkStepKind> = new Set(['sheets']);

/** The plan grew: a row still to run has more to do than approved (past the room its at-most covers), or new cast
 *  needs sheets the plan did not have. */
export const planGrew = (plan: Pick<WorkPlan, 'steps'>, needs: readonly StepNeed[]): boolean =>
  needs.some((need) => {
    const step = plan.steps.find((s) => s.kind === need.kind);
    if (!step) return GROWS_WHEN_NEW.has(need.kind);
    if (step.status === 'done') return false;
    return typeof need.count === 'number' && typeof step.count === 'number' && need.count > step.count + (step.room ?? 0);
  });

// ── The Book card's words (KID-4) ────────────────────────────────────────────

/**
 * What happens, in the Book card's own words: "I study your drawings · I write the story · I draw Bo · I draw 4 pages
 * and a cover". `names`:
 * the friends who get a picture (sheetTargets, the lead first); more than two read "Bo and 2 friends", one picture names
 * only the first ("I draw Bo"), and a row before the story names anyone reads "I draw the hero".
 */
export const bookHappens = (steps: readonly Pick<WorkStep, 'kind' | 'count'>[], names: readonly string[]): string => {
  const parts: string[] = [];
  const read = steps.find((s) => s.kind === 'read');
  if (read) parts.push(read.count === 1 ? 'I study your drawing' : 'I study your drawings');
  if (steps.some((s) => s.kind === 'plan')) parts.push('I write the story');
  const sheets = steps.find((s) => s.kind === 'sheets');
  if (sheets) {
    const who = names.filter(Boolean);
    const n = Math.max(1, sheets.count ?? (who.length || 1));
    parts.push(
      who.length && n === 1
        ? `I draw ${who[0]}`
        : who.length && n === who.length && n <= 2
          ? `I draw ${who.join(' and ')}`
          : who.length
            ? `I draw ${who[0]} and ${plural(n - 1, 'friend')}`
            : n === 1
              ? 'I draw the hero'
              : `I draw ${plural(n, 'character')}`
    );
  }
  const pages = steps.find((s) => s.kind === 'pages');
  const cover = steps.some((s) => s.kind === 'cover');
  if (pages) parts.push(`I draw ${plural(Math.max(1, pages.count ?? 1), 'page')}${cover ? ' and a cover' : ''}`);
  else if (cover) parts.push('I draw the cover');
  return parts.join(' · ');
};

/**
 * About what the same book costs at `to` pages instead of `from` (the "Make it 4 pages: that fits" tile): the rows
 * priced per page (writing the story, drawing the pages) scale with the pages, the character pictures and the cover
 * stay. An estimate the card only uses to offer the shorter book: the server re-quotes the plan after the pick, and
 * Make it! re-checks the balance.
 */
export const scaledBookTotal = (steps: readonly Pick<WorkStep, 'kind' | 'usd'>[], from: number, to: number): number => {
  const ratio = from > 0 ? Math.max(0, to) / from : 1;
  return round4(steps.reduce((sum, s) => sum + (s.kind === 'plan' || s.kind === 'pages' ? s.usd * ratio : s.usd), 0));
};

/** Prices moved: the next paid row alone, or the rows still to run together, past the tolerance. */
export const pricesMoved = (plan: Pick<WorkPlan, 'steps'>, fresh: Readonly<Record<string, number>>): boolean => {
  const rest = remainingSteps(plan);
  const next = rest[0];
  if (!next) return false;
  const quoteOf = (s: WorkStep) => (typeof fresh[s.id] === 'number' && Number.isFinite(fresh[s.id]) ? fresh[s.id] : s.usd);
  if ((isPaidStep(next) || quoteOf(next) > 0) && priceMoved(Math.max(next.usd, next.maxUsd ?? 0), quoteOf(next))) return true;
  const approved = rest.reduce((sum, s) => sum + Math.max(s.usd, s.maxUsd ?? 0), 0);
  const now = rest.reduce((sum, s) => sum + quoteOf(s), 0);
  return priceMoved(approved, now);
};

/** What the run has spent so far: the ledger while its rows ran. */
export const planSpentUsd = (steps: readonly WorkStep[]): number => round4(steps.reduce((sum, s) => sum + (s.spentUsd ?? 0), 0));

/**
 * The run would pass its approved ceiling: what it already spent plus the rows still to run (fresh quotes where there
 * are some, else their approved bound) is over `ceiling`. Never true for a plan without one (not approved yet).
 */
export const overCeiling = (plan: Pick<WorkPlan, 'steps' | 'ceiling'>, fresh: Readonly<Record<string, number>>): boolean => {
  if (typeof plan.ceiling !== 'number' || !Number.isFinite(plan.ceiling)) return false;
  const rest = remainingSteps(plan).reduce((sum, s) => {
    const quote = fresh[s.id];
    return sum + (typeof quote === 'number' && Number.isFinite(quote) ? quote : Math.max(s.usd, s.maxUsd ?? 0));
  }, 0);
  return round4(planSpentUsd(plan.steps) + rest) > plan.ceiling;
};

/**
 * The run's next move, in the stop order stopped > grew > price > budget > checkpoint. A free row (Ready to publish)
 * skips the money stops. `done` once every row is done. 'price' also covers the approved ceiling: what the run spent
 * plus what is left to run may never pass it (rule 4: never beyond the approved plan).
 */
export function nextStep(plan: Pick<WorkPlan, 'steps' | 'ceiling'>, facts: StepFacts): NextMove {
  const step = remainingSteps(plan)[0];
  if (!step) return { kind: 'done' };
  if (facts.stopped) return { kind: 'stop', reason: 'stopped', step };
  if (planGrew(plan, facts.needs)) return { kind: 'stop', reason: 'grew', step };
  const paid = isPaidStep(step) || (facts.fresh[step.id] ?? 0) > 0;
  // A free row (Ready to publish) spends nothing, so no money stop can hold it: a run that already spent past its
  // ceiling still finishes once every paid row is done.
  if (paid && (pricesMoved(plan, facts.fresh) || overCeiling(plan, facts.fresh))) return { kind: 'stop', reason: 'price', step };
  if (paid && facts.budgetFits === false) return { kind: 'stop', reason: 'budget', step };
  if (step.checkpoint && facts.passCheckpoint !== step.id) return { kind: 'stop', reason: 'checkpoint', step };
  return { kind: 'run', step };
}
