// @vitest-environment node
// The handmade cleanup on seeded synthetic notebook photos (never a real child's book): the page is found, then
// straightened and evened out by software only, and the numbers the spec promises hold.

import { beforeAll, describe, expect, it } from 'vitest';
import { cleanupPage, edgeAgreement, EDGE_AGREEMENT_MIN, FLAT_ASPECT, type CleanupResult } from './cleanup';
import { COVER_LIKE, coverScore, detectPage, LOW_CONFIDENCE, pageFlags, PAPER_LIKE, paperScore, type DetectResult } from './detect';
import { boxBlur, deltaE2000, fromHex, makeImage, rgbToLab, type Rgba } from './image';
import { measurePaper, synthesizePaper } from './paper';
import { paletteOf } from './palette';
import { defaultRecipe } from './recipe';
import type { Quad } from './types';
import { cleanWithQuad, cornerError, flatMetrics, type FlatMetrics } from './__fixtures__/measure';
import { CRAYONS, synthNotebook, type SynthNotebook } from './__fixtures__/synthNotebook';

const SLOW = 120_000;

describe('a photographed cover (perspective, crumple, shadow, crease, show-through, hand, floor, facing page)', () => {
  let nb: SynthNotebook;
  let found: DetectResult;
  let res: CleanupResult;
  let m: FlatMetrics;
  beforeAll(async () => {
    nb = synthNotebook({ kind: 'cover', seed: 3 });
    found = await detectPage(nb.photo);
    res = await cleanWithQuad(nb, found.pages[0].quad, { mode: 'art' });
    m = flatMetrics(nb, res);
  }, SLOW);

  it('finds the page corners within 1 % of the diagonal, ignoring the hand and the facing page', () => {
    expect(found.pages).toHaveLength(1);
    expect(cornerError(found.pages[0].quad, nb.truth.quad, nb.photo.w, nb.photo.h)).toBeLessThan(0.01);
    expect(found.confidence).toBeGreaterThanOrEqual(LOW_CONFIDENCE);
    expect(found.flags).not.toContain('corners');
    expect(found.flags).not.toContain('two_pages');
  });

  it('straightens the rules to under 0.5°', () => {
    expect(m.rulesTraced).toBeGreaterThanOrEqual(15);
    expect(m.ruleTilt).toBeLessThan(0.5);
  });

  it('evens out the paper (L* standard deviation under 3) through the shadow and the crease', () => {
    expect(m.paperSd).toBeLessThan(3);
  });

  it('keeps every crayon colour (CIEDE2000 under 4, relative to the paper)', () => {
    expect(m.crayonDeltaE).toBeLessThan(4);
  });

  it('returns at least 90 % of the show-through to paper', () => {
    expect(m.showThroughRemoved).toBeGreaterThanOrEqual(0.9);
  });

  it('fills the hand at the border with paper and never touches ink', () => {
    expect(m.residueOnHand).toBeGreaterThan(500);
    expect(m.residueOnInk).toBe(0);
    expect(res.flags).not.toContain('finger_on_art');
  });

  it('passes its own edge self-check, so the flat is the toned page', () => {
    expect(res.edgeAgreement).toBeGreaterThanOrEqual(EDGE_AGREEMENT_MIN);
    expect(res.geometryOnly).toBe(false);
  });

  it('measures the paper it pads with', () => {
    expect(res.image.w / res.image.h).toBeCloseTo(FLAT_ASPECT, 2);
    expect(res.paper?.rule?.pitch).toBeCloseTo(nb.truth.rule.pitch / nb.truth.page.h, 2);
  });

  it('reads as a cover, and its crayons make its palette', async () => {
    expect(await coverScore(res.image)).toBeGreaterThanOrEqual(COVER_LIKE);
    const palette = paletteOf(res.image).map((hex) => fromHex(hex)!);
    for (const name of ['red', 'blue', 'yellow'] as const) {
      const want = rgbToLab(...CRAYONS[name]);
      const best = Math.min(...palette.map((c) => deltaE2000(rgbToLab(c[0], c[1], c[2]), want)));
      expect(best, name).toBeLessThan(10);
    }
  }, SLOW);

  it('is deterministic, and yielding to the event loop changes no byte (server and phone agree)', async () => {
    const recipe = { ...defaultRecipe('art', found.pages[0].quad) };
    const a = await cleanupPage(nb.photo, recipe, { long: 512 });
    let ticks = 0;
    const b = await cleanupPage(nb.photo, recipe, { long: 512, tick: async () => void (ticks += 1) });
    expect(ticks).toBeGreaterThan(0);
    expect(Buffer.from(a.image.data).equals(Buffer.from(b.image.data))).toBe(true);
  }, SLOW);
});

describe('a photographed text page', () => {
  let nb: SynthNotebook;
  let res: CleanupResult;
  let m: FlatMetrics;
  beforeAll(async () => {
    nb = synthNotebook({ kind: 'text', seed: 5 });
    const found = await detectPage(nb.photo);
    expect(cornerError(found.pages[0].quad, nb.truth.quad, nb.photo.w, nb.photo.h)).toBeLessThan(0.01);
    res = await cleanWithQuad(nb, found.pages[0].quad, { mode: 'text' });
    m = flatMetrics(nb, res);
  }, SLOW);

  it('holds the same promises in text mode', () => {
    expect(m.ruleTilt).toBeLessThan(0.5);
    expect(m.paperSd).toBeLessThan(3);
    expect(m.showThroughRemoved).toBeGreaterThanOrEqual(0.9);
    expect(m.residueOnInk).toBe(0);
    expect(res.edgeAgreement).toBeGreaterThanOrEqual(EDGE_AGREEMENT_MIN);
  });

  it('keeps words that run off the right edge (the border fill never eats them)', () => {
    expect(res.flags).not.toContain('finger_on_art');
  });

  it('is not taken for a cover', async () => {
    expect(await coverScore(res.image)).toBeLessThan(COVER_LIKE);
  });
});

describe('page detection', () => {
  it('splits a two-page spread at its spine', async () => {
    const nb = synthNotebook({ kind: 'text', seed: 7, spread: true });
    const found = await detectPage(nb.photo);
    expect(found.flags).toContain('two_pages');
    expect(found.pages.map((p) => p.half)).toEqual(['left', 'right']);
    found.pages.forEach((p, i) => expect(cornerError(p.quad, nb.truth.halves![i], nb.photo.w, nb.photo.h)).toBeLessThan(0.01));
  }, SLOW);

  it('says when the page runs off the photo, and on which side', async () => {
    const nb = synthNotebook({ kind: 'text', seed: 9, cutRight: true });
    const found = await detectPage(nb.photo);
    expect(found.flags).toContain('cut_edge');
    expect(found.cutSides).toEqual(['right']);
  }, SLOW);

  // What a document scanner, or a photo cropped to the page, hands over: the page alone, to the picture's edges, or with
  // a thin rim of what it lies on.
  type Table = (x: number, y: number) => [number, number, number];
  const WOOD: Table = () => [120, 84, 54];
  const TABLES: Record<string, Table> = {
    wood: WOOD,
    check: (x, y) => ((Math.floor(x / 20) + Math.floor(y / 20)) % 2 ? [150, 40, 45] : [240, 235, 228]),
    planks: (x, y) => (x % 90 < 4 || y % 130 < 4 ? [40, 26, 18] : [140, 98, 62])
  };
  const cropped = (page: Rgba, off: { left?: number; top?: number; right?: number; bottom?: number }, table: Table = WOOD): Rgba => {
    const x0 = Math.round(page.w * (off.left ?? 0));
    const y0 = Math.round(page.h * (off.top ?? 0));
    const w = Math.round(page.w * (1 - (off.right ?? 0))) - x0;
    const h = Math.round(page.h * (1 - (off.bottom ?? 0))) - y0;
    const out = makeImage(w, h, [0, 0, 0]);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const [px, py] = [x + x0, y + y0];
        const from = (py * page.w + px) * 4;
        out.data.set(px >= 0 && py >= 0 && px < page.w && py < page.h ? page.data.subarray(from, from + 4) : [...table(x, y), 255], (y * w + x) * 4);
      }
    }
    return out;
  };
  const RIMS = [{}, { left: 0.01, top: 0.01, right: 0.01, bottom: 0.01 }, { left: -0.01 }, { top: -0.01, left: -0.01 }, { left: -0.015, right: -0.015 }, { left: -0.04 }];
  const ALL_ROUND = { left: -0.02, top: -0.02, right: -0.02, bottom: -0.02 };
  /** Draws a dark bar (fractions of the picture) on a copy. */
  const inked = (img: Rgba, bars: [number, number, number, number][], rgb: [number, number, number] = [30, 28, 34]): Rgba => {
    const out = { ...img, data: new Uint8ClampedArray(img.data) };
    for (const [x0, y0, x1, y1] of bars) {
      for (let y = Math.round(y0 * img.h); y < Math.round(y1 * img.h); y += 1) for (let x = Math.round(x0 * img.w); x < Math.round(x1 * img.w); x += 1) out.data.set([...rgb, 255], (y * img.w + x) * 4);
    }
    return out;
  };

  it('a page that fills the picture is the page: its sides are not called cut, ruled lines, margin and a rim of table included', async () => {
    for (const seed of [1, 2, 3]) {
      const { page } = synthNotebook({ kind: 'cover', seed }).truth;
      for (const rim of RIMS) {
        const found = await detectPage(cropped(page, rim));
        expect(found.pages).toHaveLength(1);
        expect(found.confidence).toBeGreaterThanOrEqual(LOW_CONFIDENCE);
        expect({ seed, rim, sides: found.cutSides }).toEqual({ seed, rim, sides: [] });
        expect(found.flags).not.toContain('cut_edge');
      }
      for (const [name, table] of Object.entries(TABLES)) expect({ seed, name, sides: (await detectPage(cropped(page, ALL_ROUND, table))).cutSides }).toEqual({ seed, name, sides: [] });
    }
  }, SLOW);

  it('a tilted page on a table with one blank corner just out of the photo is not called cut', async () => {
    const corners: Quad[] = [
      [[0.13, -0.006], [0.9, 0.04], [0.86, 0.86], [0.08, 0.81]],
      [[0.22, 0.1], [0.98, 0.07], [1.008, 0.86], [0.25, 0.89]],
      [[0.1, 0.2], [0.87, 0.16], [0.9, 0.965], [0.13, 1.006]]
    ];
    for (const quad of corners) {
      const found = await detectPage(synthNotebook({ kind: 'cover', seed: 1, quad, hand: false, facing: false }).photo);
      expect({ quad, sides: found.cutSides, flagged: found.flags.includes('cut_edge') }).toEqual({ quad, sides: [], flagged: false });
    }
  }, SLOW);

  it('one mark at the side of a scan is a speck or a crease; two are cut words', async () => {
    const { page } = synthNotebook({ kind: 'cover', seed: 1 }).truth;
    expect((await detectPage(inked(page, [[0.96, 0.4, 1, 0.404]]))).cutSides).toEqual([]);
    expect((await detectPage(inked(page, [[0.96, 0.4, 1, 0.404], [0.95, 0.45, 1, 0.454]]))).cutSides).toEqual(['right']);
  }, SLOW);

  it('panels ruled right across the page and fingertips of any skin at its side are not cut words', async () => {
    const { page } = synthNotebook({ kind: 'cover', seed: 1 }).truth;
    const panels = inked(page, [[0, 0.33, 1, 0.334], [0, 0.66, 1, 0.664], [0.5, 0, 0.504, 1]]);
    expect((await detectPage(panels)).cutSides).toEqual([]);
    for (const skin of [[226, 178, 150], [150, 100, 72], [96, 62, 46]] as [number, number, number][]) {
      const tips = inked(page, [[0, 0.4, 0.05, 0.434], [0, 0.45, 0.05, 0.484], [0, 0.5, 0.05, 0.534]], skin);
      expect({ skin, sides: (await detectPage(tips)).cutSides }).toEqual({ skin, sides: [] });
    }
  }, SLOW);

  it('names the side the writing or the drawing runs off when the page fills the picture, never the ones it does not', async () => {
    for (const seed of [1, 2, 3]) {
      // Every third line of the text page goes on past its right edge.
      const text = await detectPage(synthNotebook({ kind: 'text', seed }).truth.page);
      expect({ seed, sides: text.cutSides, flagged: text.flags.includes('cut_edge') }).toEqual({ seed, sides: ['right'], flagged: true });
      // Small and large, as a phone's and a scanner's pages are.
      for (const w of [600, 1200]) {
        const { page } = synthNotebook({ kind: 'cover', seed, page: { w, h: Math.round((w * 11) / 8.5) } }).truth;
        expect({ seed, w, sides: (await detectPage(cropped(page, { right: 0.15 }))).cutSides }).toEqual({ seed, w, sides: ['right'] });
        expect({ seed, w, sides: (await detectPage(cropped(page, { left: 0.18 }))).cutSides }).toEqual({ seed, w, sides: ['left'] });
        const words = synthNotebook({ kind: 'text', seed, page: { w, h: Math.round((w * 11) / 8.5) } }).truth.page;
        // Cut through the words on the left; the right side has its own that run off.
        const cut = (await detectPage(cropped(words, { left: 0.25 }))).cutSides;
        expect({ seed, w, left: cut.includes('left'), top: cut.includes('top'), bottom: cut.includes('bottom') }).toEqual({ seed, w, left: true, top: false, bottom: false });
      }
    }
  }, SLOW);

  it('of an open book that fills the picture, only the page that is cut says so, and the spine never does', async () => {
    const full: Quad = [[0, 0], [1, 0], [1, 1], [0, 1]];
    let cut = 0;
    for (const seed of [1, 2, 3]) {
      const covers = await detectPage(synthNotebook({ kind: 'cover', seed, spread: true, quad: full, photo: { w: 1200, h: 776 } }).photo);
      expect(covers.pages.map((p) => [p.half, p.cutSides])).toEqual([['left', []], ['right', []]]);
      const texts = await detectPage(synthNotebook({ kind: 'text', seed, spread: true, quad: full, photo: { w: 1200, h: 776 } }).photo);
      expect(texts.pages[0].cutSides).toEqual([]);
      expect(pageFlags(texts, texts.pages[0])).not.toContain('cut_edge');
      if (!texts.cutSides.length) continue;
      cut += 1;
      expect(texts.pages[1].cutSides).toEqual(['right']);
      expect(pageFlags(texts, texts.pages[1])).toContain('cut_edge');
    }
    expect(cut).toBeGreaterThan(0);
  }, SLOW);

  it('recovers a corner hidden under a finger from the two edges that meet there', async () => {
    const nb = synthNotebook({ kind: 'text', seed: 11, hand: false, finger: [0.97, 0.985] });
    const found = await detectPage(nb.photo);
    expect(cornerError(found.pages[0].quad, nb.truth.quad, nb.photo.w, nb.photo.h)).toBeLessThan(0.01);
  }, SLOW);

  it('flags a dark photo and a blurry one, and reads a sheet of paper as paper', async () => {
    const nb = synthNotebook({ kind: 'text', seed: 13 });
    const dark: Rgba = { ...nb.photo, data: nb.photo.data.map((v, i) => (i % 4 === 3 ? 255 : v * 0.3)) as Uint8ClampedArray };
    expect((await detectPage(dark)).flags).toContain('dark');
    const blurred = makeImage(nb.photo.w, nb.photo.h);
    for (let c = 0; c < 3; c += 1) {
      const plane = { data: new Float32Array(nb.photo.w * nb.photo.h), w: nb.photo.w, h: nb.photo.h };
      for (let i = 0; i < plane.data.length; i += 1) plane.data[i] = nb.photo.data[i * 4 + c];
      const b = await boxBlur(await boxBlur(plane, 5), 5);
      for (let i = 0; i < plane.data.length; i += 1) blurred.data[i * 4 + c] = b.data[i];
    }
    expect((await detectPage(blurred)).flags).toContain('blurry');
    expect((await detectPage(nb.photo)).flags).not.toContain('blurry');
    expect(await paperScore(nb.photo)).toBeGreaterThanOrEqual(PAPER_LIKE);
    expect(await paperScore(makeImage(320, 240, [150, 104, 66]))).toBeLessThan(PAPER_LIKE);
  }, SLOW);
});

describe('the finger on the art', () => {
  it('raises finger_on_art and never paints over the drawing', async () => {
    const nb = synthNotebook({ kind: 'cover', seed: 3, hand: false, finger: [0.82, 0.7] });
    const res = await cleanWithQuad(nb, nb.truth.quad, { mode: 'art' });
    expect(res.flags).toContain('finger_on_art');
    expect(flatMetrics(nb, res).residueOnInk).toBe(0);
  }, SLOW);
});

describe('the 3:4 pad', () => {
  it('snaps an A4 page and pads it with paper whose rules continue from the page', async () => {
    // A frontal A4 sheet: 0.8 of the photo's width, as tall as A4 makes it.
    const top = 0.07;
    const bottom = top + (0.8 * 900) / (210 / 297) / 1200;
    const nb = synthNotebook({
      kind: 'text',
      seed: 6,
      page: { w: 600, h: Math.round(600 / (210 / 297)) },
      quad: [
        [0.1, top],
        [0.9, top],
        [0.9, bottom],
        [0.1, bottom]
      ],
      hand: false,
      facing: false,
      shadow: 0.1
    });
    const res = await cleanWithQuad(nb, nb.truth.quad, { mode: 'text' });
    expect(res.page.w / res.page.h).toBeCloseTo(210 / 297, 2);
    expect(res.image.w / res.image.h).toBeCloseTo(FLAT_ASPECT, 2);
    const padX = res.page.x;
    expect(padX).toBeGreaterThan(10);
    const spec = res.paper!;
    const ruleRow = Math.round(res.page.y + (spec.rule!.first + spec.rule!.pitch * 4) * res.page.h);
    const between = Math.round(ruleRow + (spec.rule!.pitch * res.page.h) / 2);
    const blue = (x: number, y: number) => {
      const i = (y * res.image.w + x) * 4;
      return res.image.data[i + 2] - (res.image.data[i] + res.image.data[i + 1]) / 2;
    };
    // In the left and right pads, the rule's row is blue and the row between two rules is plain paper.
    for (const x of [Math.floor(padX / 2), res.image.w - 1 - Math.floor(padX / 2)]) {
      expect(blue(x, ruleRow)).toBeGreaterThan(10);
      expect(Math.abs(blue(x, between))).toBeLessThan(4);
    }
  }, SLOW);
});

describe('the family’s other choices', () => {
  it('"Just crop it" is the geometry with no tone change; "Use the photo as it is" is the photo', async () => {
    const nb = synthNotebook({ kind: 'cover', seed: 3 });
    const toned = await cleanWithQuad(nb, nb.truth.quad, { mode: 'art' }, 512);
    const crop = await cleanWithQuad(nb, nb.truth.quad, { mode: 'art', geometryOnly: true }, 512);
    expect(crop.geometryOnly).toBe(true);
    const g = toned.debug!.geometry;
    const { x, y, w, h } = crop.page;
    expect([w, h]).toEqual([g.w, g.h]);
    let same = true;
    for (let yy = 0; yy < h && same; yy += 7) {
      for (let xx = 0; xx < w; xx += 7) {
        const a = ((yy + y) * crop.image.w + xx + x) * 4;
        const b = (yy * w + xx) * 4;
        if (crop.image.data[a] !== g.data[b] || crop.image.data[a + 2] !== g.data[b + 2]) {
          same = false;
          break;
        }
      }
    }
    expect(same).toBe(true);
    const asIs = await cleanWithQuad(nb, nb.truth.quad, { asIs: true, rotate: 90 }, 600);
    expect([asIs.image.w, asIs.image.h]).toEqual([600, 450]);
    expect(asIs.geometryOnly).toBe(true);
  }, SLOW);

  it('a quarter turn reads the page upright', async () => {
    const nb = synthNotebook({ kind: 'text', seed: 3 });
    const q = nb.truth.quad;
    // The same page described from its left side: the recipe turns it back.
    const sideways = await cleanWithQuad(nb, [q[1], q[2], q[3], q[0]], { mode: 'text', rotate: 270 }, 512);
    const upright = await cleanWithQuad(nb, q, { mode: 'text' }, 512);
    expect(sideways.page.w).toBe(upright.page.w);
    expect(sideways.page.h).toBe(upright.page.h);
  }, SLOW);
});

describe('edge agreement', () => {
  it('is 1 for the same page and low against a blank one', () => {
    const nb = synthNotebook({ kind: 'cover', seed: 2, photo: { w: 300, h: 400 }, page: { w: 200, h: 259 } });
    expect(edgeAgreement(nb.truth.page, nb.truth.page)).toBe(1);
    expect(edgeAgreement(nb.truth.page, makeImage(200, 259, [247, 245, 238]))).toBeLessThan(0.5);
  });
});

describe('paper', () => {
  it('measures the rules and the margin of a page, and synthesizes the same paper back', () => {
    const nb = synthNotebook({ kind: 'text', seed: 4, showThrough: false, crease: false });
    const spec = measurePaper(nb.truth.page);
    const h = nb.truth.page.h;
    expect(spec.rule!.pitch).toBeCloseTo(nb.truth.rule.pitch / h, 3);
    expect(Math.abs(spec.rule!.first * h - nb.truth.rule.first)).toBeLessThan(1.5);
    expect(spec.margin!.x).toBeCloseTo(0.12, 2);
    const again = measurePaper(synthesizePaper(spec, nb.truth.page.w, h));
    expect(again.rule!.pitch).toBeCloseTo(spec.rule!.pitch, 3);
    expect(Math.abs(again.rule!.first - spec.rule!.first) * h).toBeLessThan(1.5);
    expect(again.margin!.x).toBeCloseTo(spec.margin!.x, 2);
    expect(deltaE2000(rgbToLab(...fromHex(again.base)!), rgbToLab(...fromHex(spec.base)!))).toBeLessThan(1);
  });

  it('has no rules on plain paper and no palette without crayon', () => {
    const blank = makeImage(300, 400, [246, 244, 240]);
    expect(measurePaper(blank).rule).toBeUndefined();
    expect(paletteOf(blank)).toEqual([]);
  });
});
