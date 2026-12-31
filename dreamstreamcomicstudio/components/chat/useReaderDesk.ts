// The chat's side of asking from the reader (services/reader/askAbout.ts): a question lands in the chat that is open, or
// in the one it belongs to, or in a new one, and a mark in a file can bring the chat back to where it was asked.
import { useEffect, useRef } from 'react';
import { openDesk, type AskPlace } from '../../services/reader/askAbout';
import { attachmentsOf, waitingAsks, type WaitingAsk } from '../../services/reader/waitingAsks';
import { isStreaming, subscribeChatStreams } from '../../services/chatStreams';
import type { ChatAttachment } from '../../services/chatStorage';
import { toast } from '../ds/Toast';

export interface ReaderDeskChat {
  /** Whose chats these are: the account id, or 'guest'. */
  owner: string;
  /** The chat a question goes to: the one named, if it is still there, else the open one, else a new one. */
  chatFor(id: string | undefined): string | null;
  /** False when nothing was sent. */
  send(text: string, attachments: ChatAttachment[], opts: { turnId: string; chatId: string }): Promise<boolean>;
  open(chatId: string): boolean;
  /** Run an answer again, as its Retry in the chat does. */
  again(chatId: string, answerId: string): void;
}

/** The row of a turn: ChatConversation.tsx marks each one. */
const rowOf = (turnId: string): HTMLElement | null => document.querySelector(`[data-turn-id="${CSS.escape(turnId)}"]`);

const goToTurn = (turnId: string, tries = 20): void => {
  const row = rowOf(turnId);
  if (row) row.scrollIntoView({ block: 'start', behavior: 'auto' });
  // The chat is only now being put on the page.
  else if (tries > 0) setTimeout(() => goToTurn(turnId, tries - 1), 50);
};

export const useReaderDesk = (chat: ReaderDeskChat): void => {
  const latest = useRef(chat);
  latest.current = chat;
  const { owner } = chat;
  useEffect(() => {
    waitingAsks.begin(owner);
    const go = (asked: WaitingAsk): void => {
      const { ask, turnId, chatId } = asked;
      void latest.current.send(ask.text, attachmentsOf(ask), { turnId, chatId }).then((sent) => {
        if (sent) return;
        waitingAsks.giveBack(asked);
        toast({ title: 'Your question was not sent', message: 'It is in the message box of the chat. Send it from there.', tone: 'attention' });
      });
    };
    const sendNext = (): void => {
      const next = waitingAsks.now().find((w) => !isStreaming(w.chatId));
      if (!next) return;
      waitingAsks.take(next.turnId);
      go(next);
    };
    // A tick later: the chat has written the end of the answer down by then.
    const unwatch = subscribeChatStreams(() => {
      if (waitingAsks.now().length) setTimeout(sendNext, 0);
    });
    const close = openDesk({
      ask: (ask): AskPlace | null => {
        const chatId = latest.current.chatFor(ask.chatId);
        if (!chatId) return null;
        const asked = { chatId, turnId: crypto.randomUUID(), ask };
        const waiting = isStreaming(chatId) || waitingAsks.now().some((w) => w.chatId === chatId);
        if (waiting) waitingAsks.add(asked);
        else go(asked);
        return { chatId, turnId: asked.turnId, waiting };
      },
      showTurn: ({ chatId, turnId }) => {
        if (!latest.current.open(chatId)) return false;
        goToTurn(turnId);
        return true;
      },
      again: (chatId, answerId) => latest.current.again(chatId, answerId)
    });
    return () => {
      unwatch();
      close();
      waitingAsks.end();
    };
  }, [owner]);
};
