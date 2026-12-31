// "While it draws" (fn-premiere; docs/features/settled-cards.md § While it draws): the server half of the finishing card.
//
// - A run no longer posts one by itself: the title page, the end and the back cover are on the Book card, chosen before
//   anything is drawn, and a run's reply shows its own result only (comic-studio-v4.md § One calm reply).
// - collectTurnCard: a Director turn holds at most one finishing card.
// - finishingCardsOf: the finishing cards a stored message holds now (a run's completion rewrite keeps an older
//   comic's card, Skip stamp and all).
// - finishingOffered / offerFinishingTool: the Director's free offer_finishing (title ideas through shared/comic/finish.ts
//   titleIdeas, the one title-idea path, and a back-cover blurb), on a turn that asks for title ideas.
// Everything on the card is a free doc patch with Undo in the studio; nothing here spends or suggests the Library.

import { newId, type Card, type ComicDoc, type FinishingCard, type Msg } from '../../../shared/comic/doc.js';
import { titleIdeas, TITLE_IDEA_WORDS, TITLE_IDEAS_MAX } from '../../../shared/comic/finish.js';
import { DOC_LIMITS } from '../../../shared/comic/limits.js';
import { defineTool, toolArgError, type DirectorTool } from './extensions.js';
import type { DirectorTurn } from './tools.js';
import type { StudioContext } from './types.js';

const isFinishing = (c: unknown): c is FinishingCard => !!c && typeof c === 'object' && (c as { type?: unknown }).type === 'finishing';

/** The finishing cards a stored message holds now (none for a missing message). */
export const finishingCardsOf = (msg: Msg | null | undefined): FinishingCard[] => (msg?.cards || []).filter(isFinishing);

/** No finishing touches on a handmade book (its bench has its own finale) or once the book premiered. */
const finishingFits = (doc: ComicDoc): boolean => !doc.handmade && typeof doc.book?.premieredAt !== 'number';

/**
 * Something waits for the creator's Approve: an open approval card, or a plan of work offered and not yet approved.
 * A finishing card would sit beside that question, so it waits.
 */
const awaitingApprove = (doc: ComicDoc): boolean => doc.gate?.status === 'open' || doc.workPlan?.status === 'proposed';

/**
 * Add a card to the turn's message. A second finishing card in one turn folds into the first: its ideas and blurb fill
 * the first card's gaps, so the turn shows one card.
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
 * (no approval open, no plan of work offered), when the person asks for title ideas.
 */
export const finishingOffered = (doc: ComicDoc, turn?: Pick<DirectorTurn, 'userText'>): boolean =>
  finishingFits(doc) && doc.pages.length > 0 && !awaitingApprove(doc) && TITLE_ASK_RE.test(turn?.userText ?? '');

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
      // A plan of work or a spend this turn offered waits for Approve: one thing to answer at a time.
      if (turn.gated || doc.workPlan?.status === 'proposed') return 'Not offered yet: it waits for Approve. Say nothing about finishing touches now.';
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
