// The Library's one wall: the books and documents kept, the pictures and files that passed through the chats, the saved
// boards and the comics, as one list, newest first. Pure: LibraryView hands in what the device already has.

import type { ChatSession } from '../../services/chatStorage';
import { collectLibraryItems, type LibraryItem, type LibraryItemOrigin } from '../../services/chatLibrary';
import type { CustomDashboard } from '../../services/customDashboards';
import type { Project } from '../../types';
import type { LibraryDoc } from '../../shared/library/types';
import type { SavedStory } from '../../services/savedStories';
import { findText, lineOf, plain, queryWords } from './library/shelfModel';
import { comicProgress } from './startCards';

export type WallKind = 'book' | 'document' | 'story' | 'image' | 'file' | 'board' | 'comic';
export type WallTab = 'all' | WallKind;
export type WallSource = 'all' | LibraryItemOrigin;

interface Entry {
  id: string;
  name: string;
  /** Made, added or last changed (ms). */
  at: number;
  /** One short line of facts under the name. */
  facts: string;
  /** Everything search looks in, in lower case and without accents. */
  find: string;
}
export interface FileEntry extends Entry {
  kind: 'image' | 'file';
  item: LibraryItem;
}
export interface BoardEntry extends Entry {
  kind: 'board';
  boardId: string;
  /** What is on it, for the tile's little preview. */
  widgets: string[];
}
export interface ComicEntry extends Entry {
  kind: 'comic';
  comicId: string;
  cover?: string;
}
/** A book or a document the library keeps (services/library). */
export interface ShelfEntry extends Entry {
  kind: 'book' | 'document';
  doc: LibraryDoc;
}
/** A news story kept to read later (services/savedStories). */
export interface StoryEntry extends Entry {
  kind: 'story';
  story: SavedStory;
}
export type WallEntry = ShelfEntry | StoryEntry | FileEntry | BoardEntry | ComicEntry;

/** Where a picture or file came from, as the person would say it. */
export const SOURCE_WORDS: Record<LibraryItemOrigin, string> = { upload: 'Added by you', generated: 'Made in a chat', sourced: 'From the web' };

const lower = (...parts: Array<string | undefined>): string => plain(parts.filter(Boolean).join(' '));

/**
 * The file of a chat that a kept document is, as often as it stands in that chat. The document does not say which file it
 * was, so chat, size and name must agree, and all that agree must hold the same: a file that may be another one stays.
 */
const keptFrom = (items: readonly LibraryItem[], doc: LibraryDoc): LibraryItem[] => {
  if (!doc.chatId || !doc.originalBytes) return [];
  const title = plain(doc.title).trim();
  const called = (name: string) => [name, name.replace(/\.[a-z0-9]{1,10}$/i, '')].some((n) => plain(n).trim() === title);
  const same = items.filter((i) => i.kind === 'file' && i.sessionId === doc.chatId && i.bytes === doc.originalBytes && called(i.name));
  return same.every((i) => i.url === same[0].url) ? same : [];
};

export const buildWall = (input: { sessions: ChatSession[]; boards?: readonly CustomDashboard[]; comics?: readonly Project[]; shelf?: readonly LibraryDoc[]; stories?: readonly SavedStory[] }): WallEntry[] => {
  const stories: WallEntry[] = (input.stories ?? []).map((story) => ({
    id: `story:${story.url}`,
    kind: 'story',
    name: story.title,
    at: Date.parse(story.savedAt) || 0,
    facts: [story.source, (story.place ?? 0) >= 0.95 ? 'Read' : (story.place ?? 0) > 0.04 ? `${Math.round((story.place ?? 0) * 100)}% read` : story.readMinutes ? `${story.readMinutes} min` : undefined].filter(Boolean).join(' · ') || 'Story',
    find: lower(story.title, story.source, story.dek, 'story news'),
    story
  }));
  const shelf: WallEntry[] = (input.shelf ?? []).map((doc) => ({
    id: `shelf:${doc.id}`,
    kind: doc.shelf,
    name: doc.title,
    at: doc.createdAt,
    facts: [doc.author, ...lineOf(doc)].filter(Boolean).join(' · '),
    find: findText(doc),
    doc
  }));
  // A file of a chat that was kept is on a shelf already: it stands on the wall once.
  const passed = collectLibraryItems(input.sessions);
  const kept = new Set((input.shelf ?? []).flatMap((doc) => keptFrom(passed, doc)));
  const loose = passed.filter((item) => !kept.has(item));
  const files: WallEntry[] = loose.map((item) => ({
    id: item.id,
    kind: item.kind,
    name: item.name,
    at: item.createdAt,
    facts: SOURCE_WORDS[item.origin],
    find: lower(item.name, item.sessionTitle, SOURCE_WORDS[item.origin]),
    item
  }));
  const boards: WallEntry[] = (input.boards ?? []).map((b) => {
    const widgets = b.tiles.map((t) => t.label).filter((l): l is string => !!l);
    return {
      id: `board:${b.id}`,
      kind: 'board',
      boardId: b.id,
      name: b.name,
      at: Date.parse(b.editedAt || b.updatedAt || b.createdAt) || 0,
      facts: b.tiles.length ? `${b.tiles.length} widget${b.tiles.length === 1 ? '' : 's'}` : 'Empty board',
      find: lower(b.name, ...widgets, 'board'),
      widgets
    };
  });
  const comics: WallEntry[] = (input.comics ?? []).map((p) => ({
    id: `comic:${p.id}`,
    kind: 'comic',
    comicId: p.id,
    name: p.name?.trim() || 'Untitled comic',
    at: p.updatedAt || p.createdAt || 0,
    facts: p.isPublic ? 'Published' : (comicProgress(p)?.words ?? 'Not started'),
    find: lower(p.name, 'comic'),
    ...(p.state?.coverImageUrl ? { cover: p.state.coverImageUrl } : {})
  }));
  return [...shelf, ...stories, ...files, ...boards, ...comics].sort((a, b) => b.at - a.at);
};

export const isShelfEntry = (e: WallEntry): e is ShelfEntry => e.kind === 'book' || e.kind === 'document';
export const isFileEntry = (e: WallEntry): e is FileEntry => e.kind === 'image' || e.kind === 'file';

/** Every word typed must be found (in any order), so "lisbon pdf" finds the PDF from the Lisbon chat. */
export const filterWall = (entries: readonly WallEntry[], f: { tab: WallTab; source: WallSource; query: string }): WallEntry[] => {
  const words = queryWords(f.query);
  return entries.filter((e) => {
    if (f.tab !== 'all' && e.kind !== f.tab) return false;
    if (f.source !== 'all' && !(isFileEntry(e) && e.item.origin === f.source)) return false;
    return words.every((w) => e.find.includes(w));
  });
};

export const countWall = (entries: readonly WallEntry[]): Record<WallTab, number> => {
  const n: Record<WallTab, number> = { all: entries.length, book: 0, document: 0, story: 0, image: 0, file: 0, board: 0, comic: 0 };
  for (const e of entries) n[e.kind] += 1;
  return n;
};

/** How a file can be shown here: a PDF in a frame, words as text, anything else not at all. */
export const previewOf = (item: LibraryItem): 'image' | 'pdf' | 'text' | null => {
  if (item.kind === 'image') return 'image';
  const mime = item.mimeType || '';
  if (mime.includes('pdf')) return 'pdf';
  if ((mime.startsWith('text/') || mime.includes('json') || /\.(csv|tsv|json|txt|md)$/i.test(item.name)) && item.url.startsWith('data:')) return 'text';
  return null;
};

/** The start of a text file, read from its data URL (a preview, so only the first few thousand characters). */
export const textPreview = (url: string, max = 20_000): string => {
  const comma = url.indexOf(',');
  if (comma < 0) return '';
  const body = url.slice(comma + 1);
  try {
    if (!url.slice(0, comma).includes('base64')) return decodeURIComponent(body.slice(0, max));
    // Whole base64 groups only; the last character may be cut in half, which reads as a replacement mark and is dropped.
    const bytes = Uint8Array.from(atob(body.slice(0, Math.ceil((max * 4) / 3 / 4) * 4)), (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes).replace(/\uFFFD+$/, '');
  } catch {
    return '';
  }
};
