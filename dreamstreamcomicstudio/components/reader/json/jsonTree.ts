// The rows of the tree: which values are in sight, given what is folded open. The values themselves stay on the tape
// (packages/platform-read/src/json.ts); a row is four numbers.
import { holds, holdersOf, JSON_KIND, nameOf, stepWords, wordsAt, type JsonTape } from '../../../packages/platform-read/src/json';

export interface TreeRows {
  count: number;
  /** The value on each row, how deep it lies, which one it is of its holder, and its holder's row (-1 for the first). */
  node: Int32Array;
  depth: Uint16Array;
  index: Uint32Array;
  up: Int32Array;
}

export const layRows = (tape: JsonTape, open: ReadonlySet<number>): TreeRows => {
  let room = 1024;
  let node = new Int32Array(room);
  let depth = new Uint16Array(room);
  let index = new Uint32Array(room);
  let up = new Int32Array(room);
  let count = 0;
  // The holders around the value being laid: their row, where they end, how many of theirs were laid.
  const rows: number[] = [];
  const ends: number[] = [];
  const laid: number[] = [];
  for (let i = 0; i < tape.count; ) {
    while (ends.length && ends[ends.length - 1] <= i) {
      rows.pop();
      ends.pop();
      laid.pop();
    }
    if (count === room) {
      room *= 2;
      const [n, d, x, u] = [new Int32Array(room), new Uint16Array(room), new Uint32Array(room), new Int32Array(room)];
      n.set(node);
      d.set(depth);
      x.set(index);
      u.set(up);
      [node, depth, index, up] = [n, d, x, u];
    }
    const level = rows.length;
    node[count] = i;
    depth[count] = Math.min(level, 65_535);
    index[count] = level ? laid[level - 1]++ : 0;
    up[count] = level ? rows[level - 1] : -1;
    if (holds(tape, i) && tape.size[i] && open.has(i)) {
      rows.push(count);
      ends.push(tape.next[i]);
      laid.push(0);
      i += 1;
    } else i = tape.next[i];
    count += 1;
  }
  return { count, node: node.subarray(0, count), depth: depth.subarray(0, count), index: index.subarray(0, count), up: up.subarray(0, count) };
};

/** The row of a value; -1 when something around it is folded. */
export const rowOf = (rows: TreeRows, node: number): number => {
  let [low, high] = [0, rows.count - 1];
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (rows.node[mid] <= node) low = mid;
    else high = mid - 1;
  }
  return rows.count && rows.node[low] === node ? low : -1;
};

/** A row's address, read off the rows above it: no list is counted through again. */
export const pathOfRow = (tape: JsonTape, rows: TreeRows, row: number): string => {
  const steps: number[] = [];
  for (let r = row; r > 0; r = rows.up[r]) steps.push(r);
  let path = '';
  for (const r of steps.reverse()) path += stepWords(nameOf(tape, rows.node[r]), rows.index[r], !path);
  return path;
};

/** What stands open at first: level by level, for as long as it is about a page. */
export const openFirst = (tape: JsonTape, page = 60): Set<number> => {
  const open = new Set<number>([0]);
  let level = [0];
  let seen = 1 + tape.size[0];
  while (level.length && level.length < page) {
    const inside: number[] = [];
    let more = 0;
    for (const holder of level)
      for (let c = holder + 1, n = 0; c < tape.next[holder] && n < 400; c = tape.next[c], n += 1)
        if (holds(tape, c) && tape.size[c]) {
          inside.push(c);
          more += tape.size[c];
        }
    if (!inside.length) break;
    if (seen + more > page) {
      // Not all of them fit: the ones that are small enough by themselves, in their order. Of a long list only its look.
      if (inside.length <= 12)
        for (const c of inside)
          if (seen + tape.size[c] <= page) {
            open.add(c);
            seen += tape.size[c];
          }
      break;
    }
    for (const c of inside) open.add(c);
    seen += more;
    level = inside;
  }
  return open;
};

/** Everything under a value open, for as long as the rows are not too many. False when some had to stay folded. */
export const openUnder = (tape: JsonTape, node: number, open: Set<number>, most = 200_000): boolean => {
  let rows = 0;
  for (let i = node; i < tape.next[node]; i += 1) {
    if (!holds(tape, i) || !tape.size[i]) continue;
    rows += tape.size[i];
    if (rows > most) return false;
    open.add(i);
  }
  return true;
};
export const closeUnder = (tape: JsonTape, node: number, open: Set<number>): void => {
  for (const i of [...open]) if (i > node && i < tape.next[node]) open.delete(i);
};
/** Everything around a value open, so its row is there. True when something changed. */
export const openTo = (tape: JsonTape, node: number, open: Set<number>): boolean => {
  let changed = false;
  for (const h of holdersOf(tape, node))
    if (!open.has(h)) {
      open.add(h);
      changed = true;
    }
  return changed;
};

const oneLine = (words: string): string => words.replace(/\s+/g, ' ');
/** A folded value in a few words: `id: 7, name: "Lamp", price: 12.50`. Of a list of objects the first one tells most. */
export const glanceAt = (tape: JsonTape, node: number, most = 120): string => {
  let out = '';
  const first = node + 1;
  if (tape.kind[node] === JSON_KIND.array && tape.size[node] && tape.kind[first] === JSON_KIND.object && tape.size[first]) return `{${glanceAt(tape, first, most * 0.6)}}${tape.size[node] > 1 ? ', …' : ''}`;
  for (let c = node + 1; c < tape.next[node]; c = tape.next[c]) {
    if (out.length > most) return `${out}, …`;
    const kind = tape.kind[c];
    const name = nameOf(tape, c);
    const value = kind === JSON_KIND.object ? (tape.size[c] ? '{…}' : '{}') : kind === JSON_KIND.array ? (tape.size[c] ? '[…]' : '[]') : kind === JSON_KIND.string ? `"${oneLine(wordsAt(tape, c, 40))}${tape.end[c] - tape.start[c] > 42 ? '…' : ''}"` : wordsAt(tape, c, 30);
    out += `${out ? ', ' : ''}${name === null ? '' : `${oneLine(name).slice(0, 40)}: `}${value}`;
  }
  return out;
};
