// What the Library's Books and Documents show, worked out from the items themselves: found, sorted and put into words.
// Pure: the views hand in what the store has (services/library).
import { FILE_KINDS } from '../../../shared/library/fileKinds';
import type { LibraryDoc, LibraryHighlight, LibraryShelf } from '../../../shared/library/types';
import { sizeWords, storedSizeWords } from '../../../shared/library/words';

/** Nothing of the account is here, and not because it said it holds nothing: nobody knows what it holds, so nobody says it is empty. */
export const neverReached = (s: { behind: boolean; readAt: number | null; wasEmpty: boolean; docs: readonly unknown[] }): boolean => s.behind && s.readAt === null && !s.wasEmpty && !s.docs.length;

export type ShelfSort = 'read' | 'added' | 'title' | 'author' | 'size';
export const SHELF_SORTS: ReadonlyArray<{ value: ShelfSort; label: string }> = [
  { value: 'read', label: 'Last opened' },
  { value: 'added', label: 'Last added' },
  { value: 'title', label: 'Title' },
  { value: 'author', label: 'Author' },
  { value: 'size', label: 'Size' }
];

/** Lower case, without accents: how a search reads both what was typed and what it looks in. */
export const plain = (s: string): string => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();
export const queryWords = (query: string): string[] => plain(query).split(/\s+/).filter(Boolean);
/** Everything a search looks in: what it is called, who wrote it, its tags, and every highlight with its note. */
export const findText = (d: LibraryDoc): string =>
  plain([d.title, d.author, ...d.tags, ...d.highlights.flatMap((h) => [h.text, h.note])].filter(Boolean).join('\n'));

const byName = (a: string | undefined, b: string | undefined): number => (a ?? '\uffff').localeCompare(b ?? '\uffff', undefined, { sensitivity: 'base', numeric: true });
/** "The Harbour" stands under H. */
const nameKey = (title: string): string => title.replace(/^(?:the|an?)\s+/i, '');
const ORDER: Record<ShelfSort, (a: LibraryDoc, b: LibraryDoc) => number> = {
  read: (a, b) => (b.openedAt ?? 0) - (a.openedAt ?? 0) || b.createdAt - a.createdAt,
  added: (a, b) => b.createdAt - a.createdAt,
  title: (a, b) => byName(nameKey(a.title), nameKey(b.title)),
  author: (a, b) => byName(a.author, b.author) || byName(nameKey(a.title), nameKey(b.title)),
  size: (a, b) => (b.storedBytes ?? 0) - (a.storedBytes ?? 0) || b.createdAt - a.createdAt
};

/** Every word typed must be found, in any order. */
export const onShelf = (docs: readonly LibraryDoc[], f: { shelf?: LibraryShelf; query?: string; sort?: ShelfSort }): LibraryDoc[] => {
  const words = queryWords(f.query ?? '');
  return docs
    .filter((d) => {
      if (f.shelf && d.shelf !== f.shelf) return false;
      if (!words.length) return true;
      const text = findText(d);
      return words.every((w) => text.includes(w));
    })
    .sort(ORDER[f.sort ?? 'read']);
};

/** The highlight a search found, when it was not the title, the author or a tag that matched. */
export const foundHighlight = (d: LibraryDoc, query: string): LibraryHighlight | null => {
  const words = queryWords(query);
  if (!words.length) return null;
  const front = plain([d.title, d.author, ...d.tags].filter(Boolean).join('\n'));
  const deeper = words.filter((w) => !front.includes(w));
  if (!deeper.length) return null;
  const score = (h: LibraryHighlight) => deeper.filter((w) => plain(`${h.text}\n${h.note ?? ''}`).includes(w)).length;
  return [...d.highlights].sort((a, b) => score(b) - score(a)).find((h) => score(h) > 0) ?? null;
};

/** How far the reading got, or null when it was never opened. */
export const progressOf = (d: LibraryDoc): number | null => (d.place ? Math.round(d.place.percent) : null);
export const progressWords = (d: LibraryDoc): string | null => {
  const percent = progressOf(d);
  if (percent === null) return null;
  return percent >= 98 ? 'Finished' : percent < 1 ? 'Just started' : `${percent}% read`;
};

/** What it is, in a few letters: "PDF", "Link". */
export const kindWords = (d: LibraryDoc): string => (d.kept === 'link' ? 'Link' : d.kind ? FILE_KINDS[d.kind].label : 'File');

const hostOf = (address: string | undefined): string | null => {
  try {
    return address ? new URL(address).hostname.replace(/^www\./, '') : null;
  } catch {
    return null;
  }
};
/** Where it came from, as a person would say it. */
export const sourceWords = (d: LibraryDoc): string => d.licence?.source ?? hostOf(d.pageUrl ?? d.fileUrl) ?? 'Added by you';

/** The line under a title: how far, or what and how big. */
export const lineOf = (d: LibraryDoc): string[] => {
  const size = d.storedBytes !== undefined && d.kept !== 'link' ? sizeWords(d.storedBytes) : null;
  return [progressWords(d) ?? kindWords(d), ...(progressWords(d) ? [] : size ? [size] : d.kept === 'link' ? [sourceWords(d)] : [])];
};
export const spokenLine = (d: LibraryDoc): string =>
  [d.author ? `${d.title}, by ${d.author}` : d.title, kindWords(d), progressWords(d), d.kept === 'link' ? null : storedSizeWords(d), sourceWords(d)].filter(Boolean).join('. ');

/** A steady colour slot (1 to 7) for a cover without a picture: the same item always has the same one. */
export const coverSlot = (d: Pick<LibraryDoc, 'id'>): 1 | 2 | 3 | 4 | 5 | 6 | 7 => {
  let n = 0;
  for (const c of d.id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return ((n % 7) + 1) as 1;
};
