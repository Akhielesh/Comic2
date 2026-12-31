// What the library saves by itself, what it asks about, and what stays a link. The whole policy is `decideSave`: pure,
// with every reason named, so it can be read and tested in one place.
//
//   by itself   a small file somebody may keep, found by a tool in an answer, while there is plenty of room
//   asks        a large file, a long list, one that would take the last of the room, anything while the setting is off,
//               and whatever came out of a connected account
//   link        a free file too large to keep: the library remembers where it is
//   leaves      no word that a copy may be kept, a kind it cannot hold, or no account to keep it in: an ordinary link
import type { LibraryDoc, LibraryResource, LibraryUsage } from '../../shared/library/types';

const MB = 1024 * 1024;
/** Larger than this is a download somebody should know about (a phone on its own data, a slow line). */
export const AUTO_FILE_BYTES = 25 * MB;
/** One answer never fills a shelf. */
export const AUTO_PER_ANSWER = 3;
export const AUTO_PER_DAY = 20;
/** The last fifth of the room is only ever filled by hand. */
export const AUTO_ROOM_SHARE = 0.8;
/** What a file of unknown size is counted as, for the room. */
const ASSUMED_BYTES = 5 * MB;

export type SaveReason = 'fits' | 'setting-off' | 'connected' | 'large' | 'enough-from-answer' | 'enough-today' | 'little-room' | 'too-big' | 'no-licence' | 'no-account' | 'here-already';
export type SaveDecision =
  | { action: 'save'; reason: 'fits' }
  | { action: 'ask'; reason: Extract<SaveReason, 'setting-off' | 'connected' | 'large' | 'enough-from-answer' | 'enough-today' | 'little-room'> }
  | { action: 'link'; reason: 'too-big' }
  | { action: 'leave'; reason: 'no-licence' | 'no-account' }
  | { action: 'have'; reason: 'here-already'; doc: LibraryDoc };

export interface SaveContext {
  /** The person's setting. */
  on: boolean;
  docs: readonly LibraryDoc[];
  usage: LibraryUsage;
  /** Whether the account keeps files. */
  account: boolean;
  /** The answer drew on a connected account (mail, drive, calendar). */
  connected: boolean;
  /** Saved by itself so far, from this answer and today. */
  fromAnswer: number;
  today: number;
}

export const sameResource = (doc: Pick<LibraryDoc, 'fileUrl' | 'pageUrl'>, r: Pick<LibraryResource, 'url' | 'pageUrl'>): boolean =>
  doc.fileUrl === r.url || Boolean(r.pageUrl && doc.pageUrl === r.pageUrl);

/** `resource` comes from `findsOf` (its licence is checked already). */
export const decideSave = (resource: LibraryResource, ctx: SaveContext): SaveDecision => {
  const doc = ctx.docs.find((d) => sameResource(d, resource));
  if (doc) return { action: 'have', reason: 'here-already', doc };
  if (!resource.licence) return { action: 'leave', reason: 'no-licence' };
  if (!ctx.account) return { action: 'leave', reason: 'no-account' };
  if (ctx.connected) return { action: 'ask', reason: 'connected' };
  if (!ctx.on) return { action: 'ask', reason: 'setting-off' };
  const size = resource.sizeBytes ?? 0;
  if (size > ctx.usage.maxFileBytes) return { action: 'link', reason: 'too-big' };
  if (size > AUTO_FILE_BYTES) return { action: 'ask', reason: 'large' };
  if (ctx.usage.usedBytes + ctx.usage.heldBytes + (size || ASSUMED_BYTES) > ctx.usage.limitBytes * AUTO_ROOM_SHARE) return { action: 'ask', reason: 'little-room' };
  if (ctx.fromAnswer >= AUTO_PER_ANSWER) return { action: 'ask', reason: 'enough-from-answer' };
  if (ctx.today >= AUTO_PER_DAY) return { action: 'ask', reason: 'enough-today' };
  return { action: 'save', reason: 'fits' };
};

// ── The setting, and the day's count ─────────────────────────────────────────
// Both belong to one account on this device.

const SETTING = 'ds.library.autosave.v1.';
const COUNT = 'ds.library.autosaved.v1.';
const store = (): Storage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};
const read = (key: string): string | null => {
  try {
    return store()?.getItem(key) ?? null;
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null): void => {
  try {
    if (value === null) store()?.removeItem(key);
    else store()?.setItem(key, value);
  } catch {
    /* a browser that keeps nothing: the setting lasts as long as the page */
  }
};
let offHere: string | null = null;

/** On unless the person turned it off. */
export const autoSaveOn = (owner: string): boolean => offHere !== owner && read(SETTING + owner) !== 'off';
export const setAutoSave = (owner: string, on: boolean): void => {
  offHere = on ? null : owner;
  write(SETTING + owner, on ? null : 'off');
};

const day = (now: number): string => new Date(now).toISOString().slice(0, 10);
export const savedToday = (owner: string, now = Date.now()): number => {
  const [on, n] = (read(COUNT + owner) ?? '').split(' ');
  return on === day(now) ? Number(n) || 0 : 0;
};
export const countSaved = (owner: string, now = Date.now()): void => write(COUNT + owner, `${day(now)} ${savedToday(owner, now) + 1}`);
