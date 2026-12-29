// @vitest-environment node
// K2b (pro plan §5.3, §10 Wave 2): the Ship 2 client-patch sanitizers. Every rejection the plan lists (an out-of-range
// box, an unknown panel, 13 cuts, a non-hex colour, a stale page_cuts path, a foreign / client-writable / blocked src,
// 25 overlays, 3 extra pictures, NaN), the page_cuts provenance rule (keepBy keeps `by` only for server-stamped cuts; an unproven claim is written as the user's), and one
// acceptance test per op shape the editor engine sends (B9 wave notes). Everything goes through the real entry point,
// jobs.ts sanitizePatchOps, the way a client batch reaches the doc.
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyOps, CLIENT_PATCHABLE_OPS, PRO_PAGE_OPS_PATCHABLE, PRO_PAGE_PATCH_OPS, type DocOp } from '../../../../shared/comic/ops.js';
import { currentDrawingCheck, savedReviewNotes } from '../../../../shared/comic/reviewNotes.js';
import { visualReferenceQcAllows } from '../../../../shared/comic/visualReferenceQc.js';
import { previousPageFor } from '../consistency/schedule.js';
import { inverseOps } from '../../../../shared/comic/undo.js';
import { emptyRender, findPage, type AssetRef, type Balloon, type ComicDoc, type PanelCuts } from '../../../../shared/comic/doc.js';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { plannedDoc } from '../orchestrator.fakes.js';
import { sanitizePatchOps } from '../jobs.js';
import type { SanitizeCtx } from '../extensions.js';
import { StudioError } from '../types.js';
import { opSanitizerFor } from './index.js';
import { CONSISTENCY_SANITIZERS } from './consistency.js';
import { PANELS_SANITIZERS, __resetStampedCutsForTests } from './panels.js';
import { COMPOSITIONS, drawableFor } from '../../../../shared/comic/composition/catalog.js';
import { cellsMode, cellsPlanned } from '../../../../shared/comic/composition/cells.js';
import { OUTSIDE_IMAGE_MESSAGE, UNPUBLISHABLE_IMAGE_MESSAGE } from './timeline.js';

const NOW = 1_800_000_000_000;
const sctx = (over: Partial<SanitizeCtx> = {}): SanitizeCtx => ({ userId: 'user-1', caps: DEFAULT_CAPS, rating: 'PG-13', now: NOW, ...over });
const own = (name: string) => `u/user-1/p/proj-1/img/${name}.webp`;
const asset = (path: string, extra: Partial<AssetRef> = {}): AssetRef => ({ path, source: 'generated', at: 1, w: 800, h: 1200, safety: { assessed: 'G', at: 1 }, ...extra });

const STAMPED: PanelCuts = {
  status: 'ok',
  by: 'detect',
  at: 5,
  cuts: [
    { drawn: 1, box: { x: 0.02, y: 0.02, w: 0.96, h: 0.46 }, conf: 0.93 },
    { drawn: 2, box: { x: 0.02, y: 0.52, w: 0.46, h: 0.46 }, conf: 0.91 },
    { drawn: 3, box: { x: 0.52, y: 0.52, w: 0.46, h: 0.46 }, conf: 0.9 }
  ]
};

/**
 * Page 1 drawn (two earlier takes, detector cuts, panels mode with frames); page 2 drawn; page 3 planned. Images the
 * comic holds: an uploaded photo in its ref lane, a classic client-writable photo, a blocked take, another project's
 * image named by an attachment. A Hindi edition. A scene.
 */
const fixture = (): ComicDoc => {
  const doc = plannedDoc();
  const [p1, p2, p3] = doc.pages;
  doc.cast = doc.cast.map((c) =>
    c.id === 'c_maya'
      ? { ...c, refs: [{ path: 'u/user-1/p/proj-1/ref/maya.webp', source: 'upload', at: 2, w: 600, h: 600 }, { path: 'user-1/classic-photo.webp', source: 'upload', at: 2 }] }
      : c
  );
  doc.pages = [
    {
      ...p1,
      artMode: 'panels',
      panels: p1.panels.map((pn, j) => ({ ...pn, frame: { box: STAMPED.cuts[j].box } })),
      render: {
        status: 'ready',
        asset: asset(own('p1-v3')),
        history: [asset(own('p1-v1')), asset(own('p1-v2')), asset(own('p1-bad'), { safety: { assessed: 'X', at: 3, categories: ['graphic_gore'] } })],
        cuts: STAMPED,
        qc: { score: 0.8, issues: [], checkedAt: 1, checkV: 2, findings: [{ id: 'f_1', kind: 'identity', panel: 1, severity: 'minor', note: 'Scarf colour' }] }
      },
      balloons: [{ lineId: 'ln_1_2', x: 0.1, y: 0.55, w: 0.3 }]
    },
    { ...p2, render: { status: 'ready', asset: asset(own('p2-v1')), history: [] } },
    { ...p3, render: emptyRender() }
  ];
  doc.conversation = [{ id: 'm1', role: 'user', text: 'here', at: 1, attachments: [{ path: 'u/user-2/p/proj-9/img/theirs.webp', source: 'upload', at: 3 }] }];
  doc.scenes = [{ id: 'sc_market', name: 'Market' }];
  return applyOps(doc, [{ op: 'edition', lang: 'hi', patch: {} }], 2);
};

const sanitize = (doc: ComicDoc, ops: unknown[], ctx = sctx()) => sanitizePatchOps(doc, ops, ctx);

const rejects = (fn: () => unknown, status: number, code?: string): StudioError => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(StudioError);
    expect((err as StudioError).status).toBe(status);
    if (code) expect((err as StudioError).code).toBe(code);
    return err as StudioError;
  }
  throw new Error('expected the batch to be rejected');
};

const frameOp = (frame: Record<string, unknown>, panelId = 'pn_1_2'): Record<string, unknown> => ({ op: 'page_frames', pageId: 'pg_1', frames: [{ panelId, frame }] });

beforeEach(() => __resetStampedCutsForTests());

describe('the switch and the registry', () => {
  it('the ten Ship 2 ops are client-patchable and each has its own sanitizer (none is a stub)', () => {
    expect(PRO_PAGE_OPS_PATCHABLE).toBe(true);
    for (const op of PRO_PAGE_PATCH_OPS) {
      expect(CLIENT_PATCHABLE_OPS.has(op)).toBe(true);
      expect(opSanitizerFor(op)).toBe([...PANELS_SANITIZERS, ...CONSISTENCY_SANITIZERS].find((s) => s.op === op));
    }
  });
});

describe('every sanitizer rejection (pro plan §10 K2b tests)', () => {
  it('an out-of-range box: a frame past the page edge, an empty one, an overlay off the page', () => {
    const doc = fixture();
    rejects(() => sanitize(doc, [frameOp({ box: { x: 0.7, y: 0.1, w: 0.5, h: 0.3 } })]), 400, 'BAD_REQUEST');
    rejects(() => sanitize(doc, [frameOp({ box: { x: -0.2, y: 0.1, w: 0.5, h: 0.3 } })]), 400);
    rejects(() => sanitize(doc, [frameOp({ box: { x: 0.1, y: 0.1, w: 0, h: 0.3 } })]), 400);
    rejects(() => sanitize(doc, [frameOp({ box: { x: 0.1, y: 0.1, w: 0.01, h: 0.3 } })]), 400); // under frameMin
    rejects(() => sanitize(doc, [{ op: 'layer', pageId: 'pg_1', id: 'ly_a', patch: { kind: 'shape', box: { x: 0.9, y: 0.9, w: 0.3, h: 0.3 }, shape: { type: 'rect' } } }]), 400);
    rejects(() => sanitize(doc, [{ op: 'page_cuts', pageId: 'pg_1', path: own('p1-v3'), cuts: { ...STAMPED, cuts: [{ drawn: 1, box: { x: 0.5, y: 0, w: 0.6, h: 1 }, conf: 0.9 }] } }]), 400);
  });

  it('an unknown panel: in frames, cuts, order, a removal, lines going to it and an overlay clip', () => {
    const doc = fixture();
    rejects(() => sanitize(doc, [frameOp({ box: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 } }, 'pn_ghost')]), 400);
    rejects(() => sanitize(doc, [{ op: 'page_cuts', pageId: 'pg_1', path: own('p1-v3'), cuts: { ...STAMPED, by: 'user', cuts: [{ ...STAMPED.cuts[0], panelId: 'pn_ghost' }] } }]), 400);
    rejects(() => sanitize(doc, [{ op: 'panels_order', pageId: 'pg_1', order: ['pn_1_2', 'pn_ghost'] }]), 400);
    rejects(() => sanitize(doc, [{ op: 'panel_remove', pageId: 'pg_1', id: 'pn_ghost' }]), 400);
    rejects(() => sanitize(doc, [{ op: 'panel_remove', pageId: 'pg_1', id: 'pn_1_1', linesTo: 'pn_ghost' }]), 400);
    rejects(() => sanitize(doc, [{ op: 'layer', pageId: 'pg_1', id: 'ly_a', patch: { kind: 'shape', box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, shape: { type: 'rect' }, clip: 'pn_ghost' } }]), 400);
    // A frame on another page's panel is unknown to this page.
    rejects(() => sanitize(doc, [frameOp({ box: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 } }, 'pn_2_1')]), 400);
  });

  it('13 cuts (EDITOR_LIMITS.maxCuts is 12)', () => {
    const doc = fixture();
    const cut = (i: number) => ({ drawn: i + 1, box: { x: 0, y: i / 13, w: 1, h: 1 / 13 - 0.001 }, conf: 0.9 });
    rejects(() => sanitize(doc, [{ op: 'page_cuts', pageId: 'pg_1', path: own('p1-v3'), cuts: { status: 'ok', by: 'user', at: 9, cuts: Array.from({ length: 13 }, (_, i) => cut(i)) } }]), 400);
    // 12 is fine.
    const ok = sanitize(doc, [{ op: 'page_cuts', pageId: 'pg_1', path: own('p1-v3'), cuts: { status: 'ok', by: 'user', at: 9, cuts: Array.from({ length: 12 }, (_, i) => cut(i)) } }]);
    expect((ok[0] as Extract<DocOp, { op: 'page_cuts' }>).cuts!.cuts).toHaveLength(12);
  });

  it('a non-hex colour: frame style, frame border, overlay shape', () => {
    const doc = fixture();
    for (const color of ['red', '#fff', 'rgb(0,0,0)', 'url(x)', '#12345g']) {
      rejects(() => sanitize(doc, [{ op: 'page_frames', pageId: 'pg_1', frameStyle: { color } }]), 400);
      rejects(() => sanitize(doc, [frameOp({ box: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 }, border: { color } })]), 400);
      rejects(() => sanitize(doc, [{ op: 'layer', pageId: 'pg_1', id: 'ly_a', patch: { kind: 'shape', box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, shape: { type: 'rect', fill: color } } }]), 400);
    }
    rejects(() => sanitize(doc, [{ op: 'page_frames', pageId: 'pg_1', frameStyle: { bg: 'white' } }]), 400);
  });

  it('a stale page_cuts path: cuts for a drawing that is no longer the page’s are refused (409), never applied to the new one', () => {
    const doc = fixture();
    const err = rejects(() => sanitize(doc, [{ op: 'page_cuts', pageId: 'pg_1', path: own('p1-v2'), cuts: { ...STAMPED, by: 'user' } }]), 409, 'CONFLICT');
    expect(err.userMessage).toMatch(/redrawn/);
    rejects(() => sanitize(doc, [{ op: 'page_cuts', pageId: 'pg_3', path: own('p1-v3'), cuts: null }]), 409);
  });

  it('a foreign, client-writable or blocked src (frames and overlays alike)', () => {
    const doc = fixture();
    const box = { x: 0.1, y: 0.1, w: 0.3, h: 0.3 };
    const layer = (path: string) => ({ op: 'layer', pageId: 'pg_1', id: 'ly_a', patch: { kind: 'image', box, src: { path } } });
    // Foreign: a path this comic does not hold (another user's object), or another project's image the doc names.
    for (const path of ['u/user-2/p/proj-9/img/other.webp', 'u/user-2/p/proj-9/img/theirs.webp', 'https://evil.example/x.png', '../../etc/passwd']) {
      rejects(() => sanitize(doc, [frameOp({ box, src: { path } })]), 400);
      rejects(() => sanitize(doc, [layer(path)]), 400);
    }
    // Client-writable: the classic `<uid>/<file>` lane.
    expect(rejects(() => sanitize(doc, [frameOp({ box, src: { path: 'user-1/classic-photo.webp' } })]), 400).userMessage).toMatch(/upload it again/);
    rejects(() => sanitize(doc, [layer('user-1/classic-photo.webp')]), 400);
    // Blocked: a take that didn't pass the content check.
    rejects(() => sanitize(doc, [frameOp({ box, src: { path: own('p1-bad') } })]), 409, 'CONTENT_POLICY');
    rejects(() => sanitize(doc, [layer(own('p1-bad'))]), 409, 'CONTENT_POLICY');
    // A planted `upload` in the public img lane (the publish boundary refuses it, so the editor does too).
    const planted = fixture();
    planted.conversation = [{ id: 'm2', role: 'user', text: 'x', at: 1, attachments: [{ path: own('planted'), source: 'upload', at: 3 }] }];
    expect(rejects(() => sanitize(planted, [frameOp({ box, src: { path: own('planted') } })]), 400).userMessage).toMatch(/outside the studio/);
  });

  it('the refusal words have one home: timeline.ts exports them, panels.ts imports them (no copy to drift)', () => {
    expect(OUTSIDE_IMAGE_MESSAGE).toBe('That photo came from an older comic, so it can’t go on a page as it is — upload it again in Media first.');
    expect(UNPUBLISHABLE_IMAGE_MESSAGE).toBe('That image was brought in from outside the studio, so it can’t go on a page as it is — upload it again in Media first.');
    const source = fs.readFileSync(path.join(__dirname, 'panels.ts'), 'utf8');
    expect(source).not.toContain(OUTSIDE_IMAGE_MESSAGE);
    expect(source).not.toContain(UNPUBLISHABLE_IMAGE_MESSAGE);
    expect(source).toMatch(/import \{[^}]*\bOUTSIDE_IMAGE_MESSAGE\b[^}]*\bUNPUBLISHABLE_IMAGE_MESSAGE\b[^}]*\} from '\.\/timeline\.js'/);
  });

  it('frames and overlays refuse an image with the very words "Use for page" (render_use) uses for it', () => {
    const doc = fixture();
    const box = { x: 0.1, y: 0.1, w: 0.3, h: 0.3 };
    const planted = fixture();
    planted.conversation = [{ id: 'm2', role: 'user', text: 'x', at: 1, attachments: [{ path: own('planted'), source: 'upload', at: 3 }] }];
    for (const [d, path] of [
      [doc, 'user-1/classic-photo.webp'],
      [planted, own('planted')]
    ] as const) {
      const useForPage = rejects(() => sanitize(d, [{ op: 'render_use', target: { kind: 'page', id: 'pg_2' }, path }]), 400).userMessage;
      expect(rejects(() => sanitize(d, [frameOp({ box, src: { path } })]), 400).userMessage).toBe(useForPage);
      expect(rejects(() => sanitize(d, [{ op: 'layer', pageId: 'pg_1', id: 'ly_a', patch: { kind: 'image', box, src: { path } } }]), 400).userMessage).toBe(useForPage);
    }
  });

  it('25 overlays (EDITOR_LIMITS.layersPerPage is 24): 409 LIMIT; an existing overlay still edits', () => {
    const doc = fixture();
    const box = { x: 0.1, y: 0.1, w: 0.1, h: 0.1 };
    doc.pages[0] = { ...doc.pages[0], layers: Array.from({ length: 24 }, (_, i) => ({ id: `ly_${i}`, kind: 'shape' as const, box, shape: { type: 'rect' as const } })) };
    rejects(() => sanitize(doc, [{ op: 'layer', pageId: 'pg_1', id: 'ly_new', patch: { kind: 'shape', box, shape: { type: 'rect' } } }]), 409, 'LIMIT');
    expect(sanitize(doc, [{ op: 'layer', pageId: 'pg_1', id: 'ly_3', patch: { opacity: 0.5 } }])).toHaveLength(1);
    // A batch that adds two more to 23 is refused at the 25th as well.
    doc.pages[0].layers = doc.pages[0].layers!.slice(0, 23);
    rejects(() => sanitize(doc, [1, 2].map((i) => ({ op: 'layer', pageId: 'pg_1', id: `ly_n${i}`, patch: { kind: 'shape', box, shape: { type: 'rect' } } }))), 409, 'LIMIT');
  });

  it('3 extra pictures on one page (EDITOR_LIMITS.sourcesPerPage is 2): 409 LIMIT, in frames and in an added panel', () => {
    const doc = fixture();
    const box = { x: 0.1, y: 0.1, w: 0.3, h: 0.3 };
    const ops = [
      { op: 'page_frames', pageId: 'pg_1', frames: [
        { panelId: 'pn_1_1', frame: { box, src: { path: own('p1-v1') } } },
        { panelId: 'pn_1_2', frame: { box, src: { path: own('p1-v2') } } },
        { panelId: 'pn_1_3', frame: { box, src: { path: 'u/user-1/p/proj-1/ref/maya.webp' } } }
      ] }
    ];
    rejects(() => sanitize(doc, ops), 409, 'LIMIT');
    // Two are fine; the same picture twice counts once.
    expect(sanitize(doc, [{ ...ops[0], frames: [ops[0].frames[0], ops[0].frames[1], { panelId: 'pn_1_3', frame: { box, src: { path: own('p1-v1') } } }] }])).toHaveLength(1);
    const two = applyOps(doc, sanitize(doc, [{ ...ops[0], frames: ops[0].frames.slice(0, 2) }]), 3);
    rejects(() => sanitize(two, [{ op: 'panel_add', pageId: 'pg_1', panel: { id: 'pn_new', n: 0, size: 'medium', shot: 'medium', action: '', castIds: [], lines: [], frame: { box, src: { path: 'u/user-1/p/proj-1/ref/maya.webp' } } } }]), 409, 'LIMIT');
  });

  it('NaN (and Infinity, and strings) anywhere a number goes', () => {
    const doc = fixture();
    rejects(() => sanitize(doc, [frameOp({ box: { x: NaN, y: 0.1, w: 0.3, h: 0.3 } })]), 400);
    rejects(() => sanitize(doc, [frameOp({ box: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 }, fit: { s: NaN, x: 0, y: 0 } })]), 400);
    rejects(() => sanitize(doc, [frameOp({ box: { x: 0.1, y: 0.1, w: Infinity, h: 0.3 } })]), 400);
    rejects(() => sanitize(doc, [frameOp({ box: { x: '0.1', y: 0.1, w: 0.3, h: 0.3 } })]), 400);
    rejects(() => sanitize(doc, [{ op: 'page_frames', pageId: 'pg_1', frameStyle: { gutter: NaN } }]), 400);
    rejects(() => sanitize(doc, [{ op: 'layer', pageId: 'pg_1', id: 'ly_a', patch: { kind: 'shape', box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, shape: { type: 'rect' }, rot: NaN } }]), 400);
    rejects(() => sanitize(doc, [{ op: 'page_cuts', pageId: 'pg_1', path: own('p1-v3'), cuts: { ...STAMPED, by: 'user', cuts: [{ ...STAMPED.cuts[0], conf: NaN }] } }]), 400);
    rejects(() => sanitize(doc, [{ op: 'balloon', pageId: 'pg_1', lineId: 'ln_1_2', patch: { rot: NaN } }]), 400);
    rejects(() => sanitize(doc, [{ op: 'balloon', pageId: 'pg_1', lineId: 'ln_1_2', patch: { minH: NaN } }]), 400);
  });

  it('the whole batch goes: one bad op refuses the good ones before it', () => {
    const doc = fixture();
    rejects(() => sanitize(doc, [{ op: 'page_frames', pageId: 'pg_1', artMode: null }, frameOp({ box: { x: 0.9, y: 0, w: 0.5, h: 0.5 } })]), 400);
  });

  it('structure and consistency: lines-per-panel held, foreign lines, unknown scene / character / page, finding text', () => {
    const doc = fixture();
    // 9 panels max.
    const nine = fixture();
    nine.pages[2] = { ...nine.pages[2], panels: Array.from({ length: 9 }, (_, i) => ({ id: `pn_x${i}`, n: i + 1, size: 'small' as const, shot: 'medium' as const, action: '', castIds: [], lines: [] })) };
    rejects(() => sanitize(nine, [{ op: 'panel_add', pageId: 'pg_3', panel: { id: 'pn_10', lines: [] } }]), 409, 'LIMIT');
    // A line of another page can't be pulled into a new panel.
    rejects(() => sanitize(doc, [{ op: 'panel_add', pageId: 'pg_1', panel: { id: 'pn_new', lines: [{ id: 'ln_2_2' }] } }]), 400);
    // Moving every line of a full panel into another full one breaks linesPerPanel (8).
    const full = fixture();
    const lines = (p: string) => Array.from({ length: 5 }, (_, i) => ({ id: `${p}_l${i}`, kind: 'speech' as const, text: 'x' }));
    full.pages[0].panels = full.pages[0].panels.map((pn, j) => (j < 2 ? { ...pn, lines: lines(pn.id) } : pn));
    rejects(() => sanitize(full, [{ op: 'panel_remove', pageId: 'pg_1', id: 'pn_1_1', linesTo: 'pn_1_2' }]), 400);
    rejects(() => sanitize(doc, [{ op: 'continuity', pageId: 'pg_1', patch: { sceneId: 'sc_ghost' } }]), 400);
    rejects(() => sanitize(doc, [{ op: 'continuity', pageId: 'pg_1', patch: { cast: { c_ghost: { outfit: 'red coat' } } } }]), 400);
    rejects(() => sanitize(doc, [{ op: 'consistency', patch: { styleKeyPageId: 'pg_ghost' } }]), 400);
    rejects(() => sanitize(doc, [{ op: 'consistency', patch: { maxRefs: 99 } }]), 400);
    rejects(() => sanitize(doc, [{ op: 'scene', id: 'sc_new', patch: { time: 'dusk' } }]), 400); // a new scene needs a name
    rejects(() => sanitize(doc, [{ op: 'finding', pageId: 'pg_1', id: 'f_1', patch: { dismissed: true, note: 'all good' } }]), 400);
    rejects(() => sanitize(doc, [{ op: 'finding', pageId: 'pg_1', id: 'f_ghost', patch: { dismissed: true } }]), 400);
  });
});

describe('page_cuts provenance: keepBy only for cuts the server stamped', () => {
  const naming = { op: 'page_cuts', pageId: 'pg_1', path: own('p1-v3'), cuts: { ...STAMPED, cuts: STAMPED.cuts.map((c, j) => ({ ...c, panelId: `pn_1_${j + 1}` })) }, moveBalloons: false };
  const keepByOf = (op: DocOp) => (op as { keepBy?: boolean }).keepBy;

  it('a client cannot forge detector cuts: keepBy on cuts the server never stamped is dropped — they are written as the user’s', () => {
    const doc = fixture();
    const forged = { ...STAMPED, by: 'detect' as const, cuts: STAMPED.cuts.map((c) => ({ ...c, conf: 0.99 })) };
    const ops = sanitize(doc, [{ op: 'page_cuts', pageId: 'pg_1', path: own('p1-v3'), cuts: forged, keepBy: true }]);
    expect(keepByOf(ops[0])).toBeUndefined();
    expect(findPage(applyOps(doc, ops, 3), 'pg_1')!.render.cuts).toEqual({ ...forged, by: 'user' });
    // Without keepBy the same cuts are the user's too (applyOp writes by: 'user').
    const after = applyOps(doc, sanitize(doc, [{ op: 'page_cuts', pageId: 'pg_1', path: own('p1-v3'), cuts: forged }]), 3);
    expect(findPage(after, 'pg_1')!.render.cuts!.by).toBe('user');
  });

  it('the editor names the cuts (no keepBy, moveBalloons:false); its undo puts the stamped cuts back with keepBy', () => {
    const doc = fixture();
    const ops = sanitize(doc, [naming]);
    expect(ops[0]).toMatchObject({ op: 'page_cuts', moveBalloons: false });
    expect(keepByOf(ops[0])).toBeUndefined();
    const named = applyOps(doc, ops, 3);
    expect(findPage(named, 'pg_1')!.render.cuts!.by).toBe('user');
    const undo = inverseOps(doc, ops);
    expect(undo[0]).toMatchObject({ op: 'page_cuts', keepBy: true, cuts: STAMPED });
    // The live cuts are the user's now: the stamped ones were remembered when the client first replaced them.
    const back = applyOps(named, sanitize(named, undo), 4);
    expect(findPage(back, 'pg_1')!.render.cuts).toEqual(STAMPED);
  });

  it('after a restart (the process record is gone) that undo is still accepted — the whole batch, never a 400 — as the user’s cuts', () => {
    const doc = fixture();
    const ops = sanitize(doc, [naming]);
    const named = applyOps(doc, ops, 3);
    const undo = inverseOps(doc, ops);
    __resetStampedCutsForTests(); // the backend slept or redeployed; the undo stack (7 days) did not
    const clean = sanitize(named, undo);
    expect(clean).toHaveLength(undo.length);
    expect(keepByOf(clean[0])).toBeUndefined();
    const back = applyOps(named, clean, 4);
    expect(findPage(back, 'pg_1')!.render.cuts).toEqual({ ...STAMPED, by: 'user' });
    expect(findPage(back, 'pg_1')!.balloons).toEqual(findPage(doc, 'pg_1')!.balloons);
  });

  it('a version of the same drawing in render.history is a durable stamp source (wave note K2a FIX)', () => {
    const doc = fixture();
    const page = doc.pages[0];
    doc.pages[0] = { ...page, render: { ...page.render, cuts: { ...naming.cuts, by: 'user' }, history: [{ ...asset(own('p1-v3')), cuts: STAMPED }, ...page.render.history] } };
    __resetStampedCutsForTests();
    const ops = sanitize(doc, [{ op: 'page_cuts', pageId: 'pg_1', path: own('p1-v3'), cuts: STAMPED, keepBy: true }]);
    expect(keepByOf(ops[0])).toBe(true);
    expect(findPage(applyOps(doc, ops, 3), 'pg_1')!.render.cuts).toEqual(STAMPED);
    // A history version of ANOTHER drawing proves nothing for this one.
    doc.pages[0] = { ...doc.pages[0], render: { ...doc.pages[0].render, history: [{ ...asset(own('p1-v1')), cuts: STAMPED }] } };
    expect(keepByOf(sanitize(doc, [{ op: 'page_cuts', pageId: 'pg_1', path: own('p1-v3'), cuts: STAMPED, keepBy: true }])[0])).toBeUndefined();
  });

  it('keepBy for the current server-stamped cuts is kept; a user-written value is never "stamped"; the undo of a user edit keeps keepBy', () => {
    const doc = fixture();
    expect(sanitize(doc, [{ op: 'page_cuts', pageId: 'pg_1', path: own('p1-v3'), cuts: STAMPED, keepBy: true }])[0]).toMatchObject({ keepBy: true });
    const userCuts = { ...STAMPED, by: 'user' as const };
    const mine = fixture();
    mine.pages[0].render.cuts = userCuts;
    expect(keepByOf(sanitize(mine, [{ op: 'page_cuts', pageId: 'pg_1', path: own('p1-v3'), cuts: { ...STAMPED, at: 99 }, keepBy: true }])[0])).toBeUndefined();
    // Undo of a user → user cuts change: the inverse carries keepBy with cuts that are already the user's (no claim).
    const edit = sanitize(mine, [{ op: 'page_cuts', pageId: 'pg_1', path: own('p1-v3'), cuts: { ...userCuts, at: 7 } }]);
    const edited = applyOps(mine, edit, 3);
    const undo = sanitize(edited, inverseOps(mine, edit));
    expect(undo[0]).toMatchObject({ op: 'page_cuts', keepBy: true });
    expect(findPage(applyOps(edited, undo, 4), 'pg_1')!.render.cuts).toEqual(userCuts);
  });

  it('moveBalloons and keepBy are booleans only', () => {
    const doc = fixture();
    rejects(() => sanitize(doc, [{ ...naming, moveBalloons: 'no' }]), 400);
    rejects(() => sanitize(doc, [{ ...naming, keepBy: 1 }]), 400);
  });
});

describe('the op shapes the editor engine sends are accepted (B9 wave notes; one test per shape)', () => {
  it('page_frames whose frame.src is the page’s own drawing: allowed and not an extra picture', () => {
    const doc = fixture();
    const box = { x: 0.1, y: 0.1, w: 0.3, h: 0.3 };
    const ops = sanitize(doc, [{ op: 'page_frames', pageId: 'pg_1', frames: [
      { panelId: 'pn_1_1', frame: { box, src: { path: own('p1-v1') } } },
      { panelId: 'pn_1_2', frame: { box, src: { path: own('p1-v2') } } },
      { panelId: 'pn_1_3', frame: { box, src: { path: own('p1-v3'), box: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 } }, fit: { s: 2, x: 0.25, y: -0.5 } } }
    ] }]);
    const after = applyOps(doc, ops, 3);
    expect(findPage(after, 'pg_1')!.panels.map((p) => p.frame?.src?.path)).toEqual([own('p1-v1'), own('p1-v2'), own('p1-v3')]);
  });

  it('frame.z on an inset (and border, lock)', () => {
    const doc = fixture();
    const [op] = sanitize(doc, [frameOp({ box: { x: 0.6, y: 0.6, w: 0.3, h: 0.3 }, z: 2, border: { w: 0.006, color: '#111111' }, locked: true })]);
    expect((op as Extract<DocOp, { op: 'page_frames' }>).frames![0].frame).toEqual({ box: { x: 0.6, y: 0.6, w: 0.3, h: 0.3 }, z: 2, border: { w: 0.006, color: '#111111' }, locked: true });
  });

  it('page_cuts naming the panels with moveBalloons:false and no keepBy', () => {
    const doc = fixture();
    const [op] = sanitize(doc, [{ op: 'page_cuts', pageId: 'pg_1', path: own('p1-v3'), cuts: { ...STAMPED, cuts: STAMPED.cuts.map((c, j) => ({ ...c, panelId: `pn_1_${j + 1}` })) }, moveBalloons: false }]);
    expect(op).toMatchObject({ op: 'page_cuts', moveBalloons: false });
    expect((op as Extract<DocOp, { op: 'page_cuts' }>).cuts!.cuts.map((c) => c.panelId)).toEqual(['pn_1_1', 'pn_1_2', 'pn_1_3']);
  });

  it('panel patch {castIds, direction:{cast:{[id]:{pos}}, offPanel, by:"user"}} (the off-panel fix)', () => {
    const doc = fixture();
    const [op] = sanitize(doc, [{ op: 'panel', pageId: 'pg_2', id: 'pn_2_2', patch: { castIds: ['c_arjun'], direction: { cast: { c_arjun: { pos: 'left' } }, offPanel: ['c_maya'], by: 'user' } } }]);
    expect(op).toEqual({ op: 'panel', pageId: 'pg_2', id: 'pn_2_2', patch: { castIds: ['c_arjun'], direction: { cast: { c_arjun: { pos: 'left' } }, offPanel: ['c_maya'], by: 'user' } } });
    const after = applyOps(doc, [op], 3);
    expect(findPage(after, 'pg_2')!.panels[1].direction).toEqual({ cast: { c_arjun: { pos: 'left' } }, offPanel: ['c_maya'], by: 'user' });
  });

  it('panel patches {placeId} and {size} on an undrawn page, and a join {castIds, action ≤ 2000, placeId, direction}', () => {
    const doc = fixture();
    expect(sanitize(doc, [{ op: 'panel', pageId: 'pg_3', id: 'pn_3_1', patch: { placeId: 'pl_market' } }])[0]).toMatchObject({ patch: { placeId: 'pl_market' } });
    expect(sanitize(doc, [{ op: 'panel', pageId: 'pg_3', id: 'pn_3_2', patch: { size: 'wide' } }])[0]).toMatchObject({ patch: { size: 'wide' } });
    const action = `${'Maya leaps the stall. '.repeat(90)}`.slice(0, 2000);
    const [join] = sanitize(doc, [{ op: 'panel', pageId: 'pg_3', id: 'pn_3_1', patch: { castIds: ['c_maya', 'c_arjun'], action, placeId: 'pl_market', direction: { lens: 'wide', light: 'warm dusk', by: 'user' } } }]);
    expect(join).toMatchObject({ patch: { castIds: ['c_maya', 'c_arjun'], placeId: 'pl_market', direction: { lens: 'wide', light: 'warm dusk', by: 'user' } } });
    expect((join as Extract<DocOp, { op: 'panel' }>).patch.action).toHaveLength(action.trim().length);
  });

  it('a panel patch never carries a frame (frames move through page_frames so their lettering follows); direction null clears', () => {
    const doc = fixture();
    const [op] = sanitize(doc, [{ op: 'panel', pageId: 'pg_1', id: 'pn_1_1', patch: { frame: { box: { x: 0, y: 0, w: 1, h: 1 } }, mood: 'tense', direction: null } }]);
    expect(op).toEqual({ op: 'panel', pageId: 'pg_1', id: 'pn_1_1', patch: { mood: 'tense', direction: null } });
  });

  it('page {layout} (undrawn pages); page drops artMode, frameStyle, layers and continuity', () => {
    const doc = fixture();
    const [op] = sanitize(doc, [{ op: 'page', id: 'pg_3', patch: { layout: 'Row 1: two panels. Row 2: one wide panel.', artMode: 'panels', frameStyle: { gutter: 0.05 }, layers: [], continuity: { notes: ['x'] } } }]);
    expect(op).toEqual({ op: 'page', id: 'pg_3', patch: { layout: 'Row 1: two panels. Row 2: one wide panel.' } });
  });

  it('a layer created with print:false (a real person’s photo, guide only; PD-5)', () => {
    const doc = fixture();
    const [op] = sanitize(doc, [{ op: 'layer', pageId: 'pg_1', id: 'ly_photo', index: 0, patch: { kind: 'image', box: { x: 0.6, y: 0.1, w: 0.3, h: 0.3 }, src: { path: 'u/user-1/p/proj-1/ref/maya.webp' }, print: false, name: 'Maya photo', clip: 'pn_1_1' } }]);
    const after = applyOps(doc, [op], 3);
    expect(findPage(after, 'pg_1')!.layers).toEqual([{ id: 'ly_photo', kind: 'image', box: { x: 0.6, y: 0.1, w: 0.3, h: 0.3 }, src: { path: 'u/user-1/p/proj-1/ref/maya.webp' }, name: 'Maya photo', clip: 'pn_1_1', print: false }]);
  });

  it('line_style {sizeScale}, line {kind:"caption"} and edition_balloon {lang, lineId, patch:{x, y, w, pinned:true}}', () => {
    const doc = fixture();
    const ops = sanitize(doc, [
      { op: 'line_style', pageId: 'pg_1', lineIds: ['ln_1_2'], patch: { sizeScale: 1.2 } },
      { op: 'line', pageId: 'pg_1', panelId: 'pn_1_2', id: 'ln_1_2', patch: { kind: 'caption' } },
      { op: 'edition_balloon', lang: 'hi', lineId: 'ln_1_2', patch: { x: 0.2, y: 0.6, w: 0.3, pinned: true } }
    ]);
    expect(ops.map((o) => o.op)).toEqual(['line_style', 'line', 'edition_balloon']);
    expect(ops[2]).toMatchObject({ patch: { x: 0.2, y: 0.6, w: 0.3, pinned: true } });
  });

  it('a whole-page `balloons` snapshot carrying rot and minH survives sanitizePatchOps unchanged', () => {
    const doc = fixture();
    const balloons: Balloon[] = [{ lineId: 'ln_1_2', x: 0.1, y: 0.55, w: 0.3, rot: -12.5, minH: 0.18, pinned: true }];
    const [op] = sanitize(doc, [{ op: 'balloons', pageId: 'pg_1', balloons }]);
    expect(op).toEqual({ op: 'balloons', pageId: 'pg_1', balloons });
    // Out of range is clamped as the client clamps it; NaN is dropped from a snapshot (never stored).
    const [clamped] = sanitize(doc, [{ op: 'balloons', pageId: 'pg_1', balloons: [{ lineId: 'ln_1_2', x: 0.1, y: 0.5, w: 0.3, rot: 80, minH: 0.9 }] }]);
    expect((clamped as Extract<DocOp, { op: 'balloons' }>).balloons[0]).toMatchObject({ rot: 45, minH: 0.6 });
  });

  it('the `balloon` op takes rot and minH (clamped; null clears)', () => {
    const doc = fixture();
    expect(sanitize(doc, [{ op: 'balloon', pageId: 'pg_1', lineId: 'ln_1_2', patch: { rot: -60, minH: 0.2 } }])[0]).toEqual({ op: 'balloon', pageId: 'pg_1', lineId: 'ln_1_2', patch: { rot: -45, minH: 0.2 } });
    expect(sanitize(doc, [{ op: 'balloon', pageId: 'pg_1', lineId: 'ln_1_2', patch: { rot: null, minH: null } }])[0]).toEqual({ op: 'balloon', pageId: 'pg_1', lineId: 'ln_1_2', patch: { rot: null, minH: null } });
  });

  it('undoing a panel removal in one batch: the panel, its lines’ balloons, translations and clipped overlays come back', () => {
    const doc = fixture();
    doc.pages[0] = { ...doc.pages[0], layers: [{ id: 'ly_star', kind: 'shape', box: { x: 0.1, y: 0.1, w: 0.1, h: 0.1 }, shape: { type: 'ellipse' }, clip: 'pn_1_2' }] };
    const withHi = applyOps(doc, [{ op: 'translation', lang: 'hi', lineId: 'ln_1_2', patch: { text: 'नमस्ते', status: 'reviewed', sourceHash: 'h', at: 3 } }], 2);
    const remove = sanitize(withHi, [{ op: 'panel_remove', pageId: 'pg_1', id: 'pn_1_2' }]);
    const removed = applyOps(withHi, remove, 3);
    expect(findPage(removed, 'pg_1')!.balloons).toEqual([]);
    const undo = inverseOps(withHi, remove);
    expect(undo.map((o) => o.op)).toEqual(['panel_add', 'balloons', 'translation', 'layer']);
    const back = applyOps(removed, sanitize(removed, undo), 4);
    expect(findPage(back, 'pg_1')!.panels.map((p) => p.id)).toEqual(['pn_1_1', 'pn_1_2', 'pn_1_3']);
    expect(findPage(back, 'pg_1')!.balloons).toEqual(findPage(withHi, 'pg_1')!.balloons);
    expect(findPage(back, 'pg_1')!.layers![0].clip).toBe('pn_1_2');
  });

  it('a scene created earlier in the batch exists for a continuity op after it; direction text is stored as written, like action text', () => {
    const doc = fixture();
    const ops = sanitize(doc, [
      { op: 'scene', id: 'sc_alley', patch: { name: 'Back alley', light: 'neon' } },
      { op: 'continuity', pageId: 'pg_2', patch: { sceneId: 'sc_alley', cast: { c_maya: { holding: ['lantern'] } } } }
    ]);
    expect(ops.map((o) => o.op)).toEqual(['scene', 'continuity']);
    // A G comic (safe mode) keeps what the user wrote, exactly as it keeps a panel's action text: softening is lossy, so
    // it happens where the text reaches the image model (prompts.ts on a safe take), never in the doc.
    const kids = sanitize(doc, [{ op: 'panel', pageId: 'pg_2', id: 'pn_2_1', patch: { action: 'the bloody blade', direction: { focus: 'the bloody blade' } } }], sctx({ rating: 'G' }));
    const patch = (kids[0] as Extract<DocOp, { op: 'panel' }>).patch;
    expect(patch.direction).toEqual({ focus: 'the bloody blade' });
    expect(patch.direction!.focus).toBe(patch.action);
    const kidsCont = sanitize(doc, [{ op: 'continuity', pageId: 'pg_2', patch: { cast: { c_maya: { holding: ['the bloody blade'] } } } }], sctx({ rating: 'PG' }));
    expect(JSON.stringify(kidsCont[0])).toContain('the bloody blade');
    const teen = sanitize(doc, [{ op: 'panel', pageId: 'pg_2', id: 'pn_2_1', patch: { direction: { focus: 'the bloody blade' } } }]);
    expect((teen[0] as Extract<DocOp, { op: 'panel' }>).patch.direction).toEqual({ focus: 'the bloody blade' });
  });

  it('finding: only `dismissed` (true / false / null)', () => {
    const doc = fixture();
    const check = currentDrawingCheck(doc.pages[0]);
    for (const dismissed of [true, false, null]) {
      const op = { op: 'finding', pageId: 'pg_1', id: 'f_1', check, patch: { dismissed } };
      expect(sanitize(doc, [op])).toEqual([op]);
    }
    rejects(() => sanitize(doc, [{ op: 'finding', pageId: 'pg_1', id: 'f_1', patch: { dismissed: true } }]), 409);
  });
});

describe('reviewing saved observations on an owned original drawing', () => {
  it('dismisses and restores one legacy statement and makes that exact page eligible across reload and retry', () => {
    const doc = fixture();
    const page = doc.pages[0];
    page.render.qc = { checkedAt: NOW, score: 0.82, issues: ['The character silhouette differs from the design sheet.'] };
    const note = savedReviewNotes(doc, page)[0];
    const op = { op: 'finding' as const, pageId: page.id, id: note.id, issueIndex: note.issueIndex, check: currentDrawingCheck(page), patch: { dismissed: true } };
    expect(previousPageFor(doc, doc.pages[1])).toBeUndefined();
    const accepted = sanitize(doc, [op]);
    const changed = applyOps(doc, accepted, NOW);
    const reloaded: ComicDoc = JSON.parse(JSON.stringify(changed));
    expect(previousPageFor(reloaded, reloaded.pages[1])?.id).toBe(page.id);
    expect(savedReviewNotes(reloaded, reloaded.pages[0])[0].dismissed).toBe(true);
    expect(reloaded.pages[0].render.qc!.issues).toEqual(page.render.qc.issues);
    expect(reloaded.spend).toEqual(doc.spend);
    expect(applyOps(reloaded, sanitize(reloaded, [op]), NOW).pages[0].render.qc).toEqual(reloaded.pages[0].render.qc);
    const inverse = inverseOps(doc, accepted);
    const restored = applyOps(reloaded, sanitize(reloaded, inverse), NOW);
    expect(previousPageFor(restored, restored.pages[1])).toBeUndefined();
    expect(restored.pages[0].render.qc).toEqual(page.render.qc);
    reloaded.pages[0].render.qc!.issues.push('The costume is wrong.');
    expect(previousPageFor(reloaded, reloaded.pages[1])).toBeUndefined();
    reloaded.pages[0].render.qc!.issues.pop();
    reloaded.pages[0].render.qc!.missingSpeakers = [{ panel: 1, castId:'c_maya' }];
    expect(previousPageFor(reloaded, reloaded.pages[1])).toBeUndefined();
  });

  it('refuses stale actions, altered issues, unsafe notes, quarantined and other-owner art', () => {
    const doc = fixture();
    const page = doc.pages[0];
    page.render.qc = { checkedAt: NOW, score: 0.82, issues: ['The palette is wrong.', 'Safety verdict is pending.', 'file:///private/art.webp'] };
    const note = savedReviewNotes(doc, page)[0];
    const op = { op: 'finding' as const, pageId: page.id, id: note.id, issueIndex: 0, check: currentDrawingCheck(page), patch: { dismissed: true } };
    const changed = applyOps(doc, sanitize(doc, [op]), NOW);
    const q = changed.pages[0].render.qc!;
    expect(visualReferenceQcAllows(q, false, own('different-art'))).toBe(false);
    rejects(() => sanitize(doc, [op], sctx({userId:'different-owner'})), 400);
    const protectedRow = savedReviewNotes(doc, page)[1];
    rejects(() => sanitize(doc, [{...op, id: protectedRow.id, issueIndex: 1}]), 400);
    expect(savedReviewNotes(doc, page)).toHaveLength(2);
    page.render.asset!.path = own('different-art');
    rejects(() => sanitize(doc, [op]), 409);
    expect(applyOps(doc, [op], NOW).pages[0].render.qc).toEqual(page.render.qc);
    page.render.asset!.path = op.check!.path;
    page.render.qc!.checkedAt += 1;
    rejects(() => sanitize(doc, [op]), 409);
    page.render.qc!.checkedAt = NOW;
    page.render.qc!.issues[0] = 'The outline is incorrect.';
    rejects(() => sanitize(doc, [op]), 400);
    page.render.qc!.issues[0] = 'The palette is wrong.';
    page.render.asset!.safety = { quarantined: true, at: NOW };
    rejects(() => sanitize(doc, [op]), 400);
    expect(savedReviewNotes(doc, page)).toEqual([]);
  });
});

describe('page_composition (LAY-1)', () => {
  const composed = (): ComicDoc => {
    const doc = plannedDoc();
    doc.format = { ...doc.format, layoutFamily: 'cinematic', layoutVariety: 'varied' };
    return doc;
  };
  const pick = (doc: ComicDoc, kinds: (k: readonly string[]) => boolean) =>
    COMPOSITIONS.find((e) => drawableFor(e) && e.panels === doc.pages[0].panels.length && kinds(e.kinds));

  it('a page drawing now keeps its layout until the drawing is done (409), Undo included', () => {
    const doc = composed();
    const entry = pick(doc, (k) => k.includes(doc.format.kind))!;
    doc.pages[0].render = { ...doc.pages[0].render, status: 'rendering' };
    const err = rejects(() => sanitize(doc, [{ op: 'page_composition', pageId: doc.pages[0].id, composition: { id: entry.id, v: 1, by: 'person' } }]), 409);
    expect(err.message).toBe(`Page ${doc.pages[0].n} is drawing now, so its layout waits until the drawing is done.`);
    rejects(() => sanitize(doc, [{ op: 'page_composition', pageId: doc.pages[0].id, composition: null, restore: { layout: 'rows', sizes: doc.pages[0].panels.map((p) => p.size) } }]), 409);
  });

  it('a new pick suits the book’s kind; an Undo’s restore puts back what the page had', () => {
    const doc = { ...composed(), format: { ...composed().format, kind: 'webtoon' as const } };
    const notStacked = pick(doc, (k) => !k.includes('webtoon'));
    if (!notStacked) return;
    const op = { op: 'page_composition', pageId: doc.pages[0].id, composition: { id: notStacked.id, v: 1, by: 'person' } };
    expect(rejects(() => sanitize(doc, [op]), 409).message).toBe('That layout is not for this kind of book.');
    const restore = { ...op, restore: { layout: doc.pages[0].layout, sizes: doc.pages[0].panels.map((p) => p.size) } };
    expect(() => sanitize(doc, [restore])).not.toThrow();
  });
});

describe('page_composition (LAY-2: who may pick, cells, Undo frames)', () => {
  const ON = { ...DEFAULT_CAPS, composedPages: true };
  /** Page 1 cut to two panels, lettering over the art (a book that can take the cells guide). */
  const twoPanels = (): ComicDoc => {
    const doc = plannedDoc();
    doc.format = { ...doc.format, layoutFamily: 'quiet', lettering: 'overlay' };
    doc.pages[0] = { ...doc.pages[0], panels: doc.pages[0].panels.slice(0, 2) };
    return doc;
  };
  const opFor = (doc: ComicDoc, id: string, extra: Record<string, unknown> = {}) => ({ op: 'page_composition', pageId: doc.pages[0].id, composition: { id, v: 1, by: 'person' }, ...extra });
  const rowSafeTwo = COMPOSITIONS.find((e) => drawableFor(e) && e.panels === 2 && e.kinds.includes('comic'))!;

  it('a new pick needs composed pages on for this person (403 with the switch off)', () => {
    const doc = twoPanels();
    const err = rejects(() => sanitize(doc, [opFor(doc, rowSafeTwo.id)]), 403, 'FORBIDDEN');
    expect(err.message).toBe('Page layouts are not on for this account yet.');
    expect(() => sanitize(doc, [opFor(doc, rowSafeTwo.id)], sctx({ caps: ON }))).not.toThrow();
  });

  it('page layouts for everyone: a row layout may be picked and is marked to draw from its rows; a cells layout may not', () => {
    const doc = twoPanels();
    const FREE = { ...DEFAULT_CAPS, composedLayouts: true };
    const [op] = sanitize(doc, [opFor(doc, rowSafeTwo.id)], sctx({ caps: FREE })) as Extract<DocOp, { op: 'page_composition' }>[];
    expect(op.composition).toMatchObject({ id: rowSafeTwo.id, plain: true });
    // The page sends no layout guide and the quote counts none, whoever draws it.
    const after = applyOps(doc, [op]);
    expect(cellsPlanned(after, after.pages[0])).toBe(false);
    expect(cellsMode(after, after.pages[0], ON)).toBe(false);
    rejects(() => sanitize(doc, [opFor(doc, 'round-window')], sctx({ caps: FREE })), 400);
    // The marker follows who is picking, not what was sent.
    const sent = { ...opFor(doc, rowSafeTwo.id), composition: { id: rowSafeTwo.id, v: 1, by: 'person', plain: true } };
    const [mine] = sanitize(doc, [sent], sctx({ caps: ON })) as Extract<DocOp, { op: 'page_composition' }>[];
    expect(mine.composition).not.toHaveProperty('plain');
  });

  it('a layout drawn into cells needs a book that takes the guide: lettering over the art', () => {
    const doc = twoPanels();
    expect(() => sanitize(doc, [opFor(doc, 'round-window')], sctx({ caps: ON }))).not.toThrow();
    const baked = { ...doc, format: { ...doc.format, lettering: 'in_art' as const } };
    rejects(() => sanitize(baked, [opFor(baked, 'round-window')], sctx({ caps: ON })), 400);
    // An Undo puts back the cells layout the page had, whatever the switch says now, with its frames.
    const frames = [{ x: 0.04, y: 0.03, w: 0.92, h: 0.5 }, null];
    const [out] = sanitize(baked, [opFor(baked, 'round-window', { restore: { layout: baked.pages[0].layout, sizes: baked.pages[0].panels.map((p) => p.size), frames } })]) as DocOp[];
    expect(out).toMatchObject({ op: 'page_composition', composition: { id: 'round-window' }, restore: { frames } });
  });

  it('Undo frames are one per panel and inside the page', () => {
    const doc = twoPanels();
    const base = { layout: doc.pages[0].layout, sizes: doc.pages[0].panels.map((p) => p.size) };
    rejects(() => sanitize(doc, [opFor(doc, rowSafeTwo.id, { restore: { ...base, frames: [null] } })]), 409);
    rejects(() => sanitize(doc, [opFor(doc, rowSafeTwo.id, { restore: { ...base, frames: [{ x: 2, y: 0, w: 1, h: 1 }, null] } })]), 400);
  });
});

describe('page_design (LAY-4: catalog ids and known words only)', () => {
  const ON = { ...DEFAULT_CAPS, composedPages: true };
  const designOp = (design: unknown) => ({ op: 'page_design', design });

  it('a first design needs composed pages on (403 off); once the comic has one, switching and Undo always work', () => {
    const doc = plannedDoc();
    expect(rejects(() => sanitize(doc, [designOp({ id: 'studio' })]), 403, 'FORBIDDEN').message).toBe('Page designs are not on for this account yet.');
    expect(sanitize(doc, [designOp({ id: 'studio' })], sctx({ caps: ON }))).toEqual([{ op: 'page_design', design: { id: 'studio' } }]);
    const designed = { ...doc, pageDesign: { id: 'studio' as const } };
    expect(sanitize(designed, [designOp({ id: 'editorial', paper: 'kraft' })])).toEqual([{ op: 'page_design', design: { id: 'editorial', paper: 'kraft' } }]);
    // Clearing (the Undo of a first design) needs no switch either.
    expect(sanitize(doc, [designOp(null)])).toEqual([{ op: 'page_design', design: null }]);
  });

  it('with designs off, Classic and then Undo puts the design back (the inverse is a restore)', () => {
    const designed = { ...plannedDoc(), pageDesign: { id: 'picturebook' as const, paper: 'kraft' as const } };
    const cleared = sanitize(designed, [designOp(null)]) as DocOp[];
    const classic = applyOps(designed, cleared, 2);
    expect(classic.pageDesign).toBeUndefined();
    const undo = inverseOps(designed, cleared);
    expect(undo).toEqual([{ op: 'page_design', design: { id: 'picturebook', paper: 'kraft' }, restore: true }]);
    const back = applyOps(classic, sanitize(classic, undo as never) as DocOp[], 3);
    expect(back.pageDesign).toEqual({ id: 'picturebook', paper: 'kraft' });
    // A first design sent without the inverse's mark still needs designs on.
    rejects(() => sanitize(classic, [designOp({ id: 'picturebook' })]), 403, 'FORBIDDEN');
  });

  it('keeps only catalog ids and known words: free text and unknown tweaks are dropped, an unknown id refused', () => {
    const doc = { ...plannedDoc(), pageDesign: { id: 'studio' as const } };
    const [out] = sanitize(doc, [designOp({ id: 'picturebook', paper: 'gold leaf', words: 'prose_under', type: '<script>', frames: 'brush', folio: 'outer', head: 'title', note: 'free text', grain: 'yes' })]) as DocOp[];
    expect(out).toEqual({ op: 'page_design', design: { id: 'picturebook', words: 'prose_under', frames: 'brush', folio: 'outer', head: 'title' } });
    rejects(() => sanitize(doc, [designOp({ id: 'my-own-design' })]), 400);
    rejects(() => sanitize(doc, [designOp('studio')]), 400);
  });

  it('a handmade book keeps its pages, and a webtoon has no page design to wear', () => {
    const handmade = { ...plannedDoc(), handmade: { v: 1 as const, status: 'collecting' as const, photos: [], order: [], share: { hideByline: true } } };
    rejects(() => sanitize(handmade, [designOp({ id: 'studio' })], sctx({ caps: ON })), 400);
    rejects(() => sanitize(handmade, [designOp(null)], sctx({ caps: ON })), 400);
    const webtoon = plannedDoc();
    webtoon.format = { ...webtoon.format, kind: 'webtoon' };
    rejects(() => sanitize(webtoon, [designOp({ id: 'studio' })], sctx({ caps: ON })), 400);
  });

  it('applies and undoes exactly through the patch path, together with the Type’s lettering preset', () => {
    const doc = plannedDoc();
    const ops = sanitize(doc, [designOp({ id: 'story_under', type: 'book' }), { op: 'letter_style', patch: { presetId: 'storybook' } }], sctx({ caps: ON })) as DocOp[];
    const after = applyOps(doc, ops, 2);
    expect(after.pageDesign).toEqual({ id: 'story_under', type: 'book' });
    const back = applyOps(after, inverseOps(doc, ops), 3);
    expect(back.pageDesign).toBeUndefined();
    expect(back.letterStyle).toEqual(doc.letterStyle);
  });
});

describe('page_composition (LAY-3: a page laid out by hand)', () => {
  const ON = { ...DEFAULT_CAPS, composedPages: true };
  const twoPanels = (): ComicDoc => {
    const doc = plannedDoc();
    doc.format = { ...doc.format, layoutFamily: 'quiet', lettering: 'overlay' };
    doc.pages[0] = { ...doc.pages[0], panels: doc.pages[0].panels.slice(0, 2) };
    return doc;
  };
  const keepOp = (doc: ComicDoc, composition: Record<string, unknown> | null, extra: Record<string, unknown> = {}) =>
    ({ op: 'page_composition', pageId: doc.pages[0].id, composition, keep: true, ...extra });
  const custom = { id: 'custom', v: 1, by: 'person' };

  it('a hand edit keeps the person’s own layout: only with composed pages on, and only as the person’s', () => {
    const doc = twoPanels();
    const [out] = sanitize(doc, [keepOp(doc, custom)], sctx({ caps: ON })) as DocOp[];
    expect(out).toMatchObject({ op: 'page_composition', keep: true, composition: { id: 'custom', by: 'person' } });
    expect(rejects(() => sanitize(doc, [keepOp(doc, custom)]), 403, 'FORBIDDEN').message).toBe('Page layouts are not on for this account yet.');
    expect(rejects(() => sanitize(doc, [keepOp(doc, { ...custom, by: 'director' })], sctx({ caps: ON })), 400).message).toBe('Invalid layout.');
    expect(rejects(() => sanitize(doc, [keepOp(doc, null)], sctx({ caps: ON })), 400).message).toBe('Nothing to change in the layout.');
  });

  it('picking a layout for a page laid out by hand and undoing it sends back each panel’s crop, border and lock', () => {
    const doc = twoPanels();
    const [first, second] = doc.pages[0].panels;
    doc.pages[0] = {
      ...doc.pages[0],
      composition: { id: 'custom', v: 1, by: 'person' },
      panels: [
        { ...first, frame: { box: { x: 0.02, y: 0.02, w: 0.96, h: 0.47 }, fit: { s: 1.4, x: 0.1, y: 0 }, border: { w: 0.006, color: '#111111' } } },
        { ...second, frame: { box: { x: 0.02, y: 0.51, w: 0.96, h: 0.47 }, locked: true } }
      ]
    };
    const row = COMPOSITIONS.find((e) => drawableFor(e) && e.panels === 2 && e.kinds.includes('comic'))!;
    const pick = sanitize(doc, [{ op: 'page_composition', pageId: doc.pages[0].id, composition: { id: row.id, v: 1, by: 'person' } }], sctx({ caps: ON })) as DocOp[];
    const after = applyOps(doc, pick, 2);
    expect(after.pages[0].panels.some((p) => p.frame)).toBe(false);
    // The Undo is let through whatever the switch says now, as the wire carries it.
    const back = applyOps(after, sanitize(after, JSON.parse(JSON.stringify(inverseOps(doc, pick)))) as DocOp[], 3);
    expect(back.pages[0].panels.map((p) => p.frame)).toEqual(doc.pages[0].panels.map((p) => p.frame));
  });

  it('a hand edit keeps the page’s own layout: a keep carrying any other catalog id is no pick (409), whatever it is', () => {
    const doc = twoPanels();
    const own = COMPOSITIONS.find((e) => drawableFor(e) && e.panels === 2 && e.kinds.includes('comic'))!;
    // Another two-panel layout, even one not for this kind of book or drawn only into cells: never through `keep`.
    const others = COMPOSITIONS.filter((e) => e.panels === 2 && e.id !== own.id);
    expect(others.length).toBeGreaterThan(0);
    doc.pages[0] = { ...doc.pages[0], composition: { id: own.id, v: 1, by: 'director' } };
    for (const other of others) {
      const err = rejects(() => sanitize(doc, [keepOp(doc, { id: other.id, v: 1, by: 'person' })], sctx({ caps: ON })), 409);
      expect(err.message).toBe('The page changed: that is not its layout any more.');
    }
    // Its own id (an edge, a shadow, breathing room) and 'custom' (frames moved) still go through.
    const [mine] = sanitize(doc, [keepOp(doc, { id: own.id, v: 1, by: 'person', shadow: true })], sctx({ caps: ON })) as DocOp[];
    expect(mine).toMatchObject({ op: 'page_composition', keep: true, composition: { id: own.id, by: 'person' } });
    expect(() => sanitize(doc, [keepOp(doc, custom)], sctx({ caps: ON }))).not.toThrow();
    // A page with no layout yet: a keep only ever makes it 'custom'.
    const bare = twoPanels();
    rejects(() => sanitize(bare, [keepOp(bare, { id: own.id, v: 1, by: 'person' })], sctx({ caps: ON })), 409);
  });

  it('nobody picks the hand layout from the catalog; an Undo may put it back', () => {
    const doc = twoPanels();
    const pick = { op: 'page_composition', pageId: doc.pages[0].id, composition: custom };
    expect(rejects(() => sanitize(doc, [pick], sctx({ caps: ON })), 400).message).toBe('That layout is not in the studio.');
    const undo = { ...pick, restore: { layout: doc.pages[0].layout, sizes: doc.pages[0].panels.map((p) => p.size) } };
    const [out] = sanitize(doc, [undo]) as DocOp[];
    expect(out).toMatchObject({ op: 'page_composition', composition: { id: 'custom' } });
    expect((out as { keep?: true }).keep).toBeUndefined();
  });
});
