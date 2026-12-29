// The server's answer to "is this account an admin?" (/api/admin/me), asked once per account however many components want
// it. A failed check is forgotten, so the next component to mount asks again; access is never guessed.

import type { AdminAccessResponse } from '../shared/types/billing';
import { getAdminAccess } from './billing';

let held: { userId: string; answer: Promise<AdminAccessResponse>; settled?: AdminAccessResponse } | null = null;

export const adminAccessFor = (userId: string): Promise<AdminAccessResponse> => {
  if (held?.userId === userId) return held.answer;
  const mine: NonNullable<typeof held> = { userId, answer: getAdminAccess() };
  held = mine;
  mine.answer.then(
    (access) => void (mine.settled = access),
    () => {
      if (held === mine) held = null;
    }
  );
  return mine.answer;
};

/** The answer already in hand for this account, for a first paint without a flash. */
export const knownAdminAccess = (userId: string): AdminAccessResponse | null => (held?.userId === userId ? held.settled ?? null : null);

/** Forget it: another account, or a role that just changed. */
export const forgetAdminAccess = (): void => void (held = null);
