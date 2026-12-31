// A flat picture of a solved design, drawn without WebGL: every copy of every part as a few flat faces,
// seen from the front right and a little above, sorted far to near. The card's small view, the Gallery wall
// and a browser with no 3D support all draw this; the full viewer never needs to load for a glance.

import { partColor, type DesignPart, type Vec3 } from './spec.js';
import { transformPoint, type Mat4, type SolvedDesign } from './solve.js';
import { loftRings, outlineOf, wingHalves } from './shapes.js';

export interface PreviewFace {
  /** The outline in view-box units. */
  points: [number, number][];
  /** The part's colour, already shaded for the way the face is turned. */
  color: string;
  part: string;
  opacity: number;
}

export interface DesignPreview {
  width: number;
  height: number;
  faces: PreviewFace[];
  /** The ground square under the design, for a quiet floor. */
  floor: [number, number][];
}

const AZ = (35 * Math.PI) / 180;
const EL = (28 * Math.PI) / 180;
const RIGHT: Vec3 = [Math.cos(AZ), Math.sin(AZ), 0];
const UP: Vec3 = [-Math.sin(AZ) * Math.sin(EL), Math.cos(AZ) * Math.sin(EL), Math.cos(EL)];
/** From the design towards the eye. */
const EYE: Vec3 = [Math.sin(AZ) * Math.cos(EL), -Math.cos(AZ) * Math.cos(EL), Math.sin(EL)];
const LIGHT: Vec3 = (() => {
  const v: Vec3 = [0.35, -0.5, 0.8];
  const n = Math.hypot(...v);
  return [v[0] / n, v[1] / n, v[2] / n];
})();

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const shade = (hex: string, light: number): string => {
  const n = parseInt(hex.slice(1), 16);
  const k = 0.55 + 0.45 * light;
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `#${((ch((n >> 16) & 255) << 16) | (ch((n >> 8) & 255) << 8) | ch(n & 255)).toString(16).padStart(6, '0')}`;
};

type Poly = Vec3[];

/** Faces from turning an [r, z] outline about Z. */
const revolve = (outline: [number, number][], segments: number): Poly[] => {
  const faces: Poly[] = [];
  for (let i = 0; i + 1 < outline.length; i += 1) {
    const [r1, z1] = outline[i];
    const [r2, z2] = outline[i + 1];
    if (r1 <= 0 && r2 <= 0) continue;
    for (let j = 0; j < segments; j += 1) {
      const a = (j / segments) * Math.PI * 2;
      const b = ((j + 1) / segments) * Math.PI * 2;
      const quad: Poly = [
        [r1 * Math.cos(a), r1 * Math.sin(a), z1],
        [r2 * Math.cos(a), r2 * Math.sin(a), z2],
        [r2 * Math.cos(b), r2 * Math.sin(b), z2],
        [r1 * Math.cos(b), r1 * Math.sin(b), z1]
      ];
      faces.push(r1 <= 0 ? quad.slice(1) : r2 <= 0 ? [quad[0], quad[1], quad[3]] : quad);
    }
  }
  return faces;
};

const arc = (cx: number, cz: number, radius: number, from: number, to: number, steps: number): [number, number][] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps;
    return [cx + radius * Math.cos(a), cz + radius * Math.sin(a)] as [number, number];
  });

const prism = (outline: [number, number][], z0: number, z1: number): Poly[] => {
  const faces: Poly[] = [outline.map(([x, y]) => [x, y, z0] as Vec3), outline.map(([x, y]) => [x, y, z1] as Vec3)];
  for (let i = 0; i < outline.length; i += 1) {
    const [x1, y1] = outline[i];
    const [x2, y2] = outline[(i + 1) % outline.length];
    faces.push([
      [x1, y1, z0],
      [x2, y2, z0],
      [x2, y2, z1],
      [x1, y1, z1]
    ]);
  }
  return faces;
};

/** A part's faces in its own axes. `segments` is how many flats a round shape gets. */
const partFaces = (p: DesignPart, segments: number): Poly[] => {
  const r = p.radius ?? 0;
  const h = (p.height ?? 0) / 2;
  const seg = p.sides ?? segments;
  const half = Math.PI / 2;
  switch (p.kind) {
    case 'box': {
      const s = p.size ?? [0, 0, 0];
      const x = s[0] / 2;
      const y = s[1] / 2;
      return prism(
        [
          [-x, -y],
          [x, -y],
          [x, y],
          [-x, y]
        ],
        -s[2] / 2,
        s[2] / 2
      );
    }
    case 'cylinder':
      return revolve(
        [
          [0, -h],
          [r, -h],
          [p.radiusTop ?? r, h],
          [0, h]
        ],
        seg
      );
    case 'cone':
      return revolve(
        [
          [0, -h],
          [r, -h],
          [0, h]
        ],
        seg
      );
    case 'sphere':
      return revolve(arc(0, 0, r, -half, half, 6), segments);
    case 'capsule':
      return revolve([...arc(0, -h + r, r, -half, 0, 3), ...arc(0, h - r, r, 0, half, 3)], segments);
    case 'tube': {
      const inner = p.innerRadius ?? 0;
      return revolve(
        [
          [inner, -h],
          [r, -h],
          [r, h],
          [inner, h],
          [inner, -h]
        ],
        seg
      );
    }
    case 'torus':
      return revolve(arc(r, 0, p.tubeRadius ?? 0, 0, Math.PI * 2, 8), segments);
    case 'lathe': {
      const pts = outlineOf(p);
      return revolve(pts.length ? [...pts, pts[0]] : [], segments);
    }
    case 'extrude':
      return prism(outlineOf(p), -h, h);
    case 'loft': {
      const rings = loftRings(p, Math.max(8, segments), 3);
      const faces: Poly[] = [];
      for (let i = 1; i < rings.length; i += 1) {
        const a = rings[i - 1];
        const b = rings[i];
        const n = a.points.length;
        for (let j = 0; j < n; j += 1) {
          const k = (j + 1) % n;
          faces.push([
            [a.points[j][0], a.points[j][1], a.z],
            [a.points[k][0], a.points[k][1], a.z],
            [b.points[k][0], b.points[k][1], b.z],
            [b.points[j][0], b.points[j][1], b.z]
          ]);
        }
      }
      for (const end of rings.length ? [rings[0], rings[rings.length - 1]] : []) faces.push(end.points.map(([x, y]) => [x, y, end.z] as Vec3));
      return faces;
    }
    case 'wing': {
      const faces: Poly[] = [];
      for (const half of wingHalves(p, 6)) {
        for (let i = 1; i < half.length; i += 1) {
          const a = half[i - 1].points;
          const b = half[i].points;
          for (let j = 0; j < a.length; j += 1) {
            const k = (j + 1) % a.length;
            faces.push([a[j], a[k], b[k], b[j]]);
          }
        }
        if (half.length) faces.push(half[half.length - 1].points);
      }
      return faces;
    }
    case 'pipe': {
      const path = p.path ?? [];
      const faces: Poly[] = [];
      for (let i = 1; i < path.length; i += 1) {
        const a = path[i - 1];
        const b = path[i];
        const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const len = Math.hypot(...d) || 1;
        const t: Vec3 = [d[0] / len, d[1] / len, d[2] / len];
        const ref: Vec3 = Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
        const u: Vec3 = [t[1] * ref[2] - t[2] * ref[1], t[2] * ref[0] - t[0] * ref[2], t[0] * ref[1] - t[1] * ref[0]];
        const un = Math.hypot(...u) || 1;
        const u1: Vec3 = [(u[0] / un) * r, (u[1] / un) * r, (u[2] / un) * r];
        const v1: Vec3 = [t[1] * u1[2] - t[2] * u1[1], t[2] * u1[0] - t[0] * u1[2], t[0] * u1[1] - t[1] * u1[0]];
        const ring = (c: Vec3): Vec3[] => [
          [c[0] + u1[0], c[1] + u1[1], c[2] + u1[2]],
          [c[0] + v1[0], c[1] + v1[1], c[2] + v1[2]],
          [c[0] - u1[0], c[1] - u1[1], c[2] - u1[2]],
          [c[0] - v1[0], c[1] - v1[1], c[2] - v1[2]]
        ];
        const ra = ring(a);
        const rb = ring(b);
        for (let k = 0; k < 4; k += 1) faces.push([ra[k], rb[k], rb[(k + 1) % 4], ra[(k + 1) % 4]]);
      }
      return faces;
    }
    default:
      return [];
  }
};

const normalOf = (poly: Poly): Vec3 => {
  const [a, b, c] = poly;
  const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const len = Math.hypot(...n) || 1;
  return [n[0] / len, n[1] / len, n[2] / len];
};

/** The most faces a picture holds; past it, round shapes get fewer flats. */
const FACE_BUDGET = 2400;

export const buildPreview = (solved: SolvedDesign, width = 320, height = 220, hidden?: ReadonlySet<string>): DesignPreview => {
  const shown = solved.parts.filter((p) => !hidden?.has(p.part.id));
  const copies = shown.reduce((n, p) => n + p.instances.length, 0);
  const segments = copies > 120 ? 6 : copies > 40 ? 8 : 12;
  const drawn: { depth: number; pts: Vec3[]; color: string; part: string; opacity: number }[] = [];
  for (const sp of shown) {
    const local = partFaces(sp.part, segments);
    const color = partColor(sp.part);
    const opacity = Math.max(0.25, sp.part.opacity ?? 1);
    for (const inst of sp.instances) {
      if (drawn.length > FACE_BUDGET) break;
      for (const poly of local) {
        if (poly.length < 3) continue;
        const pts = poly.map((pt) => transformPoint(inst.matrix as Mat4, pt));
        const centre: Vec3 = [0, 0, 0];
        for (const pt of pts) for (let k = 0; k < 3; k += 1) centre[k] += pt[k] / pts.length;
        drawn.push({ depth: dot(centre, EYE), pts, color: shade(color, Math.abs(dot(normalOf(pts), LIGHT))), part: sp.part.id, opacity });
      }
    }
  }
  drawn.sort((a, b) => a.depth - b.depth);

  const { min, max } = solved.bounds;
  const floor3: Vec3[] = [
    [min[0], min[1], min[2]],
    [max[0], min[1], min[2]],
    [max[0], max[1], min[2]],
    [min[0], max[1], min[2]]
  ];
  const flat = (pt: Vec3): [number, number] => [dot(pt, RIGHT), -dot(pt, UP)];
  const everything = [...drawn.flatMap((f) => f.pts), ...floor3].map(flat);
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [x, y] of everything) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const pad = 10;
  const scale = Math.min((width - pad * 2) / Math.max(1e-6, x1 - x0), (height - pad * 2) / Math.max(1e-6, y1 - y0));
  const ox = (width - (x1 - x0) * scale) / 2 - x0 * scale;
  const oy = (height - (y1 - y0) * scale) / 2 - y0 * scale;
  const place = (pt: Vec3): [number, number] => {
    const [x, y] = flat(pt);
    return [Math.round((x * scale + ox) * 10) / 10, Math.round((y * scale + oy) * 10) / 10];
  };
  return {
    width,
    height,
    faces: drawn.map((f) => ({ points: f.pts.map(place), color: f.color, part: f.part, opacity: f.opacity })),
    floor: floor3.map(place)
  };
};
