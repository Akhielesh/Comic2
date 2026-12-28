import { describe, expect, it } from 'vitest';
import type { Box, ComicDoc, Page } from '../doc';
import { createEmptyDoc } from '../doc';
import { planLetteringForPage, panelCoverage } from '../lettering/layout';
import { pageChecks } from '../editor/checks';
import { applyOp } from '../ops';
import { COMPOSITIONS, compositionById, isCellsEntry } from './catalog';
import { cellsOf, letterBoxesOn, letterBoxOf, pointInCell } from './cells';

/** A page drawn into entry `id`'s cells and cut to them, two lines in every panel. */
const drawn = (id: string, rtl = false, text = 'We leave tonight, before the tide turns.'): { doc: ComicDoc; page: Page } => {
  const e = compositionById(id)!;
  const base = createEmptyDoc('doc_letter', 'Synthetic', 1);
  const panels = Array.from({ length: e.panels }, (_, j) => ({
    id: `q${j}`,
    n: j + 1,
    size: 'wide',
    shot: 'medium',
    action: 'a',
    castIds: [],
    lines: [
      { id: `l_${j}`, kind: 'speech', text },
      { id: `m_${j}`, kind: 'speech', text: 'Then hurry.' }
    ]
  }));
  const page = { id: 'pg', n: 1, layout: '', panels, balloons: [], render: { status: 'none', history: [] } } as unknown as Page;
  const doc = { ...base, format: { ...base.format, kind: 'comic', lettering: 'overlay', pageAspect: '2:3', readingDirection: rtl ? 'rtl' : 'ltr', layoutFamily: 'action' }, pages: [page] } as unknown as ComicDoc;
  const laid = applyOp(doc, { op: 'page_composition', pageId: 'pg', composition: { id, v: 1, by: 'director' } });
  const p = laid.pages[0];
  const shown = {
    ...p,
    artMode: 'panels',
    render: { ...p.render, status: 'done', asset: { path: 'x', w: 800, h: 1200 }, cuts: { status: 'ok', by: 'guide', at: 1, cuts: p.panels.map((q, i) => ({ panelId: q.id, drawn: i + 1, box: q.frame!.box, conf: 1 })) } }
  } as unknown as Page;
  return { doc: { ...laid, pages: [shown] }, page: shown };
};

const cells = COMPOSITIONS.filter(isCellsEntry);
const covers = (outer: Box, inner: Box) => inner.x >= outer.x - 1e-3 && inner.y >= outer.y - 1e-3 && inner.x + inner.w <= outer.x + outer.w + 1e-3 && inner.y + inner.h <= outer.y + outer.h + 1e-3;

describe('letterBoxOf', () => {
  it('is the frame itself without a shape', () => {
    expect(letterBoxOf({ x: 0.1, y: 0.2, w: 0.5, h: 0.4 }, undefined)).toEqual({ x: 0.1, y: 0.2, w: 0.5, h: 0.4 });
  });

  it('keeps every corner inside the cell, on every shaped layout in both reading directions', () => {
    for (const e of cells)
      for (const rtl of [false, true]) {
        const { doc, page } = drawn(e.id, rtl);
        for (const c of cellsOf(doc, page)) {
          if (!c.shape) continue;
          const b = letterBoxOf(c.box, c.shape);
          expect(covers(c.box, b)).toBe(true);
          expect(b.w * b.h).toBeGreaterThan(0.35 * c.box.w * c.box.h);
          for (const [x, y] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]])
            expect(pointInCell(c.box, c.shape, b.x + b.w / 2 + (x - b.x - b.w / 2) * 0.99, b.y + b.h / 2 + (y - b.y - b.h / 2) * 0.99)).toBe(true);
        }
      }
  });
});

describe('lettering on pages drawn into cells', () => {
  it('puts each balloon in its own picture on every slanted, round, bleeding or inset page', () => {
    let balloons = 0;
    const strays: string[] = [];
    for (const e of cells)
      for (const rtl of [false, true]) {
        const { doc, page } = drawn(e.id, rtl);
        const all = cellsOf(doc, page);
        for (const plan of planLetteringForPage(doc, 1)!) {
          balloons += 1;
          const i = page.panels.findIndex((p) => p.lines.some((l) => l.id === plan.lineId));
          const x = (plan.x + plan.w / 2) / 1000;
          const y = (plan.y + plan.h / 2) / 1500;
          const own = pointInCell(all[i].box, all[i].shape, x, y);
          // The picture on top at that spot is the panel's own: an inset hides the picture it sits on.
          const area = (k: number) => all[k].box.w * all[k].box.h;
          const above = all.some((c, k) => k !== i && area(k) < area(i) && pointInCell(c.box, c.shape, x, y) && covers(all[i].box, c.box));
          if (!own || above) strays.push(`${e.id}${rtl ? ' rtl' : ''} panel ${i + 1}`);
        }
      }
    expect(balloons).toBeGreaterThan(50);
    expect(strays).toEqual([]);
  });

  it('leaves a page of plain frames exactly as it was', () => {
    const boxes = [0, 1].map((i) => ({ x: 0.02, y: 0.02 + i * 0.48, w: 0.96, h: 0.46 }));
    const { doc, page: slant } = drawn('slant-pair');
    // Shown in frames of its own, with no shapes and no picture to the edge.
    const plain = { ...slant, composition: { id: 'two-tiers', v: 1 as const, by: 'director' as const }, panels: slant.panels.map((p, i) => ({ ...p, frame: { box: boxes[i] } })) };
    expect(letterBoxesOn(plain, boxes)).toBe(boxes);
    // As drawn (not cut to its frames yet), the page reads its measured boxes.
    const { artMode: _shown, ...whole } = slant;
    expect(letterBoxesOn(whole, boxes)).toBe(boxes);
    expect(panelCoverage(doc, slant, planLetteringForPage(doc, 1)!).every((c) => c > 0 && c < 0.6)).toBe(true);
  });

  it('the page check says when a balloon sits in the picture beside its own, with a free fix', () => {
    const { doc, page } = drawn('slant-pair');
    const cell = cellsOf(doc, page)[1];
    // Inside panel 2's frame, above its slanted edge: panel 1's picture.
    const pinned = { lineId: 'l_1', x: cell.box.x + 0.01, y: cell.box.y + 0.004, w: 0.2, pinned: true };
    const placed = { ...page, balloons: [pinned] };
    const d = { ...doc, pages: [placed] };
    const text = pageChecks(d, placed, { plans: planLetteringForPage(d, 1)! }).find((c) => c.id === 'text')!;
    expect(text.state).toBe('look');
    expect(text.detail).toBe("Panel 2's balloon sits in panel 1's picture");
    expect(text.fixes[0]).toMatchObject({ key: 'move_clear', free: true, lineIds: ['l_1'] });
    const clear = pageChecks(doc, page, { plans: planLetteringForPage(doc, 1)! }).find((c) => c.id === 'text')!;
    expect(clear.detail).not.toMatch(/sits in/);
  });
});
