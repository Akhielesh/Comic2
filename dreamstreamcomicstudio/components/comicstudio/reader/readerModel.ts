// Reading order and navigation for the comic reader (pure).
//
// The reader shows what is actually drawn: the cover (when it has art), then every page
// with an image, in page order. Navigation is reading-direction aware — in a right-to-left
// comic (manga) "next" is ← and a rightward swipe, and a two-page spread puts the earlier
// page on the right. Spreads come from immersive/readerLayout `bookViews` (both readers use it).
//
// Withheld art: the owner's preview from GET /api/comic/public/:id strips a blocked page's asset
// and sets `render.withheld = 'safety'`. Such a page stays in the reading order as a WITHHELD item
// (a neutral tile, never fetched) instead of vanishing — the page count and numbering stay true.

import { artModeOf, type AssetRef, type ComicDoc, type Page, type RenderState } from '../../../shared/comic/doc';
import { canServeToOwner } from '../../../shared/comic/safety';
import { castPageShown } from '../../../shared/comic/finish';
import { previouslyText } from '../../../shared/comic/release/set';
import { bookSequence, isExtrasSlot } from '../../../shared/comic/book';

export type ReaderMode = 'scroll' | 'page' | 'spread';
/** The software pages a reader shows: Previously…, Meet the cast, and the Extras after the story (PUB-4). */
export type ReaderPlate = 'cast' | 'previously' | 'extras_covers' | 'extras_sketches' | 'extras_note';

export interface ReaderItem {
  key: string;
  /** 'plate': a page of the book drawn by software (fn-premiere's Meet the cast, PUB-2's Previously…), never numbered. */
  kind: 'cover' | 'plate' | 'page';
  label: string;
  /** Which software page a 'plate' item is (timeline/plates.ts); PUB-4's Extras come after the last page. */
  plate?: ReaderPlate;
  /** "Behind the pages" spans several plates: which one this is (0-based). */
  part?: number;
  /** A flattened drawing, when present. Fully composed pages render their own frame sources. */
  asset?: AssetRef;
  page?: Page;
  /** The art is withheld by the safety check (public-snapshot `render.withheld`). */
  withheld?: true;
  /**
   * dr-storyboard (the owner's Storyboard mode only, confidence/storyboardModel): a planned page not drawn yet. `page`
   * is its blueprint (pageGeometry blueprintPage) and the reader draws its wireframe and lettered lines. Never set by
   * readerItems, so no other reader ever shows one.
   */
  storyboard?: true;
}

/** The Meet the cast page as a reader item (no art of its own: PlateView draws it from the doc). */
export const CAST_PLATE_ITEM: ReaderItem = { key: 'cast', kind: 'plate', plate: 'cast', label: 'Meet the cast' };
/** An issue's Previously… page (PUB-2) as a reader item: the recap of the story so far, before Meet the cast. */
export const PREVIOUSLY_PLATE_ITEM: ReaderItem = { key: 'previously', kind: 'plate', plate: 'previously', label: 'Previously…' };

/** The placeholder a withheld item carries: no path (nothing to fetch, sign or preload) and a blocked verdict. */
const withheldAsset = (): AssetRef => ({ path: '', source: 'generated', at: 0, safety: { quarantined: true, by: 'check', at: 0 } });

/** The item's art: the drawn asset, a withheld placeholder, or nothing (undrawn — not in the reading order). */
const artOf = (render: RenderState): { asset: AssetRef; withheld?: true } | null => {
  if (render.withheld === 'safety') return { asset: withheldAsset(), withheld: true };
  return render.asset?.path ? { asset: render.asset } : null;
};

/** A readable position may contain a flattened page, a complete panel composition, or a withheld tile. */
export const hasReadablePage = (page: Page): boolean =>
  !!page.render.asset?.path || page.render.withheld === 'safety' || artModeOf(page) === 'panels';

export const readerItems = (doc: ComicDoc): ReaderItem[] => {
  const items: ReaderItem[] = [];
  const cover = artOf(doc.cover.render);
  if (cover) items.push({ key: 'cover', kind: 'cover', label: 'Cover', ...cover });
  // Meet the cast (fn-premiere) opens the book, after the cover; in a public snapshot its pictures are the published crops.
  if (previouslyText(doc)) items.push(PREVIOUSLY_PLATE_ITEM);
  if (castPageShown(doc)) items.push(CAST_PLATE_ITEM);
  [...doc.pages]
    .sort((a, b) => a.n - b.n)
    .forEach((page) => {
      if (hasReadablePage(page)) {
        items.push({ key: page.id, kind: 'page', label: `Page ${page.n}`, page, ...artOf(page.render) });
      }
    });
  // PUB-4: the Extras section after the story (alternate covers, sketches, Behind the pages), before the End card.
  for (const s of bookSequence(doc, { audience: 'public' })) {
    if (!isExtrasSlot(s.kind)) continue;
    items.push({ key: s.key, kind: 'plate', plate: s.kind, label: s.label, ...(s.part ? { part: s.part } : {}) });
  }
  return items;
};

/** The view that contains an item (when switching modes, stay on the same page). */
export const viewOfItem = (views: number[][], itemIndex: number): number => {
  const v = views.findIndex((group) => group.includes(itemIndex));
  return v >= 0 ? v : 0;
};

export const clampIndex = (index: number, count: number): number => (count <= 0 ? 0 : Math.min(count - 1, Math.max(0, index)));

/** Keyboard → step (+1 = forward in reading order). */
export const keyDelta = (key: string, rtl: boolean): -1 | 0 | 1 => {
  switch (key) {
    case 'ArrowRight':
      return rtl ? -1 : 1;
    case 'ArrowLeft':
      return rtl ? 1 : -1;
    case 'PageDown':
    case ' ':
    case 'Spacebar':
      return 1;
    case 'PageUp':
      return -1;
    default:
      return 0;
  }
};

/** Horizontal swipe → step. A leftward swipe pulls the next page in (ltr); mirrored for rtl. */
export const swipeDelta = (dx: number, dy: number, rtl: boolean, threshold = 48): -1 | 0 | 1 => {
  if (Math.abs(dx) < threshold || Math.abs(dx) < Math.abs(dy) * 1.2) return 0;
  const forward = rtl ? dx > 0 : dx < 0;
  return forward ? 1 : -1;
};

/** Which side a tap landed on → step (outer thirds turn pages; the middle does nothing). */
export const tapDelta = (fraction: number, rtl: boolean): -1 | 0 | 1 => {
  if (fraction < 0.3) return rtl ? 1 : -1;
  if (fraction > 0.7) return rtl ? -1 : 1;
  return 0;
};

/** Resolve a 1-based page number (0 = cover) to an item. An undrawn page falls back to the nearest
 *  drawn one (earlier first), and says so via `exact: false` and the page number actually shown. */
export const resolvePageN = (items: ReaderItem[], n: number): { index: number; exact: boolean; shownN: number } => {
  if (!items.length) return { index: 0, exact: false, shownN: 0 };
  const want = Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
  if (want === 0) {
    const cover = items.findIndex((i) => i.kind === 'cover');
    return cover >= 0 ? { index: cover, exact: true, shownN: 0 } : { index: 0, exact: false, shownN: items[0].page?.n ?? 0 };
  }
  const exact = items.findIndex((i) => i.page?.n === want);
  if (exact >= 0) return { index: exact, exact: true, shownN: want };
  let best = -1;
  let bestScore = Infinity;
  items.forEach((item, idx) => {
    if (!item.page) return;
    const d = item.page.n - want;
    // Prefer the page just before (you never skip story), then the one just after.
    const score = d < 0 ? -d * 2 - 1 : d * 2;
    if (score < bestScore) {
      bestScore = score;
      best = idx;
    }
  });
  if (best < 0) return { index: 0, exact: false, shownN: 0 };
  return { index: best, exact: false, shownN: items[best].page!.n };
};

/** The item index for a 1-based page number (0 = cover), nearest drawn page when it isn't drawn. */
export const itemIndexForPageN = (items: ReaderItem[], n: number): number => resolvePageN(items, n).index;

/** The chapter an item belongs to: the latest chapter start at or before it. */
export const chapterOf = (items: ReaderItem[], index: number): { title: string; startIndex: number } | undefined => {
  for (let i = Math.min(index, items.length - 1); i >= 0; i -= 1) {
    const title = items[i]?.page?.chapterTitle;
    if (typeof title === 'string' && title.trim()) return { title: title.trim(), startIndex: i };
  }
  return undefined;
};

/** Chapter starts in reading order (scrubber marks, End-card list). */
export const chapterStarts = (items: ReaderItem[]): { index: number; title: string; n: number }[] =>
  items.flatMap((item, index) => {
    const title = item.page?.chapterTitle;
    return typeof title === 'string' && title.trim() && item.page ? [{ index, title: title.trim(), n: item.page.n }] : [];
  });

/**
 * A blocked or withheld image is never shown or fetched: the reader draws a neutral "withheld" tile instead. A
 * storyboard item has no image at all: it is drawn from its plan, never withheld; a plate is drawn by software.
 */
export const isWithheld = (item: ReaderItem): boolean =>
  !item.storyboard &&
  item.kind !== 'plate' &&
  (!!item.withheld || (item.asset ? !item.asset.path || !canServeToOwner(item.asset) : artModeOf(item.page) !== 'panels'));

/**
 * The book's page count for "Page N of M" (fx-readerchrome): every page in the book, drawn or not, or the last page's
 * number when the numbering runs past them (a public snapshot keeps only its drawn pages). A 12-page book with 7 pages
 * drawn reads "Page 11 of 12", never "of 7": the total is never less than a number the reader shows.
 */
export const bookPageTotal = (doc: Pick<ComicDoc, 'pages'>): number =>
  doc.pages.reduce((max, page) => Math.max(max, Number.isFinite(page.n) ? page.n : 0), doc.pages.length);

/**
 * The language a localized field is written in: the edition's when the edition changed it (a translated title), else
 * the source's (localizeDoc leaves a field it has no translation for as the original text).
 */
export const fieldLanguage = (source: ComicDoc, localized: ComicDoc, pick: (doc: ComicDoc) => string | undefined): string =>
  localized !== source && (pick(localized) || '') === (pick(source) || '') ? source.format.language : localized.format.language;

/**
 * The language of a cover's own description (cover.readerAlt). DreamStream writes it, in English, whatever the book's
 * language: an Original's (English editions only) and a handmade cover's (shared/comic/handmade/book.ts). No edit op
 * reaches it and no edition translates it, so the readers mark it lang="en" and a screen reader reads it in an English
 * voice inside any edition.
 */
export const COVER_ALT_LANG = 'en';

/**
 * A cover image's accessible name and the language to mark it with: the cover's own description (English, above) when it
 * has one, else `fallback`, the reader's "Cover of {title}" in the reading language (no mark: it inherits the reader's).
 */
export const coverAltOf = (doc: Pick<ComicDoc, 'cover'>, fallback: string): { alt: string; lang?: string } => {
  const own = doc.cover.readerAlt?.trim();
  return own ? { alt: own, lang: COVER_ALT_LANG } : { alt: fallback };
};
