// The Effects drawer's view model (fn-effects; docs/features/pro-edit.md § Effects for everyone). Pure: what the drawer
// shows for a page and a place on it, and the ops a tap sends (through shared/comic/assets/effects.ts, the one catalogue
// the Director's free tools read too). Every edit here is free software: no price, no spend, no redraw.

import { applyOps } from '../../../../shared/comic/ops';
import type { Box, ComicDoc, Page, PageLayer } from '../../../../shared/comic/doc';
import {
  EFFECT_GROUPS,
  EFFECT_TILES,
  SOUND_WORDS,
  effectNameOf,
  effectTileOps,
  effectsCanGoOn,
  effectsOn,
  panelBoxOf,
  soundWordBlocked,
  type EffectTile,
  type EffectTileGroup,
  type SoundWord
} from '../../../../shared/comic/assets/effects';
import { canServeToOwner } from '../../../../shared/comic/safety';

/**
 * Why effects can't go on this page, in words, or undefined when they can (effectsCanGoOn: the one rule the Effects button
 * and the Director's tools follow). Every host of the picker shows it in place of the tiles: the drawer, and the Pro
 * workspace's Assets panel, which is open on any page.
 */
export const effectsPageNote = (page: Page): string | undefined => {
  if (effectsCanGoOn(page)) return undefined;
  const r = page.render;
  if (r.status === 'queued' || r.status === 'rendering') return 'This page is being drawn. Effects go on once it’s done.';
  if (r.status === 'ready' && r.asset?.path && !canServeToOwner(r.asset)) return 'The safety check is holding this page’s art back, so effects can’t go on it.';
  if (r.status === 'stale' && r.asset?.path) return 'This page’s drawing is out of date. Effects go on once it’s drawn again.';
  if (!page.panels.length) return 'Effects go in panels, and this page has none yet.';
  return 'Effects go over a drawn page. Draw this page first.';
};

/** Where an effect goes: a panel by id, or the whole page. */
export type EffectWhere = { panelId: string } | 'page';

/** The id a preview's effect wears (never sent anywhere). */
export const PREVIEW_LAYER_ID = 'ly_preview';

/** The panel the drawer starts on: the one asked for, else the selected balloon's, else panel 1. */
export const startPanelOf = (page: Page, opts: { panelId?: string; lineIds?: readonly string[] } = {}): string | undefined => {
  if (opts.panelId && page.panels.some((p) => p.id === opts.panelId)) return opts.panelId;
  const line = opts.lineIds?.[0];
  const holder = line ? page.panels.find((p) => p.lines.some((l) => l.id === line)) : undefined;
  return holder?.id ?? page.panels[0]?.id;
};

export const whereKey = (where: EffectWhere): string => (where === 'page' ? 'page' : where.panelId);
export const whereWords = (page: Page, where: EffectWhere): string =>
  where === 'page' ? 'the page' : `panel ${page.panels.find((p) => p.id === where.panelId)?.n ?? ''}`.trim();

/** The page area a place covers (a panel's box, or the whole page). */
export const areaOf = (doc: Pick<ComicDoc, 'format'>, page: Page, where: EffectWhere): Box =>
  (where !== 'page' && panelBoxOf(doc, page, where.panelId)) || { x: 0, y: 0, w: 1, h: 1 };

export interface EffectsGroupView {
  id: EffectTileGroup | 'sound';
  name: string;
  tiles: readonly EffectTile[];
}

/** The drawer's rows, in order. */
export const effectGroupsView = (): EffectsGroupView[] =>
  EFFECT_GROUPS.map((g) => ({ id: g.id, name: g.name, tiles: EFFECT_TILES.filter((t) => t.group === g.id) }));

/** The doc as it would look with this tile placed (the tile's preview; nothing is sent). Null when it can't be placed. */
export const previewDocFor = (doc: ComicDoc, page: Page, tileId: string, where: EffectWhere): ComicDoc | null => {
  const r = effectTileOps(doc, page, tileId, where, { id: PREVIEW_LAYER_ID });
  return r.ok ? applyOps(doc, r.ops) : null;
};

export interface PlacedEffect {
  layer: PageLayer;
  name: string;
}

/** The effects on a place, by name, in stacking order. */
export const effectsHere = (page: Page, where: EffectWhere): PlacedEffect[] =>
  effectsOn(page, where === 'page' ? null : where.panelId).map((layer) => ({ layer, name: effectNameOf(layer) }));

/** Why sound words are off here, or undefined: painted-in lettering, or a translated edition (lines start in the original). */
export const soundWordsBlocked = (doc: ComicDoc, editionLang?: string, sourceName?: string): string | undefined =>
  soundWordBlocked(doc) ?? (editionLang ? `New sound words start in the original${sourceName ? ` (${sourceName})` : ''}. Switch to it to add one.` : undefined);

export const SOUND_TILES: readonly SoundWord[] = SOUND_WORDS;
