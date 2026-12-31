// Stories kept to read later: saved from the news reader, shown in the Library. On this device, with a change event,
// like the trip shortlist. Only the headline and where it came from are kept; the text is read again when it is opened.
// Each belongs to whoever was signed in, by the rule boards have (services/board/owner): one saved signed out stays
// visible here, another account's never is.

import type { NewsItem } from '../apiTypes';
import { BOARD_OWNER_CHANGED, canSee, ownerTag } from './board/owner';

export interface SavedStory {
  url: string;
  title: string;
  source?: string;
  image?: string;
  publishedAt?: string;
  /** The first lines, so the Library can say what it is about. */
  dek?: string;
  readMinutes?: number;
  savedAt: string;
  /** How far it was read, 0 to 1. */
  place?: number;
  /** The account that saved it. */
  ownerUserId?: string;
}

const STORAGE = 'ds.savedStories.v1';
/** Of one account, or of the device. */
const MOST = 200;
export const STORIES_CHANGED = 'dreamstream:stories-changed';

const isStory = (x: unknown): x is SavedStory => {
  const s = x as SavedStory | null;
  return !!s && typeof s === 'object' && typeof s.url === 'string' && /^https?:\/\//i.test(s.url) && typeof s.title === 'string' && typeof s.savedAt === 'string';
};

const readAll = (): SavedStory[] => {
  if (typeof window === 'undefined') return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isStory) : [];
  } catch {
    return [];
  }
};

export const listSavedStories = (): SavedStory[] => readAll().filter((s) => canSee(s.ownerUserId));

/** `list` in place of what this account sees; the others' stay. False when this browser would not keep it. */
const write = (list: SavedStory[], quiet = false): boolean => {
  try {
    window.localStorage.setItem(STORAGE, JSON.stringify([...list.slice(0, MOST), ...readAll().filter((s) => !canSee(s.ownerUserId))]));
  } catch {
    return false;
  }
  if (!quiet) window.dispatchEvent(new CustomEvent(STORIES_CHANGED));
  return true;
};

export const savedStory = (url: string): SavedStory | undefined => listSavedStories().find((s) => s.url === url);

export const saveStory = (story: Omit<SavedStory, 'savedAt' | 'place' | 'ownerUserId'>): boolean =>
  write([{ ...story, ...(story.dek ? { dek: story.dek.slice(0, 280) } : {}), savedAt: new Date().toISOString(), ownerUserId: ownerTag() }, ...listSavedStories().filter((s) => s.url !== story.url)]);

export const removeSavedStory = (url: string): boolean => write(listSavedStories().filter((s) => s.url !== url));

/** Remember how far a saved story was read. Nothing happens for one that is not saved. */
export const keepPlace = (url: string, place: number): void => {
  const list = listSavedStories();
  const at = list.findIndex((s) => s.url === url);
  const next = Math.round(Math.min(1, Math.max(0, place)) * 100) / 100;
  if (at < 0 || list[at].place === next) return;
  list[at] = { ...list[at], place: next };
  // The Library reads the list when it opens; a scroll must not make it draw again each time.
  write(list, true);
};

export const onStoriesChanged = (handler: () => void): (() => void) => {
  if (typeof window === 'undefined') return () => undefined;
  const heard = (e: Event) => {
    if (e instanceof StorageEvent && e.key !== STORAGE && e.key !== null) return;
    handler();
  };
  window.addEventListener(STORIES_CHANGED, heard);
  window.addEventListener('storage', heard);
  window.addEventListener(BOARD_OWNER_CHANGED, heard);
  return () => {
    window.removeEventListener(BOARD_OWNER_CHANGED, heard);
    window.removeEventListener(STORIES_CHANGED, heard);
    window.removeEventListener('storage', heard);
  };
};

/** A saved story as the reader takes it. */
export const storyItem = (s: SavedStory): NewsItem => ({
  title: s.title,
  url: s.url,
  ...(s.source ? { source: s.source } : {}),
  ...(s.image ? { image: s.image } : {}),
  ...(s.publishedAt ? { publishedAt: s.publishedAt } : {}),
  ...(s.dek ? { snippet: s.dek } : {}),
  ...(s.readMinutes ? { readMinutes: s.readMinutes } : {})
});
