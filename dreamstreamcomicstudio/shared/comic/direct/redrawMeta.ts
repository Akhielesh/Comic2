// What a one-panel redraw makes current (VIS-1; docs/features/direct.md § Up to date after a redraw). Pure.
//
// A page version records what it was drawn from (VersionMeta.parts, per panel) and the page's spec hash. When one panel
// is drawn again into a copy of the page, only that panel changed: the new version keeps the parent's parts with ONLY
// the redrawn panels' entries replaced by their current fingerprints, so every other panel keeps its own reasons
// ("Panel 3: the mood" stays after panel 2 is redrawn). The new version takes the page's current spec hash only when
// every difference between the parent's drawing and today's plan is one the redraws drew:
//   - the parent had parts and nothing is left out of date after that merge (staleReasons), and
//   - nothing the spec hash reads beyond the panels moved since the page was drawn (VersionParts.page: the panel
//     order, layout, in-art lines, style, format and drawn look; VersionParts.sheets: each cast member's sheet).
// Someone new to the page is their panels' change (each of those panels reads "who's in it"): a redraw that draws them
// records the sheet it drew them from, so once every panel holding them is redrawn the page is current. A sheet drawn
// again for someone already on the page is page-wide (the panels that hold them all show the old one).
// Otherwise the version keeps the parent's hash, so the page stays out of date (a style change, a balloon in an in-art
// lettered comic, a cast sheet drawn again). The page-wide fingerprint carries over from the parent unchanged: the
// panel redraw drew none of it. A parent drawn before parts existed has no parts, and one panel never certifies the
// others: the version keeps the parent's hash and records no parts. A parent drawn before the page-wide fingerprint was
// recorded keeps its hash too (what moved beyond the panels can't be known).
//
// `covers` says whether the redraw drew the panel's plan (a redraw from the Panel sheet, which sends the plan's changes
// as its words and names them as picks). A fix that only repairs the drawing ("Fix the hands") does not draw what
// changed in the plan: the panel keeps the parent's entry, and with it its reasons.
//
// pageWideStale is the same rule read from the Panel sheet's and the tray's side: the page is out of date for something
// no panel redraw can draw, so they point at the page. pageStaysStale is what they say before anyone spends on a panel:
// the page keeps reading out of date after that redraw (a change beyond the panels, or a drawing made before the
// page-wide record, whose panels' own changes are still redrawn one panel at a time).

import { isPageStale, pageSpecHash, type ComicDoc, type Page, type RenderState, type VersionMeta, type VersionParts } from '../doc.js';
import { pagePartOf, partsOf, sheetPartsOf } from '../parts.js';
import { staleReasons } from '../anchors.js';

/**
 * Nothing the page's spec hash reads beyond its panels' parts moved since `drawn` was drawn: the page-wide fingerprint
 * is today's and every sheet it recorded is the one each person is drawn from today. Someone it never recorded is new
 * to the page, which their panels' own parts carry ("who's in it"); `complete` also asks that everyone is recorded.
 */
export function pageFrameHeld(doc: ComicDoc, page: Page, drawn: VersionParts, opts: { complete?: boolean } = {}): boolean {
  if (!drawn.page || drawn.page !== pagePartOf(doc, page)) return false;
  for (const [id, hash] of Object.entries(sheetPartsOf(doc, page))) {
    const was = drawn.sheets?.[id];
    if (was === undefined ? opts.complete : was !== hash) return false;
  }
  return true;
}

export function panelRedrawMeta(
  doc: ComicDoc,
  page: Page,
  parent: Pick<RenderState, 'parts' | 'specHash'>,
  panelIds: readonly string[],
  covers: boolean
): Pick<VersionMeta, 'parts' | 'specHash'> {
  if (!parent.parts) return { parts: undefined, specHash: parent.specHash };
  const now = partsOf(doc, page).panels ?? {};
  const panels = { ...(parent.parts.panels ?? {}) };
  if (covers) for (const id of panelIds) if (now[id]) panels[id] = now[id];
  const parts: VersionParts = { ...parent.parts, panels };
  // Someone new to the page drawn by this redraw: recorded with the sheet they were drawn from (only on a version that
  // keeps the page-wide record; an older one can't certify anyway).
  if (covers && parent.parts.page) {
    const today = sheetPartsOf(doc, page);
    const sheets = { ...(parent.parts.sheets ?? {}) };
    for (const p of page.panels) {
      if (!panelIds.includes(p.id)) continue;
      for (const id of p.castIds) if (sheets[id] === undefined && today[id] !== undefined) sheets[id] = today[id];
    }
    if (Object.keys(sheets).length) parts.sheets = sheets;
  }
  const current = staleReasons(doc, page, { parts }).length === 0 && pageFrameHeld(doc, page, parts, { complete: true });
  return { parts, specHash: current ? pageSpecHash(doc, page) : parent.specHash };
}

/**
 * The drawn page is out of date for something no panel redraw can draw: a version without parts (what changed can't be
 * told), a change beyond the panels (style, layout, in-art lines, format, a sheet drawn again, read from the page-wide
 * record), or the page's continuity, a place's look or a prop. False when the page is current or every change is a
 * panel's own (each panel's redraw draws it).
 *
 * A version drawn before the page-wide record (parts with panels but no `page`, every comic drawn before VIS-1) can't
 * certify what moved beyond its panels, but its panels' own changes are still theirs: while a panel has one, that is
 * the change, and each panel's redraw draws it (the page then keeps reading out of date: pageStaysStale). With no panel
 * change left, the page is out of date for something no panel names, so only the page can bring it up to date.
 */
export function pageWideStale(doc: ComicDoc, page: Page): boolean {
  if (!isPageStale(doc, page)) return false;
  const parts = page.render.parts;
  if (!parts) return true;
  const reasons = staleReasons(doc, page);
  if (reasons.some((r) => !r.panelId || !page.panels.some((p) => p.id === r.panelId))) return true;
  if (parts.page) return !pageFrameHeld(doc, page, parts);
  return reasons.length === 0;
}

/**
 * The page still reads out of date after its changed panels are redrawn (panelRedrawMeta keeps the parent's hash):
 * something beyond its panels changed (pageWideStale), or the drawing predates the page-wide record, so no panel redraw
 * can certify the rest of the page. Said before anyone spends on a panel.
 */
export function pageStaysStale(doc: ComicDoc, page: Page): boolean {
  if (!isPageStale(doc, page)) return false;
  return !page.render.parts?.page || pageWideStale(doc, page);
}

/** The drawing predates the page-wide record (parts without `page`): a panel redraw draws its change and certifies nothing else. */
export const drawnBeforePageRecord = (page: Pick<Page, 'render'>): boolean => !!page.render.parts && !page.render.parts.page;
