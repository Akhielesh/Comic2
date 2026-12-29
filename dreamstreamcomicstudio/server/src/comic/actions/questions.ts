// "Not now" on the Director's question, and what else closes one (shared/comic/questions.ts).
//
// A tap leaves no message in the chat, so the server writes the one thing the rule cannot derive: a stamp on the
// question's own message that it is over, and how. Free, no model call, and nothing else about the comic changes. The
// person can still answer: a tap on the closed line reopens the question on their screen.

import { openQuestionOf, questionStampOps } from '../../../../shared/comic/questions.js';
import type { StudioAction } from '../../../../shared/comic/ops.js';
import type { ActionHandler } from '../extensions.js';
import type { ActionOutcome, StartedAction } from '../jobs.js';
import { StudioError, type StudioSessionApi } from '../types.js';

type CloseAction = Extract<StudioAction, { type: 'close_question' }>;

const finished = (outcome: ActionOutcome): StartedAction => ({ outcome, done: Promise.resolve() });

/** The question open before the person did something: `closeAsked` ends it once that went ahead. */
export const askedNow = (session: Pick<StudioSessionApi, 'doc'>): string | undefined => openQuestionOf(session.doc)?.card.id;

/** They did something else on the comic: the question they were asked before it is over. Nothing when it already is. */
export function closeAsked(session: Pick<StudioSessionApi, 'doc' | 'commit'>, cardId: string | undefined): void {
  if (!cardId) return;
  const ops = questionStampOps(session.doc, 'acted', Date.now(), cardId);
  if (ops.length) session.commit(ops, { origin: 'job' });
}

export const QUESTION_ACTIONS: ActionHandler[] = [
  {
    type: 'close_question',
    spend: false,
    async run(ctx, action) {
      const cardId = (action as CloseAction).cardId;
      if (typeof cardId !== 'string' || !cardId || cardId.length > 80) {
        throw new StudioError('BAD_REQUEST', 'That question could not be read. Nothing was changed.', { status: 400 });
      }
      const ops = questionStampOps(ctx.session.doc, 'not_now', Date.now(), cardId);
      if (!ops.length) return finished({ status: 'done', message: 'That question was already closed.' });
      ctx.session.commit(ops, { origin: 'job' });
      return finished({ status: 'done', message: 'The creator said not now to that question. Nothing changed.' });
    }
  }
];
