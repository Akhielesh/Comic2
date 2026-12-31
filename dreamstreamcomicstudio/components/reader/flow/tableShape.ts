// How wide the columns of a table are. What the file says is kept as long as it can be read: a column is never narrower
// than its longest word, and columns a program made all alike give way when one of them holds sentences and the rest numbers.
import { ownText } from '../../../packages/platform-read/src/blocks';
import type { Block } from '../../../packages/platform-read/src/contract';

export type TableBlock = Extract<Block, { as: 'table' }>;

export interface TableShape {
  columns: number;
  /** Shares of the width, one for each column, adding up to one. None: the page finds them itself. */
  shares?: number[];
  /** As wide as this, in pixels, where there is room. None: as wide as its words. */
  width?: number;
  /** Never narrower than this, in ems of the table's own letters: from there on it scrolls inside itself. */
  least: number;
}

const LETTER = 0.52;
const SIDES = 1.7;
const MOST = 96;
const READ = 200;
const PIXELS_AN_EM = 15;

/** The longest word, in ems of a bold letter: capitals are wider. */
const longest = (text: string): number =>
  text
    .slice(0, 400)
    .split(/[\s\u200b-]+/)
    .reduce((n, w) => Math.max(n, w.length * 0.57 + (w.match(/[\p{Lu}mw\u0448\u0449\u0436]/gu)?.length ?? 0) * 0.2), 0);
/** Written without spaces: any letter may start a new line. */
const DENSE = /[\u0e00-\u0eff\u3040-\u30ff\u3400-\u9fff]/;

const shapes = new WeakMap<TableBlock, TableShape>();

export const shapeOf = (table: TableBlock, parted: boolean): TableShape => {
  const known = shapes.get(table);
  if (known) return known;
  const columns = table.rows.reduce((n, r) => Math.max(n, r.cells.reduce((m, c) => m + (c.across ?? 1), 0)), 0);
  const words = new Array<number>(columns).fill(1.6);
  const letters = new Array<number>(columns).fill(3);
  /** Columns a cell of the rows above still reaches into. */
  let reached: number[] = [];
  for (const row of table.rows.slice(0, READ)) {
    let at = 0;
    const next: number[] = [];
    for (const cell of row.cells) {
      while (reached[at] > 0) {
        next[at] = reached[at] - 1;
        at += 1;
      }
      const across = cell.across ?? 1;
      if (across === 1 && at < columns)
        for (const b of cell.blocks) {
          const text = ownText(b);
          letters[at] = Math.max(letters[at], text.length);
          words[at] = Math.max(words[at], DENSE.test(text) ? 2.2 : Math.min(14, longest(text)));
        }
      for (let i = 0; i < across; i += 1) next[at + i] = (cell.down ?? 1) - 1;
      at += across;
    }
    for (; at < columns; at += 1) if (reached[at] > 0) next[at] = reached[at] - 1;
    reached = next;
  }
  const word = words.map((n) => n + SIDES);
  const wish = letters.map((n, i) => Math.max(word[i], Math.min(24, n * LETTER * 0.6 + SIDES)));
  const readable = Math.min(MOST, letters.reduce((sum, n, i) => sum + Math.max(word[i], Math.min(11, (n / 2) * LETTER + SIDES)), 0));

  const said = table.widths?.length === columns && table.widths.every((w) => w > 0) ? table.widths : undefined;
  const even = said && columns > 2 && said.every((w) => Math.abs(w - said[0]) < 3);
  const crowded = said && letters.some((n, i) => n * LETTER > 3 * Math.max(2, said[i] / PIXELS_AN_EM - SIDES));
  const kept = even && crowded ? undefined : said;
  let shape: TableShape = { columns, least: readable };
  if (kept || parted) {
    const ems = kept ? kept.map((w, i) => Math.max(w / PIXELS_AN_EM, word[i])) : wish;
    const total = ems.reduce((n, w) => n + w, 0);
    const shares = ems.map((w) => w / total);
    shape = {
      columns,
      shares,
      ...(kept ? { width: kept.reduce((n, w) => n + w, 0) } : {}),
      // Only a parted table holds its columns to their shares, so that all its parts are alike.
      least: parted ? Math.min(MOST, Math.max(readable, ...shares.map((s, i) => word[i] / s))) : readable
    };
  }
  shapes.set(table, shape);
  return shape;
};
