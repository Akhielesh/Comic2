// Skip on the "While it draws" card (fn-premiere; docs/features/settled-cards.md § While it draws).
//
// Free: it stamps the card `skipped: true` (a server-only `message_patch` on the card's message, the draft-offer
// pattern), so a reload and another device read the same settled line, and changes nothing else. The same stamp is
// Done once something was picked: then the outcome names the picks, never "skipped". Every pick on the
// card is the studio's own free patch with Undo; only Skip needs the server.

import type { FinishingCard, Msg } from '../../../../shared/comic/doc.js';
import type { StudioAction } from '../../../../shared/comic/ops.js';
import { finishingPicks } from '../../../../shared/comic/settle.js';
import type { ActionHandler } from '../extensions.js';
import type { ActionOutcome, StartedAction } from '../jobs.js';
import { StudioError, type StudioSessionApi } from '../types.js';

type SkipAction = Extract<StudioAction, { type: 'skip_finishing' }>;

/** The message holding finishing card `cardId` (newest first), with the card as stored. */
export const findFinishingCard = (session: Pick<StudioSessionApi, 'doc'>, cardId: string): { msg: Msg; card: FinishingCard } | undefined => {
  const conversation = session.doc.conversation;
  for (let i = conversation.length - 1; i >= 0; i -= 1) {
    const msg = conversation[i];
    const card = msg.cards?.find((c): c is FinishingCard => c.type === 'finishing' && c.id === cardId);
    if (card) return { msg, card };
  }
  return undefined;
};

const finished = (outcome: ActionOutcome): StartedAction => ({ outcome, done: Promise.resolve() });

export const FINISHING_ACTIONS: ActionHandler[] = [
  {
    type: 'skip_finishing',
    spend: false,
    async run(ctx, action) {
      const cardId = (action as SkipAction).cardId;
      if (typeof cardId !== 'string' || !cardId || cardId.length > 80) {
        throw new StudioError('BAD_REQUEST', 'That card could not be read. Nothing was changed.', { status: 400 });
      }
      const found = findFinishingCard(ctx.session, cardId);
      if (!found) return finished({ status: 'blocked', message: 'That card is no longer in the conversation. Nothing was changed.' });
      if (found.card.skipped) return finished({ status: 'done', message: 'The finishing touches were already skipped.' });
      const cards = (found.msg.cards || []).map((c) => (c.type === 'finishing' && c.id === cardId ? { ...found.card, skipped: true as const } : c));
      ctx.session.commit([{ op: 'message_patch', id: found.msg.id, patch: { cards } }], { origin: 'job' });
      // Done (the card had picks) is not a skip: say what the book has now, so the Director never re-offers them.
      const picks = finishingPicks(found.card, ctx.session.doc);
      return finished({
        status: 'done',
        message: picks.length
          ? `The creator finished the finishing touches: ${picks.join(', ')}. They can change them any time on the Pages tab.`
          : 'The creator skipped the finishing touches for now. Nothing changed; they stay on the Pages tab.'
      });
    }
  }
];
