// The end of a Director turn (docs/features/comic-studio-v4.md § One calm reply): which of the cards its tools left the
// reply keeps, the quiet chips that stand in for the rest, and the last look at its words. Pure but for bookInReply.
//
// A reply is shaped once, when it is written; a stored one is never rewritten. What a folded card held is always
// somewhere else: on the receipt with its Undo, on the Book card, or one chip away (shared/comic/replyShape.ts).

import { formatUsd } from '../../../shared/comic/models.js';
import type { Card, ComicDoc, NextStep } from '../../../shared/comic/doc.js';
import type { DocOp } from '../../../shared/comic/ops.js';
import type { Receipt } from '../../../shared/comic/receipt.js';
import { isBlockingCard } from '../../../shared/comic/chipPolicy.js';
import { foldedStep, placeInReply, SEE_YOUR_BOOK, shapeCards, type ReplyView } from '../../../shared/comic/replyShape.js';
import { sentencesOf } from '../../../shared/comic/voice.js';
import { planTotalUsd } from '../../../shared/comic/workPlan.js';
import type { CostFormatter } from './costText.js';
import type { StudioContext } from './types.js';
import { refreshOfferedBook } from './workPlan.js';

// ── The offered Book card ────────────────────────────────────────────────────

/** What the offered Book card does with this reply (decided by workPlan.ts). */
export interface BookInReply {
  /** The turn changed something the card shows (pages, count, look, characters, parts, total). */
  changed: boolean;
  /** The card, when it moves into this reply. */
  cards: Card[];
  /** What must land in the same commit as the reply (the card's old place closed, the plan's new price). */
  ops: DocOp[];
  /** One sentence that always shows: what the studio picked, or how the price moved. '' for none. */
  line: string;
}

/**
 * Ask workPlan.ts to bring the offered book up to date with what this turn changed. Today it prices the card again where
 * it stands; once workPlan.ts answers with a card to move, its closing ops and its sentence, they pass straight through
 * into this reply. Never throws (refreshOfferedBook does not).
 */
export async function bookInReply(ctx: StudioContext): Promise<BookInReply> {
  const changed = await refreshOfferedBook(ctx);
  return { changed: !!changed, cards: [], ops: [], line: '' };
}

/** A Book card is offered and waits for its answer (never for a handmade book). */
export const bookIsOffered = (doc: Pick<ComicDoc, 'workPlan' | 'handmade'>): boolean => !doc.handmade && doc.workPlan?.kind === 'book' && doc.workPlan.status === 'proposed';

// ── Cards ────────────────────────────────────────────────────────────────────

export interface ShapedTurn {
  cards: Card[];
  /** Free chips that stand in for a card left out (at most one), and for an offered book whose card is further up. */
  steps: NextStep[];
}

const isApproval = (c: Card): boolean => c.type === 'gate' || c.type === 'work_plan';
/** An approval nothing waits on any more: another one took its place, or it was answered. */
const isPastApproval = (c: Card, doc: ComicDoc): boolean => isApproval(c) && !isBlockingCard(c, doc);

/**
 * The cards this reply keeps, in the order it shows them: everything that must be seen or answered, and one view. An
 * approval another one replaced in the same turn goes (the person never saw it); any other settled card that must be
 * seen stays and reads as its one line.
 */
export function shapeTurn(cards: readonly Card[], view: Omit<ReplyView, 'live' | 'doc'> & { doc: ComicDoc }): ShapedTurn {
  const { doc } = view;
  const waiting = cards.some((c) => isApproval(c) && isBlockingCard(c, doc));
  const kept = cards.filter((c) => !(waiting && isPastApproval(c, doc)) && !(c.type === 'breakdown' && c.gateId && waiting && doc.gate?.id !== c.gateId));
  const full: ReplyView = { ...view, live: (c) => !isPastApproval(c, doc) };
  const { main, folded } = shapeCards(kept, full);
  // Never lose a card that must be seen, even one that is over by now.
  const over = folded.filter((c) => placeInReply(c, full) === 'never_hide');
  const shown = [...main, ...over];
  const steps: NextStep[] = [];
  if (!shown.some((c) => isBlockingCard(c, doc)) && !main.length) {
    const step = folded.map(foldedStep).find((s): s is NextStep => !!s);
    if (step) steps.push(step);
  }
  if (bookIsOffered(doc) && !shown.some((c) => c.type === 'work_plan')) steps.unshift(SEE_YOUR_BOOK);
  return { cards: shown, steps };
}

/** One main step, then the quiet ones: a chip that stands in for a card goes second, never first (none said twice). */
export const withQuietSteps = (steps: readonly NextStep[], quiet: readonly NextStep[]): NextStep[] => {
  const has = (s: NextStep, list: readonly NextStep[]) => list.some((o) => o.label.toLowerCase() === s.label.toLowerCase());
  const extra = quiet.filter((s, i) => !has(s, steps) && !has(s, quiet.slice(0, i)));
  return [...steps.slice(0, 1), ...extra, ...steps.slice(1)];
};

// ── Words ────────────────────────────────────────────────────────────────────

/** The prices the open approvals in this reply show, as they read in words ("$0.98", "2% of your usage"). */
export function approvalPrices(cards: readonly Card[], doc: ComicDoc, cost: Pick<CostFormatter, 'approx'>): string[] {
  const usd: number[] = [];
  for (const c of cards) {
    if (!isBlockingCard(c, doc)) continue;
    if (c.type === 'gate' && doc.gate) usd.push(doc.gate.estimateUsd);
    if (c.type === 'work_plan' && doc.workPlan) usd.push(planTotalUsd(doc.workPlan.steps));
  }
  const words = usd.filter((n) => Number.isFinite(n) && n > 0).flatMap((n) => [formatUsd(n), cost.approx(n)]);
  return [...new Set(words.map((w) => w.replace(/^[≈~<\s]+/, '').trim()).filter((w) => /\d/.test(w)))];
}

/**
 * The words without a sentence that repeats the price of the Approve under them: the card says it, with the button (and
 * it stays right when the price moves; the words would not). A reply that would be left empty keeps its words. Works in
 * any language: it looks for the amount, not for words about money.
 */
export function withoutApprovalPrice(text: string, prices: readonly string[]): string {
  if (!text || !prices.length) return text;
  const says = (s: string) => prices.some((p) => new RegExp(`(?<![\\d.,])${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d]|[.,]\\d)`, 'i').test(s));
  let out = text;
  for (const s of sentencesOf(text)) {
    if (!says(s) || /\?[\s"”’')\]]*$/.test(s)) continue;
    const at = out.indexOf(s);
    if (at < 0) continue;
    const next = `${out.slice(0, at).replace(/[ \t]+$/, '')}${out.slice(at + s.length)}`.trim();
    if (next) out = next;
  }
  return out;
}
