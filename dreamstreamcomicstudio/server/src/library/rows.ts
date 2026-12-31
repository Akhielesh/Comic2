// Between the library's rows (server/sql/chat_library_files.sql) and the shape everything else uses
// (shared/library/types.ts).
import type { HighlightAsk, LibraryDoc, LibraryHighlight, LibraryUsage, LicenceEvidence } from '../../../shared/library/types.js';

export interface MarkRow {
  id: string;
  at_place: string;
  body: string;
  note: string | null;
  hue: number;
  label: string | null;
  asked: HighlightAsk[];
  created_at: string;
  updated_at: string;
}

export interface ItemRow {
  id: string;
  kept: 'account' | 'link';
  shelf: LibraryDoc['shelf'];
  kind: LibraryDoc['kind'] | null;
  title: string;
  author: string | null;
  language: string | null;
  page_count: number | null;
  object_path: string | null;
  cover_path: string | null;
  mime_type: string | null;
  original_bytes: number | null;
  stored_bytes: number | null;
  compression: LibraryDoc['compression'];
  content_hash: string | null;
  page_url: string | null;
  file_url: string | null;
  licence_basis: LicenceEvidence['basis'] | null;
  licence_words: string | null;
  licence_url: string | null;
  licence_source: string | null;
  added_by: LibraryDoc['addedBy'];
  chat_id: string | null;
  turn_id: string | null;
  connected: boolean;
  place_at: string | null;
  place_percent: number | null;
  place_label: string | null;
  place_when: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
  opened_at: string | null;
}
export type FullRow = ItemRow & { highlights?: MarkRow[] };

/** What a save writes: the row without the columns the database or a later visit fills in. */
export type NewItemRow = Pick<ItemRow, 'id' | 'shelf' | 'title' | 'added_by'> & Partial<Omit<ItemRow, 'highlights' | 'kept' | `place_${string}` | 'created_at' | 'updated_at' | 'opened_at'>>;

const ms = (iso: string): number => Date.parse(iso) || 0;
/** Drop what is not there, so a missing fact is a missing key. */
const only = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)) as T;

const markOf = (m: MarkRow): LibraryHighlight =>
  only({
    id: m.id,
    at: m.at_place,
    text: m.body,
    note: m.note ?? undefined,
    hue: m.hue,
    label: m.label ?? undefined,
    asked: m.asked ?? [],
    createdAt: ms(m.created_at),
    updatedAt: ms(m.updated_at)
  });

export const docOf = (r: FullRow, cover?: string): LibraryDoc =>
  only({
    id: r.id,
    shelf: r.shelf,
    kind: r.kind ?? undefined,
    title: r.title,
    author: r.author ?? undefined,
    language: r.language ?? undefined,
    pageCount: r.page_count ?? undefined,
    cover,
    kept: r.kept,
    mimeType: r.mime_type ?? undefined,
    originalBytes: r.original_bytes ?? undefined,
    storedBytes: r.stored_bytes ?? undefined,
    compression: r.compression,
    hash: r.content_hash ?? undefined,
    pageUrl: r.page_url ?? undefined,
    fileUrl: r.file_url ?? undefined,
    licence:
      r.licence_basis && r.licence_words
        ? only({ basis: r.licence_basis, words: r.licence_words, url: r.licence_url ?? undefined, source: r.licence_source ?? undefined })
        : undefined,
    addedBy: r.added_by,
    chatId: r.chat_id ?? undefined,
    turnId: r.turn_id ?? undefined,
    connected: r.connected ? (true as const) : undefined,
    place:
      r.place_at && r.place_when
        ? only({ at: r.place_at, percent: Number(r.place_percent ?? 0), label: r.place_label ?? undefined, when: ms(r.place_when) })
        : undefined,
    highlights: (r.highlights ?? []).map(markOf),
    tags: r.tags ?? [],
    createdAt: ms(r.created_at),
    updatedAt: ms(r.updated_at),
    openedAt: r.opened_at ? ms(r.opened_at) : undefined
  });

export const licenceColumns = (l: LicenceEvidence | null | undefined): Pick<ItemRow, 'licence_basis' | 'licence_words' | 'licence_url' | 'licence_source'> => ({
  licence_basis: l?.basis ?? null,
  licence_words: l?.words ?? null,
  licence_url: l?.url ?? null,
  licence_source: l?.source ?? null
});

export const usageOf = (u: { used: number; held: number; limit: number; count: number }, maxFileBytes: number): LibraryUsage => ({
  usedBytes: Number(u.used),
  heldBytes: Number(u.held),
  limitBytes: Number(u.limit),
  maxFileBytes,
  count: Number(u.count)
});
