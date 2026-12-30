// The solver: from a design's parts to placed instances, bounds, mass and checks.
//
// 1. Order the parts so a part is placed after the part it sits on.
// 2. Place each part: on the named face of its target (attach), or at its position in its parent's axes.
// 3. Repeat it (around an axis, along a step, or mirrored) and carry every copy of its parent through, so one
//    motor written on one arm becomes four motors on four arms.
// 4. Measure: the box around every copy, the whole design's size, each part's volume and mass, the balance point.
// 5. Check: parts that name a part that is not there, parts that touch nothing, a design cut short by a limit.
//
// Matrices are 16 numbers in column order (the layout three.js reads with Matrix4.fromArray).

import { DESIGN_LIMITS, materialOf, type DesignAxis, type DesignFace, type DesignPart, type DesignRepeat, type DesignScene, type Vec3 } from './spec.js';
import { loftRings, outlineArea, outlineOf, wingHalves } from './shapes.js';

export type Mat4 = number[];

export interface Bounds {
  min: Vec3;
  max: Vec3;
}

const RAD = Math.PI / 180;

export const identity = (): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export const multiply = (a: Mat4, b: Mat4): Mat4 => {
  const o = new Array<number>(16);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
};

export const translation = (v: Vec3): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, v[0], v[1], v[2], 1];

export const axisRotation = (axis: DesignAxis, degrees: number): Mat4 => {
  const c = Math.cos(degrees * RAD);
  const s = Math.sin(degrees * RAD);
  if (axis === 'x') return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
  if (axis === 'y') return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
};

/** Degrees about X, then Y, then Z, each about the fixed axis. */
export const rotation = (r: Vec3 | undefined): Mat4 =>
  r ? multiply(axisRotation('z', r[2]), multiply(axisRotation('y', r[1]), axisRotation('x', r[0]))) : identity();

const mirror = (axis: DesignAxis): Mat4 => {
  const m = identity();
  m[axis === 'x' ? 0 : axis === 'y' ? 5 : 10] = -1;
  return m;
};

export const transformPoint = (m: Mat4, p: Vec3): Vec3 => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]
];

const corners = (b: Bounds): Vec3[] => {
  const out: Vec3[] = [];
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) out.push([x, y, z]);
  return out;
};

const boundsOf = (points: Vec3[]): Bounds => {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points) {
    for (let i = 0; i < 3; i += 1) {
      if (p[i] < min[i]) min[i] = p[i];
      if (p[i] > max[i]) max[i] = p[i];
    }
  }
  return { min, max };
};

export const transformBounds = (m: Mat4, b: Bounds): Bounds => boundsOf(corners(b).map((c) => transformPoint(m, c)));

const centerOf = (b: Bounds): Vec3 => [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];

const symmetric = (x: number, y: number, z: number): Bounds => ({ min: [-x, -y, -z], max: [x, y, z] });

/** The box around a part in its own axes, before it is turned or placed. */
export const localBounds = (p: DesignPart): Bounds => {
  const r = p.radius ?? 0;
  const h = (p.height ?? 0) / 2;
  switch (p.kind) {
    case 'box': {
      const s = p.size ?? [0, 0, 0];
      return symmetric(s[0] / 2, s[1] / 2, s[2] / 2);
    }
    case 'sphere':
      return symmetric(r, r, r);
    case 'cylinder': {
      const wide = Math.max(r, p.radiusTop ?? r);
      return symmetric(wide, wide, h);
    }
    case 'cone':
    case 'capsule':
    case 'tube':
      return symmetric(r, r, h);
    case 'torus': {
      const t = p.tubeRadius ?? 0;
      return symmetric(r + t, r + t, t);
    }
    case 'extrude': {
      const b = boundsOf(outlineOf(p).map(([x, y]) => [x, y, 0] as Vec3));
      return { min: [b.min[0], b.min[1], -h], max: [b.max[0], b.max[1], h] };
    }
    case 'loft':
      return boundsOf(loftRings(p).flatMap((ring) => ring.points.map(([x, y]) => [x, y, ring.z] as Vec3)));
    case 'wing':
      return boundsOf(wingHalves(p).flatMap((half) => half.flatMap((station) => station.points)));
    case 'lathe': {
      const pts = outlineOf(p);
      const wide = Math.max(0, ...pts.map(([pr]) => pr));
      const zs = pts.map(([, z]) => z);
      return { min: [-wide, -wide, Math.min(...zs)], max: [wide, wide, Math.max(...zs)] };
    }
    case 'pipe': {
      const b = boundsOf(p.path ?? [[0, 0, 0]]);
      return { min: [b.min[0] - r, b.min[1] - r, b.min[2] - r], max: [b.max[0] + r, b.max[1] + r, b.max[2] + r] };
    }
    default:
      return symmetric(0, 0, 0);
  }
};

/** The share of a circle that a regular polygon with that many sides fills. */
const polygonShare = (sides: number | undefined): number => (sides && sides >= 3 ? ((sides / 2) * Math.sin((2 * Math.PI) / sides)) / Math.PI : 1);

/** The volume of the solid shape in mm³ (a box's rounded edges and a hole's exact fit are not counted). */
export const partVolume = (p: DesignPart): number => {
  const r = p.radius ?? 0;
  const h = p.height ?? 0;
  switch (p.kind) {
    case 'box': {
      const s = p.size ?? [0, 0, 0];
      return s[0] * s[1] * s[2];
    }
    case 'sphere':
      return (4 / 3) * Math.PI * r ** 3;
    case 'cylinder': {
      const top = p.radiusTop ?? r;
      return ((Math.PI * h * (r * r + r * top + top * top)) / 3) * polygonShare(p.sides);
    }
    case 'cone':
      return ((Math.PI * r * r * h) / 3) * polygonShare(p.sides);
    case 'capsule':
      return Math.PI * r * r * Math.max(0, h - 2 * r) + (4 / 3) * Math.PI * r ** 3;
    case 'tube': {
      const inner = p.innerRadius ?? 0;
      return Math.PI * (r * r - inner * inner) * h * polygonShare(p.sides);
    }
    case 'torus':
      return 2 * Math.PI * Math.PI * r * (p.tubeRadius ?? 0) ** 2;
    case 'extrude': {
      const cut = (p.holes ?? []).reduce((sum, hole) => sum + (hole.d ? Math.PI * (hole.d / 2) ** 2 : (hole.w ?? 0) * (hole.h ?? 0)), 0);
      return Math.max(0, outlineArea(outlineOf(p)) - cut) * h;
    }
    case 'loft': {
      // Slices between rings, each the average of its two ends.
      const rings = loftRings(p);
      let sum = 0;
      for (let i = 1; i < rings.length; i += 1) sum += ((outlineArea(rings[i - 1].points) + outlineArea(rings[i].points)) / 2) * (rings[i].z - rings[i - 1].z);
      return sum;
    }
    case 'wing': {
      // Slices along the span. A section shrinks in both chord and thickness towards the tip, so each slice is a
      // tapered solid: (h / 3)(A₁ + A₂ + √(A₁A₂)). Averaging the two ends would count a delta half as heavy again.
      let sum = 0;
      for (const half of wingHalves(p)) {
        for (let i = 1; i < half.length; i += 1) {
          const a = outlineArea(half[i - 1].points.map(([, y, z]) => [y, z] as [number, number]));
          const b = outlineArea(half[i].points.map(([, y, z]) => [y, z] as [number, number]));
          sum += ((a + b + Math.sqrt(a * b)) / 3) * Math.abs(half[i].x - half[i - 1].x);
        }
      }
      return sum;
    }
    case 'lathe': {
      // A closed cross-section turned about Z: V = (π/3) |Σ (z₂ − z₁)(r₁² + r₁r₂ + r₂²)|.
      const pts = outlineOf(p);
      let sum = 0;
      for (let i = 0; i < pts.length; i += 1) {
        const [r1, z1] = pts[i];
        const [r2, z2] = pts[(i + 1) % pts.length];
        sum += (z2 - z1) * (r1 * r1 + r1 * r2 + r2 * r2);
      }
      return (Math.PI / 3) * Math.abs(sum);
    }
    case 'pipe': {
      const path = p.path ?? [];
      let length = 0;
      for (let i = 1; i < path.length; i += 1) length += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]);
      return Math.PI * r * r * length;
    }
    default:
      return 0;
  }
};

/** The volume of the part's outer shape: a tube with its bore filled, a cut plate with its holes filled. */
export const outerVolume = (p: DesignPart): number =>
  p.kind === 'tube' ? partVolume({ ...p, innerRadius: 0 }) : p.kind === 'extrude' ? partVolume({ ...p, holes: undefined }) : partVolume(p);

/** Grams for one copy: its real mass when known, else volume × the material's density × the solid share. */
export const partMass = (p: DesignPart): number => p.specs?.massG ?? (partVolume(p) / 1000) * materialOf(p).density * (p.fill ?? 1);

const FACE_AXIS: Record<DesignFace, { axis: 0 | 1 | 2; sign: 1 | -1 }> = {
  right: { axis: 0, sign: 1 },
  left: { axis: 0, sign: -1 },
  back: { axis: 1, sign: 1 },
  front: { axis: 1, sign: -1 },
  top: { axis: 2, sign: 1 },
  bottom: { axis: 2, sign: -1 }
};

/** Where a part's centre goes so it sits flush on a face of its target, in the target's own axes. */
export const attachPosition = (target: Bounds, turned: Bounds, face: DesignFace, offset: Vec3 | undefined, gap = 0): Vec3 => {
  const { axis, sign } = FACE_AXIS[face];
  const tc = centerOf(target);
  const cc = centerOf(turned);
  const pos: Vec3 = [tc[0] - cc[0], tc[1] - cc[1], tc[2] - cc[2]];
  pos[axis] = sign > 0 ? target.max[axis] + gap - turned.min[axis] : target.min[axis] - gap - turned.max[axis];
  return offset ? [pos[0] + offset[0], pos[1] + offset[1], pos[2] + offset[2]] : pos;
};

const repeats = (rep: DesignRepeat | undefined): Mat4[] => {
  if (!rep) return [identity()];
  if (rep.type === 'mirror') return [identity(), mirror(rep.axis)];
  const out: Mat4[] = [];
  if (rep.type === 'linear') {
    for (let k = 0; k < rep.count; k += 1) out.push(translation([rep.step[0] * k, rep.step[1] * k, rep.step[2] * k]));
    return out;
  }
  const sweep = rep.sweep ?? 360;
  // A full turn spaces the copies evenly; a part turn puts the first and the last at its two ends.
  const stepDeg = Math.abs(sweep) >= 360 ? 360 / rep.count : sweep / (rep.count - 1);
  for (let k = 0; k < rep.count; k += 1) out.push(axisRotation(rep.axis ?? 'z', (rep.start ?? 0) + stepDeg * k));
  return out;
};

export interface SolvedInstance {
  matrix: Mat4;
  bounds: Bounds;
  center: Vec3;
}

export interface SolvedPart {
  part: DesignPart;
  /** The box around the part in its own axes. */
  local: Bounds;
  /** Its own extent along X, Y and Z, in mm. */
  size: Vec3;
  /** Grams for one copy. */
  mass: number;
  /** The part this one sits on or belongs to, when that part is in the design. */
  holder?: string;
  instances: SolvedInstance[];
  /** Shapes cut out of this part, each placed in this part's own axes. */
  cuts?: { part: DesignPart; matrices: Mat4[] }[];
}

export interface SolvedDesign {
  parts: SolvedPart[];
  bounds: Bounds;
  /** Overall width (X), depth (Y) and height (Z) in mm. */
  size: Vec3;
  center: Vec3;
  /** Grams, every copy counted. */
  mass: number;
  /** Where the design balances, or null when nothing has mass. */
  balance: Vec3 | null;
  instanceCount: number;
  /** True when a part's material was not given, so its mass is a guess. */
  assumedMaterial: boolean;
  warnings: string[];
}

const touching = (a: Bounds, b: Bounds, tol: number): boolean =>
  a.min[0] <= b.max[0] + tol && a.max[0] >= b.min[0] - tol && a.min[1] <= b.max[1] + tol && a.max[1] >= b.min[1] - tol && a.min[2] <= b.max[2] + tol && a.max[2] >= b.min[2] - tol;

const list = (names: string[]): string => (names.length > 4 ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more` : names.join(', '));

export const solveDesign = (scene: Pick<DesignScene, 'parts'>): SolvedDesign => {
  const warnings: string[] = [];
  // A shape that is cut out of another part is not a part of the design: it is placed on its target and taken away.
  const cutters = scene.parts.filter((p) => p.cut);
  const drawn = scene.parts.filter((p) => !p.cut);
  const byId = new Map(drawn.map((p) => [p.id, p]));
  const holderOf = (p: DesignPart): string | undefined => p.attach?.to ?? p.parent;

  // A part whose holder is missing, itself, or part of a loop is placed on its own.
  const missing: string[] = [];
  const looped: string[] = [];
  const holder = new Map<string, string>();
  for (const p of drawn) {
    const h = holderOf(p);
    if (!h) continue;
    if (!byId.has(h) || h === p.id) {
      missing.push(p.name);
      continue;
    }
    let cursor: string | undefined = h;
    let ok = true;
    for (let depth = 0; cursor; depth += 1) {
      if (cursor === p.id || depth > DESIGN_LIMITS.depth) {
        ok = false;
        break;
      }
      const next = byId.get(cursor);
      cursor = next ? holderOf(next) : undefined;
      if (cursor && !byId.has(cursor)) cursor = undefined;
    }
    if (ok) holder.set(p.id, h);
    else looped.push(p.name);
  }
  if (missing.length) warnings.push(`${list(missing)} ${missing.length === 1 ? 'names' : 'name'} a part that is not in the design, so ${missing.length === 1 ? 'it sits' : 'they sit'} at the centre.`);
  if (looped.length) warnings.push(`${list(looped)} ${looped.length === 1 ? 'is' : 'are'} attached in a loop or too deep, so ${looped.length === 1 ? 'it sits' : 'they sit'} at the centre.`);

  const solved = new Map<string, SolvedPart>();
  let instanceCount = 0;
  let cut = false;
  const place = (p: DesignPart): SolvedPart => {
    const done = solved.get(p.id);
    if (done) return done;
    const h = holder.get(p.id);
    const parent = h ? place(byId.get(h) as DesignPart) : undefined;
    const local = localBounds(p);
    const turn = rotation(p.rotation);
    const position: Vec3 =
      p.attach && parent ? attachPosition(parent.local, transformBounds(turn, local), p.attach.face, p.attach.offset, p.attach.gap) : (p.position ?? [0, 0, 0]);
    const base = multiply(translation(position), turn);
    const copies = repeats(p.repeat).map((m) => multiply(m, base));
    const parents = parent ? parent.instances.map((i) => i.matrix) : [identity()];
    const instances: SolvedInstance[] = [];
    for (const pm of parents) {
      for (const cm of copies) {
        if (instanceCount >= DESIGN_LIMITS.instances) {
          cut = true;
          break;
        }
        const matrix = multiply(pm, cm);
        const bounds = transformBounds(matrix, local);
        instances.push({ matrix, bounds, center: centerOf(bounds) });
        instanceCount += 1;
      }
    }
    const out: SolvedPart = {
      part: p,
      local,
      size: [local.max[0] - local.min[0], local.max[1] - local.min[1], local.max[2] - local.min[2]],
      mass: partMass(p),
      ...(h ? { holder: h } : {}),
      instances
    };
    solved.set(p.id, out);
    return out;
  };
  const parts = drawn.map(place);

  const unplaced: string[] = [];
  for (const c of cutters) {
    const target = c.cut ? solved.get(c.cut) : undefined;
    if (!target || holderOf(c) !== c.cut) {
      unplaced.push(c.name);
      continue;
    }
    const local = localBounds(c);
    const turn = rotation(c.rotation);
    const position: Vec3 = c.attach ? attachPosition(target.local, transformBounds(turn, local), c.attach.face, c.attach.offset, c.attach.gap) : (c.position ?? [0, 0, 0]);
    const base = multiply(translation(position), turn);
    const matrices = repeats(c.repeat).map((m) => multiply(m, base));
    (target.cuts ??= []).push({ part: c, matrices });
    // The mass taken away: the cutter's volume, by the share of its box that lies inside the target's box.
    if (!target.part.specs?.massG) {
      let gone = 0;
      for (const m of matrices) {
        const box = transformBounds(m, local);
        let inside = 1;
        let whole = 1;
        for (let k = 0; k < 3; k += 1) {
          inside *= Math.max(0, Math.min(box.max[k], target.local.max[k]) - Math.max(box.min[k], target.local.min[k]));
          whole *= Math.max(1e-9, box.max[k] - box.min[k]);
        }
        gone += partVolume(c) * Math.min(1, inside / whole);
      }
      const full = partVolume(target.part);
      target.mass *= full > 0 ? Math.max(0.1, 1 - gone / full) : 1;
    }
  }
  if (unplaced.length) warnings.push(`${list(unplaced)} ${unplaced.length === 1 ? 'is a cut that does' : 'are cuts that do'} not sit on the part ${unplaced.length === 1 ? 'it cuts' : 'they cut'}: attach a cut to the part it is cut out of.`);
  if (cut) warnings.push(`The design has more than ${DESIGN_LIMITS.instances} copies of parts, so some repeats are not shown.`);

  const all = parts.flatMap((p) => p.instances);
  const bounds = all.length ? boundsOf(all.flatMap((i) => [i.bounds.min, i.bounds.max])) : symmetric(0, 0, 0);
  const size: Vec3 = [bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1], bounds.max[2] - bounds.min[2]];

  let mass = 0;
  const moment: Vec3 = [0, 0, 0];
  for (const p of parts) {
    for (const i of p.instances) {
      mass += p.mass;
      for (let k = 0; k < 3; k += 1) moment[k] += p.mass * i.center[k];
    }
  }

  // A part none of whose copies comes near another part is probably misplaced.
  if (parts.length > 1) {
    const tol = Math.max(0.5, Math.max(...size) * 0.01);
    const apart = parts
      .filter((p) => p.instances.length && !parts.some((q) => q !== p && p.instances.some((a) => q.instances.some((b) => touching(a.bounds, b.bounds, tol)))))
      .map((p) => p.part.name);
    if (apart.length) warnings.push(`${list(apart)} ${apart.length === 1 ? 'does' : 'do'} not touch any other part.`);
  }

  return {
    parts,
    bounds,
    size,
    center: centerOf(bounds),
    mass,
    balance: mass > 0 ? [moment[0] / mass, moment[1] / mass, moment[2] / mass] : null,
    instanceCount,
    assumedMaterial: parts.some((p) => !p.part.material && !p.part.specs?.massG),
    warnings
  };
};

/** A number as people read it: three figures or so. */
export const tidyNumber = (n: number): string => (n >= 100 ? String(Math.round(n)) : n >= 10 ? String(Math.round(n * 10) / 10) : String(Math.round(n * 100) / 100));

/** "318 × 318 × 92 mm": width, depth, height. */
export const sizeWords = (size: Vec3): string => `${tidyNumber(size[0])} × ${tidyNumber(size[1])} × ${tidyNumber(size[2])} mm`;

/** "486 g", "1.2 kg". */
export const massWords = (grams: number): string => (grams >= 1000 ? `${tidyNumber(grams / 1000)} kg` : grams >= 1 ? `${tidyNumber(grams)} g` : grams > 0 ? 'under 1 g' : '0 g');
