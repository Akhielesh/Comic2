// @vitest-environment node
// VIS-4 (Show it with a drawing) on the server: the pose figure's words always reach the prompt, its POSE GUIDE image
// only with COMIC_DRAW_GUIDES (rendered black on white at the panel's place, on the page or the crop), a person's own
// pose drawing as itself, at most two guides a job and the first to go, the version's record of what went, the page
// check's stick-figure rule, and a doc without a pose figure compiling byte for byte as before. Fake image, vision and
// language-model clients; synthetic docs and images; no paid call.

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { findPage, type AssetRef, type Character, type ComicDoc, type GuideRef, type PanelCuts, type QcReport } from '../../../../shared/comic/doc.js';
import { getImageModel, TIER_PRESETS } from '../../../../shared/comic/models.js';
import { faceFigure, flipFigure, J, moveJoint, packFigure, poseWords, presetFigure, unpackFigure } from '../../../../shared/comic/direct/pose/skeleton.js';
import { directEdit } from '../../../../shared/comic/direct/ops.js';
import { applyOps } from '../../../../shared/comic/ops.js';
import { partsOf, poseSaidHashOf } from '../../../../shared/comic/parts.js';
import { staleReasons } from '../../../../shared/comic/anchors.js';
import { JOB_TIMINGS, startAction } from '../jobs.js';
import { newSession, plannedDoc, testContext } from '../orchestrator.fakes.js';
import { compilePage, compilePanelFix, planPageReferences, poseReferencePath } from '../prompts.js';
import { analyzePageRender, GUIDE_MARKS_RUBRIC } from '../vision.js';
import { checkRenderSafety, onRenderVerdict } from '../safety/index.js';
import { boxOnCrop, poseCanvasOf, poseGuideSvg, renderPoseGuide } from './poseGuide.js';

vi.mock('../vision.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../vision.js')>();
  return { ...actual, analyzePageRender: vi.fn(actual.analyzePageRender) };
});
vi.mock('../safety/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../safety/index.js')>();
  return { ...actual, onRenderVerdict: vi.fn(actual.onRenderVerdict), checkRenderSafety: vi.fn(actual.checkRenderSafety) };
});

const W = 120;
const H = 180;
const own = (name: string) => `u/user-1/p/proj-1/img/${name}.webp`;
const DRAWING = 'u/user-1/p/proj-1/ref/pose-1.webp';
const drawn = (name: string): AssetRef => ({ path: own(name), source: 'generated', at: 1, w: W, h: H, safety: { assessed: 'G', at: 1 } });
const solid = async (w: number, h: number, [r, g, b]: readonly number[]) =>
  `data:image/png;base64,${(await sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer()).toString('base64')}`;
const BOXES = [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }];
const CUTS: PanelCuts = { status: 'ok', by: 'user', at: 1, cuts: BOXES.map((box, i) => ({ panelId: `pn_1_${i + 1}`, drawn: i + 1, box, conf: 1 })) };
const QC: QcReport = { score: 0.8, issues: [], checkedAt: 1, panelBoxes: BOXES, panelShapes: ['rect', 'rect', 'rect'], boxesFrom: 'vision' };
const POSE_DRAWING: GuideRef = { path: DRAWING, source: 'upload', at: 1, w: 512, h: 512, panelId: 'pn_1_2', castId: '', guide: 'pose', photo: false, safety: { assessed: 'G', at: 1 } };

/** plannedDoc (optionally with page 1 drawn); the first person in panel 2 posed with a figure (or their drawing). */
const posedDoc = (opts: { drawnPage?: boolean; drawing?: boolean; both?: boolean } = {}): ComicDoc => {
  const doc = plannedDoc();
  doc.planStatus = 'approved';
  doc.cast = doc.cast.map((c) => ({ ...c, sheet: { status: 'ready', asset: drawn(`sheet-${c.id}`), history: [] } }));
  const page = doc.pages[0];
  const panel = page.panels[1];
  const castId = panel.castIds[0];
  const figure = faceFigure(presetFigure('wave'), 'left');
  const cast: NonNullable<NonNullable<typeof panel.direction>['cast']> = opts.drawing
    ? { [castId]: { poseGuide: { v: 1, guide: DRAWING } } }
    : { [castId]: { pose: poseWords(figure), poseGuide: packFigure(figure) } };
  if (opts.both && panel.castIds[1]) cast[panel.castIds[1]] = { pose: 'running, facing right', poseGuide: packFigure(presetFigure('run')) };
  page.panels[1] = { ...panel, direction: { cast, by: 'user' }, userSet: { people: true } };
  if (opts.drawing) page.guides = [{ ...POSE_DRAWING, castId }];
  if (opts.drawnPage) page.render = { status: 'ready', asset: drawn('p1'), history: [], qc: { ...QC }, cuts: CUTS };
  doc.settings = { ...doc.settings, confirm: 'always' };
  return doc;
};

const spec = () => getImageModel(TIER_PRESETS.standard.model)!;

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.saveRetryMs = 0;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(analyzePageRender).mockResolvedValue({ qc: { score: 0.9, issues: [], checkedAt: 5 }, balloons: [] } as never);
  vi.mocked(onRenderVerdict).mockResolvedValue(undefined);
  vi.mocked(checkRenderSafety).mockResolvedValue(undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(analyzePageRender).mockReset();
});

describe('the page prompt and a pose', () => {
  it('always says the figure’s words; the POSE GUIDE image goes only with COMIC_DRAW_GUIDES, after the characters', () => {
    const doc = posedDoc();
    const page = doc.pages[0];
    const words = page.panels[1].direction!.cast![page.panels[1].castIds[0]].pose!;
    const off = compilePage(doc, page);
    expect(off.prompt).toContain(words);
    expect(off.references.some((r) => r.label.startsWith('POSE GUIDE'))).toBe(false);
    expect(off.posesWanted).toBeUndefined();
    const on = compilePage(doc, page, { poseGuides: true });
    const labels = on.references.map((r) => r.label);
    const at = labels.indexOf('POSE GUIDE for panel 2');
    expect(at).toBeGreaterThan(0);
    expect(on.references[at].path).toBe(poseReferencePath(page.panels[1].id, page.panels[1].castIds[0]));
    // Right after the characters' sheets.
    expect(labels.slice(0, at).every((l) => !/LOCATION|PREVIOUS|STYLE/.test(l))).toBe(true);
    expect(on.prompt).toMatch(/POSE GUIDE for panel 2\. A stick figure showing only how [A-Z]+ stands and faces\. Copy the pose and the camera's viewpoint; never draw its lines\./);
    expect(on.prompt).toContain(`pose as in POSE GUIDE (Image ${at + 1})`);
    expect(on.posesWanted).toBe(1);
  });

  it('a doc without a pose figure compiles byte for byte the same with the flag on or off', () => {
    const doc = plannedDoc();
    for (const page of doc.pages) expect(compilePage(doc, page, { poseGuides: true })).toEqual(compilePage(doc, page));
    const flipped = posedDoc();
    flipped.pages[0].panels[1] = { ...flipped.pages[0].panels[1], direction: undefined };
    expect(compilePage(flipped, flipped.pages[0], { poseGuides: true }).prompt).toBe(compilePage(flipped, flipped.pages[0]).prompt);
  });

  it('a person’s own pose drawing goes as itself (an author reference); at most two guides, and they are the first to go', () => {
    const doc = posedDoc({ drawing: true });
    const page = doc.pages[0];
    const on = compilePage(doc, page, { poseGuides: true });
    const guide = on.references.find((r) => r.label === 'POSE GUIDE for panel 2')!;
    expect(guide.path).toBe(DRAWING);
    expect(on.refPaths).toContain(DRAWING);
    expect(on.prompt).toMatch(/The author's drawing of how [A-Z]+ stands\. Copy only where bodies are and how they are posed; never its lines, style, faces or clothes\./);
    // Three posed people over two panels: two guides go.
    const crowd = posedDoc({ both: true });
    crowd.pages[0].panels[2] = { ...crowd.pages[0].panels[2], direction: { cast: { [crowd.pages[0].panels[2].castIds[0]]: { poseGuide: packFigure(presetFigure('sit')) } } } };
    expect(planPageReferences(crowd, crowd.pages[0], spec(), undefined, { poseGuides: true }).filter((r) => r.label.startsWith('POSE GUIDE'))).toHaveLength(2);
    // One slot short: the guide goes first; every other reference stays as it was.
    const all = planPageReferences(doc, page, spec(), undefined, { poseGuides: true });
    const tight = { ...spec(), refs: { ...spec().refs, total: all.length - 1 } };
    const refs = planPageReferences(doc, page, tight, undefined, { poseGuides: true });
    expect(refs.some((r) => r.label.startsWith('POSE GUIDE'))).toBe(false);
    expect(refs.map((r) => r.label)).toEqual(all.filter((r) => !r.label.startsWith('POSE GUIDE')).map((r) => r.label));
  });

  it('a panel redraw takes its posed people’s guides on the crop, said in the prompt', () => {
    const doc = posedDoc({ drawnPage: true });
    const page = doc.pages[0];
    const job = compilePanelFix(doc, page, { panelN: 2, mode: 'redraw', instruction: 'Draw it again.', panelBox: BOXES[1], panelCrop: { x: 0, y: 0.4, w: 0.6, h: 0.6 }, poseGuides: true });
    const labels = job.references.map((r) => r.label);
    expect(labels.slice(0, 2)).toEqual(['PANEL TO FIX', 'CURRENT PAGE']);
    expect(labels).toContain('POSE GUIDE for panel 2');
    expect(job.prompt).toMatch(/stands as in the POSE GUIDE \(Image \d\): copy the pose and which way they face, never its lines\./);
    const plain = compilePanelFix(doc, page, { panelN: 2, mode: 'redraw', instruction: 'Draw it again.', panelBox: BOXES[1], panelCrop: { x: 0, y: 0.4, w: 0.6, h: 0.6 } });
    expect(plain.references.some((r) => r.label.startsWith('POSE GUIDE'))).toBe(false);
  });
});

describe('the POSE GUIDE picture', () => {
  it('is drawn black on white at the panel’s place, on page canvases of three shapes (and its mirror for a right-to-left page)', { timeout: 30_000 }, async () => {
    for (const aspect of ['2:3', '3:2', '1:1'] as const) {
      const canvas = poseCanvasOf(aspect);
      expect(Math.max(canvas.width, canvas.height)).toBe(768);
      for (const figure of [presetFigure('run'), flipFigure(presetFigure('run'))]) {
        const box = { x: 0.5, y: 0.5, w: 0.5, h: 0.5 };
        const url = (await renderPoseGuide(packFigure(figure), aspect, box))!;
        const { data, info } = await sharp(Buffer.from(url.split(',')[1], 'base64')).raw().toBuffer({ resolveWithObject: true });
        expect([info.width, info.height]).toEqual([canvas.width, canvas.height]);
        let dark = 0;
        let outside = 0;
        let tint = 0;
        for (let y = 0; y < info.height; y += 1) {
          for (let x = 0; x < info.width; x += 1) {
            const i = (y * info.width + x) * info.channels;
            const r = data[i];
            // Grey only (anti-aliased black on white), never a colour.
            tint = Math.max(tint, Math.abs(r - data[i + 1]), Math.abs(data[i + 1] - data[i + 2]));
            if (r < 128) {
              dark += 1;
              if (x < info.width * 0.5 - 4 || y < info.height * 0.5 - 4) outside += 1;
            }
          }
        }
        expect(tint).toBeLessThanOrEqual(2);
        expect(dark).toBeGreaterThan(200);
        expect(outside).toBe(0);
      }
    }
    // A drawing is no figure: nothing to render (the drawing itself is sent).
    expect(poseGuideSvg({ v: 1, guide: DRAWING }, '2:3', { x: 0, y: 0, w: 1, h: 1 })).toBeNull();
    const onCrop = boxOnCrop({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.4, y: 0.4, w: 0.6, h: 0.6 });
    for (const [k, v] of Object.entries({ x: 1 / 6, y: 1 / 6, w: 5 / 6, h: 5 / 6 })) expect(onCrop[k as keyof typeof onCrop]).toBeCloseTo(v, 9);
  });
});

describe('a pose end to end', () => {
  const redraw = { type: 'fix_panel' as const, pageId: 'pg_1', panelId: 'pn_1_2', mode: 'redraw' as const, instruction: 'Draw panel 2 again.', picks: ['pose:figure'] };
  const setup = async (caps = { ...DEFAULT_CAPS, admin: true, drawGuides: true }) => {
    const session = newSession(posedDoc({ drawnPage: true }));
    const ctx = testContext(session, { caps });
    ctx.assetsFake.generatedSize = { w: W, h: H };
    ctx.assetsFake.files.set(own('p1'), await solid(W, H, [20, 80, 140]));
    ctx.imagesFake.behave = async () => ({ dataUrl: await solid(200, 300, [210, 110, 40]) });
    return { session, ctx };
  };

  it('a directed redraw sends the figure rendered on the crop, records it on the take, and the check looks for its lines', async () => {
    const { session, ctx } = await setup();
    const started = await startAction(ctx, redraw, { confirmed: true });
    expect(started.outcome.status).toBe('started');
    await started.done;
    const call = ctx.imagesFake.calls[0];
    const guide = call.references.find((r) => r.label === 'POSE GUIDE for panel 2')!;
    expect(guide.dataUrl).toMatch(/^data:image\/png;base64,/);
    const change = findPage(session.doc, 'pg_1')!.render.change;
    expect(change?.posesSent).toBe(1);
    expect(change?.posesDropped).toBeUndefined();
    // The pins' doodles are counted apart (the Change card's spot wording is for them only).
    expect(change?.guidesSent).toBeUndefined();
    expect(change?.guidesDropped).toBeUndefined();
    expect(analyzePageRender).toHaveBeenCalledWith(expect.objectContaining({ guided: true }));
    expect(GUIDE_MARKS_RUBRIC).toMatch(/a stick figure/);
  });

  it('a posed person past the two-guide cap is named on the take: their pose went in words', async () => {
    const doc = posedDoc({ drawnPage: true });
    const page = doc.pages[0];
    const panel = page.panels[1];
    // Three posed people in panel 2: two guides go, the third is named.
    const extra: Character[] = [
      { ...doc.cast[0], id: 'c_ana', name: 'Ana' },
      { ...doc.cast[0], id: 'c_lee', name: 'Lee' }
    ];
    doc.cast = [...doc.cast, ...extra];
    const posed = { c_ana: { pose: 'running, facing right', poseGuide: packFigure(presetFigure('run')) }, c_lee: { pose: 'sitting, facing us', poseGuide: packFigure(presetFigure('sit')) } };
    page.panels[1] = { ...panel, castIds: [...new Set([...panel.castIds, 'c_ana', 'c_lee'])], direction: { ...panel.direction!, cast: { ...panel.direction!.cast, ...posed } } };
    const session = newSession(doc);
    const ctx = testContext(session, { caps: { ...DEFAULT_CAPS, admin: true, drawGuides: true } });
    ctx.assetsFake.generatedSize = { w: W, h: H };
    ctx.assetsFake.files.set(own('p1'), await solid(W, H, [20, 80, 140]));
    ctx.imagesFake.behave = async () => ({ dataUrl: await solid(200, 300, [210, 110, 40]) });
    const started = await startAction(ctx, redraw, { confirmed: true });
    await started.done;
    expect(ctx.imagesFake.calls[0].references.filter((r) => r.label.startsWith('POSE GUIDE'))).toHaveLength(2);
    const change = findPage(session.doc, 'pg_1')!.render.change;
    expect(change?.posesSent).toBe(2);
    expect(change?.posesDropped).toEqual(['c_lee']);
    expect(change?.guidesDropped).toBeUndefined();
  });

  it('the take records each stance as it drew it: a figure moved without new words is a change only where its POSE GUIDE went', async () => {
    for (const guides of [true, false]) {
      const doc = posedDoc({ drawnPage: true });
      const page = doc.pages[0];
      page.render = { ...page.render, parts: partsOf(doc, page) };
      const session = newSession(doc);
      const ctx = testContext(session, { caps: { ...DEFAULT_CAPS, admin: guides, drawGuides: guides } });
      ctx.assetsFake.generatedSize = { w: W, h: H };
      ctx.assetsFake.files.set(own('p1'), await solid(W, H, [20, 80, 140]));
      ctx.imagesFake.behave = async () => ({ dataUrl: await solid(200, 300, [210, 110, 40]) });
      const started = await startAction(ctx, { ...redraw, instruction: 'In the panel: MAYA waving, facing left.' }, { confirmed: true });
      await started.done;
      const drawnDoc = session.doc;
      const drawnPage = findPage(drawnDoc, 'pg_1')!;
      const castId = drawnPage.panels[1].castIds[0];
      const one = drawnPage.panels[1].direction!.cast![castId];
      const stamped = drawnPage.render.parts!.panels!.pn_1_2.o![castId];
      expect(stamped === poseSaidHashOf(one.pose, one.poseGuide), guides ? 'with the guide: the full stance' : 'without: the words').toBe(!guides);
      expect(staleReasons(drawnDoc, drawnPage)).toEqual([]);
      // Drag the hips: the joints move, the words stay the same.
      const was = unpackFigure(one.poseGuide!)!;
      const moved = moveJoint(was, J.hips, { x: was.pts[J.hips].x + 0.06, y: was.pts[J.hips].y });
      expect(poseWords(moved)).toBe(one.pose);
      const r = directEdit(drawnDoc, { pageId: 'pg_1', panelId: 'pn_1_2' }, { kind: 'figure', castId, guide: packFigure(moved) });
      expect(r.ok).toBe(true);
      const after = applyOps(drawnDoc, r.ok ? r.ops : []);
      expect(after.pages[0].panels[1].direction!.cast![castId].poseGuide!.j).not.toEqual(one.poseGuide!.j);
      const reasons = staleReasons(after, findPage(after, 'pg_1')!).map((x) => x.part);
      expect(reasons, guides ? 'its POSE GUIDE showed the old figure' : 'its prompt had the same words').toEqual(guides ? ['pose'] : []);
    }
  });

  it('without COMIC_DRAW_GUIDES a pose shown only by the person’s own drawing waits, and the take names them', async () => {
    const session = newSession(posedDoc({ drawnPage: true, drawing: true }));
    const ctx = testContext(session, { caps: { ...DEFAULT_CAPS, admin: false, drawGuides: false } });
    ctx.assetsFake.generatedSize = { w: W, h: H };
    ctx.assetsFake.files.set(own('p1'), await solid(W, H, [20, 80, 140]));
    ctx.imagesFake.behave = async () => ({ dataUrl: await solid(200, 300, [210, 110, 40]) });
    await (await startAction(ctx, redraw, { confirmed: true })).done;
    expect(ctx.imagesFake.calls[0].references.some((r) => r.label.startsWith('POSE GUIDE'))).toBe(false);
    const page = findPage(session.doc, 'pg_1')!;
    // A drawing has no pose words: the Change card says the drawing waited (drawings aren't on for the account).
    expect(page.render.change).toMatchObject({ kind: 'direct', posesHeld: [page.panels[1].castIds[0]] });
    expect(page.render.change?.posesDropped).toBeUndefined();
  });

  it('without COMIC_DRAW_GUIDES the words go and no guide image does', async () => {
    const { ctx } = await setup({ ...DEFAULT_CAPS, admin: false, drawGuides: false });
    // The sheet's redraw says what changed in words (compileChangeInstruction): the figure's words among them.
    const started = await startAction(ctx, { ...redraw, instruction: 'In the panel: MAYA waving, facing left.' }, { confirmed: true });
    await started.done;
    const call = ctx.imagesFake.calls[0];
    expect(call.references.some((r) => r.label.startsWith('POSE GUIDE'))).toBe(false);
    expect(call.prompt).toMatch(/waving, facing left/);
    expect(call.prompt).not.toMatch(/POSE GUIDE/);
    expect(analyzePageRender).toHaveBeenCalledWith(expect.not.objectContaining({ guided: true }));
  });
});
