// @vitest-environment node
// Every layout drawn into its own cells, painted a little off its guide and read back (LAY-2;
// docs/features/page-compositions.md § Drawn to the layout). A drawing that followed its cells is never thrown out
// because it slid a little: each layout the Director can pick reads ok up to 2% off, in both reading directions.
// Synthetic pixels only.

import { describe, expect, it } from 'vitest';
import type { Box } from '../../../../shared/comic/doc.js';
import { COMPOSITIONS, isCellsEntry, suitsKind, type CompositionEntry } from '../../../../shared/comic/composition/catalog.js';
import { growCells, pointInCell, type Cell, type GuideCell } from '../../../../shared/comic/composition/cells.js';
import { compositionCells } from '../../../../shared/comic/composition/solve.js';
import { COMPOSE_LIMITS } from '../../../../shared/comic/limits.js';
import { boxBlur, measureCellsGrey } from './cells.js';

const W = 427;
const H = 640;
/** A busy picture: no flat place anywhere, never as light as paper. */
const picture = (x: number, y: number) => 95 + Math.round(70 * Math.sin(x / 5) * Math.cos(y / 7));

const cellsFor = (entry: CompositionEntry, rtl: boolean): Cell[] => {
  const { boxes, shapes, edges } = compositionCells(entry, { rtl, aspect: 2 / 3, kind: 'comic' });
  return boxes.map((box, i) => ({ panelId: `pn_${i}`, box, ...(shapes[i] ? { shape: shapes[i] } : {}), ...(edges[i] ? { edge: edges[i] } : {}) })) as Cell[];
};

/** The page as a model draws it: each cell painted `move`d, insets last in their white ring. */
const drawn = (cells: readonly Cell[], move: (c: GuideCell, i: number) => { x: number; y: number }) => {
  const px = new Uint8Array(W * H).fill(255);
  const paint = (b: Box, shape: GuideCell['shape'], fill: (x: number, y: number) => number) => {
    for (let y = Math.max(0, Math.floor(b.y * H)); y < Math.min(H, Math.ceil((b.y + b.h) * H)); y += 1) {
      for (let x = Math.max(0, Math.floor(b.x * W)); x < Math.min(W, Math.ceil((b.x + b.w) * W)); x += 1) if (pointInCell(b, shape, (x + 0.5) / W, (y + 0.5) / H)) px[y * W + x] = fill(x, y);
    }
  };
  const grown = growCells(cells);
  const at = (c: GuideCell): Box => {
    const d = c.edge === 'bleed' ? { x: 0, y: 0 } : move(c, grown.indexOf(c));
    return { x: c.box.x + d.x, y: c.box.y + d.y, w: c.box.w, h: c.box.h };
  };
  const ring = COMPOSE_LIMITS.guideGapMin;
  for (const c of grown.filter((g) => !g.inset)) paint(at(c), c.shape, picture);
  for (const c of grown.filter((g) => g.inset)) {
    const b = at(c);
    paint({ x: b.x - ring, y: b.y - ring, w: b.w + 2 * ring, h: b.h + 2 * ring }, c.shape, () => 255);
    paint(b, c.shape, picture);
  }
  return { px: boxBlur(px, W, H), width: W, height: H };
};

const ENTRIES = COMPOSITIONS.filter((c) => isCellsEntry(c) && suitsKind(c, 'comic') && c.aspects !== 'landscape');
const DRIFTS = [0, 0.005, 0.01, 0.02];

describe('a page drawn a little off its cells', () => {
  for (const rtl of [false, true]) {
    it(`still reads as drawn to its layout, ${rtl ? 'right to left' : 'left to right'}`, () => {
      const bad: string[] = [];
      for (const entry of ENTRIES) {
        const cells = cellsFor(entry, rtl);
        for (const d of DRIFTS) {
          for (const [sx, sy] of d ? (rtl ? [[1, 1]] : [[1, 1], [-1, 1]]) : [[0, 0]]) {
            const verdict = measureCellsGrey(drawn(cells, () => ({ x: d * sx, y: d * sy })), cells);
            if (verdict.status !== 'ok') bad.push(`${entry.id}${entry.hold ? ' (held)' : ''} ${sx * d}/${sy * d}: ${verdict.status} ${verdict.cells.map((c) => c.score).join(' ')}`);
          }
        }
      }
      expect(bad).toEqual([]);
    }, 240_000);
  }
});
