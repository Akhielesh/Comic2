import React, { useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { sendChatMessage } from '../../../../services/chatApi';
import { friendlyChatError } from '../../../../services/chatErrors';
import { getLockedChatModel } from '../../../../services/appSettings';
import { cn } from '../../../../lib/utils';
import { IconButton, Input } from '../../../ds';
import { MUTED, WRAP_TEXT } from '../../studioDesign';
import { ChatMarkdown } from '../../ChatMarkdown';

/** One question, one answer, without leaving the board. It keeps the last exchange only. */
export const AiChatTile: React.FC = () => {
  const [draft, setDraft] = useState('');
  const [exchange, setExchange] = useState<{ q: string; a: string; failed?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const ask = async () => {
    const q = draft.trim();
    if (!q || busy) return;
    setBusy(true);
    setDraft('');
    setExchange({ q, a: '' });
    try {
      const locked = getLockedChatModel();
      const answer = await sendChatMessage({ messages: [{ role: 'user', content: q }], ...(locked ? { model: locked.id, source: locked.source } : {}) } as never);
      setExchange({ q, a: answer.text || 'No answer came back. Ask again.', failed: !answer.text });
    } catch (cause) {
      setExchange({ q, a: friendlyChatError(cause), failed: true });
      setDraft(q);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-live="polite">
        {exchange ? (
          <>
            <p className={cn('m-0 text-xs font-medium leading-4', MUTED, WRAP_TEXT)}>{exchange.q}</p>
            {busy ? (
              <p className="ds-shimmer-text m-0 mt-1 text-[13px] leading-5">Thinking about it</p>
            ) : exchange.failed ? (
              <p role="alert" className={cn('m-0 mt-1 text-[13px] leading-5 text-[var(--ds-ink)]', WRAP_TEXT)}>{exchange.a}</p>
            ) : (
              <div className="mt-1 text-[13px] leading-5 text-[var(--ds-ink)]">
                <ChatMarkdown text={exchange.a} />
              </div>
            )}
          </>
        ) : (
          <p className={cn('m-0 text-xs leading-4', MUTED)}>A quick question without leaving the board. Try “Will it rain in Tokyo this weekend?”</p>
        )}
      </div>
      <form
        className="flex shrink-0 items-center gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          void ask();
        }}
      >
        <Input value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="Your question" placeholder="Ask a question" className="h-8 min-w-0 flex-1" />
        <IconButton type="submit" variant="default" size="default" label="Ask" disabled={busy || !draft.trim()}>
          <ArrowUp />
        </IconButton>
      </form>
    </div>
  );
};
