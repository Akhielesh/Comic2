// A request from the board to the chat. In a chat answer the message box is on the page and sends the words at once.
// On a board of its own there is no message box: unless the page takes the request itself (preventDefault), the words
// wait as a draft the chat opens with, so a press is never lost. In the gallery a sample asks nobody anything: the event
// is stopped there, and nothing is kept either.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { queueChatSeed } from '../../../services/chatStorage';
import { announce } from '../../ds';
import { useCardFrame } from '../artifacts/kit/flow';

export type Asked = 'sent' | 'draft' | 'stopped';

/**
 * What a new chat has to know to do what a press on this page asks for: the page's own words for the thing it is about.
 * A chat answer needs none, the chat it stands in knows. Asked for only when a press is made.
 */
export const AboutPage = createContext<(() => string) | null>(null);

export const askChat = (text: string, inChat: boolean, about?: (() => string) | null): Asked => {
  let through = false;
  const heard = () => {
    through = true;
  };
  const asked = new CustomEvent('dreamstream:send', { detail: { text }, cancelable: true });
  window.addEventListener('dreamstream:send', heard);
  window.dispatchEvent(asked);
  window.removeEventListener('dreamstream:send', heard);
  if (!through) return 'stopped';
  if (inChat || asked.defaultPrevented) return 'sent';
  queueChatSeed(about ? `${text}\n\n${about()}` : text);
  return 'draft';
};

const SAID: Record<Asked, string> = { sent: 'Sent to the chat', draft: 'Waiting in your chat box', stopped: 'Samples do not send' };

/** Asks the chat, and says for a moment what became of it. */
export const useAskChat = (): { ask(text: string): void; said: string | null } => {
  const { inAnswer, edged } = useCardFrame();
  const inChat = inAnswer || edged;
  const about = useContext(AboutPage);
  const [said, setSaid] = useState<string | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const ask = useCallback((text: string) => {
    const words = SAID[askChat(text, inChat, about)];
    announce(words);
    setSaid(words);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSaid(null), 4000);
  }, [inChat, about]);
  return { ask, said };
};
