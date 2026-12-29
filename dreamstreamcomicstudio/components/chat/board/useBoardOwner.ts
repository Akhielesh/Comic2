// Whose boards are on screen, as React state. Used as a key, it starts a view again for the next account.
import { useSyncExternalStore } from 'react';
import { BOARD_OWNER_CHANGED, ownerTag } from '../../../services/board/owner';

const subscribe = (fn: () => void) => {
  // On a sign-out the tab's session goes first and what this browser holds a moment later: look once more after that.
  const moved = () => { fn(); queueMicrotask(fn); };
  window.addEventListener(BOARD_OWNER_CHANGED, moved);
  return () => window.removeEventListener(BOARD_OWNER_CHANGED, moved);
};

export const useBoardOwner = (): string => useSyncExternalStore(subscribe, ownerTag, ownerTag);
