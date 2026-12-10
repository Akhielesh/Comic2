// @vitest-environment node
// "Make panels editable" (panelize_page; LAY-2 page-compositions.md § Make panels editable): free for everyone, one
// commit, seeded from the drawing's own cuts, the page check's boxes, its white gutters, then its layout; committed only
// while the page still shows that drawing; refused while drawing, on a handmade book, undrawn or already editable.
// Fakes only: no paid call, no network, synthetic docs and a synthetic drawing.

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyRender, type AssetRef, type ComicDoc, type PanelCuts } from '../../../../shared/comic/doc.js';
import { applyOp, type DocOp } from '../../../../shared/comic/ops.js';
import { inverseOps } from '../../../../shared/comic/undo.js';
import { drawnLayoutBoxes } from '../../../../shared/comic/pageGeometry.js';
import { startAction } from '../jobs.js';
import { fakeAssetStore, newSession, plannedDoc, testContext } from '../orchestrator.fakes.js';
import { ACTION_HANDLERS } from './index.js';
import { panelizeOps, seedBoxes } from './panels.js';

const own = (name: string) => `u/user-1/p/proj-1/img/${name}.webp`;
const art = (name: string): AssetRef => ({ path: own(name), source: 'generated', at: 1, w: 400, h: 600, safety: { assessed: 'G', at: 1 } });
const BOXES = [
  { x: 0.03, y: 0.03, w: 0.94, h: 0.45 },
  { x: 0.03, y: 0.52, w: 0.45, h: 0.45 },
  { x: 0.52, y: 0.52, w: 0.45, h: 0.45 }
];
const CUTS: PanelCuts = { status: 'ok', by: 'detect', at: 1, cuts: BOXES.map((box, i) => ({ panelId: `pn_1_${i + 1}`, drawn: i + 1, box, conf: 0.9 })) };

/** plannedDoc with page 1 drawn as one picture. */
const drawnDoc = (render: Partial<ComicDoc['pages'][number]['render']> = {}): ComicDoc => {
  const doc = plannedDoc();
  doc.planStatus = 'approved';
  doc.pages[0] = { ...doc.pages[0], render: { ...emptyRender(), status: 'ready', asset: art('p1'), ...render } };
  return doc;
};

/** A synthetic drawing: three grey, textured panels on white paper with white gutters (BOXES). */
const drawing = async (): Promise<string> => {
  const W = 400;
  const H = 600;
  const px = Buffer.alloc(W * H * 3, 255);
  for (const b of BOXES) {
    for (let y = Math.round(b.y * H); y < Math.round((b.y + b.h) * H); y += 1) {
      for (let x = Math.round(b.x * W); x < Math.round((b.x + b.w) * W); x += 1) {
        const v = 90 + ((x * 7 + y * 13) % 60);
        px.fill(v, (y * W + x) * 3, (y * W + x) * 3 + 3);
      }
    }
  }
  const png = await sharp(px, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
  return `data:image/png;base64,${png.toString('base64')}`;
};

const run = async (doc: ComicDoc, setup: (assets: ReturnType<typeof fakeAssetStore>) => void | Promise<void> = () => undefined) => {
  const session = newSession(doc);
  const assets = fakeAssetStore();
  await setup(assets);
  const ctx = testContext(session, { assets });
  const started = await startAction(ctx, { type: 'panelize_page', pageId: 'pg_1' } as never, { confirmed: false });
  await started.done;
  return { session, ctx, started };
};

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('panelize_page: Make panels editable (free)', () => {
  it('is a registered free action, never a spend', () => {
    expect(ACTION_HANDLERS.panelize_page).toMatchObject({ type: 'panelize_page', spend: false });
    expect(ACTION_HANDLERS.panelize_page.unavailable).toBeUndefined();
  });

  it("seeds from the drawing's own cuts: the page is shown in frames where each panel was drawn, nothing spent or drawn", async () => {
    const { session, ctx, started } = await run(drawnDoc({ cuts: CUTS }));
    expect(started.outcome).toMatchObject({ status: 'done' });
    const page = session.doc.pages[0];
    expect(page.artMode).toBe('panels');
    expect(page.panels.map((p) => p.frame?.box)).toEqual(BOXES);
    expect(page.render.cuts).toMatchObject({ status: 'ok', by: 'detect' });
    expect(page.render.asset?.path).toBe(own('p1'));
    expect(session.doc.spend.entries).toEqual([]);
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(ctx.llmFake.calls).toHaveLength(0);
    expect(session.doc.conversation.at(-1)?.text).toMatch(/panels are editable now — free/);
    expect(session.doc.conversation.at(-1)?.text).not.toContain('$');
  });

  it("seeds from the page check's measured boxes when there are no cuts", async () => {
    const { session } = await run(drawnDoc({ qc: { score: 0.9, issues: [], checkedAt: 1, panelBoxes: BOXES, boxesFrom: 'vision' } }));
    const page = session.doc.pages[0];
    expect(page.artMode).toBe('panels');
    expect(page.render.cuts?.by).toBe('vision');
    expect(page.panels.map((p) => p.frame?.box)).toEqual(BOXES);
  });

  it('reads the white gutters of the drawing itself when nothing else matches the panel count', async () => {
    const url = await drawing();
    const { session } = await run(drawnDoc({ qc: { score: 0.9, issues: [], checkedAt: 1, panelBoxes: BOXES, boxesFrom: 'estimate' } }), (assets) => {
      assets.files.set(own('p1'), url);
    });
    const page = session.doc.pages[0];
    expect(page.artMode).toBe('panels');
    expect(page.render.cuts?.by).toBe('detect');
    page.panels.forEach((p, i) => {
      const box = p.frame!.box;
      for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(box[k] - BOXES[i][k]), `${i} ${k}`).toBeLessThan(0.01);
    });
  });

  it('falls back to the layout it was drawn from when the drawing cannot be read', async () => {
    const doc = drawnDoc();
    const { session } = await run(doc, (assets) => {
      assets.missing.add(own('p1'));
    });
    const page = session.doc.pages[0];
    expect(page.artMode).toBe('panels');
    expect(page.render.cuts?.by).toBe('estimate');
    expect(page.panels.map((p) => p.frame?.box)).toEqual(drawnLayoutBoxes(doc, doc.pages[0]));
  });

  it('is one moment: Undo puts the page back as one picture exactly', () => {
    const doc = drawnDoc({ cuts: CUTS });
    const page = doc.pages[0];
    const seed = seedBoxes(doc, page)!;
    const ops: DocOp[] = panelizeOps(page, own('p1'), seed, 5);
    expect(ops.map((o) => o.op)).toEqual(['page_cuts', 'page_frames']);
    const after = ops.reduce((d, o) => applyOp(d, o), doc);
    const back = inverseOps(doc, ops).reduce((d, o) => applyOp(d, o), after);
    expect(back.pages[0]).toEqual(doc.pages[0]);
  });

  it('refuses plainly, changing nothing: undrawn, still drawing, a handmade book, already editable', async () => {
    const undrawn = plannedDoc();
    const a = await run(undrawn);
    expect(a.started.outcome).toMatchObject({ status: 'blocked', code: 'NOT_READY' });
    expect(a.session.doc.pages).toEqual(undrawn.pages);

    const drawing = drawnDoc({ status: 'rendering' });
    await expect(run(drawing)).rejects.toMatchObject({ code: 'CONFLICT' });

    const handmade = { ...drawnDoc({ cuts: CUTS }), handmade: { v: 1 } as never };
    const b = await run(handmade);
    expect(b.started.outcome).toMatchObject({ status: 'blocked' });
    expect(b.session.doc.pages[0].artMode).toBeUndefined();

    const editable = drawnDoc({ cuts: CUTS });
    editable.pages[0] = { ...editable.pages[0], artMode: 'panels', panels: editable.pages[0].panels.map((p, i) => ({ ...p, frame: { box: BOXES[i] } })) };
    const c = await run(editable);
    expect(c.started.outcome).toMatchObject({ status: 'done' });
    expect(c.session.doc.pages).toEqual(editable.pages);
  });

  it('commits only while the page still shows that drawing (a redraw landed while it was read)', async () => {
    const url = await drawing();
    const doc = drawnDoc();
    const session = newSession(doc);
    const assets = fakeAssetStore();
    assets.files.set(own('p1'), url);
    const load = assets.loadDataUrl.bind(assets);
    assets.loadDataUrl = async (path: string) => {
      const out = await load(path);
      session.commit([{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { asset: art('p1-redrawn'), status: 'ready' } }]);
      return out;
    };
    const ctx = testContext(session, { assets });
    const started = await startAction(ctx, { type: 'panelize_page', pageId: 'pg_1' } as never, { confirmed: false });
    expect(started.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    const page = session.doc.pages[0];
    expect(page.render.asset?.path).toBe(own('p1-redrawn'));
    expect(page.artMode).toBeUndefined();
    expect(page.render.cuts).toBeUndefined();
  });
});
