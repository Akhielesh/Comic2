// @vitest-environment node
// Effects for everyone (fn-effects; docs/features/pro-edit.md § Effects for everyone). With the real switches
// (FX_LAYERS_PATCHABLE on, PRO_EDIT_OPS_PATCHABLE off): every tile of the Effects drawer and every sound word is a free,
// client-patchable edit the server accepts as sent; blend and opacity are writable on any known overlay inside their
// limits; a page holds at most FX_LIMITS.effectsPerPage effects; library stickers stay refused; and each edit leaves the
// drawn page's spec hash (and so its "out of date" state) exactly as it was, through the op and its Undo.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { emptyRender, isPageStale, normalizeDoc, pageSpecHash, type ComicDoc, type PageLayer } from '../../../../shared/comic/doc.js';
import { FX_LIMITS } from '../../../../shared/comic/limits.js';
import { FX_LAYERS_PATCHABLE, PRO_EDIT_OPS_PATCHABLE, applyOps, type DocOp } from '../../../../shared/comic/ops.js';
import { inverseOps, isUndoable } from '../../../../shared/comic/undo.js';
import { fxGeneratorOf, latestFxGenerator } from '../../../../shared/comic/fx/registry.js';
import {
  EFFECT_GROUPS,
  EFFECT_HINT_RE,
  EFFECT_TILES,
  SOUND_FACES,
  SOUND_WORDS,
  effectBoxIn,
  effectFxOf,
  effectNameOf,
  effectTileByWords,
  effectTileOps,
  effectsOn,
  panelBoxOf,
  removeEffectOps,
  soundWordOps,
  tileOfLayer
} from '../../../../shared/comic/assets/effects.js';
import type { SanitizeCtx } from '../extensions.js';
import { sanitizePatchOps } from '../jobs.js';
import { plannedDoc } from '../orchestrator.fakes.js';
import { StudioError } from '../types.js';

const sctx = (): SanitizeCtx => ({ userId: 'user-1', caps: DEFAULT_CAPS, rating: 'PG-13', now: 1_800_000_000_000 });
const sanitize = (doc: ComicDoc, ops: unknown[]) => sanitizePatchOps(doc, ops, sctx()) as DocOp[];
const rejects = (fn: () => unknown, status: number, message?: RegExp): StudioError => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(StudioError);
    expect((err as StudioError).status).toBe(status);
    if (message) expect((err as StudioError).message).toMatch(message);
    return err as StudioError;
  }
  throw new Error('expected the batch to be rejected');
};

/** The planned book with page 1 drawn and current (its spec hash stamped), overlay lettering. */
const drawnDoc = (lettering: 'overlay' | 'in_art' = 'overlay'): ComicDoc => {
  const raw = plannedDoc();
  raw.format = { ...raw.format, lettering };
  const page = raw.pages[0];
  page.render = { ...emptyRender(), status: 'ready', asset: { path: 'p1.webp', source: 'generated', at: 1 } };
  const doc = normalizeDoc(JSON.parse(JSON.stringify(raw)));
  doc.pages[0].render.specHash = pageSpecHash(doc, doc.pages[0]);
  return doc;
};
const page1 = (doc: ComicDoc) => doc.pages[0];
const box = { x: 0.1, y: 0.1, w: 0.3, h: 0.3 };

/** Sanitize a client batch, apply it, then sanitize and apply its inverse: the page must come back exactly. */
const roundTrip = (doc: ComicDoc, batch: DocOp[]): ComicDoc => {
  const ops = sanitize(doc, batch);
  expect(ops, 'the server stores what the drawer sent').toEqual(batch);
  expect(isUndoable(doc, ops)).toBe(true);
  const after = applyOps(doc, ops);
  const undo = sanitize(after, inverseOps(doc, ops));
  expect(applyOps(after, undo).pages[0]).toEqual(doc.pages[0]);
  return after;
};

describe('the switches', () => {
  it('effects and blend are everyone’s; the rest of Pro Edit is still off', () => {
    expect(FX_LAYERS_PATCHABLE).toBe(true);
    expect(PRO_EDIT_OPS_PATCHABLE).toBe(false);
    expect(FX_LIMITS.effectsPerPage).toBe(12);
  });
});

describe('the tiles', () => {
  it('twelve effects in four rows and three sound words, each on a registered generator inside its schema', () => {
    expect(EFFECT_TILES.map((t) => t.id)).toEqual(['rain', 'snow', 'petals', 'sparkles', 'speed-lines', 'focus-lines', 'burst', 'shock-rings', 'sweat', 'hearts', 'anger', 'torn-paper']);
    expect(EFFECT_GROUPS.map((g) => g.id)).toEqual(['weather', 'action', 'feelings', 'border']);
    expect(SOUND_WORDS.map((w) => w.text)).toEqual(['BOOM!', 'WHOOSH', 'KRAK!']);
    for (const w of SOUND_WORDS) expect(SOUND_FACES).toContain(w.face);
    for (const t of EFFECT_TILES) {
      const fx = effectFxOf(t)!;
      const g = fxGeneratorOf(fx.gen, fx.v)!;
      expect(g, t.id).toBeDefined();
      expect(latestFxGenerator(t.gen)!.v).toBe(fx.v);
      for (const [k, v] of Object.entries(t.params)) {
        const spec = g.params[k];
        expect(spec, `${t.id}.${k}`).toBeDefined();
        if (spec.kind === 'number') expect(v as number).toBeGreaterThanOrEqual(spec.min), expect(v as number).toBeLessThanOrEqual(spec.max);
        if (spec.kind === 'enum') expect(spec.values).toContain(v);
      }
      expect(tileOfLayer({ kind: 'effect', fx })?.id, t.id).toBe(t.id);
    }
  });

  it('every tile, in a panel and on the whole page, is accepted as sent, keeps to the panel, and Undo puts the page back', () => {
    const doc = drawnDoc();
    const page = page1(doc);
    const panel = page.panels[1];
    for (const t of EFFECT_TILES) {
      const inPanel = effectTileOps(doc, page, t.id, { panelId: panel.id }, { id: `ly_${t.id.replace(/-/g, '_')}` });
      expect(inPanel.ok, t.id).toBe(true);
      if (!inPanel.ok) continue;
      const after = roundTrip(doc, inPanel.ops);
      const layer = after.pages[0].layers!.find((l) => l.id === inPanel.id)!;
      expect(layer).toMatchObject({ kind: 'effect', clip: panel.id, name: t.name });
      expect(inPanel.label).toBe(`Add ${t.name[0].toLowerCase()}${t.name.slice(1)}`);
      // Inside the panel's box (the box every renderer clips it to).
      const area = panelBoxOf(doc, page, panel.id)!;
      expect(layer.box.x).toBeGreaterThanOrEqual(area.x - 1e-4);
      expect(layer.box.x + layer.box.w).toBeLessThanOrEqual(area.x + area.w + 1e-4);
      expect(effectNameOf(layer)).toBe(t.name);
      const whole = effectTileOps(doc, page, t.id, 'page', { id: 'ly_whole' });
      expect(whole.ok && whole.ops[0].op === 'layer' && whole.ops[0].patch && !('clip' in whole.ops[0].patch)).toBe(true);
      if (whole.ok) roundTrip(doc, whole.ops);
    }
  });

  it('an effect never redraws: the drawn page keeps its spec hash and stays current through the op and its Undo', () => {
    const doc = drawnDoc();
    const page = page1(doc);
    const hash = pageSpecHash(doc, page);
    expect(isPageStale(doc, page)).toBe(false);
    const add = effectTileOps(doc, page, 'rain', { panelId: page.panels[0].id }, { id: 'ly_rain' });
    if (!add.ok) throw new Error(add.reason);
    const after = applyOps(doc, sanitize(doc, add.ops));
    expect(pageSpecHash(after, after.pages[0])).toBe(hash);
    expect(isPageStale(after, after.pages[0])).toBe(false);
    expect(after.spend).toEqual(doc.spend);
    expect(after.gate).toEqual(doc.gate);
    const moved = applyOps(after, sanitize(after, [{ op: 'layer', pageId: page.id, id: 'ly_rain', patch: { box, opacity: 0.4, blend: 'screen' } }]));
    expect(pageSpecHash(moved, moved.pages[0])).toBe(hash);
    const gone = applyOps(moved, sanitize(moved, removeEffectOps(moved.pages[0], ['ly_rain'])));
    expect(effectsOn(gone.pages[0])).toEqual([]);
    expect(pageSpecHash(gone, gone.pages[0])).toBe(hash);
  });

  it('the same tile again in the same panel takes another seed; boxes sit where the tile says', () => {
    const doc = drawnDoc();
    const page = page1(doc);
    const first = effectTileOps(doc, page, 'rain', { panelId: page.panels[0].id }, { id: 'ly_r1' });
    if (!first.ok) throw new Error(first.reason);
    const after = applyOps(doc, first.ops);
    const second = effectTileOps(after, after.pages[0], 'rain', { panelId: page.panels[0].id }, { id: 'ly_r2' });
    if (!second.ok) throw new Error(second.reason);
    const seedOf = (ops: DocOp[]) => (ops[0].op === 'layer' ? ops[0].patch?.fx?.seed : undefined);
    expect(seedOf(second.ops)).not.toBe(seedOf(first.ops));
    const area = { x: 0.5, y: 0.5, w: 0.4, h: 0.4 };
    expect(effectBoxIn(area, 'fill')).toEqual(area);
    const centre = effectBoxIn(area, 'centre');
    expect(centre.x + centre.w / 2).toBeCloseTo(0.7, 3);
    expect(centre.y + centre.h / 2).toBeCloseTo(0.7, 3);
    expect(effectBoxIn(area, 'mark').y).toBeCloseTo(0.524, 3);
  });

  it('refuses in words: an unknown tile or panel, and past the effects limit', () => {
    const doc = drawnDoc();
    const page = page1(doc);
    expect(effectTileOps(doc, page, 'lava', 'page')).toEqual({ ok: false, reason: expect.stringMatching(/isn't one of/) });
    expect(effectTileOps(doc, page, 'rain', { panelId: 'pn_gone' })).toEqual({ ok: false, reason: 'That panel is no longer on the page.' });
    let full = doc;
    for (let i = 0; i < FX_LIMITS.effectsPerPage; i += 1) {
      const r = effectTileOps(full, full.pages[0], 'snow', 'page', { id: `ly_s${i}` });
      if (!r.ok) throw new Error(r.reason);
      full = applyOps(full, sanitize(full, r.ops));
    }
    expect(effectTileOps(full, full.pages[0], 'rain', 'page')).toEqual({ ok: false, reason: 'A page holds up to 12 effects — remove one first.' });
  });

  it('reads the words people say', () => {
    expect(effectTileByWords('make it rainy on page 3')?.id).toBe('rain');
    expect(effectTileByWords('add speed lines to panel 2')?.id).toBe('speed-lines');
    expect(effectTileByWords('give her anger marks')?.id).toBe('anger');
    expect(effectTileByWords('a torn paper edge around it')?.id).toBe('torn-paper');
    expect(effectTileByWords('make it cinematic')).toBeUndefined();
    for (const say of ['make it rain on page 3', 'add sparkles', 'speed lines in panel 2', 'a BOOM in the last panel', 'sound effect please', 'some hearts around Maya']) expect(EFFECT_HINT_RE.test(say), say).toBe(true);
    for (const say of ['draw page 3', 'make Maya taller', 'translate to French']) expect(EFFECT_HINT_RE.test(say), say).toBe(false);
  });
});

describe('the sanitizer (real switches)', () => {
  it('limits: schema, kinds, opacity 0..1, blend from LAYER_BLENDS, effects per page, a sticker still refused', () => {
    const doc = drawnDoc();
    const pageId = page1(doc).id;
    const effect = (fx: Record<string, unknown>) => [{ op: 'layer', pageId, id: 'ly_new', patch: { kind: 'effect', box, fx: { gen: 'rain', v: 1, seed: 3, params: {}, ...fx } } }];
    expect(sanitize(doc, effect({ params: { count: 40, opacity: 0.5 } }))).toHaveLength(1);
    rejects(() => sanitize(doc, effect({ params: { count: 4000 } })), 400, /out of range/);
    rejects(() => sanitize(doc, effect({ params: { lava: 1 } })), 400, /no setting called/);
    rejects(() => sanitize(doc, effect({ gen: 'volcano' })), 400, /isn't available/);
    rejects(() => sanitize(doc, effect({ seed: 1.5 })), 400, /seed/);
    rejects(() => sanitize(doc, [{ op: 'layer', pageId, id: 'ly_new', patch: { kind: 'effect', box } }]), 400, /needs a kind, a box and its picture, shape or effect/);
    // Opacity and blend on any known overlay.
    const shape = { op: 'layer', pageId, id: 'ly_light', patch: { kind: 'shape', box, shape: { type: 'rect', fill: '#102040' }, opacity: 0.35, blend: 'multiply', name: 'Light: Night' } };
    expect(sanitize(doc, [shape])).toEqual([shape]);
    rejects(() => sanitize(doc, [{ ...shape, patch: { ...shape.patch, opacity: 1.5 } }]), 400, /opacity/);
    rejects(() => sanitize(doc, [{ ...shape, patch: { ...shape.patch, blend: 'difference' } }]), 400, /blend/);
    // Library stickers stay behind the Pro switch (and its licence gate): the path rule refuses a triple.
    rejects(() => sanitize(doc, [{ op: 'layer', pageId, id: 'ly_star', patch: { kind: 'image', box, src: { lib: { pack: 'fluent', id: 'star', v: '1' } } } }]), 400);
  });

  it('the 13th effect on a page is refused (LIMIT); a page holding more keeps them, and they still move and go', () => {
    const doc = drawnDoc();
    const pageId = page1(doc).id;
    const twelve = Array.from({ length: FX_LIMITS.effectsPerPage }, (_, i) => ({ id: `ly_e${i}`, kind: 'effect', box, fx: { gen: 'snow', v: 1, seed: i, params: {} } }) as PageLayer);
    const full = applyOps(doc, sanitize(doc, twelve.map((l) => ({ op: 'layer', pageId, id: l.id, patch: { kind: l.kind, box: l.box, fx: l.fx } }))));
    expect(effectsOn(full.pages[0])).toHaveLength(12);
    rejects(() => sanitize(full, [{ op: 'layer', pageId, id: 'ly_more', patch: { kind: 'effect', box, fx: { gen: 'rain', v: 1, seed: 1, params: {} } } }]), 409, /up to 12 effects/);
    // A shape turned into an effect counts too.
    const withShape = applyOps(full, [{ op: 'layer', pageId, id: 'ly_sq', patch: { kind: 'shape', box, shape: { type: 'rect' } } }]);
    rejects(() => sanitize(withShape, [{ op: 'layer', pageId, id: 'ly_sq', patch: { kind: 'effect', shape: null, fx: { gen: 'rain', v: 1, seed: 1, params: {} } } }]), 409, /up to 12 effects/);
    // Over the limit as stored (a newer build): moves, changes and deletes are still accepted.
    const over = normalizeDoc(JSON.parse(JSON.stringify({ ...full, pages: [{ ...full.pages[0], layers: [...full.pages[0].layers!, { id: 'ly_e12', kind: 'effect', box, fx: { gen: 'snow', v: 1, seed: 12, params: {} } }] }, ...full.pages.slice(1)] })));
    expect(effectsOn(over.pages[0])).toHaveLength(13);
    expect(sanitize(over, [{ op: 'layer', pageId, id: 'ly_e12', patch: { box: { ...box, x: 0.2 } } }])).toHaveLength(1);
    expect(sanitize(over, [{ op: 'layer', pageId, id: 'ly_e12', patch: null }])).toHaveLength(1);
  });
});

describe('sound words', () => {
  it('each word and face is one sfx line and its pinned balloon in the panel, accepted as sent, undone exactly, hash unchanged', () => {
    const doc = drawnDoc();
    const page = page1(doc);
    const hash = pageSpecHash(doc, page);
    for (const face of SOUND_FACES) {
      const r = soundWordOps(doc, page, page.panels[2].id, 'KRAK!', face, { id: 'ln_krak' });
      if (!r.ok) throw new Error(r.reason);
      const ops = sanitize(doc, r.ops);
      expect(ops[0]).toMatchObject({ op: 'line', panelId: page.panels[2].id, id: 'ln_krak', patch: { kind: 'sfx', text: 'KRAK!', style: { sfxEffect: face } } });
      expect(ops[1]).toMatchObject({ op: 'balloon', lineId: 'ln_krak', patch: { pinned: true } });
      const after = applyOps(doc, ops);
      expect(pageSpecHash(after, after.pages[0])).toBe(hash);
      expect(isPageStale(after, after.pages[0])).toBe(false);
      const undo = sanitize(after, inverseOps(doc, ops));
      expect(applyOps(after, undo).pages[0]).toEqual(doc.pages[0]);
    }
    expect(soundWordOps(doc, page, page.panels[0].id, '   ')).toEqual({ ok: false, reason: 'Type the sound first.' });
    const long = soundWordOps(doc, page, page.panels[0].id, 'A'.repeat(60));
    expect(long.ok && long.ops[0].op === 'line' && long.ops[0].patch?.text?.length).toBe(24);
  });

  it('refused where the lettering is painted into the art (it would put the page out of date)', () => {
    const doc = drawnDoc('in_art');
    const r = soundWordOps(doc, page1(doc), page1(doc).panels[0].id, 'BOOM!');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/drawn into the art/);
  });
});
