import React from 'react';
import { Lightbulb } from 'lucide-react';
import type { ChatSession } from '../../services/chatStorage';
import { PILL, LABEL, HOVER_LIFT } from './studioDesign';
import { storedFollowUps } from './followUps';

// Proactive follow-up suggestions: clickable chips under the latest answer, so the assistant feels
// forward-looking rather than passive. They are bought ONCE per answer, right after it finishes
// (AIChatPlatform runGeneration, components/chat/followUps.ts), and stored on it. This component
// only renders the stored chips — it never fetches, so opening, switching back to or reloading a
// chat costs nothing. The chips vanish while a new turn streams and render nothing when the answer
// has none.

// The helper's view of the conversation (kept exported here for existing importers).
export { buildMessages } from './followUps';

export const FollowUpChips: React.FC<{
  session: ChatSession;
  busy: boolean;
  onSend: (text: string) => void;
}> = ({ session, busy, onSend }) => {
  const suggestions = busy ? [] : storedFollowUps(session);
  if (suggestions.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-1 animate-fade-in" aria-label="Suggested follow-ups">
      <span className={`flex items-center gap-1 ${LABEL}`}>
        <Lightbulb className="h-3.5 w-3.5" /> You might ask
      </span>
      {suggestions.map((s) => (
        <button
          key={s}
          type="button"
          // Sending appends a new turn: the chips belong to the previous answer and disappear.
          onClick={() => onSend(s)}
          className={`${PILL} px-3 py-1 text-[12px] font-medium hover:bg-[var(--ds-raised)] ${HOVER_LIFT}`}
        >
          {s}
        </button>
      ))}
    </div>
  );
};
