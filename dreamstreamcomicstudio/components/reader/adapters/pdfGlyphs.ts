// Where the letters of a page were really put. The words of a page come as runs with a length; inside a run the letters are
// measured with a font (pdfRuler.ts), and where that font is not the file's own, or joins its letters in another way (Arabic,
// Hindi), a word can come out a little to the side. The drawing instructions of the page say it to the point. They are asked
// for only on pages where it matters.
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Piece } from '../../../services/reader/pdfLayout';

type Matrix = [number, number, number, number, number, number];
const by = (a: Matrix, b: ArrayLike<number>): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5]
];

/** A letter as it was drawn, in points of the upright page: where it starts on the baseline and where the next one would. */
export interface Glyph {
  x: number;
  y: number;
  toX: number;
  toY: number;
  /** What it says. */
  says: string;
}
type Told = number | { unicode?: string; width?: number; isSpace?: boolean } | null;
export interface Orders {
  fnArray: ArrayLike<number>;
  argsArray: ArrayLike<unknown>;
}
type Ops = Record<string, number>;
const MOST = 60_000;

/** Reads the letters from a page's drawing instructions. Upright writing is left out: its letters stand at even steps. */
export const glyphsIn = ({ fnArray, argsArray }: Orders, OPS: Ops, base: ArrayLike<number>, fontOf: (name: string) => { fontMatrix?: ArrayLike<number>; vertical?: boolean; isType3Font?: boolean } | null): Glyph[] => {
  const out: Glyph[] = [];
  const first = { ctm: Array.from(base) as Matrix, size: 0, forward: 1, unit: 0.001, skip: true, chars: 0, words: 0, wide: 1, rise: 0, leading: 0 };
  let now = { ...first };
  const kept: (typeof now)[] = [];
  let text: Matrix = [1, 0, 0, 1, 0, 0];
  let [x, y, lineX, lineY] = [0, 0, 0, 0];
  const move = (dx: number, dy: number): void => {
    x = lineX += dx;
    y = lineY += dy;
  };
  const save = (): void => void kept.push({ ...now });
  const restore = (): void => void (now = kept.pop() ?? now);
  for (let i = 0; i < fnArray.length && out.length < MOST; i += 1) {
    const args = (argsArray[i] ?? []) as never[];
    switch (fnArray[i]) {
      case OPS.save:
      case OPS.beginGroup:
        save();
        break;
      case OPS.restore:
      case OPS.endGroup:
      case OPS.paintFormXObjectEnd:
        restore();
        break;
      case OPS.paintFormXObjectBegin:
        save();
        if (args[0]) now.ctm = by(now.ctm, args[0]);
        break;
      case OPS.transform:
        now.ctm = by(now.ctm, args);
        break;
      case OPS.beginText:
        text = [1, 0, 0, 1, 0, 0];
        x = y = lineX = lineY = 0;
        break;
      case OPS.setTextMatrix:
        text = Array.from((args.length === 1 ? args[0] : args) as ArrayLike<number>) as Matrix;
        x = y = lineX = lineY = 0;
        break;
      case OPS.setCharSpacing:
        now.chars = args[0];
        break;
      case OPS.setWordSpacing:
        now.words = args[0];
        break;
      case OPS.setHScale:
        now.wide = args[0] / 100;
        break;
      case OPS.setTextRise:
        now.rise = args[0];
        break;
      case OPS.setLeading:
        now.leading = -args[0];
        break;
      case OPS.moveText:
        move(args[0], args[1]);
        break;
      case OPS.setLeadingMoveText:
        now.leading = args[1];
        move(args[0], args[1]);
        break;
      case OPS.nextLine:
        move(0, now.leading);
        break;
      case OPS.setFont: {
        const font = fontOf(args[0]);
        now.size = Math.abs(args[1]);
        now.forward = args[1] < 0 ? -1 : 1;
        now.unit = font?.fontMatrix?.[0] ?? 0.001;
        now.skip = !font || Boolean(font.vertical) || Boolean(font.isType3Font);
        break;
      }
      case OPS.showText: {
        const glyphs = (args[0] ?? []) as Told[];
        if (now.skip || !Array.isArray(glyphs)) break;
        const at = by(now.ctm, text);
        const wide = now.wide * now.forward;
        for (const g of glyphs) {
          if (g === null) continue;
          if (typeof g === 'number') {
            x -= (g * now.size * wide) / 1000;
            continue;
          }
          const width = (g.width ?? 0) * now.size * now.unit;
          const say = (dx: number): [number, number] => [at[0] * (x + dx) + at[2] * (y + now.rise) + at[4], at[1] * (x + dx) + at[3] * (y + now.rise) + at[5]];
          const [ax, ay] = say(0);
          const [bx, by2] = say(width * wide);
          out.push({ x: ax, y: ay, toX: bx, toY: by2, says: g.unicode ?? '' });
          x += (width + ((g.isSpace ? now.words : 0) + now.chars) * now.forward) * wide;
        }
        break;
      }
      default:
    }
  }
  return out;
};

export const glyphsOf = async (page: PDFPageProxy, OPS: Ops): Promise<Glyph[]> => {
  const orders = await page.getOperatorList();
  const fontOf = (name: string) => (page.commonObjs.has(name) ? (page.commonObjs.get(name) as { fontMatrix?: number[]; vertical?: boolean; isType3Font?: boolean }) : null);
  return glyphsIn(orders as Orders, OPS, page.getViewport({ scale: 1 }).transform, fontOf);
};

export interface LetterAt {
  from: number;
  to: number;
  says: string;
}
/** The letters of a word as they stand in its run, 0 to 1 along it, from left to right. */
export type WordAt = LetterAt[];

/** Letters to compare: a joined form is its letter, and what only stands on another letter is left out. */
export const lettersOf = (text: string): string[] => [...text.normalize('NFKC').replace(/[\s\p{M}]/gu, '')];

/** For each run, where its words stand, from left to right. Runs that do not agree with what was drawn are left out. */
export const wordsAlong = (pieces: readonly Piece[], glyphs: readonly Glyph[]): Map<Piece, WordAt[]> => {
  const out = new Map<Piece, WordAt[]>();
  const angles = new Map<number, Piece[]>();
  for (const p of pieces) {
    const key = Math.round(p.angle * 100);
    angles.set(key, [...(angles.get(key) ?? []), p]);
  }
  for (const [key, same] of angles) {
    const [cos, sin] = [Math.cos(key / 100), Math.sin(key / 100)];
    // The letters that run the same way, by the line they stand on.
    const lines = new Map<number, { from: number; to: number; off: number; says: string[] }[]>();
    for (const g of glyphs) {
      const says = lettersOf(g.says);
      if (!says.length) continue;
      const [dx, dy] = [g.toX - g.x, g.toY - g.y];
      const long = Math.hypot(dx, dy);
      if (long && Math.abs(dx * sin - dy * cos) > 0.05 * long) continue;
      const [a, b] = [g.x * cos + g.y * sin, g.toX * cos + g.toY * sin];
      const off = g.x * sin - g.y * cos;
      const row = Math.round(off);
      const list = lines.get(row) ?? [];
      list.push({ from: Math.min(a, b), to: Math.max(a, b), off, says });
      lines.set(row, list);
    }
    for (const p of same) {
      const words = p.str.trim().split(/\s+/);
      if (words.length < 2 || !p.length) continue;
      const start = p.x * cos + p.y * sin;
      const off = p.x * sin - p.y * cos;
      const slack = 0.12 * p.size;
      const own = [-1, 0, 1].flatMap((d) => lines.get(Math.round(off) + d) ?? []).filter((g) => Math.abs(g.off - off) < slack && (g.from + g.to) / 2 > start - slack && (g.from + g.to) / 2 < start + p.length + slack);
      if (own.length < words.length) continue;
      own.sort((a, b) => a.from - b.from || a.to - b.to);
      // The widest gaps are the ones between words.
      const gaps: { at: number; wide: number }[] = [];
      let end = own[0].to;
      for (let i = 1; i < own.length; i += 1) {
        if (own[i].from - end > 0) gaps.push({ at: i, wide: own[i].from - end });
        end = Math.max(end, own[i].to);
      }
      if (gaps.length < words.length - 1) continue;
      const cuts = gaps
        .sort((a, b) => b.wide - a.wide)
        .slice(0, words.length - 1)
        .map((g) => g.at)
        .sort((a, b) => a - b);
      const share = (at: number): number => Math.min(1, Math.max(0, (at - start) / p.length));
      const found = [...cuts, own.length].map((cut, k): WordAt =>
        // A sign that stands for two letters is cut in half.
        own.slice(k ? cuts[k - 1] : 0, cut).flatMap(({ from, to, says }) => says.map((letter, n) => ({ from: share(from + ((to - from) * n) / says.length), to: share(from + ((to - from) * (n + 1)) / says.length), says: letter })))
      );
      // The same words have the same numbers of letters, whichever way they run. A few may differ: a joined pair, or a comma
      // that is a run of its own.
      const told = words.map((w) => lettersOf(w).length).sort((a, b) => a - b);
      const seen = found.map((w) => w.length).sort((a, b) => a - b);
      if (told.filter((n, i) => Math.abs(n - seen[i]) > 1).length > 0.2 * told.length) continue;
      out.set(p, found);
    }
  }
  return out;
};
