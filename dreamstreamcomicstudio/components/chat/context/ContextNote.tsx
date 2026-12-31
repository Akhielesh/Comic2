// One line above the message box when the next question will not find the chat as it is: the model picked is too small
// for all of it, or the chat is nearly full and nothing is set to make room. Nothing at any other time.

import React from 'react';
import { MessagesSquare } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { pagesOf } from '../../../shared/context/budget';
import { FOCUS_RING, INK, MUTED, WRAP_TEXT } from '../studioDesign';
import { foldJob } from './contextPlan';
import { useContextViewValue, type ContextViewValue } from './useContextView';

export interface ContextNoteWords {
  text: string;
  /** What one press does about it, or shows. */
  action: 'compact' | 'see';
}

export const contextNoteOf = (view: Pick<ContextViewValue, 'reading' | 'modelName' | 'measured' | 'auto' | 'state'>): ContextNoteWords | null => {
  const { reading, modelName, measured, auto, state } = view;
  const { budget, plan, room } = reading;
  if (state === 'busy') return null;
  const name = modelName || 'The model';
  if (budget.state === 'over') {
    return foldJob(reading, 'asked')
      ? { text: `${name} has room for ${pagesOf(budget.room)}, less than this chat. It will read the older messages as a short summary and the newest ones whole.`, action: 'compact' }
      : { text: `${name} has room for ${pagesOf(budget.room)}, and the newest messages alone are longer. It will read them shortened. A model with more room reads them whole.`, action: 'see' };
  }
  // The last answer came from a model that read more of it than this one will.
  if (plan.summary && !room.assumed && measured?.size && measured.size > room.size) {
    return { text: `${name} has less room than the last model, so it reads the first ${plan.summary.turns} messages as a summary.`, action: 'see' };
  }
  if (budget.state === 'near' && !auto && foldJob(reading, 'asked')) {
    return { text: `This chat is almost full for ${modelName || 'most models'}. Compact it to make room, or start a new one.`, action: 'compact' };
  }
  return null;
};

export const ContextNote: React.FC = () => {
  const view = useContextViewValue();
  const note = view && !view.busy ? contextNoteOf(view) : null;
  if (!view || !note) return null;
  return (
    <div data-context-note={note.action} className={cn('flex items-start gap-1.5 text-[length:var(--ds-text-sm)] leading-5', MUTED)}>
      <MessagesSquare aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <p role="status" className={cn('m-0 flex-1 py-px', WRAP_TEXT)}>
        {note.text}{' '}
        <button
          type="button"
          onClick={() => (note.action === 'compact' ? void view.controls.compact(view.chatId) : view.setOpen(true))}
          className={cn('font-medium underline underline-offset-2 coarse:-my-2.5 coarse:py-2.5', INK, FOCUS_RING)}
        >
          {note.action === 'compact' ? 'Compact now' : 'See what it reads'}
        </button>
      </p>
    </div>
  );
};
