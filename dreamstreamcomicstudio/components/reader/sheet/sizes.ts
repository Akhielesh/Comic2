// How wide a column and how high a row is. The file says it for most sheets; where it does not, it is found from what the
// cells hold, once, before they are drawn. A column is never too narrow for its numbers: half a number is a wrong number.
import { KIND, type SheetCells } from '../../../packages/platform-read/src/cells';
import type { SheetShape } from '../../../packages/platform-read/src/sheetShape';
import { FONT_PX, FONT_SHARE, linesIn, PAD, type Measure } from './measure';

export const LINE_PX = 18;
/** Rows whose words are looked at to find the width of a column. */
const LOOKED_AT = 400;
const NARROWEST = 44;
const WIDEST = 320;
const TALLEST = 400;
const MOST_WRAPPED = 40_000;

export const sizeOf = (size: number | undefined): number => (size === undefined ? FONT_PX : Math.round(Math.min(72, Math.max(7, size * FONT_SHARE)) * 2) / 2);

export class Sizes {
  private seen = 0;
  /** What the widest number of a column needs, and the widest words of the first rows. */
  private readonly numbers = new Map<number, number>();
  private readonly words = new Map<number, number>();
  private readonly far = new Map<number, [low: number, high: number]>();
  /** Rows with words on several lines, or large letters, that the file gives no height. */
  private readonly tall = new Map<number, number>();
  private wrapped = 0;
  private wrapWidths = '';

  constructor(
    private readonly sheet: SheetCells,
    private readonly measure: Measure
  ) {}

  /** Takes in the rows that came since it was asked last. */
  private look(shape: SheetShape): void {
    const { sheet, measure } = this;
    const { looks } = sheet.book.head;
    for (; this.seen < sheet.parts.length; this.seen += 1) {
      const part = sheet.parts[this.seen];
      const { columns, kinds, numbers } = part;
      for (let r = 0; r < part.rows; r += 1) {
        const row = part.from + r;
        for (let i = part.at[r]; i < part.at[r + 1]; i += 1) {
          const kind = kinds[i];
          const column = columns[i];
          if (kind === KIND.number || kind === KIND.date) {
            const n = numbers[i];
            const far = this.far.get(column);
            if (far && n >= far[0] && n <= far[1] && row - part.from > 50) continue;
            if (!far) this.far.set(column, [n, n]);
            else {
              far[0] = Math.min(far[0], n);
              far[1] = Math.max(far[1], n);
            }
            const spot = { part, i };
            const look = sheet.lookOf(spot);
            if (look.wrap && kind === KIND.date) continue;
            const wide = measure(sheet.shown(spot), { bold: look.bold, size: sizeOf(look.size) }) + PAD * 2 + 1;
            if (wide > (this.numbers.get(column) ?? 0)) this.numbers.set(column, wide);
          } else if (kind !== KIND.empty && row < LOOKED_AT + (shape.head ?? 0) && row >= (shape.head ?? 0)) {
            const look = looks[part.looks[i]] ?? {};
            const words = sheet.shown({ part, i });
            // The longest line, with room for the heading's own button.
            const longest = words.split('\n').reduce((a, b) => (b.length > a.length ? b : a), '');
            const wide = measure(longest, { bold: look.bold || row === shape.head, size: sizeOf(look.size) }) + PAD * 2 + 1 + (row === shape.head ? 14 : 0);
            if (wide > (this.words.get(column) ?? 0)) this.words.set(column, wide);
          }
        }
      }
    }
  }

  /** The widths of the columns in pixels at 100 %, hidden ones 0. */
  widths(shape: SheetShape, count: number, own: ReadonlyMap<number, number>, revealed: boolean): number[] {
    this.look(shape);
    const { head } = this.sheet;
    const out: number[] = new Array(count).fill(-1);
    for (const [first, last, width] of head.widths) for (let c = first; c <= Math.min(last, count - 1); c += 1) out[c] = width;
    for (let c = 0; c < count; c += 1) {
      const numbers = this.numbers.get(c) ?? 0;
      if (out[c] >= 0) out[c] = numbers > out[c] ? Math.min(numbers, Math.max(out[c] * 2, 90)) : out[c];
      else {
        const words = this.words.get(c) ?? 0;
        out[c] = numbers || words ? Math.min(WIDEST, Math.max(NARROWEST, words, numbers)) : (head.width ?? 64);
      }
    }
    // Nothing stands beside the last column for its words to run over.
    const end = this.sheet.columns - 1;
    if (out[end] > 0) out[end] = Math.max(out[end], Math.min(WIDEST, this.words.get(end) ?? 0));
    for (const [first, last] of head.hiddenColumns) for (let c = first; c <= Math.min(last, count - 1); c += 1) out[c] = revealed ? Math.max(out[c], NARROWEST) : 0;
    for (const [c, width] of own) if (c < count && out[c]) out[c] = width;
    return out;
  }

  /** As wide as the longest words and numbers of the rows given. */
  fit(column: number, rows: Iterable<number>): number {
    let wide = NARROWEST;
    let looked = 0;
    for (const row of rows) {
      if ((looked += 1) > 5000) break;
      const spot = this.sheet.spot(row, column);
      if (!spot) continue;
      const look = this.sheet.lookOf(spot);
      for (const line of this.sheet.shown(spot).split('\n')) wide = Math.max(wide, this.measure(line, { bold: look.bold, size: sizeOf(look.size) }) + PAD * 2 + 2);
    }
    return Math.min(640, Math.ceil(wide));
  }

  /** The heights the file leaves open: words on several lines, large letters. `usual` is an ordinary row. */
  heights(widths: readonly number[], usual: number): ReadonlyMap<number, number> {
    const { sheet, measure } = this;
    const { looks } = sheet.book.head;
    const special = looks.map((l) => (l.wrap ? 1 : 0) | (l.size && sizeOf(l.size) > FONT_PX + 1 ? 2 : 0));
    if (!special.some(Boolean)) return this.tall;
    const key = widths.join();
    if (key !== this.wrapWidths) {
      this.tall.clear();
      this.wrapped = 0;
      this.wrapWidths = key;
    }
    for (; this.wrapped < sheet.parts.length; this.wrapped += 1) {
      const part = sheet.parts[this.wrapped];
      let measured = 0;
      for (let r = 0; r < part.rows && measured < MOST_WRAPPED; r += 1) {
        const row = part.from + r;
        if (sheet.heights.has(row)) continue;
        let tall = 0;
        for (let i = part.at[r]; i < part.at[r + 1]; i += 1) {
          const how = special[part.looks[i]];
          if (!how || part.kinds[i] === KIND.empty) continue;
          const look = looks[part.looks[i]];
          const size = sizeOf(look.size);
          let lines = 1;
          if (how & 1 && part.kinds[i] === KIND.text) {
            measured += 1;
            lines = linesIn(sheet.shown({ part, i }), Math.max(20, widths[part.columns[i]] - PAD * 2), measure, { bold: look.bold, size });
          }
          if (lines > 1 || size > FONT_PX + 1) tall = Math.max(tall, lines * Math.max(LINE_PX, size * 1.35) + 5);
        }
        if (tall > usual) this.tall.set(row, Math.min(TALLEST, Math.ceil(tall)));
      }
    }
    return this.tall;
  }
}
