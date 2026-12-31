// Finding words in every sheet of a file: what the cells show, in the order of the sheets and their rows.
import { areaName, KIND, type BookCells, type SheetCells } from '../../../packages/platform-read/src/cells';
import type { FindHit } from '../../../services/reader/types';
import { fold, places, unfold } from '../flow/flowWords';

const AROUND = 40;
const SLICE_MS = 12;

const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export interface FindOptions {
  signal: AbortSignal;
  matchCase?: boolean;
  /** The sheets to look in, in order. */
  sheets: readonly SheetCells[];
  /** What a hit's place is called. */
  label(sheet: SheetCells, cell: string): string;
  /** What names a cell's row, for the line in the list of hits. */
  beside?(sheet: SheetCells, row: number, column: number): string;
  /** Rows are still coming: settles when there are more. Null once a sheet is whole. */
  more?(sheet: SheetCells): Promise<void> | null;
}

export async function* findCells(book: BookCells, words: string, { signal, matchCase = false, sheets, label, beside, more }: FindOptions): AsyncGenerator<FindHit> {
  const needle = fold(words.trim(), matchCase).text;
  if (!needle) return;
  // Words many cells share are looked at once.
  const shared = new Map<number, boolean>();
  const digits = /[\d.,:/$€£%-]|true|false/i.test(needle);
  let until = performance.now() + SLICE_MS;
  for (const sheet of sheets) {
    for (let p = 0; ; p += 1) {
      while (p >= sheet.parts.length) {
        const waiting = more?.(sheet);
        if (!waiting) break;
        await waiting;
        if (signal.aborted) return;
      }
      const part = sheet.parts[p];
      if (!part) break;
      for (let r = 0; r < part.rows; r += 1) {
        const row = part.from + r;
        for (let i = part.at[r]; i < part.at[r + 1]; i += 1) {
          const kind = part.kinds[i];
          if (kind === KIND.empty) continue;
          const at = part.words[i];
          if (at <= -2) {
            const index = -2 - at;
            let has = shared.get(index);
            if (has === undefined) shared.set(index, (has = fold(book.words[index] ?? '', matchCase).text.includes(needle)));
            if (!has) continue;
          } else if (at === -1 && kind === KIND.number && !digits) {
            // A number holds letters only when its format puts them there.
            if (!/[a-z\u0080-\uffff"]/i.test(book.head.formats[part.looks[i]]?.replace(/general/i, '') ?? '')) continue;
          }
          const text = sheet.shown({ part, i });
          const folded = fold(text, matchCase);
          const first = places(folded.text, needle).next();
          if (first.done) continue;
          const [from, to] = unfold(folded, first.value, first.value + needle.length, text.length);
          const column = part.columns[i];
          const cell = areaName({ row, column, rows: 1, columns: 1 });
          const name = beside?.(sheet, row, column);
          const before = text.slice(0, from);
          yield {
            id: `${sheet.index}!${cell}`,
            place: { in: 'cells', sheet: sheet.name, range: cell },
            before: before.length > AROUND ? `…${before.slice(-AROUND)}` : before || (name ? `${name}: ` : ''),
            match: text.slice(from, to),
            after: text.slice(to, to + AROUND * 2),
            label: label(sheet, cell)
          };
          if (signal.aborted) return;
        }
        if ((r & 63) === 0 && performance.now() > until) {
          await breathe();
          if (signal.aborted) return;
          until = performance.now() + SLICE_MS;
        }
      }
    }
  }
}
