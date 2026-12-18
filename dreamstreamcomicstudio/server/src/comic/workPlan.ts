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
// stops are kind-agnostic. 'book' (KID-4) is a Simple start's picture book: its offer also says whether the payer can
// cover it (and which shorter book would fit), and while it is offered it is re-derived after every free change
// (refreshOfferedBook), so the Book card's total and Make it!'s quote follow a Look, Length or Friends pick.
//
// Your drawings lead (STY-2): a comic led by the person's drawings, whose set has no current read, gets a first row
// 'read' ("Learn the style from your N drawings"; a book's "Study your drawings") when the flag admits the person and a
// reading model can run (planOptsFor). It is quoted with the one price function (style/readRun.ts quoteStyleRead), runs
// the read_style action confirmed by the plan, pays on the text route, and a read that fails (not charged) never stops
// the plan: the drawings still lead with their measured words.

import { simpleOn, styleSamplesOn, type StudioCaps } from '../../../shared/comic/capabilities.js';
import {
  newId,
  renderTargetKey,
  type Card,
  type ComicDoc,
  type Msg,
  type NextStep,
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
import { pageTargets, sheetTargets } from '../../../shared/comic/plan.js';
import { BOOK_LENGTHS } from '../../../shared/comic/bookShape.js';
import { plainCopy } from '../../../shared/comic/voice.js';
import {
  bookPlanFor,
  ceilingFor,
  isPaidStep,
  nextStep,
  planMaxUsd,
  planSpentUsd,
  planTotalUsd,
  priceMoved,
  remainingSteps,
  runStepsFor,
  scaledBookTotal,
  stepLabel,
  stepNoun,
  stopHeadline,
  type PlanNeedOpts,
  type StepNeed
} from '../../../shared/comic/workPlan.js';
import { logger } from '../lib/logger.js';
import { isFirstStartApprove, logSimpleStart, questionCardsIn } from './counters.js';
import { drawnPages } from './publication/snapshot.js';
import { creditBudgetFor, fitsBudget, shortCreditText, textPayerOf, type CreditBudget } from './creditCheck.js';
import { costFormatterFor } from './costText.js';
import { voiceFor, youngCreatorFor } from './voice.js';
import { planCheckGate } from './planCheckGate.js';
import {
  budgetOf,
  commitWithMessage,
  heldUsdFor,
  nextStepsFor,
  noticeCard,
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
      return `${i + 1}. ${s.label} (${price})${s.checkpoint ? ' — shows you first' : ''}`;
    })
    .join(' · ');
};

/** The run's own messages in this person's voice: a young creator reads everyday words ("pictures", never "panels"). */
const inVoice = (ctx: StudioContext, text: string): string => plainCopy(text, voiceFor(ctx, ctx.session.doc));

// ── Offer ────────────────────────────────────────────────────────────────────

export type ProposeResult =
  | { ok: true; plan: WorkPlan; card: WorkPlanCard; summary: string; reason?: undefined }
  | { ok: false; reason: string; plan?: undefined; card?: undefined; summary?: undefined };

interface OfferOpts extends Pick<RunActionOptions, 'collectCard' | 'collectNextSteps' | 'origin' | 'runAt'> {
  /** Why this fresh plan replaces a run that stopped (the card's headline). */
  stop?: WorkPlan['stop'];
  /** The running plan this offer replaces (its own stop): ended as 'replaced' in the same commit. */
  replacing?: WorkPlan;
  /** The fewest steps (not counting "Ready to publish") worth a card: 2 for a new offer, 1 for the rest of a run. */
  minSteps?: number;
  /** Checkpoints carried over from the plan it replaces, by row kind. */
  checkpoints?: ReadonlySet<WorkStepKind>;
  /** The message beside the card (a director turn writes its own reply instead). */
  text?: (plan: WorkPlan) => string;
}

/**
 * Offer a plan of work of this kind for the comic as it stands: the rows priced now, MA's balance in the footer. Needs
 * two or more steps (not counting "Ready to publish") and at least one paid step; never for a handmade book (its bench
 * has its own one Approve). A plan still offered or paused is replaced (its card is stamped 'replaced'); a running plan
 * is never replaced from here.
 */
export async function proposeWorkPlan(ctx: StudioContext, kind: WorkPlanKind, opts: OfferOpts = {}): Promise<ProposeResult> {
  const doc = ctx.session.doc;
  if (doc.handmade) return { ok: false, reason: 'A handmade book has its own Approve on its bench; it never gets a plan of work.' };
  const current = doc.workPlan;
  const replacing = !!current && !!opts.replacing && current.id === opts.replacing.id;
  if (current?.status === 'running' && !replacing) return { ok: false, reason: 'A plan of work is already running. It carries on by itself; Stop pauses it.' };
  const needs = planNeedsFor(kind, doc, planOptsFor(ctx));
  const real = needs.filter((n) => n.kind !== 'ready');
  if (!real.length || real.length < (opts.minSteps ?? 2)) {
    return { ok: false, reason: real.length ? 'One step is left: start it directly (it states its cost), no plan needed.' : 'Nothing is left to do: the comic is drawn and current.' };
  }
  const steps = await priceRunSteps(ctx, needs, kind);
  if (opts.checkpoints?.size) {
    steps.forEach((s, i) => {
      if (i > 0 && isPaidStep(s) && opts.checkpoints!.has(s.kind)) s.checkpoint = true;
    });
  }
  if (!steps.some(isPaidStep)) return { ok: false, reason: 'Every step is free: just do them, no approval needed.' };
  const balance = await pageBalanceFor(ctx, planTotalUsd(steps));
  const left = leftOf(balance);
  const short = kind === 'book' ? shortBookOf(steps, bookPagesOf(doc, steps), balance) : undefined;
  const now = Date.now();
  const card: WorkPlanCard = { type: 'work_plan', id: newId('card'), planId: newId('wp'), kind, steps };
  const plan: WorkPlan = {
    id: card.planId,
    kind,
    status: 'proposed',
    steps,
    createdAt: now,
    cardId: card.id,
    ...(opts.stop ? { stop: opts.stop } : {}),
    ...(left ? { left } : {}),
    ...(short ? { short } : {})
  };
  const before = ctx.session.doc;
  const old = before.workPlan;
  const ends = !!old && (old.status === 'proposed' || old.status === 'paused' || (old.status === 'running' && replacing));
  const ops: DocOp[] = [
    ...(old && ends ? planOps(before, { ...old, status: 'replaced', ...(replacing && opts.stop ? { stop: opts.stop } : {}) }, 'replaced') : []),
    { op: 'work_plan', plan }
  ];
  const cost = costFormatterFor(ctx);
  const summary = `Plan of work offered (${steps.length} steps, ${cost.approx(planTotalUsd(steps))}${planMaxUsd(steps) > planTotalUsd(steps) ? `, at most ${cost(planMaxUsd(steps))}` : ''}): ${rowsWords(ctx, steps)}.`;
  const say: RunActionOptions = {
    confirmed: false,
    origin: opts.origin ?? 'job',
    ...(opts.collectCard ? { collectCard: opts.collectCard } : {}),
    ...(opts.collectNextSteps ? { collectNextSteps: opts.collectNextSteps } : {}),
    ...(opts.runAt !== undefined ? { runAt: opts.runAt } : {})
  };
  commitWithMessage(ctx, say, ops, inVoice(ctx, opts.text ? opts.text(plan) : summary), [card]);
  return { ok: true, plan, card, summary };
}

/** The pages a book plan draws (its pages row), else the comic's page count. */
const bookPagesOf = (doc: ComicDoc, steps: readonly WorkStep[]): number =>
  steps.find((s) => s.kind === 'pages')?.count ?? Math.max(1, Math.round(doc.format.pageCount || 1));

/**
 * Re-derive the offered book (KID-4): after a free change (a Look, Length or Friends pick, an Undo) the comic's book is
 * priced again under the SAME plan id and card, so the card's total and the quote Make it! sends follow the change. The
 * checkpoints the rows had stay with their kinds. Nothing when no book is offered, when nothing changed, or when the
 * comic no longer needs a plan (Approve then explains, as for any plan). Never throws: a failed re-quote leaves the
 * offer as it was, and Make it! re-checks it anyway.
 */
export async function refreshOfferedBook(ctx: StudioContext): Promise<boolean> {
  try {
    const plan = ctx.session.doc.workPlan;
    if (!plan || plan.kind !== 'book' || plan.status !== 'proposed') return false;
    const needs = planNeedsFor('book', ctx.session.doc, planOptsFor(ctx));
    if (!needs.length) return false;
    const steps = await priceRunSteps(ctx, needs, 'book');
    const checked = new Set(plan.steps.filter((s) => s.checkpoint).map((s) => s.kind));
    steps.forEach((s, i) => {
      if (i > 0 && isPaidStep(s) && checked.has(s.kind)) s.checkpoint = true;
    });
    const balance = await pageBalanceFor(ctx, planTotalUsd(steps));
    // Read again after the awaits: an Approve or Not now meanwhile wins.
    const now = ctx.session.doc.workPlan;
    if (!now || now.id !== plan.id || now.status !== 'proposed') return false;
    const same = (a: WorkStep, b: WorkStep) => a.kind === b.kind && a.count === b.count && a.usd === b.usd && a.maxUsd === b.maxUsd && a.label === b.label;
    const left = leftOf(balance);
    const short = shortBookOf(steps, bookPagesOf(ctx.session.doc, steps), balance);
    const unchanged =
      steps.length === now.steps.length &&
      steps.every((s, i) => same(s, now.steps[i])) &&
      JSON.stringify(left ?? null) === JSON.stringify(now.left ?? null) &&
      JSON.stringify(short ?? null) === JSON.stringify(now.short ?? null);
    if (unchanged) return false;
    // Rows keep their ids where the kind is the same, so a ticked "Show me first" stays on its row.
    const ids = new Map(now.steps.map((s) => [s.kind, s.id]));
    const next: WorkPlan = { ...now, steps: steps.map((s) => ({ ...s, id: ids.get(s.kind) ?? s.id })) };
    delete next.left;
    delete next.short;
    if (left) next.left = left;
    if (short) next.short = short;
    ctx.session.commit([{ op: 'work_plan', plan: next }], { origin: 'job' });
    return true;
  } catch (err) {
    logger.warn('comic_work_plan_refresh_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return false;
  }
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
  if (plan && plan.id === planId && plan.status === 'running') return finished({ status: 'done', message: 'That plan of work is already running.' });
  return refuse(ctx, opts, 'That plan of work was already answered. Nothing was started.', 'CONFLICT');
};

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
  if (!plan || plan.id !== action.planId) return refuse(ctx, opts, 'That plan of work was replaced by a newer one. Nothing was started.', 'CONFLICT');
  if (plan.status === 'running') return finished({ status: 'done', message: 'That plan of work is already running.' });
  if (plan.status !== 'proposed') return refuse(ctx, opts, 'That plan of work was already answered. Nothing was started.', 'CONFLICT');
  const runAt = typeof opts.runAt === 'number' && Number.isFinite(opts.runAt) ? opts.runAt : Date.now();
  // The checkpoints as the card shows them now (it opens with the ones a replaced card carried, ticked): a fresh card
  // offered instead of a run keeps them, by row kind.
  const ticked = tickedCheckpoints(plan, action.checkpoints);
  const carried = new Set(plan.steps.filter((s) => ticked.has(s.id)).map((s) => s.kind));
  // The rest of a plan whose first rows were done another way meanwhile is still worth one card (1 step).
  const offerOpts = { origin: 'job' as const, runAt, checkpoints: carried, minSteps: 1 };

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
      text: (p) => `${stopHeadline(why)} since this plan was offered, so nothing started. Here it is again, priced now: ${costFormatterFor(ctx).approx(planTotalUsd(p.steps))}.`
    });
    if (!offered.ok) return endOffer(ctx, opts, plan.id, `${offered.reason} Nothing was started.`);
    return finished({ status: 'blocked', message: 'The plan changed since it was offered; a fresh card is up. Nothing was started.', code: 'CONFLICT' });
  };
  if (reason === 'grew' || reason === 'price') return offerAgain(reason);

  // MA's check on the whole plan before anything starts.
  const total = planTotalUsd(plan.steps);
  const balance = await pageBalanceFor(ctx, total);
  if (!offeredPlan(ctx, plan.id)) return lateApprove(ctx, opts, plan.id);
  if (balance.known && !fitsBudget(balance, total)) {
    const words = shortCreditText(balance, { what: 'this plan of work', usd: total }, costFormatterFor(ctx), undefined, { young: youngCreatorFor(ctx, ctx.session.doc) });
    const text = `${words.text} ${creditWays(ctx, balance)}, then approve.`;
    const offered = await proposeWorkPlan(ctx, plan.kind, { ...offerOpts, stop: { reason: 'credit', at: Date.now() }, text: () => text });
    logger.info('comic_work_plan_credit_short', { projectId: ctx.projectId, at: 'approve' });
    if (!offered.ok) return endOffer(ctx, opts, plan.id, `${offered.reason} Nothing was started.`);
    return finished({ status: 'blocked', message: words.outcome, code: 'BILLING_DENIED' });
  }

  // The comic's budget cap: the at-most total must fit before anything starts.
  const max = planMaxUsd(plan.steps);
  const cap = budgetOf(ctx.session.doc.settings);
  if (cap !== undefined && round4(ctx.session.doc.spend.totalUsd + pendingUsdOf(ctx.session) + max) > cap + 1e-9) {
    const cost = costFormatterFor(ctx);
    const text = `This plan of work would pass the comic’s budget cap (at most ${cost(max)}), so nothing started. Raise the budget, then approve it.`;
    commitWithMessage(ctx, { ...opts, origin: 'job' }, [], text, [noticeCard('info', text)], [RAISE_BUDGET_STEP]);
    return finished({ status: 'blocked', message: text, code: 'BUDGET_EXCEEDED' });
  }

  // The plan as it stands now (nothing below awaits after this read). Its rows must still be the ones the checks above
  // priced: a free pick meanwhile (Length, Friends, Look, or a Director turn) re-quotes an offered card in place
  // (refreshOfferedBook), and the person approved the rows and the price they saw, not the new ones. Moved rows are
  // offered again, priced now, as a moved quote is; the run, its ceiling and the checks always read the same rows.
  const current = offeredPlan(ctx, plan.id);
  if (!current) return lateApprove(ctx, opts, plan.id);
  if (!sameRows(current.steps, plan.steps)) return offerAgain('price');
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
  // Simple creation's counters (KID-5): the questions and taps it took to reach the first Approve on a comic with
  // nothing drawn yet. Enums and counts only (counters.ts); read before the commit, which changes neither.
  if (simpleOn(ctx.caps) && isFirstStartApprove(ctx.session.doc, drawnPages(ctx.session.doc).length)) {
    logSimpleStart(voiceFor(ctx, ctx.session.doc), questionCardsIn(ctx.session.doc.conversation), action.taps);
  }
  ctx.session.commit([{ op: 'work_plan', plan: running }], { origin: 'user', label: 'Approve plan of work' });
  logger.info('comic_work_plan_approved', { projectId: ctx.projectId, steps: running.steps.length, checkpoints: ticked.size });
  return {
    outcome: { status: 'done', message: `Approved the plan of work: ${running.steps.length} steps, at most ${costFormatterFor(ctx)(max)}. It runs step by step now.` },
    done: runWorkPlan(ctx, running.id, { caps: opts.caps })
  };
}

/**
 * An offer that can no longer run as offered and has nothing to offer instead (nothing left to do, or every step is
 * free now): the plan ends, its card reads "ended", and the notice says why. Nothing was started.
 */
const endOffer = (ctx: StudioContext, opts: RunActionOptions, planId: string, message: string): StartedAction => {
  const plan = offeredPlan(ctx, planId);
  if (plan) ctx.session.commit(planOps(ctx.session.doc, { ...plan, status: 'declined' }, 'ended'), { origin: 'job' });
  return refuse(ctx, opts, message);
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
  if (!plan || plan.id !== planId) return finished({ status: 'blocked', message: 'That plan of work is no longer the comic’s plan. Nothing was changed.' });
  if (plan.status !== 'proposed' && plan.status !== 'paused') return finished({ status: 'done', message: 'That plan of work was already answered.' });
  if (plan.status === 'paused') {
    const ended: WorkPlan = { ...plan, status: 'declined' };
    ctx.session.commit(planOps(ctx.session.doc, ended, 'ended'), { origin: 'user', label: 'End plan of work' });
    return finished({ status: 'done', message: 'The creator ended the paused plan of work. What it already made is kept; nothing more runs.' });
  }
  ctx.session.commit(planOps(ctx.session.doc, { ...plan, status: 'declined' }, 'declined'), { origin: 'user', label: 'Plan of work: not now' });
  return finished({ status: 'done', message: 'The creator chose not to run the plan of work now. Nothing was spent.' });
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
  if (!plan || plan.id !== planId) return finished({ status: 'blocked', message: 'That plan of work is no longer the comic’s plan. Nothing was started.', code: 'CONFLICT' });
  if (plan.status === 'running') return finished({ status: 'done', message: 'The plan of work is already running.' });
  if (plan.status !== 'paused') return finished({ status: 'blocked', message: 'That plan of work is not paused. Nothing was started.', code: 'CONFLICT' });
  if (quotedUsd !== undefined && priceMoved(quotedUsd, planTotalUsd(remainingSteps(plan)))) {
    logger.info('comic_work_plan_resume_stale', { projectId: ctx.projectId });
    return finished({
      status: 'blocked',
      message: `What is left of this plan costs more than the card showed (${costFormatterFor(ctx).approx(planTotalUsd(remainingSteps(plan)))} now), so nothing started. Check the card, then resume.`,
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
  ctx.session.commit([...keep, { op: 'work_plan', plan: running }], { origin: 'user', label: 'Resume plan of work' });
  return {
    outcome: { status: 'done', message: 'Resumed the plan of work under its approval.' },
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
  return still ? { kind: 'stop', reason: 'failed' } : { kind: 'done' };
}

/** The pieces of a stop's message. */
const why = (ctx: StudioContext, reason: WorkPlanStopReason, plan: WorkPlan, step: WorkStep, needs: readonly StepNeed[], fresh: Readonly<Record<string, number>>): string => {
  const cost = costFormatterFor(ctx);
  switch (reason) {
    case 'grew': {
      const grown = needs.find((n) => {
        const row = plan.steps.find((s) => s.kind === n.kind);
        return row ? row.status !== 'done' && (n.count ?? 0) > (row.count ?? 0) + (row.room ?? 0) : n.kind === 'sheets';
      });
      if (grown?.kind === 'sheets') return `the story now has ${grown.count === 1 ? 'a character' : `${grown.count} characters`} to draw a cast sheet for, more than this plan covered.`;
      if (grown?.kind === 'pages') return `there are now ${grown.count} pages to draw, more than this plan covered.`;
      return 'there is more to do than this plan covered.';
    }
    case 'price': {
      const rest = remainingSteps(plan);
      const was = rest.reduce((sum, s) => sum + Math.max(s.usd, s.maxUsd ?? 0), 0);
      const now = rest.reduce((sum, s) => sum + rowBound(s, fresh), 0);
      return now > was ? `the rest now comes to ${cost.approx(now)} (it was ${cost.approx(was)}).` : `${step.label} would take the run past what you approved.`;
    }
    case 'checkpoint':
      return '';
    default:
      return '';
  }
};

/** What the person asked to see before this row ("the plan", "the cast", "the pages"). */
const seenWords = (plan: WorkPlan, step: WorkStep): string => {
  const before = plan.steps[plan.steps.indexOf(step) - 1];
  switch (before?.kind) {
    case 'read':
      return 'what I learned from your drawings';
    case 'plan':
      return 'the page plan';
    case 'sheets':
      return 'the cast sheets';
    case 'pages':
      return 'the pages';
    default:
      return 'the work so far';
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
  const spent = planSpentUsd(done.steps);
  const cost = costFormatterFor(ctx);
  const held = doc.handmade ? null : planCheckGate(doc, pageTargets(doc).map((p) => p.id));
  const lead = `Your plan of work is done (${done.steps.length} steps${spent > 0 ? `, ${cost.approx(spent)} in all` : ''}).`;
  const text = held?.heldBack.length && held.notice ? `${lead} ${held.notice}` : `${lead} Your comic is ready to read and publish.`;
  const steps = nextStepsFor(doc, { byok: spendIsByok(ctx.keys), prices: await priceBookWithin(ctx) });
  commitWithMessage(ctx, say, planOps(doc, done, 'done'), inVoice(ctx, text), [], steps);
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
    const carried = new Set(remainingSteps(plan).filter((s) => s.checkpoint && !(reason === 'checkpoint' && s.id === step.id)).map((s) => s.kind));
    const lead =
      reason === 'checkpoint'
        ? `Here’s ${seenWords(plan, step)}, as you asked. Approve to carry on with “${step.label}”.`
        : reason === 'credit' && facts.balance?.known
          ? `${shortCreditText(facts.balance, { what: stepNoun(step), usd: facts.need ?? rowBound(step, facts.fresh) }, cost, undefined, { young }).text} ${creditWays(ctx, facts.balance)}, then approve the rest.`
          : reason === 'credit'
            ? `Not enough ${shortOf} for ${stepNoun(step)}, so it didn’t start. ${young ? 'Nothing was used up.' : 'Nothing was charged.'} ${creditWays(ctx, facts.balance)}, then approve the rest.`
            : `${stopHeadline(reason)}: ${why(ctx, reason, plan, step, facts.needs, facts.fresh)} Nothing more starts until you approve the rest, priced now.`;
    const offered = await proposeWorkPlan(ctx, plan.kind, {
      origin: 'job',
      ...(facts.say.runAt !== undefined ? { runAt: facts.say.runAt } : {}),
      stop: { reason, stepId: step.id, at },
      replacing: plan,
      minSteps: 1,
      checkpoints: carried,
      text: () => lead
    });
    if (offered.ok) return;
    // Nothing paid left to offer: pause instead, so Resume still finishes it.
  }
  const paused: WorkPlan = {
    ...plan,
    status: 'paused',
    steps: plan.steps.map((s) => (s.status === 'running' ? { ...s, status: 'todo' as const } : s)),
    stop: { reason, stepId: step.id, at }
  };
  const position = `step ${paused.steps.indexOf(paused.steps.find((s) => s.id === step.id) ?? step) + 1} of ${paused.steps.length}`;
  // Resume and End plan live on the plan's card, which stays live while the plan is paused (a chip here would vanish
  // as soon as anything else is posted, and a restart posts none).
  const text =
    reason === 'stopped'
      ? `Paused before ${position} (“${step.label}”). Anything already drawing finishes and is kept; nothing new starts until you press Resume on the plan’s card.`
      : reason === 'budget'
        ? `Paused before ${position}: “${step.label}” would pass the comic’s budget cap. Raise the budget, then press Resume on the plan’s card.`
        : reason === 'credit'
          ? `Paused before ${position}: not enough ${shortOf} for ${stepNoun(step)}. ${creditWays(ctx, facts.balance)}, then press Resume on the plan’s card.`
          : reason === 'style_check'
            ? `Paused at ${position}: ${stopHeadline('style_check').toLowerCase()}. Keep going on the Style check (or Resume on the plan’s card) carries on under the same approval; Redraw closer tries page 1 again first.`
            : `Paused at ${position}: “${step.label}” didn’t finish. Resume on the plan’s card tries it again under the same approval.`;
  const chips: NextStep[] = reason === 'budget' ? [RAISE_BUDGET_STEP] : [];
  commitWithMessage(ctx, facts.say, [{ op: 'work_plan', plan: paused }], inVoice(ctx, text), [], chips);
}
