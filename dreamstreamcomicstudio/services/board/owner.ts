// Whose boards this tab shows. The same rule as chats: the session of the tab, else the account that owns this device's data.
// A row with no tag, from before boards had owners, belongs to the account that was signed in here when owners arrived,
// as long as no other account is known to have used this browser before it. Otherwise it is nobody's yet, like a row
// made signed out.
// Made while signed out, a row is tagged 'device': it is nobody's yet and stays visible here. On a shared computer whoever
// signs in next may not be the person who made it, so it only goes into an account when that person says to keep it.
import { getLocalOwner, getUnownedDataOwner } from '../localOwner';

export const DEVICE_OWNER = 'device';
export const BOARD_OWNER_CHANGED = 'dreamstream:board-owner-changed';

/** Written once per browser: that account, or 'none' when it is not certain whose the rows are. */
const BEFORE_OWNERS_KEY = 'ds.dashboards.beforeOwners.v1';

/** Runs as this module loads, at boot, so nobody who signs in later can be mistaken for the person who made them. */
export const recordUntaggedOwner = (): void => {
  try {
    if (window.localStorage.getItem(BEFORE_OWNERS_KEY)) return;
    const here = getLocalOwner();
    const chats = getUnownedDataOwner();
    window.localStorage.setItem(BEFORE_OWNERS_KEY, here && (!chats || chats === here) ? here : 'none');
  } catch {
    /* storage unavailable: there are no boards to give an owner */
  }
};
recordUntaggedOwner();

const untaggedOwner = (): string | null => {
  try {
    const value = window.localStorage.getItem(BEFORE_OWNERS_KEY);
    return value && value !== 'none' ? value : null;
  } catch {
    return null;
  }
};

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
export const rowOwner = (tag: string | undefined): string | null => (tag === DEVICE_OWNER ? null : tag ? tag.toLowerCase() : untaggedOwner());

export const canSee = (tag: string | undefined): boolean => {
  const owner = rowOwner(tag);
  return owner === null || owner === boardOwner();
};

/** The tag for a row being written now. */
export const ownerTag = (): string => boardOwner() ?? DEVICE_OWNER;
