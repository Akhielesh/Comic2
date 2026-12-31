// Who pays for chat answers when a person has both their own key and DreamStream usage.
//
// A key on this device is sent with every chat message, and the server then uses it. Choosing DreamStream in the chat's
// list of sources keeps the key where it is and leaves it out of chat requests, for the providers DreamStream can serve
// itself. The choice belongs to the account on this device: another account signing in here starts without it.
//
// Small on purpose: services/apiClient reads it for every chat request.

import { isChatModelPath } from './chatRouting';
import { getLocalOwner } from './localOwner';

const STORAGE = 'ds.chat.payWith';
export const CHAT_PAY_WITH_CHANGED = 'dreamstream:chat-pay-with:changed';

export type ChatPayWith = 'own' | 'dreamstream';

const stored = (): string | null => {
  try {
    return window.localStorage.getItem(STORAGE);
  } catch {
    return null;
  }
};

export const chatPaysWith = (): ChatPayWith => {
  const owner = getLocalOwner();
  return owner !== null && stored() === `dreamstream:${owner}` ? 'dreamstream' : 'own';
};

/** False when it could not be kept (no account here, or this browser refuses to store it): nothing has changed then. */
export const setChatPaysWith = (next: ChatPayWith): boolean => {
  const owner = getLocalOwner();
  try {
    if (next === 'dreamstream' && owner) window.localStorage.setItem(STORAGE, `dreamstream:${owner}`);
    else window.localStorage.removeItem(STORAGE);
  } catch {
    return chatPaysWith() === next;
  }
  try {
    window.dispatchEvent(new CustomEvent(CHAT_PAY_WITH_CHANGED));
  } catch {
    /* no events here */
  }
  return chatPaysWith() === next;
};

/** Whether this request leaves the person's own key at home: Chat set to DreamStream, for a provider it serves itself. */
export const leavesOwnKeyHome = (path: string, provider: { platformServed?: boolean }): boolean =>
  provider.platformServed === true && isChatModelPath(path) && chatPaysWith() === 'dreamstream';
