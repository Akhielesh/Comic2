// Drawn to the layout (LAY-2; docs/features/page-compositions.md § LAY-2): which pages are drawn into cells, the cells
// entries' op (planned frames, shapes and edges, an exact inverse, the free re-crop), the planned frames page geometry
// reads, the grown guide cells, the quote's guide reference and the faces check on shaped cells. Synthetic data only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, normalizePageComposition, type Box, type ComicDoc, type Page } from '../doc';
import { pageChecks } from '../editor/checks';
import { applyOp } from '../ops';
import { drawnLayoutBoxes, estimatePanelBoxes } from '../pageGeometry';
import { quoteRenderPages, withDrawingsRefs } from '../plan';
import { estimateJobs } from '../models';
import { inverseOps } from '../undo';
import { COMPOSITIONS, compositionById, drawableFor, isCellsEntry } from './catalog';
import { cellsBook, cellsMode, cellsOf, cellsOn, cellsPlanned, cellsStatusOf, faceSafeCuts, FACE_INSET, growCells, guideCutOps, guideVerdictOf, pointInCell, recropKeep, RECROP_KEEP, withoutCellsPlan, type CellsVerdict } from './cells';
import { candidatesFor, chooseCompositions, compositionOf, withChoices } from './choose';
import { cellsLayout } from './solve';
import { COMPOSE_LIMITS } from '../limits';

const ON = { composedPages: true };
const OFF = { composedPages: false };

const docWith = (panels = 2, patch: (d: ComicDoc) => void = () => undefined): ComicDoc => {
  const doc = createEmptyDoc('doc_cells', 'Synthetic', 1);
  doc.format.layoutFamily = 'action';
  doc.format.layoutVariety = 'bold';
  doc.format.lettering = 'overlay';
  doc.pages = [
    {
      id: 'pg_1',
      n: 1,
      summary: '',
      layout: 'Row 1: one wide panel across the full width (panel 1). Row 2: one wide panel across the full width (panel 2).',
      render: emptyRender(),
      balloons: [],
      panels: Array.from({ length: panels }, (_, k) => ({ id: `pn_${k + 1}`, n: k + 1, size: 'wide', shot: 'medium', action: 'a', castIds: [], lines: [] }))
    } as unknown as Page
  ];
  patch(doc);
  return doc;
};

const pick = (doc: ComicDoc, id: string) => applyOp(doc, { op: 'page_composition', pageId: 'pg_1', composition: { id, v: 1, by: 'person' } });

describe('cells entries in the catalog', () => {
  it('are drawable only in cells mode; entries that need word zones wait for LAY-4', () => {
    const cells = COMPOSITIONS.filter(isCellsEntry);
    expect(cells.map((c) => c.id)).toEqual(expect.arrayContaining(['stagger-pair', 'offset-trio', 'lone-panel', 'slant-pair', 'slant-trio', 'bleed-reveal', 'round-window', 'shadow-lone', 'open-memory']));
    for (const c of cells) {
      expect(drawableFor(c)).toBe(false);
      expect(drawableFor(c, true)).toBe(true);
      expect(compositionById(c.fallback ?? '')?.panels).toBe(c.panels);
    }
    for (const id of ['shop-window', 'field-notes', 'tier-strips', 'tier-split', 'twin-portraits', 'twin-squares']) {
      expect(drawableFor(compositionById(id)!, true), id).toBe(false);
    }
  });

  it('writes the fallback sentence, so the page hash and a page drawn without its guide read one sentence', () => {
    const entry = compositionById('slant-pair')!;
    expect(cellsLayout(entry)?.layout).toBe(compositionById('two-tiers')!.layout!.mode === 'sentence' ? (compositionById('two-tiers')!.layout as { sentence: string }).sentence : '');
  });
});

describe('cellsMode', () => {
  it('holds for a composed page of an overlay book with a guide slot, where the flag is on', () => {
    const doc = pick(docWith(), 'two-tiers');
    expect(cellsBook(doc)).toBe(true);
    expect(cellsPlanned(doc, doc.pages[0])).toBe(true);
    expect(cellsMode(doc, doc.pages[0], ON)).toBe(true);
    expect(cellsMode(doc, doc.pages[0], OFF)).toBe(false);
    expect(cellsMode(doc, doc.pages[0], null)).toBe(false);
  });

  it('never holds for lettering in the art, a handmade book, a page without a composition or a model with one object slot', () => {
    const composed = pick(docWith(), 'two-tiers');
    expect(cellsMode({ ...composed, format: { ...composed.format, lettering: 'in_art' } }, composed.pages[0], ON)).toBe(false);
    expect(cellsMode({ ...composed, handmade: { v: 1 } as never }, composed.pages[0], ON)).toBe(false);
    expect(cellsMode(docWith(), docWith().pages[0], ON)).toBe(false);
    const legacy = { ...composed, settings: { ...composed.settings, imageModelOverride: 'nano-banana-legacy' } };
    expect(cellsBook(legacy)).toBe(false);
    expect(cellsOn(legacy, ON)).toBe(false);
    // A book reference cap of one leaves no slot for the guide either.
    expect(cellsBook({ ...composed, consistency: { ...(composed.consistency ?? {}), maxRefs: 1 } as never })).toBe(false);
  });
});

describe('the page_composition op with a cells entry', () => {
  it('plans each panel frame, keys shapes and edges by panel id and keeps the fallback sentence', () => {
    const doc = docWith();
    const next = pick(doc, 'slant-pair');
    const page = next.pages[0];
    expect(page.composition?.id).toBe('slant-pair');
    expect(page.layout).toBe(cellsLayout(compositionById('slant-pair')!)!.layout);
    expect(page.panels.every((p) => !!p.frame?.box)).toBe(true);
    expect(Object.keys(page.composition?.shapes ?? {})).toEqual(['pn_1', 'pn_2']);
    expect(page.composition?.edges).toEqual({ pn_1: 'slant', pn_2: 'slant' });
    // Not in frames mode: the page is still drawn as one picture.
    expect(page.artMode).toBeUndefined();
    expect(cellsOf(next, page).map((c) => c.box)).toEqual(page.panels.map((p) => p.frame!.box));
  });

  it('has an exact inverse: the frames go, the sentence and sizes come back', () => {
    const doc = docWith();
    const op = { op: 'page_composition' as const, pageId: 'pg_1', composition: { id: 'round-window', v: 1 as const, by: 'person' as const } };
    const inverse = inverseOps(doc, [op]);
    const after = applyOp(doc, op);
    const back = inverse.reduce((d, o) => applyOp(d, o), after);
    expect(back.pages[0]).toEqual(doc.pages[0]);
    // A row-safe pick after a cells pick drops the planned frames, and Undo puts them back.
    const cellsDoc = pick(doc, 'round-window');
    const rowOp = { op: 'page_composition' as const, pageId: 'pg_1', composition: { id: 'two-tiers', v: 1 as const, by: 'person' as const } };
    const rowInv = inverseOps(cellsDoc, [rowOp]);
    const rowAfter = applyOp(cellsDoc, rowOp);
    expect(rowAfter.pages[0].panels.some((p) => !!p.frame)).toBe(false);
    expect(rowAfter.pages[0].composition?.shapes).toBeUndefined();
    expect(rowInv.reduce((d, o) => applyOp(d, o), rowAfter).pages[0]).toEqual(cellsDoc.pages[0]);
  });

  it('changes nothing on a book that can never draw cells (lettering in the art)', () => {
    const doc = docWith(2, (d) => (d.format.lettering = 'in_art'));
    expect(pick(doc, 'slant-pair')).toBe(doc);
  });

  it('carries no shapes the catalog did not write (a client cannot inject geometry)', () => {
    const doc = docWith();
    const next = applyOp(doc, { op: 'page_composition', pageId: 'pg_1', composition: { id: 'two-tiers', v: 1, by: 'person', shapes: { pn_1: { kind: 'ellipse' } } } as never });
    expect(next.pages[0].composition?.shapes).toBeUndefined();
  });

  it('re-crops a page shown in frames: only the frames and the composition change, for free and never out of date', () => {
    const drawn = docWith(2, (d) => {
      const page = d.pages[0];
      page.render = { ...emptyRender(), status: 'ready', asset: { path: 'u/p1.png', w: 800, h: 1200 } as never, cuts: { status: 'ok', by: 'detect', at: 1, cuts: [
        { panelId: 'pn_1', drawn: 1, box: { x: 0.03, y: 0.03, w: 0.94, h: 0.45 }, conf: 0.9 },
        { panelId: 'pn_2', drawn: 2, box: { x: 0.03, y: 0.52, w: 0.94, h: 0.45 }, conf: 0.9 }
      ] } } as never;
      page.artMode = 'panels';
      page.panels = page.panels.map((p, i) => ({ ...p, frame: { box: i === 0 ? { x: 0.03, y: 0.03, w: 0.94, h: 0.45 } : { x: 0.03, y: 0.52, w: 0.94, h: 0.45 } } }));
    });
    const op = { op: 'page_composition' as const, pageId: 'pg_1', composition: { id: 'round-window', v: 1 as const, by: 'person' as const } };
    const inverse = inverseOps(drawn, [op]);
    const next = applyOp(drawn, op);
    const page = next.pages[0];
    expect(page.layout).toBe(drawn.pages[0].layout);
    expect(page.panels.map((p) => p.size)).toEqual(drawn.pages[0].panels.map((p) => p.size));
    expect(page.render).toBe(drawn.pages[0].render);
    expect(page.artMode).toBe('panels');
    expect(page.panels[1].frame?.box).not.toEqual(drawn.pages[0].panels[1].frame?.box);
    expect(page.composition?.shapes?.pn_2).toEqual({ kind: 'ellipse' });
    expect(inverse.reduce((d, o) => applyOp(d, o), next).pages[0]).toEqual(drawn.pages[0]);
  });
});

describe('planned frames in page geometry', () => {
  it('reads the planned frames before the page is drawn, and the sentence once it is drawn another way', () => {
    const planned = pick(docWith(), 'slant-pair');
    const page = planned.pages[0];
    const frames = page.panels.map((p) => p.frame!.box);
    expect(estimatePanelBoxes(page)).toEqual(frames);
    expect(drawnLayoutBoxes(planned, page)).toEqual(frames);
    const drawnClassic = { ...page, render: { ...page.render, status: 'ready', asset: { path: 'u/p.png' }, cuts: { status: 'ok', by: 'detect', at: 1, cuts: [] } } } as unknown as Page;
    expect(estimatePanelBoxes(drawnClassic)).not.toEqual(frames);
    const followed = { ...drawnClassic, render: { ...drawnClassic.render, cuts: { status: 'ok', by: 'guide', at: 1, cuts: [] } } } as unknown as Page;
    expect(estimatePanelBoxes(followed)).toEqual(frames);
    const off = { ...drawnClassic, render: { ...drawnClassic.render, cuts: { status: 'mismatch', by: 'guide', at: 1, cuts: [], note: 'off' } } } as unknown as Page;
    expect(estimatePanelBoxes(off)).not.toEqual(frames);
  });

  it('leaves a classic page byte for byte as before', () => {
    const doc = pick(docWith(), 'two-tiers');
    const page = doc.pages[0];
    const bare = { panels: page.panels.map(({ frame: _f, ...p }) => p), layout: page.layout } as unknown as Page;
    expect(estimatePanelBoxes(page)).toEqual(estimatePanelBoxes(bare));
  });
});

describe('growCells (the guide)', () => {
  it('grows each cell toward fitSlack but keeps guideGapMin of white between neighbours and inside the page', () => {
    const doc = pick(docWith(), 'two-tiers');
    const grown = growCells(cellsOf(doc, doc.pages[0]));
    const [a, b] = grown;
    expect(b.box.y - (a.box.y + a.box.h)).toBeGreaterThanOrEqual(COMPOSE_LIMITS.guideGapMin - 1e-4);
    for (const g of grown) {
      expect(g.box.w).toBeGreaterThanOrEqual(g.frame.w);
      expect(g.box.w).toBeLessThanOrEqual(g.frame.w * COMPOSE_LIMITS.fitSlack + 1e-4);
      expect(g.box.x).toBeGreaterThanOrEqual(0);
      expect(g.box.x + g.box.w).toBeLessThanOrEqual(1 + 1e-6);
    }
  });

  it('takes a bleed to the page edge and paints an inset inside its ring', () => {
    const doc = pick(docWith(), 'bleed-reveal');
    const [bleed, inset] = growCells(cellsOf(doc, doc.pages[0]));
    expect(bleed.box).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(inset.inset).toBe(true);
  });
});

describe('pointInCell', () => {
  it('reads polygons either way round and the inscribed ellipse, with an inset', () => {
    const box: Box = { x: 0, y: 0, w: 1, h: 1 };
    const tri = { kind: 'poly' as const, pts: [0, 0, 1, 0, 0, 1] };
    expect(pointInCell(box, tri, 0.2, 0.2)).toBe(true);
    expect(pointInCell(box, tri, 0.8, 0.8)).toBe(false);
    expect(pointInCell(box, { kind: 'poly', pts: [0, 0, 0, 1, 1, 0] }, 0.2, 0.2)).toBe(true);
    expect(pointInCell(box, { kind: 'ellipse' }, 0.5, 0.5)).toBe(true);
    expect(pointInCell(box, { kind: 'ellipse' }, 0.05, 0.05)).toBe(false);
    expect(pointInCell(box, undefined, 0.05, 0.5, 0.08)).toBe(false);
  });
});

describe('normalizePageComposition (LAY-2 fields)', () => {
  it('keeps convex shapes, known edges and a clamped shadow for this page’s panels only', () => {
    const out = normalizePageComposition(
      {
        id: 'slant-pair',
        v: 1,
        by: 'person',
        shapes: { pn_1: { kind: 'poly', pts: [0, 0, 1, 0, 1, 0.8, 0, 1] }, pn_9: { kind: 'ellipse' }, pn_2: { kind: 'poly', pts: [0, 0, 1, 1, 1, 0, 0, 1] } },
        edges: { pn_1: 'slant', pn_2: 'straight', pn_3: 'zigzag' },
        shadow: { dx: 0.5, dy: -0.01, color: '#ABCDEF' }
      },
      2,
      ['pn_1', 'pn_2']
    );
    expect(out?.shapes).toEqual({ pn_1: { kind: 'poly', pts: [0, 0, 1, 0, 1, 0.8, 0, 1] } });
    expect(out?.edges).toEqual({ pn_1: 'slant' });
    expect(out?.shadow).toEqual({ dx: COMPOSE_LIMITS.shadowMax, dy: -0.01, color: '#abcdef' });
  });
});

describe('the chooser in cells mode', () => {
  it('offers cells entries only when asked, and lays them out with their planned frames', () => {
    const doc = docWith();
    expect(candidatesFor(doc, 2).some((c) => isCellsEntry(c.entry))).toBe(false);
    expect(candidatesFor(doc, 2, { cells: true }).some((c) => isCellsEntry(c.entry))).toBe(true);
    const choices = chooseCompositions(doc, { cells: true, hints: { pg_1: { id: 'slant-pair' } } });
    const laid = withChoices(doc.pages, choices);
    const choice = choices.find((c) => c.pageId === 'pg_1');
    if (choice && isCellsEntry(compositionById(choice.composition.id)!)) {
      expect(laid[0].panels.every((p) => !!p.frame?.box)).toBe(true);
      expect(compositionOf(doc, laid[0])?.id).toBe(choice.composition.id);
    }
  });
});

describe('the quote', () => {
  it('adds one guide reference per page drawn into cells, on the one extra references line; other pages quote as before', () => {
    const classic = docWith();
    const composed = pick(classic, 'two-tiers');
    const base = quoteRenderPages(classic, { byok: false, tier: 'standard' });
    const cells = quoteRenderPages(composed, { byok: false, tier: 'standard' });
    expect(base.cells).toBeUndefined();
    expect(cells.cells?.pages).toBe(1);
    expect(cells.lines.find((l) => l.label === 'extra references')?.count).toBe(1);
    expect(cells.usd).toBeGreaterThan(base.usd);
    // The board's page card prices what the gate will.
    const est = estimateJobs([{ kind: 'page', count: 1, label: 'pages' }], 'standard', { byok: false });
    expect(withDrawingsRefs(composed, est, composed.pages, [], { byok: false }).usd).toBe(cells.usd);
  });
});

describe('page layouts for everyone (no drawing into cells)', () => {
  it('a book laid out by the free chooser is quoted exactly like plain rows, for whoever draws it, and sends no guide', () => {
    const doc = docWith();
    const choices = chooseCompositions(doc, { cells: false });
    expect(choices.length).toBeGreaterThan(0);
    const laid: ComicDoc = { ...doc, pages: withChoices(doc.pages, choices) };
    expect(laid.pages.every((p) => p.composition?.plain === true)).toBe(true);
    const rows: ComicDoc = { ...laid, pages: laid.pages.map(({ composition: _c, ...p }) => p as Page) };
    for (const byok of [false, true]) {
      const free = quoteRenderPages(laid, { byok, tier: 'standard' });
      expect(free.cells).toBeUndefined();
      expect(free.usd).toBe(quoteRenderPages(rows, { byok, tier: 'standard' }).usd);
    }
    for (const page of laid.pages) expect(cellsMode(laid, page, { composedPages: true })).toBe(false);
    // The marker round-trips, and laying the book out again with cells on drops it.
    expect(normalizePageComposition(laid.pages[0].composition, laid.pages[0].panels.length)).toEqual(laid.pages[0].composition);
    const again = withChoices(laid.pages, chooseCompositions(laid, { cells: true }));
    expect(again.some((p) => p.composition?.plain)).toBe(false);
  });
});

describe('the faces check on shaped cells', () => {
  it('says a round window cuts across a face it frames', () => {
    const doc = pick(docWith(), 'round-window');
    const page = doc.pages[0];
    const box = page.panels[1].frame!.box;
    page.render = { ...emptyRender(), status: 'ready', asset: { path: 'u/p.png' }, qc: { checkV: 2, keepOut: [{ kind: 'face', panel: 2, box: { x: box.x, y: box.y, w: 0.05, h: 0.05 } }], heads: [] } } as never;
    const faces = pageChecks(doc, page).find((c) => c.id === 'faces');
    expect(faces?.state).toBe('look');
    expect(faces?.detail).toMatch(/round window cuts across a face/);
  });
});

describe('the drawing lands in its cells (guideCutOps, guideVerdictOf, withoutCellsPlan)', () => {
  const drawn = (doc: ComicDoc): ComicDoc => {
    const page = doc.pages[0];
    return { ...doc, pages: [{ ...page, render: { ...emptyRender(), status: 'ready', asset: { path: 'u/pg1.png', source: 'generated', at: 1 } } } as Page] };
  };
  const verdict = (status: CellsVerdict['status'], scores: number[]): CellsVerdict => ({
    status,
    score: Math.min(...scores),
    cells: scores.map((score, i) => ({ panelId: `pn_${i + 1}`, score, cut: { x: 0.05, y: 0.04 + i * 0.5, w: 0.9, h: 0.42 } }))
  });

  it('reads ok, loose and off from the page score', () => {
    expect([0.95, 0.85, 0.7, 0.6, 0.3].map(cellsStatusOf)).toEqual(['ok', 'ok', 'loose', 'loose', 'off']);
  });

  it('ok: one moment cuts the drawing by the guide and shows the page in its planned frames, with an exact Undo', () => {
    const doc = drawn(pick(docWith(), 'round-window'));
    const page = doc.pages[0];
    const cells = cellsOf(doc, page);
    const ops = guideCutOps(page, 'u/pg1.png', cells, verdict('ok', [0.97, 0.92]), 7);
    expect(ops.map((o) => o.op)).toEqual(['page_cuts', 'page_frames']);
    const after = ops.reduce((d, o) => applyOp(d, o), doc);
    const p = after.pages[0];
    expect(p.render.cuts).toMatchObject({ status: 'ok', by: 'guide', at: 7 });
    expect(p.render.cuts?.note).toBeUndefined();
    expect(p.artMode).toBe('panels');
    expect(p.panels.map((x) => x.frame?.box)).toEqual(cells.map((c) => c.box));
    expect(guideVerdictOf(p)).toEqual({ status: 'ok' });
    const back = inverseOps(doc, ops).reduce((d, o) => applyOp(d, o), after);
    expect(back.pages[0]).toEqual(doc.pages[0]);
  });

  it('loose names the tightest panel; off keeps the page as drawn and only records the cuts', () => {
    const doc = drawn(pick(docWith(), 'round-window'));
    const page = doc.pages[0];
    const cells = cellsOf(doc, page);
    const loose = guideCutOps(page, 'u/pg1.png', cells, verdict('loose', [0.93, 0.7]), 7).reduce((d, o) => applyOp(d, o), doc).pages[0];
    expect(guideVerdictOf(loose)).toEqual({ status: 'loose', panel: 2 });
    const offOps = guideCutOps(page, 'u/pg1.png', cells, verdict('off', [0.9, 0.2]), 7);
    expect(offOps.map((o) => o.op)).toEqual(['page_cuts']);
    const off = offOps.reduce((d, o) => applyOp(d, o), doc).pages[0];
    expect(off.artMode).toBeUndefined();
    expect(off.render.cuts).toMatchObject({ status: 'mismatch', by: 'guide', note: 'off' });
    expect(guideVerdictOf(off)).toEqual({ status: 'off' });
  });

  it('never lands on another drawing (a redraw raced the measure)', () => {
    const doc = drawn(pick(docWith(), 'round-window'));
    const ops = guideCutOps(doc.pages[0], 'u/older.png', cellsOf(doc, doc.pages[0]), verdict('ok', [0.97, 0.92]), 7);
    expect(applyOp(doc, ops[0]).pages[0].render.cuts).toBeUndefined();
  });

  it('compiles a page without its guide from its row sentence; a row-safe composition stays', () => {
    const cellsDoc = pick(docWith(), 'round-window');
    expect(withoutCellsPlan(cellsDoc, 'pg_1').pages[0].composition).toBeUndefined();
    expect(drawnLayoutBoxes(withoutCellsPlan(cellsDoc, 'pg_1'), withoutCellsPlan(cellsDoc, 'pg_1').pages[0])).toEqual(
      drawnLayoutBoxes({ ...cellsDoc, pages: [{ ...cellsDoc.pages[0], composition: undefined, panels: cellsDoc.pages[0].panels.map(({ frame: _f, ...p }) => p) }] } as ComicDoc, { ...cellsDoc.pages[0], composition: undefined, panels: cellsDoc.pages[0].panels.map(({ frame: _f, ...p }) => p) } as Page)
    );
    const rowDoc = pick(docWith(), 'two-tiers');
    expect(withoutCellsPlan(rowDoc, 'pg_1')).toBe(rowDoc);
  });
});

describe('free, face-safe reframes (faceSafeCuts: panelizeAfterLetter)', () => {
  /** A page drawn into its cells that followed them: cut to its frames exactly, shown in them. */
  const followed = (id: string, face: (cut: Box) => Box, panel = 1): ComicDoc => {
    const doc = pick(docWith(), id);
    const page = { ...doc.pages[0], render: { ...emptyRender(), status: 'ready' as const, asset: { path: 'u/pg1.png', source: 'generated' as const, at: 1 } } } as Page;
    const cells = cellsOf(doc, page);
    const verdict: CellsVerdict = { status: 'ok', score: 0.95, cells: cells.map((c) => ({ panelId: c.panelId, score: 0.95, cut: { ...c.box } })) };
    const after = guideCutOps(page, 'u/pg1.png', cells, verdict, 5).reduce((d, o) => applyOp(d, o), { ...doc, pages: [page] });
    const p = after.pages[0];
    const cut = p.render.cuts!.cuts[panel - 1].box;
    return { ...after, pages: [{ ...p, render: { ...p.render, qc: { score: 0.9, issues: [], checkedAt: 2, checkV: 2, keepOut: [{ kind: 'face', panel, box: face(cut) }] } } }] };
  };

  it('slides a cut that clips a face toward it, inside the drawn slack, keeping its size and the guide as its author', () => {
    const doc = followed('stagger-pair', (cut) => ({ x: cut.x + 0.3 * cut.w, y: cut.y + 0.005, w: 0.08, h: 0.06 }));
    const page = doc.pages[0];
    const op = faceSafeCuts(page, 'u/pg1.png', 9);
    expect(op).toMatchObject({ op: 'page_cuts', pageId: 'pg_1', path: 'u/pg1.png', keepBy: true, cuts: { by: 'guide', status: 'ok', at: 9 } });
    const before = page.render.cuts!.cuts[0].box;
    const after = (op as Extract<typeof op, { op: 'page_cuts' }>)!.cuts!.cuts[0].box;
    expect(after.w).toBe(before.w);
    expect(after.h).toBe(before.h);
    expect(after.y).toBeLessThan(before.y);
    // Never past the picture the guide asked for: the frame grown by fitSlack.
    const grown = growCells(cellsOf(doc, page))[0].box;
    expect(after.y).toBeGreaterThanOrEqual(grown.y - 1e-6);
    // The other panel is untouched; the page stays in its frames (only what each frame shows moves).
    expect((op as Extract<typeof op, { op: 'page_cuts' }>)!.cuts!.cuts[1]).toEqual(page.render.cuts!.cuts[1]);
    const landed = applyOp(doc, op!).pages[0];
    expect(landed.artMode).toBe('panels');
    expect(landed.render.cuts?.by).toBe('guide');
  });

  it('leaves a face already inside, a face too big to fit and a page that did not follow its cells', () => {
    const inside = followed('stagger-pair', (cut) => ({ x: cut.x + 0.4 * cut.w, y: cut.y + 0.4 * cut.h, w: 0.05, h: 0.05 }));
    expect(faceSafeCuts(inside.pages[0], 'u/pg1.png', 9)).toBeNull();
    const huge = followed('stagger-pair', (cut) => ({ x: cut.x, y: cut.y, w: cut.w, h: cut.h * (1 - FACE_INSET) }));
    expect(faceSafeCuts(huge.pages[0], 'u/pg1.png', 9)).toBeNull();
    const clipped = followed('stagger-pair', (cut) => ({ x: cut.x + 0.3 * cut.w, y: cut.y + 0.005, w: 0.08, h: 0.06 }));
    const page = clipped.pages[0];
    const off = { ...page, render: { ...page.render, cuts: { ...page.render.cuts!, note: 'off' } } };
    expect(faceSafeCuts(off, 'u/pg1.png', 9)).toBeNull();
    // Path-guarded: never for another drawing.
    expect(faceSafeCuts(page, 'u/older.png', 9)).toBeNull();
  });
});

describe('recropKeep (a drawn page made editable, laid out again)', () => {
  // Two stacked panels cut from a 2:3 drawing, shown in frames at the same shape.
  const framed = (): ComicDoc =>
    docWith(2, (d) => {
      d.format.pageAspect = '2:3';
      const page = d.pages[0];
      d.pages[0] = {
        ...page,
        artMode: 'panels',
        panels: page.panels.map((p, i) => ({ ...p, frame: { box: { x: 0, y: i * 0.5, w: 1, h: 0.5 }, fit: { s: 2, x: 0, y: 0 } } })),
        render: {
          ...emptyRender(),
          status: 'ready',
          asset: { path: 'u/pg1.png', source: 'generated', at: 1, w: 1000, h: 1500 },
          cuts: { status: 'ok', by: 'detect', at: 1, cuts: [0, 1].map((i) => ({ panelId: `pn_${i + 1}`, drawn: i + 1, box: { x: 0, y: i * 0.5, w: 1, h: 0.5 }, conf: 0.9 })) }
        }
      } as Page;
    });

  it('keeps everything in frames of the same shape (the person\'s own zoom is not counted)', () => {
    const doc = framed();
    expect(recropKeep(doc, doc.pages[0], doc.pages[0].panels.map((p) => p.frame!.box))).toBe(1);
  });

  it('a near shape fits the drawing; a column where a row was drawn needs a redraw', () => {
    const doc = framed();
    const near = recropKeep(doc, doc.pages[0], [{ x: 0, y: 0, w: 1, h: 0.45 }, { x: 0, y: 0.45, w: 1, h: 0.55 }]);
    expect(near).toBeGreaterThanOrEqual(RECROP_KEEP);
    expect(near).toBeLessThan(1);
    const columns = recropKeep(doc, doc.pages[0], [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }]);
    expect(columns).toBeCloseTo(0.25, 2);
    expect(columns).toBeLessThan(RECROP_KEEP);
  });

  it('a panel without a new frame keeps nothing', () => {
    const doc = framed();
    expect(recropKeep(doc, doc.pages[0], [{ x: 0, y: 0, w: 1, h: 0.5 }])).toBe(0);
  });
});
