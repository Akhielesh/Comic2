// What a one-panel redraw makes current (VIS-1; docs/features/direct.md § Up to date after a redraw). Pure.
//
// A page version records what it was drawn from (VersionMeta.parts, per panel) and the page's spec hash. When one panel
// is drawn again into a copy of the page, only that panel changed: the new version keeps the parent's parts with ONLY
// the redrawn panels' entries replaced by their current fingerprints, so every other panel keeps its own reasons
// ("Panel 3: the mood" stays after panel 2 is redrawn). The new version takes the page's current spec hash only when
// every difference between the parent's drawing and today's plan is one the redraw drew:
//   - the parent had parts and nothing is left out of date after that merge (staleReasons), and
//   - nothing the spec hash reads beyond the panels moved since the parent was drawn (VersionParts.page: the panel
//     order, layout, in-art lines, style, format and drawn look; VersionParts.sheets: each cast member's sheet). A cast
//     member new to the page counts as drawn only when they appear in the redrawn panels alone.
// Otherwise it keeps the parent's hash, so the page stays out of date (a style change, a balloon in an in-art lettered
// comic, a cast sheet drawn again). The page-wide fingerprint carries over from the parent unchanged: the panel redraw
// drew none of it. A parent drawn before parts existed has no parts, and one panel never certifies the others: the
// version keeps the parent's hash and records no parts. A parent drawn before the page-wide fingerprint was recorded
// keeps its hash too (what moved beyond the panels can't be known).
//
// `covers` says whether the redraw drew the panel's plan (a redraw from the Panel sheet, which sends the plan's changes
// as its words and names them as picks). A fix that only repairs the drawing ("Fix the hands") does not draw what
// changed in the plan: the panel keeps the parent's entry, and with it its reasons.

import { pageSpecHash, type ComicDoc, type Page, type RenderState, type VersionMeta, type VersionParts } from '../doc.js';
import { pagePartOf, partsOf, sheetPartsOf } from '../parts.js';
import { staleReasons } from '../anchors.js';

/** Nothing the page's spec hash reads beyond its panels' parts moved since `parent` was drawn (see above). */
export function pageFrameHeld(doc: ComicDoc, page: Page, parent: VersionParts, redrawn: ReadonlySet<string>): boolean {
  if (!parent.page || parent.page !== pagePartOf(doc, page)) return false;
  for (const [id, hash] of Object.entries(sheetPartsOf(doc, page))) {
    const was = parent.sheets?.[id];
    if (was === hash) continue;
    // Drawn from another sheet since.
    if (was !== undefined) return false;
    // New on the page (or not recorded): only a redrawn panel may hold them, which drew them from today's sheet.
    if (page.panels.some((p) => !redrawn.has(p.id) && p.castIds.includes(id))) return false;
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
  const parts = { ...parent.parts, panels };
  const current =
    staleReasons(doc, page, { parts }).length === 0 && pageFrameHeld(doc, page, parent.parts, new Set(covers ? panelIds : []));
  return { parts, specHash: current ? pageSpecHash(doc, page) : parent.specHash };
}
