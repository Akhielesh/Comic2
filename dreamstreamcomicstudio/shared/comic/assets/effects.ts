// Effects and sound words for everyone (fn-effects; docs/features/pro-edit.md § Effects for everyone). The tiles of the
// Effects drawer and the Director's free effects tools read this one catalogue, so a tap and a sentence ("make it rain on
// page 3") write the same ops:
//   - an effect tile → one `layer` op: kind 'effect', the tile's generator (fx/registry.ts schemas) with the parameters
//     it changes, a box in the panel, `clip` = that panel (kept in it, following its frame), the tile's name;
//   - a sound word → a `line` (kind 'sfx', the word, one of the base SFX faces) and its pinned `balloon` in the panel.
// Free software edits only: nothing here spends, redraws or changes a page's spec hash (overlays are never hashed;
// sound words are refused where lettering is painted into the art, the one case lettering is hashed).
//
// Metadata only: no drawing code (fx/generators.ts stays lazy), so the server's tools and the editor's first load can
// read it. Not re-exported from assets/index.ts (doc.ts imports that barrel; this file imports doc.ts).

import { knownLayersOf, newId, type Balloon, type Box, type ComicDoc, type Line, type Page, type PageLayer } from '../doc.js';
import type { DocOp } from '../ops.js';
import { DOC_LIMITS, EDITOR_LIMITS, FX_LIMITS } from '../limits.js';
import { panelBoxesFor } from '../pageGeometry.js';
import { fxDefaultsOf, latestFxGenerator } from '../fx/registry.js';
import { fxName } from '../fx/names.js';
import type { FxParamValue, LayerFx } from '../fx/types.js';
import { sfxStylePatch } from '../lettering/sfxCatalog.js';
import { SFX_EFFECTS, type SfxEffect } from '../lettering/style.js';
import { IN_ART_LETTERING_NOTE } from '../pro/types.js';
import { canServeToOwner } from '../safety.js';

// ── The tiles ────────────────────────────────────────────────────────────────

export type EffectTileGroup = 'weather' | 'action' | 'feelings' | 'border';
/** Where a tile sits in its panel: over all of it, a box in its middle, or a mark near its top. */
export type EffectPlace = 'fill' | 'centre' | 'mark';

export interface EffectTile {
  id: string;
  /** Plain words: "Rain", "Speed lines" ("Add rain"). */
  name: string;
  group: EffectTileGroup;
  /** A registered generator id (fx/registry.ts); a new effect takes its newest version. */
  gen: string;
  seed: number;
  /** Only the parameters the tile changes (each inside the schema); the rest draw at their defaults. */
  params: Readonly<Record<string, FxParamValue>>;
  place: EffectPlace;
  /** Words people say for it (the Director's tool reads the id; the drawer's search and hint read these). */
  words: readonly string[];
}

export const EFFECT_GROUPS: readonly { id: EffectTileGroup; name: string }[] = Object.freeze([
  { id: 'weather', name: 'Weather' },
  { id: 'action', name: 'Action' },
  { id: 'feelings', name: 'Feelings' },
  { id: 'border', name: 'Border' }
]);

const tile = (id: string, name: string, group: EffectTileGroup, gen: string, seed: number, place: EffectPlace, words: readonly string[], params: Record<string, FxParamValue> = {}): EffectTile =>
  Object.freeze({ id, name, group, gen, seed, place, words: Object.freeze([...words]), params: Object.freeze({ ...params }) });

/** The 12 effect tiles, in drawer order. */
export const EFFECT_TILES: readonly EffectTile[] = Object.freeze([
  tile('rain', 'Rain', 'weather', 'rain', 401, 'fill', ['rain', 'raining', 'rainy', 'raindrops', 'storm', 'drizzle', 'downpour']),
  tile('snow', 'Snow', 'weather', 'snow', 402, 'fill', ['snow', 'snowing', 'snowy', 'snowflakes', 'snowfall', 'blizzard', 'winter']),
  tile('petals', 'Petals', 'weather', 'petals', 403, 'fill', ['petals', 'blossom', 'blossoms', 'sakura', 'cherry blossom', 'flowers falling']),
  tile('sparkles', 'Sparkles', 'weather', 'sparkle', 405, 'fill', ['sparkles', 'sparkle', 'sparkly', 'sparkling', 'glitter', 'magic', 'twinkle', 'twinkling', 'shine']),
  tile('speed-lines', 'Speed lines', 'action', 'speed-lines', 101, 'fill', ['speed lines', 'motion lines', 'speed', 'fast', 'zoom', 'rush']),
  tile('focus-lines', 'Focus lines', 'action', 'focus-lines', 105, 'fill', ['focus lines', 'action lines', 'focus', 'dramatic', 'shock', 'reveal']),
  tile('burst', 'Burst', 'action', 'burst', 201, 'centre', ['burst', 'starburst', 'pow', 'bang', 'impact'], { points: 14, inner: 0.58, jitter: 0.2 }),
  tile('shock-rings', 'Shock rings', 'action', 'shock-rings', 208, 'fill', ['shock rings', 'shockwave', 'shock wave', 'ripples', 'ring'], { rings: 3, wobble: 0.35 }),
  tile('sweat', 'Sweat', 'feelings', 'emanata', 301, 'mark', ['sweat', 'sweating', 'sweaty', 'sweat drops', 'nervous', 'worried'], { symbol: 'sweat', count: 3, arrange: 'arc', fill: '#8ecae6' }),
  tile('hearts', 'Hearts', 'feelings', 'emanata', 305, 'mark', ['hearts', 'heart', 'love', 'in love', 'crush'], { symbol: 'heart', count: 5, arrange: 'rise', fill: '#e63946', size: 0.2 }),
  tile('anger', 'Anger marks', 'feelings', 'emanata', 304, 'mark', ['anger marks', 'anger mark', 'anger', 'angry', 'cross', 'furious', 'vein'], { symbol: 'anger', count: 2, arrange: 'scatter', size: 0.34, color: '#d62828' }),
  tile('torn-paper', 'Torn paper', 'border', 'frame-border', 509, 'fill', ['torn paper', 'torn edge', 'torn', 'ripped', 'paper edge', 'collage'], { style: 'torn', weight: 0.03, inset: 0, roughness: 0.7, color: '#f4ecd8' })
]);

/** The tile with this id, or undefined. */
export const effectTileOf = (id: unknown): EffectTile | undefined => (typeof id === 'string' ? EFFECT_TILES.find((t) => t.id === id) : undefined);

/** The parameters that tell tiles of one generator apart (emanata's mark, a border's style). */
const MATCH_KEYS: Readonly<Record<string, readonly string[]>> = Object.freeze({ emanata: ['symbol'], 'frame-border': ['style'] });

/** The tile a stored effect overlay came from (its generator and, where one generator serves several, its mark), or undefined. */
export const tileOfLayer = (layer: Pick<PageLayer, 'kind' | 'fx'> | undefined): EffectTile | undefined => {
  if (!layer || layer.kind !== 'effect' || !layer.fx) return undefined;
  const fx = layer.fx;
  const generator = latestFxGenerator(fx.gen);
  const defaults = generator ? fxDefaultsOf(generator) : {};
  return EFFECT_TILES.find((t) => t.gen === fx.gen && (MATCH_KEYS[t.gen] ?? []).every((k) => (fx.params?.[k] ?? defaults[k]) === (t.params[k] ?? defaults[k])));
};

/** An effect overlay's name for people: its tile's, else its generator's ("Bokeh lights"), else its stored name. */
export const effectNameOf = (layer: PageLayer): string => tileOfLayer(layer)?.name ?? (layer.fx ? fxName(layer.fx) : layer.name || 'Effect');

/** The tile's effect at its generator's newest version (undefined when this build lacks the generator). */
export const effectFxOf = (t: EffectTile, seed: number = t.seed): LayerFx | undefined => {
  const generator = latestFxGenerator(t.gen);
  if (!generator) return undefined;
  return { gen: t.gen, v: generator.v, seed: seed | 0, params: { ...t.params } };
};

// ── Where things go ──────────────────────────────────────────────────────────

const r4 = (n: number) => Math.round(n * 10000) / 10000;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const WHOLE_PAGE: Box = { x: 0, y: 0, w: 1, h: 1 };

/** The box of a page's panel as every renderer clips to it (panelBoxesFor: frames, measured boxes, the estimate). */
export const panelBoxOf = (doc: Pick<ComicDoc, 'format'>, page: Page, panelId: string): Box | undefined => {
  const i = page.panels.findIndex((p) => p.id === panelId);
  if (i < 0) return undefined;
  const b = panelBoxesFor(doc, page)[i];
  return b && [b.x, b.y, b.w, b.h].every(Number.isFinite) && b.w > 0 && b.h > 0 ? b : undefined;
};

const inPage = (b: Box): Box => {
  const w = r4(clamp(b.w, 0.02, 1));
  const h = r4(clamp(b.h, 0.02, 1));
  return { x: r4(clamp(b.x, 0, 1 - w)), y: r4(clamp(b.y, 0, 1 - h)), w, h };
};

/** Where a tile sits in an area of the page (a panel's box, or the whole page). */
export const effectBoxIn = (area: Box, place: EffectPlace): Box => {
  if (place === 'fill') return inPage(area);
  const k = place === 'centre' ? 0.62 : 0.42;
  const w = area.w * k;
  const h = area.h * k;
  const y = place === 'centre' ? area.y + (area.h - h) / 2 : area.y + area.h * 0.06;
  return inPage({ x: area.x + (area.w - w) / 2, y, w, h });
};

// ── Effects on a page ────────────────────────────────────────────────────────

/** A page effects can go on: drawn, with art its owner may see, and panels to keep them in. The Effects button and the
 *  Director's tools both ask this (an undrawn or held-back page is named and left alone). */
export const effectsCanGoOn = (page: Pick<Page, 'render' | 'panels'> | null | undefined): boolean =>
  !!page && page.render.status === 'ready' && !!page.render.asset?.path && canServeToOwner(page.render.asset) && page.panels.length > 0;

/** The effect overlays on a page; `panelId` narrows to one panel's (null: the ones kept to no panel). */
export const effectsOn = (page: Pick<Page, 'layers'>, panelId?: string | null): PageLayer[] =>
  knownLayersOf(page).filter((l) => l.kind === 'effect' && (panelId === undefined || (panelId === null ? !l.clip : l.clip === panelId)));

/** The ops that remove these effect overlays (free; Undo puts each back exactly). */
export const removeEffectOps = (page: Pick<Page, 'id' | 'layers'>, ids: readonly string[]): DocOp[] =>
  effectsOn(page)
    .filter((l) => ids.includes(l.id))
    .map((l): DocOp => ({ op: 'layer', pageId: page.id, id: l.id, patch: null }));

/** A tile or sound word placed (its ops, Undo label and new id), or refused in words. `reason` reads on both (undefined when placed). */
export type EffectEdit = { ok: true; ops: DocOp[]; label: string; id: string; reason?: undefined } | { ok: false; reason: string };

/** Lower-cased first letter ("Add speed lines"). */
const lowerFirst = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);
export const effectsLimitReason = (): string => `A page holds up to ${FX_LIMITS.effectsPerPage} effects — remove one first.`;

/**
 * Place a tile on a page: in a panel (kept in it) or over the whole page. One `layer` op. The same tile again in the
 * same place takes another seed, so two rains are never the same drops. Refused, in words, for an unknown tile or
 * panel and past the page's limits.
 */
export const effectTileOps = (
  doc: Pick<ComicDoc, 'format'>,
  page: Page,
  tileId: string,
  where: { panelId: string } | 'page',
  opts: { id?: string; seed?: number } = {}
): EffectEdit => {
  const t = effectTileOf(tileId);
  if (!t) return { ok: false, reason: "That effect isn't one of the studio's effects." };
  const fx0 = effectFxOf(t);
  if (!fx0) return { ok: false, reason: "That effect isn't available in this version of the studio." };
  const panel = where === 'page' ? undefined : page.panels.find((p) => p.id === where.panelId);
  if (where !== 'page' && !panel) return { ok: false, reason: 'That panel is no longer on the page.' };
  const area = panel ? panelBoxOf(doc, page, panel.id) : WHOLE_PAGE;
  if (!area) return { ok: false, reason: `Panel ${panel?.n} has no place on the page yet.` };
  if (effectsOn(page).length >= FX_LIMITS.effectsPerPage) return { ok: false, reason: effectsLimitReason() };
  if ((page.layers ?? []).length >= EDITOR_LIMITS.layersPerPage) return { ok: false, reason: `A page can have up to ${EDITOR_LIMITS.layersPerPage} overlays — remove one first.` };
  const twins = effectsOn(page, panel ? panel.id : null).filter((l) => tileOfLayer(l)?.id === t.id).length;
  const seed = typeof opts.seed === 'number' && Number.isInteger(opts.seed) ? opts.seed | 0 : (t.seed + twins * 7919) | 0;
  const id = opts.id ?? newId('ly');
  const fx = { ...fx0, seed };
  const patch: Partial<PageLayer> = { kind: 'effect', name: t.name, box: effectBoxIn(area, t.place), fx, ...(panel ? { clip: panel.id } : {}) };
  return { ok: true, ops: [{ op: 'layer', pageId: page.id, id, patch }], label: `Add ${lowerFirst(t.name)}`, id };
};

// ── Sound words ──────────────────────────────────────────────────────────────

export interface SoundWord {
  id: string;
  text: string;
  /** The base SFX face it starts in (the SfxStylePicker's faces). */
  face: SfxEffect;
}

/** BOOM, WHOOSH and KRAK, then "Your own". */
export const SOUND_WORDS: readonly SoundWord[] = Object.freeze([
  { id: 'boom', text: 'BOOM!', face: 'filled_stroke' },
  { id: 'whoosh', text: 'WHOOSH', face: 'skewed' },
  { id: 'krak', text: 'KRAK!', face: 'shadow' }
]);
/** The longest sound word a tile or the Director writes. */
export const SOUND_WORD_MAX = 24;
/** The faces a sound word may take here: the base SFX faces every comic draws. */
export const SOUND_FACES: readonly SfxEffect[] = SFX_EFFECTS;
export const isSoundFace = (v: unknown): v is SfxEffect => typeof v === 'string' && (SOUND_FACES as readonly string[]).includes(v);

/** A sound word as typed: spaces folded, at most SOUND_WORD_MAX characters; '' when nothing is left. */
export const soundWordText = (raw: unknown): string => (typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, SOUND_WORD_MAX).trim() : '');

/** Why a page can't take a sound word right now, or undefined. */
export const soundWordBlocked = (doc: Pick<ComicDoc, 'format'>): string | undefined => (doc.format.lettering === 'in_art' ? IN_ART_LETTERING_NOTE : undefined);

/**
 * A sound word in a panel: a `line` of kind 'sfx' in the face asked for and its pinned `balloon` in the panel's upper
 * middle (the person moves it like any balloon). Free. Refused where the lettering is painted into the art (it would
 * put the drawn page out of date), for an empty word, and in a full panel.
 */
export const soundWordOps = (doc: Pick<ComicDoc, 'format'>, page: Page, panelId: string, word: string, face: SfxEffect = 'filled_stroke', opts: { id?: string } = {}): EffectEdit => {
  const blocked = soundWordBlocked(doc);
  if (blocked) return { ok: false, reason: blocked };
  const text = soundWordText(word);
  if (!text) return { ok: false, reason: 'Type the sound first.' };
  const panel = page.panels.find((p) => p.id === panelId);
  if (!panel) return { ok: false, reason: 'That panel is no longer on the page.' };
  if (panel.lines.length >= DOC_LIMITS.linesPerPanel) return { ok: false, reason: `Panel ${panel.n} already holds ${DOC_LIMITS.linesPerPanel} lines — remove one first.` };
  const area = panelBoxOf(doc, page, panel.id) ?? WHOLE_PAGE;
  const look = isSoundFace(face) ? face : 'filled_stroke';
  const w = r4(clamp(0.08 + 0.022 * text.length, 0.14, Math.max(0.14, Math.min(0.5, area.w * 0.9))));
  const x = r4(clamp(area.x + (area.w - w) / 2, 0.02, Math.max(0.02, 0.98 - w)));
  const y = r4(clamp(area.y + area.h * 0.2, 0.02, 0.9));
  const id = opts.id ?? newId('l');
  const line: Partial<Line> = { kind: 'sfx', text, style: sfxStylePatch(look, {}) };
  const balloon: Partial<Balloon> = { x, y, w, pinned: true };
  return {
    ok: true,
    ops: [
      { op: 'line', pageId: page.id, panelId: panel.id, id, patch: line },
      { op: 'balloon', pageId: page.id, lineId: id, patch: balloon }
    ],
    label: `Add “${text}”`,
    id
  };
};

// ── Words ────────────────────────────────────────────────────────────────────

/** The sound itself, as people type it ("add a POW", "a CRASH in panel 3"). Never plural-tolerant: "bangs" is hair. */
const ONOMATOPOEIA: readonly string[] = [
  'boom', 'kaboom', 'kapow', 'pow', 'bam', 'blam', 'bang', 'crash', 'smash', 'splat', 'zap', 'wham', 'whack',
  'thwack', 'thud', 'bonk', 'crack', 'krak', 'whoosh', 'swoosh', 'zing', 'vroom'
];
/** "Splash" is a page to most people ("add a splash", "make it a splash page"): it is an effect only beside water, or named
 *  as a sound, a word or a sticker (composition/hint.ts reads the page). */
const SPLASH_NEAR = '(?:water|puddles?|sea|ocean|waves?|river|pond|lake|pool|sounds?|words?|stickers?|sfx|letters|noise)';
const SPLASH_EFFECT = `splash(?:es)?\\b(?! ?(?:pages?|panels?|spreads?))[^.?\\n]{0,24}?\\b${SPLASH_NEAR}|${SPLASH_NEAR}\\b[^.?\\n]{0,24}?\\bsplash(?:es)?(?! ?(?:pages?|panels?|spreads?))`;
/** Words for effects that no tile carries ("an effect", "sound words", "ripped edges"). */
const HINT_EXTRA: readonly string[] = ['effect', 'sound effect', 'sound word', 'sfx', 'onomatopoeia', 'angry mark', 'ripped edge'];
/** Tile words too everyday to offer the effects tools alone ("make it more dramatic", "she's in love", "ripped jeans");
 *  the tools still read them once offered (effectTileByWords). */
const HINT_SKIPS: ReadonlySet<string> = new Set([
  'magic', 'shine', 'fast', 'zoom', 'rush', 'speed', 'focus', 'dramatic', 'shock', 'reveal', 'impact', 'ring', 'nervous',
  'worried', 'love', 'in love', 'crush', 'anger', 'angry', 'cross', 'furious', 'vein', 'winter', 'torn', 'ripped', 'collage',
  'splash'
]);
const escapeRe = (w: string): string => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A word and its plural, with or without its space ("heart" → hearts; "speed lines" → speed line, speedlines, speed-lines). */
const hintAlt = (w: string): string => `${escapeRe(w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w).replace(/ /g, '[ -]?')}(?:e?s)?`;

/**
 * A turn about effects or sound words ("make it rain on page 3", "put a heart over Maya", "add a POW in panel 2"): the
 * Director's effects group is offered on it (with a drawn page), and GROUP_HINTS.effects reads the same expression. One
 * source: every tile's name, id and words (less the everyday ones in HINT_SKIPS), plural-tolerant, and the sounds as
 * typed (a tile word that is a sound, "pow" or "bang", reads as the sound).
 */
export const EFFECT_HINT_RE = new RegExp(
  `\\b(?:${[
    ...new Set([...HINT_EXTRA, ...EFFECT_TILES.flatMap((t) => [t.name.toLowerCase(), t.id.replace(/-/g, ' '), ...t.words])].filter((w) => !HINT_SKIPS.has(w) && !ONOMATOPOEIA.includes(w)).map(hintAlt)),
    ...ONOMATOPOEIA.map(escapeRe)
  ]
    .sort((a, b) => b.length - a.length)
    .join('|')}|${SPLASH_EFFECT})\\b`,
  'i'
);

/** The tile a phrase names ("rainy" → Rain, "speed lines" → Speed lines), or undefined. */
export const effectTileByWords = (words: string): EffectTile | undefined => {
  const text = ` ${String(words || '').toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ')} `;
  let best: { t: EffectTile; len: number } | undefined;
  for (const t of EFFECT_TILES) {
    for (const w of [t.name.toLowerCase(), t.id.replace(/-/g, ' '), ...t.words]) {
      if (text.includes(` ${w} `) && (!best || w.length > best.len)) best = { t, len: w.length };
    }
  }
  return best?.t;
};
