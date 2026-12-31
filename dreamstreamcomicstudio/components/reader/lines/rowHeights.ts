// How tall each stretch of rows is: exactly, where every row is one line; where lines are broken to the page, measured once
// it has been drawn and until then worked out from its letters. The page keeps a stretch, not a row, so half a million
// lines are some twelve thousand numbers.
import type { Layout, LineDoc, Rows } from './lineDoc';

export interface RowPage {
  /** Letters that fit on one line; 0 when lines are not broken. */
  letters: number;
  /** One line, in pixels. */
  row: number;
}

/** Rows drawn together. Paragraphs are few and tall, lines many and low. */
export const stretchOf = (layout: Layout): number => (layout === 'flowing' ? 12 : 40);
/** An empty line between two paragraphs, as a share of a line. */
export const BLANK = 0.7;

export class RowHeights {
  readonly count: number;
  private readonly tall: Float64Array;
  private readonly known: Uint8Array;
  private readonly sums: Float64Array;
  private summed = false;

  constructor(
    private readonly doc: LineDoc,
    private readonly rows: Rows,
    private readonly layout: Layout,
    readonly size: number,
    private page: RowPage
  ) {
    this.count = Math.max(1, Math.ceil(rows.count / size));
    this.tall = new Float64Array(this.count);
    this.known = new Uint8Array(this.count);
    this.sums = new Float64Array(this.count + 1);
    this.guess();
  }

  tune(page: RowPage): boolean {
    if (Math.abs(page.letters - this.page.letters) < 0.01 && page.row === this.page.row) return false;
    this.page = page;
    this.guess();
    return true;
  }
  private guess(): void {
    const { letters, row } = this.page;
    const { from, to, count } = this.rows;
    const { text } = this.doc;
    for (let i = 0; i < this.count; i += 1) {
      let lines = 0;
      for (let r = i * this.size; r < Math.min(count, (i + 1) * this.size); r += 1) {
        const long = to[r] - from[r];
        if (!letters) lines += 1;
        else if (this.layout === 'flowing' && (!long || (long < 6 && !text.slice(from[r], to[r]).trim()))) lines += BLANK;
        else lines += Math.max(1, Math.ceil(long / letters));
      }
      this.tall[i] = lines * row;
    }
    this.known.fill(letters ? 0 : 1);
    this.summed = false;
  }
  /** True when it is another height than was thought. */
  set(stretch: number, tall: number): boolean {
    if (this.known[stretch] && Math.abs(this.tall[stretch] - tall) < 0.1) return false;
    this.known[stretch] = 1;
    if (Math.abs(this.tall[stretch] - tall) < 0.1) return false;
    this.tall[stretch] = tall;
    this.summed = false;
    return true;
  }
  above(stretch: number): number {
    if (!this.summed) {
      for (let i = 0; i < this.count; i += 1) this.sums[i + 1] = this.sums[i] + this.tall[i];
      this.summed = true;
    }
    return this.sums[Math.min(this.count, Math.max(0, stretch))];
  }
  /** The stretch at a height. */
  at(height: number): number {
    this.above(0);
    let [low, high] = [0, this.count - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.sums[middle] <= height) low = middle;
      else high = middle - 1;
    }
    return low;
  }
}
