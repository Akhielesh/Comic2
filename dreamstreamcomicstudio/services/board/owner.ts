// Whose boards this tab shows. The same rule as chats: the session of the tab, else the account that owns this device's data.
// A row with no tag, from before ownership, belongs to the account recorded for untagged data (services/localOwner.ts).
// Made while signed out, a row is tagged 'device': it is nobody's yet and stays visible here. On a shared computer whoever
// signs in next may not be the person who made it, so it only goes into an account when that person says to keep it.
import { getLocalOwner, getUnownedDataOwner } from '../localOwner';

export const DEVICE_OWNER = 'device';
export const BOARD_OWNER_CHANGED = 'dreamstream:board-owner-changed';

let sessionUser: string | null = null;

export const boardOwner = (): string | null => sessionUser ?? getLocalOwner();

/** The signed-in account of this tab. Null when it has none. */
export const setBoardSessionUser = (userId: string | null | undefined): void => {
  const next = userId ? userId.toLowerCase() : null;
  if (next === sessionUser) return;
  sessionUser = next;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(BOARD_OWNER_CHANGED));
};

/** The account a stored row belongs to, or null when it is nobody's yet. */
export const rowOwner = (tag: string | undefined): string | null => (tag === DEVICE_OWNER ? null : tag ? tag.toLowerCase() : getUnownedDataOwner());

export const canSee = (tag: string | undefined): boolean => {
  const owner = rowOwner(tag);
  return owner === null || owner === boardOwner();
};

/** The tag for a row being written now. */
export const ownerTag = (): string => boardOwner() ?? DEVICE_OWNER;
