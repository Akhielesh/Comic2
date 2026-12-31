// From the screen to the sheet and back. The headings and the held rows and columns lie over the top and the start of the
// box that scrolls; under the bar of a phone everything stands `bar.pad` lower.
import { Track } from './axis';
import type { Layout } from './layout';
import type { Block } from './selection';
import type { Bar } from './useBar';

export interface Frame {
  /** The size of the box that scrolls, without its scrollbars. */
  width: number;
  height: number;
  /** Letters over the columns, numbers beside the rows. */
  head: { width: number; height: number };
  bar: Bar;
}
/** Room under the last row. */
export const TAIL = 56;

export type Zone = 'cell' | 'column' | 'row' | 'corner';
export interface Hit {
  zone: Zone;
  line: number;
  column: number;
}
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export class Geometry {
  readonly pinned: { width: number; height: number };
  readonly track: Track;
  readonly size: { width: number; height: number };
  constructor(
    readonly layout: Layout,
    readonly frame: Frame
  ) {
    const { rows, columns, pinned } = layout;
    this.pinned = { width: columns.start(pinned.columns), height: rows.start(pinned.rows) };
    this.track = new Track(rows.total + TAIL, Math.max(1, frame.height - frame.head.height));
    this.size = { width: frame.head.width + columns.total + (columns.total > frame.width - frame.head.width ? 24 : 0), height: frame.bar.pad + frame.head.height + this.track.canvas };
  }

  /** How far down the sheet the page is, in pixels of the sheet. */
  down(scrollTop: number): number {
    const s = scrollTop - this.frame.bar.pad;
    return s <= 0 ? s : this.track.toSheet(s);
  }
  /** Where the headings stand on the box: under the bar, or lower while the page is at its top. */
  headTop(scrollTop: number): number {
    return Math.max(this.frame.bar.now, this.frame.bar.pad - scrollTop);
  }
  /** What has to be added to a place in the sheet to have it on the canvas: 0 unless the sheet is too long for a page. */
  shift(scrollTop: number): number {
    const s = scrollTop - this.frame.bar.pad;
    return s <= 0 ? 0 : s - this.track.toSheet(s);
  }

  /** The lines and columns in view, held ones left out. */
  inView(scrollTop: number, scrollLeft: number): Block {
    const { layout, frame } = this;
    const down = this.down(scrollTop);
    const top = down + this.headTop(scrollTop) + this.pinned.height;
    const { pinned, rows, columns } = layout;
    return {
      first: Math.max(pinned.rows, rows.at(Math.max(this.pinned.height, top))),
      last: Math.max(pinned.rows, rows.at(down + frame.height - frame.head.height)),
      from: Math.max(pinned.columns, columns.at(scrollLeft + this.pinned.width)),
      to: Math.max(pinned.columns, columns.at(scrollLeft + frame.width - frame.head.width))
    };
  }

  /** `x` from the starting side of the box, `y` from its top. `over`: the height of the names that float under the held rows. */
  hit(x: number, y: number, scrollTop: number, scrollLeft: number, floating: { line: number; height: number } | null = null): Hit {
    const { layout, frame } = this;
    const { rows, columns } = layout;
    const top = this.headTop(scrollTop);
    const at = x - frame.head.width;
    const column = columns.at(at < this.pinned.width ? at : at + scrollLeft);
    const down = y - top - frame.head.height;
    const under = down - this.pinned.height;
    const line = down < this.pinned.height ? rows.at(down) : floating && under < floating.height ? floating.line : rows.at(this.down(scrollTop) + y - frame.head.height);
    const zone: Zone = down < 0 ? (at < 0 ? 'corner' : 'column') : at < 0 ? 'row' : 'cell';
    return { zone, line, column };
  }

  /** Where cells stand on the box, from its starting side and top; only the part that shows. Null when none of it does. */
  rect(block: Block, scrollTop: number, scrollLeft: number): Rect | null {
    const { layout, frame } = this;
    const { rows, columns, pinned } = layout;
    const headTop = this.headTop(scrollTop);
    const top = headTop + frame.head.height;
    const down = this.down(scrollTop);
    const y = (line: number, end: boolean): number => {
      const at = rows.start(end ? line + 1 : line);
      if (line < pinned.rows) return top + at;
      return Math.max(top + this.pinned.height, frame.head.height + at - down);
    };
    const x = (column: number, end: boolean): number => {
      const at = columns.start(end ? column + 1 : column);
      if (column < pinned.columns) return frame.head.width + at;
      return Math.max(frame.head.width + this.pinned.width, frame.head.width + at - scrollLeft);
    };
    const [left, right] = [x(block.from, false), Math.min(frame.width, x(block.to, true))];
    const [above, below] = [y(block.first, false), Math.min(frame.height, y(block.last, true))];
    return right - left < 1 || below - above < 1 ? null : { left, top: above, width: right - left, height: below - above };
  }

  /** How far the page has to be scrolled for a cell to be seen. `near` moves as little as it can. */
  reveal(line: number, column: number, now: { top: number; left: number }, align: 'near' | 'center' | 'top', floating = 0): { top: number; left: number } {
    const { layout, frame } = this;
    const { rows, columns, pinned } = layout;
    let { top, left } = now;
    if (line >= pinned.rows) {
      // The bar may come back at any moment, so its room is kept free.
      const head = frame.bar.pad + frame.head.height + this.pinned.height + floating;
      const [from, size] = [rows.start(line), rows.size(line)];
      const room = Math.max(size, frame.height - head);
      const down = this.down(top);
      // In pixels of the sheet: a cell at `from` stands at `head.height + from - down`.
      const highest = from + frame.head.height - head;
      const lowest = highest - (room - Math.min(size, room));
      const want = align === 'top' ? highest : align === 'center' ? highest - (room - size) * 0.36 : down > highest ? highest : down < lowest + 4 ? lowest + 4 : down;
      if (want !== down) top = want <= 0 ? Math.max(0, frame.bar.pad + want) : frame.bar.pad + this.track.toScroll(want);
    }
    if (column >= pinned.columns) {
      const [from, size] = [columns.start(column), columns.size(column)];
      const room = Math.max(1, frame.width - frame.head.width - this.pinned.width);
      const first = from - this.pinned.width;
      const last = first - Math.max(0, room - size);
      left = align === 'top' ? Math.max(0, first) : left > first ? first : left < last ? last : left;
      if (align === 'center' && (now.left > first || now.left < last)) left = Math.max(0, first - (room - size) / 2);
    }
    return { top: Math.max(0, top), left: Math.max(0, left) };
  }
}
