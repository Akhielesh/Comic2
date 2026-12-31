// JSON as a list of its values, not as a tree of objects: a file of fifty megabytes opens on a phone, numbers keep every
// digit they are written with, and a name that stands there twice is there twice. Each value is a few numbers beside the
// text: what it is, where it begins and ends, and where the next one beside it stands.
//
// A file that is not JSON gives the place of the fault and a plain sentence about it. One value on every line (JSON Lines)
// is read as a list; a line with a fault is kept as the words it is.
import { KIND, MOST_COLUMNS, NO_FOOT, RowsWriter, type OnSheetPart } from './cells.js';
import { ReadRefusal } from './contract.js';
import { plainNumber } from './numberFormat.js';

export const JSON_KIND = { object: 0, array: 1, string: 2, number: 3, true: 4, false: 5, null: 6, broken: 7 } as const;

/** Nodes in the order they stand in the text; a node's children follow it, and `next` jumps past all of them. */
export interface JsonTape {
  text: string;
  kind: Uint8Array;
  start: Uint32Array;
  end: Uint32Array;
  next: Uint32Array;
  /** Values directly inside. */
  size: Uint32Array;
  /** Where its name's words begin and end, without the quotes; both 0 for a value of a list. */
  keyStart: Uint32Array;
  keyEnd: Uint32Array;
  count: number;
  /** The values are lines of a file, not of one list. */
  lines?: true;
  /** There are more values than are held. */
  cut?: true;
}
export interface JsonFault {
  /** A character of the text, and the same as line and column from 1. */
  at: number;
  line: number;
  column: number;
  say: string;
}
export type JsonRead = { tape: JsonTape; fault?: undefined } | { tape?: undefined; text: string; fault: JsonFault };

class Fault extends Error {
  constructor(
    readonly at: number,
    readonly say: string
  ) {
    super(say);
  }
}
class Full extends Error {}

class Tape {
  size = 1 << 14;
  count = 0;
  kind = new Uint8Array(this.size);
  start = new Uint32Array(this.size);
  end = new Uint32Array(this.size);
  next = new Uint32Array(this.size);
  inside = new Uint32Array(this.size);
  keyStart = new Uint32Array(this.size);
  keyEnd = new Uint32Array(this.size);
  constructor(readonly most: number) {}

  add(kind: number, start: number, keyStart: number, keyEnd: number): number {
    if (this.count >= this.most) throw new Full();
    if (this.count === this.size) {
      this.size *= 2;
      const larger = (was: Uint32Array): Uint32Array<ArrayBuffer> => {
        const out = new Uint32Array(this.size);
        out.set(was);
        return out;
      };
      const kinds = new Uint8Array(this.size);
      kinds.set(this.kind);
      this.kind = kinds;
      this.start = larger(this.start);
      this.end = larger(this.end);
      this.next = larger(this.next);
      this.inside = larger(this.inside);
      this.keyStart = larger(this.keyStart);
      this.keyEnd = larger(this.keyEnd);
    }
    const i = this.count;
    this.count += 1;
    this.kind[i] = kind;
    this.start[i] = start;
    this.keyStart[i] = keyStart;
    this.keyEnd[i] = keyEnd;
    return i;
  }
  done(text: string, more: Partial<JsonTape>): JsonTape {
    const n = this.count;
    return { text, kind: this.kind.slice(0, n), start: this.start.slice(0, n), end: this.end.slice(0, n), next: this.next.slice(0, n), size: this.inside.slice(0, n), keyStart: this.keyStart.slice(0, n), keyEnd: this.keyEnd.slice(0, n), count: n, ...more };
  }
}

const blank = (c: number): boolean => c === 32 || c === 10 || c === 13 || c === 9;
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?/y;
const MOST_DEPTH = 5000;

const stringEnd = (text: string, from: number, limit: number): number => {
  for (let i = from + 1; i < limit; i += 1) {
    const c = text.charCodeAt(i);
    if (c === 34) return i;
    if (c === 92) {
      const e = text[i + 1];
      if (e === 'u') {
        if (!/^[0-9a-f]{4}$/i.test(text.slice(i + 2, i + 6))) throw new Fault(i, 'A sign written as \\u needs four letters or digits after it.');
        i += 5;
      } else if (e !== undefined && '"\\/bfnrt'.includes(e)) i += 1;
      else throw new Fault(i, 'A backslash stands before a sign that needs none.');
    } else if (c < 32) throw new Fault(from, c === 10 || c === 13 ? 'These words have no closing quote on their line.' : 'There is a sign inside these words that must be written as a code.');
  }
  throw new Fault(from, 'These words have no closing quote.');
};

/** Reads one value from `from`; gives back where it ends. */
const readValue = (text: string, from: number, limit: number, tape: Tape): number => {
  let at = from;
  const open: number[] = [];
  const skip = (): number => {
    while (at < limit && blank(text.charCodeAt(at))) at += 1;
    return at < limit ? text.charCodeAt(at) : -1;
  };
  const ends = (): Fault => {
    const last = open[open.length - 1];
    return new Fault(last === undefined ? at : tape.start[last], last === undefined ? 'The file ends where a value should stand.' : `This ${tape.kind[last] === JSON_KIND.object ? 'curly' : 'square'} bracket is never closed.`);
  };
  let [keyStart, keyEnd] = [0, 0];
  for (;;) {
    const c = skip();
    if (c < 0) throw ends();
    const inside = open[open.length - 1];
    let node: number;
    if (c === 123 || c === 91) {
      node = tape.add(c === 123 ? JSON_KIND.object : JSON_KIND.array, at, keyStart, keyEnd);
      if (inside !== undefined) tape.inside[inside] += 1;
      open.push(node);
      if (open.length > MOST_DEPTH) throw new ReadRefusal('unsafe');
      at += 1;
      const first = skip();
      if (first === (c === 123 ? 125 : 93)) {
        // Empty: closed below.
      } else if (c === 91) {
        [keyStart, keyEnd] = [0, 0];
        continue;
      } else {
        [keyStart, keyEnd] = key();
        continue;
      }
    } else {
      const words = c === 34;
      const start = at;
      let kind: number;
      if (words) {
        at = stringEnd(text, at, limit) + 1;
        kind = JSON_KIND.string;
      } else if (c === 45 || (c >= 48 && c <= 57)) {
        NUMBER.lastIndex = at;
        const m = NUMBER.exec(text);
        if (!m) throw new Fault(at, 'This is not a number.');
        at += m[0].length;
        if (/[\w.+-]/.test(text[at] ?? '')) throw new Fault(start, m[0] === '0' ? 'A number cannot begin with a zero.' : 'This is not a number.');
        kind = JSON_KIND.number;
      } else {
        const word = ['true', 'false', 'null'].find((w) => text.startsWith(w, at) && !/\w/.test(text[at + w.length] ?? ''));
        if (!word) {
          if (c === 44) throw new Fault(at, 'There is a comma where a value should stand.');
          if (c === 93 || c === 125) {
            const comma = text.slice(from, at).trimEnd().endsWith(',');
            throw new Fault(comma ? from + text.slice(from, at).trimEnd().length - 1 : at, comma ? 'There is a comma too many before the closing bracket.' : 'There is a closing bracket where a value should stand.');
          }
          if (c === 39) throw new Fault(at, 'Words need straight double quotes around them.');
          if (c === 47) throw new Fault(at, 'JSON has no comments.');
          throw new Fault(at, 'This is neither a number nor words in quotes, nor true, false or null.');
        }
        at += word.length;
        kind = word === 'true' ? JSON_KIND.true : word === 'false' ? JSON_KIND.false : JSON_KIND.null;
      }
      node = tape.add(kind, start, keyStart, keyEnd);
      if (inside !== undefined) tape.inside[inside] += 1;
      tape.end[node] = at;
      tape.next[node] = tape.count;
      if (!open.length) return at;
    }
    // After a value: a comma and the next one, or the end of what holds it, and of what holds that.
    for (;;) {
      const holder = open[open.length - 1];
      const object = tape.kind[holder] === JSON_KIND.object;
      const n = skip();
      if (n < 0) throw ends();
      if (n === (object ? 125 : 93)) {
        at += 1;
        open.pop();
        tape.end[holder] = at;
        tape.next[holder] = tape.count;
        if (!open.length) return at;
        continue;
      }
      if (n !== 44) throw new Fault(at, n === 93 || n === 125 ? `This bracket does not close the ${object ? 'curly' : 'square'} one before it.` : 'A comma is missing before this.');
      at += 1;
      if (object) [keyStart, keyEnd] = key();
      else [keyStart, keyEnd] = [0, 0];
      break;
    }
  }

  function key(): [number, number] {
    const comma = at - 1;
    const c = skip();
    if (c < 0) throw ends();
    if (c !== 34) throw new Fault(c === 125 ? comma : at, c === 125 ? 'There is a comma too many before the closing bracket.' : 'A name in quotes should stand here.');
    const start = at + 1;
    const end = stringEnd(text, at, limit);
    at = end + 1;
    if (skip() !== 58) throw new Fault(at, 'A colon is missing after the name.');
    at += 1;
    return [start, end];
  }
};

const placeOf = (text: string, at: number, say: string): JsonFault => {
  let line = 1;
  let from = 0;
  for (let i = text.indexOf('\n'); i >= 0 && i < at; i = text.indexOf('\n', i + 1)) {
    line += 1;
    from = i + 1;
  }
  return { at, line, column: at - from + 1, say };
};

/** Every line a value of its own; null when the first lines are not. */
const readLines = (text: string, most: number): JsonTape | null => {
  const tape = new Tape(most);
  const root = tape.add(JSON_KIND.array, 0, 0, 0);
  let [good, bad, cut] = [0, 0, false];
  for (let at = 0; at < text.length; ) {
    let end = text.indexOf('\n', at);
    if (end < 0) end = text.length;
    let start = at;
    while (start < end && blank(text.charCodeAt(start))) start += 1;
    if (start < end) {
      const was = tape.count;
      try {
        let to = readValue(text, start, end, tape);
        while (to < end && blank(text.charCodeAt(to))) to += 1;
        if (to < end) throw new Fault(to, '');
        good += 1;
      } catch (error) {
        tape.count = was;
        if (error instanceof Full) {
          cut = true;
          break;
        }
        if (!(error instanceof Fault)) throw error;
        bad += 1;
        // Not a file of lines at all.
        if (good < bad && bad > 2) return null;
        let to = end;
        while (to > start && blank(text.charCodeAt(to - 1))) to -= 1;
        const node = tape.add(JSON_KIND.broken, start, 0, 0);
        tape.end[node] = to;
        tape.next[node] = tape.count;
      }
      tape.inside[root] += 1;
    }
    at = end + 1;
  }
  if (!good || (good === 1 && bad)) return null;
  tape.end[root] = text.length;
  tape.next[root] = tape.count;
  return tape.done(text, { lines: true, ...(cut ? { cut: true as const } : {}) });
};

/** `lines`: its name says that it is JSON Lines. */
export const readJson = (text: string, most = 4_000_000, lines = false): JsonRead => {
  if (!text.trim()) throw new ReadRefusal('empty');
  if (lines) {
    const tape = readLines(text, most);
    if (tape) return { tape };
  }
  const tape = new Tape(most);
  try {
    const end = readValue(text, 0, text.length, tape);
    let rest = end;
    while (rest < text.length && blank(text.charCodeAt(rest))) rest += 1;
    if (rest < text.length) {
      const list = lines ? null : readLines(text, most);
      if (list) return { tape: list };
      throw new Fault(rest, 'The first value ends before this, and a file holds only one.');
    }
    return { tape: tape.done(text, {}) };
  } catch (error) {
    if (error instanceof Full) {
      // What was read so far is shown, and everything still open ends where the reading did.
      for (let i = 0; i < tape.count; i += 1) if (!tape.next[i]) [tape.next[i], tape.end[i]] = [tape.count, text.length];
      return { tape: tape.done(text, { cut: true }) };
    }
    if (error instanceof Fault) return { text, fault: placeOf(text, error.at, error.say) };
    throw error;
  }
};

// ── Asking the tape ──────────────────────────────────────────────────────────────────────────────────────────────────

export const holds = (tape: JsonTape, i: number): boolean => tape.kind[i] <= JSON_KIND.array;
const unquoted = (raw: string): string => {
  if (!raw.includes('\\')) return raw;
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw;
  }
};
/** Its name inside the object that holds it; null in a list. */
export const nameOf = (tape: JsonTape, i: number): string | null => (tape.keyEnd[i] || tape.keyStart[i] ? unquoted(tape.text.slice(tape.keyStart[i], tape.keyEnd[i])) : null);
/** The words of a string, the digits of a number, "true", "null"; for a list or an object, its JSON as written. */
export const wordsAt = (tape: JsonTape, i: number, most = Infinity): string => {
  const [from, to] = [tape.start[i], tape.end[i]];
  if (tape.kind[i] !== JSON_KIND.string) return tape.text.slice(from, Math.min(to, from + most));
  // An escape cut in two is left out.
  const raw = to - from - 2 > most ? tape.text.slice(from + 1, from + 1 + most).replace(/\\(?:u[0-9a-f]{0,3})?$/i, '') : tape.text.slice(from + 1, to - 1);
  return unquoted(raw);
};
/** The node an address stands for: `days[3].cost`, `["a b"][0]`; "" is the whole file. Null when there is none. */
export const nodeAt = (tape: JsonTape, path: string): number | null => {
  let node = 0;
  const step = /\.?([^.[\]"\s]+)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]/y;
  let at = path.startsWith('$') ? 1 : 0;
  while (at < path.length) {
    step.lastIndex = at;
    const m = step.exec(path);
    if (!m) return null;
    at = step.lastIndex;
    let name: string | null = m[1] ?? null;
    if (m[3]) {
      try {
        name = JSON.parse(m[3]) as string;
      } catch {
        return null;
      }
    }
    const wanted = m[2] === undefined ? -1 : Number(m[2]);
    if (!holds(tape, node)) return null;
    let found = -1;
    let n = 0;
    for (let c = node + 1; c < tape.next[node]; c = tape.next[c], n += 1)
      if (wanted >= 0 ? n === wanted : nameOf(tape, c) === name) {
        found = c;
        break;
      }
    if (found < 0) return null;
    node = found;
  }
  return node;
};
/** Everything that holds a node, the outermost first, without the node itself. */
export const holdersOf = (tape: JsonTape, i: number): number[] => {
  const out: number[] = [];
  let node = 0;
  while (node < i) {
    out.push(node);
    let c = node + 1;
    while (tape.next[c] <= i) c = tape.next[c];
    node = c;
  }
  return out;
};
/** A value written out again, two spaces for each level, with every number and every name as the file has it. `flat` puts
    all of it on one line. */
export const prettyOf = (tape: JsonTape, node: number, most = Infinity, flat = false): string => {
  if (!node && tape.lines) return tape.text.length > most ? tape.text.slice(0, most) : tape.text;
  const line = (level: number): string => (flat ? '' : `\n${'  '.repeat(level)}`);
  const out: string[] = [];
  const open: number[] = [];
  let size = 0;
  let fresh = true;
  const put = (words: string): void => {
    out.push(words);
    size += words.length;
  };
  const close = (): void => {
    const holder = open.pop() as number;
    put(`${line(open.length)}${tape.kind[holder] === JSON_KIND.object ? '}' : ']'}`);
  };
  for (let i = node; i < tape.next[node]; i += 1) {
    while (open.length && tape.next[open[open.length - 1]] <= i) close();
    if (size > most) return `${out.join('').slice(0, most)}${flat ? '' : '\n'}…`;
    if (i !== node) {
      put(`${fresh ? '' : flat ? ', ' : ','}${line(open.length)}`);
      if (tape.keyEnd[i]) put(`${tape.text.slice(tape.keyStart[i] - 1, tape.keyEnd[i] + 1)}: `);
    }
    fresh = false;
    if (!holds(tape, i)) put(tape.text.slice(tape.start[i], tape.end[i]));
    else {
      const [from, to] = tape.kind[i] === JSON_KIND.object ? ['{', '}'] : ['[', ']'];
      put(tape.size[i] ? from : from + to);
      if (tape.size[i]) {
        open.push(i);
        fresh = true;
      }
    }
  }
  while (open.length) close();
  return out.join('');
};
const plainName = /^[\p{L}_$][\p{L}\p{N}_$-]*$/u;
export const stepWords = (name: string | null, index: number, first: boolean): string => (name === null ? `[${index}]` : plainName.test(name) ? `${first ? '' : '.'}${name}` : `[${JSON.stringify(name)}]`);
export const pathOf = (tape: JsonTape, i: number): string => {
  const chain = [...holdersOf(tape, i), i];
  let path = '';
  for (let n = 1; n < chain.length; n += 1) {
    const name = nameOf(tape, chain[n]);
    let index = 0;
    if (name === null) for (let c = chain[n - 1] + 1; c < chain[n]; c = tape.next[c]) index += 1;
    path += stepWords(name, index, !path);
  }
  return path;
};
/** The node a character of the text belongs to: the smallest value around it, or the one whose name it is in. */
export const nodeAtText = (tape: JsonTape, at: number): number => {
  let node = 0;
  for (;;) {
    let inside = -1;
    if (holds(tape, node))
      for (let c = node + 1; c < tape.next[node]; c = tape.next[c]) {
        const from = tape.keyEnd[c] ? tape.keyStart[c] - 1 : tape.start[c];
        if (from > at) break;
        if (at < tape.end[c]) inside = c;
      }
    if (inside < 0) return node;
    node = inside;
  }
};

// ── A list of alike objects as a table ───────────────────────────────────────────────────────────────────────────────

const MOST_FIELDS = 400;
/** The names the objects of a list share, nested ones as "user.name"; null when it is not a table. */
export const tableFields = (tape: JsonTape, node: number): string[] | null => {
  if (tape.kind[node] !== JSON_KIND.array || tape.size[node] < 2) return null;
  const seen = new Map<string, number>();
  let [objects, looked, filled] = [0, 0, 0];
  for (let c = node + 1; c < tape.next[node] && looked < 300; c = tape.next[c]) {
    looked += 1;
    if (tape.kind[c] !== JSON_KIND.object) continue;
    objects += 1;
    for (const [name] of fieldsOf(tape, c)) {
      seen.set(name, (seen.get(name) ?? 0) + 1);
      filled += 1;
    }
    if (seen.size > MOST_FIELDS) return null;
  }
  // Nearly all of them objects, and their names mostly the same.
  return objects >= looked * 0.9 && seen.size && filled >= objects * seen.size * 0.35 ? [...seen.keys()] : null;
};
/** The columns an object fills: the name over the column, the value, and its address from the object on. */
export function* fieldsOf(tape: JsonTape, object: number, prefix = '', path = '', depth = 0): Generator<[name: string, node: number, path: string]> {
  for (let c = object + 1; c < tape.next[object]; c = tape.next[c]) {
    const own = nameOf(tape, c) ?? '';
    const step = path + stepWords(own, 0, false);
    if (tape.kind[c] === JSON_KIND.object && tape.size[c] && tape.size[c] <= 12 && depth < 2) yield* fieldsOf(tape, c, `${prefix}${own}.`, step, depth + 1);
    else yield [prefix + own, c, step];
  }
}
/** The list as a sheet: its names in the first row, one row for each object. */
export const jsonTable = (tape: JsonTape, node: number, name: string, on: OnSheetPart, mostCells = 1_000_000): void => {
  // A name that only comes later in the list still gets its column, after the others.
  const at = new Map((tableFields(tape, node) ?? []).map((f, i) => [f, i]));
  for (let c = node + 1; c < tape.next[node]; c = tape.next[c]) if (tape.kind[c] === JSON_KIND.object) for (const [f] of fieldsOf(tape, c)) if (!at.has(f) && at.size < MOST_COLUMNS) at.set(f, at.size);
  if (!at.size) at.set('value', 0);
  on({ what: 'book', book: { sheets: [{ name }], active: 0, looks: [{}, { bold: true }], formats: ['General', 'General'], ruleLooks: [], names: [], left: [] } });
  on({ what: 'head', sheet: 0, head: { rows: tape.size[node] + 1, columns: at.size, widths: [], hiddenColumns: [], frozen: { rows: 1, columns: 0 } } });
  const writer = new RowsWriter(0, (rows) => on({ what: 'rows', rows }));
  const put = (column: number, value: number): void => {
    const kind = tape.kind[value];
    if (kind === JSON_KIND.null) return;
    if (kind === JSON_KIND.number) {
      const words = wordsAt(tape, value);
      const n = Number(words);
      writer.cell(column, KIND.number, n, plainNumber(n) === words ? null : words, 0);
    } else if (kind === JSON_KIND.true || kind === JSON_KIND.false) writer.cell(column, KIND.boolean, kind === JSON_KIND.true ? 1 : 0, kind === JSON_KIND.true ? 'true' : 'false', 0);
    else {
      const words = holds(tape, value) ? prettyOf(tape, value, 2000, true) : wordsAt(tape, value, 2000);
      if (words) writer.cell(column, KIND.text, 0, words, 0);
    }
  };
  writer.row(0);
  for (const [f, i] of at) writer.cell(i, KIND.text, 0, f, 1);
  let [row, cut] = [0, 0];
  for (let c = node + 1; c < tape.next[node]; c = tape.next[c]) {
    row += 1;
    if (writer.count >= mostCells) {
      cut += 1;
      continue;
    }
    writer.row(row);
    if (tape.kind[c] !== JSON_KIND.object) {
      put(0, c);
      continue;
    }
    // Two values under one name: the last one counts, as everywhere.
    const cells = new Map<number, number>();
    for (const [f, n] of fieldsOf(tape, c)) {
      const i = at.get(f);
      if (i !== undefined) cells.set(i, n);
    }
    for (const [i, n] of [...cells].sort((a, b) => a[0] - b[0])) put(i, n);
  }
  writer.flush();
  on({ what: 'foot', sheet: 0, foot: { ...NO_FOOT, rows: row + 1 - cut, columns: at.size, ...(cut ? { cut: { rows: cut } } : {}) } });
};
