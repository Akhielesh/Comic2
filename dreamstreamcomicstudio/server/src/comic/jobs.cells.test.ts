// @vitest-environment node
// Drawn to the layout (LAY-2; docs/features/page-compositions.md § LAY-2) on a real render run with fakes (no network,
// nothing spent, synthetic docs and synthetic drawings): a composed page is drawn from its grey cells guide and lands in
// ONE commit — the drawing, its cuts by 'guide' and the page shown in its cells; a drawing that didn't follow its layout
// lands as drawn with a notice, one image call, never retried, nothing more spent; the gate quotes what the client
// quotes (the guide's reference included); a redraw keeps the old drawing's cuts in History; the guide's cuts are
// path-guarded (they never land on another drawing); with composed pages off the page draws from its row sentence.
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities.js';
import { cellsOf, growCells, pointInCell, type Cell } from '../../../shared/comic/composition/cells.js';
import { artModeOf, type Box, type CellShape, type ComicDoc } from '../../../shared/comic/doc.js';
import { applyOp, type DocOp } from '../../../shared/comic/ops.js';
import { quoteRenderPages } from '../../../shared/comic/plan.js';
import { JOB_TIMINGS, estimateSpendAction, runAction } from './jobs.js';
import { opsOf, newSession, plannedDoc, testContext, fakeImages, type TestContext } from './orchestrator.fakes.js';
import { CELLS_GUIDE_LINE, LAYOUT_GUIDE_LABEL } from './prompts.js';
import { checkRenderSafety, onRenderVerdict } from './safety/index.js';
import { StudioError } from './types.js';
import type { ImageRequest } from './types.js';
import { analyzePageRender } from './vision.js';
import { pasteRegion } from './panelize/raster.js';

vi.mock('./vision.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./vision.js')>();
  return { ...actual, analyzePageRender: vi.fn(actual.analyzePageRender) };
});
vi.mock('./safety/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./safety/index.js')>();
  return { ...actual, onRenderVerdict: vi.fn(actual.onRenderVerdict), checkRenderSafety: vi.fn(actual.checkRenderSafety) };
});
vi.mock('./panelize/raster.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./panelize/raster.js')>();
  return { ...actual, pasteRegion: vi.fn(actual.pasteRegion) };
});

const TIMINGS = { ...JOB_TIMINGS };
const GUIDE_ENV = process.env.COMIC_LAYOUT_GUIDE;
beforeEach(() => {
  delete process.env.COMIC_LAYOUT_GUIDE;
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
  if (GUIDE_ENV === undefined) delete process.env.COMIC_LAYOUT_GUIDE;
  else process.env.COMIC_LAYOUT_GUIDE = GUIDE_ENV;
  vi.restoreAllMocks();
});

const ON = { ...DEFAULT_CAPS, composedPages: true };
const OFF = { ...DEFAULT_CAPS, composedPages: false };

/** plannedDoc lettered over the art, page 1 composed as "Offset two + wide" (a cells entry: its frames are planned). */
const cellsDoc = (): ComicDoc => {
  const doc = plannedDoc();
  doc.format = { ...doc.format, lettering: 'overlay', layoutFamily: 'manga' };
  doc.cast = doc.cast.map((c) => ({ ...c, artSource: 'artwork' as const }));
  return applyOp(doc, { op: 'page_composition', pageId: 'pg_1', composition: { id: 'offset-trio', v: 1, by: 'person' } });
};

// ── Synthetic drawings ──────────────────────────────────────────────────────────────────────────────────────────
/** A drawn picture: strong shading in every direction (what a model paints into a cell). */
const picture = (x: number, y: number) => 95 + Math.round(70 * Math.sin(x / 5) * Math.cos(y / 7));
const sizeOf = (aspect: string): { w: number; h: number } => {
  const [a, b] = aspect.split(':').map(Number);
  const w = 512;
  return { w, h: Math.round((w * (b || 1)) / (a || 1)) };
};
const paint = (px: Uint8Array, W: number, H: number, box: Box, shape: CellShape | undefined) => {
  for (let y = Math.max(0, Math.floor(box.y * H)); y < Math.min(H, Math.ceil((box.y + box.h) * H)); y += 1) {
    for (let x = Math.max(0, Math.floor(box.x * W)); x < Math.min(W, Math.ceil((box.x + box.w) * W)); x += 1) {
      if (pointInCell(box, shape, (x + 0.5) / W, (y + 0.5) / H)) px[y * W + x] = picture(x, y);
    }
  }
};
const png = async (px: Uint8Array, w: number, h: number) =>
  `data:image/png;base64,${(await sharp(Buffer.from(px), { raw: { width: w, height: h, channels: 1 } }).png().toBuffer()).toString('base64')}`;
/** Every cell painted edge to edge, as the guide asks; white paper around. */
const followed = async (cells: readonly Cell[], aspect: string) => {
  const { w, h } = sizeOf(aspect);
  const px = new Uint8Array(w * h).fill(255);
  for (const c of growCells(cells)) paint(px, w, h, c.box, c.shape);
  return png(px, w, h);
};
/** A drawing that ignored its layout: one picture over the whole page, ink across every gutter. */
const ignored = async (aspect: string) => {
  const { w, h } = sizeOf(aspect);
  const px = new Uint8Array(w * h).fill(255);
  paint(px, w, h, { x: 0, y: 0, w: 1, h: 1 }, undefined);
  return png(px, w, h);
};

const isCellsCall = (req: ImageRequest) => req.prompt.includes(CELLS_GUIDE_LINE);

/** A run whose page drawings follow (or ignore) the page's cells. */
const runWith = async (doc: ComicDoc, opts: { caps?: typeof ON; follow?: boolean; session?: ReturnType<typeof newSession>; assets?: TestContext['assetsFake']; force?: boolean } = {}) => {
  const session = opts.session ?? newSession(doc);
  const cells = cellsOf(session.doc, session.doc.pages[0]);
  const images = fakeImages(async (req) => (isCellsCall(req) ? { dataUrl: opts.follow === false ? await ignored(req.aspect) : await followed(cells, req.aspect) } : undefined));
  const ctx = testContext(session, { caps: opts.caps ?? ON, images, ...(opts.assets ? { assets: opts.assets } : {}) });
  await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'], anchors: 'none', ...(opts.force ? { force: true } : {}) }, { confirmed: true });
  await ctx.settled();
  return { session, ctx, cells };
};

/** The one commit that put page 1's drawing in place. */
const renderCommit = (ctx: TestContext, path: string): DocOp[] | undefined =>
  ctx.events
    .filter((e): e is Extract<typeof e, { type: 'ops' }> => e.type === 'ops')
    .map((e) => e.ops)
    .find((ops) => ops.some((o) => o.op === 'render' && o.target.kind === 'page' && o.target.id === 'pg_1' && o.patch.asset?.path === path));

describe('a composed page drawn into its cells (composed pages on)', () => {
  it('is drawn from the grey cells guide and lands in one commit: the drawing, its cuts by guide, the page in its cells', async () => {
    const doc = cellsDoc();
    const planned = doc.pages[0].panels.map((p) => p.frame?.box);
    expect(planned.every(Boolean)).toBe(true);
    const { session, ctx } = await runWith(doc);

    const pageCalls = ctx.imagesFake.calls.filter(isCellsCall);
    expect(pageCalls).toHaveLength(1);
    expect(pageCalls[0].references.some((r) => r.label.includes(LAYOUT_GUIDE_LABEL))).toBe(true);
    expect(pageCalls[0].references.length).toBeLessThanOrEqual(pageCalls[0].spec.refs.total);

    const page = session.doc.pages[0];
    expect(page.render.status).toBe('ready');
    expect(page.render.cuts).toMatchObject({ by: 'guide', status: 'ok' });
    expect(page.render.cuts?.note).toBeUndefined();
    expect(page.artMode).toBe('panels');
    expect(page.panels.map((p) => p.frame?.box)).toEqual(planned);
    // Each cut is where the panel was drawn: within a hair of its planned frame.
    page.render.cuts!.cuts.forEach((c, i) => {
      for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(c.box[k] - planned[i]![k]), `${i} ${k}`).toBeLessThan(0.02);
    });

    const commit = renderCommit(ctx, page.render.asset!.path)!;
    expect(commit).toBeDefined();
    expect(commit.find((o) => o.op === 'page_cuts')).toMatchObject({ op: 'page_cuts', pageId: 'pg_1', path: page.render.asset!.path, cuts: { by: 'guide' } });
    expect(commit.find((o) => o.op === 'page_frames')).toMatchObject({ op: 'page_frames', pageId: 'pg_1', artMode: 'panels' });
    // Nothing else ever wrote page 1's cuts or frames: one moment, one Undo.
    const cutWrites = opsOf(ctx.events).filter((o) => (o.op === 'page_cuts' || o.op === 'page_frames') && o.pageId === 'pg_1');
    expect(cutWrites).toHaveLength(2);
  });

  it("a drawing that didn't follow lands as drawn and is marked on the result, in one sentence: one image call, never retried, nothing more spent", async () => {
    const ok = await runWith(cellsDoc());
    const off = await runWith(cellsDoc(), { follow: false });

    expect(off.ctx.imagesFake.calls.filter(isCellsCall)).toHaveLength(1);
    expect(off.ctx.imagesFake.calls).toHaveLength(ok.ctx.imagesFake.calls.length);
    expect(off.session.doc.spend.totalUsd).toBe(ok.session.doc.spend.totalUsd);

    const page = off.session.doc.pages[0];
    expect(page.render.status).toBe('ready');
    expect(page.render.cuts).toMatchObject({ by: 'guide', note: 'off' });
    expect(page.artMode).toBeUndefined();
    const last = off.session.doc.conversation.at(-1)!;
    expect(last.text).toMatch(/Have a look at page 1: it came out differently from the plan\.$/);
    // On the picture row, never on a card of its own.
    expect(last.cards!.find((c) => c.type === 'renders')).toMatchObject({ attention: [{ pageId: page.id, why: 'layout' }] });
    expect(last.cards!.some((c) => c.type === 'notice')).toBe(false);
    expect(JSON.stringify(ok.session.doc.conversation)).not.toMatch(/Have a look|"attention"/);
  });

  it('the gate quotes what the client quotes: one more reference for the guide', () => {
    const doc = cellsDoc();
    for (const byok of [false, true]) {
      const client = quoteRenderPages(doc, { byok, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride });
      const server = estimateSpendAction(doc, { type: 'render_pages' }, byok);
      expect(server.usd).toBe(client.usd);
      expect(server.lines).toEqual(client.lines);
      expect(client.cells?.pages).toBe(1);
    }
    const plain = plannedDoc();
    const q = quoteRenderPages(plain, { byok: false, tier: plain.settings.quality });
    expect(q.cells).toBeUndefined();
  });

  it("a redraw keeps the old drawing's cuts in History, and the guide's cuts never land on another drawing", async () => {
    const first = await runWith(cellsDoc());
    const firstPath = first.session.doc.pages[0].render.asset!.path;
    const firstCuts = first.session.doc.pages[0].render.cuts;
    const firstCutOp = renderCommit(first.ctx, firstPath)!.find((o) => o.op === 'page_cuts')!;

    const again = await runWith(first.session.doc, { session: first.session, assets: first.ctx.assetsFake, force: true });
    const page = again.session.doc.pages[0];
    expect(page.render.asset!.path).not.toBe(firstPath);
    expect(page.render.cuts).toMatchObject({ by: 'guide' });
    const kept = page.render.history.find((v) => v.path === firstPath);
    expect(kept?.cuts).toEqual(firstCuts);

    // Replaying the first drawing's cuts onto the page that now shows the redraw changes nothing (path-guarded).
    const replayed = applyOp(again.session.doc, firstCutOp);
    expect(replayed.pages[0].render.cuts).toEqual(page.render.cuts);
  });

  it('a redraw that comes out off goes back to one picture, as drawn', async () => {
    const first = await runWith(cellsDoc());
    expect(first.session.doc.pages[0].artMode).toBe('panels');
    const again = await runWith(first.session.doc, { session: first.session, assets: first.ctx.assetsFake, force: true, follow: false });
    const page = again.session.doc.pages[0];
    expect(page.render.cuts).toMatchObject({ by: 'guide', note: 'off' });
    expect(page.artMode).toBeUndefined();
  });
});

describe('an edit of a page drawn into its cells', () => {
  const editPage = async (first: Awaited<ReturnType<typeof runWith>>, region?: Box) => {
    // The fake drawing is a stand-in picture, so the marked area's paste-back is stubbed (it returns the page as it was).
    if (region) vi.mocked(pasteRegion).mockImplementationOnce(async (input) => ({ dataUrl: await input.base(), pasted: true }));
    const ctx = testContext(first.session, { caps: ON, assets: first.ctx.assetsFake });
    await runAction(ctx, { type: 'edit_page', pageId: 'pg_1', instruction: 'Make the lantern brighter.', ...(region ? { region } : {}) }, { confirmed: true });
    await ctx.settled();
    return first.session.doc.pages[0];
  };

  for (const [name, region] of [['a whole-page edit', undefined], ['a marked edit', { x: 0.1, y: 0.1, w: 0.3, h: 0.2 }]] as const) {
    it(`${name} keeps the guide cuts, so the edited page stays shown in its panels`, async () => {
      const first = await runWith(cellsDoc());
      const before = first.session.doc.pages[0];
      expect(artModeOf(before)).toBe('panels');
      const page = await editPage(first, region);
      expect(page.render.asset!.path).not.toBe(before.render.asset!.path);
      expect(page.render.origin).toBe('edit');
      expect(page.render.cuts).toEqual(before.render.cuts);
      expect(page.artMode).toBe('panels');
      expect(artModeOf(page)).toBe('panels');
      expect(page.panels.map((p) => p.frame?.box)).toEqual(before.panels.map((p) => p.frame?.box));
    });
  }

  it("an edit of a page that didn't follow its layout carries no cuts: it stays one picture, as before", async () => {
    const first = await runWith(cellsDoc(), { follow: false });
    expect(first.session.doc.pages[0].render.cuts?.note).toBe('off');
    const page = await editPage(first);
    expect(page.render.cuts).toBeUndefined();
    expect(artModeOf(page)).toBe('page');
  });
});

describe('composed pages off', () => {
  it('draws the page from its row sentence: no guide, no cuts by guide, shown as one picture', async () => {
    const doc = cellsDoc();
    const session = newSession(doc);
    const ctx = testContext(session, { caps: OFF });
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'], anchors: 'none' }, { confirmed: true });
    await ctx.settled();
    expect(ctx.imagesFake.calls.length).toBeGreaterThan(0);
    for (const call of ctx.imagesFake.calls) {
      expect(call.prompt).not.toContain(CELLS_GUIDE_LINE);
      expect(call.references.some((r) => r.label.includes(LAYOUT_GUIDE_LABEL))).toBe(false);
    }
    const page = session.doc.pages[0];
    expect(page.render.status).toBe('ready');
    expect(page.render.cuts?.by).not.toBe('guide');
    expect(page.artMode).toBeUndefined();
  });
});
