// Picked for you (docs/features/live-agent.md § Picked for you): another tile on a Picked card. FREE, no model call.
//
// The Director decided (offer_choices, or the studio's drawings card) and posted a non-blocking options card with the
// choice it applied checked. A tap sends pick_option {msgId, cardId, optionId}: the server finds the card, refuses one
// the chat moved past or a newer card about the same thing replaced, re-checks the tile's action is free (a stored card
// may be old or tampered with), runs it through the same path any free edit takes (use_preset, or a sanitized patch),
// and stamps `picked` (plus `answered`, so the settled line reads "You picked …") with one message_patch. Undo is
// another pick_option back to the tile that was picked before. An old client that does not know pick_option sends the
// tile's words instead, and the Director handles it as a message.

import type { Card, Msg } from '../../../../shared/comic/doc.js';
import { isChoiceAction } from '../../../../shared/comic/doc.js';
import { isSpendAction, type StudioAction } from '../../../../shared/comic/ops.js';
import { buildSettleIndex, isPickedCard, settleOf } from '../../../../shared/comic/settle.js';
import type { ActionHandler } from '../extensions.js';
import type { ActionOutcome, StartedAction } from '../jobs.js';
import { startAction } from '../jobs.js';
import type { StudioContext, StudioErrorCode } from '../types.js';

type PickOptionAction = Extract<StudioAction, { type: 'pick_option' }>;
type OptionsCard = Extract<Card, { type: 'options' }>;

const finished = (outcome: ActionOutcome): StartedAction => ({ outcome, done: Promise.resolve() });
const refused = (message: string, code: StudioErrorCode = 'CONFLICT'): StartedAction => finished({ status: 'blocked', message, code });
const id = (v: unknown): string => (typeof v === 'string' && v.length <= 80 ? v : '');

/** The message and Picked card a tap names, as stored (undefined when either is gone). */
export const findPickedCard = (ctx: Pick<StudioContext, 'session'>, msgId: string, cardId: string): { msg: Msg; card: OptionsCard } | undefined => {
  const msg = ctx.session.doc.conversation.find((m) => m.id === msgId && m.role === 'assistant');
  const card = msg?.cards?.find((c): c is OptionsCard => c.type === 'options' && c.id === cardId);
  return msg && card ? { msg, card } : undefined;
};

export async function runPickOption(ctx: StudioContext, action: PickOptionAction): Promise<StartedAction> {
  const msgId = id(action.msgId);
  const cardId = id(action.cardId);
  const optionId = id(action.optionId);
  if (!msgId || !cardId || !optionId) return refused('That choice is missing.', 'BAD_REQUEST');
  const found = findPickedCard(ctx, msgId, cardId);
  if (!found || !isPickedCard(found.card)) return refused('That choice is no longer on screen.');
  // A card the chat moved past, or one a newer card about the same thing replaced, is settled: it changes nothing now.
  const settle = settleOf(buildSettleIndex(ctx.session.doc), found.msg, found.card);
  if (!settle || settle.state === 'settled') return refused('That choice was replaced — ask the Director to change it.');
  const choice = found.card.choices.find((c) => c.id === optionId);
  if (!choice) return refused('That choice is no longer on screen.');
  if (found.card.picked === choice.id) return finished({ status: 'done', message: `“${choice.label}” is already picked.` });
  // Free only, checked again on the server whatever the stored card says.
  const act = choice.action;
  if (!act || !isChoiceAction(act) || isSpendAction(act as StudioAction)) return refused('That choice needs the Director — say it in the chat.', 'BAD_REQUEST');
  const started = await startAction(ctx, act as StudioAction, { confirmed: true, origin: 'user', collectCard: () => undefined });
  if (started.outcome.status !== 'done') return started;
  // The same card, re-read: the action committed first (a use_preset stamps only style_presets cards).
  const fresh = findPickedCard(ctx, msgId, cardId);
  if (fresh) {
    const cards = (fresh.msg.cards || []).map((c) => (c.type === 'options' && c.id === cardId ? { ...fresh.card, picked: choice.id, answered: [choice.id] } : c));
    ctx.session.commit([{ op: 'message_patch', id: fresh.msg.id, patch: { cards } }], { origin: 'user', label: `Picked: ${choice.label}` });
  }
  return finished({ status: 'done', message: `Picked “${choice.label}”. Free — no AI.` });
}

export const PICK_OPTION_ACTIONS: ActionHandler[] = [
  { type: 'pick_option', spend: false, run: (ctx, action) => runPickOption(ctx, action as PickOptionAction) } as ActionHandler
];
