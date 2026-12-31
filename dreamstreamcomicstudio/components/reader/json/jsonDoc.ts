// An open file of data: its values on a tape, or, when it is not quite JSON, its lines and the place of the fault.
import { areaName, areaOf, KIND, type Area, type SheetCells } from '../../../packages/platform-read/src/cells';
import { fieldsOf, JSON_KIND, nodeAt, tableFields, type JsonFault, type JsonTape } from '../../../packages/platform-read/src/json';
import type { ReaderClient } from '../../../services/reader/readerClient';
import { ReaderError, type ReaderLoad, type ReaderPlace } from '../../../services/reader/types';
import { LineDoc } from '../lines/lineDoc';
import type { LineFile } from '../lines/LinesView';
import { SheetDoc } from '../sheet/sheetBook';

export interface Faulty {
  file: LineFile;
  fault: JsonFault;
}

const fieldName = (sheet: SheetCells, column: number): string => {
  const spot = sheet.spot(0, column);
  return spot && spot.part.kinds[spot.i] === KIND.text ? sheet.shown(spot) : '';
};

export class JsonDoc {
  private readonly tables = new Map<string, Promise<SheetDoc>>();
  private readonly lists = new Map<number, Int32Array>();
  private readonly offers = new Map<number, boolean>();

  private constructor(
    private readonly client: ReaderClient,
    readonly name: string,
    private readonly lines: boolean,
    readonly tape: JsonTape | null,
    readonly faulty: Faulty | null
  ) {}

  static async open(client: ReaderClient, name: string, { lines, most }: { lines: boolean; most: number }, io: ReaderLoad): Promise<JsonDoc> {
    const read = await client.run('json', { lines }, { signal: io.signal, progress: io.progress });
    if (read.tape) return new JsonDoc(client, name, lines, read.tape, null);
    // Not JSON after all: its words, as they are, with the fault marked.
    const words = async (encoding?: string): Promise<LineDoc> => new LineDoc({ ...(await client.run('words', encoding ? { encoding } : {}, encoding ? {} : { signal: io.signal })), as: 'code' }, most);
    const doc = await words();
    if (!doc.text.trim()) throw new ReaderError('empty');
    const stop = new AbortController();
    const colours = client.run('colours', { text: doc.text, language: 'json' }, { signal: stop.signal }).then(
      (found) => found.stretches,
      () => null
    );
    return new JsonDoc(client, name, lines, null, { fault: read.fault, file: { doc, language: 'JSON', again: words, colours, end: () => stop.abort() } });
  }

  end(): void {
    this.faulty?.file.end();
    for (const table of this.tables.values()) table.then((t) => t.end(true)).catch(() => undefined);
    this.tables.clear();
    this.client.end();
  }

  // ── Lists of alike objects ─────────────────────────────────────────────────────────────────────────────────────────

  /** Whether a value reads better as a table. */
  isTable(node: number): boolean {
    const { tape } = this;
    if (!tape || tape.kind[node] !== JSON_KIND.array) return false;
    let is = this.offers.get(node);
    if (is === undefined) this.offers.set(node, (is = tableFields(tape, node) !== null));
    return is;
  }
  table(path: string): Promise<SheetDoc> {
    let table = this.tables.get(path);
    if (!table) {
      const last = /([^.[\]"]+)"?\]?$/.exec(path)?.[1];
      const name = last && !/^\d+$/.test(last) ? last : path || this.name.replace(/\.[a-z0-9]{2,8}$/i, '');
      table = SheetDoc.fromJson(this.client, { lines: this.lines, path, name });
      table.catch(() => this.tables.delete(path));
      this.tables.set(path, table);
    }
    return table;
  }

  /** The values of a list, so the hundred thousandth is found at once. */
  private listOf(tape: JsonTape, node: number): Int32Array {
    let list = this.lists.get(node);
    if (!list) {
      list = new Int32Array(tape.size[node]);
      for (let c = node + 1, i = 0; c < tape.next[node]; c = tape.next[c], i += 1) list[i] = c;
      this.lists.set(node, list);
    }
    return list;
  }

  /** The address of cells of a table. One value and one object have their own; a block is written as cells of the list. */
  placeIn(path: string, sheet: SheetCells, area: Area): ReaderPlace {
    const { tape } = this;
    const node = tape ? nodeAt(tape, path) : null;
    const block: ReaderPlace = { in: 'cells', sheet: `$${path}`, range: areaName(area) };
    if (!tape || node === null || area.rows !== 1 || area.row === 0) return block;
    const item = this.listOf(tape, node)[area.row - 1];
    if (item === undefined) return block;
    if (area.columns >= sheet.columns) return { in: 'path', path: `${path}[${area.row - 1}]` };
    if (area.columns === 1 && tape.kind[item] === JSON_KIND.object) {
      const wanted = fieldName(sheet, area.column);
      for (const [name, , step] of fieldsOf(tape, item)) if (name === wanted) return { in: 'path', path: `${path}[${area.row - 1}]${step}` };
    }
    return block;
  }
  /** The cells of a table an address stands for; null when it is outside the list. */
  areaIn(path: string, sheet: SheetCells, place: ReaderPlace): Area | null {
    if (place.in === 'cells') return place.sheet === `$${path}` ? areaOf(place.range) : null;
    const { tape } = this;
    if (!tape || place.in !== 'path') return null;
    const [base, node] = [nodeAt(tape, path), nodeAt(tape, place.path)];
    if (base === null || node === null || node < base || node >= tape.next[base]) return null;
    if (node === base) return { row: 0, column: 0, rows: 1, columns: Math.max(1, sheet.columns) };
    const list = this.listOf(tape, base);
    let [low, high] = [0, list.length - 1];
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (list[mid] <= node) low = mid;
      else high = mid - 1;
    }
    const [item, row] = [list[low], low + 1];
    if (item !== node && tape.kind[item] === JSON_KIND.object)
      for (const [name, c] of fieldsOf(tape, item)) {
        if (node < c || node >= tape.next[c]) continue;
        for (let column = 0; column < sheet.columns; column += 1) if (fieldName(sheet, column) === name) return { row, column, rows: 1, columns: 1 };
      }
    return { row, column: 0, rows: 1, columns: Math.max(1, sheet.columns) };
  }
}
