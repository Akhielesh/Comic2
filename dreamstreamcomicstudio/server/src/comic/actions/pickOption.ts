// Picked for you (docs/features/live-agent.md § Picked for you): another tile on a Picked card. FREE, no model call.
//
// The Director decided (offer_choices, or the studio's drawings card) and posted a non-blocking options card with the
// choice it applied checked. A tap sends pick_option {msgId, cardId, optionId}: the server finds the card, refuses one
// the chat moved past or a newer card about the same thing replaced, re-checks the tile's action is free (a stored card
// may be old or tampered with), runs it through the same path any free edit takes (use_preset, or a sanitized patch),
// and stamps `picked` (plus `answered`, so the settled line reads "You picked …") with one message_patch. Undo is
// another pick_option back to the tile that was picked before. A stamp counts only while the comic still holds the tile
// (shared/comic/pickedTile.ts tileHolds): a receipt Undo of the pick unchecks it on the card, and the tile applies
// again. An old client that does not know pick_option sends the tile's words instead, and the Director handles it as a
// message.
//
// A question card (ask_user) answers the same way only for a picture tile (STY-4: its action is a free library_use):
// the picture is adopted and the card is stamped `answered` with that tile, so the question settles.

import type { Card, Msg } from '../../../../shared/comic/doc.js';
import { isChoiceAction } from '../../../../shared/comic/doc.js';
import { isSpendAction, type StudioAction } from '../../../../shared/comic/ops.js';
import { tileHolds, tileOps } from '../../../../shared/comic/pickedTile.js';
import { buildSettleIndex, isPickedCard, settleOf } from '../../../../shared/comic/settle.js';
import type { ActionHandler } from '../extensions.js';
import type { ActionOutcome, StartedAction } from '../jobs.js';
import { startAction } from '../jobs.js';
import { logPickedChange, pickedAboutOf } from '../counters.js';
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

// The tile's change as it runs now, and whether the comic still holds it: one rule with the card (shared/comic/pickedTile.ts).
export { tileOps };

export async function runPickOption(ctx: StudioContext, action: PickOptionAction): Promise<StartedAction> {
  const msgId = id(action.msgId);
  const cardId = id(action.cardId);
  const optionId = id(action.optionId);
  if (!msgId || !cardId || !optionId) return refused('That choice is missing.', 'BAD_REQUEST');
  const found = findPickedCard(ctx, msgId, cardId);
  if (!found) return refused('That choice is no longer on screen.');
  // A question card whose tile adopts a picture (find_images' picture options) is answered by one tap, too.
  if (!isPickedCard(found.card)) return runAskedPicture(ctx, found, optionId);
  // A card the chat moved past, or one a newer card about the same thing replaced, is settled: it changes nothing now.
  const settle = settleOf(buildSettleIndex(ctx.session.doc), found.msg, found.card);
  if (!settle || settle.state === 'settled') return refused('That choice was replaced — ask the Director to change it.');
  const choice = found.card.choices.find((c) => c.id === optionId);
  if (!choice) return refused('That choice is no longer on screen.');
  // Already picked only while the comic still holds it: an Undo from the reply's receipt (or any edit that took it back)
  // leaves the stamp, and a tap on that tile applies it again.
  if (found.card.picked === choice.id && tileHolds(ctx.session.doc, choice.action)) return finished({ status: 'done', message: `“${choice.label}” is already picked.` });
  // Free only, checked again on the server whatever the stored card says.
  const act = choice.action;
  if (!act || !isChoiceAction(act) || isSpendAction(act as StudioAction)) return refused('That choice needs the Director — say it in the chat.', 'BAD_REQUEST');
  const tile = tileOps(ctx.session.doc, act);
  // A preset tile the person taps is their own ask: it may replace the look their drawings lead (style-from-drawings.md).
  const run = tile?.type === 'use_preset' ? { ...tile, switchFrom: 'samples' as const } : tile;
  if (run) {
    const started = await startAction(ctx, run as StudioAction, { confirmed: true, origin: 'user', collectCard: () => undefined });
    if (started.outcome.status !== 'done') return started;
  }
  // The same card, re-read: the action committed first (a use_preset stamps only style_presets cards).
  const fresh = findPickedCard(ctx, msgId, cardId);
  if (fresh) {
    const cards = (fresh.msg.cards || []).map((c) => (c.type === 'options' && c.id === cardId ? { ...fresh.card, picked: choice.id, answered: [choice.id] } : c));
    ctx.session.commit([{ op: 'message_patch', id: fresh.msg.id, patch: { cards } }], { origin: 'user', label: `Picked: ${choice.label}` });
  }
  // The person changed one of the Director's picks (KID-5 counter): what it was about, as an enum, and nothing else.
  logPickedChange(pickedAboutOf(found.card.about));
  return finished({ status: 'done', message: `Picked “${choice.label}”. Free — no AI.` });
}

/**
 * One tap on a picture option of a question card (ask_user's `image` visual, STY-4): its library_use runs at once (free,
 * no model call, no typing) and the card is answered with that tile. Only while the card still asks; any other tile of
 * a question card is answered in words, as before.
 */
async function runAskedPicture(ctx: StudioContext, found: { msg: Msg; card: OptionsCard }, optionId: string): Promise<StartedAction> {
  const choice = found.card.choices.find((c) => c.id === optionId);
  const act = choice?.action;
  if (!choice || !act || !isChoiceAction(act) || act.type !== 'library_use') return refused('That choice is no longer on screen.');
  if (found.card.answered?.length) return refused('That question was already answered.');
  const settle = settleOf(buildSettleIndex(ctx.session.doc), found.msg, found.card);
  if (!settle || settle.state === 'settled') return refused('That question was replaced — ask the Director again.');
  // No collectCard: a picture a rule blocks posts its own note (one sentence and the closest looks). A card's tile adopts
  // as a tap does: only an Undo carries a restore.
  const { restore: _restore, ...use } = act as Extract<StudioAction, { type: 'library_use' }>;
  const started = await startAction(ctx, use as StudioAction, { confirmed: true, origin: 'user' });
  if (started.outcome.status !== 'done') return started;
  const fresh = findPickedCard(ctx, found.msg.id, found.card.id);
  if (fresh && !fresh.card.answered?.length) {
    const cards = (fresh.msg.cards || []).map((c) => (c.type === 'options' && c.id === found.card.id ? { ...fresh.card, answered: [choice.id] } : c));
    ctx.session.commit([{ op: 'message_patch', id: fresh.msg.id, patch: { cards } }], { origin: 'user', label: `Picked: ${choice.label}` });
  }
  return started;
}

export const PICK_OPTION_ACTIONS: ActionHandler[] = [
  { type: 'pick_option', spend: false, run: (ctx, action) => runPickOption(ctx, action as PickOptionAction) } as ActionHandler
];
