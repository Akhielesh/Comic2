// The curved shapes of the design language, as plain numbers: a smooth outline through points, and a lofted
// body (a skin stretched over cross-sections). The solver measures these, the flat picture draws them and the
// 3D viewer builds its triangles from them, so all three always agree on what a curved part is.

import type { DesignLoftSection, DesignPart, DesignWingStation, Vec3 } from './spec.js';

const catmull = (p0: number, p1: number, p2: number, p3: number, t: number): number =>
  0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);

/** A curve through the points: closed (an outline) or open (a path). `per` is the steps between two points. */
export const smoothPoints = (pts: [number, number][], closed: boolean, per = 8): [number, number][] => {
  const n = pts.length;
  if (n < 3) return pts;
  const at = (i: number): [number, number] => (closed ? pts[((i % n) + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const out: [number, number][] = [];
  const spans = closed ? n : n - 1;
  for (let i = 0; i < spans; i += 1) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < per; k += 1) {
      const t = k / per;
      out.push([catmull(a[0], b[0], c[0], d[0], t), catmull(a[1], b[1], c[1], d[1], t)]);
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
};

/** The outline an extruded or turned part is made from: its points, rounded when the part asks for it. */
export const outlineOf = (p: Pick<DesignPart, 'kind' | 'profile' | 'smooth'>): [number, number][] => {
  const pts = p.profile ?? [];
  if (!p.smooth || pts.length < 3) return pts;
  const curve = smoothPoints(pts, true);
  // A turned shape cannot cross its own axis.
  return p.kind === 'lathe' ? curve.map(([r, z]) => [Math.max(0, r), z] as [number, number]) : curve;
};

export interface LoftRing {
  z: number;
  points: [number, number][];
}

/** One cross-section: a superellipse. Power 2 is an ellipse; higher is squarer. */
export const superRing = (width: number, depth: number, power: number, ox: number, oy: number, around: number): [number, number][] => {
  const e = 2 / Math.max(1, power);
  const out: [number, number][] = [];
  for (let i = 0; i < around; i += 1) {
    const a = (i / around) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    out.push([ox + (width / 2) * Math.sign(c) * Math.abs(c) ** e, oy + (depth / 2) * Math.sign(s) * Math.abs(s) ** e]);
  }
  return out;
};

/**
 * The rings of a lofted body, bottom to top. Between two written sections the width, depth, squareness and
 * offset change along a smooth curve (or a straight line when the part says `smooth: false`).
 */
export const loftRings = (p: Pick<DesignPart, 'sections' | 'smooth'>, around = 40, steps = 6): LoftRing[] => {
  const sections = [...(p.sections ?? [])].sort((a, b) => a.z - b.z);
  const n = sections.length;
  if (n < 2) return [];
  const value = (s: DesignLoftSection) => [s.size[0], s.size[1], s.power ?? 2, s.offset?.[0] ?? 0, s.offset?.[1] ?? 0];
  const at = (i: number) => value(sections[Math.max(0, Math.min(n - 1, i))]);
  const rings: LoftRing[] = [];
  const curved = p.smooth !== false && n > 2;
  for (let i = 0; i < n - 1; i += 1) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const count = curved ? steps : 1;
    for (let k = 0; k < count; k += 1) {
      const t = k / count;
      const mix = (j: number) => (curved ? catmull(a[j], b[j], c[j], d[j], t) : b[j] + (c[j] - b[j]) * t);
      rings.push({
        z: sections[i].z + (sections[i + 1].z - sections[i].z) * t,
        points: superRing(Math.max(0, mix(0)), Math.max(0, mix(1)), Math.max(1, mix(2)), mix(3), mix(4), around)
      });
    }
  }
  const last = at(n - 1);
  rings.push({ z: sections[n - 1].z, points: superRing(last[0], last[1], last[2], last[3], last[4], around) });
  return rings;
};

export interface WingStation {
  /** How far out along the span this section sits. */
  x: number;
  chord: number;
  /** The closed airfoil outline here, in the part's own axes: over the top from the leading edge, back underneath. */
  points: Vec3[];
}

const RAD = Math.PI / 180;

/** A four-digit NACA section at `u` along the chord (0 front, 1 back): the heights of its top and bottom. */
const airfoil = (u: number, thickness: number, camber: number): { top: number; bottom: number } => {
  const half = 5 * thickness * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
  const p = 0.4;
  const line = camber <= 0 ? 0 : u < p ? (camber / (p * p)) * (2 * p * u - u * u) : (camber / ((1 - p) * (1 - p))) * (1 - 2 * p + 2 * p * u - u * u);
  return { top: line + half, bottom: line - half };
};

const wingShape = (p: DesignPart) => {
  const span = p.span ?? 0;
  const root = p.rootChord ?? 0;
  const side = p.side ?? 'both';
  return { root, tip: p.tipChord ?? root, side, half: side === 'both' ? span / 2 : span, sweep: Math.tan((p.sweep ?? 0) * RAD), dihedral: Math.tan((p.dihedral ?? 0) * RAD) };
};

const panel = (p: DesignPart): { side: 'both' | 'right' | 'left'; half: number } => {
  const side = p.side ?? 'both';
  return { side, half: side === 'both' ? (p.span ?? 0) / 2 : (p.span ?? 0) };
};

/** The written sections with the ones between them, on a smooth curve through chord, set-back, rise, twist and depth. */
const wingCurve = (p: DesignPart, stations: DesignWingStation[], fine = 5): Required<DesignWingStation>[] => {
  // `smooth: false` joins the sections with straight edges: a cranked wing, a notch for a control surface.
  const straight = p.smooth === false;
  const per = straight ? 1 : fine;
  const base = p.thickness ?? 0.1;
  const all = stations.map((s) => [s.at, s.chord, s.back ?? 0, s.up ?? 0, s.twist ?? 0, s.thickness ?? base]);
  const pick = (i: number) => all[Math.max(0, Math.min(all.length - 1, i))];
  const out: number[][] = [];
  for (let i = 0; i < all.length - 1; i += 1) {
    for (let k = 0; k < per; k += 1) {
      const t = k / per;
      out.push(all[i].map((v, j) => (j === 0 || straight || all.length < 3 ? v + (all[i + 1][j] - v) * t : catmull(pick(i - 1)[j], v, all[i + 1][j], pick(i + 2)[j], t))));
    }
  }
  out.push(all[all.length - 1]);
  return out.map(([at, chord, back, up, twist, thickness]) => ({ at, chord: Math.max(0, chord), back, up, twist, thickness: Math.max(0.02, thickness) }));
};

/** A wing or blade written section by section. Each section turns about a point a third of the way along its chord. */
const stationHalves = (p: DesignPart, stations: DesignWingStation[], perSurface: number): WingStation[][] => {
  const { side, half } = panel(p);
  const curve = wingCurve(p, stations);
  const root = curve[0].chord;
  const camber = p.camber ?? 0.02;
  const build = (sign: 1 | -1): WingStation[] =>
    curve.map((s) => {
      const x = s.at * half;
      const cos = Math.cos(s.twist * RAD);
      const sin = Math.sin(s.twist * RAD);
      const hinge = 0.35 * s.chord;
      const at = (u: number, h: number): Vec3 => {
        const dy = u * s.chord - hinge;
        const dz = h * s.chord;
        return [sign * x, -root / 2 + s.back + hinge + dy * cos + dz * sin, s.up - dy * sin + dz * cos];
      };
      const points: Vec3[] = [];
      for (let k = 0; k <= perSurface; k += 1) {
        const u = 0.5 * (1 - Math.cos((Math.PI * k) / perSurface));
        points.push(at(u, airfoil(u, s.thickness, camber).top));
      }
      for (let k = perSurface - 1; k >= 1; k -= 1) {
        const u = 0.5 * (1 - Math.cos((Math.PI * k) / perSurface));
        points.push(at(u, airfoil(u, s.thickness, camber).bottom));
      }
      return { x: sign * x, chord: s.chord, points };
    });
  return side === 'both' ? [build(1), build(-1)] : [build(side === 'left' ? -1 : 1)];
};

/**
 * A wing as sections from root to tip, one list per drawn half. The root's chord is centred on the part's origin;
 * sweep moves outer sections back, dihedral lifts them, twist turns them about their leading edge.
 */
export const wingHalves = (p: DesignPart, perSurface = 12): WingStation[][] => {
  if (p.stations?.length) return stationHalves(p, p.stations, perSurface);
  const { root, tip, side, half, sweep, dihedral } = wingShape(p);
  const thickness = p.thickness ?? 0.1;
  const camber = p.camber ?? 0.02;
  const twist = (p.twist ?? 0) * RAD;
  const count = p.twist ? 5 : 2;
  const build = (sign: 1 | -1): WingStation[] =>
    Array.from({ length: count }, (_, i) => {
      const s = i / (count - 1);
      const x = s * half;
      const chord = root + (tip - root) * s;
      const y0 = -root / 2 + x * sweep;
      const z0 = x * dihedral;
      const cos = Math.cos(twist * s);
      const sin = Math.sin(twist * s);
      const at = (u: number, h: number): Vec3 => {
        const dy = u * chord;
        const dz = h * chord;
        return [sign * x, y0 + dy * cos + dz * sin, z0 - dy * sin + dz * cos];
      };
      const points: Vec3[] = [];
      for (let k = 0; k <= perSurface; k += 1) {
        const u = 0.5 * (1 - Math.cos((Math.PI * k) / perSurface));
        points.push(at(u, airfoil(u, thickness, camber).top));
      }
      for (let k = perSurface - 1; k >= 1; k -= 1) {
        const u = 0.5 * (1 - Math.cos((Math.PI * k) / perSurface));
        points.push(at(u, airfoil(u, thickness, camber).bottom));
      }
      return { x: sign * x, chord, points };
    });
  return side === 'both' ? [build(1), build(-1)] : [build(side === 'left' ? -1 : 1)];
};

export interface WingPlanform {
  /** mm², every drawn half. */
  area: number;
  /** Tip to tip, or one panel's length. */
  span: number;
  /** The mean aerodynamic chord. */
  mac: number;
  /** Where its lift acts: a quarter of the way back along the mean chord, in the part's own axes. */
  center: Vec3;
}

export const wingPlanform = (p: DesignPart): WingPlanform => {
  if (p.stations?.length) {
    const { side, half } = panel(p);
    const curve = wingCurve(p, p.stations);
    let area = 0;
    let square = 0;
    const lift: Vec3 = [0, 0, 0];
    for (let i = 1; i < curve.length; i += 1) {
      const [a, b] = [curve[i - 1], curve[i]];
      const dx = (b.at - a.at) * half;
      const chord = (a.chord + b.chord) / 2;
      area += chord * dx;
      square += chord * chord * dx;
      lift[0] += ((a.at + b.at) / 2) * half * chord * dx;
      lift[1] += ((a.back + b.back) / 2 + chord / 4) * chord * dx;
      lift[2] += ((a.up + b.up) / 2) * chord * dx;
    }
    const n = area || 1;
    return {
      area: area * (side === 'both' ? 2 : 1),
      span: side === 'both' ? half * 2 : half,
      mac: square / n,
      center: [side === 'both' ? 0 : ((side === 'left' ? -1 : 1) * lift[0]) / n, -curve[0].chord / 2 + lift[1] / n, lift[2] / n]
    };
  }
  const { root, tip, side, half, sweep, dihedral } = wingShape(p);
  const taper = root > 0 ? tip / root : 1;
  const mac = ((2 / 3) * root * (1 + taper + taper * taper)) / (1 + taper);
  const out = ((half / 3) * (1 + 2 * taper)) / (1 + taper);
  return {
    area: ((root + tip) / 2) * half * (side === 'both' ? 2 : 1),
    span: side === 'both' ? half * 2 : half,
    mac,
    center: [side === 'both' ? 0 : side === 'left' ? -out : out, -root / 2 + out * sweep + 0.25 * mac, out * dihedral]
  };
};

export const outlineArea = (pts: [number, number][]): number => {
  let a = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
};

export interface PipeStep {
  at: Vec3;
  /** The section's width runs along `side`, its height along `up`. Both are at right angles to the line. */
  side: Vec3;
  up: Vec3;
  /** The size of the section here, as a share of the written one. */
  scale: number;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crossOf = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dotOf = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: Vec3): Vec3 => {
  const n = Math.hypot(...v) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
};
const mixed = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Half the width and half the height of a pipe's section. */
export const pipeHalf = (p: Pick<DesignPart, 'section' | 'radius'>): [number, number] => (p.section ? [p.section[0] / 2, p.section[1] / 2] : [p.radius ?? 1, p.radius ?? 1]);

/**
 * A pipe's centre line, as steps that carry which way its section lies. A corner is bent like a tube, on a radius of
 * a few times its thickness; `smooth` runs one curve through every point. The section never spins about the line: a
 * flat strap lies flat all the way round a bend, with its width level where the line runs level.
 */
export const pipeSteps = (p: DesignPart, fine = 1): PipeStep[] => {
  const pts = (p.path ?? []).filter((q, i, all) => i === 0 || Math.hypot(...sub(q, all[i - 1])) > 1e-6);
  if (pts.length < 2) return [];
  const share = (i: number) => p.scale?.[Math.max(0, Math.min(p.scale.length - 1, i))] ?? 1;
  const line: { at: Vec3; scale: number }[] = [];
  if (p.smooth && pts.length > 2) {
    const per = Math.max(3, Math.round(7 * fine));
    const get = (i: number) => pts[Math.max(0, Math.min(pts.length - 1, i))];
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [a, b, c, d] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
      for (let k = 0; k < per; k += 1) {
        const t = k / per;
        line.push({ at: [catmull(a[0], b[0], c[0], d[0], t), catmull(a[1], b[1], c[1], d[1], t), catmull(a[2], b[2], c[2], d[2], t)], scale: Math.max(0.01, catmull(share(i - 1), share(i), share(i + 1), share(i + 2), t)) });
      }
    }
    line.push({ at: pts[pts.length - 1], scale: share(pts.length - 1) });
  } else {
    const reach = Math.max(...pipeHalf(p)) * 3;
    const per = Math.max(3, Math.round(6 * fine));
    line.push({ at: pts[0], scale: share(0) });
    for (let i = 1; i < pts.length - 1; i += 1) {
      const before = Math.hypot(...sub(pts[i], pts[i - 1]));
      const after = Math.hypot(...sub(pts[i + 1], pts[i]));
      const bend = Math.min(reach, before * 0.45, after * 0.45);
      const from = mixed(pts[i], pts[i - 1], bend / before);
      const to = mixed(pts[i], pts[i + 1], bend / after);
      for (let k = 0; k <= per; k += 1) {
        const t = k / per;
        line.push({ at: mixed(mixed(from, pts[i], t), mixed(pts[i], to, t), t), scale: share(i) });
      }
    }
    line.push({ at: pts[pts.length - 1], scale: share(pts.length - 1) });
  }
  const along = (i: number): Vec3 => unit(sub(line[Math.min(line.length - 1, i + 1)].at, line[Math.max(0, i - 1)].at));
  const first = along(0);
  const upright: Vec3 = [0, 0, 1];
  let up: Vec3 = [0, 0, 0];
  if (Math.abs(first[2]) < 0.97) up = unit(sub(upright, [first[0] * first[2], first[1] * first[2], first[2] * first[2]]));
  else {
    // It starts straight up: its width lies across the bend that comes, or along X when it never bends.
    let bend: Vec3 = [0, 1, 0];
    for (let i = 1; i < line.length; i += 1) {
      const t = along(i);
      const off = sub(t, [first[0] * dotOf(t, first), first[1] * dotOf(t, first), first[2] * dotOf(t, first)]);
      if (Math.hypot(...off) > 0.05) {
        bend = unit(off);
        break;
      }
    }
    up = unit(sub(bend, [first[0] * dotOf(bend, first), first[1] * dotOf(bend, first), first[2] * dotOf(bend, first)]));
  }
  return line.map((step, i) => {
    const t = along(i);
    const k = dotOf(up, t);
    up = unit(sub(up, [t[0] * k, t[1] * k, t[2] * k]));
    return { at: step.at, up, side: crossOf(t, up), scale: step.scale };
  });
};
