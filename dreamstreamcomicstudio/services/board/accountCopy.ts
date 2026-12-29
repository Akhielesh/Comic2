// What the page knows about the account's copy of the boards, for the parts that wait for it or speak about it.
// services/board/sync.ts loads after sign-in and reports here; nothing here makes a request.
import { useSyncExternalStore } from 'react';
import { BOARD_OWNER_CHANGED, boardOwner } from './owner';

const CHANGED = 'dreamstream:board-account-copy';

/** The account whose boards were read since it signed in on this page, or could not be. */
let answeredFor: string | null = null;
let saver: ((boardId: string) => Promise<boolean>) | null = null;

export const reportAccountCopy = (owner: string | null): void => {
  if (answeredFor === owner) return;
  answeredFor = owner;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CHANGED));
};

/**
 * Someone is signed in and their other devices may have changed a board since this one last heard. What a page does by
 * itself waits for this to pass; what a person does never does.
 */
export const waitingForAccount = (): boolean => {
  const owner = boardOwner();
  return !!owner && answeredFor !== owner;
};

const subscribe = (tell: () => void) => {
  window.addEventListener(CHANGED, tell);
  window.addEventListener(BOARD_OWNER_CHANGED, tell);
  return () => {
    window.removeEventListener(CHANGED, tell);
    window.removeEventListener(BOARD_OWNER_CHANGED, tell);
  };
};
export const useWaitingForAccount = (): boolean => useSyncExternalStore(subscribe, waitingForAccount, () => false);

export const setAccountSaver = (save: ((boardId: string) => Promise<boolean>) | null): void => {
  saver = save;
};

/** Send one board to the account now. True only once the account has it as it is here. */
export const saveToAccount = async (boardId: string): Promise<boolean> => {
  try {
    return saver ? await saver(boardId) : false;
  } catch {
    return false;
  }
};
