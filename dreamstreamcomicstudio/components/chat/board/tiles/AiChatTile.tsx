import React, { useRef, useState } from 'react';
import { ArrowUp, MessageSquare, Square } from 'lucide-react';
import type { ChatRequest } from '../../../../apiTypes';
import { sendChatMessageStream } from '../../../../services/chatApi';
import { gatherClientContext } from '../../../../services/clientContext';
import { requestChatOpen } from '../../../../services/alerts/chatOpen';
import { getLockedChatModel } from '../../../../services/appSettings';
import { createEmptySession, saveChatSession, wasDeletedThisSession, type ChatTurn } from '../../../../services/chatStorage';
import { deriveSessionTitle } from '../../../../services/chatTitle';
import { putHotSession } from '../../../../services/chatStreams';
import { requestSignIn } from '../../../../services/signInRequest';
import { cn } from '../../../../lib/utils';
import { requestAccountSettings } from '../../../account/accountNav';
import { Button, IconButton, Input } from '../../../ds';
import { ChatMessageView } from '../../ChatMessageView';
import { HelpNow, UnderHelp } from '../../HelpNow';
import { MUTED, WRAP_TEXT } from '../../studioDesign';
import type { TurnFailureAction } from '../../TurnNotice';
import { useOneAnswer } from '../../useOneAnswer';

/** The ways out of a failure this tile can carry out itself; the rest is one tap away, in the chat. */
const ACTIONS: ReadonlySet<TurnFailureAction> = new Set(['use-auto', 'pick-up', 'open-keys', 'sign-in']);

/** One question, one answer, without leaving the board. It keeps the last exchange only. */
export const AiChatTile: React.FC = () => {
  const [draft, setDraft] = useState('');
  const [question, setQuestion] = useState<{ text: string; at: number } | null>(null);
  const { turn, busy, ask, stop, pickUp } = useOneAnswer();

  const send = async (text: string, anyModel = false) => {
    const q = text.trim();
    if (!q || busy) return;
    setQuestion({ text: q, at: Date.now() });
    setDraft('');
    const locked = anyModel ? null : getLockedChatModel();
    await ask(async (runId, handlers) => {
      const clientContext = await gatherClientContext().catch(() => undefined);
      const request: ChatRequest = {
        messages: [{ role: 'user', content: q }],
        runId,
        ...(locked ? { model: locked.id, source: locked.source as ChatRequest['source'] } : {}),
        ...(anyModel ? { routing: 'auto' as const } : {}),
        // Its cards are the chat's, and a board card saves itself.
        clientContext: { ...clientContext, savesBoards: true }
      };
      return sendChatMessageStream(request, handlers);
    });
  };

  /** The chat the answer on screen went on in. */
  const continued = useRef<{ turn: ChatTurn; id: string } | null>(null);

  /** The exchange becomes a chat of its own, opened: nothing is asked again. Pressed once more, it opens that chat. */
  const continueInChat = async () => {
    if (!question || !turn) return;
    if (continued.current?.turn === turn && !wasDeletedThisSession(continued.current.id)) {
      requestChatOpen(continued.current.id);
      return;
    }
    const asked: ChatTurn = { id: crypto.randomUUID(), role: 'user', content: question.text, createdAt: question.at };
    const session = createEmptySession({ title: deriveSessionTitle(question.text), titleAuto: true, turns: [asked, turn] });
    continued.current = { turn, id: session.id };
    await saveChatSession(session);
    putHotSession(session);
    requestChatOpen(session.id);
  };

  const onAction = (action: TurnFailureAction) => {
    if (action === 'pick-up') void pickUp();
    else if (action === 'use-auto' && question) void send(question.text, true);
    else if (action === 'open-keys') requestAccountSettings('settings');
    else if (action === 'sign-in') requestSignIn();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {question && turn ? (
          <>
            <p className={cn('m-0 mb-1 text-xs font-medium leading-4', MUTED, WRAP_TEXT)}>{question.text}</p>
            <HelpNow text={question.text} sentAt={question.at} className="mb-2" />
            <UnderHelp question={question.text}>
              <ChatMessageView
                turn={turn}
                generating={busy}
                busy={busy}
                isLast
                canUseAuto={Boolean(getLockedChatModel())}
                onRegenerate={() => void send(question.text)}
                onFailureAction={onAction}
                failureActions={ACTIONS}
              />
            </UnderHelp>
            {!busy ? (
              <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={() => void continueInChat()}>
                <MessageSquare aria-hidden /> Continue in chat
              </Button>
            ) : null}
          </>
        ) : (
          <p className={cn('m-0 text-xs leading-4', MUTED)}>A quick question without leaving the board. Try “Will it rain in Tokyo this weekend?”</p>
        )}
      </div>
      <form
        className="flex shrink-0 items-center gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft);
        }}
      >
        <Input value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="Your question" placeholder="Ask a question" className="h-8 min-w-0 flex-1" />
        {busy ? (
          <IconButton type="button" variant="outline" size="default" label="Stop" onClick={stop}><Square /></IconButton>
        ) : (
          <IconButton type="submit" variant="default" size="default" label="Ask" disabled={!draft.trim()}><ArrowUp /></IconButton>
        )}
      </form>
    </div>
  );
};
