// "From a chat" in the studio composer's + menu (dr-chatlink): a recent Chat conversation pulled in as script text.
// Pure: the transcript is built here and handed to the composer as a plain .txt file, through the same path as a script
// file (limits, the Director's text attachment rules). Nothing is sent until the person sends their message.
//
// Privacy: an answer that read the person's connected accounts (Gmail, Drive…) never leaves Chat this way, by the app's
// one rule (components/chat/connectorPrivacy.ts turnCarriesConnectorData: the server's mark, or a connector tool among
// the turn's tool events, for older chats and replies the server did not mark), and neither do error placeholders or
// calm notices. Only the words: no attachments, images or cards.

import type { ChatSession, ChatTurn } from '../../../services/chatStorage';
import { turnCarriesConnectorData } from '../../chat/connectorPrivacy';

/** How many recent chats the sheet lists. */
export const FROM_CHAT_LIST_MAX = 12;

const clean = (text: unknown): string => (typeof text === 'string' ? text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : '');

/** A turn that may come into the studio: the person's words, or a finished answer that read no connected account. */
const usable = (turn: ChatTurn): boolean => !turn.error && !turn.notice && !turnCarriesConnectorData(turn) && !!clean(turn.content);

/** The chats worth listing: those with at least one thing the person said, newest first. */
export function recentChats(sessions: readonly ChatSession[], max = FROM_CHAT_LIST_MAX): ChatSession[] {
  return sessions
    .filter((s) => Array.isArray(s.turns) && s.turns.some((t) => t.role === 'user' && usable(t)))
    .slice()
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, max);
}

export interface ChatScript {
  name: string;
  text: string;
  /** Answers left out because they read a connected account. */
  leftOut: number;
  truncated: boolean;
}

/** The chat as script text ("You:" / "Assistant:"), within `maxChars`; null when nothing in it can come in. */
export function chatScriptText(session: ChatSession, maxChars: number): ChatScript | null {
  const title = clean(session.title) || 'Untitled chat';
  const turns = Array.isArray(session.turns) ? session.turns : [];
  const leftOut = turns.filter((t) => turnCarriesConnectorData(t) && !!clean(t.content)).length;
  const parts = turns.filter(usable).map((t) => `${t.role === 'user' ? 'You' : 'Assistant'}: ${clean(t.content)}`);
  if (!parts.length) return null;
  const full = `From the chat “${title}”\n\n${parts.join('\n\n')}`;
  const truncated = full.length > maxChars;
  const safeName = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Chat';
  return { name: `${safeName}.txt`, text: truncated ? full.slice(0, maxChars) : full, leftOut, truncated };
}
