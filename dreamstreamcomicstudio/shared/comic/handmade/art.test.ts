// The drawing's own checks on synthetic art (never a real child's drawing): the style meter tells the hand from a
// polished twin, and the paper composite lays the measured notebook under the art without ever doubling a rule.
import { describe, expect, it } from 'vitest';
import { measureHand, styleMeter } from './fingerprint';
import { findRules, paintPaper, paperPixel } from './paper';
import { makeImage } from './image';
import { multiplyOnPaper, paleBlueRows, paperFor, paperForAsync, paperlessArt, paperlessArtAsync, paperSeedOf, removeDrawnRules, ruleRowsOf, whitePoint } from './paperComposite';
import { synthArt } from './__fixtures__/synthArt';
import { handmadePasses } from './draw';
import type { PaperSpec } from './types';
import type { Rgba } from './image';

const SPEC: PaperSpec = { base: '#f7f5ee', rule: { color: '#96bae2', pitch: 0.035, first: 0.1, width: 0.0025 }, margin: { color: '#e27a7e', x: 0.12 }, aspect: 0.75 };

/** The mean blue-ness of the rows a sheet of SPEC rules (the "rule-row intensity"). */
const ruleIntensity = (img: Rgba, spec: PaperSpec): number => {
  const rows = ruleRowsOf(spec, img.h).map((y) => Math.round(y));
  let s = 0;
  let n = 0;
  for (const y of rows) {
    for (let x = Math.floor(img.w * 0.2); x < img.w; x += 1) {
      const p = (y * img.w + x) * 4;
      const r = img.data[p];
      const g = img.data[p + 1];
      const b = img.data[p + 2];
      if (r + g + b < 600) continue; // on the white only (not under the drawing)
      s += b - (r + g) / 2;
      n += 1;
    }
  }
  return n ? s / n : 0;
};

const compose = (art: Rgba, id = 'pg_1') => {
  const clean = paperlessArt(art).img;
  return { page: multiplyOnPaper(clean, paperFor(SPEC, art.w, art.h, paperSeedOf(id))), paperless: clean };
};

describe('styleMeter', () => {
  it('separates the hand from polished twins at least 95% of the time', async () => {
    const cover = synthArt({ seed: 999, style: 'hand' });
    const baseline = await measureHand(cover);
    let right = 0;
    const N = 24;
    for (let seed = 1; seed <= N; seed += 1) {
      const hand = await styleMeter(synthArt({ seed, style: 'hand' }), baseline);
      const polished = await styleMeter(synthArt({ seed, style: 'polished' }), baseline);
      if (handmadePasses({ fit: hand.fit }) && !handmadePasses({ fit: polished.fit })) right += 1;
    }
    expect(right / N).toBeGreaterThanOrEqual(0.95);
  }, 60_000);

  it('names what drifted: smooth shading on a polished twin, thin lines on a fine pen', async () => {
    const baseline = await measureHand(synthArt({ seed: 999, style: 'hand' }));
    const polished = await styleMeter(synthArt({ seed: 3, style: 'polished' }), baseline);
    expect(polished.fit.flags.some((f) => f === 'too_polished' || f === 'shading')).toBe(true);
    expect(polished.fit.score).toBeLessThan(0.7);
    const fine = await styleMeter(synthArt({ seed: 3, style: 'hand', line: 1 }), baseline);
    expect(fine.fit.flags).toContain('thin_lines');
    expect(fine.fit.score).toBeLessThan(0.7);
    const hand = await styleMeter(synthArt({ seed: 3, style: 'hand' }), baseline);
    expect(hand.fit.flags).toEqual([]);
    expect(hand.fit.score).toBeGreaterThanOrEqual(0.7);
  });
});

describe('the paper composite', () => {
  it('lays the measured paper under white art: the rule count and pitch match the PaperSpec', () => {
    const art = synthArt({ seed: 5, w: 480, h: 640 });
    const { page } = compose(art);
    const found = findRules(paleBlueRows(page), page.h);
    expect(found).not.toBeNull();
    const want = ruleRowsOf(SPEC, page.h);
    // The rules under the drawing are hidden by it; the comb itself has the paper's pitch and first rule.
    expect(Math.abs(found!.pitch - SPEC.rule!.pitch * page.h)).toBeLessThan(0.6);
    expect(found!.peaks.length).toBeGreaterThanOrEqual(want.length - 1);
    expect(found!.peaks.length).toBeLessThanOrEqual(want.length);
  });

  it('an edit that starts from the paper-free art never doubles the lines', () => {
    const art = synthArt({ seed: 6 });
    const first = compose(art);
    const again = compose(first.paperless);
    const one = ruleIntensity(first.page, SPEC);
    expect(one).toBeGreaterThan(8);
    expect(Math.abs(ruleIntensity(again.page, SPEC) - one)).toBeLessThan(1);
    // Even an edit that came back with the old page's printed lines in it: they are removed, then laid once.
    const fromPage = compose(first.page);
    expect(ruleIntensity(fromPage.page, SPEC)).toBeLessThan(one * 1.15);
  });

  it('removes notebook rules the model drew anyway, never the ink', () => {
    const art = synthArt({ seed: 7, rules: { pitch: 22, first: 30 } });
    expect(findRules(paleBlueRows(art), art.h)).not.toBeNull();
    const { img, rows } = removeDrawnRules(art);
    expect(rows).toBeGreaterThan(10);
    expect(findRules(paleBlueRows(img), img.h)).toBeNull();
    // The marker is untouched.
    let ink = 0;
    let kept = 0;
    for (let i = 0; i < art.w * art.h; i += 1) {
      if (art.data[i * 4] < 60 && art.data[i * 4 + 1] < 60 && art.data[i * 4 + 2] < 60) {
        ink += 1;
        if (img.data[i * 4] === art.data[i * 4]) kept += 1;
      }
    }
    expect(kept).toBe(ink);
  });

  it('keeps a pale-blue fill the rows cross (a crayon sky) and still removes the rules beside it', () => {
    const PITCH = 22;
    const FIRST = 30;
    const art = synthArt({ seed: 7, rules: { pitch: PITCH, first: FIRST } });
    const RULE = [176, 204, 232];
    // Which pixels are a drawn rule, before the sky goes on.
    const ruleAt = (img: Rgba, p: number) => img.data[p] === RULE[0] && img.data[p + 1] === RULE[1] && img.data[p + 2] === RULE[2];
    const wasRule = new Uint8Array(art.w * art.h);
    for (let i = 0; i < art.w * art.h; i += 1) wasRule[i] = ruleAt(art, i * 4) ? 1 : 0;
    // A pale-blue sky over the right of the page, edges midway between rules, crossing four of them.
    const sx0 = Math.floor(art.w * 0.55);
    const sx1 = Math.floor(art.w * 0.95);
    const sy0 = FIRST + PITCH + PITCH / 2;
    const sy1 = FIRST + 5 * PITCH + PITCH / 2;
    for (let y = sy0; y < sy1; y += 1) {
      for (let x = sx0; x < sx1; x += 1) {
        const p = (y * art.w + x) * 4;
        art.data[p] = 172;
        art.data[p + 1] = 204;
        art.data[p + 2] = 238;
      }
    }
    const { img, rows } = removeDrawnRules(art);
    expect(rows).toBeGreaterThan(10);
    // Every pixel of the sky is as it was: no white stripes through it.
    let changed = 0;
    for (let y = sy0; y < sy1; y += 1) {
      for (let x = sx0; x < sx1; x += 1) {
        const p = (y * art.w + x) * 4;
        if (img.data[p] !== 172 || img.data[p + 1] !== 204 || img.data[p + 2] !== 238) changed += 1;
      }
    }
    expect(changed).toBe(0);
    // Beside it (the left of the page) the drawn rules are gone.
    let rule = 0;
    let left = 0;
    for (let y = 0; y < art.h; y += 1) {
      for (let x = 0; x < sx0 - 4; x += 1) {
        if (!wasRule[y * art.w + x]) continue;
        rule += 1;
        if (ruleAt(img, (y * art.w + x) * 4)) left += 1;
      }
    }
    expect(rule).toBeGreaterThan(100);
    expect(left).toBe(0);
  });

  it('maps a greyed white back to white (the paper shows its own tone)', () => {
    const art = synthArt({ seed: 8 });
    const grey = { ...art, data: art.data.map((v, i) => (i % 4 === 3 ? v : Math.round(v * 0.9))) };
    const fixed = whitePoint(grey);
    let white = 0;
    for (let i = 0; i < fixed.w * fixed.h; i += 1) if (fixed.data[i * 4] >= 250) white += 1;
    expect(white / (fixed.w * fixed.h)).toBeGreaterThan(0.5);
  });

  it('grains each page the same way every time (seeded by the page)', () => {
    expect(paperSeedOf('pg_1')).toBe(paperSeedOf('pg_1'));
    expect(paperSeedOf('pg_1')).not.toBe(paperSeedOf('pg_2'));
    const a = paperFor(SPEC, 60, 80, paperSeedOf('pg_1'));
    const b = paperFor(SPEC, 60, 80, paperSeedOf('pg_1'));
    expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
  });
});

describe('in row bands (the server’s finish)', () => {
  it('makes the same pixels as the one-pass versions, yielding between bands', async () => {
    const art = synthArt({ seed: 9, w: 120, h: 300, rules: { pitch: 22, first: 30 } });
    const grey = { ...art, data: art.data.map((v, i) => (i % 4 === 3 ? v : Math.round(v * 0.92))) };
    let ticks = 0;
    const tick = async () => {
      ticks += 1;
    };
    const one = paperlessArt(grey);
    const banded = await paperlessArtAsync(grey, tick);
    expect(banded.drawnRules).toBe(one.drawnRules);
    expect(banded.drawnRules).toBeGreaterThan(5);
    expect(Buffer.from(banded.img.data).equals(Buffer.from(one.img.data))).toBe(true);
    const sheet = await paperForAsync(SPEC, 120, 300, paperSeedOf('pg_3'), tick);
    expect(Buffer.from(sheet.data).equals(Buffer.from(paperFor(SPEC, 120, 300, paperSeedOf('pg_3')).data))).toBe(true);
    // Every pass gave the event loop a turn (300 rows: several bands each).
    expect(ticks).toBeGreaterThanOrEqual(3 * 4);
    // The input is never changed in place.
    expect(Buffer.from(grey.data).equals(Buffer.from(art.data.map((v, i) => (i % 4 === 3 ? v : Math.round(v * 0.92)))))).toBe(true);
  });
});

describe('the paper itself', () => {
  it('paints exactly what paperPixel says, pixel for pixel (colours parsed once, rows and columns worked out once)', () => {
    const frame = { x: 7, y: 11, w: 90, h: 120 };
    const img = makeImage(110, 140);
    paintPaper(img, SPEC, frame, { seed: 42 });
    for (let y = 0; y < img.h; y += 1) {
      for (let x = 0; x < img.w; x += 1) {
        const want = paperPixel(SPEC, frame, x, y, 42, 0.8).map((v) => Math.min(255, Math.max(0, Math.round(v))));
        const p = (y * img.w + x) * 4;
        expect([img.data[p], img.data[p + 1], img.data[p + 2]]).toEqual(want);
      }
    }
  });
});
