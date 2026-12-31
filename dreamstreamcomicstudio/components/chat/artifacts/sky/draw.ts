// Where everything goes on the sky plot. Two ways to look: the whole sky as a disc held over the head, the way the person
// faces at the foot of it, or one way as they stand there, the horizon along the bottom. Pure sums: the plot only draws.
import { inView, onDome, siderealAt, type Spot, spotOf, toDate, turn, wrap360, lifted } from '../../../../shared/sky/frame';
import { canSee } from '../../../../shared/sky/judge';
import { FIGURES, STARS } from '../../../../shared/sky/stars';
import type { SkyPlace } from '../../../../shared/sky/types';

export type Mode = 'whole' | 'one';
export interface Frame {
  mode: Mode;
  width: number;
  height: number;
  /** The middle of the disc, or the point on the horizon straight ahead. */
  cx: number;
  cy: number;
  /** From there to the horizon at the side. */
  r: number;
  facing: number;
}
/** Room around the disc for the four letters, and under the horizon for the ways. */
export const RIM = 22;
export const GROUND = 24;

export const frameOf = (mode: Mode, width: number, height: number, facing: number): Frame =>
  mode === 'whole'
    ? { mode, width, height, cx: width / 2, cy: height / 2, r: Math.max(10, Math.min(width, height) / 2 - RIM), facing }
    : { mode, width, height, cx: width / 2, cy: height - GROUND, r: Math.max(10, width / 2 / 1.12), facing };

export interface Point { x: number; y: number }
/** Null for what is behind the person, or under the horizon. */
export const toPlot = (f: Frame, s: Spot): Point | null => {
  if (s.alt < -0.7) return null;
  if (f.mode === 'whole') {
    const p = onDome({ alt: Math.max(0, s.alt), az: s.az }, f.facing + 180);
    return { x: f.cx + p.x * f.r, y: f.cy + p.y * f.r };
  }
  const p = inView({ alt: Math.max(0, s.alt), az: s.az }, f.facing);
  return p && { x: f.cx + p.x * f.r, y: f.cy - p.y * f.r };
};
/** On the paper itself, not only in front. */
export const onPaper = (f: Frame, p: Point | null, by = 0): p is Point => p !== null && (f.mode === 'whole' || (p.x > by && p.x < f.width - by && p.y > by));

/** How much the person turns when the sky is dragged from one place to another. */
export const turnedBy = (f: Frame, a: Point, b: Point): number => {
  if (f.mode === 'one') return ((a.x - b.x) / f.r) * 62;
  const angle = (p: Point) => (Math.atan2(p.y - f.cy, p.x - f.cx) * 180) / Math.PI;
  return turn(angle(b), angle(a));
};

export interface StarSpot { i: number; spot: Spot }
/** The stars carried to the night once; the hours after that are one turn of the sky each. */
export const starsOfNight = (at: number): { stars: { ra: number; dec: number }[]; band: { ra: number; dec: number }[] } => {
  const carry = toDate(at);
  return { stars: STARS.map(([ra, dec]) => carry(ra, dec)), band: MILKY_WAY.map((p) => carry(p.ra, p.dec)) };
};
export const starsNow = (stars: readonly { ra: number; dec: number }[], place: SkyPlace, at: number): StarSpot[] => {
  const sidereal = siderealAt(at, place.lng);
  return stars.map((s, i) => {
    const p = spotOf(s.ra, s.dec, sidereal, place.lat);
    return { i, spot: { alt: lifted(p.alt), az: p.az } };
  });
};

export const starSize = (mag: number, scale: number): number => Math.max(0.55, (5.6 - mag) * 0.43) * scale;
/** A planet is a steady disc a little larger than a star of its brightness, so it is found at once. */
export const planetSize = (mag: number, scale: number): number => Math.min(5.6, Math.max(2.6, 3.6 - mag * 0.42)) * scale;

const dot = (p: Point, r: number): string => `M${(p.x - r).toFixed(1)} ${p.y.toFixed(1)}a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(2 * r).toFixed(2)} 0a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(-2 * r).toFixed(2)} 0`;
/** All the stars that show, as two shapes: the bright ones and the rest. */
export const starPaths = (f: Frame, spots: readonly StarSpot[], limit: number, scale: number): { bright: string; faint: string; shown: number } => {
  const out = { bright: '', faint: '', shown: 0 };
  for (const { i, spot } of spots) {
    const mag = STARS[i][2];
    if (!canSee(mag, spot.alt, limit)) continue;
    const p = toPlot(f, spot);
    if (!onPaper(f, p, -2)) continue;
    out[mag < 2.6 ? 'bright' : 'faint'] += dot(p, starSize(mag, scale));
    out.shown += 1;
  }
  return out;
};

/** A line between two stars that stops short of both and bows a hair, the way a hand draws it. */
const stroke = (a: Point, b: Point, gap: number, k: number): string => {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < gap * 2.6) return '';
  const [ux, uy] = [(b.x - a.x) / len, (b.y - a.y) / len];
  const bow = (k % 2 ? 1 : -1) * Math.min(2.2, len * 0.022);
  const at = (d: number): string => `${(a.x + ux * d).toFixed(1)} ${(a.y + uy * d).toFixed(1)}`;
  return `M${at(gap)}Q${((a.x + b.x) / 2 - uy * bow).toFixed(1)} ${((a.y + b.y) / 2 + ux * bow).toFixed(1)} ${at(len - gap)}`;
};
export interface FigureShape { con: string; name: string; d: string; at: Point; high: number }
/** The figures whose stars mostly show, each as one shape with the middle to write its name at. */
export const figurePaths = (f: Frame, spots: readonly StarSpot[], limit: number): FigureShape[] => {
  const out: FigureShape[] = [];
  for (const figure of FIGURES) {
    const all = [...new Set(figure.lines.flat())];
    const up = all.filter((i) => canSee(STARS[i][2], spots[i].spot.alt, limit));
    if (up.length < Math.max(2, all.length * 0.55)) continue;
    let d = '';
    figure.lines.forEach((line, n) => {
      for (let k = 1; k < line.length; k++) {
        const [a, b] = [toPlot(f, spots[line[k - 1]].spot), toPlot(f, spots[line[k]].spot)];
        if (a && b && (onPaper(f, a, -20) || onPaper(f, b, -20)) && Math.hypot(a.x - b.x, a.y - b.y) < f.r) d += stroke(a, b, 4.5, n + k);
      }
    });
    if (!d) continue;
    const on = up.map((i) => toPlot(f, spots[i].spot)).filter((p): p is Point => onPaper(f, p));
    if (!on.length) continue;
    out.push({ con: figure.con, name: figure.name, d, at: { x: on.reduce((s, p) => s + p.x, 0) / on.length, y: on.reduce((s, p) => s + p.y, 0) / on.length }, high: Math.max(...up.map((i) => spots[i].spot.alt)) });
  }
  return out;
};

/** A line through the sky, broken where it leaves the paper. */
export const pathOf = (f: Frame, spots: readonly Spot[]): string => {
  let d = '';
  let last: Point | null = null;
  for (const s of spots) {
    const p = toPlot(f, s);
    if (p) d += `${last && Math.hypot(p.x - last.x, p.y - last.y) < f.r * 0.8 ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    last = p;
  }
  return d;
};
/** A ring of one height, for the eye to measure by. */
export const ringOf = (f: Frame, alt: number): string => pathOf(f, Array.from({ length: 73 }, (_, i) => ({ alt, az: i * 5 })));

export const WAY_MARKS = [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SW', 225], ['W', 270], ['NW', 315]] as const;

export interface Wanted { id: string; text: string; at: Point; /** The room its own mark takes. */ r: number; /** Drawn even when it has to touch another. */ must?: boolean; /** Under the mark in the middle (a figure's name). */ middle?: boolean }
export interface Label { id: string; text: string; x: number; y: number; anchor: 'start' | 'middle' | 'end' }
export const textWidth = (text: string, size = 12): number => text.length * size * 0.56 + 2;
interface Box { x: number; y: number; w: number; h: number }
const hits = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Names beside their marks: the first of four places that is free. In the order given, so the important ones come first. */
export const placeLabels = (f: Frame, wanted: readonly Wanted[], line = 14): Label[] => {
  const taken: Box[] = wanted.filter((w) => !w.middle).map((w) => ({ x: w.at.x - w.r, y: w.at.y - w.r, w: 2 * w.r, h: 2 * w.r }));
  const inside = (b: Box): boolean => {
    if (b.x < 2 || b.y < 1 || b.x + b.w > f.width - 2) return false;
    if (f.mode === 'one') return b.y + b.h < f.cy;
    return [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].every(([x, y]) => Math.hypot(x - f.cx, y - f.cy) < f.r - 1);
  };
  const out: Label[] = [];
  for (const w of wanted) {
    const width = textWidth(w.text);
    const gap = w.r + 4;
    const spots: { box: Box; label: Omit<Label, 'id' | 'text'> }[] = (w.middle
      ? [{ x: w.at.x - width / 2, y: w.at.y - line / 2, anchor: 'middle' as const, tx: w.at.x }]
      : [
          { x: w.at.x + gap, y: w.at.y - line / 2, anchor: 'start' as const, tx: w.at.x + gap },
          { x: w.at.x - gap - width, y: w.at.y - line / 2, anchor: 'end' as const, tx: w.at.x - gap },
          { x: w.at.x - width / 2, y: w.at.y - gap - line + 2, anchor: 'middle' as const, tx: w.at.x },
          { x: w.at.x - width / 2, y: w.at.y + gap - 2, anchor: 'middle' as const, tx: w.at.x }
        ]
    ).map((s) => ({ box: { x: s.x, y: s.y, w: width, h: line }, label: { x: s.tx, y: s.y + line * 0.76, anchor: s.anchor } }));
    const free = (s: (typeof spots)[number], i: number) => inside(s.box) && !taken.some((t) => t !== taken[i] && hits(s.box, t));
    const own = wanted.filter((x) => !x.middle).indexOf(w);
    const pick = spots.find((s) => free(s, own)) ?? (w.must ? spots.find((s) => inside(s.box)) ?? spots[w.at.x > f.cx ? 1 : 0] : undefined);
    if (!pick) continue;
    taken.push(pick.box);
    out.push({ id: w.id, text: w.text, ...pick.label });
  }
  return out;
};

/** The nearest mark to a tap, within reach of a finger. */
export const nearest = (marks: readonly { id: string; at: Point; r: number }[], p: Point, reach: number): string | null => {
  let best: { id: string; d: number } | null = null;
  for (const m of marks) {
    const d = Math.hypot(m.at.x - p.x, m.at.y - p.y) - m.r;
    if (d <= reach && (!best || d < best.d)) best = { id: m.id, d };
  }
  return best?.id ?? null;
};

/** Eight steps of turning around, from where the person faces. */
export const stepAround = (facing: number, by: 1 | -1): number => wrap360((Math.round(facing / 45) + by) * 45);

/** How much dusk and day lie over the night's own colour for a height of the Sun. */
export const lightOf = (sun: number): { dusk: number; day: number } => {
  const k = (n: number): number => Math.min(1, Math.max(0, n));
  return { dusk: k((sun + 18) / 15) ** 1.6, day: k((sun + 5) / 8) };
};

const RAD = Math.PI / 180;
/** The middle of the Milky Way as places among the stars of the year 2000, from its own pole (IAU 1958, for J2000). */
export const MILKY_WAY: readonly { ra: number; dec: number }[] = Array.from({ length: 73 }, (_, i) => {
  const l = (i * 5 - 122.93192) * RAD;
  const [pole, poleRa] = [27.12825 * RAD, 192.85948];
  const dec = Math.asin(Math.cos(pole) * Math.cos(l));
  return { ra: wrap360(poleRa + Math.atan2(-Math.sin(l), -Math.sin(pole) * Math.cos(l)) / RAD), dec: dec / RAD };
});
export const milkyWay = (f: Frame, band: readonly { ra: number; dec: number }[], place: SkyPlace, at: number): string => {
  const sidereal = siderealAt(at, place.lng);
  return pathOf(f, band.map((p) => spotOf(p.ra, p.dec, sidereal, place.lat)));
};
