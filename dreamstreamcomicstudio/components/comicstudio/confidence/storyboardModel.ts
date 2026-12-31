// Storyboard mode (dr-storyboard): "Read the plan" before it is drawn. Pure.
//
// The owner reads the whole book in the real reader while pages are still being planned: a drawn page shows its art
// (the same item the normal reader shows), and a planned page that is not drawn yet shows its plan: the page as it
// will be drawn (pageGeometry blueprintPage), its panels as pencil frames with each panel's beat, and its scripted lines
// lettered by the real lettering engine. Half-drawn books read straight through, in page order, numbered as the book.
//
// Owner only. Nothing here is offered by a shared, public or embedded reader: readerItems never makes a storyboard
// item, and only the owner's studio (confidence/StoryboardReader) asks for storyboardItems. Free: nothing here calls a
// model or the server.

import { bookOf, readerShowsParts, type ComicDoc, type Page, type Panel } from '../../../shared/comic/doc';
import { blueprintPage } from '../../../shared/comic/pageGeometry';
import { BACK_COVER_PLATE_ITEM, hasReadablePage, isClosingPlate, readerItems, TITLE_PLATE_ITEM, type ReaderItem } from '../reader/readerModel';

/** The HUD's words on a view that holds a page not drawn yet (and on a fully drawn one). */
export const STORYBOARD_NOT_DRAWN = 'Storyboard: not drawn yet';
export const STORYBOARD_DRAWN = 'Storyboard';

/** Planned pages (with panels) that have no readable art yet, in page order. */
export const undrawnPlannedPages = (doc: Pick<ComicDoc, 'pages'>): Page[] =>
  [...doc.pages].sort((a, b) => a.n - b.n).filter((p) => p.panels.length > 0 && !hasReadablePage(p));

/** "Read the plan" is offered while at least one planned page is not drawn yet (the owner's studio only). */
export const storyboardOffered = (doc: Pick<ComicDoc, 'pages'> | null | undefined): boolean => !!doc && undrawnPlannedPages(doc).length > 0;

/**
 * The storyboard's reading order: the cover when it is drawn, the opening plates, then EVERY page in page order, then the
 * Extras the reader shows after the story. A page with readable art
 * is the normal reader's own item (its art, its stand-ins, withheld rules); any other page is a storyboard item that
 * carries its blueprint. A page with no panels yet is kept too, so the numbering stays the book's.
 */
export const storyboardItems = (doc: ComicDoc): ReaderItem[] => {
  const drawn = readerItems(doc);
  const byPage = new Map(drawn.filter((it) => it.kind === 'page' && it.page).map((it) => [it.page!.id, it]));
  // The cover and the software pages that open the book (Previously…, Meet the cast) stay where the reader has them;
  // the Extras (PUB-4: alternate covers, sketches, Behind the pages) and the back cover close it, after the last page, as
  // in the reader. The plan shows the title page and the back cover before anything is drawn (the reader waits for a page).
  const parts = readerShowsParts(doc) && doc.pages.length > 0;
  const out: ReaderItem[] = drawn.filter((it) => it.kind === 'cover' || (it.kind === 'plate' && !isClosingPlate(it)));
  if (parts && bookOf(doc).titlePage && !out.includes(TITLE_PLATE_ITEM)) out.splice(out[0]?.kind === 'cover' ? 1 : 0, 0, TITLE_PLATE_ITEM);
  for (const page of [...doc.pages].sort((a, b) => a.n - b.n)) {
    const item = byPage.get(page.id);
    out.push(item ?? { key: page.id, kind: 'page', label: `Page ${page.n}`, page: blueprintPage(doc, page), storyboard: true });
  }
  out.push(...drawn.filter(isClosingPlate));
  if (parts && bookOf(doc).backCover === 'auto' && !out.includes(BACK_COVER_PLATE_ITEM)) out.push(BACK_COVER_PLATE_ITEM);
  return out;
};

/** How far the plan is drawn: planned pages, drawn pages, and the pages still to draw. */
export const storyboardCounts = (doc: Pick<ComicDoc, 'pages'>): { pages: number; drawn: number; undrawn: number } => {
  const pages = doc.pages.length;
  const drawn = doc.pages.filter(hasReadablePage).length;
  return { pages, drawn, undrawn: undrawnPlannedPages(doc).length };
};

/** The HUD note for a view: "Storyboard: not drawn yet" while any page on it is a plan, else "Storyboard". */
export const storyboardViewNote = (items: readonly ReaderItem[], viewItems: readonly number[]): string =>
  viewItems.some((i) => items[i]?.storyboard) ? STORYBOARD_NOT_DRAWN : STORYBOARD_DRAWN;

/** One tapped panel of a storyboard page. */
export interface StoryboardPanelRef {
  pageId: string;
  pageN: number;
  /** Index into page.panels. */
  panelIndex: number;
  /** The panel's number on its page (panel.n, else its position). */
  panelN: number;
}

const panelNumber = (panel: Pick<Panel, 'n'> | undefined, index: number): number =>
  panel && Number.isFinite(panel.n) && panel.n > 0 ? panel.n : index + 1;

export const panelRefOf = (page: Pick<Page, 'id' | 'n' | 'panels'>, panelIndex: number): StoryboardPanelRef => ({
  pageId: page.id,
  pageN: page.n,
  panelIndex,
  panelN: panelNumber(page.panels[panelIndex], panelIndex)
});

/** What "Change this panel" puts in the composer: "Page 3, panel 2: " (the person writes the change after it). */
export const panelPrompt = (ref: Pick<StoryboardPanelRef, 'pageN' | 'panelN'>): string => `Page ${ref.pageN}, panel ${ref.panelN}: `;

/** A panel's beat as its pencil caption: the action on one line, or a plain stand-in when none is written. */
export const panelBeat = (panel: Pick<Panel, 'action'> | undefined): string => {
  const text = (panel?.action || '').replace(/\s+/g, ' ').trim();
  return text || 'No beat written yet';
};
