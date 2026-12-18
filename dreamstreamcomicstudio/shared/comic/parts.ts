// Staleness parts (Ship 2, K2a; pro plan §5.2): what a page version was drawn from, part by part. Pure.
//
// pageSpecHash says THAT a drawing is out of date; parts say WHAT changed ("Panel 2: who's in it"), so the redraw tray
// can name it and offer the smallest paid scope. The server stamps partsOf(doc, page) on a new page version
// (VersionMeta.parts, K2b); B4's partsStale / staleReasons compare it with partsOf of the live doc. Every value is a
// six-hex fingerprint of a stable serialisation (key order never matters). Renders without parts never become stale
// from consistency features (I8), and nothing here enters a spec hash (I1).

import { findPlace, hashString, pageFrameOf, scenesOf, stableStringify, type ComicDoc, type Page, type Panel, type PanelParts, type VersionParts } from './doc.js';
import { CONSISTENCY_LIMITS } from './limits.js';
import { pageContextHash } from './continuity.js';

/** Six-hex fingerprint of a value (stableStringify, so key order never matters). */
export const partHash = (value: unknown): string => hashString(stableStringify(value ?? null)).slice(0, 6);

/** A panel's parts: cast (ids, looks, groups), action, place (id and look), shot (size, shot, angle), mood, and its
 *  direction when it has one (the writer/user/derived marker is provenance, not content). */
export const panelPartsOf = (doc: Pick<ComicDoc, 'cast' | 'places'>, panel: Panel): PanelParts => {
  const cast = [...panel.castIds]
    .sort()
    .map((id) => {
      const c = doc.cast.find((x) => x.id === id);
      return c ? [id, c.look, c.kind ?? 'person', c.count ?? 1] : [id];
    });
  const place = panel.placeId ? [panel.placeId, findPlace(doc as ComicDoc, panel.placeId)?.look ?? ''] : [];
  const out: PanelParts = {
    c: partHash(cast),
    a: partHash(panel.action || ''),
    p: partHash(place),
    s: partHash([panel.size, panel.shot, panel.angle ?? '']),
    m: partHash(panel.mood ?? '')
  };
  if (panel.direction) {
    const { by: _by, ...direction } = panel.direction;
    // VIS-4: a person shown with a pose figure or drawing has their stance in `o` (staleReasons: "how Maya stands");
    // `d` keeps the rest. A panel without one hashes exactly as before.
    const posed = Object.entries(direction.cast ?? {}).filter(([, one]) => !!one.poseGuide);
    if (posed.length) {
      const cast: Record<string, unknown> = { ...direction.cast };
      const o: Record<string, string> = {};
      for (const [id, one] of posed) {
        const { pose, poseGuide, ...rest } = one;
        o[id] = poseHashOf(pose, poseGuide);
        if (Object.keys(rest).length) cast[id] = rest;
        else delete cast[id];
      }
      const without = { ...direction, cast };
      if (!Object.keys(cast).length) delete (without as { cast?: unknown }).cast;
      // Nothing but stances: no `d`, as for a panel with no direction at all.
      if (Object.keys(without).length) out.d = partHash(without);
      out.o = o;
    } else {
      out.d = partHash(direction);
    }
  }
  return out;
};

/** One posed person's stance, fingerprinted: their pose words and their figure or drawing. */
export const poseHashOf = (pose: string | undefined, poseGuide: unknown): string => partHash([pose ?? '', poseGuide ?? null]);

/**
 * One posed person's stance as a drawing made WITHOUT their POSE GUIDE had it (VIS-4): only what its prompt carried, the
 * pose words (they say the facing too) and which drawing of theirs it was; never the figure's joints, which only the
 * POSE GUIDE image shows (COMIC_DRAW_GUIDES, admins first).
 */
export const poseSaidHashOf = (pose: string | undefined, poseGuide: { guide?: string } | undefined): string => partHash(['said', pose ?? '', poseGuide?.guide ?? null]);

/**
 * VIS-4: the posed people in `panel` whose stance a redraw would now draw differently from version `a` (the panel's
 * parts as drawn) to `b` (as it is). A version stamps each stance as it was sent (stancesAsDrawn): with its POSE GUIDE
 * (the full fingerprint) or from its words alone (poseSaidHashOf), so moving the figure without changing its words never
 * reads as out of date for a drawing that never saw the figure, and always does for one that did.
 */
export const changedStances = (panel: Pick<Panel, 'castIds' | 'direction'>, a: Pick<PanelParts, 'o'>, b: Pick<PanelParts, 'o'>): string[] => {
  const was = a.o ?? {};
  const now = b.o ?? {};
  const ids = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((id) => panel.castIds.includes(id) || id in was);
  return ids.filter((id) => {
    if (was[id] === now[id]) return false;
    if (was[id] === undefined || now[id] === undefined) return true;
    const one = panel.direction?.cast?.[id];
    return was[id] !== poseSaidHashOf(one?.pose, one?.poseGuide);
  });
};

/**
 * VIS-4: `parts` with the stances of `panelIds` as the drawing really had them: a posed person whose POSE GUIDE did not
 * go with it (guide pictures off for the account, or no slot left for it) was drawn from their words alone, so their
 * entry becomes poseSaidHashOf. `guided` holds `<panelId>:<castId>` for every POSE GUIDE the job sent. Entries the job
 * did not draw (other panels) are left as they are. Pure.
 */
export const stancesAsDrawn = (parts: VersionParts, page: Pick<Page, 'panels'>, panelIds: readonly string[], guided: ReadonlySet<string>): VersionParts => {
  if (!parts.panels) return parts;
  let panels: Record<string, PanelParts> | undefined;
  for (const panel of page.panels) {
    const own = parts.panels[panel.id];
    if (!own?.o || !panelIds.includes(panel.id)) continue;
    const o = { ...own.o };
    let changed = false;
    for (const id of Object.keys(o)) {
      if (guided.has(`${panel.id}:${id}`)) continue;
      const one = panel.direction?.cast?.[id];
      if (!one?.poseGuide) continue;
      const said = poseSaidHashOf(one.pose, one.poseGuide);
      if (o[id] !== said) {
        o[id] = said;
        changed = true;
      }
    }
    if (changed) (panels ??= { ...parts.panels })[panel.id] = { ...own, o };
  }
  return panels ? { ...parts, panels } : parts;
};

/**
 * The `d` a panel would have had with `castId` posed by `pose` words and no figure (VIS-4): how staleReasons tells "a
 * figure replaced the Pose tile's words" (only the stance changed) from a change to the rest of the direction.
 */
export const directionPartWithPose = (panel: Panel, castId: string, pose: string | undefined): string | undefined => {
  if (!panel.direction) return undefined;
  const { by: _by, ...direction } = panel.direction;
  const cast: Record<string, unknown> = {};
  for (const [id, one] of Object.entries(direction.cast ?? {})) {
    if (id === castId) {
      const { pose: _p, poseGuide: _g, ...rest } = one;
      const next = pose ? { ...rest, pose } : rest;
      if (Object.keys(next).length) cast[id] = next;
    } else if (one.poseGuide) {
      const { pose: _p, poseGuide: _g, ...rest } = one;
      if (Object.keys(rest).length) cast[id] = rest;
    } else cast[id] = one;
  }
  const without = { ...direction, cast };
  if (!Object.keys(cast).length) delete (without as { cast?: unknown }).cast;
  return Object.keys(without).length ? partHash(without) : undefined;
};

/** VersionParts.page: the page's spec inputs beyond its panels' parts (doc.ts pageFrameOf), fingerprinted. */
export const pagePartOf = (doc: ComicDoc, page: Page): string => partHash(pageFrameOf(doc, page).rest);

/** VersionParts.sheets: per cast member on the page, the sheet it is drawn from, fingerprinted (uncapped). */
export const sheetPartsOf = (doc: ComicDoc, page: Page): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [id, path] of Object.entries(pageFrameOf(doc, page).sheets).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) out[id] = partHash(path);
  return out;
};

/**
 * What `page` would be drawn from now: per panel (by id), the page's continuity (with its scene), the places its panels
 * use (by id) and the props its continuity names; for a whole doc also the page's inputs beyond its panels (`page`) and
 * the cast's sheets (`sheets`, VIS-1). Capped at CONSISTENCY_LIMITS.partsKeys keys (panels, sheets, places, props). Pure.
 */
export const partsOf = (
  doc: Pick<ComicDoc, 'cast' | 'places' | 'scenes'> & Partial<Pick<ComicDoc, 'pages' | 'style' | 'format'>>,
  page: Pick<Page, 'panels' | 'continuity'> & Partial<Pick<Page, 'id' | 'n' | 'layout'>>
): VersionParts => {
  let budget: number = CONSISTENCY_LIMITS.partsKeys;
  const out: VersionParts = {};
  if (doc.pages && page.id && page.n !== undefined) {
    const current = doc.pages.find((p) => p.id === page.id);
    if (current) {
      const contextDoc = { ...doc, pages: doc.pages.map((p) => p.id === page.id ? { ...p, ...page } : p) } as ComicDoc;
      out.context = pageContextHash(contextDoc, contextDoc.pages.find((p) => p.id === page.id)!);
    }
  }
  const panels: Record<string, PanelParts> = {};
  for (const panel of page.panels || []) {
    if (budget <= 0) break;
    panels[panel.id] = panelPartsOf(doc, panel);
    budget -= 1;
  }
  if (Object.keys(panels).length) out.panels = panels;
  // VIS-1: what the page's spec hash reads beyond the panels (a one-panel redraw makes the page current only when none
  // of it moved: direct/redrawMeta.ts). Only for a whole doc (its style and format), which every caller that stamps has.
  if (doc.style && doc.format) {
    out.page = pagePartOf(doc as ComicDoc, page as Page);
    const sheets: Record<string, string> = {};
    for (const [id, hash] of Object.entries(sheetPartsOf(doc as ComicDoc, page as Page))) {
      if (budget <= 0) break;
      sheets[id] = hash;
      budget -= 1;
    }
    if (Object.keys(sheets).length) out.sheets = sheets;
  }
  const continuity = page.continuity;
  if (continuity) {
    const { by: _by, ...content } = continuity;
    const scene = continuity.sceneId ? scenesOf(doc).find((s) => s.id === continuity.sceneId) : undefined;
    out.cont = partHash([content, scene ?? null]);
  }
  const places: Record<string, string> = {};
  for (const id of [...new Set((page.panels || []).map((p) => p.placeId).filter((id): id is string => !!id))].sort()) {
    if (budget <= 0) break;
    places[id] = partHash(findPlace(doc as ComicDoc, id)?.look ?? '');
    budget -= 1;
  }
  if (Object.keys(places).length) out.places = places;
  const props: Record<string, string> = {};
  for (const name of Object.keys(continuity?.props || {}).sort()) {
    if (budget <= 0) break;
    props[name] = partHash(continuity!.props![name]);
    budget -= 1;
  }
  if (Object.keys(props).length) out.props = props;
  return out;
};
