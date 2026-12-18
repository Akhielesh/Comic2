// @vitest-environment node
// VIS-3 (Point and say) on the server: the pins sanitizer, a pinned fix end to end (numbered spots, the person's
// doodle, the version's record, the landing that clears the pins), its price, the spots picture and the guide rule
// of the page check, and pins never reaching a publication. Fake image, vision and language-model clients only;
// synthetic docs and images; no paid call.

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { findPage, pageSpecHash, type AssetRef, type ComicDoc, type GuideRef, type PagePin, type PanelCuts, type QcReport } from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../../shared/comic/ops.js';
import { partsOf } from '../../../../shared/comic/parts.js';
import { staleReasons } from '../../../../shared/comic/anchors.js';
import { orphanGuides } from '../../../../shared/comic/direct/pins.js';
import type { StudioEvent } from '../../../../shared/comic/events.js';
import { panelFixJobs } from '../../../../shared/comic/panelFix.js';
import { estimateDocJobs } from '../../../../shared/comic/plan.js';
import { buildSpotsSvg, decodeImageDataUrl, outlineSpotsDataUrl } from '../assets.js';
import { JOB_TIMINGS, estimateSpendAction, sanitizePatchOps, startAction } from '../jobs.js';
import { newSession, plannedDoc, testContext } from '../orchestrator.fakes.js';
import { compilePanelFix } from '../prompts.js';
import { buildSnapshot, planSnapshot } from '../publication/snapshot.js';
import { checkRenderSafety, onRenderVerdict } from '../safety/index.js';
import { analyzePageRender, GUIDE_MARKS_RUBRIC, visionSystemPrompt, withGuideMarks } from '../vision.js';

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
const DOODLE = 'u/user-1/p/proj-1/ref/doodle-1.webp';
const drawn = (name: string): AssetRef => ({ path: own(name), source: 'generated', at: 1, w: W, h: H, safety: { assessed: 'G', at: 1 } });
const solid = async (w: number, h: number, [r, g, b]: readonly number[]) =>
  `data:image/png;base64,${(await sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer()).toString('base64')}`;

const BOXES = [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }];
const CUTS: PanelCuts = { status: 'ok', by: 'user', at: 1, cuts: BOXES.map((box, i) => ({ panelId: `pn_1_${i + 1}`, drawn: i + 1, box, conf: 1 })) };
const QC: QcReport = { score: 0.8, issues: [], checkedAt: 1, panelBoxes: BOXES, panelShapes: ['rect', 'rect', 'rect'], boxesFrom: 'vision' };
const PIN: PagePin = { id: 'pin_a', x: 0.25, y: 0.75, r: 0.08, text: 'give her a red kite', panelId: 'pn_1_2', guide: DOODLE, at: 1 };
const GUIDE: GuideRef = { path: DOODLE, source: 'upload', at: 1, w: 512, h: 512, panelId: 'pn_1_2', guide: 'object', safety: { assessed: 'G', at: 1 } };

/** plannedDoc with page 1 drawn, framed and checked, one pin with words and its doodle on panel 2. */
const pinnedDoc = (): ComicDoc => {
  const doc = plannedDoc();
  doc.planStatus = 'approved';
  doc.cast = doc.cast.map((c) => ({ ...c, sheet: { status: 'ready', asset: drawn(`sheet-${c.id}`), history: [] } }));
  doc.pages[0] = { ...doc.pages[0], render: { status: 'ready', asset: drawn('p1'), history: [], qc: { ...QC }, cuts: CUTS }, pins: [PIN], guides: [GUIDE] };
  doc.settings = { ...doc.settings, confirm: 'always' };
  return doc;
};

const setup = async (caps = { ...DEFAULT_CAPS, admin: true, drawGuides: true }) => {
  const session = newSession(pinnedDoc());
  const ctx = testContext(session, { caps });
  ctx.assetsFake.generatedSize = { w: W, h: H };
  ctx.assetsFake.files.set(own('p1'), await solid(W, H, [20, 80, 140]));
  ctx.assetsFake.files.set(DOODLE, await solid(64, 64, [255, 255, 255]));
  ctx.imagesFake.behave = async () => ({ dataUrl: await solid(200, 300, [210, 110, 40]) });
  return { session, ctx };
};

const fix = { type: 'fix_panel' as const, pageId: 'pg_1', panelId: 'pn_1_2', mode: 'fix' as const, instruction: 'Change only the numbered spot: Spot 1 (panel 2): give her a red kite. Keep everything else exactly as drawn.', region: { x: 0.1, y: 0.6, w: 0.3, h: 0.3 }, pins: ['pin_a'] };
const TIMINGS = { ...JOB_TIMINGS };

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
  Object.assign(JOB_TIMINGS, TIMINGS);
  vi.restoreAllMocks();
  vi.mocked(analyzePageRender).mockReset();
});

describe('the pins sanitizer (page op)', () => {
  it('keeps clamped pins on this page; drops an unknown panel and a doodle that is not one of the page’s guides', () => {
    const doc = pinnedDoc();
    const [op] = sanitizePatchOps(doc, [
      {
        op: 'page',
        id: 'pg_1',
        patch: {
          pins: [
            { id: 'pin_a', x: 4, y: -1, text: 'make the\nhat red', panelId: 'pn_1_2', guide: DOODLE, at: 3, junk: true },
            { id: 'pin_b', x: 0.5, y: 0.5, text: 'add a kite', panelId: 'nope', guide: 'u/other/ref/x.webp', at: 3 }
          ]
        }
      } as never
    ]);
    expect(op).toEqual({
      op: 'page',
      id: 'pg_1',
      patch: { pins: [{ id: 'pin_a', x: 1, y: 0, text: 'make the hat red', panelId: 'pn_1_2', guide: DOODLE, at: 3 }, { id: 'pin_b', x: 0.5, y: 0.5, text: 'add a kite', at: 3 }] }
    });
  });

  it('[] and null clear the pins; a value that is not a list is refused', () => {
    const doc = pinnedDoc();
    expect(sanitizePatchOps(doc, [{ op: 'page', id: 'pg_1', patch: { pins: [] } } as never])[0]).toEqual({ op: 'page', id: 'pg_1', patch: { pins: undefined } });
    expect(sanitizePatchOps(doc, [{ op: 'page', id: 'pg_1', patch: { pins: null } } as never])[0]).toEqual({ op: 'page', id: 'pg_1', patch: { pins: undefined } });
    expect(() => sanitizePatchOps(doc, [{ op: 'page', id: 'pg_1', patch: { pins: 'nope' } } as never])).toThrow();
  });

  it('a page’s guides are never written by a client (they come through the refs route only)', () => {
    const doc = pinnedDoc();
    expect(() => sanitizePatchOps(doc, [{ op: 'ref_remove', owner: { kind: 'page', id: 'pg_1' }, path: DOODLE } as never])).toThrow(/Draw it/);
    const [op] = sanitizePatchOps(doc, [{ op: 'page', id: 'pg_1', patch: { guides: [] } } as never]);
    expect(op).toEqual({ op: 'page', id: 'pg_1', patch: {} });
  });
});

describe('a pinned fix end to end', () => {
  it('numbers the spot on the page, sends the doodle as a SKETCH GUIDE, records the version and clears the pin when it lands', async () => {
    const { session, ctx } = await setup();
    const started = await startAction(ctx, fix, { confirmed: true });
    expect(started.outcome.status).toBe('started');
    await started.done;

    expect(ctx.imagesFake.calls).toHaveLength(1);
    const call = ctx.imagesFake.calls[0];
    const labels = call.references.map((r) => r.label);
    expect(labels.slice(0, 2)).toEqual(['PANEL TO FIX', 'CURRENT PAGE']);
    expect(labels).toContain('SAME PAGE — SPOTS TO CHANGE, NUMBERED');
    expect(labels).toContain('SKETCH GUIDE for spot 1');
    // The numbered spots say where; no red area box beside them.
    expect(labels.some((l) => l.includes('AREA TO CHANGE'))).toBe(false);
    // The spots are drawn on the page reference, numbered as on the page.
    expect(ctx.assetsFake.spotted).toHaveLength(1);
    expect(ctx.assetsFake.spotted[0].spots).toEqual([{ n: 1, x: 0.25, y: 0.75, r: 0.08 }]);
    expect(call.prompt).toContain('Spot 1 (panel 2): give her a red kite.');
    expect(call.prompt).toContain('The numbered red circles in Image');
    expect(call.prompt).toContain('Do not add red circles or numbers to the result.');
    expect(call.prompt).toMatch(/SKETCH GUIDE for spot 1\. The author's rough drawing/);

    const page = findPage(session.doc, 'pg_1')!;
    expect(page.render.change).toEqual({ kind: 'pins', panelIds: ['pn_1_2'], spots: 1, guidesSent: 1 });
    expect(page.pins).toBeUndefined();
    // The doodle stays on the page, pointed at by nothing, for the take's own Undo (the next doodle replaces it).
    expect(page.guides).toEqual([GUIDE]);
    expect(orphanGuides(page)).toEqual([GUIDE]);
    // The longer page check, which also looks for guide marks left in the art.
    expect(analyzePageRender).toHaveBeenCalledWith(expect.objectContaining({ guided: true, qcV2: expect.anything() }));
  });

  it('without COMIC_DRAW_GUIDES the pin and its words still go; the doodle waits, and the version says so', async () => {
    const { session, ctx } = await setup({ ...DEFAULT_CAPS, admin: false, drawGuides: false });
    const started = await startAction(ctx, fix, { confirmed: true });
    await started.done;
    const labels = ctx.imagesFake.calls[0].references.map((r) => r.label);
    expect(labels).toContain('SAME PAGE — SPOTS TO CHANGE, NUMBERED');
    expect(labels.some((l) => l.startsWith('SKETCH GUIDE'))).toBe(false);
    // The Change card reads guidesHeld: "Your drawing for a spot waited (drawings aren't on for your account yet)…".
    expect(findPage(session.doc, 'pg_1')!.render.change).toEqual({ kind: 'pins', panelIds: ['pn_1_2'], spots: 1, guidesHeld: 1 });
  });

  it('Back to the earlier take brings the pins back with their words and doodle, through the client’s own patch', async () => {
    const { session, ctx } = await setup();
    await (await startAction(ctx, fix, { confirmed: true })).done;
    const landed = ctx.events.filter((e): e is Extract<StudioEvent, { type: 'ops' }> => e.type === 'ops' && !!e.undo).at(-1)!;
    expect(landed.undo).toMatchObject({ label: 'spot fix in panel 2 on page 1' });
    const { forward, inverse } = landed.undo as { forward: DocOp[]; inverse: DocOp[] };
    // Only ops a client may send: the drawing switch and the pins (a page's doodles are never a client op).
    expect(forward.map((op) => op.op)).toEqual(['render_use', 'page']);
    expect(inverse.map((op) => op.op)).toEqual(['page', 'render_use']);
    // Undo, as the client patches it (the server's sanitizer keeps the pin's doodle: it is still on the page).
    const undone = applyOps(session.doc, sanitizePatchOps(session.doc, inverse));
    const page = findPage(undone, 'pg_1')!;
    expect(page.render.asset!.path).toBe(own('p1'));
    expect(page.pins).toEqual([PIN]);
    expect(page.guides).toEqual([GUIDE]);
    expect(orphanGuides(page)).toEqual([]);
    // Redo takes the pins away again with the new take.
    const redone = applyOps(undone, sanitizePatchOps(undone, forward));
    expect(findPage(redone, 'pg_1')!.pins).toBeUndefined();
  });

  it('a pinned page edit pastes back its spots only: a panel’s change still waiting in the plan stays in the tray', async () => {
    const doc = pinnedDoc();
    const page = doc.pages[0];
    page.pins = [
      { id: 'pin_1', x: 0.5, y: 0.25, r: 0.05, text: 'add a kite in the sky', panelId: 'pn_1_1', at: 1 },
      { id: 'pin_3', x: 0.75, y: 0.75, r: 0.05, text: 'make the cart red', panelId: 'pn_1_3', at: 1 }
    ];
    delete page.guides;
    page.render = { ...page.render, parts: partsOf(doc, page), specHash: pageSpecHash(doc, page) };
    // Panel 2's camera changes after the drawing: the tray shows "Redraw panel 2".
    const changed = applyOps(doc, [{ op: 'panel', pageId: 'pg_1', id: 'pn_1_2', patch: { shot: 'extreme_close_up', userSet: { camera: true } } }]);
    expect(staleReasons(changed, findPage(changed, 'pg_1')!).map((r) => r.text)).toEqual(['Panel 2: the shot']);
    const session = newSession(changed);
    const ctx = testContext(session, { caps: { ...DEFAULT_CAPS, admin: true, drawGuides: true } });
    ctx.assetsFake.generatedSize = { w: W, h: H };
    ctx.assetsFake.files.set(own('p1'), await solid(W, H, [20, 80, 140]));
    ctx.imagesFake.behave = async () => ({ dataUrl: await solid(200, 300, [210, 110, 40]) });
    const edit = { type: 'edit_page' as const, pageId: 'pg_1', instruction: 'Change only the numbered spots. Keep everything else exactly as drawn.', region: { x: 0.2, y: 0.05, w: 0.75, h: 0.9 }, pins: ['pin_1', 'pin_3'] };
    await (await startAction(ctx, edit, { confirmed: true })).done;
    const after = findPage(session.doc, 'pg_1')!;
    expect(after.render.change).toMatchObject({ kind: 'pins', spots: 2 });
    expect(after.pins).toBeUndefined();
    // The edit drew the spots, not panel 2's new camera: that change still waits.
    expect(staleReasons(session.doc, after).map((r) => r.text)).toEqual(['Panel 2: the shot']);
  });

  it('a fix without pins is unchanged (no spots, no guide rule, no record)', async () => {
    const { session, ctx } = await setup();
    const { pins: _pins, ...plain } = fix;
    const started = await startAction(ctx, { ...plain, instruction: 'Fix the hands' }, { confirmed: true });
    await started.done;
    const labels = ctx.imagesFake.calls[0].references.map((r) => r.label);
    expect(labels.some((l) => l.includes('SPOTS'))).toBe(false);
    expect(ctx.assetsFake.spotted).toHaveLength(0);
    expect(findPage(session.doc, 'pg_1')!.render.change).toBeUndefined();
    expect(findPage(session.doc, 'pg_1')!.pins).toEqual([PIN]);
    expect(analyzePageRender).toHaveBeenCalledWith(expect.not.objectContaining({ guided: true }));
  });
});

describe('which references a pinned fix keeps when slots run short', () => {
  const compile = (refCap?: number, guides = [{ path: DOODLE, spot: 1 }, { path: `${DOODLE}?2`, spot: 2 }, { path: `${DOODLE}?3`, spot: 3 }]) =>
    compilePanelFix(pinnedDoc(), pinnedDoc().pages[0], {
      panelN: 2,
      mode: 'fix',
      instruction: 'Change only the numbered spot: Spot 1 (panel 2): give her a red kite.',
      panelBox: BOXES[1],
      panelCrop: { x: 0, y: 0.45, w: 0.55, h: 0.55 },
      spots: true,
      guides,
      ...(refCap !== undefined ? { refCap } : {})
    }).references.map((r) => r.label);
  const isGuide = (l: string) => l.startsWith('SKETCH GUIDE');

  it('sends at most two doodles, after the page, the numbered spots and the cast', () => {
    expect(compile()).toEqual(['PANEL TO FIX', 'CURRENT PAGE', 'SAME PAGE — SPOTS TO CHANGE, NUMBERED', 'CHARACTER SHEET: MAYA', 'SKETCH GUIDE for spot 1', 'SKETCH GUIDE for spot 2']);
  });

  it('the doodles are the first to go: the cast, the page and the numbered spots stay', () => {
    const full = compile();
    const kept = full.filter((l) => !isGuide(l));
    expect(kept).toContain('CHARACTER SHEET: MAYA');
    // Room for exactly everything but the doodles.
    expect(compile(kept.length)).toEqual(kept);
    // One slot more brings back the first doodle only.
    expect(compile(kept.length + 1).filter(isGuide)).toEqual(['SKETCH GUIDE for spot 1']);
  });
});

describe('the price of a pinned fix', () => {
  it('a pinned panel fix and a pinned page edit are directed (the longer check is in the quote, as the tray shows)', () => {
    const doc = pinnedDoc();
    expect(estimateSpendAction(doc, fix, true).usd).toBe(estimateDocJobs(doc, panelFixJobs(), { byok: true, directedCheck: true }).usd);
    const { pins: _p, ...plain } = fix;
    expect(estimateSpendAction(doc, plain, true).usd).toBe(estimateDocJobs(doc, panelFixJobs(), { byok: true }).usd);
    const edit = { type: 'edit_page' as const, pageId: 'pg_1', instruction: 'x', pins: ['pin_a'] };
    expect(estimateSpendAction(doc, edit, true).usd).toBe(estimateDocJobs(doc, [{ kind: 'edit', count: 1, label: 'page edit' }], { byok: true, directedCheck: true }).usd);
    expect(estimateSpendAction(doc, { ...edit, pins: ['not-a-pin'] }, true).usd).toBe(estimateDocJobs(doc, [{ kind: 'edit', count: 1, label: 'page edit' }], { byok: true }).usd);
  });
});

describe('the spots picture', () => {
  it('draws one numbered ring per spot, round on a portrait page, kept inside the image (golden SVG)', () => {
    expect(buildSpotsSvg(600, 900, [{ n: 1, x: 0.25, y: 0.75, r: 0.08 }, { n: 3, x: 0.98, y: 0.02, r: 0.05 }])).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900">' +
        '<circle cx="150" cy="675" r="72" fill="none" stroke="#FF0000" stroke-width="5"/>' +
        '<circle cx="99.1" cy="624.1" r="20" fill="#FFFFFF" stroke="#FF0000" stroke-width="3"/>' +
        '<text x="99.1" y="624.1" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="24" fill="#FF0000" text-anchor="middle" dominant-baseline="central">1</text>' +
        '<circle cx="588" cy="18" r="45" fill="none" stroke="#FF0000" stroke-width="5"/>' +
        '<circle cx="556.2" cy="25" r="20" fill="#FFFFFF" stroke="#FF0000" stroke-width="3"/>' +
        '<text x="556.2" y="25" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="24" fill="#FF0000" text-anchor="middle" dominant-baseline="central">3</text>' +
        '</svg>'
    );
    expect(() => buildSpotsSvg(600, 900, [])).toThrow();
  });

  it('a right-to-left page keeps the pins’ own numbers (they are the person’s, not the reading order)', () => {
    const ltr = buildSpotsSvg(400, 600, [{ n: 1, x: 0.8, y: 0.3, r: 0.06 }, { n: 2, x: 0.2, y: 0.3, r: 0.06 }]);
    expect(ltr.indexOf('>1</text>')).toBeLessThan(ltr.indexOf('>2</text>'));
    expect(ltr).toMatch(/cx="320"[^>]*\/><circle[^>]*\/><text[^>]*>1</);
  });

  it('the composite keeps the page’s size', async () => {
    const out = await outlineSpotsDataUrl(await solid(120, 180, [255, 255, 255]), [{ n: 1, x: 0.5, y: 0.5, r: 0.1 }]);
    const meta = await sharp(decodeImageDataUrl(out).buffer).metadata();
    expect([meta.width, meta.height]).toEqual([120, 180]);
  });
});

describe('the page check after a pinned fix', () => {
  it('adds the guide-marks rule to the issues item, before item 3', () => {
    const system = withGuideMarks(visionSystemPrompt(pinnedDoc(), 'tag', true));
    const at = system.indexOf(GUIDE_MARKS_RUBRIC);
    expect(at).toBeGreaterThan(system.indexOf('2. issues'));
    expect(at).toBeLessThan(system.indexOf('3. extraOrMissingCharacters'));
  });
});

describe('pins and guides never publish', () => {
  it('the publication snapshot of a pinned page has neither', () => {
    const doc = pinnedDoc();
    const snapshot = buildSnapshot(doc, planSnapshot(doc, { assetKey: 'k'.repeat(22), pageIds: ['pg_1'], includeCover: false, languages: ['en'] }));
    for (const page of snapshot.pages) {
      expect(page).not.toHaveProperty('pins');
      expect(page).not.toHaveProperty('guides');
    }
    expect(JSON.stringify(snapshot)).not.toContain('give her a red kite');
    expect(JSON.stringify(snapshot)).not.toContain(DOODLE);
  });
});
