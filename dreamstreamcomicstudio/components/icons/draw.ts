// Drawing helpers for the icon set. Everything here returns plain path data on the 24 unit grid, so an icon is only
// ever a string: the component, the copy button, the map pins and the tests all read the same thing.
//
// No React and no DOM in this file: the server and the build scripts can use it too.

/** One absolute drawing step. Curves are cubic by the time they get here. */
export type Step = { c: 'M' | 'L'; p: [number, number] } | { c: 'C'; p: [number, number, number, number, number, number] } | { c: 'Z' };
type Point = [number, number];

const num = (v: number): string => {
  const r = Math.round(v * 100) / 100;
  return String(Object.is(r, -0) ? 0 : r);
};
/** Numbers as SVG likes them: a space only where the next number has no minus sign. */
const nums = (list: readonly number[]): string => list.map(num).reduce((s, v) => (s === '' || v.startsWith('-') ? s + v : `${s} ${v}`), '');

/** A circle. */
export const ring = (cx: number, cy: number, r: number): string => oval(cx, cy, r, r);
/** An ellipse. */
export const oval = (cx: number, cy: number, rx: number, ry: number): string =>
  `M${nums([cx - rx, cy])}a${nums([rx, ry, 0, 1, 0, 2 * rx, 0])}a${nums([rx, ry, 0, 1, 0, -2 * rx, 0])}z`;
/** A small solid mark: a wheel hub, an eye, a stop on a line. */
export const dot = (cx: number, cy: number, r = 1.1): string => ring(cx, cy, r);
/** A rounded box. The corner is 2 on the outside of an icon and 1 inside it. */
export const box = (x: number, y: number, w: number, h: number, r = 2): string =>
  `M${nums([x + r, y])}h${num(w - 2 * r)}a${nums([r, r, 0, 0, 1, r, r])}v${num(h - 2 * r)}a${nums([r, r, 0, 0, 1, -r, r])}h${num(2 * r - w)}a${nums([r, r, 0, 0, 1, -r, -r])}v${num(2 * r - h)}a${nums([r, r, 0, 0, 1, r, -r])}z`;

const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** An elliptical arc as cubic curves (the end-point form of the SVG arc, SVG 1.1 appendix F.6). */
const arcToCurves = (x1: number, y1: number, rx0: number, ry0: number, angle: number, large: boolean, sweep: boolean, x2: number, y2: number): Step[] => {
  if (rx0 === 0 || ry0 === 0) return [{ c: 'L', p: [x2, y2] }];
  if (x1 === x2 && y1 === y2) return [];
  const phi = (angle * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const px = cos * dx + sin * dy;
  const py = -sin * dx + cos * dy;
  let rx = Math.abs(rx0);
  let ry = Math.abs(ry0);
  const grow = (px * px) / (rx * rx) + (py * py) / (ry * ry);
  if (grow > 1) {
    rx *= Math.sqrt(grow);
    ry *= Math.sqrt(grow);
  }
  const under = rx * rx * py * py + ry * ry * px * px;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - under) / under));
  const cxp = (k * rx * py) / ry;
  const cyp = (-k * ry * px) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const start = Math.atan2((py - cyp) / ry, (px - cxp) / rx);
  let turn = Math.atan2((-py - cyp) / ry, (-px - cxp) / rx) - start;
  if (sweep && turn < 0) turn += 2 * Math.PI;
  if (!sweep && turn > 0) turn -= 2 * Math.PI;
  const parts = Math.max(1, Math.ceil(Math.abs(turn) / (Math.PI / 2) - 1e-9));
  const step = turn / parts;
  const h = (4 / 3) * Math.tan(step / 4);
  const at = (ux: number, uy: number): Point => [cos * rx * ux - sin * ry * uy + cx, sin * rx * ux + cos * ry * uy + cy];
  return Array.from({ length: parts }, (_, i): Step => {
    const a = start + i * step;
    const b = a + step;
    const [c1x, c1y] = at(Math.cos(a) - h * Math.sin(a), Math.sin(a) + h * Math.cos(a));
    const [c2x, c2y] = at(Math.cos(b) + h * Math.sin(b), Math.sin(b) - h * Math.cos(b));
    const [ex, ey] = i === parts - 1 ? [x2, y2] : at(Math.cos(b), Math.sin(b));
    return { c: 'C', p: [c1x, c1y, c2x, c2y, ex, ey] };
  });
};

/** Path data as absolute lines and cubic curves. */
export const stepsOf = (path: string): Step[] => {
  const steps: Step[] = [];
  const tokens = path.match(/[a-z]|-?(?:\d+\.?\d*|\.\d+)/gi) ?? [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let last: Point | null = null; // the control point a smooth curve reflects
  let lastKind = '';
  let i = 0;
  let cmd = '';
  while (i < tokens.length) {
    if (/[a-z]/i.test(tokens[i])) cmd = tokens[i++];
    else if (cmd === 'M') cmd = 'L';
    else if (cmd === 'm') cmd = 'l';
    const up = cmd.toUpperCase();
    const count = ARGS[up];
    if (count === undefined) throw new Error(`Icon path: "${cmd}" is not a drawing step`);
    const v = tokens.slice(i, i + count).map(Number);
    if (v.length < count || v.some(Number.isNaN)) throw new Error(`Icon path: "${cmd}" is missing numbers in "${path}"`);
    i += count;
    const rel = cmd !== up;
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    if (up === 'Z') {
      steps.push({ c: 'Z' });
      x = sx;
      y = sy;
    } else if (up === 'M' || up === 'L' || up === 'H' || up === 'V') {
      x = up === 'V' ? x : v[0] + ox;
      y = up === 'H' ? y : (up === 'V' ? v[0] : v[1]) + oy;
      if (up === 'M') {
        sx = x;
        sy = y;
      }
      steps.push({ c: up === 'M' ? 'M' : 'L', p: [x, y] });
    } else if (up === 'A') {
      steps.push(...arcToCurves(x, y, v[0], v[1], v[2], v[3] === 1, v[4] === 1, v[5] + ox, v[6] + oy));
      x = v[5] + ox;
      y = v[6] + oy;
    } else {
      const abs = v.map((n, k) => n + (k % 2 ? oy : ox));
      const smooth = (kinds: string): Point => (last && kinds.includes(lastKind) ? [2 * x - last[0], 2 * y - last[1]] : [x, y]);
      let c1: Point;
      let c2: Point;
      let end: Point;
      if (up === 'C') [c1, c2, end] = [[abs[0], abs[1]], [abs[2], abs[3]], [abs[4], abs[5]]];
      else if (up === 'S') [c1, c2, end] = [smooth('CS'), [abs[0], abs[1]], [abs[2], abs[3]]];
      else {
        const q: Point = up === 'Q' ? [abs[0], abs[1]] : smooth('QT');
        end = up === 'Q' ? [abs[2], abs[3]] : [abs[0], abs[1]];
        c1 = [x + (2 / 3) * (q[0] - x), y + (2 / 3) * (q[1] - y)];
        c2 = [end[0] + (2 / 3) * (q[0] - end[0]), end[1] + (2 / 3) * (q[1] - end[1])];
        last = q;
      }
      if (up === 'C' || up === 'S') last = c2;
      steps.push({ c: 'C', p: [...c1, ...c2, ...end] });
      [x, y] = end;
    }
    lastKind = up;
    if (!'CSQT'.includes(up)) last = null;
  }
  return steps;
};

/** Steps back to path data. */
export const pathOf = (steps: readonly Step[]): string => steps.map((s) => (s.c === 'Z' ? 'z' : s.c + nums(s.p))).join('');

/** Where a drawing goes: turned (degrees, clockwise) and scaled about the middle of the grid, then moved. */
export interface Placement {
  x?: number;
  y?: number;
  scale?: number;
  turn?: number;
  /** Mirror left to right first. */
  flip?: boolean;
}

/** The same drawing somewhere else. Only the points move, so the line keeps its weight at any scale. */
export const place = (path: string, { x = 0, y = 0, scale = 1, turn = 0, flip = false }: Placement): string => {
  const a = (turn * Math.PI) / 180;
  const cos = Math.cos(a) * scale;
  const sin = Math.sin(a) * scale;
  const at = (px: number, py: number): Point => {
    const dx = (px - 12) * (flip ? -1 : 1);
    const dy = py - 12;
    return [12 + dx * cos - dy * sin + x, 12 + dx * sin + dy * cos + y];
  };
  return pathOf(
    stepsOf(path).map((s): Step => {
      if (s.c === 'Z') return s;
      const p: number[] = [];
      for (let i = 0; i < s.p.length; i += 2) p.push(...at(s.p[i], s.p[i + 1]));
      return { c: s.c, p } as Step;
    })
  );
};

const curveAt = (from: Point, p: readonly number[], t: number): Point => {
  const u = 1 - t;
  const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [w[0] * from[0] + w[1] * p[0] + w[2] * p[2] + w[3] * p[4], w[0] * from[1] + w[1] * p[1] + w[2] * p[3] + w[3] * p[5]];
};
/** The piece of a cubic between t0 and t1. */
const curvePart = (from: Point, p: readonly number[], t0: number, t1: number): { from: Point; p: [number, number, number, number, number, number] } => {
  const slope = (t: number): Point => {
    const u = 1 - t;
    const d = (k: 0 | 1) => 3 * u * u * (p[k] - from[k]) + 6 * u * t * (p[k + 2] - p[k]) + 3 * t * t * (p[k + 4] - p[k + 2]);
    return [d(0), d(1)];
  };
  const a = curveAt(from, p, t0);
  const b = curveAt(from, p, t1);
  const da = slope(t0);
  const db = slope(t1);
  const h = (t1 - t0) / 3;
  return { from: a, p: [a[0] + da[0] * h, a[1] + da[1] * h, b[0] - db[0] * h, b[1] - db[1] * h, b[0], b[1]] };
};

/** The line that says no: one stroke from top left to bottom right. */
export const SLASH = 'M4.2 4.2l15.6 15.6';
/** Clear space on each side of the slash, so it reads at 16 px. */
const SLASH_GAP = 2.3;
const underSlash = ([x, y]: Point): boolean => Math.abs(x - y) / Math.SQRT2 < SLASH_GAP && x + y > 5 && x + y < 43;

/** A line drawing with the part under the slash taken out. Draw SLASH over it. */
export const struck = (path: string): string => {
  const out: Step[] = [];
  let at: Point = [0, 0];
  let start: Point = [0, 0];
  let pen: Point | null = null;
  const draw = (from: Point, step: Step, to: Point) => {
    if (!pen || Math.hypot(pen[0] - from[0], pen[1] - from[1]) > 0.01) out.push({ c: 'M', p: from });
    out.push(step);
    pen = to;
  };
  for (const s of stepsOf(path)) {
    if (s.c === 'M') {
      at = start = s.p;
      pen = null;
      continue;
    }
    const from = at;
    const to: Point = s.c === 'Z' ? start : s.c === 'L' ? s.p : [s.p[4], s.p[5]];
    at = to;
    if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 0.01 && s.c !== 'C') continue;
    const p = s.c === 'C' ? s.p : null;
    const point = (t: number): Point => (p ? curveAt(from, p, t) : [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
    const N = 24;
    let open = underSlash(point(0)) ? null : 0;
    const keep = (t0: number, t1: number) => {
      if (t1 - t0 < 0.02) return;
      if (p) {
        const part = curvePart(from, p, t0, t1);
        draw(part.from, { c: 'C', p: part.p }, [part.p[4], part.p[5]]);
      } else {
        const end = point(t1);
        draw(point(t0), { c: 'L', p: end }, end);
      }
    };
    for (let i = 1; i <= N; i++) {
      const hidden = underSlash(point(i / N));
      if (hidden === (open === null)) continue;
      let lo = (i - 1) / N;
      let hi = i / N;
      for (let k = 0; k < 10; k++) {
        const mid = (lo + hi) / 2;
        if (underSlash(point(mid)) === hidden) hi = mid;
        else lo = mid;
      }
      if (hidden) {
        keep(open as number, lo);
        open = null;
      } else open = hi;
    }
    if (open !== null) keep(open, 1);
  }
  return pathOf(out)
    .split(/(?=M)/)
    .filter((part) => lengthOf(part) > CRUMB)
    .join('');
};

/** A scrap shorter than this, left between the slash and an edge, is noise at 16 px. */
const CRUMB = 2;
const lengthOf = (path: string): number => {
  let at: Point = [0, 0];
  let sum = 0;
  for (const s of stepsOf(path)) {
    if (s.c === 'Z') continue;
    const n = s.c === 'C' ? 8 : 1;
    let from = at;
    for (let i = 1; i <= n; i++) {
      const to = s.c === 'C' ? curveAt(at, s.p, i / n) : s.p;
      if (s.c !== 'M') sum += Math.hypot(to[0] - from[0], to[1] - from[1]);
      from = to;
    }
    at = from;
  }
  return sum;
};

/** The solid marks that stay clear of the slash (a dot under it is dropped whole, never cut). */
export const struckSolid = (path: string): string =>
  path
    .split(/(?=M)/)
    .filter((part) => {
      const b = boundsOf(part);
      return !underSlash([(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]);
    })
    .join('');

export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** How far a drawing reaches, measured on the line itself (add half the stroke for the ink). */
export const boundsOf = (path: string): Bounds => {
  const b: Bounds = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const add = ([x, y]: Point) => {
    b.x0 = Math.min(b.x0, x);
    b.x1 = Math.max(b.x1, x);
    b.y0 = Math.min(b.y0, y);
    b.y1 = Math.max(b.y1, y);
  };
  let at: Point = [0, 0];
  for (const s of stepsOf(path)) {
    if (s.c === 'Z') continue;
    if (s.c === 'C') {
      for (let i = 1; i <= 16; i++) add(curveAt(at, s.p, i / 16));
      at = [s.p[4], s.p[5]];
    } else {
      add(s.p);
      at = s.p;
    }
  }
  return b;
};
