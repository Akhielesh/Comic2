// Which pages have a picture, and which of those changed since (docs/features/direct.md § The Redraw tray). Pure and
// light: the board reads both on every change, before the tray's own code is there.

import { isPageStale, type ComicDoc, type Page } from '../doc.js';
import { canServeToOwner } from '../safety.js';

/**
 * Every page of the comic has a picture. A page that changed since, one that is being drawn again and one whose new
 * drawing failed keep theirs, so they count. An empty page (no panels yet) has nothing to draw and does not. False for a
 * comic without one picture.
 */
export const everyPageHasPicture = (doc: Pick<ComicDoc, 'pages'>): boolean =>
  doc.pages.some((p) => !!p.render.asset?.path) && doc.pages.every((p) => !!p.render.asset?.path || !p.panels.length);

/**
 * The page's picture is out of date with its plan or the book's look, and may be shown: the tray lists it, so its card
 * needs no draw button of its own. (A picture the safety check holds back has its own "Redraw safer".)
 */
export const pageChanged = (doc: ComicDoc, page: Page): boolean =>
  page.panels.length > 0 && !!page.render.asset?.path && canServeToOwner(page.render.asset) && (page.render.status === 'stale' || isPageStale(doc, page));

/** The page still has its earlier picture, and the last try to draw it again did not work. */
export const pageToTryAgain = (page: Page): boolean => page.panels.length > 0 && !!page.render.asset?.path && page.render.status === 'failed';
