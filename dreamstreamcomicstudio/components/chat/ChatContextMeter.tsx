import React from 'react';
import { MessagesSquare } from 'lucide-react';
import { cn } from '../../lib/utils';
import { MUTED } from './studioDesign';

/** From here on it is worth knowing; before it, a token count means nothing to anyone. */
const LONG = 0.75;
const NEARLY_FULL = 0.9;

/** One line above the message box when a chat nears what its model can take in at once; nothing until then. */
export const ChatContextMeter: React.FC<{ usedTokens: number; contextLength: number }> = ({ usedTokens, contextLength }) => {
  const share = contextLength > 0 ? usedTokens / contextLength : 0;
  if (share < LONG) return null;
  return (
    <p className={cn('flex items-start gap-1.5 text-[length:var(--ds-text-sm)] leading-5', MUTED)}>
      <MessagesSquare aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span>
        This chat is getting long. {share < NEARLY_FULL ? 'Answers stay sharper in a new one.' : 'The model may soon miss what was said first. A new chat starts fresh.'}
      </span>
    </p>
  );
};
