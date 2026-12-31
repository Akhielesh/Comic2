// The words of one PDF page in the order a person reads them. A PDF only says "these letters, there": this puts the
// pieces into lines, lines into columns, tables and paragraphs, joins words that a line's end cut in two, and keeps for
// every character where it came from. One page's `text` is used for everything, so a passage found by the assistant, by
// find or by marking is the same characters at the same place:
//
//   text                clean words: "\n\n" between paragraphs, "\n" where the line really ends, a tab between table cells
//   pieceOf, charOf     for each character of `text`, the piece and the character in it that it was drawn with
//   lines, blocks       with boxes, for marking by pointer and for "the whole paragraph"
//
// Pure: no DOM and no pdf.js, so it runs in a worker and in tests. Positions are points on the upright page (as it is
// shown with its own rotation), y down.
import { shiftedText } from '../../packages/platform-read/src/raised';

export interface RawText {
  str: string;
  dir?: string;
  transform: number[];
  width: number;
  height: number;
  fontName: string;
  hasEOL?: boolean;
}
export interface RawPage {
  items: readonly (RawText | { type: string })[];
  styles: Record<string, { ascent?: number; descent?: number; vertical?: boolean; fontFamily?: string }>;
  lang?: string | null;
}
/** pdf.js's viewport at scale 1: how the page's own coordinates become upright points. */
export interface UprightPage {
  width: number;
  height: number;
  transform: number[];
}

/** Letters drawn in one go, with one font. */
export interface Piece {
  /** As the file says it, in the order it is spoken. */
  str: string;
  /** Where its baseline starts. */
  x: number;
  y: number;
  /** Along the baseline. */
  length: number;
  size: number;
  /** Clockwise, in radians. */
  angle: number;
  /** How far the letters reach over and under the baseline, in parts of the size. */
  up: number;
  down: number;
  font: string;
  family: string;
  rtl: boolean;
  vertical: boolean;
}
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Line {
  /** In reading order. */
  pieces: number[];
  start: number;
  end: number;
  box: Box;
  /** The same box as the text runs: `from` and `to` along the line, `top` and `bottom` across it. */
  from: number;
  to: number;
  top: number;
  bottom: number;
  size: number;
  font: string;
  rtl: boolean;
  block: number;
  /** What stands before it in `text`. */
  lead: '' | ' ' | '\n' | '\n\n' | '\t';
  /** Text that lies across the page's direction: a watermark, a stamp in the margin. */
  aside?: true;
}
export interface TextBlock {
  as: 'text' | 'table' | 'aside';
  /** First and last line. */
  first: number;
  last: number;
  start: number;
  end: number;
}
export interface PageWords {
  width: number;
  height: number;
  text: string;
  pieces: Piece[];
  pieceOf: Int32Array;
  charOf: Int32Array;
  /** For each piece, where its first character is in `text`; -1 when none of it is. */
  pieceStart: Int32Array;
  lines: Line[];
  blocks: TextBlock[];
  /** Quarter turns the text runs at: 0 for a page that reads as it stands. */
  turn: 0 | 1 | 2 | 3;
  rtl: boolean;
  lang?: string;
  /** Characters that stand for letters nobody can name (a font without a table of its letters). */
  unknown: number;
}

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const RTL_ALL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/g;
const LETTER = /\p{L}/u;
const LETTERS_LTR = /[A-Za-z\u00c0-\u058f\u0900-\u1fff\u3040-\ud7ff\uf900-\ufaff]/g;
/** Scripts that are written without spaces between words. */
const JOINED = /[\u2e80-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/;
const LIGATURE = /[\ufb00-\ufb06\ufb13-\ufb17\ufb1d-\ufdff\ufe70-\ufefc]/;
/** Nothing a person reads: controls, marks of width zero, private letters, "unknown character". */
const isNoise = (c: number): boolean => c < 0x20 || (c >= 0x7f && c < 0xa0) || c === 0xad || c === 0x200b || c === 0xfeff || c === 0xfffd || (c >= 0xe000 && c <= 0xf8ff) || (c >= 0x2060 && c <= 0x2064);
const isSpace = (c: number): boolean => c === 0x20 || c === 0xa0 || (c >= 0x2000 && c <= 0x200a) || c === 0x202f || c === 0x3000 || c === 9 || c === 10 || c === 13;
const BULLET = /^(?:[\u2022\u25aa\u25cf\u25e6\u2023\u2043\u2013\u2014\u00b7\u2219*o-]|\(?(?:\d{1,3}|[a-z]|[ivx]{1,5})[.)])$/i;
/** Words that keep their hyphen when a line ends after it. */
const KEEPS_HYPHEN = /(?:^|[^\p{L}])(?:self|well|non|half|high|low|long|short|full|cross|all|two|three|four|five|six|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|first|second|third|vice|ex|user|open|real)$/iu;

const median = (values: number[]): number => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
};
const count = (text: string, what: RegExp): number => (text.match(what) ?? []).length;

/* ------------------------------------------------------------------------------------------------ pieces */

const toPieces = (page: RawPage, view: UprightPage): { pieces: Piece[]; spaced: boolean[]; unknown: number } => {
  const m = view.transform;
  const scale = Math.hypot(m[0], m[1]) || 1;
  const pieces: Piece[] = [];
  const spaced: boolean[] = [];
  const seen = new Map<string, Piece[]>();
  let gapBefore = false;
  let unknown = 0;
  for (const raw of page.items) {
    if (!('str' in raw)) continue;
    if (!raw.str.trim()) {
      gapBefore ||= raw.str.length > 0;
      continue;
    }
    const t = raw.transform;
    const a = m[0] * t[0] + m[2] * t[1];
    const b = m[1] * t[0] + m[3] * t[1];
    const c = m[0] * t[2] + m[2] * t[3];
    const d = m[1] * t[2] + m[3] * t[3];
    const x = m[0] * t[4] + m[2] * t[5] + m[4];
    const y = m[1] * t[4] + m[3] * t[5] + m[5];
    const size = Math.hypot(c, d) || Math.hypot(a, b);
    const style = page.styles[raw.fontName] ?? {};
    const vertical = Boolean(style.vertical);
    const length = (vertical ? raw.height : raw.width) * scale;
    if (!(size > 0.5) || !Number.isFinite(x + y + length)) continue;
    let angle = Math.atan2(b, a);
    if (vertical) angle += Math.PI / 2;
    // Fonts lie about their height now and then.
    const up = vertical ? 0.5 : style.ascent && style.ascent > 0.4 && style.ascent < 1.4 ? style.ascent : 0.85;
    const down = vertical ? 0.5 : style.descent && style.descent < -0.02 && style.descent > -0.7 ? -style.descent : 0.2;
    const reach = Math.max(length, size);
    if (x + reach < 0 || y + reach < 0 || x - reach > view.width || y - reach > view.height) continue;
    // Letters drawn twice a hair apart are one bold word, not two words.
    const twins = seen.get(raw.str) ?? [];
    if (twins.some((p) => Math.abs(p.x - x) < 0.12 * size && Math.abs(p.y - y) < 0.12 * size && Math.abs(p.size - size) < 0.1 * size)) continue;
    const piece: Piece = { str: raw.str, x, y, length: Math.abs(length), size, angle, up, down, font: raw.fontName, family: style.fontFamily ?? 'sans-serif', rtl: raw.dir === 'rtl', vertical };
    seen.set(raw.str, [...twins, piece]);
    for (let i = 0; i < raw.str.length; i += 1) if (isNoise(raw.str.charCodeAt(i)) && raw.str.charCodeAt(i) !== 0xad) unknown += 1;
    pieces.push(piece);
    spaced.push(gapBefore);
    gapBefore = Boolean(raw.hasEOL);
  }
  return { pieces, spaced, unknown };
};

/* ------------------------------------------------------------------------------------------------ flow coordinates */

/** Across the page as the text runs: `u` along the lines, `v` from one line to the next. */
export const toFlow = (turn: number, x: number, y: number): { u: number; v: number } => (turn === 0 ? { u: x, v: y } : turn === 1 ? { u: y, v: -x } : turn === 2 ? { u: -x, v: -y } : { u: -y, v: x });
export const fromFlow = (turn: number, u0: number, v0: number, u1: number, v1: number): Box => {
  const point = (u: number, v: number): [number, number] => (turn === 0 ? [u, v] : turn === 1 ? [-v, u] : turn === 2 ? [-u, -v] : [v, -u]);
  const [ax, ay] = point(u0, v0);
  const [bx, by] = point(u1, v1);
  return { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(ax - bx), height: Math.abs(ay - by) };
};

interface Bit {
  piece: number;
  u0: number;
  u1: number;
  v: number;
  t: number;
  b: number;
  size: number;
  chars: number;
}
/** Bits of one line that stand together, with no wide gap: a line of a column, or a cell. */
interface Chunk {
  bits: Bit[];
  row: number;
  u0: number;
  u1: number;
  v: number;
  t: number;
  b: number;
  size: number;
  chars: number;
}

const chunkOf = (bits: Bit[], row: number): Chunk => {
  let main = bits[0];
  let [u0, u1, t, b, chars] = [Infinity, -Infinity, Infinity, -Infinity, 0];
  for (const x of bits) {
    if (x.chars * x.size > main.chars * main.size) main = x;
    u0 = Math.min(u0, x.u0);
    u1 = Math.max(u1, x.u1);
    t = Math.min(t, x.t);
    b = Math.max(b, x.b);
    chars += x.chars;
  }
  return { bits, row, u0, u1, v: main.v, t, b, size: main.size, chars };
};

/** Words of a justified line can stand almost a whole letter height apart; further than this is another cell or column. */
const WIDE_GAP = 1.25;

/** Put bits on lines by how much their heights overlap, so a raised or lowered letter stays with its word. */
const toChunks = (bits: Bit[]): Chunk[] => {
  const rows: { v: number; t: number; b: number; size: number; bits: Bit[] }[] = [];
  const sorted = [...bits].sort((a, b) => a.v - b.v || a.u0 - b.u0);
  let open = 0;
  for (const bit of sorted) {
    while (open < rows.length && rows[open].b < bit.t - 60) open += 1;
    let best = -1;
    let near = Infinity;
    for (let i = rows.length - 1; i >= open; i -= 1) {
      const row = rows[i];
      const shared = Math.min(row.b, bit.b) - Math.max(row.t, bit.t);
      const least = Math.min(row.b - row.t, bit.b - bit.t);
      const ratio = Math.max(row.size, bit.size) / Math.min(row.size, bit.size);
      const same = Math.abs(row.v - bit.v) < 0.12 * Math.min(row.size, bit.size);
      if (!same && (shared < 0.6 * least || ratio > 2.2)) continue;
      const away = Math.abs(row.v - bit.v);
      if (away < near) {
        near = away;
        best = i;
      }
    }
    if (best < 0) rows.push({ v: bit.v, t: bit.t, b: bit.b, size: bit.size, bits: [bit] });
    else {
      const row = rows[best];
      row.bits.push(bit);
      if (bit.size > row.size * 1.05) Object.assign(row, { v: bit.v, t: bit.t, b: bit.b, size: bit.size });
    }
  }
  // A raised number is met before its line is: once all lines are known, small bits that touch a word join its line.
  const kept = rows.filter((small, i) => {
    if (small.bits.length > 6) return true;
    for (let j = Math.max(0, i - 3); j < Math.min(rows.length, i + 4); j += 1) {
      const row = rows[j];
      if (j === i || row.size * 0.88 < small.size || !row.bits.length) continue;
      if (Math.min(row.b, small.b) - Math.max(row.t, small.t) < 0.3 * (small.b - small.t)) continue;
      const touches = (s: Bit): boolean => row.bits.some((w) => w.size > s.size && s.u0 < w.u1 + 0.4 * w.size && s.u1 > w.u0 - 0.4 * w.size);
      if (!small.bits.every(touches)) continue;
      row.bits.push(...small.bits);
      small.bits = [];
      return false;
    }
    return true;
  });
  const chunks: Chunk[] = [];
  kept.forEach((row, index) => {
    row.bits.sort((a, b) => a.u0 - b.u0);
    let part: Bit[] = [];
    let end = -Infinity;
    for (const bit of row.bits) {
      if (part.length && bit.u0 - end > WIDE_GAP * Math.min(row.size, Math.max(bit.size, 0.75 * row.size))) {
        chunks.push(chunkOf(part, index));
        part = [];
        end = -Infinity;
      }
      part.push(bit);
      end = Math.max(end, bit.u1);
    }
    if (part.length) chunks.push(chunkOf(part, index));
  });
  return chunks;
};

/* ------------------------------------------------------------------------------------------------ columns and tables */

type Area = { as: 'text'; chunks: Chunk[] } | { as: 'table'; rows: Chunk[][][] };

interface Strip {
  x0: number;
  x1: number;
  left: Chunk[];
  right: Chunk[];
  score: number;
}

const rowsOf = (chunks: readonly Chunk[]): Map<number, Chunk[]> => {
  const rows = new Map<number, Chunk[]>();
  for (const c of chunks) rows.set(c.row, [...(rows.get(c.row) ?? []), c]);
  return rows;
};
const extent = (chunks: readonly Chunk[]): [number, number] => [Math.min(...chunks.map((c) => c.t)), Math.max(...chunks.map((c) => c.b))];

/** The tallest empty strip that parts the region in two, with lines on both sides of it. */
const findStrip = (chunks: Chunk[], size: number): Strip | null => {
  if (chunks.length < 4 || chunks.length > 4000) return null;
  const wide = Math.max(5, 0.7 * size);
  const byTop = [...chunks].sort((a, b) => a.t - b.t);
  const starts = new Map<number, number>();
  for (const c of chunks) {
    const x = Math.round(c.u1);
    starts.set(x, Math.max(starts.get(x) ?? -Infinity, c.u1));
  }
  const candidates = [...starts.values()].sort((a, b) => a - b).slice(0, 400);
  let best: Strip | null = null;
  for (const at of candidates) {
    const x0 = at - 0.5;
    const x1 = at + wide;
    let left: Chunk[] = [];
    let right: Chunk[] = [];
    const judge = (): void => {
      if (left.length >= 2 && right.length >= 2) {
        const [lt, lb] = extent(left);
        const [rt, rb] = extent(right);
        const shared = Math.min(lb, rb) - Math.max(lt, rt);
        if (shared > 1.5 * size && shared > 0.35 * Math.min(lb - lt, rb - rt)) {
          const inside = (c: Chunk): boolean => c.b > Math.max(lt, rt) - size && c.t < Math.min(lb, rb) + size;
          const gap = Math.min(...right.filter(inside).map((c) => c.u0)) - Math.max(...left.filter(inside).map((c) => c.u1));
          const score = shared + Math.min(gap, 40) * 0.2;
          if (!best || score > best.score) best = { x0, x1, left, right, score };
        }
      }
      left = [];
      right = [];
    };
    for (const c of byTop) {
      if (c.u1 <= at + 0.01 + 0.5) left.push(c);
      else if (c.u0 >= x1) right.push(c);
      else judge();
    }
    judge();
  }
  return best;
};

/** Part a line into cells at its widest gaps, if just that many stand out. */
const splitInto = (chunk: Chunk, cells: number): Chunk[] | null => {
  const bits = [...chunk.bits].sort((a, b) => a.u0 - b.u0);
  if (cells < 2 || bits.length < cells) return null;
  const gaps = bits.slice(1).map((b, i) => ({ at: i + 1, gap: b.u0 - bits[i].u1 })).sort((a, b) => b.gap - a.gap);
  const chosen = gaps.slice(0, cells - 1);
  const least = chosen[chosen.length - 1].gap;
  if (least < 0.4 * chunk.size || (gaps[cells - 1] && gaps[cells - 1].gap * 1.25 > least)) return null;
  const cuts = [0, ...chosen.map((g) => g.at).sort((a, b) => a - b), bits.length];
  return cuts.slice(1).map((end, i) => chunkOf(bits.slice(cuts[i], end), chunk.row));
};

const isProse = (chunks: readonly Chunk[], text: (c: Chunk) => string): boolean => {
  const rows = [...rowsOf(chunks).values()];
  const long = median(rows.map((r) => r.reduce((n, c) => n + c.chars, 0)));
  const dense = chunks.slice(0, 12).some((c) => JOINED.test(text(c)));
  return rows.length >= 3 && long >= (dense ? 9 : 18) && median(rows.map((r) => r.length)) === 1;
};

const divide = (chunks: Chunk[], rtl: boolean, text: (c: Chunk) => string, depth = 0): Area[] => {
  if (!chunks.length) return [];
  const size = median(chunks.map((c) => c.size));
  const strip = depth < 14 ? findStrip(chunks, size) : null;
  if (!strip) return [{ as: 'text', chunks }];
  const { left, right } = strip;
  const inside = new Set([...left, ...right]);
  const leftRows = rowsOf(left);
  const rightRows = rowsOf(right);
  const shared = [...leftRows.keys()].filter((r) => rightRows.has(r)).length;
  const least = Math.min(leftRows.size, rightRows.size);
  const aligned = shared / least;

  // "1.", "a)", a dot: the mark of a list and its text are one line, not two columns.
  const [marks, words] = rtl ? [right, left] : [left, right];
  const markRows = rtl ? rightRows : leftRows;
  const numbers = marks.map((c) => Number(text(c).trim() || NaN));
  const counted = numbers.length > 2 && numbers.every((n, i) => Number.isInteger(n) && (i === 0 || n === numbers[i - 1] + 1)) && words.length <= marks.length * 1.5;
  if (marks.every((c) => c.chars <= 5) && (counted || marks.filter((c) => BULLET.test(text(c).trim())).length >= 0.6 * marks.length) && [...markRows.keys()].every((r) => (rtl ? leftRows : rightRows).has(r))) {
    const glued = chunks.filter((c) => !inside.has(c));
    for (const c of words) {
      const mark = markRows.get(c.row);
      const nearest = mark && !words.some((o) => o.row === c.row && (rtl ? o.u0 > c.u0 : o.u0 < c.u0));
      glued.push(nearest ? chunkOf([...mark.flatMap((k) => k.bits), ...c.bits], c.row) : c);
    }
    return divide(glued, rtl, text, depth + 1);
  }

  const [top, bottom] = extent([...inside]);
  const before = (c: Chunk): boolean => (c.t + c.b) / 2 < top;
  const table = aligned >= 0.5 && shared >= 2 && !(isProse(left, text) && isProse(right, text));
  if (table) {
    const rows = [...rowsOf([...inside])].sort(([, a], [, b]) => a[0].v - b[0].v).map(([, r]) => r.sort((a, b) => a.u0 - b.u0));
    // The table is from the first line with two cells to the last one; what hangs closely under it still belongs to it.
    let first = rows.findIndex((r) => r.length > 1);
    let last = rows.length - 1;
    while (last > first && rows[last].length < 2 && rows[last][0].t - Math.max(...rows[last - 1].map((c) => c.b)) > 0.45 * size) last -= 1;
    if (first < 0) first = 0;
    let kept = rows.slice(first, last + 1);
    // Headings over narrow columns can stand so close that they were taken for one line of words.
    const cells = Math.max(...kept.map((r) => r.length));
    const over = chunks.filter((c) => !inside.has(c) && c.b <= kept[0][0].t + 0.3 * size && kept[0][0].v - c.v < 2.4 * size);
    const heads = first === 0 && over.length === 1 ? splitInto(over[0], cells) : null;
    if (heads) kept = [heads, ...kept];
    kept = kept.map((r) => (r.length === 1 && r !== heads && cells > 2 ? (splitInto(r[0], cells) ?? r) : r));
    const all = kept.flat();
    const own = new Set(all.flatMap((c) => c.bits));
    const [tt, tb] = extent(all);
    const rest = chunks.filter((c) => !own.has(c.bits[0]));
    const above = rest.filter((c) => (c.t + c.b) / 2 < (tt + tb) / 2);
    const below = rest.filter((c) => (c.t + c.b) / 2 >= (tt + tb) / 2);
    // Columns: what overlaps across all rows. Where the usual row has as many cells as there are columns, its first cell is
    // the first column's and so on, however the headings stand over the numbers.
    let spans: [number, number][] = [];
    for (const c of [...all].sort((a, b) => a.u0 - b.u0)) {
      const end = spans[spans.length - 1];
      if (end && c.u0 < end[1] + 0.35 * size) end[1] = Math.max(end[1], c.u1);
      else spans.push([c.u0, c.u1]);
    }
    const usual = Math.max(...kept.map((r) => r.length).filter((n, _, sizes) => sizes.filter((m) => m === n).length >= 0.4 * sizes.length), 0);
    const placed = new Map<Chunk, number>();
    if (usual > 1 && usual >= spans.length) {
      const whole = kept.filter((r) => r.length === usual);
      spans = Array.from({ length: usual }, (_, i) => [Math.min(...whole.map((r) => r[i].u0)), Math.max(...whole.map((r) => r[i].u1))]);
      for (const r of whole) r.forEach((c, i) => placed.set(c, rtl ? usual - 1 - i : i));
    }
    if (rtl) spans.reverse();
    const columnOf = (c: Chunk): number => {
      const known = placed.get(c);
      if (known !== undefined) return known;
      let best = 0;
      let most = -Infinity;
      spans.forEach(([a, b], i) => {
        const over = Math.min(b, c.u1) - Math.max(a, c.u0);
        if (over > most) [best, most] = [i, over];
      });
      return best;
    };
    const full = kept.filter((r) => r.length > 1 && r.some((c) => columnOf(c) === 0));
    const pitch = median(full.slice(1).map((r, i) => r[0].v - full[i][0].v));
    const out: Chunk[][][] = [];
    let was: Chunk[] = [];
    for (const r of kept) {
      const step = was.length ? r[0].v - was[0].v : Infinity;
      const starts = r.some((c) => columnOf(c) === 0);
      // The rest of a cell that did not fit on one line: every part of this line goes on under a part that was full.
      const goesOn = (c: Chunk): boolean => {
        const over = was.find((w) => columnOf(w) === columnOf(c));
        const words = text(c).trim();
        const span = spans[columnOf(c)];
        if (!over || !span || !/\p{L}/u.test(words)) return false;
        const room = rtl ? over.u0 - span[0] : span[1] - over.u1;
        return room < Math.min(24, /^\S*/.exec(words)![0].length) * ((c.u1 - c.u0) / Math.max(1, words.length)) + 0.7 * size;
      };
      const same = step < 1.7 * size && (!starts || !pitch || step < 0.9 * pitch) && r.every(goesOn);
      if (!same) out.push(spans.map(() => []));
      for (const c of r) out[out.length - 1][Math.max(0, columnOf(c))].push(c);
      was = r;
    }
    if (spans.length > 1) return [...divide(above, rtl, text, depth + 1), { as: 'table', rows: out }, ...divide(below, rtl, text, depth + 1)];
  }
  const others = chunks.filter((c) => !inside.has(c));
  const above = others.filter(before);
  const below = others.filter((c) => !before(c));
  const order = rtl ? [right, left] : [left, right];
  return [...divide(above, rtl, text, depth + 1), ...order.flatMap((side) => divide(side, rtl, text, depth + 1)), ...divide(below, rtl, text, depth + 1)];
};

/* ------------------------------------------------------------------------------------------------ the page */

class Writer {
  chars: string[] = [];
  pieceOf: number[] = [];
  charOf: number[] = [];
  put(char: string, piece: number, at: number): void {
    this.chars.push(char);
    this.pieceOf.push(piece);
    this.charOf.push(at);
  }
  get last(): string {
    return this.chars[this.chars.length - 1] ?? '';
  }
  pop(): void {
    this.chars.pop();
    this.pieceOf.pop();
    this.charOf.pop();
  }
  tail(n: number): string {
    return this.chars.slice(-n).join('');
  }
}

interface Draft {
  bits: Bit[];
  v: number;
  t: number;
  b: number;
  u0: number;
  u1: number;
  size: number;
  aside?: true;
  turn: number;
}
const draftOf = (chunks: readonly Chunk[], turn: number): Draft => {
  const c = chunkOf(chunks.flatMap((k) => k.bits), 0);
  return { bits: c.bits.sort((a, b) => a.u0 - b.u0), v: c.v, t: c.t, b: c.b, u0: c.u0, u1: c.u1, size: c.size, turn };
};

/** Bits of a line in the order they are read: right to left with runs of numbers and Latin words kept, or the reverse. */
const readingOrder = (bits: Bit[], pieces: readonly Piece[], rtl: boolean): Bit[] => {
  const kind = (b: Bit): 'r' | 'l' | 'n' => {
    const { str } = pieces[b.piece];
    return RTL.test(str) ? 'r' : LETTER.test(str) || (rtl && /\d/.test(str)) ? 'l' : 'n';
  };
  const list = rtl ? [...bits].reverse() : [...bits];
  const turned = rtl ? 'l' : 'r';
  const out: Bit[] = [];
  for (let i = 0; i < list.length; ) {
    if (kind(list[i]) !== turned) {
      out.push(list[i]);
      i += 1;
      continue;
    }
    let end = i + 1;
    for (let j = i + 1; j < list.length && kind(list[j]) !== (turned === 'l' ? 'r' : 'l'); j += 1) if (kind(list[j]) === turned) end = j + 1;
    out.push(...list.slice(i, end).reverse());
    i = end;
  }
  return out;
};

/** Vowel signs that are drawn before the letter they are spoken after, and the letters of their scripts. */
const DRAWN_FIRST = /[\u093f\u09bf\u09c7\u09c8\u0a3f\u0abf\u0b47\u0bc6-\u0bc8\u0d46-\u0d48]/;
const INDIC_LETTER = /[\u0904-\u0939\u0958-\u0961\u0985-\u09b9\u09dc-\u09e1\u0a05-\u0a39\u0a59-\u0a5e\u0a85-\u0ab9\u0b05-\u0b39\u0b83-\u0bb9\u0d05-\u0d39]/;
const INDIC_NUKTA = /[\u093c\u09bc\u0a3c\u0abc\u0b3c]/;
const INDIC_HALF = /[\u094d\u09cd\u0a4d\u0acd\u0b4d\u0bcd\u0d4d]/;
/** Many files give Hindi and its neighbours letter by letter as drawn. Where a page does, its vowels go where they are spoken. */
const spokenOrder = (out: Writer): void => {
  const { chars } = out;
  const drawn = chars.some((c, i) => DRAWN_FIRST.test(c) && !INDIC_LETTER.test(chars[i - 1] ?? '') && !INDIC_NUKTA.test(chars[i - 1] ?? '') && INDIC_LETTER.test(chars[i + 1] ?? ''));
  if (!drawn) return;
  for (let i = 0; i < chars.length - 1; i += 1) {
    if (!DRAWN_FIRST.test(chars[i]) || !INDIC_LETTER.test(chars[i + 1])) continue;
    let end = i + 2;
    if (INDIC_NUKTA.test(chars[end] ?? '')) end += 1;
    while (INDIC_HALF.test(chars[end] ?? '') && INDIC_LETTER.test(chars[end + 1] ?? '')) end += 2;
    for (const list of [out.chars, out.pieceOf, out.charOf] as unknown[][]) list.splice(end - 1, 0, list.splice(i, 1)[0]);
    i = end - 1;
  }
};

const TURNED: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '\u00ab': '\u00bb', '\u00bb': '\u00ab' };
/** In a line from right to left a bracket is drawn the other way round, and many files name what was drawn. */
const turnBrackets = (out: Writer, lines: readonly Line[]): void => {
  const at = lines.filter((l) => l.rtl).flatMap((l) => Array.from({ length: l.end - l.start }, (_, i) => l.start + i).filter((i) => out.chars[i] in TURNED));
  const wrong = (turned: boolean): number => {
    let open = 0;
    let bad = 0;
    for (const i of at) {
      const c = turned ? TURNED[out.chars[i]] : out.chars[i];
      if ('([{\u00ab'.includes(c)) open += 1;
      else if (open > 0) open -= 1;
      else bad += 1;
    }
    return bad + open;
  };
  if (at.length && wrong(true) < wrong(false)) for (const i of at) out.chars[i] = TURNED[out.chars[i]];
};

/** Short bits that stand inside a longer one, with the character of it they come before. */
const setInto = (bits: Bit[], pieces: readonly Piece[]): { free: Bit[]; inside: Map<Bit, { at: number; bit: Bit }[]> } => {
  const inside = new Map<Bit, { at: number; bit: Bit }[]>();
  const free = bits.filter((bit) => {
    const host = bits.find((b) => b !== bit && b.chars > 5 && b.chars > 2 * bit.chars && bit.u0 > b.u0 + 0.2 * b.size && bit.u1 < b.u1 - 0.2 * b.size);
    if (!host) return true;
    const { str, rtl } = pieces[host.piece];
    const middle = (bit.u0 + bit.u1) / 2;
    const part = (rtl ? host.u1 - middle : middle - host.u0) / (host.u1 - host.u0);
    const guess = Math.round(part * str.length);
    // Which character stands there is only a guess; between two words nearby is where it was meant to go.
    let at = guess;
    for (let off = 0; off <= 8; off += 1) {
      const near = [guess - off, guess + off].find((i) => i > 0 && i < str.length && isSpace(str.charCodeAt(i)));
      if (near === undefined) continue;
      at = near;
      break;
    }
    inside.set(host, [...(inside.get(host) ?? []), { at: Math.min(Math.max(at, 0), str.length - 1), bit }]);
    return false;
  });
  // A bit inside a bit that is itself inside another: leave such a line as it is.
  if ([...inside.values()].some((g) => g.some(({ bit }) => inside.has(bit)))) return { free: bits, inside: new Map() };
  return { free, inside };
};

/** The words of a page, put in order. */
export const layoutPage = (page: RawPage, view: UprightPage): PageWords => {
  const { pieces, spaced, unknown } = toPieces(page, view);

  // Some programs print vertical text as upright letters one under the other. Such a stack is one line running down.
  const stacked = pieces.map((p, i) => {
    const under = (a: Piece | undefined, b: Piece | undefined): boolean =>
      Boolean(a && b && a.str.trim().length <= 2 && b.str.trim().length <= 2 && JOINED.test(b.str) && Math.abs(a.x + a.length / 2 - b.x - b.length / 2) < 0.3 * b.size && b.y - a.y > -b.size && b.y - a.y < 1.9 * b.size);
    return Math.abs(p.angle) < 0.06 && JOINED.test(p.str) && (under(pieces[i - 1], p) || under(p, pieces[i + 1]));
  });
  if (stacked.filter(Boolean).length < 0.5 * pieces.length || pieces.length < 6) stacked.fill(false);

  // Which way most of the text runs. A page of a landscape table on portrait paper reads from the side.
  const weight = [0, 0, 0, 0];
  const quarter = (angle: number): number => ((Math.round(angle / (Math.PI / 2)) % 4) + 4) % 4;
  pieces.forEach((p, i) => {
    if (Math.abs(angleAway(p.angle)) < 0.06) weight[stacked[i] ? 1 : quarter(p.angle)] += p.str.length;
  });
  const turn = weight.indexOf(Math.max(...weight)) as 0 | 1 | 2 | 3;

  let down = 0;
  const main: Bit[] = [];
  const odd = new Map<number, Bit[]>();
  pieces.forEach((p, piece) => {
    const straight = Math.abs(angleAway(p.angle)) < 0.06;
    const q = quarter(p.angle);
    if (stacked[piece]) {
      const middle = p.x + p.length / 2;
      // Each letter may sit a little off its place, so one never comes before the letter that was drawn before it.
      const above = stacked[piece - 1] && Math.abs(pieces[piece - 1].x + pieces[piece - 1].length / 2 - middle) < 0.3 * p.size && p.y - pieces[piece - 1].y > -p.size;
      const top = p.y - p.up * p.size;
      down = above ? Math.max(top, down + 0.6 * p.size) : top;
      main.push({ piece, u0: down, u1: down + p.size, v: -middle, t: -middle - p.size / 2, b: -middle + p.size / 2, size: p.size, chars: p.str.length });
    } else if (straight) {
      const { u, v } = toFlow(q, p.x, p.y);
      const bit: Bit = { piece, u0: u, u1: u + p.length, v, t: v - p.up * p.size, b: v + p.down * p.size, size: p.size, chars: p.str.length };
      if (q === turn) main.push(bit);
      else odd.set(q, [...(odd.get(q) ?? []), bit]);
    } else {
      const key = 10 + Math.round((p.angle * 180) / Math.PI);
      const [cos, sin] = [Math.cos(p.angle), Math.sin(p.angle)];
      const u = p.x * cos + p.y * sin;
      const v = -p.x * sin + p.y * cos;
      odd.set(key, [...(odd.get(key) ?? []), { piece, u0: u, u1: u + p.length, v, t: v - p.up * p.size, b: v + p.down * p.size, size: p.size, chars: p.str.length }]);
    }
  });

  const all = main.map((b) => pieces[b.piece].str).join(' ');
  const rtl = count(all, RTL_ALL) > count(all, LETTERS_LTR);
  const words = (c: Chunk): string => c.bits.map((b) => pieces[b.piece].str).join('');

  const out = new Writer();
  const lines: Line[] = [];
  const blocks: TextBlock[] = [];

  const writeLine = (draft: Draft, lead: Line['lead'], block: number, empty = 0): void => {
    const text = draft.bits.map((b) => pieces[b.piece].str).join('');
    const right = count(text, RTL_ALL);
    const lineRtl = right > 0 && right * 2 > count(text, LETTERS_LTR);
    let start = out.chars.length;
    if (start > 0) {
      if (lead === ' ') {
        const first = text.trimStart().charAt(0);
        const before = out.last;
        if (/[-\u2010\u00ad]/.test(before) && LETTER.test(out.tail(2).charAt(0)) && LETTER.test(first)) {
          // A word cut by the line's end is made whole; a hyphen that belongs to the word stays.
          const lower = first.toLowerCase() === first && first.toUpperCase() !== first;
          const word = /[\p{L}\p{M}\u2010-]+$/u.exec(out.tail(41).slice(0, -1))?.[0] ?? '';
          if (lower && !/[-\u2010]/.test(word) && (before === '\u00ad' || !KEEPS_HYPHEN.test(word))) {
            out.pop();
            lines[lines.length - 1].end = out.chars.length;
          }
        } else if (/[-\u2010/]/.test(before) && /[\p{L}\p{N}]/u.test(out.tail(2).charAt(0))) {
          // "2024-" and "2025" on the next line.
        } else if (!(JOINED.test(before) && JOINED.test(first)) && !isSpace(before.charCodeAt(0))) out.put(' ', -1, 0);
      } else for (const c of lead) out.put(c, -1, 0);
    }
    for (let i = 0; i < empty; i += 1) out.put('\t', -1, 0);
    start = out.chars.length;
    // Letters of another font set into the gaps of a longer run (some programs draw all full stops first) are read there.
    const { free, inside } = setInto(draft.bits, pieces);
    const order = readingOrder(free, pieces, lineRtl);
    const lastBit = order[order.length - 1];
    const writeBit = (bit: Bit): void => {
      const lifted = draft.v - bit.v;
      // A small figure over or under the line is a power, a note or an index, and never one more figure of the number.
      const shift = bit.size < 0.88 * draft.size ? (lifted > 0.12 * draft.size ? 'up' : lifted < -0.08 * draft.size ? 'down' : null) : null;
      const str = shift ? shiftedText(pieces[bit.piece].str, shift) : pieces[bit.piece].str;
      const guests = inside.get(bit) ?? [];
      const ends = str.trimEnd().length - 1;
      // A number in a line from right to left comes with its comma drawn on its left: the comma is said after it.
      const comma = lineRtl ? (/^[.,:;!?\u060c\u061b\u061f]+(?=\d+$)/.exec(str)?.[0].length ?? 0) : 0;
      for (let step = 0; step < str.length; step += 1) {
        const i = (step + comma) % str.length;
        for (const g of guests) if (g.at === i) writeBit(g.bit);
        const code = str.charCodeAt(i);
        if (code === 0xad && i === ends && bit === lastBit) out.put('\u00ad', bit.piece, i);
        else if (isSpace(code)) {
          if (out.chars.length > start && !isSpace(out.last.charCodeAt(0))) out.put(' ', bit.piece, i);
        } else if (isNoise(code)) continue;
        else if (LIGATURE.test(str[i])) for (const c of str[i].normalize('NFKC')) out.put(c, bit.piece, i);
        else out.put(str[i], bit.piece, i);
      }
    };
    let previous: Bit | null = null;
    for (const bit of order) {
      const first = pieces[bit.piece].str.charAt(0);
      if (previous && !isSpace(out.last.charCodeAt(0)) && !isSpace(first.charCodeAt(0)) && !/^\p{Mn}/u.test(first)) {
        const gap = Math.max(bit.u0 - previous.u1, previous.u0 - bit.u1);
        const small = Math.min(bit.size, previous.size);
        const joined = Number(JOINED.test(out.last)) + Number(JOINED.test(first));
        if (gap > [0.16, 0.42, 0.6][joined] * small || (gap > 0.04 * small && spaced[bit.piece] && !joined)) out.put(' ', -1, 0);
      }
      writeBit(bit);
      previous = bit;
    }
    while (out.chars.length > start && out.last === ' ') out.pop();
    const biggest = draft.bits.reduce((a, b) => (b.chars > a.chars ? b : a), draft.bits[0]);
    lines.push({
      pieces: order.flatMap((b) => [b.piece, ...(inside.get(b) ?? []).map((g) => g.bit.piece)]),
      start,
      end: out.chars.length,
      box: draft.aside && draft.turn > 3 ? hull(draft.bits.map((b) => pieces[b.piece])) : fromFlow(draft.turn, draft.u0, draft.t, draft.u1, draft.b),
      from: draft.u0,
      to: draft.u1,
      top: draft.t,
      bottom: draft.b,
      size: draft.size,
      font: pieces[biggest.piece].font,
      rtl: lineRtl,
      block,
      lead,
      ...(draft.aside ? { aside: true as const } : {})
    });
  };
  const openBlock = (as: TextBlock['as']): number => {
    blocks.push({ as, first: lines.length, last: lines.length, start: 0, end: 0 });
    return blocks.length - 1;
  };
  const closeBlocks = (): void => {
    for (const b of blocks) {
      b.start = lines[b.first]?.start ?? 0;
      b.end = lines[b.last]?.end ?? 0;
    }
  };

  const areas = divide(toChunks(main), rtl, words);
  for (const area of areas) {
    if (area.as === 'table') {
      const block = openBlock('table');
      area.rows.forEach((cells, r) => {
        let filled = false;
        cells.forEach((cell, c) => {
          const byRow = [...rowsOf(cell)].sort(([, a], [, b]) => a[0].v - b[0].v);
          // An empty cell still counts, so that the columns of a row stay under each other.
          if (c > 0 && filled && !byRow.length) out.put('\t', -1, 0);
          byRow.forEach(([, chunks], i) => {
            const lead: Line['lead'] = i > 0 ? ' ' : c > 0 && filled ? '\t' : r > 0 || lines.length > 0 ? (r > 0 ? '\n' : '\n\n') : '';
            writeLine(draftOf(chunks, turn), lead, block, filled ? 0 : c);
            filled = true;
          });
        });
      });
      blocks[block].last = lines.length - 1;
      continue;
    }
    const drafts = [...rowsOf(area.chunks).values()].map((chunks) => draftOf(chunks, turn)).sort((a, b) => a.v - b.v || a.u0 - b.u0);
    dropCap(drafts);
    const left = Math.min(...drafts.map((d) => d.u0));
    const right = Math.max(...drafts.map((d) => d.u1));
    const steps = drafts.slice(1).map((d, i) => d.v - drafts[i].v).filter((s) => s > 0);
    const pitch = median(steps);
    // Where a line starts within its column, and whether the line before it was ended on purpose: its next word would have fitted.
    const inset = drafts.map((d) => (rtl ? right - d.u1 : d.u0 - left));
    const spoken = drafts.map((d) => readingOrder(d.bits, pieces, rtl).map((b) => pieces[b.piece].str).join('').trimStart());
    const firstWords = spoken.map((t) => /^\S*/.exec(t)![0]);
    // Three lines or more that all begin with a capital are a list, whatever became of its dots.
    const listed = spoken.length > 2 && spoken.every((t) => /^[\p{Lu}\d]/u.test(t));
    const ended = drafts.map((d, i) => {
      const prev = drafts[i - 1];
      if (!prev) return true;
      const rest = rtl ? prev.u0 - left : right - prev.u1;
      const centred = inset[i - 1] > 1.2 * prev.size && Math.abs(inset[i - 1] - rest) < 1.5 * prev.size;
      const letter = (d.u1 - d.u0) / Math.max(1, spoken[i].length);
      const word = JOINED.test(firstWords[i]) ? 1.5 * d.size : Math.min(firstWords[i].length, 24) * letter + 0.7 * d.size;
      return (centred ? inset[i - 1] + rest : rest) > word;
    });
    const steppedIn = drafts.map((d, i) => i > 0 && inset[i] - inset[i - 1] > 0.8 * d.size);
    // Paragraphs that begin a little to the right, against lists of references whose second lines do.
    const firstLineIn = steppedIn.filter((s, i) => s && ended[i]).length >= steppedIn.filter((s, i) => s && !ended[i]).length;
    let block = -1;
    drafts.forEach((d, i) => {
      const prev = drafts[i - 1];
      const next = drafts[i + 1];
      if (!prev) {
        block = openBlock('text');
        writeLine(d, lines.length ? '\n\n' : '', block);
        blocks[block].last = lines.length - 1;
        return;
      }
      const step = d.v - prev.v;
      const ratio = d.size / prev.size;
      const indented = steppedIn[i] && (ended[i] || (firstLineIn && (!next || inset[i] - inset[i + 1] > 0.8 * d.size)));
      const apart = step > 1.28 * pitch && step > 1.45 * d.size;
      const far = step > 2.1 * Math.max(d.size, prev.size);
      if (apart || far || ratio > 1.14 || ratio < 0.87 || indented) {
        block = openBlock('text');
        writeLine(d, '\n\n', block);
      } else writeLine(d, ended[i] || listed || BULLET.test(firstWords[i]) ? '\n' : ' ', block);
      blocks[block].last = lines.length - 1;
    });
  }

  // What lies across the page's direction comes last: a stamp in the margin, a watermark, the name of an axis.
  for (const [key, bits] of odd) {
    const chunks = toChunks(bits);
    if (!chunks.length) continue;
    const block = openBlock('aside');
    [...rowsOf(chunks).values()]
      .map((c) => draftOf(c, key))
      .sort((a, b) => a.v - b.v)
      .forEach((d, i) => writeLine({ ...d, aside: true }, i ? '\n' : lines.length ? '\n\n' : '', block));
    blocks[block].last = lines.length - 1;
  }
  closeBlocks();
  spokenOrder(out);
  turnBrackets(out, lines);

  const text = out.chars.join('');
  const pieceStart = new Int32Array(pieces.length).fill(-1);
  for (let i = out.pieceOf.length - 1; i >= 0; i -= 1) if (out.pieceOf[i] >= 0) pieceStart[out.pieceOf[i]] = i;
  return {
    width: view.width,
    height: view.height,
    text,
    pieces,
    pieceOf: Int32Array.from(out.pieceOf),
    charOf: Int32Array.from(out.charOf),
    pieceStart,
    lines,
    blocks,
    turn,
    rtl,
    ...(page.lang ? { lang: page.lang } : {}),
    unknown
  };
};

/** How far an angle is from the nearest quarter turn. */
const angleAway = (angle: number): number => {
  const q = Math.PI / 2;
  return angle - Math.round(angle / q) * q;
};

/** A chapter's large first letter stands beside two or three lines; it belongs to the first of them. */
const dropCap = (drafts: Draft[]): void => {
  for (let i = 0; i < drafts.length; i += 1) {
    const cap = drafts[i];
    if (cap.bits.length !== 1 || cap.bits[0].chars > 2) continue;
    const beside = drafts.filter((d) => d !== cap && d.size < cap.size / 1.6 && d.v > cap.t && d.v <= cap.b + 0.2 * d.size && d.u0 >= cap.u1 - 0.3 * d.size && d.u0 - cap.u1 < 1.2 * d.size);
    if (beside.length < 2) continue;
    const first = beside.reduce((a, b) => (b.v < a.v ? b : a));
    drafts.splice(i, 1);
    // Its own letter must touch the word: it is moved to where the word starts, in the order only.
    first.bits.unshift({ ...cap.bits[0], u1: first.u0, size: first.size });
    first.u0 = Math.min(first.u0, cap.u0);
    for (const d of beside) d.u0 = Math.min(d.u0, cap.u0);
    return;
  }
};

/** The four corners of a piece on the upright page. */
export const cornersOf = (p: Piece, from = 0, to = 1): [number, number][] => {
  const [cos, sin] = [Math.cos(p.angle), Math.sin(p.angle)];
  const at = (along: number, across: number): [number, number] => [p.x + along * p.length * cos + across * p.size * sin, p.y + along * p.length * sin - across * p.size * cos];
  return [at(from, p.up), at(to, p.up), at(to, -p.down), at(from, -p.down)];
};
const hull = (pieces: readonly Piece[]): Box => {
  const points = pieces.flatMap((p) => cornersOf(p));
  const [x, y] = [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1]))];
  return { x, y, width: Math.max(...points.map((p) => p[0])) - x, height: Math.max(...points.map((p) => p[1])) - y };
};

/* ------------------------------------------------------------------------------------------------ over many pages */

/** Can its words be read at all? A page of private letters looks like text and says nothing. */
export const hasWords = (page: Pick<PageWords, 'text' | 'unknown'>): boolean => {
  const letters = count(page.text, /[\p{L}\p{N}]/gu);
  return letters > 0 && letters > page.unknown;
};

const romanValue = (word: string): number => {
  const values: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
  let sum = 0;
  const digits = [...word.toLowerCase()].map((c) => values[c] ?? 0);
  digits.forEach((n, i) => (sum += n < (digits[i + 1] ?? 0) ? -n : n));
  return sum;
};
const PLAIN_NUMBER = /^(?:\d{1,5}|[ivxlcdm]{1,8})$/i;
const numberIn = (word: string): number => (/^\d/.test(word) ? Number(word) : romanValue(word));
/** What stands beside a page number and says nothing else: "Page 3 of 12", "Seite 3 von 12", "3 / 12". */
const PAGE_WORDS = new Set(
  'page pages pg p pp seite seiten s página páginas pagina pagine pág sida side sivu strona str strana oldal sayfa halaman hal trang стр страница сторінка σελίδα σελ of von de sur di van av af из z od din dari 第 页 頁 共 ページ 쪽 페이지 صفحة صفحه من از עמוד מתוך'.split(' ')
);
/** A line that is only the page's number, and which number that may be; null for any other line. */
const countIn = (text: string): number[] | null => {
  const words: string[] = text.match(/\d+(?:[.,:/]\d+)*|\p{L}[\p{L}\p{M}]*/gu) ?? [];
  if (words.length === 1 && PLAIN_NUMBER.test(words[0])) return [numberIn(words[0])];
  const numbers = words.filter((w) => /^\d/.test(w));
  if (!numbers.length || numbers.length > 2 || words.some((w) => !/^\d/.test(w) && !PAGE_WORDS.has(w.toLowerCase()))) return null;
  // "3/12" is the third page of twelve; "1,204" and "12.50" are figures.
  if (numbers.length === 1 && /^\d{1,5}\/\d{1,5}$/.test(numbers[0])) return numbers[0].split('/').map(Number);
  return numbers.every((n) => PLAIN_NUMBER.test(n)) ? numbers.map(Number) : null;
};
/** "Invoice no. 7", "Account: 12": a number that belongs to the word before it, however far it stands from it. */
const NAMES_NUMBER = /(?:[:#№=]|(?:^|[^\p{L}])(?:no|nr|num|number|nummer|num[eé]ro|n[uú]mero|id|code|ref|reference|total|amount|invoice|rechnung|facture|factura|exercise|question|task|lesson)\.?)\s*$/iu;
/** An amount is what somebody will ask for, also when it is the same on every page. */
const AMOUNT = /\d[.,]\d{2}(?!\d)|[$€£¥₹%]/;

const plainLine = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase();

/** What of a page may be a running head or foot: its outermost lines. Small enough to keep for all pages. */
export interface PageEdges {
  page: number;
  edges: {
    line: number;
    /** Its words, or those beside the page number where one is set apart from them: "The Quiet Harbour      12". */
    words: string;
    at: number;
    bottom: boolean;
    aside: boolean;
    /** What may be the page's own number; empty where the line has none. */
    numbers: number[];
    /** It is the page's number and nothing else. */
    bare: boolean;
  }[];
}
export const edgesOf = (page: number, words: PageWords): PageEdges => {
  const flow = words.turn % 2 ? words.width : words.height;
  const offset = words.turn === 1 || words.turn === 2 ? flow : 0;
  const lines = words.lines.map((l, line) => ({ l, line, at: ((l.top + l.bottom) / 2 + offset) / flow }));
  const straight = lines.filter(({ l }) => !l.aside).sort((a, b) => a.at - b.at);
  const levels = (list: typeof lines): typeof lines => {
    const heights: number[] = [];
    return list.filter(({ at }) => {
      if (!heights.some((h) => Math.abs(h - at) < 0.008)) heights.push(at);
      return heights.length <= 2;
    });
  };
  /** Is there room, or a dash or a dot, between the words and the number that starts or ends the line? */
  const apart = (l: Line, before: number, after: number): boolean => {
    const between = words.text.slice(before, after);
    if (/[|\u2022\u00b7\u2013\u2014\t]/.test(between)) return true;
    const [a, b] = [words.pieces[words.pieceOf[before - 1]], words.pieces[words.pieceOf[after]]];
    if (!a || !b || a === b) return false;
    const end = (p: Piece): [number, number] => [p.x + p.length * Math.cos(p.angle), p.y + p.length * Math.sin(p.angle)];
    return Math.min(Math.hypot(b.x - end(a)[0], b.y - end(a)[1]), Math.hypot(a.x - end(b)[0], a.y - end(b)[1])) > 1.5 * l.size;
  };
  const make = (list: typeof lines, bottom: boolean) =>
    list.flatMap(({ l, line, at }) => {
      // The first rows of a table that goes on down the page are its headings, not the page's.
      const block = words.blocks[l.block];
      if (block?.as === 'table' && words.lines.slice(block.first, block.last + 1).some((o) => Math.abs(((o.top + o.bottom) / 2 + offset) / flow - at) > 0.1)) return [];
      const text = words.text.slice(l.start, l.end);
      const edge = { line, words: plainLine(text), at, bottom, aside: Boolean(l.aside), numbers: [] as number[], bare: false };
      const own = countIn(text);
      if (own) return [{ ...edge, numbers: own, bare: true }];
      const [head, tail] = [/^(\d{1,5}|[ivxlcdm]{1,8})(\s*[|\u2022\u00b7\u2013\u2014]?\s+)(?=\S)/i.exec(text), /(?<!\s)(\s+(?:[|\u2022\u00b7\u2013\u2014]\s*)?)(\d{1,5}|[ivxlcdm]{1,8})$/i.exec(text)];
      const beside = (from: number, to: number, number: string): typeof edge => ({ ...edge, words: plainLine(text.slice(from, to)), numbers: [numberIn(number)] });
      if (tail && apart(l, l.start + tail.index, l.end - tail[2].length) && !NAMES_NUMBER.test(text.slice(0, tail.index))) return [beside(0, tail.index, tail[2])];
      if (head && apart(l, l.start + head[1].length, l.start + head[0].length)) return [beside(head[0].length, text.length, head[1])];
      return [edge];
    });
  return {
    page,
    edges: [
      ...make(levels(straight.filter(({ at }) => at < 0.15)), false),
      ...make(levels([...straight].reverse().filter(({ at }) => at > 0.85)), true),
      ...make(lines.filter(({ l }) => l.aside), false)
    ]
  };
};

/**
 * Lines of a page that its neighbours carry too, in the same place: page numbers, and running heads and feet. Those are
 * left on the first page they stand on, because they can hold what nothing else in the file says (whose account it is,
 * "Confidential"); with `every` they are given there too, and so is one that only says what is `said` already, the file's
 * title. A line whose figures change from page to page ("Exercise 3", "Total due 120.00") is part of the text.
 */
export const furnitureOf = (own: PageEdges, near: readonly PageEdges[], pageCount: number, { every = false, said }: { every?: boolean; said?: string } = {}): Set<number> => {
  const out = new Set<number>();
  const known = said === undefined ? null : plainLine(said);
  for (const edge of own.edges) {
    let [same, counted, earlier] = [0, 0, false];
    for (const other of near) {
      const away = other.page - own.page;
      if (!away || Math.abs(away) > 8) continue;
      const there = other.edges.filter((e) => e.bottom === edge.bottom && e.aside === edge.aside && Math.abs(e.at - edge.at) < 0.025);
      const counts = (e: PageEdges['edges'][number]): boolean => e.numbers.some((n, i) => n - edge.numbers[i] === away);
      if (edge.bare) {
        if (there.some((e) => e.bare && counts(e))) counted += 1;
        continue;
      }
      const [number] = edge.numbers;
      const twin = there.find((e) => !e.bare && e.words === edge.words && e.numbers.length === edge.numbers.length && (number === undefined || e.numbers[0] === number || (counts(e) && number <= pageCount + 100)));
      if (!twin) continue;
      same += 1;
      earlier ||= away < 0;
    }
    if (edge.bare ? counted >= 1 : (same >= 2 || (same >= 1 && pageCount <= 4)) && (every || earlier || edge.words === known) && !AMOUNT.test(edge.words)) out.add(edge.line);
  }
  return out;
};

/** The page as plain words for the assistant: tables as rows with bars, without the lines in `without`. */
export const plainWords = (page: PageWords, without?: ReadonlySet<number>, from = 0): string => {
  let out = '';
  let at = 0;
  let skipped = false;
  page.lines.forEach((line, i) => {
    if (line.end <= from) return;
    if (without?.has(i)) {
      skipped = true;
      return;
    }
    const start = Math.max(from, line.start);
    // Between two lines `text` holds what parts them, empty cells included.
    if (out) out += skipped ? (line.lead === ' ' || line.lead === '' ? '\n' : line.lead) : page.text.slice(at, start);
    out += page.text.slice(start, line.end);
    at = line.end;
    skipped = false;
  });
  return out.replace(/\u00ad/g, '-').replace(/\t +/g, '\t').replace(/(?<! ) *\t/g, ' | ').trim();
};
