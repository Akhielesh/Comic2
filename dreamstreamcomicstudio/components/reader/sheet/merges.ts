// Cells joined into one, found by any cell under them.
import { inArea, MOST_COLUMNS, type Area } from '../../../packages/platform-read/src/cells';

const TALL = 64;
const NONE: readonly Area[] = [];

export class Merges {
  private readonly byRow = new Map<number, Area[]>();
  /** Too many rows to be listed at each of them. */
  private readonly tall: Area[] = [];
  readonly any: boolean;

  /** `flat`: only those within one row; the rows of the others no longer stand together. */
  constructor(list: readonly Area[], flat = false) {
    const begun = new Set<number>();
    for (const a of list) {
      if (flat && a.rows > 1) continue;
      // Two never begin at the same cell; a file that says so gets the first.
      const at = a.row * MOST_COLUMNS + a.column;
      if (begun.has(at)) continue;
      begun.add(at);
      if (a.rows > TALL) this.tall.push(a);
      else
        for (let r = a.row; r < a.row + a.rows; r += 1) {
          const row = this.byRow.get(r);
          if (row) row.push(a);
          else this.byRow.set(r, [a]);
        }
    }
    this.any = this.byRow.size > 0 || this.tall.length > 0;
  }

  inRow(row: number): readonly Area[] {
    const own = this.byRow.get(row) ?? NONE;
    if (!this.tall.length) return own;
    const tall = this.tall.filter((a) => row >= a.row && row < a.row + a.rows);
    return tall.length ? [...own, ...tall] : own;
  }
  at(row: number, column: number): Area | null {
    return this.any ? (this.inRow(row).find((a) => inArea(a, row, column)) ?? null) : null;
  }
  /** The joined cells that show in some rows. */
  among(rows: Iterable<number>): Area[] {
    if (!this.any) return [];
    const out = new Set<Area>();
    for (const row of rows) for (const a of this.inRow(row)) out.add(a);
    return [...out];
  }
  /** Those to draw between two columns: each cell of the view is in one of them at most, whatever the file says. */
  inView(rows: Iterable<number>, from: number, to: number): Area[] {
    const met = new Set<Area>();
    const taken = new Set<number>();
    const out: Area[] = [];
    for (const row of rows)
      for (const a of this.inRow(row)) {
        if (a.column > to || a.column + a.columns <= from || met.has(a)) continue;
        met.add(a);
        const corner = row * MOST_COLUMNS + Math.max(a.column, from);
        if (taken.has(corner)) continue;
        taken.add(corner);
        out.push(a);
      }
    return out;
  }
}
