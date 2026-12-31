// Moving through a sheet with the keyboard, with the keys every sheet app has.
import { KIND } from '../../../packages/platform-read/src/cells';
import { blockOf, type Selection } from './selection';
import type { Layout } from './layout';

export interface KeyPress {
  key: string;
  shift: boolean;
  /** Ctrl, or Cmd. */
  mod: boolean;
}

const filled = (layout: Layout, line: number, column: number): boolean => {
  const spot = layout.sheet.spot(layout.row(line), column);
  return Boolean(spot && spot.part.kinds[spot.i] !== KIND.empty);
};

/** The next one that shows, or the end of the cells that belong together. */
const step = (layout: Layout, line: number, column: number, way: 'line' | 'column', by: 1 | -1, far: boolean): [number, number] => {
  const axis = way === 'line' ? layout.rows : layout.columns;
  const next = (at: number): number | null => axis.next(at, by);
  const is = (at: number): boolean => (way === 'line' ? filled(layout, at, column) : filled(layout, line, at));
  let at = way === 'line' ? line : column;
  // Joined cells are stepped over whole.
  const joined = layout.merges.at(layout.row(line), column);
  if (joined && by === 1) at = way === 'line' ? layout.line(joined.row) + joined.rows - 1 : joined.column + joined.columns - 1;
  let to = next(at);
  if (to === null) return [line, column];
  if (far) {
    if (is(at) && is(to)) {
      for (let n = next(to); n !== null && is(n); n = next(n)) to = n;
    } else {
      while (!is(to)) {
        const n = next(to);
        if (n === null) break;
        to = n;
      }
    }
  }
  return way === 'line' ? [to, column] : [line, to];
};

/** Where a key leads; null for a key that is none of these. `page` is how many lines are in view. */
export const moveBy = ({ key, shift, mod }: KeyPress, now: Selection, layout: Layout, page: number, rtl: boolean): Selection | null => {
  if (!layout.rows.count || !layout.columns.count) return null;
  const lastLine = layout.rows.next(layout.rows.count, -1) ?? 0;
  const lastColumn = layout.columns.next(layout.columns.count, -1) ?? 0;
  const firstLine = layout.rows.next(-1, 1) ?? 0;
  const firstColumn = layout.columns.next(-1, 1) ?? 0;
  // With Shift the other corner moves.
  const [line, column] = shift ? [now.toLine, now.toColumn] : [now.line, now.column];
  let to: [number, number];
  switch (key) {
    case 'ArrowDown':
      to = step(layout, line, column, 'line', 1, mod);
      break;
    case 'ArrowUp':
      to = step(layout, line, column, 'line', -1, mod);
      break;
    case 'ArrowRight':
      to = step(layout, line, column, 'column', rtl ? -1 : 1, mod);
      break;
    case 'ArrowLeft':
      to = step(layout, line, column, 'column', rtl ? 1 : -1, mod);
      break;
    case 'Home':
      to = [mod ? firstLine : line, firstColumn];
      break;
    case 'End': {
      let last = lastColumn;
      // The end of what the row holds, or of the whole sheet.
      if (!mod) while (last > firstColumn && !filled(layout, line, last)) last = layout.columns.next(last, -1) ?? firstColumn;
      to = [mod ? lastLine : line, last];
      break;
    }
    case 'PageDown':
    case 'PageUp': {
      const by = Math.max(1, page - 1) * (key === 'PageDown' ? 1 : -1);
      let at = Math.min(lastLine, Math.max(firstLine, line + by));
      if (!layout.rows.size(at)) at = layout.rows.next(at, by > 0 ? 1 : -1) ?? line;
      to = [at, column];
      break;
    }
    default:
      return null;
  }
  if (!shift) return { line: to[0], column: to[1], toLine: to[0], toColumn: to[1] };
  return { line: now.line, column: now.column, toLine: to[0], toColumn: to[1], ...(now.whole && now.whole !== 'all' ? { whole: now.whole } : {}) };
};

/** All of a table first, then the whole sheet. */
export const selectAll = (now: Selection, layout: Layout): Selection => {
  const { body, head } = layout.shape;
  const block = blockOf(now, layout);
  const table = { first: layout.line(head ?? body.row), last: layout.line(body.row + body.rows - 1), from: body.column, to: body.column + body.columns - 1 };
  const inside = !layout.ordered && table.first >= 0 && now.line >= table.first && now.line <= table.last && now.column >= table.from && now.column <= table.to;
  const already = block.first === table.first && block.last === table.last && block.from === table.from && block.to === table.to;
  if (inside && !already && !now.whole) return { line: table.first, column: table.from, toLine: table.last, toColumn: table.to };
  return { line: 0, column: 0, toLine: Math.max(0, layout.rows.count - 1), toColumn: Math.max(0, layout.columns.count - 1), whole: 'all' };
};
