// @vitest-environment node
// Fix one panel end to end (docs/features/pro-edit.md § Fix one panel): the real hooks (actions/panelFix.ts), the real
// crop and paste (panelize/raster.ts), the real job runner and the real Director tool, with fake image, vision and
// language-model clients only. A tap starts at once and states its price (an allowance share for governed people, never
// "$"); only the panel's pixels change; a new version is saved (origin 'edit', its parent kept) and Undo puts the parent
// back; the lettering is untouched and the page check speaks for that panel only. A Director-started fix always waits
// for Approve. Synthetic docs and images only; no paid call.

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities.js';
import { findPage, type AspectRatio, type AssetRef, type Balloon, type ComicDoc, type PanelCuts, type QcReport } from '../../../shared/comic/doc.js';
import { aspectRatioOf } from '../../../shared/comic/models.js';
import type { PriceBook } from '../../../shared/comic/modelLock.js';
import { panelEditBounds } from '../../../shared/comic/panelEdit.js';
import { panelCheckPendingLine, panelFixJobs } from '../../../shared/comic/panelFix.js';
import { cropReach, extendBox } from '../../../shared/comic/panelize/reach.js';
import { estimateDocJobs } from '../../../shared/comic/plan.js';
import { decodeImageDataUrl } from './assets.js';
import { runDirectorTurn } from './director.js';
import { JOB_TIMINGS, estimateSpendAction, runAction, startAction } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext } from './orchestrator.fakes.js';
import { checkRenderSafety, onRenderVerdict } from './safety/index.js';
import { buildTurnToolset, createDirectorTurn } from './tools.js';
import { toolGroups } from './tools/index.js';
import { fixPanelTool } from './tools/layout.js';
import { analyzePageRender } from './vision.js';

vi.mock('./vision.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./vision.js')>();
  return { ...actual, analyzePageRender: vi.fn(actual.analyzePageRender) };
});
vi.mock('./safety/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./safety/index.js')>();
  return { ...actual, onRenderVerdict: vi.fn(actual.onRenderVerdict), checkRenderSafety: vi.fn(actual.checkRenderSafety) };
});

const W = 120;
const H = 180;
const BASE = [20, 80, 140] as const;
const FIXED = [210, 110, 40] as const;

const own = (name: string) => `u/user-1/p/proj-1/img/${name}.webp`;
const drawn = (name: string, extra: Partial<AssetRef> = {}): AssetRef => ({ path: own(name), source: 'generated', at: 1, w: W, h: H, safety: { assessed: 'G', at: 1 }, ...extra });
const solid = async (w: number, h: number, [r, g, b]: readonly number[]) =>
  `data:image/png;base64,${(await sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer()).toString('base64')}`;
const pixelsOf = async (dataUrl: string) => sharp(decodeImageDataUrl(dataUrl).buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true });

/** The frames the person confirmed: one wide panel on top, two below (panel 2 is the bottom left). */
const BOXES = [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }];
const USER_CUTS: PanelCuts = {
  status: 'ok',
  by: 'user',
  at: 1,
  cuts: BOXES.map((box, i) => ({ panelId: `pn_1_${i + 1}`, drawn: i + 1, box, conf: 1 }))
};
/** The page's check before the fix: a remark about panel 1 and one about panel 2. */
const PARENT_QC: QcReport = {
  score: 0.7,
  issues: ['Panel 1: the door is on the wrong side.', 'Panel 2: Maya has six fingers.'],
  checkedAt: 1,
  panelBoxes: BOXES,
  panelShapes: ['rect', 'rect', 'rect'],
  beats: [1, 2, 3],
  crosses: [],
  boxesFrom: 'vision'
};
/** What the fresh check reads on the fixed page (its own boxes must not replace the frames). */
const FRESH_QC: QcReport = {
  score: 0.92,
  issues: ['Panel 2: the hands read clearly now.', 'Panel 1: a new remark that must not replace the old one.'],
  checkedAt: 5,
  panelBoxes: [{ x: 0.2, y: 0.2, w: 0.1, h: 0.1 }]
};
const BALLOONS: Balloon[] = [{ lineId: 'ln_1_2', x: 0.08, y: 0.55, w: 0.3, tailX: 0.2, tailY: 0.7, pinned: true }];

/** plannedDoc with page 1 drawn at 120×180, its frames confirmed, checked, lettered; both sheets drawn. */
const fixableDoc = (): ComicDoc => {
  const doc = plannedDoc();
  doc.planStatus = 'approved';
  doc.cast = doc.cast.map((c) => ({ ...c, sheet: { status: 'ready', asset: drawn(`sheet-${c.id}`), history: [] } }));
  doc.pages[0] = { ...doc.pages[0], render: { status: 'ready', asset: drawn('p1'), history: [], qc: { ...PARENT_QC }, cuts: USER_CUTS }, balloons: BALLOONS };
  // Ask before every spend: a tap still starts at once (it is the direct ask).
  doc.settings = { ...doc.settings, confirm: 'always' };
  return doc;
};

const TIMINGS = { ...JOB_TIMINGS };
let aspects: AspectRatio[] = [];

/** A session whose page 1 drawing is real pixels, and an image model that answers with a solid crop at the asked shape. */
const setup = async (doc: ComicDoc = fixableDoc(), opts: Parameters<typeof testContext>[1] = {}) => {
  const session = newSession(doc);
  const ctx = testContext(session, opts);
  ctx.assetsFake.generatedSize = { w: W, h: H };
  ctx.assetsFake.files.set(own('p1'), await solid(W, H, BASE));
  const fixed = new Map<string, string>();
  ctx.imagesFake.behave = async (req) => {
    aspects.push(req.aspect);
    const w = 200;
    const h = Math.round(w / aspectRatioOf(req.aspect));
    const key = `${w}x${h}`;
    if (!fixed.has(key)) fixed.set(key, await solid(w, h, FIXED));
    return { dataUrl: fixed.get(key)! };
  };
  return { session, ctx };
};

const tap = { type: 'fix_panel' as const, pageId: 'pg_1', panelId: 'pn_1_2', mode: 'fix' as const, instruction: 'Fix the hands in this panel' };

beforeEach(() => {
  aspects = [];
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.saveRetryMs = 0;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(analyzePageRender).mockResolvedValue({ qc: { ...FRESH_QC }, balloons: [{ lineId: 'ln_1_2', x: 0.6, y: 0.9, w: 0.2 }] } as never);
  vi.mocked(onRenderVerdict).mockResolvedValue(undefined);
  vi.mocked(checkRenderSafety).mockResolvedValue(undefined);
});
afterEach(() => {
  Object.assign(JOB_TIMINGS, TIMINGS);
  vi.restoreAllMocks();
  vi.mocked(analyzePageRender).mockReset();
});

describe('a tapped fix: starts at once, states its price, redraws only that panel', () => {
  it('only panel 2 changes (every other pixel byte for byte), as a new version with its parent; lettering stays; the check is that panel only', async () => {
    const { session, ctx } = await setup();
    const started = await startAction(ctx, tap, { confirmed: true });
    expect(started.outcome.status).toBe('started');
    // The price in their own money words, on the model that draws it.
    expect(started.outcome.message).toMatch(/^Started drawing a fix of panel 2 on page 1 \(≈ \$\d+\.\d{2,4} on /);
    expect(session.doc.gate).toBeNull();
    await started.done;

    // One image call: the 'panel' job, Image 1 the crop, Image 2 the page.
    expect(ctx.imagesFake.calls).toHaveLength(1);
    expect(ctx.billingFake.reserves.filter((r) => r.operation.startsWith('comic.image'))).toEqual([expect.objectContaining({ operation: 'comic.image.panel' })]);
    const refs = ctx.imagesFake.calls[0].references;
    expect(refs.slice(0, 2).map((r) => r.label)).toEqual(['PANEL TO FIX', 'CURRENT PAGE']);
    const crop = await sharp(decodeImageDataUrl(refs[0].dataUrl!).buffer).metadata();
    // Panel 2 (60×90 px) with 4% context, clipped at the left and bottom edges of the page: ≈65×97.
    expect(crop.width).toBeGreaterThanOrEqual(64);
    expect(crop.width).toBeLessThanOrEqual(66);
    expect(crop.height).toBeGreaterThanOrEqual(96);
    expect(crop.height).toBeLessThanOrEqual(98);
    expect(refs[1].dataUrl).toBe(ctx.assetsFake.files.get(own('p1')));

    // Lossless: inside panel 2 the fix, everywhere else the page as it was.
    const page = findPage(session.doc, 'pg_1')!;
    expect(page.render.asset!.path).not.toBe(own('p1'));
    const { data, info } = await pixelsOf(ctx.assetsFake.files.get(page.render.asset!.path)!);
    expect([info.width, info.height]).toEqual([W, H]);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const at = (y * W + x) * 3;
        expect([data[at], data[at + 1], data[at + 2]], `${x},${y}`).toEqual(x < 60 && y >= 90 ? [...FIXED] : [...BASE]);
      }
    }

    // A new version: origin edit, the parent kept in history, the frames as they were.
    expect(page.render).toMatchObject({ status: 'ready', origin: 'edit', parentPath: own('p1'), cuts: USER_CUTS });
    expect(page.render.history.map((v) => v.path)).toContain(own('p1'));
    // Overlay lettering untouched (the check's own balloon reading is not applied).
    expect(page.balloons).toEqual(BALLOONS);
    // The check ran once and speaks for panel 2 and the page; the frames and panel 1's remark stay the parent's.
    expect(analyzePageRender).toHaveBeenCalledTimes(1);
    expect(page.render.qc).toMatchObject({ score: 0.92, panelBoxes: BOXES, panelShapes: ['rect', 'rect', 'rect'], boxesFrom: 'vision' });
    expect(page.render.qc!.issues).toEqual(['Panel 2: the hands read clearly now.', 'Panel 1: the door is on the wrong side.']);
    // The receipt names the panel.
    expect(session.doc.spend.entries.find((e) => e.usd > 0)!.label).toMatch(/^Panel 2 on page 1/);
  });

  it('Undo (restore the earlier take, free) puts the parent back with its own check and frames; the fix stays in History', async () => {
    const { session, ctx } = await setup();
    await (await startAction(ctx, tap, { confirmed: true })).done;
    const fixedPath = findPage(session.doc, 'pg_1')!.render.asset!.path;
    await runAction(ctx, { type: 'restore_render', target: { kind: 'page', id: 'pg_1' }, path: own('p1') }, { confirmed: false });
    const page = findPage(session.doc, 'pg_1')!;
    expect(page.render.asset!.path).toBe(own('p1'));
    expect(page.render.qc).toMatchObject({ score: PARENT_QC.score, issues: PARENT_QC.issues });
    expect(page.render.cuts).toEqual(USER_CUTS);
    expect(page.render.history.map((v) => v.path)).toContain(fixedPath);
    expect(page.balloons).toEqual(BALLOONS);
    expect(ctx.imagesFake.calls).toHaveLength(1);
  });

  it('a second fix of another panel starts from the fixed page (its parent), and still only that panel changes', async () => {
    const { session, ctx } = await setup();
    await (await startAction(ctx, tap, { confirmed: true })).done;
    const first = findPage(session.doc, 'pg_1')!.render.asset!.path;
    await (await startAction(ctx, { ...tap, panelId: 'pn_1_3', mode: 'redraw', instruction: undefined }, { confirmed: true })).done;
    const page = findPage(session.doc, 'pg_1')!;
    expect(page.render.parentPath).toBe(first);
    expect(ctx.imagesFake.calls).toHaveLength(2);
    // Redraw: a new take of the same moment, said so in the prompt.
    expect(ctx.imagesFake.calls[1].prompt).toMatch(/^Draw panel 3 in Image 1, a bounded comic panel crop, again as a new take of the same moment/);
    const { data } = await pixelsOf(ctx.assetsFake.files.get(page.render.asset!.path)!);
    for (let y = 0; y < H; y += 3) {
      for (let x = 0; x < W; x += 3) {
        const at = (y * W + x) * 3;
        expect([data[at], data[at + 1], data[at + 2]], `${x},${y}`).toEqual(y >= 90 ? [...FIXED] : [...BASE]);
      }
    }
  });

  it('governed (DreamStream’s allowance): the start states a share of the allowance, never "$"', async () => {
    const { session, ctx } = await setup(fixableDoc(), { caps: { ...DEFAULT_CAPS } });
    const started = await startAction(ctx, tap, { confirmed: true });
    expect(started.outcome.status).toBe('started');
    expect(started.outcome.message).toMatch(/^Started drawing a fix of panel 2 on page 1 \(/);
    expect(started.outcome.message).not.toMatch(/\$|¢|cents?\b/);
    await started.done;
    for (const m of session.doc.conversation) expect(m.text).not.toContain('$');
  });

  it('the balance check still stops a tap: over the budget it waits at a gate, nothing drawn or reserved', async () => {
    const doc = fixableDoc();
    doc.settings = { ...doc.settings, budgetUsd: 0.001 };
    const { session, ctx } = await setup(doc);
    const started = await startAction(ctx, tap, { confirmed: true });
    expect(started.outcome.status).toBe('gated');
    expect(session.doc.gate!.reason).toBe('budget');
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(ctx.billingFake.reserves).toHaveLength(0);
  });

  it('frames from the page check alone (no confirmed cuts): the fixed version keeps checked edges at once, before its own check returns', async () => {
    const doc = fixableDoc();
    doc.pages[0] = { ...doc.pages[0], render: { ...doc.pages[0].render, cuts: undefined } };
    expect(panelEditBounds(doc.pages[0], 2).ok).toBe(true);
    const { session, ctx } = await setup(doc);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    vi.mocked(analyzePageRender).mockImplementation(async () => {
      await held;
      return { qc: { ...FRESH_QC }, balloons: [] } as never;
    });
    const started = await startAction(ctx, tap, { confirmed: true });
    await vi.waitFor(() => expect(analyzePageRender).toHaveBeenCalledTimes(1), { timeout: 5000 });
    // Saved, its check still out: every panel's edges are still checked (the pending report carries the frames), so a
    // second tap, the board's targets and the editor keep working; the report says panel 2 is not checked yet.
    const saved = findPage(session.doc, 'pg_1')!;
    expect(saved.render.asset!.path).not.toBe(own('p1'));
    expect(saved.render.cuts).toBeUndefined();
    for (const n of [1, 2, 3]) expect(panelEditBounds(saved, n)).toMatchObject({ ok: true, box: BOXES[n - 1] });
    expect(saved.render.qc!.issues[0]).toBe(panelCheckPendingLine(2));
    expect(saved.render.qc!.issues).not.toContain('Panel 2: Maya has six fingers.');
    // The check returns: scoped onto the parent's report (not the pending one), the frames still the parent's.
    release();
    await started.done;
    const page = findPage(session.doc, 'pg_1')!;
    expect(page.render.qc).toMatchObject({ score: 0.92, panelBoxes: BOXES, boxesFrom: 'vision' });
    expect(page.render.qc!.issues).toEqual(['Panel 2: the hands read clearly now.', 'Panel 1: the door is on the wrong side.']);
    for (const n of [1, 2, 3]) expect(panelEditBounds(page, n).ok).toBe(true);
  });

  it('an older page with no stored shape: the fixed version keeps none (never the crop’s), and no "Came back" remark', async () => {
    // Panel 1 is wide (120×90 of a 120×180 page): its crop's shape is nothing like the page's.
    const wide = { ...tap, panelId: 'pn_1_1' };
    const { session, ctx } = await setup();
    expect(findPage(session.doc, 'pg_1')!.render.aspect).toBeUndefined();
    await (await startAction(ctx, wide, { confirmed: true })).done;
    expect(aspects[0]).not.toBe('2:3');
    const page = findPage(session.doc, 'pg_1')!;
    expect(page.render.asset!.path).not.toBe(own('p1'));
    expect(page.render.aspect).toBeUndefined();
    expect(page.render.qc!.issues.some((i) => /^Came back/.test(i))).toBe(false);
    // With a stored shape, the version keeps the page's.
    const shaped = fixableDoc();
    shaped.pages[0] = { ...shaped.pages[0], render: { ...shaped.pages[0].render, aspect: '2:3' } };
    const second = await setup(shaped);
    await (await startAction(second.ctx, wide, { confirmed: true })).done;
    expect(findPage(second.session.doc, 'pg_1')!.render.aspect).toBe('2:3');
  });

  it('frames moved while it drew: the fix is not placed, the newer frames and page stay, and the charge is said honestly', async () => {
    const { session, ctx } = await setup();
    const draw = ctx.imagesFake.behave!;
    ctx.imagesFake.behave = async (req, i) => {
      // The person drags panel 2's frame while the panel is out.
      const moved: PanelCuts = { ...USER_CUTS, at: 2, cuts: USER_CUTS.cuts.map((c) => (c.panelId === 'pn_1_2' ? { ...c, box: { x: 0, y: 0.55, w: 0.45, h: 0.45 } } : c)) };
      session.commit([{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { cuts: moved } }], { origin: 'user' });
      return draw(req, i);
    };
    await (await startAction(ctx, tap, { confirmed: true })).done;
    const page = findPage(session.doc, 'pg_1')!;
    expect(page.render.asset!.path).toBe(own('p1'));
    expect(page.render.cuts!.cuts.find((c) => c.panelId === 'pn_1_2')!.box).toEqual({ x: 0, y: 0.55, w: 0.45, h: 0.45 });
    expect(page.render.error).toMatch(/couldn't be put into the page\. Nothing on the page changed/);
    expect(session.doc.spend.entries.some((e) => /not placed/.test(e.label))).toBe(true);
    expect(page.balloons).toEqual(BALLOONS);
  });
});

describe('a directed redraw (owner decision 15): the longer page check, priced in its quote, says what was followed', () => {
  const directed = { type: 'fix_panel' as const, pageId: 'pg_1', panelId: 'pn_1_2', mode: 'redraw' as const, instruction: 'CLOSE-UP: head and shoulders fill the panel.', picks: ['shot:close_up'] };

  it('the quote carries the longer check exactly as the client prices it; a plain fix does not', () => {
    const doc = fixableDoc();
    const plain = estimateDocJobs(doc, panelFixJobs(), { byok: true }).usd;
    const longer = estimateDocJobs(doc, panelFixJobs(), { byok: true, directedCheck: true }).usd;
    expect(longer).toBeGreaterThan(plain);
    expect(estimateSpendAction(doc, directed, true).usd).toBe(longer);
    expect(estimateSpendAction(doc, tap, true).usd).toBe(plain);
  });

  it('runs the v2 check with the framing item whatever COMIC_QC_V2 says, and the take records what it followed', async () => {
    const env = process.env.COMIC_QC_V2;
    delete process.env.COMIC_QC_V2;
    try {
      vi.mocked(analyzePageRender).mockResolvedValue({
        qc: { ...FRESH_QC },
        balloons: [],
        read: { framing: [{ panel: 2, shot: 'medium' }], acting: [] }
      } as never);
      const { session, ctx } = await setup();
      const started = await startAction(ctx, directed, { confirmed: true });
      expect(started.outcome.status).toBe('started');
      await started.done;
      await ctx.settled();
      const args = vi.mocked(analyzePageRender).mock.calls.at(-1)![0] as { qcV2?: { framing?: boolean } };
      expect(args.qcV2?.framing).toBe(true);
      const page = findPage(session.doc, 'pg_1')!;
      expect(page.render.change).toMatchObject({ kind: 'direct', panelIds: ['pn_1_2'], picks: ['shot:close_up'], followed: [{ pick: 'shot:close_up', words: 'close-up', result: 'close' }] });
      // A plain fix keeps today's check (no framing, nothing followed).
      vi.mocked(analyzePageRender).mockClear();
      const again = await startAction(ctx, { ...tap, panelId: 'pn_1_3' }, { confirmed: true });
      await again.done;
      await ctx.settled();
      const plainArgs = vi.mocked(analyzePageRender).mock.calls.at(-1)![0] as { qcV2?: unknown };
      expect(plainArgs.qcV2).toBeUndefined();
    } finally {
      if (env === undefined) delete process.env.COMIC_QC_V2;
      else process.env.COMIC_QC_V2 = env;
    }
  });
});

describe('a page shown in its frames (release review: drawn to its layout, or made editable)', () => {
  /** Page 1 drawn into its cells: the guide's cuts (ok) and each panel shown in its cell, with no vision check. */
  const GUIDE_CUTS: PanelCuts = { ...USER_CUTS, by: 'guide', cuts: USER_CUTS.cuts.map((c) => ({ ...c, conf: 0.92 })) };
  const CELLS = [{ x: 0.04, y: 0.04, w: 0.92, h: 0.44 }, { x: 0.04, y: 0.52, w: 0.44, h: 0.44 }, { x: 0.52, y: 0.52, w: 0.44, h: 0.44 }];
  const cellsDoc = (cuts: PanelCuts = GUIDE_CUTS): ComicDoc => {
    const doc = fixableDoc();
    const page = doc.pages[0];
    doc.pages[0] = { ...page, artMode: 'panels', render: { ...page.render, qc: undefined, cuts }, panels: page.panels.map((p, i) => ({ ...p, frame: { box: { ...CELLS[i] } } })) };
    return doc;
  };

  it("a guide-cut panel is fixed inside its cut of the drawing: only its pixels change, the frames and the guide's cuts stay", async () => {
    const { session, ctx } = await setup(cellsDoc());
    expect(panelEditBounds(findPage(session.doc, 'pg_1')!, 2)).toEqual({ ok: true, box: BOXES[1] });
    const started = await startAction(ctx, tap, { confirmed: true });
    expect(started.outcome.status).toBe('started');
    await started.done;
    expect(ctx.imagesFake.calls).toHaveLength(1);
    const page = findPage(session.doc, 'pg_1')!;
    expect(page.render.asset!.path).not.toBe(own('p1'));
    const { data } = await pixelsOf(ctx.assetsFake.files.get(page.render.asset!.path)!);
    for (let y = 0; y < H; y += 3) {
      for (let x = 0; x < W; x += 3) {
        const at = (y * W + x) * 3;
        expect([data[at], data[at + 1], data[at + 2]], `${x},${y}`).toEqual(x < 60 && y >= 90 ? [...FIXED] : [...BASE]);
      }
    }
    // Still shown in its frames, each where it was, cut by the guide as before: the frame shows the fixed panel.
    expect(page.artMode).toBe('panels');
    expect(page.panels.map((p) => p.frame?.box)).toEqual(CELLS);
    expect(page.render.cuts).toMatchObject({ status: 'ok', by: 'guide', cuts: GUIDE_CUTS.cuts });
    for (const n of [1, 2, 3]) expect(panelEditBounds(page, n).ok).toBe(true);
    expect(page.balloons).toEqual(BALLOONS);
  });

  it('a page made editable from detected cuts is refused in words before anything is drawn or reserved', async () => {
    const { session, ctx } = await setup(cellsDoc({ ...USER_CUTS, by: 'detect' }));
    const started = await startAction(ctx, tap, { confirmed: true });
    expect(started.outcome).toMatchObject({ status: 'blocked', message: expect.stringMatching(/^This panel's edges on the drawing aren't confirmed yet\./) });
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(ctx.billingFake.reserves).toHaveLength(0);
    expect(findPage(session.doc, 'pg_1')!.render.asset!.path).toBe(own('p1'));
  });
});

describe('Redraw panel N to fit (LAY-3: a frame reshaped by hand past its drawing)', () => {
  /** Page 1 shown in frames, panel 2's frame narrowed by hand: its picture no longer fits it. */
  const reshapedDoc = (): ComicDoc => {
    const doc = fixableDoc();
    const page = doc.pages[0];
    doc.pages[0] = { ...page, artMode: 'panels', panels: page.panels.map((p, i) => ({ ...p, frame: { box: i === 1 ? { x: 0, y: 0.5, w: 0.3, h: 0.5 } : { ...BOXES[i] } } })) };
    return doc;
  };
  const fit = { type: 'fix_panel' as const, pageId: 'pg_1', panelId: 'pn_1_2', mode: 'extend' as const };

  it('a tap starts at once and states its price; the panel is drawn into its cut grown to the frame, which becomes its cut', async () => {
    const { session, ctx } = await setup(reshapedDoc());
    const before = findPage(session.doc, 'pg_1')!;
    expect(cropReach(session.doc, before, 'pn_1_2')!.fits).toBe(false);
    const want = extendBox(session.doc, before, 'pn_1_2');
    if (want.ok === false) throw new Error(want.reason);
    const started = await startAction(ctx, fit, { confirmed: true });
    expect(started.outcome.status).toBe('started');
    expect(started.outcome.message).toMatch(/^Started drawing panel 2 on page 1 redrawn to its new shape \(≈ \$\d+\.\d{2,4} on /);
    await started.done;
    expect(ctx.imagesFake.calls).toHaveLength(1);
    expect(ctx.imagesFake.calls[0].prompt).toMatch(/^Panel 2 in Image 1, a bounded comic panel crop, has a new shape: draw it again to fill the whole marked box/);
    const page = findPage(session.doc, 'pg_1')!;
    expect(page.render).toMatchObject({ status: 'ready', origin: 'edit', parentPath: own('p1') });
    const cuts = page.render.cuts!.cuts;
    expect(cuts.find((c) => c.panelId === 'pn_1_2')!.box).toEqual(want.box);
    expect(cuts.find((c) => c.panelId === 'pn_1_1')!.box).toEqual(BOXES[0]);
    expect(cuts.find((c) => c.panelId === 'pn_1_3')!.box).toEqual(BOXES[2]);
    // The frame shows its whole picture again.
    expect(cropReach(session.doc, page, 'pn_1_2')!.keep).toBeGreaterThan(0.97);
    expect(page.balloons).toEqual(BALLOONS);
  });

  it('refuses before any spend, in plain words: a frame that already fits, a page not in frames, a marked area', async () => {
    const { session, ctx } = await setup(reshapedDoc());
    const fits = await startAction(ctx, { ...fit, panelId: 'pn_1_1' }, { confirmed: true });
    expect(fits.outcome).toMatchObject({ status: 'blocked', message: 'Panel 1 already fits its drawing. Nothing was drawn or charged.' });
    const region = await startAction(ctx, { ...fit, region: { x: 0.05, y: 0.6, w: 0.1, h: 0.1 } }, { confirmed: true });
    expect(region.outcome.message).toBe('Redrawing panel 2 to fit takes the whole panel. Nothing was drawn or charged.');
    const flat = await setup(fixableDoc());
    const asDrawn = await startAction(flat.ctx, fit, { confirmed: true });
    expect(asDrawn.outcome.message).toBe('Page 1 is not shown in frames. Make its panels editable first (free).');
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(flat.ctx.imagesFake.calls).toHaveLength(0);
    expect(ctx.billingFake.reserves.filter((r) => r.operation.startsWith('comic.image'))).toHaveLength(0);
    expect(findPage(session.doc, 'pg_1')!.render.asset!.path).toBe(own('p1'));
  });

  it('Director-started ("make panel 2 fit its new frame") waits for Approve, with no image call', async () => {
    const llm = scriptedLlm({ director: [{ text: '', toolCalls: [{ id: 'c1', name: 'fix_panel', arguments: JSON.stringify({ page: 1, panel: 2, mode: 'fit' }) }] }, { text: 'Ready for your Approve.' }] });
    const doc = reshapedDoc();
    doc.settings = { ...doc.settings, confirm: 'never' };
    const { session, ctx } = await setup(doc, { llm });
    await runDirectorTurn(ctx, { text: 'redraw panel 2 on page 1 to fit its new frame', attachments: [] });
    const gate = session.doc.gate!;
    expect(gate).toMatchObject({ reason: 'redraw', title: 'Redraw panel 2 on page 1 to its new shape?' });
    expect(gate.action).toMatchObject({ type: 'fix_panel', panelId: 'pn_1_2', mode: 'extend' });
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });
});

describe('the chip price is the gate price (one job list, shared)', () => {
  const prices: PriceBook = { unit: (_m, res) => ({ usd: res === '2K' ? 0.05 : res === '1K' ? 0.03 : 0.02, basis: 'list' }), qcUsd: 0.004 };
  for (const locked of [false, true]) {
    for (const byok of [false, true]) {
      it(`${locked ? 'model locked' : 'before the lock'}, ${byok ? 'own key' : 'allowance or card'}: estimateSpendAction = estimateDocJobs(panelFixJobs())`, () => {
        const doc = fixableDoc();
        if (locked) doc.imageModel = { modelId: 'nano-banana-2.1', lockedAt: 1, origin: 'first_render' };
        for (const book of [undefined, prices]) {
          const server = estimateSpendAction(doc, tap, byok, book);
          const client = estimateDocJobs(doc, panelFixJobs(), { byok, ...(book ? { prices: book } : {}) });
          expect(client.usd).toBe(server.usd);
          expect(client.imageCount).toBe(1);
          expect(server.usd).toBeGreaterThan(0);
        }
      });
    }
  }
});

describe('a Director-started fix (the fix_panel tool) always waits for Approve', () => {
  const toolCall = (args: Record<string, unknown>) => ({ text: '', toolCalls: [{ id: 'c1', name: 'fix_panel', arguments: JSON.stringify(args) }] });

  it('"fix the hands in panel 2 on page 1": offered, called, and stopped at a redraw gate — even with "never ask" — with no image call', async () => {
    const doc = fixableDoc();
    doc.settings = { ...doc.settings, confirm: 'never' };
    const llm = scriptedLlm({ director: [toolCall({ page: 1, panel: 2, instruction: 'Fix the hands' }), { text: 'That fix is ready for your Approve.' }] });
    const { session, ctx } = await setup(doc, { llm });
    await runDirectorTurn(ctx, { text: 'fix the hands in panel 2 on page 1', attachments: [] });
    expect(llm.calls[0].tools!.map((t) => t.function.name)).toContain('fix_panel');
    const gate = session.doc.gate!;
    expect(gate.reason).toBe('redraw');
    expect(gate.title).toBe('Fix panel 2 on page 1?');
    expect(gate.action).toMatchObject({ type: 'fix_panel', pageId: 'pg_1', panelId: 'pn_1_2', mode: 'fix', instruction: 'Fix the hands' });
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(ctx.billingFake.reserves.filter((r) => r.operation.startsWith('comic.image'))).toHaveLength(0);
    expect(findPage(session.doc, 'pg_1')!.render.asset!.path).toBe(own('p1'));
  });

  it('governed: the gate the Director opens reads in allowance words, never "$"', async () => {
    const { session, ctx } = await setup(fixableDoc(), {
      caps: { ...DEFAULT_CAPS },
      llm: scriptedLlm({ director: [toolCall({ page: 1, panel: 2, mode: 'redraw' }), { text: 'Ready when you are.' }] })
    });
    await runDirectorTurn(ctx, { text: 'redraw panel 2 on page 1', attachments: [] });
    const gate = session.doc.gate!;
    expect(gate).toMatchObject({ reason: 'redraw', title: 'Redraw panel 2 on page 1?' });
    expect(gate.summary).not.toContain('$');
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('offered only on a turn about one panel of a drawn page', () => {
    const names = (doc: ComicDoc, userText: string) =>
      buildTurnToolset(testContext(newSession(doc)), createDirectorTurn({ userText }), toolGroups()).tools.map((t) => t.spec.function.name);
    expect(names(fixableDoc(), 'fix the hands in panel 2 on page 1')).toContain('fix_panel');
    expect(names(fixableDoc(), 'make the last panel brighter')).toContain('fix_panel');
    expect(names(fixableDoc(), 'make the comic longer')).not.toContain('fix_panel');
    // Nothing drawn yet: nothing to fix.
    expect(names(plannedDoc(), 'fix panel 2 on page 1')).not.toContain('fix_panel');
  });

  it('the tool refuses what it cannot fix, in plain words, before any spend', async () => {
    const { session, ctx } = await setup();
    const tool = fixPanelTool(ctx, createDirectorTurn({ userText: 'fix panel 2' }));
    expect(await tool.execute({ page: 9, panel: 2, instruction: 'x' })).toContain('Pass a page number from 1 to 3.');
    expect(await tool.execute({ page: 2, panel: 1, instruction: 'x' })).toContain("Page 2 isn't drawn yet.");
    expect(await tool.execute({ page: 1, panel: 7, instruction: 'x' })).toContain('Page 1 has panels 1–3.');
    expect(await tool.execute({ page: 1, panel: 2 })).toContain("Say what to fix in panel 2, or use mode 'redraw'.");
    expect(session.doc.gate).toBeNull();
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });
});
