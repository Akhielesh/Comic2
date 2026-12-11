// Free light filters (VIS-2; docs/features/direct.md § Light filters). Pure.
//
// On a drawn page a Mood pick is saved to the plan (the panel then needs a redraw to show it). So the picture says it at
// once, for free, the same edit also lays a light filter over that panel: one shape overlay clipped to the panel, the
// mood's colour mixed in with its blend and opacity, named "Light: Night". It is an ordinary overlay (it prints like any
// effect) and it goes with the pick's one Undo. Auto takes it away. When a redraw that drew the mood lands (a panel fix
// that carried the mood pick, or any fresh drawing of the page), the server removes the filter in the same commit
// (lightLandedOps), so the light is never applied twice.
//
// The fills are a comic's own colour (content inside the page, never chrome), one recipe per vocabulary mood.

import { EDITOR_LIMITS } from '../limits.js';
import { isPageStale, newId, type ComicDoc, type LayerBlend, type Page, type PageLayer } from '../doc.js';
import type { DocOp } from '../ops.js';
import { effectsCanGoOn, panelBoxOf } from '../assets/effects.js';
import { moodOf, type MoodId } from './vocab.js';
import { partsStale } from '../anchors.js';

export interface LightRecipe {
  /** The light's colour (content colour on the art). */
  fill: string;
  blend: LayerBlend;
  /** 0..1. */
  opacity: number;
}

/** One filter per vocabulary light: warm lights screen, dark ones multiply, colour casts overlay. */
export const LIGHT_FILTERS: Readonly<Record<MoodId, LightRecipe>> = Object.freeze({
  daylight: { fill: '#FFF4D6', blend: 'screen', opacity: 0.18 },
  golden: { fill: '#F5A623', blend: 'overlay', opacity: 0.38 },
  sunrise: { fill: '#F7A8B8', blend: 'overlay', opacity: 0.34 },
  blue_hour: { fill: '#3F5EA8', blend: 'multiply', opacity: 0.36 },
  night: { fill: '#1B2550', blend: 'multiply', opacity: 0.55 },
  moonlight: { fill: '#9FB7E0', blend: 'multiply', opacity: 0.4 },
  lamplight: { fill: '#FFB347', blend: 'overlay', opacity: 0.4 },
  neon: { fill: '#D23CF0', blend: 'overlay', opacity: 0.36 },
  storm: { fill: '#4A5560', blend: 'multiply', opacity: 0.45 },
  fog: { fill: '#E6E8EA', blend: 'screen', opacity: 0.42 },
  spooky: { fill: '#3D6B4F', blend: 'multiply', opacity: 0.45 },
  backlit: { fill: '#FFE9B0', blend: 'screen', opacity: 0.32 }
});

/** Every light filter's name starts with this (the overlay list and the tray read it). */
export const LIGHT_PREFIX = 'Light: ';

/** A light filter overlay (a shape the Mood tab laid, by its name). */
export const isLightLayer = (layer: Pick<PageLayer, 'kind' | 'name'>): boolean =>
  layer.kind === 'shape' && typeof layer.name === 'string' && layer.name.startsWith(LIGHT_PREFIX);

/** The light filters on a page; `panelId` narrows to one panel's. */
export const lightLayersOn = (page: Pick<Page, 'layers'>, panelId?: string): PageLayer[] =>
  (page.layers ?? []).filter((l) => isLightLayer(l) && (panelId === undefined || l.clip === panelId));

/** A page that takes light filters: drawn, with art its owner may see (effects' rule). */
export const lightFiltersCanGoOn = (page: Pick<Page, 'render' | 'panels'>): boolean => effectsCanGoOn(page);

/**
 * The ops that put these panels' light filter right for `mood` (null: no filter). One filter a panel: an existing one is
 * re-tinted in place (its id kept), extra ones are removed. Nothing on a page that takes no filters, and no new filter
 * past the page's overlay limit (the pick still saves; the redraw shows the light).
 */
export function lightFilterOps(doc: Pick<ComicDoc, 'format'>, page: Page, panelIds: readonly string[], mood: MoodId | null): DocOp[] {
  if (!lightFiltersCanGoOn(page)) return [];
  const entry = mood ? moodOf(mood) : undefined;
  const recipe = mood ? LIGHT_FILTERS[mood] : undefined;
  const ops: DocOp[] = [];
  let count = (page.layers ?? []).length;
  for (const panelId of panelIds) {
    const existing = lightLayersOn(page, panelId);
    if (!entry || !recipe) {
      for (const l of existing) ops.push({ op: 'layer', pageId: page.id, id: l.id, patch: null });
      continue;
    }
    const box = panelBoxOf(doc, page, panelId);
    if (!box) continue;
    const patch: Partial<PageLayer> = {
      kind: 'shape',
      name: `${LIGHT_PREFIX}${entry.label}`,
      box,
      clip: panelId,
      shape: { type: 'rect', fill: recipe.fill },
      blend: recipe.blend,
      opacity: recipe.opacity
    };
    const [keep, ...extra] = existing;
    for (const l of extra) ops.push({ op: 'layer', pageId: page.id, id: l.id, patch: null });
    if (keep) {
      ops.push({ op: 'layer', pageId: page.id, id: keep.id, patch });
      continue;
    }
    if (count >= EDITOR_LIMITS.layersPerPage) continue;
    count += 1;
    ops.push({ op: 'layer', pageId: page.id, id: newId('ly'), patch });
  }
  return ops;
}

/**
 * What a landed drawing takes away: a fresh drawing of the page drew every panel's light (`panelIds` absent), a panel
 * redraw that carried a mood pick drew that panel's. Server-side, in the landing commit.
 */
export function lightLandedOps(page: Pick<Page, 'id' | 'layers'>, panelIds?: readonly string[]): DocOp[] {
  return lightLayersOn(page)
    .filter((l) => !panelIds || (l.clip !== undefined && panelIds.includes(l.clip)))
    .map((l): DocOp => ({ op: 'layer', pageId: page.id, id: l.id, patch: null }));
}

/**
 * The Redraw tray has something to say about this page (cheap, so the board and the editor load the tray's chunk only
 * then): its drawing is out of date (parts or spec hash), or its newest take is a directed one (the Change card).
 */
export const trayMayShow = (doc: ComicDoc, page: Page): boolean =>
  !!page.render.asset?.path && (partsStale(doc, page) || isPageStale(doc, page) || (!!page.render.change?.panelIds?.length && !!page.render.parentPath));
