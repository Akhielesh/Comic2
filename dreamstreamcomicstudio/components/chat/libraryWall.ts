// The Library's one wall: the pictures and files that passed through the chats, the saved boards and the comics, as one
// list, newest first. Pure: LibraryView hands in what the device already has.

import type { ChatSession } from '../../services/chatStorage';
import { collectLibraryItems, type LibraryItem, type LibraryItemOrigin } from '../../services/chatLibrary';
import type { CustomDashboard } from '../../services/customDashboards';
import type { Project } from '../../types';
import { comicProgress } from './startCards';

export type WallKind = 'image' | 'file' | 'board' | 'comic';
export type WallTab = 'all' | WallKind;
export type WallSource = 'all' | LibraryItemOrigin;

interface Entry {
  id: string;
  name: string;
  /** Made, added or last changed (ms). */
  at: number;
  /** One short line of facts under the name. */
  facts: string;
  /** Everything search looks in, lower case. */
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
export type WallEntry = FileEntry | BoardEntry | ComicEntry;

/** Where a picture or file came from, as the person would say it. */
export const SOURCE_WORDS: Record<LibraryItemOrigin, string> = { upload: 'Added by you', generated: 'Made in a chat', sourced: 'From the web' };

const lower = (...parts: Array<string | undefined>): string => parts.filter(Boolean).join(' ').toLowerCase();

export const buildWall = (input: { sessions: ChatSession[]; boards?: readonly CustomDashboard[]; comics?: readonly Project[] }): WallEntry[] => {
  const files: WallEntry[] = collectLibraryItems(input.sessions).map((item) => ({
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
  return [...files, ...boards, ...comics].sort((a, b) => b.at - a.at);
};

export const isFileEntry = (e: WallEntry): e is FileEntry => e.kind === 'image' || e.kind === 'file';

/** Every word typed must be found (in any order), so "lisbon pdf" finds the PDF from the Lisbon chat. */
export const filterWall = (entries: readonly WallEntry[], f: { tab: WallTab; source: WallSource; query: string }): WallEntry[] => {
  const words = f.query.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    if (f.tab !== 'all' && e.kind !== f.tab) return false;
    if (f.source !== 'all' && !(isFileEntry(e) && e.item.origin === f.source)) return false;
    return words.every((w) => e.find.includes(w));
  });
};

export const countWall = (entries: readonly WallEntry[]): Record<WallTab, number> => {
  const n: Record<WallTab, number> = { all: entries.length, image: 0, file: 0, board: 0, comic: 0 };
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
