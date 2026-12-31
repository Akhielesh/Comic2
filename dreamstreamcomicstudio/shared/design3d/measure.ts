// What really touches what. The boxes around two parts can overlap while the parts are far apart (a fin beside a
// swept wing), and two parts can touch each other while both hang in the air. So contact is measured from the true
// shapes, and the design is read as a graph: whatever is not joined, part by part, to the main body is floating.
//
// Each shape is known in two ways: points spread over its surface, and a signed distance (negative inside). Two
// parts are as far apart as the nearest of one's points to the other's shape, tried both ways round. It is an
// estimate good to about a millimetre on a hand-sized thing, which is what "do these touch" needs.

import type { DesignPart, Vec3 } from './spec.js';
import { loftRings, outlineOf, pipeHalf, pipeSteps, superRing, wingHalves, type LoftRing, type PipeStep, type WingStation } from './shapes.js';
import { localBounds, transformPoint, type Bounds, type Mat4, type SolvedDesign } from './solve.js';

type P2 = [number, number];

/** Distance to a closed outline in the plane, negative inside. */
export const outlineDistance = (pts: P2[], x: number, y: number): number => {
  let d = Infinity;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[j];
    const ex = bx - ax;
    const ey = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
    d = Math.min(d, Math.hypot(x - ax - ex * t, y - ay - ey * t));
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside ? -d : d;
};

/** A flat distance and a distance along the third axis, as one (an outline given thickness). */
const slab = (flat: number, along: number): number => Math.min(Math.max(flat, along), 0) + Math.hypot(Math.max(flat, 0), Math.max(along, 0));

const loftAt = (rings: LoftRing[], z: number): P2[] => {
  const last = rings.length - 1;
  if (z <= rings[0].z) return rings[0].points;
  if (z >= rings[last].z) return rings[last].points;
  let i = 1;
  while (rings[i].z < z) i += 1;
  const [a, b] = [rings[i - 1], rings[i]];
  const t = (z - a.z) / (b.z - a.z || 1);
  return a.points.map((p, k) => [p[0] + (b.points[k][0] - p[0]) * t, p[1] + (b.points[k][1] - p[1]) * t]);
};

const wingAt = (half: WingStation[], x: number): Vec3[] => {
  const dir = Math.sign(half[half.length - 1].x) || 1;
  const out = x * dir;
  const at = half.map((s) => s.x * dir);
  if (out <= at[0]) return half[0].points;
  if (out >= at[at.length - 1]) return half[half.length - 1].points;
  let i = 1;
  while (at[i] < out) i += 1;
  const t = (out - at[i - 1]) / (at[i] - at[i - 1] || 1);
  return half[i - 1].points.map((p, k) => [0, p[1] + (half[i].points[k][1] - p[1]) * t, p[2] + (half[i].points[k][2] - p[2]) * t]);
};

/** The signed distance to a part's shape, in its own axes. */
const distanceTo = (p: DesignPart): ((q: Vec3) => number) => {
  const r = p.radius ?? 0;
  const h = (p.height ?? 0) / 2;
  switch (p.kind) {
    case 'box': {
      const s = p.size ?? [0, 0, 0];
      return (q) => {
        const d = [Math.abs(q[0]) - s[0] / 2, Math.abs(q[1]) - s[1] / 2, Math.abs(q[2]) - s[2] / 2];
        return Math.min(Math.max(...d), 0) + Math.hypot(Math.max(d[0], 0), Math.max(d[1], 0), Math.max(d[2], 0));
      };
    }
    case 'sphere':
      return (q) => Math.hypot(...q) - r;
    case 'cylinder':
    case 'cone': {
      const top = p.kind === 'cone' ? 0 : (p.radiusTop ?? r);
      const side: P2[] = [[0, -h], [r, -h], [top, h], [0, h]];
      const closed: P2[] = [...side, [-top, h], [-r, -h]];
      return (q) => outlineDistance(closed, Math.hypot(q[0], q[1]), q[2]);
    }
    case 'capsule':
      return (q) => Math.hypot(q[0], q[1], q[2] - Math.max(-(h - r), Math.min(h - r, q[2]))) - r;
    case 'tube': {
      const mid = (r + (p.innerRadius ?? 0)) / 2;
      const half = (r - (p.innerRadius ?? 0)) / 2;
      return (q) => slab(Math.abs(Math.hypot(q[0], q[1]) - mid) - half, Math.abs(q[2]) - h);
    }
    case 'torus':
      return (q) => Math.hypot(Math.hypot(q[0], q[1]) - r, q[2]) - (p.tubeRadius ?? 0);
    case 'extrude': {
      const outline = outlineOf(p);
      const holes = p.holes ?? [];
      return (q) => {
        let flat = outlineDistance(outline, q[0], q[1]);
        for (const o of holes) flat = Math.max(flat, o.d ? o.d / 2 - Math.hypot(q[0] - o.x, q[1] - o.y) : Math.min((o.w ?? 0) / 2 - Math.abs(q[0] - o.x), (o.h ?? 0) / 2 - Math.abs(q[1] - o.y)));
        return slab(flat, Math.abs(q[2]) - h);
      };
    }
    case 'lathe': {
      const outline = outlineOf(p);
      return (q) => outlineDistance(outline, Math.hypot(q[0], q[1]), q[2]);
    }
    case 'loft': {
      const rings = loftRings(p, 24, 4);
      if (!rings.length) return () => Infinity;
      const lo = rings[0].z;
      const hi = rings[rings.length - 1].z;
      return (q) => slab(outlineDistance(loftAt(rings, q[2]), q[0], q[1]), Math.max(lo - q[2], q[2] - hi));
    }
    case 'wing': {
      const halves = wingHalves(p, 8);
      return (q) => {
        let best = Infinity;
        for (const half of halves) {
          const dir = Math.sign(half[half.length - 1].x) || 1;
          const out = q[0] * dir;
          const beyond = Math.max(half[0].x * dir - out, out - half[half.length - 1].x * dir);
          best = Math.min(best, slab(outlineDistance(wingAt(half, q[0]).map(([, y, z]) => [y, z] as P2), q[1], q[2]), beyond));
        }
        return best;
      };
    }
    case 'pipe': {
      const steps = pipeSteps(p, (p.path?.length ?? 0) > 20 ? 0.4 : 0.6);
      const [w, d] = pipeHalf(p);
      const flat = p.section ? superRing(2, 2, p.power ?? 6, 0, 0, 24) : null;
      return (q) => {
        let best = Infinity;
        for (let i = 1; i < steps.length; i += 1) {
          const a = steps[i - 1];
          const b = steps[i];
          const e: Vec3 = [b.at[0] - a.at[0], b.at[1] - a.at[1], b.at[2] - a.at[2]];
          const v: Vec3 = [q[0] - a.at[0], q[1] - a.at[1], q[2] - a.at[2]];
          const t = Math.max(0, Math.min(1, (v[0] * e[0] + v[1] * e[1] + v[2] * e[2]) / (e[0] ** 2 + e[1] ** 2 + e[2] ** 2 || 1)));
          const off: Vec3 = [v[0] - e[0] * t, v[1] - e[1] * t, v[2] - e[2] * t];
          const k = a.scale + (b.scale - a.scale) * t;
          const far = Math.hypot(...off);
          if (!flat) {
            // Its ends are cut square. Between two runs the bar is round about the joint.
            const run = Math.hypot(...e) || 1;
            const past = ((v[0] * e[0] + v[1] * e[1] + v[2] * e[2]) / run) - (t < 0.5 ? 0 : run);
            const open = (i === 1 && t === 0) || (i === steps.length - 1 && t === 1);
            best = Math.min(best, open ? slab(Math.sqrt(Math.max(0, far * far - past * past)) - w * k, Math.abs(past)) : far - w * k);
          }
          else if (far - Math.hypot(w, d) * k < best) {
            const s = off[0] * a.side[0] + off[1] * a.side[1] + off[2] * a.side[2];
            const u = off[0] * a.up[0] + off[1] * a.up[1] + off[2] * a.up[2];
            const along = Math.sqrt(Math.max(0, far * far - s * s - u * u));
            best = Math.min(best, slab(outlineDistance(flat.map(([x, y]) => [x * w * k, y * d * k] as P2), s, u), along - 1e-3));
          }
        }
        return best;
      };
    }
    default:
      return () => Infinity;
  }
};

const around = (r: number, z: number, n: number): Vec3[] => Array.from({ length: n }, (_, i) => [r * Math.cos((i / n) * Math.PI * 2), r * Math.sin((i / n) * Math.PI * 2), z] as Vec3);

/** Points along a closed line, no farther apart than `step` (and never more than `most`). */
const spaced = (pts: P2[], step: number, most: number): P2[] => {
  const out: P2[] = [];
  let total = 0;
  for (let i = 0; i < pts.length; i += 1) total += Math.hypot(pts[(i + 1) % pts.length][0] - pts[i][0], pts[(i + 1) % pts.length][1] - pts[i][1]);
  const gap = Math.max(step, total / most);
  for (let i = 0; i < pts.length; i += 1) {
    const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
    const n = Math.max(1, Math.min(12, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / gap)));
    for (let k = 0; k < n; k += 1) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out.length > most * 2 ? out.filter((_, i) => i % Math.ceil(out.length / most) === 0) : out;
};

/** Points spread over a part's surface, in its own axes. */
export const surfacePoints = (p: DesignPart): Vec3[] => {
  const r = p.radius ?? 0;
  const h = (p.height ?? 0) / 2;
  switch (p.kind) {
    case 'box': {
      const [x, y, z] = (p.size ?? [0, 0, 0]).map((v) => v / 2);
      const out: Vec3[] = [];
      const steps = [-1, -0.5, 0, 0.5, 1];
      for (const a of steps) for (const b of steps) out.push([a * x, b * y, z], [a * x, b * y, -z], [a * x, y, b * z], [a * x, -y, b * z], [x, a * y, b * z], [-x, a * y, b * z]);
      return out;
    }
    case 'sphere':
      return [-0.92, -0.7, -0.38, 0, 0.38, 0.7, 0.92].flatMap((s) => around(r * Math.sqrt(1 - s * s), r * s, 12)).concat([[0, 0, r], [0, 0, -r]]);
    case 'cylinder':
    case 'cone': {
      const top = p.kind === 'cone' ? 0 : (p.radiusTop ?? r);
      const out: Vec3[] = [[0, 0, h], [0, 0, -h]];
      for (const t of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]) out.push(...around(r + ((top - r) * (t + 1)) / 2, h * t, 16));
      for (const t of [0.33, 0.67]) out.push(...around(r * t, -h, 12), ...around(top * t, h, 12));
      return out;
    }
    case 'capsule': {
      const s = h - r;
      return [-1, -0.5, 0, 0.5, 1].flatMap((t) => around(r, s * t, 14)).concat(around(r * 0.7, s + r * 0.71, 10), around(r * 0.7, -s - r * 0.71, 10), [[0, 0, h], [0, 0, -h]]);
    }
    case 'tube':
      return [-1, -0.5, 0, 0.5, 1].flatMap((t) => [...around(r, h * t, 18), ...around(p.innerRadius ?? 0, h * t, 18)]);
    case 'torus': {
      const t = p.tubeRadius ?? 0;
      return Array.from({ length: 8 }, (_, i) => (i / 8) * Math.PI * 2).flatMap((a) => around(r + t * Math.cos(a), t * Math.sin(a), 24));
    }
    case 'extrude': {
      const edge = [outlineOf(p), ...(p.holes ?? []).map((o): P2[] => (o.d ? superRing(o.d, o.d, 2, o.x, o.y, 10) : superRing(o.w ?? 0, o.h ?? 0, 8, o.x, o.y, 8)))];
      const b = localBounds(p);
      const wide = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]);
      const out: Vec3[] = edge.flatMap((pts) => spaced(pts, wide / 24, 72)).flatMap(([x, y]) => [[x, y, -h], [x, y, 0], [x, y, h]] as Vec3[]);
      // The faces: a grid of points that fall on the plate.
      const on = distanceTo(p);
      for (let i = 1; i < 8; i += 1) {
        for (let j = 1; j < 8; j += 1) {
          const x = b.min[0] + ((b.max[0] - b.min[0]) * i) / 8;
          const y = b.min[1] + ((b.max[1] - b.min[1]) * j) / 8;
          if (on([x, y, 0]) <= 0) out.push([x, y, h], [x, y, -h]);
        }
      }
      return out;
    }
    case 'lathe': {
      const pts = outlineOf(p);
      return spaced(pts, Math.max(...pts.map(([a]) => a)) / 8, 28).flatMap(([a, z]) => (a < 1e-6 ? [[0, 0, z] as Vec3] : around(a, z, 16)));
    }
    case 'loft': {
      const rings = loftRings(p, 20, 3);
      const out = rings.flatMap((g) => g.points.map(([x, y]) => [x, y, g.z] as Vec3));
      for (const g of [rings[0], rings[rings.length - 1]]) if (g) out.push(...g.points.map(([x, y]) => [x * 0.5, y * 0.5, g.z] as Vec3));
      return out;
    }
    case 'wing':
      return wingHalves(p, 6).flatMap((half) => {
        const out: Vec3[] = [];
        for (let i = 1; i < half.length; i += 1) {
          const per = Math.max(1, Math.round(8 / (half.length - 1)));
          for (let k = i === 1 ? 0 : 1; k <= per; k += 1) half[i - 1].points.forEach((a, n) => out.push([0, 1, 2].map((c) => a[c] + ((half[i].points[n][c] - a[c]) * k) / per) as Vec3));
        }
        return out;
      });
    case 'pipe': {
      const steps = pipeSteps(p, (p.path?.length ?? 0) > 20 ? 0.4 : 0.6);
      const [w, d] = pipeHalf(p);
      const flat = superRing(2, 2, p.section ? (p.power ?? 6) : 2, 0, 0, 8);
      const out: Vec3[] = [];
      const put = (s: PipeStep) => {
        out.push(s.at);
        for (const [x, y] of flat) out.push([0, 1, 2].map((c) => s.at[c] + (s.side[c] * x * w + s.up[c] * y * d) * s.scale) as Vec3);
      };
      let left = 0;
      const long = steps.reduce((sum, s, i) => (i ? sum + Math.hypot(s.at[0] - steps[i - 1].at[0], s.at[1] - steps[i - 1].at[1], s.at[2] - steps[i - 1].at[2]) : 0), 0);
      const gap = Math.max(Math.min(w, d) * 1.5, long / 36);
      for (let i = 1; i < steps.length; i += 1) {
        const [a, b] = [steps[i - 1], steps[i]];
        const run = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1], b.at[2] - a.at[2]);
        for (; left < run; left += gap) put({ ...a, at: [0, 1, 2].map((c) => a.at[c] + ((b.at[c] - a.at[c]) * left) / run) as Vec3 });
        left -= run;
      }
      if (steps.length) put(steps[steps.length - 1]);
      return out;
    }
    default:
      return [];
  }
};

/** The inverse of a placement (turns, moves and mirrors: no stretching). */
export const inverse = (m: Mat4): Mat4 => {
  const o = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1];
  for (let r = 0; r < 3; r += 1) o[12 + r] = -(o[r] * m[12] + o[4 + r] * m[13] + o[8 + r] * m[14]);
  return o;
};

const near = (a: Bounds, b: Bounds, tol: number): boolean => a.min[0] <= b.max[0] + tol && a.max[0] >= b.min[0] - tol && a.min[1] <= b.max[1] + tol && a.max[1] >= b.min[1] - tol && a.min[2] <= b.max[2] + tol && a.max[2] >= b.min[2] - tol;
const boxGap = (a: Bounds, b: Bounds): number => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a.min[k] - b.max[k], b.min[k] - a.max[k])));

/** How far a point is from a box; nothing in the box is nearer. */
const boxTo = (b: Bounds, q: Vec3): number => Math.hypot(Math.max(0, b.min[0] - q[0], q[0] - b.max[0]), Math.max(0, b.min[1] - q[1], q[1] - b.max[1]), Math.max(0, b.min[2] - q[2], q[2] - b.max[2]));

/**
 * The measuring one design may cost. The server does this for everyone, so a design at the edge of the limits must not
 * hold it up: past `most` the boxes round the shapes are trusted instead, which never accuses a part wrongly. Counted
 * in work and not in time, so a design always gets the same answer.
 */
export interface Meter {
  spent: number;
  most: number;
}

export const newMeter = (most = 4_000_000): Meter => ({ spent: 0, most });
const spentOut = (s: Solid): boolean => s.meter.spent > s.meter.most;

/** What one measurement of a shape costs, against a box. */
const costOf = (p: DesignPart): number => {
  if (p.kind === 'pipe') return 1 + (p.path?.length ?? 0) * (p.smooth ? 2 : 0.7);
  if (p.kind === 'extrude' || p.kind === 'lathe') return 1 + (p.profile?.length ?? 0) * (p.smooth ? 1.5 : 0.3) + (p.holes?.length ?? 0) * 0.5;
  if (p.kind === 'loft') return 4 + (p.sections?.length ?? 0);
  if (p.kind === 'wing') return 6 + (p.stations?.length ?? 0);
  return 1;
};

/** One placed copy, with what is needed to measure it. */
export interface Solid {
  part: DesignPart;
  copy: number;
  bounds: Bounds;
  /** Its surface, in the design's axes. */
  points: Vec3[];
  /** Signed distance from a point in the design's axes. */
  distance: (q: Vec3) => number;
  meter: Meter;
}

export const solidsOf = (solved: SolvedDesign, meter: Meter = newMeter()): Solid[] =>
  solved.parts.flatMap((sp) => {
    const cost = costOf(sp.part);
    const own = surfacePoints(sp.part);
    const toShape = distanceTo(sp.part);
    return sp.instances.map((inst, copy) => {
      const back = inverse(inst.matrix);
      return { part: sp.part, copy, bounds: inst.bounds, points: own.map((q) => transformPoint(inst.matrix, q)), meter, distance: (q: Vec3) => {
        meter.spent += cost;
        return toShape(transformPoint(back, q));
      } };
    });
  });

export interface Gap {
  /** mm between the two; zero or less when they touch or overlap. */
  distance: number;
  /** Moving the first by this brings it onto the second. */
  move: Vec3;
}

/** How far one solid is from another, and which way. Only a gap under `under` is looked for: Infinity when there is none. */
export const gapBetween = (a: Solid, b: Solid, under = Infinity): Gap => {
  let best: { d: number; at: Vec3; of: Solid; sign: 1 | -1 } | null = null;
  for (const [from, to, sign] of [[a, b, 1], [b, a, -1]] as [Solid, Solid, 1 | -1][]) {
    for (const q of from.points) {
      if (boxTo(to.bounds, q) >= (best?.d ?? under)) continue;
      const d = to.distance(q);
      if (!best || d < best.d) best = { d, at: q, of: to, sign };
    }
  }
  if (!best) return { distance: Infinity, move: [0, 0, 0] };
  if (best.d <= 0) return { distance: best.d, move: [0, 0, 0] };
  // Straight down the distance to the surface: the way back is against its slope.
  const e = Math.max(1e-3, best.d * 1e-3);
  const slope = [0, 1, 2].map((k) => {
    const hi = [...best!.at] as Vec3;
    const lo = [...best!.at] as Vec3;
    hi[k] += e;
    lo[k] -= e;
    return (best!.of.distance(hi) - best!.of.distance(lo)) / (2 * e);
  });
  const n = Math.hypot(...slope) || 1;
  return { distance: best.d, move: slope.map((v) => (-v / n) * best!.d * best!.sign) as Vec3 };
};

export const holds = (b: Bounds, q: Vec3, tol: number): boolean => q[0] >= b.min[0] - tol && q[0] <= b.max[0] + tol && q[1] >= b.min[1] - tol && q[1] <= b.max[1] + tol && q[2] >= b.min[2] - tol && q[2] <= b.max[2] + tol;

/** Whether two solids come within `tol` of each other. Only points inside the other's box are worth measuring. */
export const touches = (a: Solid, b: Solid, tol: number, every = 1): boolean => {
  if (spentOut(a)) return true;
  for (let i = 0; i < a.points.length; i += every) if (holds(b.bounds, a.points[i], tol) && b.distance(a.points[i]) <= tol) return true;
  for (let i = 0; i < b.points.length; i += every) if (holds(a.bounds, b.points[i], tol) && a.distance(b.points[i]) <= tol) return true;
  return false;
};

/** The largest gap, in mm, that still counts as touching: more on a big thing, where nobody places to the hundredth. */
export const touchTolerance = (solved: Pick<SolvedDesign, 'size'>): number => Math.max(0.4, Math.min(6, Math.max(...solved.size) * 0.003));

export interface Cluster {
  solids: Solid[];
  volume: number;
}

const boxVolume = (b: Bounds): number => Math.max(1e-6, (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2]));

/** The design as groups of parts that are joined to each other, the main body first. */
export const clustersOf = (solids: Solid[], tol: number): Cluster[] => {
  const root = solids.map((_, i) => i);
  const find = (i: number): number => {
    let k = i;
    while (root[k] !== k) k = root[k] = root[root[k]];
    return k;
  };
  // Swept along X, so that only boxes near each other are ever paired. Most parts that touch touch broadly: a few points
  // of each find those at once, and a pair already joined through others is never kept: a big design joins up quickly.
  const sweep = solids.map((_, i) => i).sort((i, j) => solids[i].bounds.min[0] - solids[j].bounds.min[0]);
  const pairs: [number, number, number][] = [];
  let looked = 0;
  sweep.forEach((i, at) => {
    for (let k = at + 1; k < sweep.length; k += 1) {
      const j = sweep[k];
      if (solids[j].bounds.min[0] > solids[i].bounds.max[0] + tol) break;
      looked += 1;
      if (find(i) === find(j) || !near(solids[i].bounds, solids[j].bounds, tol)) continue;
      if (touches(solids[i], solids[j], tol, 13)) root[find(i)] = find(j);
      else pairs.push([i, j, boxVolume(solids[i].bounds) + boxVolume(solids[j].bounds)]);
    }
  });
  // Looking at pairs of boxes is work too.
  if (solids.length) solids[0].meter.spent += looked / 4;
  // Only pairs still apart are measured in full, the smallest first.
  pairs.sort((a, b) => a[2] - b[2]);
  for (const every of [3, 1]) for (const [i, j] of pairs) if (find(i) !== find(j) && touches(solids[i], solids[j], tol, every)) root[find(i)] = find(j);
  const groups = new Map<number, Solid[]>();
  solids.forEach((s, i) => {
    const list = groups.get(find(i));
    if (list) list.push(s);
    else groups.set(find(i), [s]);
  });
  return [...groups.values()].map((list) => ({ solids: list, volume: list.reduce((sum, s) => sum + boxVolume(s.bounds), 0) })).sort((a, b) => b.volume - a.volume);
};

/** The nearest two solids of two groups, and how to close the gap between them. */
export const nearestOf = (group: Solid[], others: Solid[]): { from: Solid; to: Solid; gap: Gap } | null => {
  let best: { from: Solid; to: Solid; gap: Gap } | null = null;
  const pairs = group.flatMap((a) => others.map((b) => ({ a, b, box: boxGap(a.bounds, b.bounds) }))).sort((x, y) => x.box - y.box);
  for (const { a, b, box } of pairs) {
    // The boxes are never farther apart than the shapes in them, so once they are farther than the best, it is found.
    if (best && (box >= best.gap.distance || spentOut(a))) break;
    const gap = gapBetween(a, b, best?.gap.distance);
    if (!best || gap.distance < best.gap.distance) best = { from: a, to: b, gap };
  }
  return best;
};

/** The share of a solid's surface that lies inside another by more than `skin` mm. */
export const buriedShare = (a: Solid, b: Solid, skin = 0.2): number => (a.points.length ? a.points.filter((q) => b.distance(q) < -skin).length / a.points.length : 0);
