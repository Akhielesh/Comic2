// Where each letter of a page stands. The file says where a run of letters starts and how long it is; where the letters
// lie inside it is measured with the file's own font when it is here, and with one like it when it is not, stretched to the
// run's length. Marks, hits and what is marked with the mouse are drawn from these places, so they are the same at every
// size of the page.
import { cornersOf, fromFlow, toFlow, type PageWords, type Piece } from '../../../services/reader/pdfLayout';
import type { Span } from '../../../services/reader/pdfFind';
import { lettersOf, type WordAt } from './pdfGlyphs';

/** A bar over part of a line, in points of the upright page. `angle` turns it about its top left corner, clockwise. */
export interface Strip {
  x: number;
  y: number;
  length: number;
  height: number;
  angle: number;
}

/** For each character of a run, its left and right edge as parts of the run. */
interface Edges {
  left: Float32Array;
  right: Float32Array;
}

/** How a run is set to lie over the drawn one. */
export interface SetIn {
  family: string;
  /** How wide it is at one unit of size, `space` included. */
  width: number;
  /** What each space is wider than the font's own, in units of size: a justified line keeps its letters and widens these. */
  space: number;
}

const SIZE = 48;
const MARK = /\p{M}/u;
/** Scripts whose letters join, stand on one another or change places. */
const JOINED = /[\u0590-\u08ff\u0900-\u0dff\ufb1d-\ufdff\ufe70-\ufefc]/;
const FALLBACK: Record<string, string> = { serif: 'serif', monospace: 'monospace' };
let pen: CanvasRenderingContext2D | null = null;
const penOf = (): CanvasRenderingContext2D | null => (pen ??= document.createElement('canvas').getContext('2d'));
let bench: HTMLElement | null = null;
const benchOf = (): HTMLElement => {
  if (bench?.isConnected) return bench;
  bench = document.createElement('div');
  bench.setAttribute('aria-hidden', 'true');
  bench.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden;contain:strict;white-space:pre;letter-spacing:normal;word-spacing:normal;text-transform:none';
  document.body.append(bench);
  return bench;
};

export class Ruler {
  /** The font each run is measured with: the file's own once its letters are here and fit the length it says. */
  private fonts = new WeakMap<Piece, SetIn>();
  private edges = new WeakMap<Piece, Edges>();
  private here = new Set<string>();
  private told = new WeakMap<Piece, WordAt[]>();

  /** Fonts of the file that the browser has now. */
  arrived(names: Iterable<string>): void {
    const before = this.here.size;
    for (const name of names) if (/^[\w-]+$/.test(name)) this.here.add(name);
    if (this.here.size === before) return;
    this.fonts = new WeakMap();
    this.edges = new WeakMap();
  }

  fontOf(piece: Piece): SetIn {
    const held = this.fonts.get(piece);
    if (held) return held;
    const ctx = penOf();
    const fallback = FALLBACK[piece.family] ?? 'sans-serif';
    if (!ctx) return { family: fallback, width: 0, space: 0 };
    const widthIn = (family: string): number => {
      ctx.font = `${SIZE}px ${family}`;
      return ctx.measureText(piece.str).width / SIZE;
    };
    const told = piece.length / piece.size;
    let out: SetIn | null = null;
    if (this.here.has(piece.font)) {
      const family = `"${piece.font}", ${fallback}`;
      const width = widthIn(family);
      const spaces = piece.str.split(' ').length - 1;
      const spare = spaces ? (told - width) / spaces : 0;
      // A font made for the file may keep its letters under other numbers; then it draws something else here, and the
      // widths do not agree.
      if (width > 0 && spaces && spare > -0.2 && spare < 1.2) out = { family, width: told, space: spare };
      else if (width > 0 && Math.abs(told / width - 1) < 0.08) out = { family, width, space: 0 };
    }
    out ??= { family: fallback, width: widthIn(fallback), space: 0 };
    this.fonts.set(piece, out);
    return out;
  }

  private edgesOf(piece: Piece): Edges {
    const held = this.edges.get(piece);
    if (held) return held;
    const out = piece.rtl || JOINED.test(piece.str) ? this.laid(piece) : this.counted(piece);
    const words = this.told.get(piece);
    if (words) settle(piece.str, out, words);
    this.edges.set(piece, out);
    return out;
  }
  /** Is it only guessed where the words of this run stand? One word is as long as the run, and that is known. */
  inDoubt(piece: Piece): boolean {
    if (piece.vertical || this.told.has(piece) || !/\S\s+\S/.test(piece.str)) return false;
    return piece.rtl || JOINED.test(piece.str) || !this.fontOf(piece).family.startsWith('"');
  }
  /** Where they really stand (pdfGlyphs.ts). */
  tell(places: ReadonlyMap<Piece, WordAt[]>): void {
    for (const [piece, words] of places) {
      this.told.set(piece, words);
      this.edges.delete(piece);
    }
  }
  /** Letters that stand one after the other. */
  private counted(piece: Piece): Edges {
    const n = piece.str.length;
    const left = new Float32Array(n);
    const right = new Float32Array(n);
    const ctx = penOf();
    const { family, width, space } = this.fontOf(piece);
    if (ctx) ctx.font = `${SIZE}px ${family}`;
    const full = ctx ? width * SIZE : 0;
    let last = 0;
    let spaces = 0;
    for (let i = 0; i < n; i += 1) {
      const lone = i + 1 < n && /[\ud800-\udbff]/.test(piece.str[i]);
      if (piece.str[i] === ' ') spaces += 1;
      const at = !full ? (i + 1) / n : i === n - 1 ? 1 : lone ? last : Math.min(1, Math.max(last, (ctx!.measureText(piece.str.slice(0, i + 1)).width + spaces * space * SIZE) / full));
      left[i] = last;
      right[i] = at;
      last = at;
    }
    return { left, right };
  }
  /** Letters that join, change their order or stand on one another: set by the browser and read off. */
  private laid(piece: Piece): Edges {
    const n = piece.str.length;
    const left = new Float32Array(n);
    const right = new Float32Array(n);
    const row = document.createElement('span');
    row.dir = piece.rtl ? 'rtl' : 'ltr';
    const { family, space } = this.fontOf(piece);
    row.style.cssText = `display:inline-block;font:${SIZE}px ${family};word-spacing:${space * SIZE}px;unicode-bidi:isolate`;
    row.textContent = piece.str;
    benchOf().append(row);
    const text = row.firstChild!;
    const box = row.getBoundingClientRect();
    const range = document.createRange();
    for (let i = 0; i < n; i += 1) {
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const r = range.getBoundingClientRect();
      left[i] = box.width ? (r.left - box.left) / box.width : piece.rtl ? 1 - (i + 1) / n : i / n;
      right[i] = box.width ? (r.right - box.left) / box.width : piece.rtl ? 1 - i / n : (i + 1) / n;
    }
    row.remove();
    return { left, right };
  }

  /** The parts of a run that its characters `from` to `to` cover, 0 to 1, from left to right. */
  spans(piece: Piece, from: number, to: number): [number, number][] {
    if (from <= 0 && to >= piece.str.length) return [[0, 1]];
    const { left, right } = this.edgesOf(piece);
    const parts: [number, number][] = [];
    for (let i = Math.max(0, from); i < Math.min(piece.str.length, to); i += 1) parts.push([left[i], right[i]]);
    parts.sort((a, b) => a[0] - b[0]);
    const out: [number, number][] = [];
    for (const [l, r] of parts) {
      const last = out[out.length - 1];
      if (last && l <= last[1] + 0.02) last[1] = Math.max(last[1], r);
      else out.push([l, r]);
    }
    return out;
  }

  /** The gap between two characters that is nearest to `at`, a part of the run: 0 is before the first one. */
  gapAt(piece: Piece, at: number): number {
    const { left, right } = this.edgesOf(piece);
    const n = piece.str.length;
    let best = 0;
    let near = Infinity;
    for (let i = 0; i < n; i += 1) {
      if (right[i] <= left[i]) continue;
      const middle = (left[i] + right[i]) / 2;
      const away = at < left[i] ? left[i] - at : at > right[i] ? at - right[i] : 0;
      if (away >= near) continue;
      near = away;
      const second = at > middle;
      let end = i + 1;
      while (end < n && right[end] <= left[end]) end += 1;
      best = second !== piece.rtl ? end : i;
      if (!away) break;
    }
    return best;
  }

  /* ---------------------------------------------------------------------------------------------- on the page */

  /** The characters from `from` to `to` of a page's words as bars, one for each part of a line. */
  strips(page: PageWords, { from, to }: Span, without?: ReadonlySet<number>): Strip[] {
    const out: Strip[] = [];
    for (const [number, line] of page.lines.entries()) {
      if (line.end <= from || line.start >= to || without?.has(number)) continue;
      // Which characters of each run are meant.
      const runs = new Map<number, [number, number]>();
      for (let i = Math.max(from, line.start); i < Math.min(to, line.end); i += 1) {
        const p = page.pieceOf[i];
        if (p < 0) continue;
        const c = page.charOf[i];
        const run = runs.get(p);
        if (!run) runs.set(p, [c, c + 1]);
        else {
          run[0] = Math.min(run[0], c);
          run[1] = Math.max(run[1], c + 1);
        }
      }
      const parts: [number, number][] = [];
      for (const [p, [first, last]] of runs) {
        const piece = page.pieces[p];
        const reach = this.reach(page, p, first, last);
        for (const [l, r] of this.spans(piece, reach[0], reach[1])) {
          const quarter = Math.abs(Math.sin(2 * piece.angle)) < 0.02;
          if (!quarter || line.aside) {
            const [a, b, , d] = cornersOf(piece, l, r);
            out.push({ x: a[0], y: a[1], length: Math.hypot(b[0] - a[0], b[1] - a[1]), height: Math.hypot(d[0] - a[0], d[1] - a[1]), angle: piece.angle });
            continue;
          }
          const [a, , c] = cornersOf(piece, l, r);
          const [u, w] = [toFlow(page.turn, a[0], a[1]).u, toFlow(page.turn, c[0], c[1]).u];
          parts.push([Math.min(u, w), Math.max(u, w)]);
        }
      }
      if (!parts.length) continue;
      parts.sort((a, b) => a[0] - b[0]);
      const table = page.blocks[line.block]?.as === 'table';
      const merged: [number, number][] = [];
      for (const [l, r] of parts) {
        const last = merged[merged.length - 1];
        // The room between words is marked along with them; the room between two cells is not.
        if (last && l - last[1] < (table ? 0.9 : 3) * line.size) last[1] = Math.max(last[1], r);
        else merged.push([l, r]);
      }
      for (const [l, r] of merged) {
        const box = fromFlow(page.turn, l, line.top, r, line.bottom);
        out.push({ x: box.x, y: box.y, length: box.width, height: box.height, angle: 0 });
      }
    }
    return tidyRows(out);
  }

  /** Noise between two characters that are meant (a mark of no width) is meant too. */
  private reach(page: PageWords, p: number, first: number, last: number): [number, number] {
    const { str } = page.pieces[p];
    let end = last;
    // Marks that stand on the last letter belong to it.
    while (end < str.length && /\p{M}/u.test(str[end])) end += 1;
    return [first, end];
  }

  /** The gap between two characters of the page's words that is nearest to a point. -1 on a page without words. */
  offsetAt(page: PageWords, x: number, y: number): number {
    if (!page.lines.length) return -1;
    const { u, v } = toFlow(page.turn, x, y);
    let line = -1;
    // What is written across the page is met only right on it.
    page.lines.forEach((l, i) => {
      if (line < 0 && l.aside && x >= l.box.x && x <= l.box.x + l.box.width && y >= l.box.y && y <= l.box.y + l.box.height) {
        const own = l.pieces.some((p) => inside(page.pieces[p], x, y));
        if (own) line = i;
      }
    });
    if (line < 0) {
      let near = Infinity;
      let block = -1;
      page.blocks.forEach((b, i) => {
        if (b.as === 'aside') return;
        let [l, r, t, d] = [Infinity, -Infinity, Infinity, -Infinity];
        for (let k = b.first; k <= b.last; k += 1) {
          l = Math.min(l, page.lines[k].from);
          r = Math.max(r, page.lines[k].to);
          t = Math.min(t, page.lines[k].top);
          d = Math.max(d, page.lines[k].bottom);
        }
        const away = Math.hypot(0.6 * Math.max(0, l - u, u - r), Math.max(0, t - v, v - d));
        if (away < near) {
          near = away;
          block = i;
        }
      });
      if (block < 0) return -1;
      near = Infinity;
      for (let k = page.blocks[block].first; k <= page.blocks[block].last; k += 1) {
        const l = page.lines[k];
        const away = Math.max(0, l.top - v, v - l.bottom) * 1000 + Math.max(0, l.from - u, u - l.to);
        if (away < near) {
          near = away;
          line = k;
        }
      }
    }
    if (line < 0) return -1;
    const chosen = page.lines[line];
    let piece = -1;
    let near = Infinity;
    let at = 0;
    for (const p of chosen.pieces) {
      const run = page.pieces[p];
      const [cos, sin] = [Math.cos(run.angle), Math.sin(run.angle)];
      const along = (x - run.x) * cos + (y - run.y) * sin;
      const away = Math.max(0, -along, along - run.length);
      if (away < near) {
        near = away;
        piece = p;
        at = Math.min(1, Math.max(0, along / (run.length || 1)));
      }
    }
    return piece < 0 ? chosen.start : this.offsetOf(page, piece, this.gapAt(page.pieces[piece], at));
  }

  /** The place in a page's words of the gap before a character of a run. */
  offsetOf(page: PageWords, p: number, gap: number): number {
    const start = page.pieceStart[p];
    if (start < 0) {
      const line = page.lines.find((l) => l.pieces.includes(p));
      return line ? line.start : 0;
    }
    const line = page.lines.find((l) => start >= l.start && start < l.end);
    let [best, near] = [start, Infinity];
    let end = start;
    for (let i = line?.start ?? start; i < (line?.end ?? page.text.length); i += 1) {
      if (page.pieceOf[i] !== p) continue;
      end = i + 1;
      const away = page.charOf[i] - gap;
      if (away >= 0 && away < near) {
        near = away;
        best = i;
      }
    }
    return near === Infinity ? end : best;
  }

  /** The run and the gap in it for a place in a page's words, for the browser's own selection. */
  runAt(page: PageWords, offset: number, end: boolean): { piece: number; gap: number } | null {
    const step = end ? -1 : 1;
    for (let i = end ? Math.min(offset, page.text.length) - 1 : offset; i >= 0 && i < page.text.length; i += step) {
      if (page.pieceOf[i] >= 0) return { piece: page.pieceOf[i], gap: page.charOf[i] + (end ? 1 : 0) };
    }
    return null;
  }
}

const inside = (piece: Piece, x: number, y: number): boolean => {
  const [cos, sin] = [Math.cos(piece.angle), Math.sin(piece.angle)];
  const along = (x - piece.x) * cos + (y - piece.y) * sin;
  const across = (x - piece.x) * sin - (y - piece.y) * cos;
  return along >= 0 && along <= piece.length && across <= piece.up * piece.size && across >= -piece.down * piece.size;
};

/** Moves the measured letters of a run to where they really are. In a word that was drawn with fewer or more signs than it
 *  has letters they keep their shares of it. */
const settle = (str: string, { left, right }: Edges, words: WordAt[]): void => {
  const parts: { from: number; to: number; l: number; r: number }[] = [];
  for (const { index, 0: word } of str.matchAll(/\S+/g)) {
    let [l, r] = [Infinity, -Infinity];
    for (let i = index; i < index + word.length; i += 1) [l, r] = [Math.min(l, left[i]), Math.max(r, right[i])];
    parts.push({ from: index, to: index + word.length, l, r });
  }
  if (parts.length !== words.length) return;
  parts.sort((a, b) => a.l + a.r - b.l - b.r);
  parts.forEach(({ from, to, l, r }, k) => {
    // A full stop that is a run of its own can stand right beside the word.
    const known = new Set(lettersOf(str.slice(from, to)));
    const mine = words[k].filter((letter) => known.has(letter.says));
    const letters = mine.length >= 0.6 * words[k].length ? mine : words[k];
    const [a, b] = [Math.min(...letters.map((x) => x.from)), Math.max(...letters.map((x) => x.to))];
    const own: number[] = [];
    for (let i = from; i < to; i += 1) if (!MARK.test(str[i])) own.push(i);
    if (own.length === letters.length) {
      own.sort((i, j) => left[i] + right[i] - left[j] - right[j]);
      own.forEach((i, n) => ([left[i], right[i]] = [letters[n].from, letters[n].to]));
      for (let i = from + 1; i < to; i += 1) if (MARK.test(str[i])) [left[i], right[i]] = [left[i - 1], right[i - 1]];
      return;
    }
    const by = r > l ? (b - a) / (r - l) : 0;
    for (let i = from; i < to; i += 1) [left[i], right[i]] = [a + (left[i] - l) * by, a + (right[i] - l) * by];
  });
  // A space fills the room between its neighbours.
  for (const { index, 0: gap } of str.matchAll(/\s+/g)) {
    const end = index + gap.length;
    if (!index || end >= str.length) continue;
    const [x, y] = [[left[index - 1], right[index - 1]], [left[end], right[end]]];
    const [a, b] = x[1] <= y[0] ? [x[1], y[0]] : y[1] <= x[0] ? [y[1], x[0]] : [0, 0];
    if (b > a) for (let i = index; i < end; i += 1) [left[i], right[i]] = [a, b];
  }
};

/** Bars of neighbouring lines meet in the middle: overlapping they would be darker there, and a hair apart they flicker. */
const tidyRows = (strips: Strip[]): Strip[] => {
  for (let i = 1; i < strips.length; i += 1) {
    const b = strips[i];
    for (let k = i - 1; k >= Math.max(0, i - 4); k -= 1) {
      const a = strips[k];
      if (a.angle || b.angle || b.y <= a.y + 0.3 * a.height || Math.min(a.x + a.length, b.x + b.length) <= Math.max(a.x, b.x)) continue;
      const over = a.y + a.height - b.y;
      const low = Math.min(a.height, b.height);
      if (over > 0.45 * low || over < -0.3 * low) continue;
      a.height -= over / 2;
      b.y += over / 2;
      b.height -= over / 2;
    }
  }
  return strips.filter((s) => s.length > 0.2 && s.height > 0.2);
};
