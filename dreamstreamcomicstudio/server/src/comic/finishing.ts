// "While it draws" (fn-premiere; docs/features/settled-cards.md § While it draws): the server half of the finishing card.
//
// - offerFinishingFor: the card a page run posts beside its live progress, the first time the comic's pages start
//   drawing (never on a handmade or premiered book, never while an approval is open, once per conversation).
// - collectTurnCard: a Director turn holds at most one finishing card (the run's and offer_finishing's become one).
// - finishingCardsOf: the finishing cards a stored message holds now (a run's completion rewrite keeps them, Skip
//   stamp and all).
// - finishingOffered / offerFinishingTool: the Director's free offer_finishing (title ideas through shared/comic/finish.ts
//   titleIdeas, the one title-idea path, and a back-cover blurb) on a turn that draws new pages or asks for title ideas.
// Everything on the card is a free doc patch with Undo in the studio; nothing here spends or suggests the Library.

import { newId, type Card, type ComicDoc, type FinishingCard, type Msg, type RenderTarget } from '../../../shared/comic/doc.js';
import { titleIdeas, TITLE_IDEA_WORDS, TITLE_IDEAS_MAX } from '../../../shared/comic/finish.js';
import { DOC_LIMITS } from '../../../shared/comic/limits.js';
import { defineTool, toolArgError, type DirectorTool } from './extensions.js';
import type { DirectorTurn } from './tools.js';
import type { StudioContext } from './types.js';

const isFinishing = (c: unknown): c is FinishingCard => !!c && typeof c === 'object' && (c as { type?: unknown }).type === 'finishing';

/** The conversation already holds a "While it draws" card (any message, any state). */
export const hasFinishingCard = (doc: Pick<ComicDoc, 'conversation'>): boolean =>
  (doc.conversation || []).some((m) => (m.cards || []).some(isFinishing));

/** The finishing cards a stored message holds now (none for a missing message). */
export const finishingCardsOf = (msg: Msg | null | undefined): FinishingCard[] => (msg?.cards || []).filter(isFinishing);

/** No finishing touches on a handmade book (its bench has its own finale) or once the book premiered. */
const finishingFits = (doc: ComicDoc): boolean => !doc.handmade && typeof doc.book?.premieredAt !== 'number';

/**
 * Something waits for the creator's Approve: an open approval card, or a plan of work offered and not yet approved.
 * Nothing is drawing then, so a "While it draws" card would sit beside a question (and use up the one the run posts
 * once the creator approves).
 */
const awaitingApprove = (doc: ComicDoc): boolean => doc.gate?.status === 'open' || doc.workPlan?.status === 'proposed';

/**
 * The "While it draws" card a render run posts with its progress card, or null. Only a run that draws at least one
 * page that was never drawn (the book is being made, not a page redrawn), with no approval open, on a studio comic that
 * has not premiered, the first time (the conversation holds no finishing card yet). The card starts empty: the
 * software toggles and, for a plain Approve with no Director turn, a "Give me title ideas" chip.
 */
export const offerFinishingFor = (doc: ComicDoc, jobs: readonly { target: RenderTarget; prev: { hasAsset: boolean } }[]): FinishingCard | null => {
  if (!finishingFits(doc) || doc.gate?.status === 'open' || hasFinishingCard(doc)) return null;
  if (!jobs.some((j) => j.target.kind === 'page' && !j.prev.hasAsset)) return null;
  return { type: 'finishing', id: newId('card') };
};

/**
 * Add a card to the turn's message. A second finishing card in one turn (the run's own and offer_finishing's) folds
 * into the first: its ideas and blurb fill the first card's gaps, so the turn shows one card.
 */
export const collectTurnCard = (turn: Pick<DirectorTurn, 'cards'>, card: Card): void => {
  if (isFinishing(card)) {
    const have = turn.cards.find(isFinishing);
    if (have) {
      if (!have.titles?.length && card.titles?.length) have.titles = card.titles;
      if (!have.blurb && card.blurb) have.blurb = card.blurb;
      return;
    }
  }
  turn.cards.push(card);
};

/** "Give me title ideas", "what should I call it", "a name for my comic", "help with the title". */
export const TITLE_ASK_RE = /\b(?:title (?:ideas?|suggestions?|options?)|ideas? for (?:a |the |my )?(?:title|name)|(?:what|how) (?:should|could|can) (?:i|we) (?:call|name)|(?:a |the )?(?:title|name) for (?:it|this|my|the|our) (?:comic|book|story)|help (?:me )?(?:with|pick|choose|find) (?:a |the )?title|give me (?:some )?titles?)\b/i;

/**
 * The Director gets offer_finishing: on a studio comic with pages that has not premiered and nothing waiting for Approve
 * (no approval open, no plan of work offered), when the
 * turn asks to draw and the comic has had no finishing card yet, or when the person asks for title ideas.
 */
export const finishingOffered = (doc: ComicDoc, turn?: Pick<DirectorTurn, 'drawIntent' | 'userText'>): boolean =>
  finishingFits(doc) &&
  doc.pages.length > 0 &&
  !awaitingApprove(doc) &&
  ((!!turn && turn.drawIntent !== 'none' && !hasFinishingCard(doc)) || TITLE_ASK_RE.test(turn?.userText ?? ''));

/** Young creators and young or simple voices get the kids card: title ideas of at most four words. */
export const kidsFinishing = (turn: Pick<DirectorTurn, 'voice'>): boolean => !!turn.voice?.young || turn.voice?.voice === 'young' || turn.voice?.voice === 'simple';

/**
 * offer_finishing: FREE. Puts up to three title ideas (cleaned by titleIdeas: at most 4 words for a young or simple
 * voice, 8 otherwise) and a back-cover blurb on this turn's "While it draws" card, or posts the card when the turn has
 * none. The creator picks on the card; nothing changes until they do.
 */
export function offerFinishingTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  const kids = kidsFinishing(turn);
  const words = kids ? TITLE_IDEA_WORDS.kids : TITLE_IDEA_WORDS.grownUp;
  return defineTool(
    'offer_finishing',
    'free',
    `Put up to ${TITLE_IDEAS_MAX} title ideas (at most ${words} words each, different from the current title) and a one- or two-sentence back-cover blurb on the free "While it draws" card. The creator picks there (free, undoable); do not list the ideas again in your reply, one short line at most.`,
    {
      type: 'object',
      properties: {
        titles: { type: 'array', items: { type: 'string' }, maxItems: TITLE_IDEAS_MAX, description: `Up to ${TITLE_IDEAS_MAX} title ideas, at most ${words} words each.` },
        blurb: { type: 'string', description: `A back-cover blurb (≤ ${DOC_LIMITS.bookBlurbChars} characters) that does not spoil the ending.` }
      },
      additionalProperties: false
    },
    (args) => {
      const doc = ctx.session.doc;
      if (!finishingFits(doc)) return 'Not offered: this book has its own finish. Say nothing about finishing touches.';
      if (doc.gate?.status === 'open') return 'Not offered: an approval card is open. Ask the user to answer it first.';
      // A plan of work or a spend this turn offered waits for Approve: the card comes with the drawing, not before it.
      if (turn.gated || doc.workPlan?.status === 'proposed') return 'Not offered yet: it waits for Approve. The card comes when the pages start drawing; say nothing about it now.';
      const titles = titleIdeas(args.titles, doc, { kids });
      const blurb = typeof args.blurb === 'string' ? args.blurb.replace(/\s+/g, ' ').trim().slice(0, DOC_LIMITS.bookBlurbChars) : '';
      if (!titles.length && !blurb) throw toolArgError(`Give 1–${TITLE_IDEAS_MAX} title ideas of at most ${words} words each, different from the current title.`);
      const have = turn.cards.find(isFinishing);
      if (have) {
        if (titles.length) have.titles = titles;
        if (blurb) have.blurb = blurb;
      } else {
        turn.cards.push({ type: 'finishing', id: newId('card'), ...(titles.length ? { titles } : {}), ...(blurb ? { blurb } : {}) });
      }
      return `On the card: ${titles.length ? titles.map((t) => `“${t}”`).join(', ') : 'a back-cover blurb'}. The creator picks there; it is free. Do not repeat the ideas in your reply.`;
    }
  );
}
