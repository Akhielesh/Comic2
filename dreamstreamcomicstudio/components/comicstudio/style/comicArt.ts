// The pictures the Style page shows of this comic: its cover and its drawn pages, exactly as they are stored. A picture
// the content check withholds or that is over the comic's rating is left out here (the Pages tab says so and offers what
// to do); everything else is the person's own drawn art, current or out of date.

import type { AssetRef, ComicDoc, Page } from '../../../shared/comic/doc';
import { canServeToOwner, safetyStatusOf, type ContentRating } from '../../../shared/comic/safety';

export interface ComicPicture {
  key: string;
  /** "Cover", "Page 4". */
  label: string;
  /** The page to open; none for the cover. */
  pageId?: string;
  asset: AssetRef;
  /** Width over height. */
  aspect: number;
}

const ratio = (asset: AssetRef, fallback: string): number => {
  if (asset.w && asset.h) return asset.w / asset.h;
  const [w, h] = fallback.split(':').map(Number);
  return w > 0 && h > 0 ? w / h : 0.8;
};

const shows = (asset: AssetRef | undefined, rating: ContentRating): asset is AssetRef => {
  if (!asset?.path || !canServeToOwner(asset)) return false;
  const veil = safetyStatusOf(asset.safety, rating);
  return veil !== 'over_rating' && veil !== 'blocked';
};

/** The cover first, then every drawn page in the order they are read. */
export const comicPictures = (doc: ComicDoc, rating: ContentRating): ComicPicture[] => {
  const out: ComicPicture[] = [];
  const cover = doc.cover?.render;
  if (cover?.status === 'ready' && shows(cover.asset, rating)) out.push({ key: 'cover', label: 'Cover', asset: cover.asset, aspect: ratio(cover.asset, '2:3') });
  for (const page of [...doc.pages].sort((a, b) => a.n - b.n)) {
    if (page.render.status !== 'ready' || !shows(page.render.asset, rating)) continue;
    out.push({ key: page.id, label: `Page ${page.n}`, pageId: page.id, asset: page.render.asset, aspect: ratio(page.render.asset, doc.format.pageAspect) });
  }
  return out;
};

/** What the picture check scored a page's drawing (0 to 1), when it has. */
const scoreOf = (doc: ComicDoc, pageId?: string): number => {
  const score = pageId ? doc.pages.find((p) => p.id === pageId)?.render.qc?.score : undefined;
  return typeof score === 'number' ? score : 0;
};

/**
 * At most `count` pictures that stand for the whole book: the cover, then pages taken evenly from beginning to end, the
 * best scored one of each stretch. Reading order is kept.
 */
export const bestPictures = (doc: ComicDoc, pictures: readonly ComicPicture[], count: number): ComicPicture[] => {
  const lead = pictures[0]?.pageId ? [] : pictures.slice(0, 1);
  const pages = pictures.slice(lead.length);
  const room = Math.max(0, count - lead.length);
  if (pages.length <= room) return [...lead, ...pages];
  const picked: ComicPicture[] = [];
  for (let i = 0; i < room; i += 1) {
    const slice = pages.slice(Math.floor((i * pages.length) / room), Math.floor(((i + 1) * pages.length) / room));
    picked.push(slice.reduce((best, p) => (scoreOf(doc, p.pageId) > scoreOf(doc, best.pageId) ? p : best), slice[0]));
  }
  return [...lead, ...picked];
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "the cover and 10 pages" · "the cover" · "3 pages": what is drawn in this comic, in words ('' when nothing is).
 *  `except`: a page a chosen look's picture replaces, so it isn't one that stays. */
export const drawnWords = (doc: ComicDoc, except?: string): string => {
  const pages = doc.pages.filter((p) => p.id !== except && p.render.status === 'ready' && !!p.render.asset?.path).length;
  const cover = doc.cover?.render?.status === 'ready' && !!doc.cover.render.asset?.path;
  if (cover && pages) return `the cover and ${plural(pages, 'page')}`;
  if (cover) return 'the cover';
  return pages ? plural(pages, 'page') : '';
};

/** The drawn page that shows lettering best: the one with the most kinds of line on it, the earliest of equals. */
export const letteringPageOf = (doc: ComicDoc, rating: ContentRating): Page | undefined => {
  const shown = new Set(comicPictures(doc, rating).map((p) => p.pageId));
  const kinds = (p: Page) => new Set(p.panels.flatMap((panel) => panel.lines.filter((l) => l.text.trim()).map((l) => l.kind))).size;
  return doc.pages.filter((p) => shown.has(p.id) && kinds(p) > 0).reduce<Page | undefined>((best, p) => (!best || kinds(p) > kinds(best) ? p : best), undefined);
};
