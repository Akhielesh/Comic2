// @vitest-environment node
// VIS-2 on the server: the Undo the ops event carries for what the server committed on the person's behalf, end to end
// through the real session, job runner and actions (fake image, vision and safety clients; synthetic docs and images
// only; no paid call):
//   - session.commit sends `undo` only when it is exact (every client-patchable op inverts; the rest is bookkeeping);
//   - a directed paid take (a panel redraw that drew the person's picks) lands with its own pair: forward render_use(new)
//     plus its light filters going, inverse the filters back plus render_use(parent); replaying them never touches spend;
//   - fit_render names its render_use pair; use_preset and relayout_balloons the person started carry their labels, and
//     the Director's runs carry none.

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyRender, findPage, pageSpecHash, sheetSpecHash, type AssetRef, type ComicDoc, type PanelCuts } from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../../shared/comic/ops.js';
import type { OpsUndo, StudioEvent } from '../../../../shared/comic/events.js';
import { inverseOps, PAID_TAKE_UNDO_NOTE } from '../../../../shared/comic/undo.js';
import { aspectRatioOf } from '../../../../shared/comic/models.js';
import { JOB_TIMINGS, startAction } from '../jobs.js';
import { newSession, plannedDoc, testContext } from '../orchestrator.fakes.js';
import { runUsePreset } from '../actions/library.js';
import { checkRenderSafety, onRenderVerdict } from '../safety/index.js';
import { analyzePageRender } from '../vision.js';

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
const drawn = (name: string, extra: Partial<AssetRef> = {}): AssetRef => ({ path: own(name), source: 'generated', at: 1, w: W, h: H, safety: { assessed: 'G', at: 1 }, ...extra });
const solid = async (w: number, h: number, [r, g, b]: readonly number[]) =>
  `data:image/png;base64,${(await sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer()).toString('base64')}`;

const BOXES = [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }];
const CUTS: PanelCuts = { status: 'ok', by: 'user', at: 1, cuts: BOXES.map((box, i) => ({ panelId: `pn_1_${i + 1}`, drawn: i + 1, box, conf: 1 })) };
const LIGHT = { id: 'ly_light_2', kind: 'shape' as const, name: 'Light: Night', box: BOXES[1], clip: 'pn_1_2', shape: { type: 'rect' as const, fill: '#1B2550' }, blend: 'multiply' as const, opacity: 0.55 };

/** Page 1 drawn with its frames confirmed and a free Night filter over panel 2 (the person picked Night there). */
const litDoc = (): ComicDoc => {
  const doc = plannedDoc();
  doc.planStatus = 'approved';
  doc.cast = doc.cast.map((c) => ({ ...c, sheet: { status: 'ready', asset: drawn(`sheet-${c.id}`), history: [] } }));
  doc.pages[0] = { ...doc.pages[0], render: { status: 'ready', asset: drawn('p1'), history: [], cuts: CUTS, qc: { score: 0.8, issues: [], checkedAt: 1, panelBoxes: BOXES } }, layers: [LIGHT] };
  return doc;
};

const undoEvents = (events: StudioEvent[]): (Extract<StudioEvent, { type: 'ops' }> & { undo: OpsUndo })[] =>
  events.filter((e): e is Extract<StudioEvent, { type: 'ops' }> & { undo: OpsUndo } => e.type === 'ops' && !!e.undo);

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

describe('session.commit undo (VIS-2)', () => {
  it('is sent when the change undoes exactly, and left out when any op cannot be patched back', () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    session.commit([{ op: 'style', patch: { name: 'Noir' } }], { origin: 'user', label: 'Style: Noir', undo: true });
    expect(undoEvents(ctx.events).at(-1)?.undo).toEqual({ label: 'Style: Noir' });
    const before = undoEvents(ctx.events).length;
    // A server-only render patch beside it: the Undo would be partial, so none is sent.
    session.commit([{ op: 'style', patch: { name: 'Pop' } }, { op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { note: 'x' } }], { origin: 'user', label: 'Style: Pop', undo: true });
    expect(undoEvents(ctx.events)).toHaveLength(before);
    // A named pair with a server-only op in it is not sent either.
    session.commit([{ op: 'note_add', text: 'n' }], { origin: 'user', label: 'x', undo: { forward: [{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: {} } as DocOp], inverse: [{ op: 'note_add', text: 'n' }] } });
    expect(undoEvents(ctx.events)).toHaveLength(before);
  });
});

describe('a directed paid take lands with its own free Undo (VIS-2)', () => {
  const setup = async () => {
    const session = newSession(litDoc());
    const ctx = testContext(session);
    ctx.assetsFake.generatedSize = { w: W, h: H };
    ctx.assetsFake.files.set(own('p1'), await solid(W, H, [20, 80, 140]));
    ctx.imagesFake.behave = async (req) => {
      const w = 200;
      return { dataUrl: await solid(w, Math.round(w / aspectRatioOf(req.aspect)), [210, 110, 40]) };
    };
    return { session, ctx };
  };

  it('forward: the new take and its light filter gone; inverse: the filter back and the earlier take; spend never moves', async () => {
    const { session, ctx } = await setup();
    const action = { type: 'fix_panel' as const, pageId: 'pg_1', panelId: 'pn_1_2', mode: 'redraw' as const, instruction: 'Draw panel 2 at night.', picks: ['mood:night'] };
    await (await startAction(ctx, action, { confirmed: true })).done;
    const page = findPage(session.doc, 'pg_1')!;
    const take = page.render.asset!.path;
    expect(take).not.toBe(own('p1'));
    expect(page.render.change).toEqual({ kind: 'direct', panelIds: ['pn_1_2'], picks: ['mood:night'] });
    // The landing took the filter away in the same commit (the redraw drew the light).
    expect(page.layers ?? []).toEqual([]);

    const [landed] = undoEvents(ctx.events);
    expect(landed.undo).toMatchObject({ label: 'redraw of panel 2 on page 1', note: PAID_TAKE_UNDO_NOTE });
    expect(landed.undo.forward![0]).toMatchObject({ op: 'render_use', target: { kind: 'page', id: 'pg_1' }, path: take });
    expect(landed.undo.forward!.slice(1)).toEqual([{ op: 'layer', pageId: 'pg_1', id: LIGHT.id, patch: null }]);
    expect(landed.undo.inverse!.at(-1)).toMatchObject({ op: 'render_use', target: { kind: 'page', id: 'pg_1' }, path: own('p1') });
    expect(landed.undo.inverse!.slice(0, -1)).toEqual([expect.objectContaining({ op: 'layer', pageId: 'pg_1', id: LIGHT.id })]);

    // Undo (the inverse, as the client patches it): the earlier take and its filter, for free.
    const spent = session.doc.spend.totalUsd;
    expect(spent).toBeGreaterThan(0);
    const undone = applyOps(session.doc, landed.undo.inverse!);
    expect(findPage(undone, 'pg_1')!.render.asset!.path).toBe(own('p1'));
    expect(findPage(undone, 'pg_1')!.layers).toEqual([expect.objectContaining({ id: LIGHT.id, name: 'Light: Night', clip: 'pn_1_2', blend: 'multiply' })]);
    expect(undone.spend.totalUsd).toBe(spent);
    // The new take stays in Versions; Redo brings it back, the filter gone again.
    expect(findPage(undone, 'pg_1')!.render.history.map((v) => v.path)).toContain(take);
    const redone = applyOps(undone, landed.undo.forward!);
    expect(findPage(redone, 'pg_1')!.render.asset!.path).toBe(take);
    expect(findPage(redone, 'pg_1')!.layers ?? []).toEqual([]);
    expect(redone.spend.totalUsd).toBe(spent);
  });

  it('a repair (no picks) is not a directed take: no Undo of its own, and the filter stays', async () => {
    const { session, ctx } = await setup();
    await (await startAction(ctx, { type: 'fix_panel', pageId: 'pg_1', panelId: 'pn_1_2', mode: 'fix', instruction: 'Fix the hands' }, { confirmed: true })).done;
    expect(undoEvents(ctx.events)).toEqual([]);
    expect(findPage(session.doc, 'pg_1')!.render.change).toBeUndefined();
    expect(findPage(session.doc, 'pg_1')!.layers).toEqual([LIGHT]);
  });
});

describe('free server actions the person started carry their Undo (VIS-2)', () => {
  const asset = (path: string, w: number, h: number): AssetRef => ({ path, source: 'generated', at: 1, w, h });

  it('fit_render: the exact render_use pair, back to the original and forward to the fit', async () => {
    const doc = plannedDoc();
    doc.format = { ...doc.format, pageAspect: '4:5' };
    doc.pages[0] = { ...doc.pages[0], render: { status: 'ready', asset: asset(own('p1'), 1024, 1024), history: [], specHash: pageSpecHash(doc, doc.pages[0]) } };
    const session = newSession(doc);
    const ctx = testContext(session);
    await startAction(ctx, { type: 'fit_render', target: { kind: 'page', id: 'pg_1' } } as never, { confirmed: true });
    const fitted = session.doc.pages[0].render.asset!.path;
    expect(fitted).not.toBe(own('p1'));
    const [fit] = undoEvents(ctx.events);
    expect(fit.undo.label).toBe('Fit page 1 to 4:5');
    expect(fit.undo.forward).toEqual([expect.objectContaining({ op: 'render_use', path: fitted })]);
    expect(fit.undo.inverse).toEqual([expect.objectContaining({ op: 'render_use', path: own('p1') })]);
    expect(applyOps(session.doc, fit.undo.inverse!).pages[0].render.asset!.path).toBe(own('p1'));
  });

  it('use_preset: "Style: …" for the person, nothing for the Director', async () => {
    const doc = plannedDoc();
    doc.style = { status: 'empty', refs: [], options: [] };
    const session = newSession(doc);
    const ctx = testContext(session);
    await runUsePreset(ctx, { type: 'use_preset', presetId: 'noir-ink' }, { confirmed: true });
    const [picked] = undoEvents(ctx.events);
    expect(picked.undo).toEqual({ label: 'Style: Noir ink' });
    const director = newSession(plannedDoc());
    const dctx = testContext(director);
    await runUsePreset(dctx, { type: 'use_preset', presetId: 'noir-ink' }, { confirmed: true, origin: 'director' });
    expect(undoEvents(dctx.events)).toEqual([]);
  });

  it('use_preset: characters and places drawn in the look before need new pictures, and the same Undo makes them current again', async () => {
    const doc = plannedDoc();
    doc.cast = doc.cast.map((c) => ({ ...c, sheet: { status: 'ready', asset: drawn(`sheet-${c.id}`), history: [], specHash: sheetSpecHash(doc, c) } }));
    const session = newSession(doc);
    const ctx = testContext(session);
    const before = session.doc;
    await runUsePreset(ctx, { type: 'use_preset', presetId: 'noir-ink' }, { confirmed: true });
    expect(session.doc.cast.map((c) => c.sheet.status)).toEqual(['stale', 'stale']);
    const [picked] = undoEvents(ctx.events);
    expect(picked.undo).toEqual({ label: 'Style: Noir ink' });
    await startAction(ctx, { type: 'patch', ops: inverseOps(before, picked.ops) } as never, { confirmed: true, origin: 'user' });
    expect(session.doc.style.name).toBe('Ligne claire');
    expect(session.doc.cast.map((c) => c.sheet.status)).toEqual(['ready', 'ready']);
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('relayout_balloons: the person’s relayout undoes, the Director’s does not', async () => {
    const lettered = (): ComicDoc => {
      const doc = plannedDoc();
      doc.pages[0].render = { ...emptyRender(), status: 'ready', asset: { path: own('p1'), source: 'generated', at: 1 }, qc: { score: 0.8, issues: [], checkedAt: 1, panelBoxes: BOXES } };
      return doc;
    };
    const session = newSession(lettered());
    const ctx = testContext(session);
    await (await startAction(ctx, { type: 'relayout_balloons', pageId: 'pg_1' }, { confirmed: false, origin: 'user' })).done;
    const [placed] = undoEvents(ctx.events);
    expect(placed.undo).toEqual({ label: "place page 1's balloons" });
    expect(placed.ops.every((op) => op.op === 'balloons')).toBe(true);
    const director = newSession(lettered());
    const dctx = testContext(director);
    await (await startAction(dctx, { type: 'relayout_balloons', pageId: 'pg_1' }, { confirmed: false, origin: 'director' })).done;
    expect(undoEvents(dctx.events)).toEqual([]);
  });
});
