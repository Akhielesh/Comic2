// The Extras section and the print choices (PUB-4; docs/features/publishing-releases.md § Extras, § Print & keep).
//
// Extras publish with the comic, after The End, and are checked like pages:
//   - Alternate covers: up to 8 earlier covers of this comic (its cover history and archive);
//   - Meet the cast: fn-premiere's own plate and switch (`book.castPage`), never a second one;
//   - Behind the pages: the creator's note under a page (`Page.readerNote`, ≤ 280), shown to readers who switch notes on
//     and printed as "Behind the pages" plates;
//   - Sketches: up to 8 of the studio's own drawings behind the book (character and place sheets, the look board).
// Only pictures the studio drew (generated, derived or library art; never an upload or a handmade book's photo) can be
// picked, and the server copies only those that pass the content check at the publication's rating.
//
// The owner's doc keeps the choice (`release.extras`, paths into this comic); a public snapshot carries what was published
// (`ComicDoc.extras`, pub/ copies). `extrasOf` reads either, so the studio, the readers and every export agree.
// Pure; doc.ts and release/card.ts import the normalizers and only types come back from doc.ts (no cycle).

import type { AssetRef, ComicDoc, Page } from '../doc.js';
import { canServeToOwner } from '../safety.js';
import { isHomePaper, isPrintTrim, type HomePaper, type PrintTrim } from './print.js';

export const EXTRAS_LIMITS = {
  altCovers: 8,
  sketches: 8,
  /** One paragraph under a page. */
  noteChars: 280,
  /** Notes per printed "Behind the pages" plate. */
  notesPerPlate: 4
} as const;

/** The owner's Extras choice (ComicDoc.release.extras). */
export interface ReleaseExtras {
  on: boolean;
  /** Cover-history paths of this comic, in the order the person picked them. */
  altCovers?: string[];
  /** The creator's notes go out with the pages. */
  notes?: boolean;
  /** Sheet or look-board paths of this comic. */
  sketches?: string[];
}

/** The owner's last print choices (ComicDoc.release.print). */
export interface ReleasePrint {
  trim: PrintTrim;
  marks?: boolean;
  paper?: HomePaper;
}

/** PUBLIC SNAPSHOTS ONLY: what the Extras section published (every asset a pub/ copy). */
export interface PublicExtras {
  v: 1;
  covers?: AssetRef[];
  sketches?: { asset: AssetRef; label: string }[];
  notes?: true;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** One line of plain text: control characters and line breaks out, spaces squashed, trimmed, cut to `max` characters. */
const oneLine = (raw: unknown, max: number): string => {
  if (typeof raw !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const chars = Array.from(raw.replace(/[\u0000-\u001F\u007F\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim());
  return chars.slice(0, max).join('').trim();
};
const SAFE_PATH = /^[A-Za-z0-9][A-Za-z0-9_./-]{0,511}$/;

const pathList = (raw: unknown, max: number): string[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  for (const p of raw) if (typeof p === 'string' && SAFE_PATH.test(p) && !p.includes('..') && !out.includes(p) && out.length < max) out.push(p);
  return out.length ? out : undefined;
};

/** A well-formed Extras choice (unknown keys dropped, lists capped and deduplicated); undefined when malformed. */
export const normalizeExtras = (raw: unknown): ReleaseExtras | undefined => {
  if (!isObj(raw) || typeof raw.on !== 'boolean') return undefined;
  const out: ReleaseExtras = { on: raw.on };
  const covers = pathList(raw.altCovers, EXTRAS_LIMITS.altCovers);
  if (covers) out.altCovers = covers;
  if (raw.notes === true) out.notes = true;
  const sketches = pathList(raw.sketches, EXTRAS_LIMITS.sketches);
  if (sketches) out.sketches = sketches;
  return out;
};

export const normalizePrint = (raw: unknown): ReleasePrint | undefined => {
  if (!isObj(raw) || !isPrintTrim(raw.trim)) return undefined;
  const out: ReleasePrint = { trim: raw.trim };
  if (raw.marks === true) out.marks = true;
  if (isHomePaper(raw.paper)) out.paper = raw.paper;
  return out;
};

/** A note under a page: one paragraph of plain text, ≤ 280 characters; undefined when empty. */
export const normalizeReaderNote = (raw: unknown): string | undefined => oneLine(raw, EXTRAS_LIMITS.noteChars) || undefined;

// ── What can be picked (the owner's doc) ─────────────────────────────────────

/** Art the studio itself made: never an upload (a photo someone brought in), never blocked. */
const studioArt = (a: AssetRef | undefined): a is AssetRef => !!a?.path && a.source !== 'upload' && canServeToOwner(a);

export interface ExtraCandidate {
  path: string;
  asset: AssetRef;
  /** "Cover 2", "Maya", "Lantern Market", "Look board". */
  label: string;
}

/** Earlier covers (never the current one), oldest first: the cover's history and its archived versions. */
export function coverCandidates(doc: Pick<ComicDoc, 'cover' | 'archive' | 'handmade'>): ExtraCandidate[] {
  if (doc.handmade) return [];
  const current = doc.cover?.render?.asset?.path;
  const seen = new Set<string>(current ? [current] : []);
  const found: AssetRef[] = [];
  const push = (a: AssetRef | undefined) => {
    if (!studioArt(a) || seen.has(a.path)) return;
    seen.add(a.path);
    found.push(a);
  };
  for (const v of doc.cover?.render?.history ?? []) push(v);
  for (const a of doc.archive ?? []) if (a.targetKey === 'cover') push(a);
  found.sort((a, b) => (a.at || 0) - (b.at || 0));
  return found.map((asset, i) => ({ path: asset.path, asset, label: `Cover ${i + 1}` }));
}

/** Drawn, also when what it shows has changed since: a sketch behind the book stays one (finish.ts shownSheet). */
const drawnSheet = (status: string | undefined): boolean => status === 'ready' || status === 'stale';

/** The studio's drawings behind the book: drawn character sheets (not a child's artwork), place sheets, the board. */
export function sketchCandidates(doc: Pick<ComicDoc, 'cast' | 'places' | 'style' | 'handmade'>): ExtraCandidate[] {
  if (doc.handmade) return [];
  const out: ExtraCandidate[] = [];
  const seen = new Set<string>();
  const push = (a: AssetRef | undefined, label: string) => {
    if (!studioArt(a) || seen.has(a.path)) return;
    seen.add(a.path);
    out.push({ path: a.path, asset: a, label: label.trim() || 'Sketch' });
  };
  for (const c of doc.cast ?? []) if (drawnSheet(c.sheet?.status) && c.artSource !== 'artwork') push(c.sheet.asset, c.name);
  for (const p of doc.places ?? []) if (drawnSheet(p.sheet?.status)) push(p.sheet.asset, p.name);
  push(doc.style?.board, 'Look board');
  return out;
}

/**
 * The Extras with only pictures that are still this comic's candidates, in the person's order. A pick goes stale when
 * its cover is put back on the front, its sheet is redrawn or its character leaves the book: it is dropped here (and by
 * the server's sanitizer), so a later change never trips over it. Empty lists are removed.
 */
export function prunedExtras(doc: ComicDoc, extras: ReleaseExtras | undefined = doc.release?.extras): ReleaseExtras | undefined {
  if (!extras) return undefined;
  const out: ReleaseExtras = { ...extras };
  const keep = (key: 'altCovers' | 'sketches', pool: ExtraCandidate[]) => {
    if (!out[key]) return;
    const allowed = new Set(pool.map((c) => c.path));
    const list = out[key]!.filter((p) => allowed.has(p));
    if (list.length) out[key] = list;
    else delete out[key];
  };
  keep('altCovers', coverCandidates(doc));
  keep('sketches', sketchCandidates(doc));
  return out;
}

// ── What a reader gets (the owner's doc or a snapshot) ───────────────────────

export interface ResolvedExtras {
  covers: { asset: AssetRef; label: string }[];
  sketches: { asset: AssetRef; label: string }[];
  /** Pages with a note, in page order (only while notes are on). */
  notes: { pageId: string; n: number; text: string }[];
}

const isAsset = (a: unknown): a is AssetRef => isObj(a) && typeof a.path === 'string' && !!a.path;

/** A snapshot's published Extras, read defensively (a malformed entry is skipped). */
export const readPublicExtras = (raw: unknown): PublicExtras | undefined => {
  if (!isObj(raw) || raw.v !== 1) return undefined;
  const out: PublicExtras = { v: 1 };
  const covers = Array.isArray(raw.covers) ? raw.covers.filter(isAsset).slice(0, EXTRAS_LIMITS.altCovers) : [];
  if (covers.length) out.covers = covers;
  const sketches = Array.isArray(raw.sketches)
    ? raw.sketches
        .filter((s): s is { asset: AssetRef; label: string } => isObj(s) && isAsset(s.asset) && typeof s.label === 'string')
        .slice(0, EXTRAS_LIMITS.sketches)
        .map((s) => ({ asset: s.asset, label: oneLine(s.label, 60) || 'Sketch' }))
    : [];
  if (sketches.length) out.sketches = sketches;
  if (raw.notes === true) out.notes = true;
  return out;
};

/** The notes are on: the owner's switch (live doc) or the snapshot's mark. */
export const notesOn = (doc: Pick<ComicDoc, 'release' | 'extras'>): boolean =>
  doc.extras !== undefined ? readPublicExtras(doc.extras)?.notes === true : !!(doc.release?.extras?.on && doc.release.extras.notes);

/** The creator's notes readers may see, in page order (empty while notes are off). */
export function readerNotesOf(doc: Pick<ComicDoc, 'release' | 'extras' | 'pages'>): ResolvedExtras['notes'] {
  if (!notesOn(doc)) return [];
  return [...(doc.pages ?? [])]
    .sort((a, b) => a.n - b.n)
    .flatMap((p: Page) => {
      const text = normalizeReaderNote(p.readerNote);
      return text ? [{ pageId: p.id, n: p.n, text }] : [];
    });
}

/**
 * The Extras section as readers get it, or null when there is nothing to show: a snapshot's published pictures, or the
 * owner's picks resolved against the doc (a picked picture that is gone, uploaded or blocked is skipped).
 */
export function extrasOf(doc: ComicDoc): ResolvedExtras | null {
  const notes = readerNotesOf(doc);
  let covers: ResolvedExtras['covers'] = [];
  let sketches: ResolvedExtras['sketches'] = [];
  if (doc.extras !== undefined) {
    const pub = readPublicExtras(doc.extras);
    covers = (pub?.covers ?? []).map((asset, i) => ({ asset, label: `Cover ${i + 1}` }));
    sketches = pub?.sketches ?? [];
  } else {
    const ex = doc.release?.extras;
    if (!ex?.on || doc.handmade) return null;
    const coverBy = new Map(coverCandidates(doc).map((c) => [c.path, c]));
    covers = (ex.altCovers ?? []).flatMap((p) => (coverBy.has(p) ? [{ asset: coverBy.get(p)!.asset, label: coverBy.get(p)!.label }] : []));
    const sketchBy = new Map(sketchCandidates(doc).map((c) => [c.path, c]));
    sketches = (ex.sketches ?? []).flatMap((p) => (sketchBy.has(p) ? [{ asset: sketchBy.get(p)!.asset, label: sketchBy.get(p)!.label }] : []));
  }
  return covers.length || sketches.length || notes.length ? { covers, sketches, notes } : null;
}

/** How many "Behind the pages" plates the notes take. */
export const notePlateCount = (notes: readonly unknown[]): number => Math.ceil(notes.length / EXTRAS_LIMITS.notesPerPlate);

/** The Extras row's summary words ("Alternate covers, Behind the pages"), or "Off". */
export function extrasSummary(doc: ComicDoc): string {
  const ex = prunedExtras(doc);
  if (!ex?.on) return 'Off';
  const parts: string[] = [];
  if (ex.altCovers?.length) parts.push('Alternate covers');
  if (doc.book?.castPage) parts.push('Meet the cast');
  if (ex.notes) parts.push('Behind the pages');
  if (ex.sketches?.length) parts.push('Sketches');
  return parts.length ? parts.join(', ') : 'On, nothing picked yet';
}
