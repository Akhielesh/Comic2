// When the Redraw tray has something to say (VIS-2; docs/features/direct.md § The Redraw tray). Pure and light: the
// board and the editor ask it on every doc change to decide whether to load the tray's chunk at all, so it reads only
// the doc, the per-panel record (anchors) and the safety verdict, never the direction vocabulary or the effects.
//
// The tray speaks for a page when its drawing is out of date (parts or spec hash), or when its newest take is a
// directed one that landed while this studio was open (the Change card). A take from an earlier visit is finished work:
// it stays in Versions and History, and the card never asks about it again.

import { isPageStale, type ComicDoc, type Page } from '../doc.js';
import { partsStale } from '../anchors.js';
import { safetyStatusOf, type ContentRating } from '../safety.js';
import { pinOnDrawing } from './pins.js';

/** Whether a take landed while this studio was open (the studio's own record; absent: none did). */
export type TakeLanded = (path: string) => boolean;

/** The page's current drawing is a directed take (a panel redraw that drew the person's picks) with an earlier one. */
export const isDirectedTake = (page: Pick<Page, 'render'>): boolean => {
  const r = page.render;
  return r.status === 'ready' && !!r.asset?.path && !!r.change?.panelIds?.length && !!r.parentPath && r.parentPath !== r.asset.path;
};

/**
 * The take the Change card may show: directed, landed this visit, and fit to show unveiled at the comic's rating (a take
 * that is over the rating or withheld is the board's SafetyVeil's to speak for, with its Redraw safer).
 */
export const showableTake = (page: Pick<Page, 'render'>, landed: TakeLanded | undefined, rating: ContentRating): boolean => {
  if (!isDirectedTake(page) || !landed?.(page.render.asset!.path)) return false;
  const status = safetyStatusOf(page.render.asset!.safety, rating);
  return status !== 'over_rating' && status !== 'blocked';
};

/** The Redraw tray has something to say about this page (cheap: the chunk loads only then). */
export const trayMayShow = (doc: ComicDoc, page: Page, landed?: TakeLanded): boolean =>
  !!page.render.asset?.path &&
  (partsStale(doc, page) ||
    isPageStale(doc, page) ||
    (isDirectedTake(page) && !!landed?.(page.render.asset.path)) ||
    // VIS-3: pinned spots with words wait in the tray (a pin left on an earlier drawing waits on the page instead).
    (page.pins ?? []).some((p) => !!p.text && pinOnDrawing(page, p)));
