// The curved shapes of the design language, as plain numbers: a smooth outline through points, and a lofted
// body (a skin stretched over cross-sections). The solver measures these, the flat picture draws them and the
// 3D viewer builds its triangles from them, so all three always agree on what a curved part is.

import type { DesignLoftSection, DesignPart, Vec3 } from './spec.js';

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
const ring = (width: number, depth: number, power: number, ox: number, oy: number, around: number): [number, number][] => {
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
        points: ring(Math.max(0, mix(0)), Math.max(0, mix(1)), Math.max(1, mix(2)), mix(3), mix(4), around)
      });
    }
  }
  const last = at(n - 1);
  rings.push({ z: sections[n - 1].z, points: ring(last[0], last[1], last[2], last[3], last[4], around) });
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

/**
 * A wing as sections from root to tip, one list per drawn half. The root's chord is centred on the part's origin;
 * sweep moves outer sections back, dihedral lifts them, twist turns them about their leading edge.
 */
export const wingHalves = (p: DesignPart, perSurface = 12): WingStation[][] => {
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
