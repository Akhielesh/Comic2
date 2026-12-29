import { useEffect, useRef, useState } from 'react';
import type { ChatAttachment } from '../../services/chatStorage';

export interface QueuedMessage {
  text: string;
  files: ChatAttachment[];
}

interface QueueOptions {
  /** An answer is still being written. */
  busy: boolean;
  /** Whether the answer that just ended arrived whole (not failed, stopped or cut off). Read when `busy` ends. */
  landed: () => boolean;
  send: (message: QueuedMessage) => void;
  /** Puts the words and files back in the box (or in this chat's draft, when the box is gone). */
  giveBack: (message: QueuedMessage) => void;
}

/**
 * One message written while the answer is still coming. It goes by itself once the answer lands. If the answer fails or
 * is stopped the next thing to say may well be different, so it returns to the box instead; the same when the person
 * leaves the chat, so nothing is ever sent from a chat nobody is looking at.
 */
export function useQueuedMessage(options: QueueOptions) {
  const [queued, setQueued] = useState<QueuedMessage | null>(null);
  const held = useRef<QueuedMessage | null>(null);
  const latest = useRef(options);
  latest.current = options;

  const hold = (message: QueuedMessage | null) => {
    held.current = message;
    setQueued(message);
  };
  const take = (): QueuedMessage | null => {
    const message = held.current;
    if (message) hold(null);
    return message;
  };

  const add = (message: QueuedMessage) => {
    const before = held.current;
    hold(before ? { text: [before.text, message.text].filter(Boolean).join('\n\n'), files: [...before.files, ...message.files] } : message);
  };
  const takeBack = () => {
    const message = take();
    if (message) latest.current.giveBack(message);
  };

  const { busy } = options;
  useEffect(() => {
    if (busy) return;
    const message = take();
    if (!message) return;
    if (latest.current.landed()) latest.current.send(message);
    else latest.current.giveBack(message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);
  useEffect(() => () => {
    const message = held.current;
    held.current = null;
    if (message) latest.current.giveBack(message);
  }, []);

  return { queued, add, takeBack };
}
