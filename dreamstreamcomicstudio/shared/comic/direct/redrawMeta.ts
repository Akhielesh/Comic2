// What a one-panel redraw makes current (VIS-1; docs/features/direct.md § Up to date after a redraw). Pure.
//
// A page version records what it was drawn from (VersionMeta.parts, per panel) and the page's spec hash. When one panel
// is drawn again into a copy of the page, only that panel changed: the new version keeps the parent's parts with ONLY
// the redrawn panels' entries replaced by their current fingerprints, so every other panel keeps its own reasons
// ("Panel 3: the mood" stays after panel 2 is redrawn). The new version takes the page's current spec hash only when
// the parent had parts and nothing is left out of date after that merge; otherwise it keeps the parent's hash, so the
// page stays out of date with exactly the remaining reasons. A parent drawn before parts existed has no parts, and one
// panel never certifies the others: the version keeps the parent's hash and records no parts.
//
// `covers` says whether the redraw drew the panel's plan (a redraw from the Panel sheet, which sends the plan's changes
// as its words and names them as picks). A fix that only repairs the drawing ("Fix the hands") does not draw what
// changed in the plan: the panel keeps the parent's entry, and with it its reasons.

import { pageSpecHash, type ComicDoc, type Page, type RenderState, type VersionMeta } from '../doc.js';
import { partsOf } from '../parts.js';
import { staleReasons } from '../anchors.js';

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
  const current = staleReasons(doc, page, { parts }).length === 0;
  return { parts, specHash: current ? pageSpecHash(doc, page) : parent.specHash };
}
