// "Wait and retry" on an outage card (dr-resume; docs/features/reliability.md § Outages).
//
// The wait lives on the card (Card `model_outage`.wait), so every tab, device and reload read the same state, and a closed
// page loses nothing. Nothing here runs on a clock: the routes try a waiting wait on the next natural request for the
// comic (opening it, a message, a paid or approving action, or arming the wait itself), after one health read.
//
//   - `outage_wait` (free): arms the wait — the card must carry a spend `blockedAction` and not have started it already
//     — binding the price the person saw (the action's own quote, else the price now), and stamping the moment
//     (`runAt`: the run's messages carry it, so they never pass a card asked since). `stop: true` is "Don't retry".
//     A restricted account cannot arm one (it cannot spend).
//   - `tryOutageWaits` (../outageWait.ts): each waiting wait, oldest first. Past OUTAGE_WAIT_MAX_MS it expires; a comic that now draws that
//     spend on another model refuses it; while the person has an approval to answer (an open gate, a proposed plan of
//     work; not the Book card, which stays up until the comic is drawn) it keeps waiting, so a retry that re-gates never
//     replaces theirs; otherwise ONE health read per model. `ok` or `unknown` (nothing says the model
//     is still in trouble: the money-safe preflight lets both through too) starts it — claimed on the card first, then
//     `startAction` with the bound quote, `confirmed`, as the person's own tap, so the stale-quote re-gate, the budget,
//     the big-spend Approve, the balance check and the preflight all still apply. `degraded` (a half-open probe that
//     usually fails) and `down` leave it waiting. One try at a time per comic.

import type { Card, ComicDoc, Msg, OutageWait } from '../../../../shared/comic/doc.js';
import { getImageModel } from '../../../../shared/comic/models.js';
import { isSpendAction, type StudioAction } from '../../../../shared/comic/ops.js';
import type { ActionHandler } from '../extensions.js';
import type { ActionOutcome, StartedAction } from '../jobs.js';
import { StudioError, type StudioContext } from '../types.js';

export type OutageCard = Extract<Card, { type: 'model_outage' }>;
type OutageWaitAction = Extract<StudioAction, { type: 'outage_wait' }>;

const finished = (outcome: ActionOutcome): StartedAction => ({ outcome, done: Promise.resolve() });

/** The message holding outage card `cardId` (newest first), with the card as stored. */
export const findOutage = (doc: ComicDoc, cardId: string): { msg: Msg; card: OutageCard } | undefined => {
  const conversation = doc.conversation;
  for (let i = conversation.length - 1; i >= 0; i -= 1) {
    const msg = conversation[i];
    const card = msg.cards?.find((c): c is OutageCard => c.type === 'model_outage' && c.id === cardId);
    if (card) return { msg, card };
  }
  return undefined;
};

/** Outage cards whose wait is waiting, oldest first. */
export const waitingCards = (doc: ComicDoc): OutageCard[] =>
  doc.conversation.flatMap((m) => (m.role === 'assistant' ? (m.cards || []).filter((c): c is OutageCard => c.type === 'model_outage' && c.wait?.state === 'waiting') : []));

/** Is any wait waiting on this comic? (A scan of at most the doc's 160 messages: the routes ask it on every open.) */
export const hasWaitingOutage = (doc: ComicDoc): boolean => waitingCards(doc).length > 0;

/** Stamp the card's wait (a server-only message_patch on its message, the finishing-card pattern). */
export const stampWait = (ctx: StudioContext, found: { msg: Msg; card: OutageCard }, wait: OutageWait): void => {
  const cards = (found.msg.cards || []).map((c) => (c.type === 'model_outage' && c.id === found.card.id ? { ...c, wait } : c));
  ctx.session.commit([{ op: 'message_patch', id: found.msg.id, patch: { cards } }], { origin: 'job' });
};

/** A restricted account's refusal (OrchestratorContext.spendBlocked), or undefined. */
export const spendBlockedOf = (ctx: StudioContext): string | undefined => (ctx as { spendBlocked?: string }).spendBlocked;

export const nicknameOf = (modelId: string): string => getImageModel(modelId)?.nickname ?? 'the image model';

const quoteOf = (action: StudioAction): number | undefined => {
  const q = (action as { quotedUsd?: unknown }).quotedUsd;
  return typeof q === 'number' && Number.isFinite(q) && q >= 0 ? q : undefined;
};

export const OUTAGE_WAIT_ACTIONS: ActionHandler[] = [
  {
    type: 'outage_wait',
    spend: false,
    async run(ctx, action) {
      const { cardId, stop } = action as OutageWaitAction;
      if (typeof cardId !== 'string' || !cardId || cardId.length > 80) {
        throw new StudioError('BAD_REQUEST', 'That card could not be read. Nothing was changed.', { status: 400 });
      }
      const found = findOutage(ctx.session.doc, cardId);
      if (!found) return finished({ status: 'blocked', message: 'That outage card is no longer in the conversation. Nothing was changed.' });
      const name = nicknameOf(found.card.modelId);
      if (stop === true) {
        const wait = found.card.wait;
        if (wait?.state !== 'waiting') return finished({ status: 'done', message: 'Nothing was waiting on that card.' });
        stampWait(ctx, found, { ...wait, state: 'stopped', at: Date.now() });
        return finished({ status: 'done', message: `The creator stopped waiting for ${name}; nothing starts by itself.` });
      }
      const blocked = found.card.blockedAction;
      if (!blocked || !isSpendAction(blocked)) return finished({ status: 'blocked', message: 'There is nothing on that card to retry.' });
      // A restricted account cannot spend, so it cannot ask for a spend later either.
      const spendBlocked = spendBlockedOf(ctx);
      if (spendBlocked) return finished({ status: 'blocked', message: spendBlocked });
      if (found.card.wait?.state === 'waiting') return finished({ status: 'done', message: `Already waiting for ${name}.` });
      if (found.card.wait?.state === 'started') return finished({ status: 'blocked', message: 'That already started once. Nothing was changed.' });
      // jobs.ts loads this registry, so it is reached at call time (never at module load).
      const quotedUsd = quoteOf(blocked) ?? (await (await import('../jobs.js')).quoteSpendNow(ctx, blocked));
      // The price read may have awaited: arm only what is still there and still not waiting or started.
      const fresh = findOutage(ctx.session.doc, cardId);
      if (!fresh) return finished({ status: 'blocked', message: 'That outage card is no longer in the conversation. Nothing was changed.' });
      if (fresh.card.wait?.state === 'waiting' || fresh.card.wait?.state === 'started') return finished({ status: 'done', message: `Already waiting for ${name}.` });
      stampWait(ctx, fresh, { state: 'waiting', runAt: Date.now(), ...(quotedUsd !== undefined ? { quotedUsd } : {}) });
      return finished({
        status: 'done',
        message: `Waiting for ${name}: the blocked work starts once, by itself, on the next visit or request for this comic after ${name} is back (within a day). Nothing was spent yet.`
      });
    }
  }
];
