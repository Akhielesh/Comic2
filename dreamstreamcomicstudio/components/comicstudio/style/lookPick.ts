// What a drawn look allows and says before and after it is chosen (docs/features/comic-studio-v4.md § Choosing a look): one
// set of rules for the look card in the chat, the Style tab and the Book card's Look picker. Pure.

import { findPage, isPageStale, type ComicDoc, type Page, type StyleOption } from '../../../shared/comic/doc';
import { isKeptLook, pageSigOf } from '../../../shared/comic/keptLook';
import { nextPageLooksOf, type PageLooks } from '../../../shared/comic/pageLooks';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { safetyStatusOf, type ContentRating } from '../../../shared/comic/safety';
import { getStylePreset } from '../../../shared/comic/stylePresets';
import type { StudioController } from '../types';
import { quoteStyleOptions } from '../board/boardModel';
import { drawnWords } from './comicArt';

/**
 * What a drawn look's picture allows, the same everywhere looks are shown:
 *  - 'open': finished and fit to show; a tap opens it large, and it is chosen there;
 *  - 'veiled': finished, but over this comic's rating or withheld by the content check; it is never opened large and a tap
 *    on it never chooses, only a button that says so does;
 *  - 'none': no finished picture (still drawing, or it failed), so there is nothing to open and nothing to choose.
 */
export const lookPictureOf = (option: Pick<StyleOption, 'render'>, rating: ContentRating): 'open' | 'veiled' | 'none' => {
  const { asset, status } = option.render;
  if (status !== 'ready' || !asset?.path) return 'none';
  const veil = safetyStatusOf(asset.safety, rating);
  return veil === 'over_rating' || veil === 'blocked' ? 'veiled' : 'open';
};

/** The page a look's picture becomes when it is chosen: the one it shows, while that page is still the same. */
export const becomesPage = (doc: ComicDoc, option: Pick<StyleOption, 'pageId' | 'pageSig'>): Page | undefined => {
  const page = option.pageId ? findPage(doc, option.pageId) : undefined;
  return page && option.pageSig && option.pageSig === pageSigOf(doc, page) ? page : undefined;
};

/** What choosing this look does to art already drawn, in words; '' when it changes none (it applies at once, with Undo). */
export const pickLookWords = (doc: ComicDoc, option: Pick<StyleOption, 'pageId' | 'pageSig'>): string => {
  const own = becomesPage(doc, option);
  const drawn = drawnWords(doc, own?.id);
  if (!drawn) return '';
  const one = drawn === 'the cover' || drawn === '1 page';
  return `${drawn.charAt(0).toUpperCase()}${drawn.slice(1)} ${one ? 'keeps' : 'keep'} the look ${one ? 'it was' : 'they were'} drawn in and ${one ? 'reads' : 'read'} as out of date. Nothing is drawn again until you ask.`;
};

/** The newest thing Undo would take back is the choice of this look (a drawn one or a ready one; renaming a look isn't). */
export const undoesPick = (studio: Pick<StudioController, 'undoEntries'>, name: string): boolean =>
  !!studio
    .undoEntries?.()
    .at(-1)
    ?.forward.some((op) => op.op === 'style' && !!op.patch.status && op.patch.name === name);

/** The page is drawn before its characters have a picture of their own: their faces settle when those are drawn. */
const facesMayChange = (doc: ComicDoc, page: Page): boolean => {
  const on = new Set(page.panels.flatMap((p) => p.castIds));
  return doc.cast.some((c) => on.has(c.id) && c.tier !== 'extra' && c.sheet.status !== 'ready');
};

/** After the choice: what page the picture became (and that its faces may still change, while that is true), and which
 *  drawn pages still have the look before it. '' = nothing to add. `young`: a young creator reads about drawing, never
 *  about paying. */
export const afterPickWords = (doc: ComicDoc, option: Pick<StyleOption, 'pageId'>, young = false): string => {
  const page = option.pageId ? findPage(doc, option.pageId) : undefined;
  const kept = !!page && isKeptLook(doc, page);
  const old = doc.pages.filter((p) => p.render.status === 'ready' && p.id !== (kept ? page?.id : undefined) && isPageStale(doc, p)).length;
  return [
    page ? (kept ? `This picture is page ${page.n} now, so it isn't ${young ? 'drawn' : 'paid'} again.${facesMayChange(doc, page) ? ' Faces may change a little once we draw the characters.' : ''}` : page.render.asset?.path ? '' : `Page ${page.n} gets drawn with the book.`) : '',
    old ? `${old === 1 ? '1 drawn page keeps its' : `${old} drawn pages keep their`} old look until you draw ${old === 1 ? 'it' : 'them'} again.` : ''
  ]
    .filter(Boolean)
    .join(' ');
};

export interface PageLooksOffer {
  /** "See page 1 in 4 looks". */
  label: string;
  /** "Noir ink, Webtoon, Ligne claire and Retro pop". */
  names: string;
  usd: number;
  /** Opens the approval, where the looks can be swapped: a quote of 0 always asks. */
  action: PageLooks & { quotedUsd: 0 };
}

/** Page 1 in looks, offered by the look panels with its names and price; null when there is no such page (or no look left). */
export const pageLooksOffer = (doc: ComicDoc, byok: boolean, prices?: PriceBook): PageLooksOffer | null => {
  const next = nextPageLooksOf(doc);
  if (!next) return null;
  const { presetIds, pageId } = next;
  const names = presetIds.map((id) => getStylePreset(id)?.name ?? id);
  const other = doc.style.options.some((o) => o.pageId === pageId) ? 'other ' : '';
  return {
    label: `See page ${findPage(doc, pageId)?.n ?? 1} in ${presetIds.length} ${other}looks`,
    names: `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`,
    usd: quoteStyleOptions(doc, presetIds.length, byok, true, prices, 'page'),
    action: { ...next, quotedUsd: 0 }
  };
};
