// Plan of work, the server side (docs/features/live-agent.md § Plan of work): one Approve, then the run carries the
// comic's steps one after another.
//
// shared/comic/workPlan.ts derives the steps and decides each next move; this file prices the steps, offers the plan
// (one `work_plan` card), and runs it. The run is an awaited chain inside the request that approved it (or resumed it):
// each step starts off the previous one's completion, so nothing polls and nothing wakes the backend on a timer. A
// dropped connection is not a Stop; Stop (the session's abort) pauses the plan, and its card offers Resume and End plan.
//
// Money: every paid step still goes through the ordinary entry points (startAction → decideSpend → gateDecision for an
// image step, planPages for the writer) with the plan's approval as its confirmation and the step's approved quote as
// its quotedUsd, so the stale-quote, budget-cap and balance checks all still run per step. On top of them the run never
// passes its approved ceiling (shared overCeiling, counting only what the run's own rows spent: a Director turn or a
// direct ask while a row runs is the person's own), and before each paid step it re-reads what the payer has left.
//
// Stops: grew, price, credit and checkpoint post a fresh card (the rest of the plan, priced now) and stamp the old card
// 'replaced'; stopped, budget and failed pause the plan: its card (the plan's one durable home) offers Resume and End
// plan, and budget adds "Raise the budget".
//
// Kinds: PLAN_KINDS is the seam each kind fills (its needs, its step → action map); the card, the run loop and the
// stops are kind-agnostic. 'book' is the comic's one offer until it is drawn (docs/features/simple-creation.md § One
// offer), in every voice; its offer also says whether the payer can cover it (and which shorter book would fit). 'run' is
// what a finished comic still has to redraw, and every plan offered before that rule.
//
// One offer, one Approve. The offer is made and moved in one place (prepareOffer) and never commits over an answer given
// while it was being priced:
//   offerForReply      a Director reply ends on it: the card moves into the reply that changed the book, or stays;
//   offerAfterPages    pages written without a reply (a button, a background draft) bring the card with them;
//   refreshOfferedBook a free change (a Look, Length or Characters pick, an Undo) prices the same card again, in place;
//   closeOfferedBook   the drawing started another way, and nothing of the offer is left.
//
// Your drawings lead (STY-2): a comic led by the person's drawings, whose set has no current read, gets a first row
// 'read' ("Learn the style from your N drawings"; a book's "Study your drawings") when the flag admits the person and a
// reading model can run (planOptsFor). It is quoted with the one price function (style/readRun.ts quoteStyleRead), runs
// the read_style action confirmed by the plan, pays on the text route, and a read that fails (not charged) never stops
// the plan: the drawings still lead with their measured words.

import { simpleOn, styleSamplesOn, type StudioCaps } from '../../../shared/comic/capabilities.js';
import {
  findPage,
  newId,
  renderTargetKey,
  type Card,
  type ComicDoc,
  type Gate,
  type Msg,
  type NextStep,
  type RenderState,
  type SpendEntry,
  type WorkPlan,
  type WorkPlanCard,
  type WorkPlanCardClosed,
  type WorkPlanKind,
  type WorkPlanStopReason,
  type WorkStep,
  type WorkStepKind
} from '../../../shared/comic/doc.js';
import type { DocOp, SpendAction, StudioAction } from '../../../shared/comic/ops.js';
import { splitHeldBack } from '../../../shared/comic/pagePlanCheck.js';
import { pageTargets, sheetTargets } from '../../../shared/comic/plan.js';
import { BOOK_LENGTHS } from '../../../shared/comic/bookShape.js';
import { comicDone, isBlockingCard } from '../../../shared/comic/chipPolicy.js';
import { bookComplete } from '../../../shared/comic/finish.js';
import { gateClosedFor, gateStampOps } from '../../../shared/comic/settle.js';
import { PRICE_QUESTION_RE } from '../../../shared/comic/spendWords.js';
import { plainCopy } from '../../../shared/comic/voice.js';
import {
  bookPlanFor,
  ceilingFor,
  isPaidStep,
  nextStep,
  OFFER_WAIT_WORDS,
  offerDiffers,
  offerFaceOf,
  offerOpen,
  offerWaits,
  picturesInWork,
  pagesFirstRow,
  planMaxUsd,
  planTotalUsd,
  priceMoved,
  remainingSteps,
  runStepsFor,
  scaledBookTotal,
  startsBookWork,
  stepLabel,
  stepNoun,
  stopHeadline,
  type PlanNeedOpts,
  type StepNeed
} from '../../../shared/comic/workPlan.js';
import { logger } from '../lib/logger.js';
import { spendBlockedOf } from './actions/outageWait.js';
import { isFirstStartApprove, logSimpleStart, questionCardsIn } from './counters.js';
import { drawnPages } from './publication/snapshot.js';
import { creditBudgetFor, fitsBudget, shortCreditText, textPayerOf, type CreditBudget } from './creditCheck.js';
import { costFormatterFor } from './costText.js';
import { voiceFor, youngCreatorFor } from './voice.js';
import { asksWholeBook } from './intents.js';
import { planCheckGate } from './planCheckGate.js';
import {
  budgetOf,
  commitWithMessage,
  confirmPolicyFor,
  drawingBlocked,
  gateDecision,
  heldUsdFor,
  neverAskOffFor,
  nextStepsFor,
  noticeCard,
  openPlanGate,
  pageBalanceFor,
  pendingUsdOf,
  planPages,
  planPagesUsd,
  priceBookFor,
  priceBookWithin,
  priceImageJobs,
  quoteSpendFor,
  RAISE_BUDGET_STEP,
  spendActionIsByok,
  spendIsByok,
  startAction,
  textRatesWithin,
  type ActionOutcome,
  type RunActionOptions,
  type StartedAction
} from './jobs.js';
import type { StudioContext, StudioSessionApi } from './types.js';
import { PLAN_WRITER_PASSES } from './writer.js';
import { resolveTextRoute } from './textModels.js';
import { quoteStyleRead } from './style/readRun.js';
import { styleKeptOps, stylePilotOf } from '../../../shared/comic/style/check.js';

const round4 = (n: number) => Math.round(n * 10_000) / 10_000;
const BUSY: ReadonlySet<string> = new Set(['queued', 'rendering']);
const hasArt = (page: ComicDoc['pages'][number]): boolean => !!page.render.asset;
const finished = (outcome: ActionOutcome): StartedAction => ({ outcome, done: Promise.resolve() });

// ── Kinds ────────────────────────────────────────────────────────────────────

/** What a plan kind needs from the comic as it stands (shared derivation), and which action runs each of its rows. */
export interface PlanKindSpec {
  needs(doc: ComicDoc, opts?: PlanNeedOpts): StepNeed[];
}

/** The plan kinds the server can offer and run. A later kind adds its entry here (and its rows' actions in stepAction). */
export const PLAN_KINDS: Record<WorkPlanKind, PlanKindSpec> = {
  run: { needs: runStepsFor },
  book: { needs: bookPlanFor }
};

/** What the server adds to the shared derivation: the drawings can be read (the flag admits this person, a reading model
 *  can run). */
export const planOptsFor = (ctx: Pick<StudioContext, 'caps' | 'keys'>): PlanNeedOpts => ({ styleRead: styleSamplesOn(ctx.caps) && !!resolveTextRoute('vision', ctx.keys) });

/** The steps a plan of this kind would hold now (empty when there is nothing to do). */
export const planNeedsFor = (kind: WorkPlanKind, doc: ComicDoc, opts: PlanNeedOpts = {}): StepNeed[] => PLAN_KINDS[kind]?.needs(doc, opts) ?? [];

/** The image spend a row runs, or null for a row that is not an image spend ('plan' runs the writer, 'read' the style
 *  read; 'ready' is free). */
export const stepAction = (step: Pick<WorkStep, 'kind'>): SpendAction | null => {
  switch (step.kind) {
    case 'sheets':
      return { type: 'render_sheets' };
    case 'pages':
      return { type: 'render_pages', includeCover: false };
    case 'cover':
      return { type: 'render_cover' };
    default:
      return null;
  }
};

// ── Prices ───────────────────────────────────────────────────────────────────

/** A row's charged quote now: `usd`, and `maxUsd` when its honest bound is higher (the writer's repair passes). */
interface StepQuote {
  usd: number;
  maxUsd?: number;
}

/** The comic has a page plan (its pages row is quoted from the plan, not from the asked page count). */
const isPlanned = (doc: ComicDoc) => doc.planStatus !== 'none' && doc.pages.length > 0;

/**
 * Price one row on the key that will run it, at real prices (the same quotes the steps' own gates make). `sheetsFirst`:
 * a sheets row runs before the pages row, so the pages quote leaves out the sheets a pages run would draw itself.
 */
async function quoteStep(ctx: StudioContext, kind: WorkStepKind, count: number | undefined, sheetsFirst: boolean): Promise<StepQuote> {
  const doc = ctx.session.doc;
  switch (kind) {
    case 'read':
      // The one price function of the read (the Look card's button and the draft's quote use it too).
      return { usd: quoteStyleRead(ctx).usd };
    case 'plan': {
      const pass = planPagesUsd(doc, spendIsByok(ctx.keys), { text: await textRatesWithin(ctx) });
      return { usd: pass, maxUsd: round4(PLAN_WRITER_PASSES * pass) };
    }
    case 'sheets':
      return { usd: (await quoteSpendFor(ctx, { type: 'render_sheets' })).usd };
    case 'pages': {
      if (!isPlanned(doc)) {
        // No plan yet: the pages the plan will be written for, at the page price (the writer's step comes first).
        const byok = spendActionIsByok(doc, { type: 'render_pages' }, ctx.keys);
        return { usd: priceImageJobs(doc, [{ kind: 'page', count: Math.max(1, count ?? 1), label: 'pages' }], byok, await priceBookFor(ctx)).usd };
      }
      const est = await quoteSpendFor(ctx, { type: 'render_pages', includeCover: false });
      const sheets = sheetsFirst ? est.lines.filter((l) => l.label === 'character sheets').reduce((sum, l) => sum + l.usd, 0) : 0;
      return { usd: round4(Math.max(0, est.usd - sheets)) };
    }
    case 'cover':
      return { usd: (await quoteSpendFor(ctx, { type: 'render_cover' })).usd };
    case 'ready':
    default:
      return { usd: 0 };
  }
}

/**
 * The rows of a fresh plan of this kind for these needs, priced now. A row with `room` (a book's character pictures)
 * prices the extra items into its at-most, at the same price each.
 */
export async function priceRunSteps(ctx: StudioContext, needs: readonly StepNeed[], kind: WorkPlanKind = 'run'): Promise<WorkStep[]> {
  const steps: WorkStep[] = [];
  for (const need of needs) {
    const sheetsFirst = needs.some((n) => n.kind === 'sheets') && need.kind === 'pages';
    const quote = await quoteStep(ctx, need.kind, need.count, sheetsFirst);
    const room = need.room && need.count ? need.room : 0;
    const roomMax = room ? round4(quote.usd + (quote.usd / need.count!) * room) : undefined;
    const max = Math.max(quote.maxUsd ?? 0, roomMax ?? 0);
    steps.push({
      id: newId('step'),
      kind: need.kind,
      label: stepLabel(need.kind, need.count, kind),
      ...(typeof need.count === 'number' ? { count: need.count } : {}),
      usd: quote.usd,
      ...(max > quote.usd ? { maxUsd: max } : {}),
      ...(room ? { room } : {}),
      status: 'todo'
    });
  }
  return steps;
}

/**
 * A book offer the payer cannot cover: the longest shorter book that would fit (`fits`), from the book lengths, at
 * about the same price per page (scaledBookTotal). Undefined when the balance is unknown or the book fits.
 */
export const shortBookOf = (steps: readonly WorkStep[], pages: number, budget: CreditBudget): WorkPlan['short'] | undefined => {
  if (!budget.known || fitsBudget(budget, planTotalUsd(steps))) return undefined;
  const fits = [...BOOK_LENGTHS].reverse().find((n) => n < pages && fitsBudget(budget, scaledBookTotal(steps, pages, n)));
  return fits ? { fits } : {};
};

/**
 * Fresh quotes of the rows still to run, by row id, on the same basis as their approved quotes: a row's honest bound
 * (the plan row's repair passes included). A row the comic no longer needs has no fresh quote.
 */
async function freshQuotes(ctx: StudioContext, plan: WorkPlan, needs: readonly StepNeed[]): Promise<Record<string, number>> {
  const fresh: Record<string, number> = {};
  const rest = remainingSteps(plan);
  for (const step of rest) {
    if (step.kind === 'ready' || !needs.some((n) => n.kind === step.kind)) continue;
    const sheetsFirst = step.kind === 'pages' && rest.some((s) => s.kind === 'sheets');
    const quote = await quoteStep(ctx, step.kind, needs.find((n) => n.kind === step.kind)?.count, sheetsFirst);
    fresh[step.id] = Math.max(quote.usd, quote.maxUsd ?? 0);
  }
  return fresh;
}

/** The row's bound: what the run may spend on it (its fresh quote when there is one). */
const rowBound = (step: WorkStep, fresh: Readonly<Record<string, number>>): number => fresh[step.id] ?? Math.max(step.usd, step.maxUsd ?? 0);

/** What the payer of this row has left (the writer pays on the text route; the drawing on the page model's key). */
async function rowBalance(ctx: StudioContext, step: WorkStep, needUsd: number): Promise<CreditBudget> {
  if (step.kind === 'plan' || step.kind === 'read') {
    const payer = textPayerOf(ctx.keys);
    if (!payer) return { known: false };
    return creditBudgetFor(ctx, payer, { needUsd, heldUsd: heldUsdFor(ctx.session, payer) });
  }
  return pageBalanceFor(ctx, needUsd);
}

/** The card footer's "left": a share for a governed person (never dollars), dollars for an own key, else nothing. */
const leftOf = (budget: CreditBudget): WorkPlan['left'] | undefined => {
  if (!budget.known) return undefined;
  if (budget.payer === 'allowance') return { pct: Math.round(budget.leftPct * 10) / 10 };
  return { usd: round4(budget.leftUsd) };
};

/**
 * What a person short of credit can do, in their payer's words (the usage CreditCard's): an own key tops up or switches
 * key; DreamStream's allowance has no self-serve top-up, so it asks for one or uses an own key.
 */
export const creditWays = (ctx: Pick<StudioContext, 'keys'> & Partial<Pick<StudioContext, 'caps' | 'session'>>, budget?: CreditBudget): string => {
  const ownKey = budget?.known ? budget.payer === 'own_key' : spendIsByok(ctx.keys);
  if (ownKey) return 'Top up or switch key';
  // A young creator on the allowance (owner decision #3): only a grown-up, never a top-up or an own key.
  return youngCreatorFor({ caps: ctx.caps }, ctx.session?.doc) ? 'Ask a grown-up for more' : 'Ask for a top-up or use your own key';
};

// ── Cards and stamps ─────────────────────────────────────────────────────────

/** The newest message holding the work_plan card of plan `planId`, with the card as stored. */
export const findWorkPlanCard = (doc: Pick<ComicDoc, 'conversation'>, planId: string): { msg: Msg; card: WorkPlanCard } | undefined => {
  for (let i = doc.conversation.length - 1; i >= 0; i -= 1) {
    const msg = doc.conversation[i];
    const card = msg.cards?.find((c): c is WorkPlanCard => c.type === 'work_plan' && c.planId === planId);
    if (card) return { msg, card };
  }
  return undefined;
};

/** The message_patch that stamps plan `planId`'s card (none when the card is not in the conversation, or stamped). */
const stampOps = (doc: ComicDoc, planId: string, closed: WorkPlanCardClosed): DocOp[] => {
  const found = findWorkPlanCard(doc, planId);
  if (!found || found.card.closed) return [];
  const cards = (found.msg.cards || []).map((c): Card => (c.type === 'work_plan' && c.planId === planId ? { ...found.card, closed } : c));
  return [{ op: 'message_patch', id: found.msg.id, patch: { cards } }];
};

/** The plan op plus, when it ends the plan's card's life, the card's stamp. */
const planOps = (doc: ComicDoc, plan: WorkPlan, closed?: WorkPlanCardClosed): DocOp[] => [
  { op: 'work_plan', plan },
  ...(closed ? stampOps(doc, plan.id, closed) : [])
];

/** "Plan 8 pages (≈ $0.03, up to $0.09) · Draw 8 pages (≈ $0.48) · Ready to publish (free)" in this person's terms. */
const rowsWords = (ctx: StudioContext, steps: readonly WorkStep[]): string => {
  const cost = costFormatterFor(ctx);
  return steps
    .map((s, i) => {
      const price = isPaidStep(s) ? `${cost.approx(s.usd)}${s.maxUsd && s.maxUsd > s.usd ? `, up to ${cost(s.maxUsd)}` : ''}` : 'free';
      return `${i + 1}. ${s.label} (${price})${s.checkpoint ? ', shows them first' : ''}`;
    })
    .join(' · ');
};

/** The run's own messages in this person's voice: a young creator reads everyday words ("pictures", never "panels"). */
const inVoice = (ctx: StudioContext, text: string): string => plainCopy(text, voiceFor(ctx, ctx.session.doc));

// ── Offer ────────────────────────────────────────────────────────────────────

/** The pages are being written right now (StudioSession.planning): nothing about the book can be approved meanwhile. */
const planningNow = (session: StudioSessionApi): boolean => !!(session as StudioSessionApi & { planning?: unknown }).planning;

/** The kind of offer this comic gets: its book until every page is drawn, then what is left to redraw. */
export const offerKindOf = (doc: ComicDoc): WorkPlanKind => (bookComplete(doc) ? 'run' : 'book');

type NoOffer = {
  ok: false;
  reason: string;
  /** Nothing paid is left to do. */
  over?: true;
  /** Somebody answered or replaced the plan while this one was being priced: nothing was committed. */
  raced?: true;
  /** Why nothing can be drawn at all (no key, no access to the model), for the person. */
  cards?: Card[];
};

export type ProposeResult = { ok: true; plan: WorkPlan; card: WorkPlanCard; summary: string; reason?: undefined } | (NoOffer & { plan?: undefined; card?: undefined; summary?: undefined });

interface OfferTerms {
  /** Why this fresh plan replaces a run that stopped (the card's headline). */
  stop?: WorkPlan['stop'];
  /** The running plan this offer replaces (its own stop): ended as 'replaced' in the same commit. */
  replacing?: WorkPlan;
  /** The fewest steps (not counting "Ready to publish") worth a card: 1 for a book and the rest of a run, 2 for a new run. */
  minSteps?: number;
  /** The rows of the offer (or the run) this one follows: what was ticked there stays ticked (keepTicks). */
  prior?: readonly WorkStep[];
}

interface OfferOpts extends OfferTerms, Pick<RunActionOptions, 'collectCard' | 'collectNextSteps' | 'origin' | 'runAt'> {
  /** The message beside the card (a director turn writes its own reply instead). */
  text?: (plan: WorkPlan) => string;
}

/** An offer priced and ready, nothing of it committed. */
interface PreparedOffer {
  ok: true;
  plan: WorkPlan;
  card: WorkPlanCard;
  summary: string;
  /** What puts it up under its own new card (the plan it replaces ends, its card is stamped), or null when the comic's
   *  plan is no longer the one this was priced beside: an Approve or Not now meanwhile wins. */
  ops(was?: WorkPlan['was']): DocOp[] | null;
  /** The same offer on the card that is up (its id, its rows' ids), [] when it says the same already; null as above.
   *  `was`: what a reply that leaves the card where it is changed about its price. */
  inPlace(was?: WorkPlan['was']): DocOp[] | null;
}

/** "Show me the pages before you draw" starts ticked for the voices that like to look first. */
const looksFirst = (ctx: StudioContext): boolean => {
  const voice = voiceFor(ctx, ctx.session.doc);
  return voice === 'balanced' || voice === 'detailed';
};

/**
 * The ticks of a fresh offer. "Show me the pages before you draw" belongs to the first paid row after the writing,
 * whatever that row is, and goes with the writing: once the pages are there, the person is looking at them. Any other tick
 * stays with its row's kind. The first row never has one (Approve is its stop).
 */
const keepTicks = (steps: WorkStep[], prior: readonly WorkStep[] | undefined, first: boolean): void => {
  const was = prior ? pagesFirstRow(prior) : undefined;
  const now = pagesFirstRow(steps);
  const kinds = new Set((prior ?? []).filter((s) => s.checkpoint && s !== was).map((s) => s.kind));
  const showFirst = was ? !!was.checkpoint : first;
  steps.forEach((s, i) => {
    if (i > 0 && isPaidStep(s) && (s === now ? showFirst || kinds.has(s.kind) : kinds.has(s.kind))) s.checkpoint = true;
  });
};

/**
 * Price an offer of this kind for the comic as it stands: the rows priced now, the balance in the footer. At least one
 * paid step; never for a handmade book (its bench has its own one Approve), never over a running plan (but its own stop),
 * and never when nothing could be drawn at all: the reason comes instead, before a cent goes on writing.
 */
async function prepareOffer(ctx: StudioContext, kind: WorkPlanKind, terms: OfferTerms = {}): Promise<PreparedOffer | NoOffer> {
  // The comic can change while its price is on the way (a length picked, somebody added): an offer is for the comic as it
  // is when it goes up, so it is priced again then. Three times at most; Approve checks the price once more anyway.
  for (let left = 2; ; left -= 1) {
    const priced = ctx.session.doc;
    const offer = await priceOffer(ctx, kind, terms);
    if (left <= 0 || sameToPrice(priced, ctx.session.doc)) return offer;
  }
}

/** Nothing an offer's rows and prices are read from has changed between these two states of the comic. */
const PRICED_FROM = ['brief', 'format', 'style', 'cast', 'places', 'pages', 'cover', 'settings', 'source', 'planStatus', 'book'] as const satisfies readonly (keyof ComicDoc)[];
const sameToPrice = (a: ComicDoc, b: ComicDoc): boolean => a === b || PRICED_FROM.every((key) => a[key] === b[key] || JSON.stringify(a[key]) === JSON.stringify(b[key]));

async function priceOffer(ctx: StudioContext, kind: WorkPlanKind, terms: OfferTerms): Promise<PreparedOffer | NoOffer> {
  const doc = ctx.session.doc;
  if (doc.handmade) return { ok: false, reason: 'A handmade book has its own Approve on its bench; it never gets a plan of work.' };
  const current = doc.workPlan;
  const replacing = !!current && !!terms.replacing && current.id === terms.replacing.id;
  if (current?.status === 'running' && !replacing) return { ok: false, reason: 'A plan of work is already running. It carries on by itself; Stop pauses it.' };
  const needs = planNeedsFor(kind, doc, planOptsFor(ctx));
  const real = needs.filter((n) => n.kind !== 'ready');
  if (!real.length) return { ok: false, over: true, reason: 'Nothing is left to do: the comic is drawn and current.' };
  if (real.length < (terms.minSteps ?? (kind === 'book' ? 1 : 2))) return { ok: false, reason: 'One step is left: start it directly (it states its cost), no plan needed.' };
  const blocked = replacing ? null : drawingBlocked(ctx);
  if (blocked) return { ok: false, reason: `Nothing can be drawn right now: ${blocked.text}`, cards: [blocked] };
  const steps = await priceRunSteps(ctx, needs, kind);
  keepTicks(steps, terms.prior, kind === 'book' && looksFirst(ctx));
  if (!steps.some(isPaidStep)) return { ok: false, over: true, reason: 'Every step is free: just do them, no approval needed.' };
  const balance = await pageBalanceFor(ctx, planTotalUsd(steps));
  const left = leftOf(balance);
  // A shorter book is only offered while its pages are still to be written: after that the length is the pages.
  const over = kind === 'book' ? shortBookOf(steps, bookPagesOf(doc, steps), balance) : undefined;
  const short = over && !steps.some((s) => s.kind === 'plan') ? {} : over;
  const now = Date.now();
  const card: WorkPlanCard = { type: 'work_plan', id: newId('card'), planId: newId('wp'), kind, steps };
  const plan: WorkPlan = {
    id: card.planId,
    kind,
    status: 'proposed',
    steps,
    createdAt: now,
    cardId: card.id,
    ...(terms.stop ? { stop: terms.stop } : {}),
    ...(left ? { left } : {}),
    ...(short ? { short } : {})
  };
  // Read again at commit time: the plan this one was priced beside is still the comic's, unanswered.
  const beside = (): boolean => {
    const at = ctx.session.doc.workPlan;
    return (at?.id ?? null) === (current?.id ?? null) && (at?.status ?? null) === (current?.status ?? null);
  };
  const cost = costFormatterFor(ctx);
  return {
    ok: true,
    plan,
    card,
    summary: `${kind === 'book' ? 'The Book card' : 'Plan of work'} offered (${steps.length} steps, ${cost.approx(planTotalUsd(steps))}${planMaxUsd(steps) > planTotalUsd(steps) ? `, at most ${cost(planMaxUsd(steps))}` : ''}): ${rowsWords(ctx, steps)}.`,
    ops: (was) => {
      if (!beside()) return null;
      const before = ctx.session.doc;
      const old = before.workPlan;
      const ends = !!old && (old.status === 'proposed' || old.status === 'paused' || replacing);
      // The plan card older comics have (a gate for every page still to draw) gives way to the Book card.
      const gate = openPlanGate(before);
      return [
        ...(old && ends ? planOps(before, { ...old, status: 'replaced', ...(replacing && terms.stop ? { stop: terms.stop } : {}) }, 'replaced') : []),
        ...(gate ? [{ op: 'gate', gate: { ...gate, status: 'declined' } } as DocOp, ...gateStampOps(before, gate.id, gateClosedFor(gate, 'replaced', 'system', now))] : []),
        { op: 'work_plan', plan: was ? { ...plan, was } : plan }
      ];
    },
    inPlace: (was) => {
      const at = ctx.session.doc.workPlan;
      if (!at || !beside() || at.status !== 'proposed' || at.kind !== kind) return null;
      const unchanged =
        sameRows(steps, at.steps) &&
        steps.every((s, i) => s.label === at.steps[i].label && !!s.checkpoint === !!at.steps[i].checkpoint) &&
        JSON.stringify(left ?? null) === JSON.stringify(at.left ?? null) &&
        JSON.stringify(short ?? null) === JSON.stringify(at.short ?? null);
      if (unchanged) return [];
      // Rows keep their ids where the kind is the same, so what is ticked on the open card stays on its row.
      const ids = new Map(at.steps.map((s) => [s.kind, s.id]));
      const next: WorkPlan = { ...at, steps: steps.map((s) => ({ ...s, id: ids.get(s.kind) ?? s.id })) };
      delete next.left;
      delete next.short;
      if (left) next.left = left;
      if (short) next.short = short;
      // "It went from … to …" was about another total.
      if (planTotalUsd(next.steps) !== planTotalUsd(at.steps)) delete next.was;
      if (was) next.was = was;
      return [{ op: 'work_plan', plan: next }];
    }
  };
}

/** What stands beside an offer that comes in a message of its own. */
const offeredText = (kind: WorkPlanKind): string =>
  `${kind === 'book' ? 'Here is your book.' : 'Here is what happens next.'} Nothing is spent until you approve.`;

/**
 * Offer a plan of this kind, on a card of its own. A plan still offered or paused is replaced (its card is stamped
 * 'replaced'); a running plan is never replaced from here. When somebody answered the comic's plan while this one was
 * being priced, nothing is committed (`raced`).
 */
export async function proposeWorkPlan(ctx: StudioContext, kind: WorkPlanKind, opts: OfferOpts = {}): Promise<ProposeResult> {
  const offer = await prepareOffer(ctx, kind, opts);
  if (offer.ok === false) return offer;
  const ops = offer.ops();
  if (!ops) return { ok: false, raced: true, reason: 'The plan was answered meanwhile, so this one was not offered.' };
  const { plan, card, summary } = offer;
  const say: RunActionOptions = {
    confirmed: false,
    origin: opts.origin ?? 'job',
    ...(opts.collectCard ? { collectCard: opts.collectCard } : {}),
    ...(opts.collectNextSteps ? { collectNextSteps: opts.collectNextSteps } : {}),
    ...(opts.runAt !== undefined ? { runAt: opts.runAt } : {})
  };
  commitWithMessage(ctx, say, ops, inVoice(ctx, opts.text ? opts.text(plan) : offeredText(kind)), [card]);
  return { ok: true, plan, card, summary };
}

/** The pages a book plan draws (its pages row), else the comic's page count. */
const bookPagesOf = (doc: ComicDoc, steps: readonly WorkStep[]): number =>
  steps.find((s) => s.kind === 'pages')?.count ?? Math.max(1, Math.round(doc.format.pageCount || 1));

export interface BookRefresh {
  /** The card that is up says something new now (or is closed). */
  changed: boolean;
  /** Nothing paid is left (every page is drawn, or nothing can be drawn as it is): the offer is over. */
  closed: boolean;
  wasUsd?: number;
  nowUsd?: number;
}

/**
 * Price the offered book (or the rest of one that stopped, kind 'run') again IN PLACE, under the same plan id and card,
 * after a free change (a Look, Length or Characters pick, a page moved, an Undo): no message, no new card, and what was
 * ticked stays ticked. An offer with nothing paid left closes. Nothing when no plan is offered or nothing changed. The rest
 * of a stopped book keeps its rows while a picture is being drawn (its card waits, offerWaits) and follows when that draw
 * has ended, with what really came of it: a page that failed is still to draw. Never throws: a failed re-quote leaves the
 * offer as it was, and Approve re-checks it anyway.
 */
export async function refreshOfferedBook(ctx: StudioContext): Promise<BookRefresh> {
  const same: BookRefresh = { changed: false, closed: false };
  try {
    const plan = ctx.session.doc.workPlan;
    if (!plan || plan.status !== 'proposed') return same;
    const drawing = () => plan.kind === 'run' && picturesInWork(ctx.session.doc);
    if (drawing()) return same;
    const wasUsd = planTotalUsd(plan.steps);
    // Every page of a book is drawn: only a cover may be left, and it has its own button. The rest of a run is offered for it.
    if (plan.kind === 'book' && bookComplete(ctx.session.doc)) {
      closeOfferedBook(ctx, 'nothing_left');
      return { changed: true, closed: true, wasUsd };
    }
    const offer = await prepareOffer(ctx, plan.kind, { prior: plan.steps, minSteps: 1 });
    if (drawing()) return same;
    if (offer.ok === false) {
      if (!offer.over || !offeredPlan(ctx, plan.id)) return same;
      closeOfferedBook(ctx, 'nothing_left');
      return { changed: true, closed: true, wasUsd };
    }
    const ops = offer.inPlace();
    if (!ops?.length) return same;
    ctx.session.commit(ops, { origin: 'job' });
    return { changed: true, closed: false, wasUsd, nowUsd: planTotalUsd(offer.plan.steps) };
  } catch (err) {
    logger.warn('comic_work_plan_refresh_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return same;
  }
}

/** What ends an offered book: its plan reads 'replaced', and its card with it. */
const closeOps = (doc: ComicDoc, plan: WorkPlan): DocOp[] => planOps(doc, { ...plan, status: 'replaced' }, 'replaced');

/**
 * The offered plan is over without an answer: its pages started drawing another way (an older card's Approve, a button on
 * the board), or nothing paid is left of it. Nothing happens to a plan that is running, paused or answered.
 */
export function closeOfferedBook(ctx: StudioContext, why: 'drawing_started' | 'nothing_left'): void {
  const plan = ctx.session.doc.workPlan;
  if (!plan || plan.status !== 'proposed') return;
  ctx.session.commit(closeOps(ctx.session.doc, plan), { origin: 'job' });
  logger.info('comic_book_offer_closed', { projectId: ctx.projectId, why });
}

/**
 * Pages or the cover started drawing outside the plan (a button on the board, an older card's Approve): an offered book
 * covers only what is left, in place, and closes when that is nothing but a cover. Never throws.
 */
export async function bookDrawingStarted(ctx: StudioContext): Promise<void> {
  const doc = ctx.session.doc;
  if (doc.workPlan?.status !== 'proposed') return;
  if (doc.workPlan.kind === 'book' && doc.pages.length && !pageTargets(doc).length) closeOfferedBook(ctx, 'drawing_started');
  else await refreshOfferedBook(ctx);
}

/** A story to make a book of: anything written down about it. */
export const hasStory = (doc: ComicDoc): boolean =>
  !!(doc.brief.premise?.trim() || doc.brief.logline?.trim() || doc.source.script?.trim() || doc.cast.length || doc.pages.length || doc.brief.notes.length);

/** What the reply that moves the card says changed its price: the pages, the characters, the look, else just the price. */
const wasOf = (before: ComicDoc, was: WorkPlan, now: ComicDoc, next: WorkPlan): WorkPlan['was'] | undefined => {
  if (!offerDiffers(was, next) || planTotalUsd(was.steps) === planTotalUsd(next.steps)) return undefined;
  const usd = planTotalUsd(was.steps);
  const count = (steps: readonly WorkStep[], kind: WorkStepKind) => steps.find((s) => s.kind === kind)?.count ?? 0;
  // More of something explains a higher price and fewer a lower one; the other way round it explains nothing.
  const dearer = planTotalUsd(next.steps) > usd;
  const explains = (kind: WorkStepKind) => {
    const [a, b] = [count(was.steps, kind), count(next.steps, kind)];
    return b > 0 && a !== b && b > a === dearer;
  };
  if (explains('pages')) return { usd, reason: 'pages', n: count(next.steps, 'pages') };
  if (explains('sheets')) return { usd, reason: 'characters', n: count(next.steps, 'sheets') };
  // The writing is done and paid for: a lower price is what anyone expects, so nothing is said.
  if (!dearer && was.steps.some((s) => s.kind === 'plan') && !next.steps.some((s) => s.kind === 'plan')) return undefined;
  const look = (d: ComicDoc) => JSON.stringify([d.style.spec ?? '', d.style.presetId ?? '', d.style.lead ?? '']);
  return { usd, reason: look(before) !== look(now) ? 'look' : 'price' };
};

/** "Approve", "make it", "draw it all", "where is my book?": a few typed words that are really the card's button. */
const CARD_WORDS_RE =
  /^(?:(?:ok(?:ay)?|yes|yeah|sure|please|now|so|and|just)[\s,.!]+)*(?:i )?(?:approved?(?: (?:it|this|that|all|everything))?|make it|draw it(?: all)?|draw (?:them|everything)|show (?:me )?(?:my|the) (?:book|price)(?: card)?|where(?:'s| is) (?:my|the) (?:book|card|button))(?:[\s,.!?]+(?:please|now|then))*[\s,.!?]*$/i;
/** A bare yes, after a reply that asked nothing else. */
const YES_RE = /^(?:(?:yes|yeah|yep|yup|sure|ok(?:ay)?|go ahead|go|do it|please|let'?s go|sounds good|perfect|great)(?:[\s,.!]+|$)){1,4}$/i;

/** Card words that are also a yes to whatever was just asked ("yes, draw it", "make it"). */
const YES_WORDS_RE = /^(?:ok(?:ay)?|yes|yeah|sure)\b|^(?:make|draw) it[\s,.!?]*$/i;
/** The reply asked the person something: a question mark in any script, or a card of its own that waits for an answer. */
const replyAsks = (doc: ComicDoc, said: Msg): boolean =>
  /[?\u061F\uFF1F]/.test(`${said.text ?? ''}${said.more ?? ''}`) || !!said.cards?.some((c) => c.type !== 'work_plan' && isBlockingCard(c, doc));

/** The whole message is what the Book card says or does ("approve", "draw everything", "how much will it cost?"). */
const saysBook = (doc: ComicDoc, text: string): boolean => {
  const t = text.replace(/[’‘]/g, "'").trim();
  if (!t || doc.handmade || bookComplete(doc)) return false;
  const said = [...doc.conversation].reverse().find((m) => m.role === 'assistant');
  // Right after a question a yes is the answer to it: the Director reads it.
  const asked = !!said && replyAsks(doc, said);
  if (CARD_WORDS_RE.test(t) || asksWholeBook(t)) return !(asked && YES_WORDS_RE.test(t));
  if (!offerOpen(doc) || !YES_RE.test(t)) return false;
  // Not every language marks its questions: a bare yes is for the card only when the reply it answers carries the card.
  return !asked && !!said?.cards?.some((c) => c.type === 'work_plan' && c.planId === doc.workPlan?.id);
};

/**
 * The person typed what the Book card's button says, or asked something about what the book costs. Typed words never
 * spend: the card comes up under the reply, and its button is the Approve. Not for a finished comic (nothing to approve).
 */
export const asksForBook = (doc: ComicDoc, text: string): boolean => {
  if (saysBook(doc, text)) return true;
  const t = text.trim();
  return t.length <= 160 && !doc.handmade && !bookComplete(doc) && PRICE_QUESTION_RE.test(t) && (/\?/.test(t) || /^(?:how much|what|price|cost|quote|estimate)\b/i.test(t));
};

/**
 * With no card up, whether these words would just start the drawing, as the person set it: "never ask", or a comic whose
 * pages were already approved and cost less than the spends they are asked about. The Director's own draw answers then
 * (a question about the price, or for the card, never does).
 */
const startsAtOnce = async (ctx: StudioContext, text: string): Promise<boolean> => {
  const doc = ctx.session.doc;
  const governed = neverAskOffFor(ctx);
  if (confirmPolicyFor(doc.settings, governed) === 'never') return true;
  if (!doc.pages.length || PRICE_QUESTION_RE.test(text) || /\b(?:show|where)\b/i.test(text)) return false;
  const action = { type: 'render_pages' } as const;
  return !gateDecision(doc, await quoteSpendFor(ctx, action), false, { pendingUsd: pendingUsdOf(ctx.session), action, governed });
};

/**
 * "Approve", "draw everything", "show my book": the Book card is the whole answer, so it comes at once and for free, with
 * no Director reply. False (the Director answers) without a story, while another approval or a run has the comic, when
 * nothing is left to offer, for an account that cannot spend, or with no card up where the drawing would just start.
 */
export async function answerWithBook(ctx: StudioContext, text: string): Promise<boolean> {
  const doc = ctx.session.doc;
  const last = doc.workPlan;
  if (!saysBook(doc, text) || !hasStory(doc) || last?.status === 'running' || last?.status === 'paused') return false;
  if (doc.gate?.status === 'open' && !openPlanGate(doc)) return false;
  if (spendBlockedOf(ctx)) return false;
  let offer: PreparedOffer | NoOffer;
  try {
    if (!offerOpen(doc) && (await startsAtOnce(ctx, text))) return false;
    offer = await prepareOffer(ctx, 'book', last ? { prior: last.steps } : {});
  } catch (err) {
    logger.warn('comic_book_offer_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return false;
  }
  const ops = offer.ok ? offer.ops() : null;
  if (!offer.ok || !ops) return false;
  const at = Date.now();
  ctx.session.commit([
    { op: 'message', msg: { id: newId('msg'), role: 'user', text, at } },
    ...ops,
    { op: 'message', msg: { id: newId('msg'), role: 'assistant', text: inVoice(ctx, offeredText('book')), at: at + 1, cards: [offer.card] } }
  ]);
  return true;
}

/** What a Director turn did that decides whether its reply carries the Book card. */
export interface ReplyFacts {
  /** The comic as the turn found it. */
  before: ComicDoc;
  /** The reply's own cards so far. */
  cards: readonly Card[];
  /** The reply asks the person something: the card comes with the answer. */
  asks?: boolean;
  /** Pages were written, or their number changed, in this turn. */
  planned?: boolean;
  /** The person asked for the drawing, its price or the card, or the Director did for them. */
  wanted?: boolean;
  /**
   * The reply is about something else the person asked for (a drawing that started, the Director's view, a recap): an
   * open card is priced again where it is, and the comic's first one waits for the next reply.
   */
  aside?: boolean;
  /** Stopped, refused or failed: an open card still follows what already changed, but no new one is brought up. */
  cut?: boolean;
}

export interface ReplyOffer {
  /** The book changed in this turn (its card moves with the reply, or was closed). */
  changed: boolean;
  /** The Book card, when this reply carries it. */
  cards: Card[];
  /** Committed together with the reply, never before it: a card can't be up without its plan, or a plan without its card. */
  ops: DocOp[];
  state: 'none' | 'offered' | 'moved' | 'same' | 'asks' | 'closed';
  /** The card stays further up and its price moved in this turn: the reply says so, in this person's cost words. */
  note?: string;
}

/** "3 characters to draw now, so your book went from about $0.88 to about $1.04." Nothing when both read the same. */
const movedPriceNote = (ctx: StudioContext, was: WorkPlan['was'], nowUsd: number): string | undefined => {
  if (!was) return undefined;
  const cost = costFormatterFor(ctx);
  const [from, to] = [cost(was.usd), cost(nowUsd)];
  if (from === to) return undefined;
  const why =
    was.reason === 'pages' && was.n
      ? `It has ${was.n} page${was.n === 1 ? '' : 's'} to draw now, so your book`
      : was.reason === 'characters' && was.n
        ? `${was.n} character${was.n === 1 ? '' : 's'} to draw now, so your book`
        : was.reason === 'look'
          ? 'With the new look your book'
          : 'The price of your book';
  return `${why} went from ${from} to ${to}.`;
};

const NO_REPLY_OFFER: ReplyOffer = { changed: false, cards: [], ops: [], state: 'none' };

/**
 * The one offer at the end of a Director turn (docs/features/simple-creation.md § One offer). Nothing is committed here:
 * the caller commits `ops` with its reply, with no await in between (the plan was read again as they were made).
 *   handmade, running or paused     nothing (a paused one, when the person asked for the drawing: a fresh card replaces it);
 *   what is left of the book, while
 *   a picture is being drawn        the card stays as it is: the end of that draw says what is left (refreshOfferedBook);
 *   nothing paid left               the open card closes;
 *   the reply asks something        no card in it (the open one is priced again where it is);
 *   the book changed, or the person
 *   asked for it                    the card moves into this reply, under a new plan id (the old card's Approve is over);
 *   nothing changed                 the card stays where it is (the reply gets the free "See your book");
 *   none was ever offered           the comic's first card, once there is a story and nothing is drawn;
 *   the reply is about something
 *   else they asked for             the card stays, priced again; a first one waits for the next reply.
 * After "Not now" it only comes back when the person asks or pages are written. An account that cannot spend gets none.
 */
export async function offerForReply(ctx: StudioContext, facts: ReplyFacts): Promise<ReplyOffer> {
  try {
    const start = ctx.session.doc;
    const last = start.workPlan ?? null;
    if (start.handmade || last?.status === 'running' || (last?.status === 'paused' && !facts.wanted)) return NO_REPLY_OFFER;
    const open = last?.status === 'proposed' ? last : null;
    const stands = () => {
      const now = ctx.session.doc.workPlan;
      return (now?.id ?? null) === (last?.id ?? null) && (now?.status ?? null) === (last?.status ?? null);
    };
    const asks = !!facts.asks || facts.cards.some((c) => c.type !== 'work_plan' && c.type !== 'gate' && isBlockingCard(c, start));
    const drawing = () => open?.kind === 'run' && picturesInWork(ctx.session.doc);
    const asItIs: ReplyOffer = { ...NO_REPLY_OFFER, state: asks ? 'asks' : 'same' };
    if (drawing()) return asItIs;
    if (!open) {
      // The first card of the comic: the voices on, a story, nothing drawn, and nobody said "Not now" to its price.
      const declined = last?.status === 'declined' || (start.gate?.status === 'declined' && !start.gate.closedReason && start.gate.action.type === 'render_pages');
      const untouched = !start.pages.some((p) => hasArt(p) || BUSY.has(p.render.status));
      const first = simpleOn(ctx.caps) && !facts.cut && !facts.aside && !declined && untouched && last?.status !== 'done' && hasStory(start);
      // Pages written before anything is drawn, or a comic that grew or shrank: never each small rewrite of a comic whose
      // drawing was already approved (its changed pages are redrawn one by one).
      const written = !!facts.planned && !bookComplete(start) && ((untouched && start.planStatus === 'draft') || start.pages.length !== facts.before.pages.length);
      if (asks || spendBlockedOf(ctx) || !(facts.wanted || written || first)) return NO_REPLY_OFFER;
    }
    if (open?.kind === 'book' && bookComplete(start)) return { ...NO_REPLY_OFFER, changed: true, ops: closeOps(start, open), state: 'closed' };
    const kind = offerKindOf(start);
    const offer = await prepareOffer(ctx, kind, { ...(open ? { minSteps: 1 } : {}), ...(last ? { prior: last.steps } : {}) });
    if (drawing()) return asItIs;
    const doc = ctx.session.doc;
    if (offer.ok === false) {
      if (open && offer.over && stands()) return { ...NO_REPLY_OFFER, changed: true, ops: closeOps(doc, open), state: 'closed' };
      // Nothing can be drawn (no key, no access to the model): the reply says why, once, beside what was planned.
      return !open && offer.cards && !facts.cut ? { ...NO_REPLY_OFFER, cards: offer.cards } : NO_REPLY_OFFER;
    }
    if (!open) {
      const ops = offer.ops();
      return ops ? { changed: true, cards: [offer.card], ops, state: 'offered' } : NO_REPLY_OFFER;
    }
    // The card as the person saw it when they wrote: a price that moved in the middle of the turn is this reply's news.
    const seen = facts.before.workPlan?.id === open.id ? facts.before.workPlan : open;
    const changed = !!facts.planned || offerFaceOf(facts.before) !== offerFaceOf(doc) || offerDiffers(seen, offer.plan);
    const aside = !!facts.aside && !facts.wanted && !facts.planned;
    if (asks || aside || !(changed || facts.wanted)) {
      // No card in this reply, so a price that moved is said in it: it never changes further up without a word.
      const was = wasOf(facts.before, seen, doc, offer.plan);
      const ops = offer.inPlace(was);
      const note = ops?.length && !facts.cut ? movedPriceNote(ctx, was, planTotalUsd(offer.plan.steps)) : undefined;
      return { ...NO_REPLY_OFFER, changed, ops: ops ?? [], state: asks ? 'asks' : 'same', ...(note ? { note } : {}) };
    }
    const ops = offer.ops(wasOf(facts.before, seen, doc, offer.plan));
    return ops ? { changed, cards: [offer.card], ops, state: 'moved' } : NO_REPLY_OFFER;
  } catch (err) {
    logger.warn('comic_book_offer_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return NO_REPLY_OFFER;
  }
}

/**
 * The offer once pages are written (planPages): the Book card, with the price of drawing them and the one Approve. In a
 * Director turn nothing is committed here: the end of the turn brings the card with the reply (offerForReply). Outside one
 * (the button, a background draft) the plan goes up now and its card is returned for the message that shows the pages; a
 * restart in between puts the card up again (session.ts recoveryOps). Null when there is nothing to offer: a handmade book
 * draws page 1 first, a running or paused plan carries its own approval, every page is drawn, or the comic was drawn from
 * before and kept its length (`grown`: it gained or lost pages). `steps`: what is free to do first, never a second paid
 * button beside the card. `gate` is never set (the plan card older comics have was one).
 */
export async function offerAfterPages(
  ctx: StudioContext,
  opts: Pick<RunActionOptions, 'collectCard' | 'origin'>,
  how: { assertActive?: () => void; grown?: boolean } = {}
): Promise<{ cards: Card[]; steps: NextStep[]; gate?: Gate } | null> {
  const prices = await priceBookFor(ctx);
  how.assertActive?.();
  const doc = ctx.session.doc;
  const last = doc.workPlan;
  if (doc.handmade || !doc.pages.length || last?.status === 'running' || last?.status === 'paused' || bookComplete(doc)) return null;
  const open = last?.status === 'proposed';
  if (!open && !how.grown && (doc.planStatus !== 'draft' || doc.pages.some((p) => hasArt(p) || BUSY.has(p.render.status)))) return null;
  const free = () => nextStepsFor(ctx.session.doc, { byok: spendIsByok(ctx.keys), prices }).filter((s) => !startsBookWork(s) && (!s.action || s.action.type === 'patch'));
  if (opts.collectCard) return { cards: [], steps: free() };
  const offer = await prepareOffer(ctx, 'book', last ? { prior: last.steps } : {});
  how.assertActive?.();
  if (offer.ok === false) {
    if (open && offer.over) closeOfferedBook(ctx, 'nothing_left');
    return offer.cards ? { cards: offer.cards, steps: free() } : null;
  }
  const ops = offer.ops();
  if (!ops) return null;
  ctx.session.commit(ops, { origin: opts.origin === 'director' ? 'director' : 'job' });
  return { cards: [offer.card], steps: free() };
}

/** "Show my book" after "Not now" (offer_book): the same offer again, priced now, on a card of its own. Free. */
export async function offerBookAgain(ctx: StudioContext, opts: RunActionOptions): Promise<StartedAction> {
  const last = ctx.session.doc.workPlan;
  if (last?.status === 'proposed') return finished({ status: 'done', message: 'Your book is up. Nothing is spent until you approve.' });
  if (last?.status === 'running' || last?.status === 'paused') return finished({ status: 'done', message: 'Your comic is being made.' });
  const kind = offerKindOf(ctx.session.doc);
  const offer = await proposeWorkPlan(ctx, kind, { origin: 'job', minSteps: 1, ...(last ? { prior: last.steps } : {}), ...(opts.runAt !== undefined ? { runAt: opts.runAt } : {}) });
  if (offer.ok !== false) return finished({ status: 'done', message: offeredText(kind) });
  if (offer.raced) return finished({ status: 'done', message: 'Your book is up. Nothing is spent until you approve.' });
  const text = offer.over ? 'Everything is drawn. Nothing was spent.' : (offer.cards?.[0] as { text?: string } | undefined)?.text ?? 'There is nothing to draw right now. Nothing was spent.';
  commitWithMessage(ctx, { ...opts, origin: 'job' }, [], text, offer.cards ?? [noticeCard('info', text)]);
  return finished({ status: 'nothing', message: text, nextSteps: [] });
}

// ── Approve, decline, resume ─────────────────────────────────────────────────

type ApproveAction = Extract<StudioAction, { type: 'approve_work_plan' }>;

/** The checkpoints the person ticked: ids of this plan's rows that offer one (a paid row after the first). */
const tickedCheckpoints = (plan: WorkPlan, raw: unknown): Set<string> => {
  const ids = Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string').slice(0, plan.steps.length) : [];
  return new Set(ids.filter((id) => plan.steps.some((s, i) => s.id === id && i > 0 && isPaidStep(s))));
};

/** The card's own refusal, as a notice the person sees (nothing started). */
const refuse = (ctx: StudioContext, opts: RunActionOptions, message: string, code?: Extract<ActionOutcome, { status: 'blocked' }>['code']): StartedAction => {
  commitWithMessage(ctx, { ...opts, origin: 'job' }, [], message, [noticeCard('info', message)]);
  return finished({ status: 'blocked', message, ...(code ? { code } : {}) });
};

/** The comic's plan while it is still offered as `planId` (null once anything answered or replaced it). */
const offeredPlan = (ctx: StudioContext, planId: string): WorkPlan | null => {
  const plan = ctx.session.doc.workPlan;
  return plan && plan.id === planId && plan.status === 'proposed' ? plan : null;
};

/** An Approve that lost a race (a second tap, another tab's Approve or Not now meanwhile): nothing more starts. */
const lateApprove = (ctx: StudioContext, opts: RunActionOptions, planId: string): StartedAction => {
  const plan = ctx.session.doc.workPlan;
  if (plan && plan.id === planId && plan.status === 'running') return finished({ status: 'done', message: RUNNING_TEXT });
  return refuse(ctx, opts, ANSWERED_TEXT, 'CONFLICT');
};

const RUNNING_TEXT = 'Your comic is already being made.';
const ANSWERED_TEXT = 'That card was already answered. Nothing was started.';

/**
 * Approve: the one approval of the whole plan. Checked first, nothing started on a refusal: the plan is still the
 * comic's offered plan; the quote the card showed still holds (else a fresh card, priced now); the comic still needs
 * what the plan does (else a fresh card); the payer has enough for the total (MA's check: else MA's words and a fresh
 * card with what is left); the at-most total fits the comic's budget cap (else "Raise the budget"). The plan is read
 * again after every await (the quotes and the balance are network reads): a second tap or another tab that answered it
 * meanwhile wins, and a card re-quoted meanwhile (a free pick) is offered again, priced now, so the run always starts
 * from the rows these checks priced. A fresh card keeps the checkpoints ticked on this one.
 */
export async function approveWorkPlan(ctx: StudioContext, action: ApproveAction, opts: RunActionOptions): Promise<StartedAction> {
  const plan = ctx.session.doc.workPlan;
  if (!plan || plan.id !== action.planId) return refuse(ctx, opts, 'A newer price replaced this one. Nothing was started.', 'CONFLICT');
  if (plan.status === 'running') return finished({ status: 'done', message: RUNNING_TEXT });
  if (plan.status !== 'proposed') return refuse(ctx, opts, ANSWERED_TEXT, 'CONFLICT');
  // The card shows one line instead of its button while the book waits for something (offerWaits); a tab that still had
  // the button hears the same.
  const wait = () => offerWaits(ctx.session.doc, { planning: planningNow(ctx.session) });
  const waits = wait();
  if (waits) return refuse(ctx, opts, `${OFFER_WAIT_WORDS[waits]} Nothing was started.`, 'CONFLICT');
  // Nothing can be drawn at all (no key, no access to the model): said now, never after the writing was paid for.
  const blocked = drawingBlocked(ctx);
  if (blocked) return refuse(ctx, opts, blocked.text);
  const runAt = typeof opts.runAt === 'number' && Number.isFinite(opts.runAt) ? opts.runAt : Date.now();
  // The checkpoints as the card shows them now (it opens with the ones a replaced card carried, ticked): a fresh card
  // offered instead of a run keeps them, by row kind.
  const ticked = tickedCheckpoints(plan, action.checkpoints);
  const asTicked = plan.steps.map(({ checkpoint: _was, ...s }): WorkStep => (ticked.has(s.id) ? { ...s, checkpoint: true } : s));
  // The rest of a plan whose first rows were done another way meanwhile is still worth one card (1 step).
  const offerOpts = { origin: 'job' as const, runAt, prior: asTicked, minSteps: 1 };

  // The quote the card showed (a card for an older version of this plan, or a client that sent none, re-quotes).
  const shown = typeof action.quotedUsd === 'number' && Number.isFinite(action.quotedUsd) ? action.quotedUsd : null;
  const needs = planNeedsFor(plan.kind, ctx.session.doc, planOptsFor(ctx));
  const fresh = await freshQuotes(ctx, plan, needs);
  if (!offeredPlan(ctx, plan.id)) return lateApprove(ctx, opts, plan.id);
  const reason: WorkPlanStopReason | null =
    shown === null || priceMoved(shown, planTotalUsd(plan.steps)) ? 'price' : nextMoveStop(plan, needs, fresh);
  // A moved plan is offered again, priced now, with the checkpoints carried; nothing starts.
  const offerAgain = async (why: 'grew' | 'price'): Promise<StartedAction> => {
    const offered = await proposeWorkPlan(ctx, plan.kind, {
      ...offerOpts,
      stop: { reason: why, at: Date.now() },
      text: () => `${stopHeadline(why)} since this card came up, so nothing started. Here it is again, priced now.`
    });
    if (offered.ok === false) return offered.raced ? lateApprove(ctx, opts, plan.id) : endOffer(ctx, opts, plan.id, offered);
    return finished({ status: 'blocked', message: 'The price changed since this card came up. A new card is up. Nothing was started.', code: 'CONFLICT' });
  };
  if (reason === 'grew' || reason === 'price') return offerAgain(reason);

  // MA's check on the whole plan before anything starts.
  const total = planTotalUsd(plan.steps);
  const balance = await pageBalanceFor(ctx, total);
  if (!offeredPlan(ctx, plan.id)) return lateApprove(ctx, opts, plan.id);
  if (balance.known && !fitsBudget(balance, total)) {
    const words = shortCreditText(balance, { what: plan.kind === 'book' ? 'your book' : 'this', usd: total }, costFormatterFor(ctx), undefined, { young: youngCreatorFor(ctx, ctx.session.doc) });
    const text = `${words.text} ${creditWays(ctx, balance)}, then approve.`;
    const offered = await proposeWorkPlan(ctx, plan.kind, { ...offerOpts, stop: { reason: 'credit', at: Date.now() }, text: () => text });
    logger.info('comic_work_plan_credit_short', { projectId: ctx.projectId, at: 'approve' });
    if (offered.ok === false) return offered.raced ? lateApprove(ctx, opts, plan.id) : endOffer(ctx, opts, plan.id, offered);
    return finished({ status: 'blocked', message: words.outcome, code: 'BILLING_DENIED' });
  }

  // The comic's budget cap: the at-most total must fit before anything starts.
  const max = planMaxUsd(plan.steps);
  const cap = budgetOf(ctx.session.doc.settings);
  if (cap !== undefined && round4(ctx.session.doc.spend.totalUsd + pendingUsdOf(ctx.session) + max) > cap + 1e-9) {
    const cost = costFormatterFor(ctx);
    const text = `This would go over the budget you set for this comic (at most ${cost(max)}), so nothing started. Raise the budget, then approve.`;
    commitWithMessage(ctx, { ...opts, origin: 'job' }, [], text, [noticeCard('info', text)], [RAISE_BUDGET_STEP]);
    return finished({ status: 'blocked', message: text, code: 'BUDGET_EXCEEDED' });
  }

  // The plan as it stands now (nothing below awaits after this read). Its rows must still be the ones the checks above
  // priced: a free pick meanwhile (Length, Characters, Look, or a Director turn) re-quotes an offered card in place
  // (refreshOfferedBook), and the person approved the rows and the price they saw, not the new ones. Moved rows are
  // offered again, priced now, as a moved quote is; the run, its ceiling and the checks always read the same rows.
  const current = offeredPlan(ctx, plan.id);
  if (!current) return lateApprove(ctx, opts, plan.id);
  if (!sameRows(current.steps, plan.steps)) return offerAgain('price');
  // A look asked for, or pages being written again, while the checks above were out: the book waits, nothing starts.
  const late = wait();
  if (late) return refuse(ctx, opts, `${OFFER_WAIT_WORDS[late]} Nothing was started.`, 'CONFLICT');
  const running: WorkPlan = {
    ...current,
    status: 'running',
    steps: current.steps.map((s) => {
      const { checkpoint: _was, ...rest } = s;
      return ticked.has(s.id) ? { ...rest, checkpoint: true } : rest;
    }),
    approvedUsd: max,
    ceiling: ceilingFor(max),
    approvedAt: runAt
  };
  delete running.stop;
  delete running.was;
  // Simple creation's counters (KID-5): the questions and taps it took to reach the first Approve on a comic with
  // nothing drawn yet. Enums and counts only (counters.ts); read before the commit, which changes neither.
  if (simpleOn(ctx.caps) && isFirstStartApprove(ctx.session.doc, drawnPages(ctx.session.doc).length)) {
    logSimpleStart(voiceFor(ctx, ctx.session.doc), questionCardsIn(ctx.session.doc.conversation), action.taps);
  }
  ctx.session.commit([{ op: 'work_plan', plan: running }], { origin: 'user', label: 'Approve' });
  logger.info('comic_work_plan_approved', { projectId: ctx.projectId, steps: running.steps.length, checkpoints: ticked.size });
  return {
    outcome: { status: 'done', message: `Approved: ${running.steps.length} steps, at most ${costFormatterFor(ctx)(max)}. They run one after another now.` },
    done: runWorkPlan(ctx, running.id, { caps: opts.caps })
  };
}

/**
 * An offer that can no longer run as offered and has nothing to offer instead (nothing left to do, or every step is
 * free now): the plan ends, its card reads "ended", and the notice says why. Nothing was started.
 */
const endOffer = (ctx: StudioContext, opts: RunActionOptions, planId: string, offer: NoOffer): StartedAction => {
  const plan = offeredPlan(ctx, planId);
  if (plan && offer.over) ctx.session.commit(planOps(ctx.session.doc, { ...plan, status: 'declined' }, 'ended'), { origin: 'job' });
  return refuse(ctx, opts, offer.over ? 'Everything is drawn already. Nothing was started.' : `${offer.reason} Nothing was started.`);
};

/** The same rows at the same prices (ids and ticks aside): what a run's ceiling and the approve-time checks rest on. */
const sameRows = (a: readonly WorkStep[], b: readonly WorkStep[]): boolean =>
  a.length === b.length && a.every((s, i) => s.kind === b[i].kind && s.count === b[i].count && s.usd === b[i].usd && s.maxUsd === b[i].maxUsd);

/** Grew or price, judged as the run would before its first step (approve-time re-check). */
const nextMoveStop = (plan: WorkPlan, needs: readonly StepNeed[], fresh: Readonly<Record<string, number>>): WorkPlanStopReason | null => {
  const move = nextStep(plan, { needs, fresh });
  return move.kind === 'stop' && (move.reason === 'grew' || move.reason === 'price') ? move.reason : null;
};

/**
 * Not now on an offered plan (its card reads "Not now"), or End plan on a paused one (its card reads "ended": what the
 * run already made is kept). Nothing starts. Free.
 */
export function declineWorkPlan(ctx: StudioContext, planId: string): StartedAction {
  const plan = ctx.session.doc.workPlan;
  if (!plan || plan.id !== planId) return finished({ status: 'blocked', message: 'A newer card replaced this one. Nothing was changed.' });
  if (plan.status !== 'proposed' && plan.status !== 'paused') return finished({ status: 'done', message: 'That card was already answered.' });
  if (plan.status === 'paused') {
    const ended: WorkPlan = { ...plan, status: 'declined' };
    ctx.session.commit(planOps(ctx.session.doc, ended, 'ended'), { origin: 'user', label: 'Stop here' });
    return finished({ status: 'done', message: 'Stopped here. What is already made is kept.' });
  }
  ctx.session.commit(planOps(ctx.session.doc, { ...plan, status: 'declined' }, 'declined'), { origin: 'user', label: 'Not now' });
  return finished({ status: 'done', message: 'Not now. Nothing was spent.' });
}

/**
 * Resume a paused plan under the same approval: every stop is checked again before the next step. `quotedUsd` is the
 * rest the paused card showed ("Resume · price"): when the plan's rest at its approved quotes has moved past it (the
 * same tolerance as every quote), the card was showing less than Resume would run, so nothing resumes and the plan
 * stays paused; the card re-reads the live plan and shows the true rest for the next tap. A client that sends no quote
 * (an older one) resumes as before; the run still re-checks each step's fresh price either way.
 */
export function resumeWorkPlan(ctx: StudioContext, planId: string, opts: RunActionOptions, quotedUsd?: number): StartedAction {
  const plan = ctx.session.doc.workPlan;
  if (!plan || plan.id !== planId) return finished({ status: 'blocked', message: 'A newer card replaced this one. Nothing was started.', code: 'CONFLICT' });
  if (plan.status === 'running') return finished({ status: 'done', message: RUNNING_TEXT });
  if (plan.status !== 'paused') return finished({ status: 'blocked', message: ANSWERED_TEXT, code: 'CONFLICT' });
  // The pages are being written again: what is left of this plan is for the old ones.
  if (planningNow(ctx.session)) return refuse(ctx, opts, `${OFFER_WAIT_WORDS.writing} Nothing was started.`, 'CONFLICT');
  if (quotedUsd !== undefined && priceMoved(quotedUsd, planTotalUsd(remainingSteps(plan)))) {
    logger.info('comic_work_plan_resume_stale', { projectId: ctx.projectId });
    return finished({
      status: 'blocked',
      message: `What is left costs more than the card showed (${costFormatterFor(ctx).approx(planTotalUsd(remainingSteps(plan)))} now), so nothing started. Check the card, then resume.`,
      code: 'CONFLICT'
    });
  }
  // The row the plan paused at: Resume there is the person's go-ahead for it, so its "Show me first" is passed (they are
  // looking at the work so far now, or it already started and failed or was stopped), never a second approval.
  const atRow = plan.stop ? plan.steps.find((s) => s.id === plan.stop!.stepId && s.checkpoint) : undefined;
  const running: WorkPlan = { ...plan, status: 'running', steps: plan.steps.map((s) => (s.status === 'running' || s.status === 'failed' ? { ...s, status: 'todo' as const } : s)) };
  delete running.stop;
  // Paused on page 1's miss: Resume is the person's Keep going (decision 7), so page 1 is kept as it is (and serves as
  // the next page's reference like any page) and the rest draws without checking it again.
  const pilot = plan.stop?.reason === 'style_check' ? stylePilotOf(ctx.session.doc) : undefined;
  const keep: DocOp[] = pilot?.verdict === 'miss' ? styleKeptOps(ctx.session.doc, pilot, Date.now()) : [];
  ctx.session.commit([...keep, { op: 'work_plan', plan: running }], { origin: 'user', label: 'Resume' });
  return {
    outcome: { status: 'done', message: 'Carrying on from where it stopped.' },
    done: runWorkPlan(ctx, planId, { caps: opts.caps, ...(atRow ? { passCheckpoint: atRow.id } : {}) })
  };
}

// ── The run ──────────────────────────────────────────────────────────────────

/** The session's turn lock when it has one (the route's sessions do): the writer step waits for a director turn. */
const exclusive = <T>(session: StudioSessionApi, work: () => Promise<T>): Promise<T> => {
  const s = session as StudioSessionApi & { runExclusive?: <R>(fn: () => Promise<R>) => Promise<R> };
  return typeof s.runExclusive === 'function' ? s.runExclusive(work) : work();
};

/** The plan as it stands, while it is still this running plan. */
const livePlan = (ctx: StudioContext, planId: string): WorkPlan | null => {
  const plan = ctx.session.doc.workPlan;
  return plan && plan.id === planId && plan.status === 'running' ? plan : null;
};

/** Commit a change to the running plan's rows. */
const patchSteps = (ctx: StudioContext, plan: WorkPlan, patch: (s: WorkStep) => WorkStep): WorkPlan => {
  const next = { ...plan, steps: plan.steps.map(patch) };
  ctx.session.commit([{ op: 'work_plan', plan: next }], { origin: 'job' });
  return next;
};

/**
 * Which ledger entries are a row's own, decided before it runs: the writer's call for the plan row, the cast sheets,
 * pages (with their page checks, and the sheets a pages run draws first) or cover it sets out to draw. A Director turn,
 * a direct ask or anything else the person starts while the row runs is theirs, never the plan's, so it never counts
 * toward the run's ceiling. (The plan row runs under the turn lock, so no Director turn writes beside it.)
 */
export const rowSpendOf = (doc: ComicDoc, step: Pick<WorkStep, 'kind'>): ((entry: SpendEntry) => boolean) => {
  const sheetKeys = () => new Set(sheetTargets(doc).map((c) => renderTargetKey({ kind: 'sheet', id: c.id })));
  switch (step.kind) {
    case 'read':
      return (e) => e.kind === 'style_read';
    case 'plan':
      return (e) => e.kind === 'plan';
    case 'sheets': {
      const sheets = sheetKeys();
      return (e) => e.kind === 'sheet' && !!e.target && sheets.has(e.target);
    }
    case 'pages': {
      const pages = pageTargets(doc);
      const pageKeys = new Set(pages.map((p) => renderTargetKey({ kind: 'page', id: p.id })));
      const checks = new Set(pages.map((p) => `Check page ${p.n}`));
      const sheets = sheetKeys();
      return (e) =>
        (e.kind === 'page' && !!e.target && pageKeys.has(e.target)) || (e.kind === 'sheet' && !!e.target && sheets.has(e.target)) || (e.kind === 'qc' && checks.has(e.label));
    }
    case 'cover':
      return (e) => e.kind === 'cover';
    default:
      return () => false;
  }
};

/** What a row's own entries recorded since `before` (the entry ids before it ran). */
const spentSince = (doc: ComicDoc, before: ReadonlySet<string>, own: (entry: SpendEntry) => boolean): number =>
  round4(doc.spend.entries.reduce((sum, e) => (before.has(e.id) || !own(e) ? sum : sum + (Number.isFinite(e.usd) ? e.usd : 0)), 0));

/**
 * All that a row still asks for was drawn in it, and the person changed the comic meanwhile (a new title while its cover
 * was being drawn). The row did what was approved: it is never told as unfinished, and never drawn a second time under
 * the same approval. The new picture is theirs to ask for.
 */
const changedWhileDrawn = (doc: ComicDoc, kind: WorkStepKind, since: number): boolean => {
  const landed = (r: RenderState): boolean => (r.status === 'ready' || r.status === 'stale') && !!r.asset && r.asset.at >= since;
  if (kind === 'sheets') return sheetTargets(doc).every((c) => landed(c.sheet));
  // A page the plan-fit check holds back was never this row's to draw.
  if (kind === 'pages') return splitHeldBack(doc, pageTargets(doc).map((p) => p.id)).draw.every((id) => landed(findPage(doc, id)!.render));
  return kind === 'cover' && landed(doc.cover.render);
};

/** The outcome of running one row. */
type RowResult = { kind: 'done' } | { kind: 'stop'; reason: WorkPlanStopReason };

/** Run one row through its ordinary entry point, confirmed by the plan, and say how it ended. */
async function runRow(ctx: StudioContext, plan: WorkPlan, step: WorkStep, base: RunActionOptions, runSignal: AbortSignal): Promise<RowResult> {
  if (step.kind === 'ready') return { kind: 'done' };
  // Every step runs under the plan's own Stop (the Approve or Resume request's abort, captured when the run started),
  // never the session's abort as it is when the step starts: that may be a Director turn's, and a note sent while the
  // plan draws (live-agent.md § Up next), or that turn's Stop, must never stop the plan's next step. "Stop drawing"
  // still reaches the plan: its request stays open for the whole run, so its controller stays in the Stop scope.
  const own: RunActionOptions = { ...base, signal: runSignal };
  if (step.kind === 'plan') {
    const outcome = await exclusive(ctx.session, () => planPages(ctx, {}, { origin: base.origin, runAt: base.runAt, planStep: true, signal: runSignal }));
    if (outcome.status !== 'blocked') return { kind: 'done' };
    if (outcome.code === 'BILLING_DENIED') return { kind: 'stop', reason: 'credit' };
    if (outcome.code === 'BUDGET_EXCEEDED') return { kind: 'stop', reason: 'budget' };
    return { kind: 'stop', reason: runSignal.aborted ? 'stopped' : 'failed' };
  }
  if (step.kind === 'read') {
    const started = await startAction(ctx, { type: 'read_style', quotedUsd: Math.max(step.usd, step.maxUsd ?? 0) }, own);
    const outcome = started.outcome;
    if (outcome.status === 'gated') return { kind: 'stop', reason: outcome.gate.reason === 'budget' ? 'budget' : 'price' };
    if (outcome.status === 'blocked') {
      if (outcome.code === 'BILLING_DENIED') return { kind: 'stop', reason: 'credit' };
      if (outcome.code === 'BUDGET_EXCEEDED') return { kind: 'stop', reason: 'budget' };
      // The read cannot run (no reading model any more, the drawings no longer lead): the plan carries on without it.
      return { kind: 'done' };
    }
    await started.done;
    if (started.stoppedOnCredit?.()) return { kind: 'stop', reason: 'credit' };
    if (runSignal.aborted) return { kind: 'stop', reason: 'stopped' };
    // A read that failed (not charged) never stops the plan: the drawings still lead, with their measured words.
    return { kind: 'done' };
  }
  const action = stepAction(step);
  if (!action) return { kind: 'done' };
  const startedAt = Date.now();
  const started = await startAction(ctx, { ...action, quotedUsd: Math.max(step.usd, step.maxUsd ?? 0) } as StudioAction, own);
  const outcome = started.outcome;
  if (outcome.status === 'nothing') return { kind: 'done' };
  if (outcome.status === 'gated') return { kind: 'stop', reason: outcome.gate.reason === 'budget' ? 'budget' : 'price' };
  if (outcome.status === 'blocked') {
    if (outcome.code === 'BILLING_DENIED') return { kind: 'stop', reason: 'credit' };
    if (outcome.code === 'BUDGET_EXCEEDED') return { kind: 'stop', reason: 'budget' };
    return { kind: 'stop', reason: 'failed' };
  }
  await started.done;
  if (started.stoppedOnCredit?.()) return { kind: 'stop', reason: 'credit' };
  // Same hand (decision 7): page 1 missed the drawings in Exactly, so the run stopped before the rest; the plan pauses on
  // it (its Keep going, or Resume here, carries on under the same approval).
  if (started.stoppedOnStyle?.()) return { kind: 'stop', reason: 'style_check' };
  if (runSignal.aborted) return { kind: 'stop', reason: 'stopped' };
  // The comic still needs this row's work: some of it did not finish (a failed page, a refused drawing).
  const still = planNeedsFor(plan.kind, ctx.session.doc, planOptsFor(ctx)).find((n) => n.kind === step.kind);
  return still && !changedWhileDrawn(ctx.session.doc, step.kind, startedAt) ? { kind: 'stop', reason: 'failed' } : { kind: 'done' };
}

/** The pieces of a stop's message. */
const why = (ctx: StudioContext, reason: WorkPlanStopReason, plan: WorkPlan, step: WorkStep, needs: readonly StepNeed[], fresh: Readonly<Record<string, number>>): string => {
  const cost = costFormatterFor(ctx);
  switch (reason) {
    case 'grew': {
      const grown = needs.find((n) => {
        const row = plan.steps.find((s) => s.kind === n.kind);
        if (n.kind === 'sheets' && (!row || row.status === 'done')) return true;
        return !!row && row.status !== 'done' && (n.count ?? 0) > (row.count ?? 0) + (row.room ?? 0);
      });
      // Nobody new: they have a picture, and it shows the old clothes or the old look.
      const anew = grown?.kind === 'sheets' ? sheetTargets(ctx.session.doc) : [];
      if (anew.length && anew.every((c) => !!c.sheet.asset?.path)) {
        return anew.length === 1 ? `${anew[0].name.trim() || 'a character'} looks different now, so a new picture of them comes first.` : `${anew.length} characters look different now, so new pictures of them come first.`;
      }
      if (grown?.kind === 'sheets') return `the story has ${grown.count === 1 ? 'a new character' : `${grown.count} characters`} to draw, more than you approved.`;
      if (grown?.kind === 'pages') return `there are ${grown.count} pages to draw, more than you approved.`;
      return 'there is more to do than you approved.';
    }
    case 'price': {
      const rest = remainingSteps(plan);
      const was = rest.reduce((sum, s) => sum + Math.max(s.usd, s.maxUsd ?? 0), 0);
      const now = rest.reduce((sum, s) => sum + rowBound(s, fresh), 0);
      return now > was ? `the rest now comes to ${cost.approx(now)} (it was ${cost.approx(was)}).` : `${stepNoun(step)} would go past what you approved.`;
    }
    case 'checkpoint':
      return '';
    default:
      return '';
  }
};

/** The run stopped where the person asked to look first: what they are looking at now, and that one tap carries on. */
const lookFirstText = (plan: WorkPlan, step: WorkStep): string => {
  const carryOn = 'as you asked. Approve when you are ready to carry on.';
  switch (plan.steps[plan.steps.indexOf(step) - 1]?.kind) {
    case 'read':
      return `Here is what I learned from your drawings, ${carryOn}`;
    case 'plan':
      return 'Here are the pages I wrote, as you asked. Nothing is drawn yet. Approve when you are ready.';
    case 'sheets':
      return `Here are your characters, ${carryOn}`;
    case 'pages':
      return `Here are the pages, ${carryOn}`;
    default:
      return `Here is the work so far, ${carryOn}`;
  }
};

/**
 * The run: one row at a time, each started off the previous one's completion. Before each row it measures the comic
 * again (needs, fresh quotes, the budget cap, the payer's balance) and asks shared nextStep what to do; it ends when the
 * plan is done, stops (a fresh card or a pause), or stops being the comic's running plan. Never throws.
 */
export async function runWorkPlan(ctx: StudioContext, planId: string, run: { caps?: StudioCaps; passCheckpoint?: string } = {}): Promise<void> {
  // Stop is the session's abort as it is now; a later request's reset must not un-stop this run.
  const signal = ctx.session.abort.signal;
  const stopped = () => signal.aborted;
  let plan = livePlan(ctx, planId);
  if (!plan) return;
  const runAt = plan.approvedAt ?? Date.now();
  const base: RunActionOptions = { confirmed: true, ...(run.caps ? { caps: run.caps } : {}), origin: 'user', runAt, planStep: true };
  const say: RunActionOptions = { confirmed: false, origin: 'job', runAt };
  try {
    for (let guard = 0; guard < 32; guard += 1) {
      plan = livePlan(ctx, planId);
      if (!plan) return;
      const doc = ctx.session.doc;
      const needs = planNeedsFor(plan.kind, doc, planOptsFor(ctx));
      // Rows the comic no longer needs (done some other way meanwhile) are done; "Ready to publish" runs when it is next.
      const skip = remainingSteps(plan).filter((s) => s.kind !== 'ready' && s.status !== 'running' && !needs.some((n) => n.kind === s.kind));
      if (skip.length) plan = patchSteps(ctx, plan, (s) => (skip.includes(s) ? { ...s, status: 'done' } : s));
      const fresh = stopped() ? {} : await freshQuotes(ctx, plan, needs);
      const nextRow = remainingSteps(plan)[0];
      const cap = budgetOf(ctx.session.doc.settings);
      const budgetFits =
        cap === undefined || !nextRow ? undefined : round4(ctx.session.doc.spend.totalUsd + pendingUsdOf(ctx.session) + rowBound(nextRow, fresh)) <= cap + 1e-9;
      const move = nextStep(plan, {
        needs,
        fresh,
        stopped: stopped(),
        ...(budgetFits !== undefined ? { budgetFits } : {}),
        ...(run.passCheckpoint ? { passCheckpoint: run.passCheckpoint } : {})
      });
      if (move.kind === 'done') return finishPlan(ctx, plan, say);
      if (move.kind === 'stop') return stopPlan(ctx, plan, move.reason, move.step, { needs, fresh, say });
      const step = move.step;
      // MA's check before a paid row: a known shortfall starts nothing and offers the rest with what is left.
      if (isPaidStep(step)) {
        const need = rowBound(step, fresh);
        const balance = await rowBalance(ctx, step, need);
        if (balance.known && !fitsBudget(balance, need)) return stopPlan(ctx, plan, 'credit', step, { needs, fresh, say, balance, need });
      }
      if (stopped()) return stopPlan(ctx, plan, 'stopped', step, { needs, fresh, say });
      plan = patchSteps(ctx, plan, (s) => (s.id === step.id ? { ...s, status: 'running' } : s));
      const before = new Set(ctx.session.doc.spend.entries.map((e) => e.id));
      const own = rowSpendOf(ctx.session.doc, step);
      let result: RowResult;
      try {
        result = await runRow(ctx, plan, step, base, signal);
      } catch (err) {
        logger.warn('comic_work_plan_step_failed', { projectId: ctx.projectId, step: step.kind, message: (err as Error)?.message });
        result = { kind: 'stop', reason: stopped() ? 'stopped' : 'failed' };
      }
      const spent = spentSince(ctx.session.doc, before, own);
      const now = livePlan(ctx, planId);
      if (!now) return;
      plan = patchSteps(ctx, now, (s) =>
        s.id === step.id ? { ...s, status: result.kind === 'done' ? 'done' : 'todo', spentUsd: round4((s.spentUsd ?? 0) + spent) } : s
      );
      if (result.kind === 'stop') return stopPlan(ctx, plan, result.reason, step, { needs: planNeedsFor(plan.kind, ctx.session.doc, planOptsFor(ctx)), fresh: {}, say });
    }
    // A run that went round this many times without finishing is not making progress: pause it honestly.
    const last = livePlan(ctx, planId);
    if (last) await stopPlan(ctx, last, 'failed', remainingSteps(last)[0] ?? last.steps[last.steps.length - 1], { needs: [], fresh: {}, say });
  } catch (err) {
    logger.error('comic_work_plan_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    const last = livePlan(ctx, planId);
    if (last) {
      try {
        await stopPlan(ctx, last, 'failed', remainingSteps(last)[0] ?? last.steps[last.steps.length - 1], { needs: [], fresh: {}, say });
      } catch {
        /* the recovery pass pauses a plan left running */
      }
    }
  }
}

/**
 * Every row is done: the plan is done, its card reads "Done", and the message says so with the comic's next steps. Pages
 * the plan-fit check held back (too many words for their panels) were never drawn: the message names them and their
 * free fixes instead of calling the comic ready.
 */
async function finishPlan(ctx: StudioContext, plan: WorkPlan, say: RunActionOptions): Promise<void> {
  const doc = ctx.session.doc;
  const done: WorkPlan = { ...plan, status: 'done', steps: plan.steps.map((s) => ({ ...s, status: 'done' as const })) };
  delete done.stop;
  // What the whole comic has cost, looks and chat included: "in all" is never only this run's share.
  const spent = doc.spend.totalUsd;
  const total = spent > 0 ? ` It cost ${costFormatterFor(ctx).approx(spent)} in all.` : '';
  const held = doc.handmade ? null : planCheckGate(doc, pageTargets(doc).map((p) => p.id));
  const text = held?.heldBack.length && held.notice ? `I drew everything I could.${total} ${held.notice}` : comicDone(doc) ? `Your comic is finished.${total}` : `That is everything you approved.${total}`;
  // The steps of the comic with this plan closed: while one runs, nothing that draws is offered.
  const steps = nextStepsFor({ ...doc, workPlan: done }, { byok: spendIsByok(ctx.keys), prices: await priceBookWithin(ctx) });
  commitWithMessage(ctx, say, planOps(doc, done, 'done'), inVoice(ctx, text), [], steps, undefined, true);
  logger.info('comic_work_plan_done', { projectId: ctx.projectId, steps: done.steps.length });
}

/**
 * The run stops before `step`. grew / price / credit / checkpoint: a fresh card (the rest, priced now) replaces this
 * one. stopped / budget / failed: the plan pauses; its card, live while paused, carries Resume and End plan.
 */
async function stopPlan(
  ctx: StudioContext,
  plan: WorkPlan,
  reason: WorkPlanStopReason,
  step: WorkStep,
  facts: { needs: readonly StepNeed[]; fresh: Readonly<Record<string, number>>; say: RunActionOptions; balance?: CreditBudget; need?: number }
): Promise<void> {
  const at = Date.now();
  const cost = costFormatterFor(ctx);
  // A young creator's allowance is drawing time, never credit (owner decision #3).
  const young = youngCreatorFor(ctx, ctx.session.doc);
  const shortOf = young ? 'drawing time' : 'credit';
  logger.info('comic_work_plan_stopped', { projectId: ctx.projectId, reason, step: step.kind });
  if (reason === 'grew' || reason === 'price' || reason === 'credit' || reason === 'checkpoint') {
    // The fresh plan keeps the person's checkpoints, except the one just reached (they are seeing it now).
    const prior = remainingSteps(plan).map(({ checkpoint, ...s }): WorkStep => (checkpoint && !(reason === 'checkpoint' && s.id === step.id) ? { ...s, checkpoint } : s));
    const lead =
      reason === 'checkpoint'
        ? lookFirstText(plan, step)
        : reason === 'credit' && facts.balance?.known
          ? `${shortCreditText(facts.balance, { what: stepNoun(step), usd: facts.need ?? rowBound(step, facts.fresh) }, cost, undefined, { young }).text} ${creditWays(ctx, facts.balance)}, then approve the rest.`
          : reason === 'credit'
            ? `Not enough ${shortOf} for ${stepNoun(step)}, so it didn’t start. ${young ? 'Nothing was used up.' : 'Nothing was charged.'} ${creditWays(ctx, facts.balance)}, then approve the rest.`
            : `${stopHeadline(reason)}: ${why(ctx, reason, plan, step, facts.needs, facts.fresh)} Nothing more starts until you approve the rest.`;
    // Every page drawn, the Book card's offer is over: what is left (the cover, a new picture of someone) is a run of its own.
    const kind = plan.kind === 'book' && bookComplete(ctx.session.doc) ? 'run' : plan.kind;
    const offered = await proposeWorkPlan(ctx, kind, {
      origin: 'job',
      ...(facts.say.runAt !== undefined ? { runAt: facts.say.runAt } : {}),
      stop: { reason, stepId: step.id, at },
      replacing: plan,
      minSteps: 1,
      prior,
      text: () => lead
    });
    if (offered.ok) return;
    // Somebody ended the run while the rest was being priced: it stays ended.
    const live = livePlan(ctx, plan.id);
    if (!live) return;
    plan = live;
    // Nothing paid left to offer: pause instead, so Resume still finishes it.
  }
  const paused: WorkPlan = {
    ...plan,
    status: 'paused',
    steps: plan.steps.map((s) => (s.status === 'running' ? { ...s, status: 'todo' as const } : s)),
    stop: { reason, stepId: step.id, at }
  };
  const what = stepNoun(step);
  // Resume and End plan live on the plan's card, which stays live while the plan is paused (a chip here would vanish
  // as soon as anything else is posted, and a restart posts none).
  const text =
    reason === 'stopped'
      ? `I stopped before ${what}. What is already being drawn finishes and is kept. Tap Resume to carry on.`
      : reason === 'budget'
        ? `I stopped before ${what}: it would go over the budget you set for this comic. Raise the budget, then tap Resume.`
        : reason === 'credit'
          ? `I stopped before ${what}: not enough ${shortOf} for it. ${creditWays(ctx, facts.balance)}, then tap Resume.`
          : reason === 'style_check'
            ? `I stopped after page 1: it missed your drawings. Keep going on the Style check (or Resume) carries on with it as it is; Redraw closer tries page 1 again first.`
            : `I stopped at ${what}: it didn’t finish. Tap Resume to try it again. You already approved it.`;
  const chips: NextStep[] = reason === 'budget' ? [RAISE_BUDGET_STEP] : [];
  commitWithMessage(ctx, facts.say, [{ op: 'work_plan', plan: paused }], inVoice(ctx, text), [], chips);
}
