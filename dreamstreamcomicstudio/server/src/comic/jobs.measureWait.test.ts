// @vitest-environment node
// A page drawn while a measure of the drawings is still running (style-from-drawings.md § When a page goes out of
// date): with three or more drawings, which one is sent second depends on their measured hands, so the page waits for
// the measure (local, $0, bounded) and reads current once it lands. Fakes only: no network, nothing real spent.
import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities.js';
import { isPageStale, type ComicDoc, type RefAsset } from '../../../shared/comic/doc.js';
import { drawnLookOf } from '../../../shared/comic/style/drawnLook.js';
import { synthStyle } from '../../../shared/comic/style/__fixtures__/synthStyles.js';
import { JOB_TIMINGS, runAction } from './jobs.js';
import { newSession, plannedDoc, testContext, type TestContext } from './orchestrator.fakes.js';
import { checkRenderSafety, onRenderVerdict } from './safety/index.js';
import { measureInBackground, measureSettled, measureStyleSamples } from './style/measure.js';
import { StudioError } from './types.js';
import { analyzePageRender } from './vision.js';

vi.mock('./vision.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./vision.js')>();
  return { ...actual, analyzePageRender: vi.fn(actual.analyzePageRender) };
});
vi.mock('./safety/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./safety/index.js')>();
  return { ...actual, onRenderVerdict: vi.fn(actual.onRenderVerdict), checkRenderSafety: vi.fn(actual.checkRenderSafety) };
});

const ON = { ...DEFAULT_CAPS, styleSamples: true };
const D1 = 'u/user-1/p/proj-1/img/d1.png';
const D2 = 'u/user-1/p/proj-1/img/d2.png';
const D3 = 'u/user-1/p/proj-1/img/d3.png';

const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 384, h: 512, photo: false, addedBy: 'user', ...extra });

const pngOf = async (img: ReturnType<typeof synthStyle>) =>
  `data:image/png;base64,${(await sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), { raw: { width: img.w, height: img.h, channels: 4 } }).png().toBuffer()).toString('base64')}`;

const FILES: Record<string, string> = {};
beforeAll(async () => {
  FILES[D1] = await pngOf(synthStyle({ medium: 'marker_crayon', w: 384, h: 512 }));
  FILES[D2] = await pngOf(synthStyle({ medium: 'ink_pen', w: 384, h: 512 }));
  FILES[D3] = await pngOf(synthStyle({ medium: 'pencil', w: 384, h: 512 }));
});

const TIMINGS = { ...JOB_TIMINGS };
beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.saveRetryMs = 0;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(analyzePageRender).mockRejectedValue(new StudioError('RATE_LIMIT', 'The page checker is busy.', { retryable: true }));
  vi.mocked(onRenderVerdict).mockResolvedValue(undefined);
  vi.mocked(checkRenderSafety).mockResolvedValue(undefined);
});
afterEach(() => {
  Object.assign(JOB_TIMINGS, TIMINGS);
  vi.restoreAllMocks();
});

/** plannedDoc with these drawings in Style (the first starred), leading Exactly, sheets drawn. */
const ledDoc = (paths: string[]): ComicDoc => {
  const doc = plannedDoc();
  doc.style = { ...doc.style, refs: paths.map((p, i) => drawing(p, i === 0 ? { best: true } : {})), lead: 'samples', strength: 'exact' };
  doc.cast = doc.cast.map((c) => ({ ...c, artSource: 'artwork' as const }));
  return doc;
};

const withFiles = (ctx: TestContext) => {
  for (const [path, url] of Object.entries(FILES)) ctx.assetsFake.files.set(path, url);
  return ctx;
};

/** Style's order for which the measured hands send the drawings in another order (so a page drawn unmeasured differs). */
const orderThatMoves = async (): Promise<string[]> => {
  for (const order of [
    [D1, D2, D3],
    [D1, D3, D2]
  ]) {
    const probe = newSession(ledDoc(order));
    const before = drawnLookOf(probe.doc)[0];
    await measureStyleSamples(withFiles(testContext(probe, { caps: ON })));
    if (JSON.stringify(drawnLookOf(probe.doc)[0]) !== JSON.stringify(before)) return order;
  }
  throw new Error('the synthetic drawings measure the same either way');
};

describe('a page drawn while the drawings are still being measured', () => {
  it('waits for the measure, so it is drawn from the measured set and reads current once the measure lands', async () => {
    const order = await orderThatMoves();
    const session = newSession(ledDoc(order));
    const ctx = withFiles(testContext(session, { caps: ON }));
    // The measure a Style change starts, still running when Draw is tapped.
    measureInBackground(ctx);
    expect(session.doc.style.refs.some((r) => r.fp)).toBe(false);
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, { confirmed: true });
    await ctx.settled();
    expect(session.doc.style.refs.every((r) => r.fp)).toBe(true);
    const page = session.doc.pages.find((p) => p.id === 'pg_1')!;
    expect(page.render.status).toBe('ready');
    expect(isPageStale(session.doc, page)).toBe(false);
  });

  it('never waits long: past the bound the page goes ahead as Style stands', async () => {
    const session = newSession(ledDoc([D1, D2, D3]));
    const ctx = withFiles(testContext(session, { caps: ON }));
    const load = ctx.assets.loadDataUrl.bind(ctx.assets);
    ctx.assets.loadDataUrl = async (path: string) => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      return load(path);
    };
    measureInBackground(ctx);
    const t0 = Date.now();
    await measureSettled(ctx, 40);
    expect(Date.now() - t0).toBeLessThan(250);
    expect(session.doc.style.refs.some((r) => r.fp)).toBe(false);
    await measureSettled(ctx);
    expect(session.doc.style.refs.every((r) => r.fp)).toBe(true);
    await ctx.settled();
  });

  it('nothing running: no wait at all', async () => {
    const session = newSession(ledDoc([D1]));
    const ctx = testContext(session, { caps: ON });
    const t0 = Date.now();
    await measureSettled(ctx);
    expect(Date.now() - t0).toBeLessThan(50);
  });
});
