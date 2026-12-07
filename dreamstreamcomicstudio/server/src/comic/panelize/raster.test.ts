// @vitest-environment node
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { decodeImageDataUrl } from '../assets.js';
import { cropForPanel, cropPanelContext, panelContextBox, pasteIntoCut, pasteRegion } from './raster.js';

const ORIGINAL = [27, 83, 149, 255];
const EDITED = [197, 107, 44, 255];
const dataUrl = (buffer: Buffer) => `data:image/png;base64,${buffer.toString('base64')}`;
const solid = async (color: number[], width = 100, height = 100) => dataUrl(await sharp({
  create: { width, height, channels: 4, background: { r: color[0], g: color[1], b: color[2], alpha: color[3] / 255 } }
}).png().toBuffer());
const read = async (url: string) => {
  const { data, info } = await sharp(decodeImageDataUrl(url).buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)];
  return { ...info, pixel };
};

describe('pasteRegion', () => {
  it('takes matching normalized pixels from the full edited page, at the base dimensions, without touching the rest', async () => {
    const width = 200, height = 200;
    const input = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 3;
        input[i] = x;
        input[i + 1] = y;
        input[i + 2] = 220;
      }
    }
    const drawn = dataUrl(await sharp(input, { raw: { width, height, channels: 3 } }).png().toBuffer());
    const base = await solid(ORIGINAL);
    const result = await pasteRegion({ base: async () => base, drawn, region: { x: 0.2, y: 0.3, w: 0.4, h: 0.4 }, feather: 0 });
    const out = await read(result.dataUrl);
    expect(result.pasted).toBe(true);
    expect([out.width, out.height]).toEqual([100, 100]);
    const center = out.pixel(35, 45);
    expect(Math.abs(center[0] - 70)).toBeLessThan(3);
    expect(Math.abs(center[1] - 90)).toBeLessThan(3);
    expect(center[2]).toBe(220);
    for (let y = 0; y < out.height; y += 1) {
      for (let x = 0; x < out.width; x += 1) {
        if (x >= 20 && x < 60 && y >= 30 && y < 70) continue;
        if (out.pixel(x, y).some((channel, i) => channel !== ORIGINAL[i])) throw new Error(`Outside pixel changed at ${x},${y}`);
      }
    }
  });

  it('keeps pixels outside the ellipse, including box corners, and feathers only toward the center', async () => {
    const base = await solid(ORIGINAL, 100, 200);
    const drawn = await solid(EDITED, 100, 200);
    const result = await pasteRegion({ base: async () => base, drawn, region: { x: 0.2, y: 0.2, w: 0.6, h: 0.3 }, shape: 'ellipse', feather: 0.05 });
    const { pixel } = await read(result.dataUrl);
    expect(pixel(50, 70)).toEqual(EDITED);
    expect(pixel(20, 40)).toEqual(ORIGINAL);
    expect(pixel(79, 99)).toEqual(ORIGINAL);
    expect(pixel(19, 70)).toEqual(ORIGINAL);
    expect(pixel(50, 39)).toEqual(ORIGINAL);
    expect(pixel(50, 41)[0]).toBeGreaterThan(ORIGINAL[0]);
    expect(pixel(50, 41)[0]).toBeLessThan(EDITED[0]);
  });

  it('rejects an invalid mark before reading storage and never returns an unscoped or unreadable result', async () => {
    const original = await solid(ORIGINAL);
    const base = vi.fn(async () => original);
    const region = { x: 0.2, y: 0.2, w: 0.6, h: 0.6 };
    const assertFailure = (input: Parameters<typeof pasteRegion>[0]) => expect(pasteRegion(input)).rejects.toMatchObject({ code: 'NO_IMAGE', userMessage: expect.stringContaining('original page is unchanged') });
    await assertFailure({ base, drawn: original, region: { ...region, w: 0.9 } });
    expect(base).not.toHaveBeenCalled();
    await assertFailure({ base, drawn: 'data:image/png;base64,PHN2Zz4=', region });
    await assertFailure({ base, drawn: await solid(EDITED, 200, 100), region });
    await assertFailure({ base: async () => { throw new Error('Storage timed out'); }, drawn: original, region });
  });
});


describe('bounded panel crop', () => {
  it('crops nearby context and pastes only the selected panel, including fractional edges', async () => {
    const base = await solid(ORIGINAL, 100, 100);
    const panel = { x: 0.205, y: 0.305, w: 0.4, h: 0.3 };
    const sourceBox = panelContextBox(panel);
    const crop = await read(await cropPanelContext(base, sourceBox));
    expect([crop.width, crop.height]).toEqual([48, 38]);
    const drawn = await solid(EDITED, 48, 38);
    const out = await read((await pasteRegion({ base: async () => base, drawn, region: panel, sourceBox, feather: 0 })).dataUrl);
    for (let y = 0; y < 100; y += 1) for (let x = 0; x < 100; x += 1) {
      const inside = x >= 20 && x < 60 && y >= 30 && y < 60;
      expect(out.pixel(x, y)).toEqual(inside ? EDITED : ORIGINAL);
    }
  });

  it('maps the requested model aspect to the crop but rejects a different response aspect', async () => {
    const base = await solid(ORIGINAL);
    const region = { x: 0.3, y: 0.3, w: 0.3, h: 0.2 };
    const sourceBox = panelContextBox(region);
    const out = await pasteRegion({ base: async () => base, drawn: await solid(EDITED, 60, 40), region, sourceBox, sourceAspect: '3:2', feather: 0 });
    expect((await read(out.dataUrl)).pixel(40, 40)).toEqual(EDITED);
    await expect(pasteRegion({ base: async () => base, drawn: await solid(EDITED, 40, 80), region, sourceBox, sourceAspect: '3:2' })).rejects.toMatchObject({ code: 'NO_IMAGE' });
  });
});

// ── Golden geometry for one-panel fixes (fix_panel): synthetic pages of flat panels on white paper ──────────────────
const PAPER = [255, 255, 255, 255];
const PANEL_HUES = [[200, 40, 40, 255], [40, 160, 60, 255], [50, 70, 200, 255], [220, 180, 30, 255]];
type Rect = { x: number; y: number; w: number; h: number };
/** A page of `width`×`height` white paper with each rect filled in its own flat colour (later rects paint over earlier). */
const page = async (rects: Rect[], width = 400, height = 600) => {
  const layers = await Promise.all(rects.map(async (r, i) => {
    const left = Math.round(r.x * width), top = Math.round(r.y * height);
    const w = Math.round((r.x + r.w) * width) - left, h = Math.round((r.y + r.h) * height) - top;
    const c = PANEL_HUES[i % PANEL_HUES.length];
    return { input: await sharp({ create: { width: w, height: h, channels: 4, background: { r: c[0], g: c[1], b: c[2], alpha: 1 } } }).png().toBuffer(), left, top };
  }));
  return dataUrl(await sharp({ create: { width, height, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } }).composite(layers).png().toBuffer());
};
/** Pixel centres inside the normalized box (the paste's own rule: right and bottom edges exclusive). */
const insideBox = (b: Rect, width: number, height: number) => {
  const left = Math.ceil(b.x * width - 0.5), top = Math.ceil(b.y * height - 0.5);
  const right = Math.ceil((b.x + b.w) * width - 0.5), bottom = Math.ceil((b.y + b.h) * height - 0.5);
  return (x: number, y: number) => x >= left && x < right && y >= top && y < bottom;
};
const pasteAndCompare = async (base: string, box: Rect, context = 0.04) => {
  const crop = await read((await cropForPanel({ dataUrl: base, box, context }))!);
  const drawn = await solid(EDITED, crop.width, crop.height);
  const pasted = await pasteIntoCut({ base, drawn, box, context });
  expect(pasted).not.toBeNull();
  const before = await read(base);
  const after = await read(pasted!);
  expect([after.width, after.height]).toEqual([before.width, before.height]);
  const inside = insideBox(box, before.width, before.height);
  let changedOutside = 0, keptInside = 0;
  for (let y = 0; y < before.height; y += 1) {
    for (let x = 0; x < before.width; x += 1) {
      const a = after.pixel(x, y);
      if (inside(x, y)) { if (a.some((v, i) => v !== EDITED[i])) keptInside += 1; }
      else if (a.some((v, i) => v !== before.pixel(x, y)[i])) changedOutside += 1;
    }
  }
  return { crop, changedOutside, keptInside, before, after };
};

describe('fix_panel golden geometry: cropForPanel and pasteIntoCut', () => {
  // Three panels with 2% gutters and a 4% margin: a wide top tier and two below.
  const GUTTERS: Rect[] = [{ x: 0.04, y: 0.04, w: 0.92, h: 0.44 }, { x: 0.04, y: 0.5, w: 0.45, h: 0.46 }, { x: 0.51, y: 0.5, w: 0.45, h: 0.46 }];

  it('gutters: the crop is the panel plus 4% context (into the gutters and the neighbours), and the paste changes only the panel', async () => {
    const base = await page(GUTTERS);
    const box = GUTTERS[1];
    const { crop, changedOutside, keptInside, after } = await pasteAndCompare(base, box);
    // 0.00..0.53 × 0.46..1.00 of a 400×600 page.
    expect([crop.width, crop.height]).toEqual([212, 324]);
    expect(crop.pixel(0, 0)).toEqual(PAPER); // the margin
    expect(crop.pixel(crop.width - 1, crop.height - 100)).toEqual(PANEL_HUES[2]); // the next panel's edge, as context
    expect(changedOutside).toBe(0);
    expect(keptInside).toBe(0);
    // The gutters on both sides of the panel are still paper.
    expect(after.pixel(200, 400)).toEqual(PAPER);
    expect(after.pixel(100, 295)).toEqual(PAPER);
    expect(after.pixel(300, 400)).toEqual(PANEL_HUES[2]);
  });

  it('insets: a panel set inside a bigger one replaces only its own rectangle; the art around it stays', async () => {
    const big = { x: 0.04, y: 0.04, w: 0.92, h: 0.92 };
    const inset = { x: 0.6, y: 0.62, w: 0.3, h: 0.28 };
    const base = await page([big, inset]);
    const { changedOutside, keptInside, after } = await pasteAndCompare(base, inset);
    expect(changedOutside).toBe(0);
    expect(keptInside).toBe(0);
    expect(after.pixel(220, 360)).toEqual(PANEL_HUES[0]); // the big panel just outside the inset
    expect(after.pixel(300, 450)).toEqual(EDITED);
  });

  it('RTL: reading order never moves geometry; panel 1 on the right is the right-hand rectangle', async () => {
    // Manga order: panel 1 is the top RIGHT, panel 2 the top left.
    const rtl: Rect[] = [{ x: 0.51, y: 0.04, w: 0.45, h: 0.44 }, { x: 0.04, y: 0.04, w: 0.45, h: 0.44 }, { x: 0.04, y: 0.5, w: 0.92, h: 0.46 }];
    const base = await page(rtl);
    const { crop, changedOutside, after } = await pasteAndCompare(base, rtl[0]);
    expect(crop.pixel(Math.floor(crop.width / 2), Math.floor(crop.height / 2))).toEqual(PANEL_HUES[0]);
    expect(changedOutside).toBe(0);
    expect(after.pixel(300, 150)).toEqual(EDITED);
    expect(after.pixel(100, 150)).toEqual(PANEL_HUES[1]);
  });

  it('bleed: a panel running off the page edge keeps context only inside the page and pastes right up to the edge', async () => {
    const bleed: Rect[] = [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0.04, y: 0.52, w: 0.92, h: 0.44 }];
    const base = await page(bleed);
    const ctx = panelContextBox(bleed[0], 0.04);
    expect(ctx).toEqual({ x: 0, y: 0, w: 1, h: 0.54 });
    const { crop, changedOutside, keptInside, after } = await pasteAndCompare(base, bleed[0]);
    expect([crop.width, crop.height]).toEqual([400, 324]);
    expect(changedOutside).toBe(0);
    expect(keptInside).toBe(0);
    expect(after.pixel(0, 0)).toEqual(EDITED);
    expect(after.pixel(399, 299)).toEqual(EDITED);
    expect(after.pixel(399, 300)).toEqual(PAPER);
  });

  it('a drawing in the asked shape is mapped onto the crop; another shape, or an unreadable one, gives null and no page', async () => {
    const base = await page(GUTTERS);
    const box = GUTTERS[0];
    // The crop is 400×312 (1.28): the model was asked for 5:4 and answered 500×400.
    const pasted = await pasteIntoCut({ base, drawn: await solid(EDITED, 500, 400), box, aspect: '5:4' });
    expect(pasted).not.toBeNull();
    expect((await read(pasted!)).pixel(200, 150)).toEqual(EDITED);
    expect(await pasteIntoCut({ base, drawn: await solid(EDITED, 300, 600), box, aspect: '5:4' })).toBeNull();
    expect(await pasteIntoCut({ base, drawn: 'data:image/png;base64,AAAA', box })).toBeNull();
    expect(await cropForPanel({ dataUrl: 'data:image/png;base64,AAAA', box })).toBeNull();
    expect(await cropForPanel({ dataUrl: base, box: { x: 0.5, y: 0.5, w: 0.8, h: 0.8 } })).toBeNull();
  });
});
