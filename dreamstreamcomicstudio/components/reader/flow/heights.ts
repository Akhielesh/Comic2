// How tall each stretch of a document is: measured where it has been drawn, guessed from its words where it has not. The
// guesses learn from what was measured, so the scroll bar soon tells the truth.
import { eachBlock, ownText } from '../../../packages/platform-read/src/blocks';
import type { FlowDoc } from './flowDoc';

export interface Page {
  /** Of the text, in pixels. */
  width: number;
  size: number;
  leading: number;
}

export class Heights {
  private readonly measured: Float64Array;
  private readonly guessed: Float64Array;
  private readonly sums: Float64Array;
  private summed = false;
  private rate = 1;
  private known = 0;
  private knownGuess = 0;

  constructor(
    private readonly doc: FlowDoc,
    private page: Page
  ) {
    const n = doc.chunks.length;
    this.measured = new Float64Array(n).fill(NaN);
    this.guessed = new Float64Array(n);
    this.sums = new Float64Array(n + 1);
    this.guess();
  }

  /** The text is set another way: what was measured no longer holds. */
  tune(page: Page): boolean {
    if (page.width === this.page.width && page.size === this.page.size && page.leading === this.page.leading) return false;
    this.page = page;
    this.measured.fill(NaN);
    this.known = this.knownGuess = 0;
    this.guess();
    return true;
  }

  private guess(): void {
    const { width, size, leading } = this.page;
    const line = Math.max(8, width / (size * 0.47));
    this.doc.chunks.forEach((chunk, i) => {
      let tall = 0;
      for (let u = chunk.from; u < chunk.to; u += 1) {
        const unit = this.doc.units[u];
        const blocks = unit.as === 'block' ? [unit.block] : unit.as === 'note' ? unit.blocks : [];
        if (unit.as === 'rows') tall += (unit.to - unit.from) * (leading + size);
        for (const block of blocks) {
          if (block.as === 'table') {
            for (const row of block.rows) tall += size + leading * row.cells.reduce((n, c) => Math.max(n, c.blocks.reduce((m, b) => m + Math.ceil((ownText(b).length * Math.max(1, row.cells.length)) / line), 0)), 1);
            continue;
          }
          eachBlock([block], (b) => {
            if (b.as === 'picture') tall += Math.min(600, b.height && b.width ? (Math.min(width, b.width) / b.width) * b.height : width * 0.6) + size * 2;
            else if (b.as === 'code') tall += b.text.split('\n').length * size * 1.3 + size * 3;
            else tall += Math.max(1, Math.ceil(ownText(b).length / line)) * leading * (b.as === 'heading' ? 1.3 : 1) + (this.doc.novel ? 0 : size * 0.8) + (b.as === 'heading' ? size * 1.6 : 0);
          });
        }
      }
      this.guessed[i] = Math.max(leading, tall);
    });
    this.summed = false;
  }

  /** True when it is another height than was thought. */
  set(chunk: number, tall: number): boolean {
    const was = this.measured[chunk];
    if (Math.abs(was - tall) < 0.1) return false;
    if (Number.isNaN(was)) this.knownGuess += this.guessed[chunk];
    else this.known -= was;
    this.known += tall;
    this.measured[chunk] = tall;
    if (this.knownGuess > 0) this.rate = Math.min(3, Math.max(0.3, this.known / this.knownGuess));
    this.summed = false;
    return true;
  }

  of(chunk: number): number {
    const tall = this.measured[chunk];
    return Number.isNaN(tall) ? this.guessed[chunk] * this.rate : tall;
  }
  /** Everything above a stretch; for the number of stretches, everything. */
  above(chunk: number): number {
    if (!this.summed) {
      for (let i = 0; i < this.guessed.length; i += 1) this.sums[i + 1] = this.sums[i] + this.of(i);
      this.summed = true;
    }
    return this.sums[chunk];
  }
}
