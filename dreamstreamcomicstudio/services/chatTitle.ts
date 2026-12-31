// What a chat is called before anybody names it. Apart from services/chatStorage.ts, which every page loads: the words
// that tell a health question in five languages are only needed where a chat is being written.
import { MEDICINE_TITLE, privateTitle } from '../shared/medicines/question';
import type { ChatSession } from './chatStorage';

/** A short, human title derived from the first user message. */
export const deriveSessionTitle = (text: string): string => {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New chat';
  // The list of chats is read over shoulders: what somebody takes, or has, is not its name.
  const quiet = privateTitle(clean);
  if (quiet) return quiet;
  return clean.length > 48 ? `${clean.slice(0, 48)}…` : clean;
};

/** A chat that read a medicine's label is not named after the medicine, unless the person named it so. */
export const quietTitle = (s: ChatSession): ChatSession =>
  s.titleAuto === false || s.title === MEDICINE_TITLE || !s.turns.some((t) => t.artifacts?.some((a) => a.type === 'medicine_leaflet')) ? s : { ...s, title: MEDICINE_TITLE };
