// The book as a sequence of slots (cover → title → Meet the cast → pages → end → back cover) (contract §11.3).
//
// One ordering for every surface that walks the book: the studio reader, the timeline, the chat
// breakdown card, exports and the public reader (`audience: 'public'` keeps only what a reader may
// see: drawn pages and the free software plates that are switched on). Pure and dependency-free.

import {
  archiveOf,
  bookName,
  bookOf,
  coverSpecHash,
  currentVersion,
  getRender,
  isPageStale,
  readerShowsParts,
  renderTargetKey,
  type ArchivedVersion,
  type AspectRatio,
  type AssetRef,
  type ComicDoc,
  type Page,
  type RenderState,
  type RenderTarget,
  type RenderVersion
} from './doc.js';
import { DOC_LIMITS } from './limits.js';
import { aspectFromSize, aspectMatches } from './models.js';
import { isPanelSourceArchive } from './history/apply.js';
import { castPageShown } from './finish.js';
import { previouslyText, readPublicSeries, SET_WRAPPERS, type SetWrapper } from './release/set.js';
import { extrasOf, notePlateCount } from './release/extras.js';

/** PUB-4: the Extras section's plates, after The End (release/extras.ts). */
export type ExtrasSlotKind = 'extras_covers' | 'extras_sketches' | 'extras_note';
export type BookSlotKind = 'cover' | 'title' | 'previously' | 'cast' | 'page' | 'end' | ExtrasSlotKind | 'back_cover';
export const EXTRAS_SLOT_KINDS: readonly ExtrasSlotKind[] = ['extras_covers', 'extras_sketches', 'extras_note'];
export const isExtrasSlot = (kind: string): kind is ExtrasSlotKind => (EXTRAS_SLOT_KINDS as readonly string[]).includes(kind);
export interface BookSlot {
  key: string; // 'cover' | 'title' | 'previously' | 'cast' | page.id | 'end' | 'extras_covers' | 'extras_sketches' | 'extras_note-N' | 'back_cover'
  kind: BookSlotKind;
  label: string;
  /** "Behind the pages" spans as many plates as its notes need: which one this is (0-based). */
  part?: number;
  page?: Page;
  asset?: AssetRef;
  plate?: boolean; // drawn by software, free
  drawn: boolean;
  status: 'planned' | 'empty' | 'queued' | 'rendering' | 'ready' | 'stale' | 'failed' | 'custom';
}

/** pageVisualStatus + 'custom' (ready, adopted, no specHash). */
export function clipStatus(doc: ComicDoc, page: Page): BookSlot['status'] {
  const r = page.render;
  switch (r.status) {
    case 'queued':
    case 'rendering':
    case 'failed':
    case 'stale':
      return r.status;
    case 'ready':
      if (isPageStale(doc, page)) return 'stale';
      return !r.specHash && r.origin === 'adopted' ? 'custom' : 'ready';
    default:
      return page.panels.length ? 'planned' : 'empty';
  }
}

/** Cover status with the same vocabulary as pages (an older title/style ⇒ stale; adopted art ⇒ custom). */
export function coverStatus(doc: ComicDoc): BookSlot['status'] {
  const r: RenderState = doc.cover.render;
  switch (r.status) {
    case 'queued':
    case 'rendering':
    case 'failed':
    case 'stale':
      return r.status;
    case 'ready':
      if (r.specHash && r.specHash !== coverSpecHash(doc)) return 'stale';
      return !r.specHash && r.origin === 'adopted' ? 'custom' : 'ready';
    default:
      return 'planned';
  }
}

/** The person wants a cover in this book (absent = yes). "No cover" keeps a drawn one in the comic, out of the book. */
export const bookHasCover = (doc: Pick<ComicDoc, 'book'>): boolean => doc.book?.cover !== 'none';

/** What the last page says, on the printed page and on the readers' End card alike. */
export const closingWords = (doc: Pick<ComicDoc, 'book'>): 'The End' | 'To be continued' => (doc.book?.closing === 'to_be_continued' ? 'To be continued' : 'The End');

/** The art came back at a different shape than the book's page aspect (unknown sizes never flag). */
export function aspectMismatch(doc: ComicDoc, asset?: AssetRef): { want: AspectRatio; got: AspectRatio } | null {
  if (!asset || !asset.w || !asset.h) return null;
  const want = doc.format.pageAspect;
  return aspectMatches(want, asset.w, asset.h) ? null : { want, got: aspectFromSize(asset.w, asset.h) };
}

/**
 * studio: includes undrawn pages; public: drawn pages + enabled plates only. Order: cover → title → Previously… (PUB-2:
 * an issue's recap, while on with words) → Meet the cast → pages by n → end → the Extras (PUB-4: alternate covers,
 * sketches, Behind the pages) → back cover. Meet the cast (fn-premiere) shows only while switched on with at least one sheet to
 * show (shared/comic/finish.ts castPageShown); in a public snapshot those are the published crops.
 */
export function bookSequence(doc: ComicDoc, opts: { audience?: 'studio' | 'public' } = {}): BookSlot[] {
  const pub = opts.audience === 'public';
  const book = bookOf(doc);
  const slots: BookSlot[] = [];
  const cover = doc.cover.render;
  const coverDrawn = cover.status === 'ready' && !!cover.asset;
  if (bookHasCover(doc) && (!pub || coverDrawn)) {
    slots.push({ key: 'cover', kind: 'cover', label: 'Cover', asset: cover.asset, drawn: coverDrawn, status: coverStatus(doc) });
  }
  if (book.titlePage) slots.push({ key: 'title', kind: 'title', label: 'Title page', plate: true, drawn: true, status: 'ready' });
  if (previouslyText(doc)) slots.push({ key: 'previously', kind: 'previously', label: 'Previously…', plate: true, drawn: true, status: 'ready' });
  if (castPageShown(doc)) slots.push({ key: 'cast', kind: 'cast', label: 'Meet the cast', plate: true, drawn: true, status: 'ready' });
  for (const page of [...doc.pages].sort((a, b) => a.n - b.n)) {
    const drawn = page.render.status === 'ready' && !!page.render.asset;
    if (pub && !drawn) continue;
    slots.push({ key: page.id, kind: 'page', label: `Page ${page.n}`, page, asset: page.render.asset, drawn, status: clipStatus(doc, page) });
  }
  if (book.endPage) slots.push({ key: 'end', kind: 'end', label: closingWords(doc), plate: true, drawn: true, status: 'ready' });
  // PUB-4: the Extras section, after The End and before the back cover (only what it holds).
  const extras = extrasOf(doc);
  if (extras?.covers.length) slots.push({ key: 'extras_covers', kind: 'extras_covers', label: 'Alternate covers', plate: true, drawn: true, status: 'ready' });
  if (extras?.sketches.length) slots.push({ key: 'extras_sketches', kind: 'extras_sketches', label: 'Sketches', plate: true, drawn: true, status: 'ready' });
  const noteParts = extras ? notePlateCount(extras.notes) : 0;
  for (let part = 0; part < noteParts; part += 1) {
    slots.push({ key: part ? `extras_note-${part + 1}` : 'extras_note', kind: 'extras_note', label: noteParts > 1 ? `Behind the pages (${part + 1} of ${noteParts})` : 'Behind the pages', part, plate: true, drawn: true, status: 'ready' });
  }
  if (book.backCover === 'auto') slots.push({ key: 'back_cover', kind: 'back_cover', label: 'Back cover', plate: true, drawn: true, status: 'ready' });
  return slots;
}

/** The parts of the owner's book in reading order, drawn or not (the "In your book" row, the parts panel, the Director). */
export const bookPartsOf = (doc: ComicDoc): BookSlot[] => bookSequence(doc, { audience: 'studio' });

/** Spread grouping (slot indexes). The cover and back cover sit alone; firstPageRight puts the first interior slot alone. */
export function bookSpreads(slots: BookSlot[], firstPageRight: boolean): number[][] {
  const spreads: number[][] = [];
  let i = 0;
  if (slots[0]?.kind === 'cover') {
    spreads.push([0]);
    i = 1;
  }
  const lastIsBack = slots[slots.length - 1]?.kind === 'back_cover';
  const end = lastIsBack ? slots.length - 1 : slots.length;
  if (firstPageRight && i < end) {
    spreads.push([i]);
    i += 1;
  }
  for (; i < end; i += 2) spreads.push(i + 1 < end ? [i, i + 1] : [i]);
  if (lastIsBack) spreads.push([slots.length - 1]);
  return spreads;
}

/**
 * The side of an open book a page falls on, as the readers' two-page spreads show it (immersive/readerLayout
 * bookViews over reader/readerModel readerItems): the cover (when it has art) opens alone; then, with
 * firstPageRight on, the next item sits alone on the right facing the inside cover; then items pair left, right. Meet
 * the cast is an item. Every page counts, drawn or not, so a page keeps its side as the book fills in. A right-to-left
 * book mirrors it (its earlier page of a pair is on the right). The page design's folio sits on this side's outer edge.
 *
 * A comic made since books start with all their parts (readerShowsParts) counts every software page its readers put
 * before page 1: the title page and Previously… too. An older comic counts Meet the cast only, as it always did, so a
 * published one keeps its numbers where they are.
 */
export function pageSideOf(doc: ComicDoc, page: Pick<Page, 'id' | 'n'>): 'left' | 'right' {
  const cover = doc.cover?.render;
  const hasCover = bookHasCover(doc) && !!cover && (!!cover.asset?.path || cover.withheld === 'safety');
  const before = (doc.pages ?? []).filter((p) => p.id !== page.id && (p.n < page.n || (p.n === page.n && p.id < page.id))).length;
  const opening = readerShowsParts(doc) ? (bookOf(doc).titlePage ? 1 : 0) + (previouslyText(doc) ? 1 : 0) : 0;
  const k = opening + (castPageShown(doc) ? 1 : 0) + before; // the page's place among the items after the cover
  const firstAlone = hasCover && bookOf(doc).firstPageRight !== false;
  const readingFirst = firstAlone ? k % 2 === 1 : k % 2 === 0; // the earlier page of a pair (or a lone right page: false)
  const ltrSide = readingFirst ? 'left' : 'right';
  if (doc.format?.readingDirection !== 'rtl') return ltrSide;
  return ltrSide === 'left' ? 'right' : 'left';
}

// ── Credits ──────────────────────────────────────────────────────────────────

/** One line of the credits: the person's own words, or one the software writes from the comic. */
export interface CreditLine {
  key: 'own' | 'story' | 'starring' | 'date';
  text: string;
  /** The language the words are in: the comic's for the person's own, English for the software's (like "The End"). */
  lang: string;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const storyLine = (author: string): string => `Story by ${author}`;
const STARRING_MAX = 6;
/** Names after "Starring" until six of them, or the line's room, is used up. */
const starringLine = (doc: Pick<ComicDoc, 'cast'>): string => {
  let line = '';
  for (const c of (doc.cast ?? []).filter((m) => m.tier === 'lead' || m.tier === 'support').slice(0, STARRING_MAX)) {
    const name = String(c.name ?? '').replace(/\s+/g, ' ').trim();
    if (!name) continue;
    const next = line ? `${line}, ${name}` : `Starring ${name}`;
    if (next.length > DOC_LIMITS.bookCreditChars) break;
    line = next;
  }
  return line;
};
const dateLine = (doc: Pick<ComicDoc, 'createdAt'>): string => {
  const at = new Date(doc.createdAt);
  return doc.createdAt > 0 && Number.isFinite(at.getTime()) ? `${MONTHS[at.getUTCMonth()]} ${at.getUTCFullYear()}` : '';
};

/**
 * The credits of the book, one line each. The person's own lines when they wrote any (an empty list = they took them
 * out). Else, for a comic made since books start with all their parts, the line on the reader's End card, or the
 * lines the software writes: who made it (only the name the person gave), who is in it and the month it was started.
 * An older comic keeps what it had, plus the name once its maker gives one. Pure, with no clock, so a published copy
 * never changes with the calendar. "Made with …" is not a credit line: the pages print it themselves.
 */
export function creditLinesOf(doc: Pick<ComicDoc, 'book' | 'reader' | 'cast' | 'createdAt' | 'format'>): CreditLine[] {
  const own = (lines: readonly unknown[]): CreditLine[] =>
    lines.flatMap((l) => {
      const text = typeof l === 'string' ? l.replace(/\s+/g, ' ').trim() : '';
      return text ? [{ key: 'own' as const, text, lang: doc.format?.language || 'en' }] : [];
    });
  if (Array.isArray(doc.book?.credits)) return own(doc.book!.credits!);
  const marked = readerShowsParts(doc);
  if (marked && doc.reader?.credits?.trim()) return own([doc.reader.credits]);
  const author = bookName(doc.book?.author);
  const lines: CreditLine[] = [{ key: 'story', text: author ? storyLine(author) : '', lang: 'en' }];
  if (marked) lines.push({ key: 'starring', text: starringLine(doc), lang: 'en' }, { key: 'date', text: dateLine(doc), lang: 'en' });
  return lines.filter((l) => l.text);
}

/**
 * What the reader's End card says of the book. Its credits are the book's last page, so a comic made with all its parts
 * whose last page is switched off says only the line its maker wrote for the card itself.
 */
export function endCardLinesOf(doc: ComicDoc): CreditLine[] {
  if (!readerShowsParts(doc) || bookOf(doc).endPage) return creditLinesOf(doc);
  const own = doc.reader?.credits?.replace(/\s+/g, ' ').trim();
  return own ? [{ key: 'own', text: own, lang: doc.format?.language || 'en' }] : [];
}

/** The maker's line in finished credits, when there is one ("Story by Mina Vale"). */
export const makerLineOf = (lines: readonly CreditLine[]): CreditLine | undefined => lines.find((l) => l.key === 'story' || /^Story by \S/.test(l.text));

const AUTOMATIC_LINE = new RegExp(`^(?:Story by .+|Starring .+|(?:${MONTHS.join('|')}) \\d{4})$`);
/** A credit line that signs the book ("Story by Mina"), whoever it names. */
export const signsBook = (line: string | undefined): boolean => /^\s*story by \S/i.test(line ?? '');
/** Whether these are the software's lines. A published copy keeps them as finished words, so their shape tells. */
export const automaticCredits = (lines: readonly CreditLine[]): boolean => lines.every((l) => l.key !== 'own' || AUTOMATIC_LINE.test(l.text));

/**
 * The book patch that gives the comic its maker's name (null takes it out). The name is on the automatic credits by
 * itself; when the person wrote their own credits it also becomes their first line, or it would show nowhere.
 */
export function authorPatch(doc: Pick<ComicDoc, 'book' | 'reader'>, raw: string | null): { author: string | null; credits?: string[] } {
  const author = bookName(raw) ?? null;
  const before = bookName(doc.book?.author);
  const written = doc.book?.credits ?? (readerShowsParts(doc) && doc.reader?.credits?.trim() ? [doc.reader.credits.trim()] : undefined);
  if (!written?.length) return { author };
  const old = before ? written.indexOf(storyLine(before)) : -1;
  const rest = old >= 0 ? written.filter((_l, i) => i !== old) : [...written];
  const named = !!author && rest.some((l) => l.toLowerCase().includes(author.toLowerCase()));
  const credits = author && !named && rest.length < DOC_LIMITS.bookCredits ? [storyLine(author), ...rest] : rest;
  return credits.length === written.length && credits.every((l, i) => l === written[i]) ? { author } : { author, credits };
}

// ── A collection, printed whole (PUB-3) ──────────────────────────────────────

/** One slot of a collection as a book: software plates around each story's own pages. */
export type SetSlotKind = 'cover' | 'masthead' | 'contents' | 'note' | 'opener' | 'story' | 'next_issue' | 'colophon';

/** A story as the set holds it: its public card (slug, place, title, page count) or the studio's view of it. */
export interface SetStoryCard {
  slug: string;
  n: number;
  title: string;
  pageCount: number;
}

export interface SetSlot {
  key: string;
  kind: SetSlotKind;
  /** The printed page the slot starts on (the cover is page 1). */
  page: number;
  /** How many printed pages it takes: a story its own pages (at least one), every plate one. */
  pages: number;
  /** An opener's or a story's place in the set. */
  story?: SetStoryCard & { count: number };
}

/** A collection's wrapper and editor's note: the owner's doc (`set`) or a public snapshot (`series.front`). */
export function setFrontOf(doc: Pick<ComicDoc, 'set' | 'series'>): { wrapper: SetWrapper; note?: string } {
  const own = doc.set?.kind === 'collection' ? doc.set : undefined;
  const front = own ? undefined : readPublicSeries(doc.series)?.front;
  const raw = own?.wrapper ?? front?.wrapper;
  const wrapper = (SET_WRAPPERS as readonly unknown[]).includes(raw) ? (raw as SetWrapper) : 'magazine';
  const note = (own?.note ?? front?.note ?? '').trim();
  return { wrapper, ...(note ? { note } : {}) };
}

/**
 * A collection in print order (one layout for the studio's preview and every export): cover → "This book belongs to"
 * (a treasury) → contents → the editor's note (when there is one) → each story [its opener, its own pages] → "Next
 * issue" (a magazine) → colophon. Each slot says the page it starts on, so the contents print true page numbers.
 */
export function setSequence(setDoc: Pick<ComicDoc, 'set' | 'series'>, memberCards: readonly SetStoryCard[]): SetSlot[] {
  const { wrapper, note } = setFrontOf(setDoc);
  const cards = [...memberCards].sort((a, b) => a.n - b.n);
  const slots: SetSlot[] = [];
  let page = 1;
  const push = (kind: SetSlotKind, key: string, pages = 1, story?: SetSlot['story']) => {
    slots.push({ key, kind, page, pages, ...(story ? { story } : {}) });
    page += pages;
  };
  push('cover', 'cover');
  if (wrapper === 'treasury') push('masthead', 'masthead');
  if (cards.length) push('contents', 'contents');
  if (note) push('note', 'note');
  cards.forEach((c, i) => {
    const story = { slug: c.slug, n: i + 1, title: c.title, pageCount: Math.max(1, Math.floor(c.pageCount) || 1), count: cards.length };
    push('opener', `opener-${c.slug}`, 1, story);
    push('story', `story-${c.slug}`, story.pageCount, story);
  });
  if (wrapper === 'magazine') push('next_issue', 'next_issue');
  push('colophon', 'colophon');
  return slots;
}

export function reorderIds(ids: string[], fromIndex: number, toIndex: number): string[] {
  if (fromIndex < 0 || fromIndex >= ids.length) return ids.slice();
  const next = ids.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(Math.min(next.length, Math.max(0, toIndex)), 0, moved);
  return next;
}

/** "Neighbors changed": render.continuityPath is no longer the current asset of the page before it (info only, never stale). */
export function continuityHint(doc: ComicDoc, page: Page): boolean {
  const path = page.render.continuityPath;
  if (!path) return false;
  const sorted = [...doc.pages].sort((a, b) => a.n - b.n);
  const idx = sorted.findIndex((p) => p.id === page.id);
  const prev = idx > 0 ? sorted[idx - 1] : undefined;
  return prev?.render.asset?.path !== path;
}

// ── Versions (v1 = oldest) ───────────────────────────────────────────────────

/** One version of a render target (P2-AMEND, from P1-TIMELINE): the single numbering for the director's
 *  list_versions/use_version (server tools/timeline.ts) and the client timeline (bookModel.ts). */
export interface VersionEntry {
  /** v-number: 1 = oldest (AssetRef.at, then path) — stable across swaps. */
  n: number;
  path: string;
  version: RenderVersion | ArchivedVersion;
  current: boolean;
  archived: boolean;
}

/** Every version of a target — current, history and its archived versions — numbered v1 = oldest.
 *  A path appears once (current wins over history, history over archive). Missing target → [].
 *  A page's frame picture or overlay that a restore archived under the page (history/apply.ts isPanelSourceArchive)
 *  is not a drawing of the page: it is left out before numbering, so the v-numbers count drawings only and nothing
 *  that reads this list (the director's list_versions/use_version, the timeline, the board's version strip) offers
 *  it as the page's art. The media bin and Earlier list it under its page by its own label. */
export function versionList(doc: ComicDoc, target: RenderTarget): VersionEntry[] {
  const r = getRender(doc, target);
  if (!r) return [];
  const key = renderTargetKey(target);
  const seen = new Set<string>();
  const items: Omit<VersionEntry, 'n'>[] = [];
  const push = (v: RenderVersion | ArchivedVersion | undefined, current: boolean, archived: boolean) => {
    if (!v?.path || seen.has(v.path)) return;
    seen.add(v.path);
    items.push({ path: v.path, version: v, current, archived });
  };
  push(currentVersion(r), true, false);
  for (const v of r.history) push(v, false, false);
  for (const a of archiveOf(doc)) if (a.targetKey === key && !isPanelSourceArchive(a)) push(a, false, true);
  items.sort((a, b) => (a.version.at || 0) - (b.version.at || 0) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return items.map((it, i) => ({ ...it, n: i + 1 }));
}
