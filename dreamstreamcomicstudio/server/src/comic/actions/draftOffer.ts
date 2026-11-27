// The chat's offer to draft the whole comic (a `draft_offer` card; comic-studio-v4.md, Draft it for me).
//
// A bare "you decide" in chat never starts the writer: the studio answers with this card, free. "Draft the whole comic"
// sends start_director_draft with the card's id (the stream route claims the draft, then stamps the card 'draft');
// "Not now" is decline_draft_offer, handled here: free, it stamps the card 'not_now' and starts nothing. The stamp is a
// server-only `message_patch` on the card's message, so a reload and another device read the same answer.

import type { DraftOfferCard, Msg } from '../../../../shared/comic/doc.js';
import type { StudioAction } from '../../../../shared/comic/ops.js';
import type { ActionHandler } from '../extensions.js';
import type { ActionOutcome, StartedAction } from '../jobs.js';
import { StudioError, type StudioSessionApi } from '../types.js';

type DeclineAction = Extract<StudioAction, { type: 'decline_draft_offer' }>;

/** The message holding draft_offer card `cardId` (newest first), with the card as stored. */
export const findDraftOffer = (session: Pick<StudioSessionApi, 'doc'>, cardId: string): { msg: Msg; card: DraftOfferCard } | undefined => {
  const conversation = session.doc.conversation;
  for (let i = conversation.length - 1; i >= 0; i -= 1) {
    const msg = conversation[i];
    const card = msg.cards?.find((c): c is DraftOfferCard => c.type === 'draft_offer' && c.id === cardId);
    if (card) return { msg, card };
  }
  return undefined;
};

/**
 * The unanswered offer the conversation ends on: a draft_offer card in an assistant message after the creator's last
 * message (newest first), or undefined. A typed yes answers this one (routes/comic.ts runMessage).
 */
export const pendingDraftOffer = (session: Pick<StudioSessionApi, 'doc'>): { msg: Msg; card: DraftOfferCard } | undefined => {
  const conversation = session.doc.conversation;
  for (let i = conversation.length - 1; i >= 0; i -= 1) {
    const msg = conversation[i];
    if (msg.role === 'user') return undefined;
    if (msg.role !== 'assistant') continue;
    const card = msg.cards?.find((c): c is DraftOfferCard => c.type === 'draft_offer' && !c.answer && typeof c.idea === 'string');
    if (card) return { msg, card };
  }
  return undefined;
};

/** Stamp the creator's answer on an unanswered offer. Returns false when the card is gone or already answered. */
export const stampDraftOffer = (session: Pick<StudioSessionApi, 'doc' | 'commit'>, cardId: string, answer: NonNullable<DraftOfferCard['answer']>): boolean => {
  const found = findDraftOffer(session, cardId);
  if (!found || found.card.answer) return false;
  const cards = (found.msg.cards || []).map((c) => (c.type === 'draft_offer' && c.id === cardId ? { ...found.card, answer } : c));
  session.commit([{ op: 'message_patch', id: found.msg.id, patch: { cards } }], { origin: 'job' });
  return true;
};

const finished = (outcome: ActionOutcome): StartedAction => ({ outcome, done: Promise.resolve() });

export const DRAFT_OFFER_ACTIONS: ActionHandler[] = [
  {
    type: 'decline_draft_offer',
    spend: false,
    async run(ctx, action) {
      const cardId = (action as DeclineAction).cardId;
      if (typeof cardId !== 'string' || !cardId || cardId.length > 80) {
        throw new StudioError('BAD_REQUEST', 'That offer could not be read. Nothing was changed.', { status: 400 });
      }
      const found = findDraftOffer(ctx.session, cardId);
      if (!found) return finished({ status: 'blocked', message: 'That offer is no longer in the conversation. Nothing was changed.' });
      if (found.card.answer) return finished({ status: 'done', message: 'That offer was already answered.' });
      stampDraftOffer(ctx.session, cardId, 'not_now');
      return finished({ status: 'done', message: 'The creator chose not to have the Director draft the whole comic now. Nothing was spent.' });
    }
  }
];
