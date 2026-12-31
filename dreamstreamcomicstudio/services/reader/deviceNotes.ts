// What a person leaves in a file that is not in their library: where they stopped, and what they marked. Kept on this
// device only, by the file's own hash and by whose device it is now, and moved along when the file is kept
// (components/reader/useReaderNotes.ts). A file in the library keeps its notes there.
import type { HighlightAsk, LibraryHighlight, ReadingPlace } from '../../shared/library/types';
import { readerNotesKey } from '../library/owner';
import { getAuthPersistMode } from '../supabase';
import type { FileKey } from './types';

export interface FileNotes {
  name: string;
  place?: ReadingPlace;
  highlights: LibraryHighlight[];
  /** "Keep this file" was offered once. */
  offered?: true;
  when: number;
}

/** Files that hold only the place reading stopped: the ones read longest ago are forgotten first. */
const MOST_PLACES = 80;
/** In one file. The next one is refused, in words: nobody's older highlight goes to make room for a new one. */
export const MOST_HIGHLIGHTS = 300;
const TEXT_CHARS = 2_000;

type Shelf = Record<FileKey, FileNotes>;

/** A session that ends with its tab leaves none of this on the device (deviceStore.ts does the same for the library). */
const tab = (): Storage | null => (getAuthPersistMode() === 'session' ? sessionStorage : null);

const read = (owner: string): Shelf => {
  try {
    const raw = JSON.parse(tab()?.getItem(readerNotesKey(owner)) ?? localStorage.getItem(readerNotesKey(owner)) ?? '{}') as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw as Shelf).filter(([, n]) => Array.isArray(n?.highlights)));
  } catch {
    return {};
  }
};
/**
 * False when there is no room. Only places are ever let go for it, the oldest first: what somebody marked or wrote in any
 * file stays. `newest`: the place just written must be among what is kept, or nothing is written at all.
 */
const write = (owner: string, shelf: Shelf, newest: boolean): boolean => {
  const all = Object.entries(shelf);
  const marked = all.filter(([, n]) => n.highlights.length);
  const places = all.filter(([, n]) => !n.highlights.length).sort(([, a], [, b]) => b.when - a.when);
  for (let room = Math.min(places.length, MOST_PLACES); ; room = Math.floor(room / 2)) {
    try {
      (tab() ?? localStorage).setItem(readerNotesKey(owner), JSON.stringify(Object.fromEntries([...marked, ...places.slice(0, room)])));
      return true;
    } catch {
      if (room <= (newest ? 1 : 0)) return false;
    }
  }
};

export const notesOf = (owner: string, key: FileKey): FileNotes | null => read(owner)[key] ?? null;

/** Change what is kept of one file. False when there is no room for it; what was kept before is then as it was. */
export const changeNotes = (owner: string, key: FileKey, name: string, change: (notes: FileNotes) => FileNotes): boolean => {
  const shelf = read(owner);
  const before = shelf[key] ?? { name, highlights: [], when: 0 };
  const next = change(before);
  if (next.highlights.length > MOST_HIGHLIGHTS && next.highlights.length > before.highlights.length) return false;
  const highlights = next.highlights.map((h) => (h.text.length > TEXT_CHARS ? { ...h, text: h.text.slice(0, TEXT_CHARS) } : h));
  return write(owner, { ...shelf, [key]: { ...next, name, when: Date.now(), highlights } }, !highlights.length);
};

export const forgetNotes = (owner: string, key: FileKey): void => {
  const { [key]: _gone, ...rest } = read(owner);
  write(owner, rest, false);
};

const watchers = new Set<(key: FileKey) => void>();
/** Told when the chat noted something on a file that may be open. */
export const onNoted = (watcher: (key: FileKey) => void): (() => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};
/** A question about a highlight kept here was sent: it remembers where. False when it is not here. */
export const noteAskedHere = (owner: string, key: FileKey, highlightId: string, where: Pick<HighlightAsk, 'chatId' | 'turnId'>): boolean => {
  const notes = notesOf(owner, key);
  const mark = notes?.highlights.find((h) => h.id === highlightId);
  if (!notes || !mark) return false;
  if (!mark.asked.some((a) => a.turnId === where.turnId)) {
    const asked = [...mark.asked, { chatId: where.chatId, turnId: where.turnId, when: Date.now() }];
    changeNotes(owner, key, notes.name, (n) => ({ ...n, highlights: n.highlights.map((h) => (h.id === highlightId ? { ...h, asked } : h)) }));
    watchers.forEach((w) => w(key));
  }
  return true;
};
