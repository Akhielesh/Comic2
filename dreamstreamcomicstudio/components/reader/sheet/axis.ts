// Where rows and columns stand. Every height and width is known before anything is drawn, so nothing on the page moves
// while it is read, and a cell a million rows down is found without looking at the ones before it.

export class Axis {
  /** Where each begins; one more than there are, so the last is the end of all. */
  private readonly starts: Float64Array;

  constructor(
    readonly count: number,
    size: (index: number) => number
  ) {
    this.starts = new Float64Array(count + 1);
    for (let i = 0; i < count; i += 1) this.starts[i + 1] = this.starts[i] + size(i);
  }

  get total(): number {
    return this.starts[this.count];
  }
  start(index: number): number {
    return this.starts[Math.min(Math.max(index, 0), this.count)];
  }
  size(index: number): number {
    return index < 0 || index >= this.count ? 0 : this.starts[index + 1] - this.starts[index];
  }
  /** From the first to the last, both included. */
  length(first: number, last: number): number {
    return this.start(last + 1) - this.start(first);
  }
  /** The one that covers a place; the hidden ones (0 wide) are never it. */
  at(px: number): number {
    if (!this.count || px <= 0) return this.next(-1, 1) ?? 0;
    if (px >= this.total) return this.next(this.count, -1) ?? Math.max(0, this.count - 1);
    let [low, high] = [0, this.count - 1];
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.starts[mid] <= px) low = mid;
      else high = mid - 1;
    }
    return low;
  }
  /** The next one that is not hidden; null at the end. */
  next(from: number, by: 1 | -1): number | null {
    for (let i = from + by; i >= 0 && i < this.count; i += by) if (this.starts[i + 1] > this.starts[i]) return i;
    return null;
  }
}

/** Browsers stop at about 17 to 33 million pixels; a longer sheet is scrolled faster than the finger moves. */
export const MOST_PIXELS = 12_000_000;

/** How far the page is scrolled, and how far down the sheet that is. The same, unless the sheet is longer than a page can be. */
export class Track {
  readonly canvas: number;
  private readonly ratio: number;
  constructor(
    readonly total: number,
    view: number
  ) {
    this.canvas = Math.min(total, MOST_PIXELS);
    const [far, near] = [total - view, this.canvas - view];
    this.ratio = total > MOST_PIXELS && near > 0 ? far / near : 1;
  }
  toSheet(scroll: number): number {
    return scroll * this.ratio;
  }
  toScroll(sheet: number): number {
    return sheet / this.ratio;
  }
}
