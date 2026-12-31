import { useEffect, useRef, useState } from 'react';
import { stillReading, useStillReading } from '../../services/chatFiles/drafts';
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
  /** Told what waits now, or null: kept with the box's draft, so a reload does not lose it. */
  keep?: (message: QueuedMessage | null) => void;
}

/**
 * One message written while the answer is still coming, or sent while one of its files is still being read. It goes by
 * itself once the answer lands and the files are read. If the answer fails or is stopped the next thing to say may well be
 * different, so it returns to the box instead; the same when the person leaves the chat, so nothing is ever sent from a
 * chat nobody is looking at. After a reload it is in the box too (`keep`).
 */
export function useQueuedMessage(options: QueueOptions) {
  const [queued, setQueued] = useState<QueuedMessage | null>(null);
  const held = useRef<QueuedMessage | null>(null);
  const latest = useRef(options);
  latest.current = options;
  /** It waited for an answer, whose end decides; one that only waited for a file simply goes. */
  const forAnswer = useRef(false);
  const reading = useStillReading(queued?.files ?? []);

  const hold = (message: QueuedMessage | null) => {
    held.current = message;
    setQueued(message);
    latest.current.keep?.(message);
  };
  const take = (): QueuedMessage | null => {
    const message = held.current;
    if (message) hold(null);
    return message;
  };

  const add = (message: QueuedMessage) => {
    const before = held.current;
    if (!before) forAnswer.current = latest.current.busy;
    hold(before ? { text: [before.text, message.text].filter(Boolean).join('\n\n'), files: [...before.files, ...message.files] } : message);
  };
  const takeBack = () => {
    const message = take();
    if (message) latest.current.giveBack(message);
  };

  /** Without the files that are still being read: they go back in the box. */
  const goWithout = () => {
    const message = held.current;
    if (!message) return;
    const late = new Set(stillReading(message.files));
    const files = message.files.filter((f) => !late.has(f.id));
    latest.current.giveBack({ text: '', files: message.files.filter((f) => late.has(f.id)) });
    hold(message.text || files.length ? { text: message.text, files } : null);
  };

  const { busy } = options;
  useEffect(() => {
    if (busy) {
      if (held.current) forAnswer.current = true;
      return;
    }
    if (reading) return;
    const message = take();
    if (!message) return;
    if (!forAnswer.current || latest.current.landed()) latest.current.send(message);
    else latest.current.giveBack(message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, reading, queued]);
  useEffect(() => () => {
    const message = held.current;
    if (!message) return;
    held.current = null;
    latest.current.keep?.(null);
    latest.current.giveBack(message);
  }, []);

  return { queued, reading: reading ? reading.split(' ') : [], add, takeBack, goWithout };
}
