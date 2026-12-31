import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Path,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { localBounds } from '../../../../shared/design3d/solve';
import type { DesignPart } from '../../../../shared/design3d/spec';
import { loftRings, outlineArea, outlineOf, pipeHalf, pipeSteps, superRing, wingHalves } from '../../../../shared/design3d/shapes';

// A part's shape as triangles, in the part's own axes: Z up, centred the way shared/design3d/solve.ts
// localBounds measures it. Every shape is a closed solid whose faces point outward, so lighting, a printer's
// file and a cut (engineCuts.ts) all read it the same way. three.js builds round shapes along Y, so those are
// turned onto Z here, once, and every placement after that is the solver's matrix alone.

const HALF_TURN = Math.PI / 2;
/** Faces that meet at more than this angle keep a hard edge; shallower ones shade as one curved surface. */
const CREASE = 0.7;
const TINY = 1e-7;

const upright = <T extends BufferGeometry>(g: T): T => g.rotateX(HALF_TURN) as T;

/** Triangles being collected: shared corners, three indices per face. */
class Soup {
  positions: number[] = [];
  index: number[] = [];

  point(x: number, y: number, z: number): number {
    this.positions.push(x, y, z);
    return this.positions.length / 3 - 1;
  }

  tri(a: number, b: number, c: number): void {
    // A face with two corners in one place has no area: it would only confuse lighting and cuts.
    if (a !== b && b !== c && a !== c) this.index.push(a, b, c);
  }

  /** A skin between loops of corners, one loop after the next. `wrap` joins the last loop back to the first. */
  skin(rows: number[][], wrap = false): void {
    const count = wrap ? rows.length : rows.length - 1;
    for (let i = 0; i < count; i += 1) {
      const lo = rows[i];
      const hi = rows[(i + 1) % rows.length];
      const n = lo.length;
      for (let j = 0; j < n; j += 1) {
        const k = (j + 1) % n;
        this.tri(lo[j], lo[k], hi[k]);
        this.tri(lo[j], hi[k], hi[j]);
      }
    }
  }

  /** Close a flat, outward-bulging loop with a fan from its middle. */
  fan(row: number[], flip: boolean): void {
    let x = 0;
    let y = 0;
    let z = 0;
    for (const i of row) {
      x += this.positions[i * 3];
      y += this.positions[i * 3 + 1];
      z += this.positions[i * 3 + 2];
    }
    const centre = this.point(x / row.length, y / row.length, z / row.length);
    for (let j = 0; j < row.length; j += 1) {
      const a = row[j];
      const b = row[(j + 1) % row.length];
      if (flip) this.tri(centre, b, a);
      else this.tri(centre, a, b);
    }
  }

  /** Six times the volume the faces from `from` on enclose: negative when they face inward. */
  volume(from = 0): number {
    const p = this.positions;
    let sum = 0;
    for (let i = from; i < this.index.length; i += 3) {
      const a = this.index[i] * 3;
      const b = this.index[i + 1] * 3;
      const c = this.index[i + 2] * 3;
      sum +=
        p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
        p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
        p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
    }
    return sum;
  }

  /** Turn the faces from `from` on inside out. */
  flip(from = 0): void {
    for (let i = from; i < this.index.length; i += 3) {
      const b = this.index[i + 1];
      this.index[i + 1] = this.index[i + 2];
      this.index[i + 2] = b;
    }
  }

  /** Make the faces from `from` on point outward. */
  outward(from = 0): void {
    if (this.volume(from) < 0) this.flip(from);
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    g.setIndex(this.index);
    return g;
  }
}

/** A lofted body: a skin over its rings, closed at both ends. A ring of no size is one point, not a ring. */
const loft = (p: DesignPart): BufferGeometry => {
  const rings = loftRings(p, 64, 10);
  const soup = new Soup();
  const rows = rings.map((ring) => {
    if (outlineArea(ring.points) < TINY) {
      // Closed to a point, or squeezed flat to a line: keep its corners only when it still has a width.
      const [x0, y0] = ring.points[0];
      if (ring.points.every(([x, y]) => Math.abs(x - x0) < TINY && Math.abs(y - y0) < TINY)) return new Array<number>(ring.points.length).fill(soup.point(x0, y0, ring.z));
    }
    return ring.points.map(([x, y]) => soup.point(x, y, ring.z));
  });
  soup.skin(rows);
  if (rings.length) {
    const first = rings[0];
    const last = rings[rings.length - 1];
    if (outlineArea(first.points) >= TINY) soup.fan(rows[0], true);
    if (outlineArea(last.points) >= TINY) soup.fan(rows[rows.length - 1], false);
  }
  soup.outward();
  return soup.geometry();
};

/** A closed cross-section of [radius, z] points turned about Z. A point on the axis is one corner, not a ring. */
const turned = (profile: [number, number][], around: number): BufferGeometry => {
  const soup = new Soup();
  const rows = profile.map(([r, z]) => {
    if (r < TINY) return new Array<number>(around).fill(soup.point(0, 0, z));
    return Array.from({ length: around }, (_, j) => {
      const a = (j / around) * Math.PI * 2;
      return soup.point(r * Math.cos(a), r * Math.sin(a), z);
    });
  });
  soup.skin(rows, true);
  soup.outward();
  return soup.geometry();
};

/**
 * A wing: a skin from section to section along each drawn half, closed at the tip, and at the root when only
 * one side is drawn (the two halves of a whole wing close each other). A tip of no chord is one point.
 */
const wing = (p: DesignPart): BufferGeometry => {
  const per = 20;
  const halves = wingHalves(p, per);
  const soup = new Soup();
  const at = (i: number) => new Vector3().fromArray(soup.positions, i * 3);
  /** The flat end of a half at a section: strips between the upper and the lower surface. */
  const cap = (row: number[], outX: number): void => {
    const from = soup.index.length;
    const under = (k: number) => row[2 * per - k];
    soup.tri(row[0], row[1], under(1));
    for (let k = 1; k < per - 1; k += 1) {
      soup.tri(row[k], row[k + 1], under(k + 1));
      soup.tri(row[k], under(k + 1), under(k));
    }
    soup.tri(row[per - 1], row[per], under(per - 1));
    // An end looks along the span, away from the wing.
    const mid = Math.floor(per / 2);
    const a = at(row[mid]);
    const n = at(row[mid + 1]).sub(a).cross(at(under(mid + 1)).sub(a));
    if (n.x * outX < 0) soup.flip(from);
  };
  for (const half of halves) {
    const from = soup.index.length;
    const rows = half.map((station) =>
      station.chord < TINY ? new Array<number>(station.points.length).fill(soup.point(...station.points[0])) : station.points.map((pt) => soup.point(...pt))
    );
    soup.skin(rows);
    // The skin turns one way on the right half and the other on the left: the upper surface must look up,
    // from the lower surface towards the upper one.
    const mid = Math.floor(per / 2);
    const a = at(rows[0][mid]);
    const n = at(rows[0][mid + 1]).sub(a).cross(at(rows[1][mid + 1]).sub(a));
    if (n.dot(a.clone().sub(at(rows[0][2 * per - mid]))) < 0) soup.flip(from);
    const side = Math.sign(half[half.length - 1].x - half[0].x) || 1;
    if (half[half.length - 1].chord >= TINY) cap(rows[rows.length - 1], side);
    if (halves.length === 1) cap(rows[0], -side);
    // A whole wing's halves are open at the root, a flat cut through the origin, which adds no volume: the
    // check still holds for each half by itself.
    soup.outward(from);
  }
  return soup.geometry();
};

/** A bar along a path, round or with a section of its own, closed at both ends. */
const pipe = (p: DesignPart): BufferGeometry => {
  const steps = pipeSteps(p, (p.path?.length ?? 0) > 24 ? 0.6 : 1.6);
  const [w, h] = pipeHalf(p);
  const outline = superRing(2, 2, p.section ? (p.power ?? 6) : 2, 0, 0, p.section ? 28 : 18);
  const soup = new Soup();
  const rows = steps.map((s) =>
    outline.map(([x, y]) => soup.point(...([0, 1, 2].map((c) => s.at[c] + (s.side[c] * x * w + s.up[c] * y * h) * s.scale) as [number, number, number])))
  );
  soup.skin(rows);
  if (rows.length) {
    soup.fan(rows[0], true);
    soup.fan(rows[rows.length - 1], false);
  }
  soup.outward();
  return soup.geometry();
};

/**
 * The edge a real part has. Nothing made is dead sharp, and it is the light caught on the edges that makes a shape
 * read as solid, so a part that does not say gets a hairline one: a small share of its thinnest side.
 */
const edgeOf = (p: DesignPart, thin: number): number => Math.min(p.round ?? Math.min(thin * 0.07, 2.4), thin / 2 - 1e-3);

/** A cylinder or tube wall's outline with its corners broken by `c`: [radius, z] points. */
const rounded = (corners: [number, number][], c: number, steps: number): [number, number][] => {
  const out: [number, number][] = [];
  const n = corners.length;
  corners.forEach((at, i) => {
    const from = corners[(i + n - 1) % n];
    const to = corners[(i + 1) % n];
    // A corner on the axis is the middle of a flat end, not an edge.
    if (at[0] < TINY) {
      out.push(at);
      return;
    }
    const near = (other: [number, number]): [number, number] => {
      const d = Math.hypot(other[0] - at[0], other[1] - at[1]) || 1;
      const k = Math.min(c, d * 0.45) / d;
      return [at[0] + (other[0] - at[0]) * k, at[1] + (other[1] - at[1]) * k];
    };
    const a = near(from);
    const b = near(to);
    for (let k = 0; k <= steps; k += 1) {
      const t = k / steps;
      out.push([(1 - t) ** 2 * a[0] + 2 * t * (1 - t) * at[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * at[1] + t * t * b[1]]);
    }
  });
  return out;
};

const build = (p: DesignPart): BufferGeometry => {
  const r = p.radius ?? 1;
  const h = p.height ?? 1;
  switch (p.kind) {
    case 'box': {
      const [x, y, z] = p.size ?? [1, 1, 1];
      const edge = edgeOf(p, Math.min(x, y, z));
      return edge > 0 ? new RoundedBoxGeometry(x, y, z, p.round ? 4 : 2, edge) : new BoxGeometry(x, y, z);
    }
    case 'cylinder':
      if (!p.sides) {
        const top = p.radiusTop ?? r;
        const edge = edgeOf(p, Math.min(h, r * 2, (top || r) * 2));
        return turned(rounded([[0, -h / 2], [r, -h / 2], [top, h / 2], [0, h / 2]], edge, p.round ? 5 : 1), r > 60 ? 80 : 48);
      }
      return upright(new CylinderGeometry(p.radiusTop ?? r, r, h, p.sides));
    case 'cone':
      return upright(new CylinderGeometry(0, r, h, p.sides ?? 56));
    case 'sphere':
      return upright(new SphereGeometry(r, 48, 24));
    case 'capsule':
      return upright(new CapsuleGeometry(r, Math.max(0, h - 2 * r), 10, 40));
    case 'torus':
      return new TorusGeometry(r, p.tubeRadius ?? r / 4, 20, 72);
    case 'tube': {
      const inner = p.innerRadius ?? r * 0.8;
      const wall: [number, number][] = [[inner, -h / 2], [r, -h / 2], [r, h / 2], [inner, h / 2]];
      return turned(p.sides ? wall : rounded(wall, edgeOf(p, Math.min(h, r - inner)), p.round ? 4 : 1), p.sides ?? 64);
    }
    case 'lathe':
      return turned(
        outlineOf(p).map(([pr, z]) => [Math.max(0, pr), z] as [number, number]),
        64
      );
    case 'extrude': {
      const shape = new Shape(outlineOf(p).map(([x, y]) => new Vector2(x, y)));
      for (const hole of p.holes ?? []) {
        const cut = new Path();
        if (hole.d) cut.absarc(hole.x, hole.y, hole.d / 2, 0, Math.PI * 2, true);
        else {
          const w = (hole.w ?? 0) / 2;
          const d = (hole.h ?? 0) / 2;
          cut.moveTo(hole.x - w, hole.y - d);
          cut.lineTo(hole.x - w, hole.y + d);
          cut.lineTo(hole.x + w, hole.y + d);
          cut.lineTo(hole.x + w, hole.y - d);
          cut.closePath();
        }
        shape.holes.push(cut);
      }
      const { min, max } = localBounds(p);
      const edge = edgeOf(p, Math.min(h, max[0] - min[0], max[1] - min[1]));
      // The bevel is taken out of the plate, not added to it, so the size stays the one written.
      return new ExtrudeGeometry(shape, { depth: h - edge * 2, bevelEnabled: edge > 0, bevelThickness: edge, bevelSize: edge, bevelOffset: -edge, bevelSegments: p.round ? 3 : 1, curveSegments: 24 }).translate(0, 0, -h / 2 + edge);
    }
    case 'loft':
      return loft(p);
    case 'wing':
      return wing(p);
    case 'pipe':
      return pipe(p);
    default:
      return new BoxGeometry(1, 1, 1);
  }
};

/**
 * The part's triangles with hard edges kept hard: positions and normals only, three corners per face. A shape
 * that cannot be built becomes a small block, never a throw.
 */
export const partGeometry = (p: DesignPart): BufferGeometry => {
  let geometry: BufferGeometry;
  try {
    geometry = build(p);
    if (!geometry.getAttribute('position')?.count) throw new Error('empty');
  } catch {
    geometry = new BoxGeometry(1, 1, 1);
  }
  const creased = toCreasedNormals(geometry, CREASE);
  if (creased !== geometry) geometry.dispose();
  creased.deleteAttribute('uv');
  return creased;
};

/** Six times the volume a three-corners-per-face shape encloses: negative when its faces point inward. */
export const signedVolume = (geometry: BufferGeometry): number => {
  const pos = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const count = index ? index.count : pos.count;
  const at = (i: number) => (index ? index.getX(i) : i);
  let sum = 0;
  for (let i = 0; i + 2 < count; i += 3) {
    const a = at(i);
    const b = at(i + 1);
    const c = at(i + 2);
    sum +=
      pos.getX(a) * (pos.getY(b) * pos.getZ(c) - pos.getZ(b) * pos.getY(c)) -
      pos.getY(a) * (pos.getX(b) * pos.getZ(c) - pos.getZ(b) * pos.getX(c)) +
      pos.getZ(a) * (pos.getX(b) * pos.getY(c) - pos.getY(b) * pos.getX(c));
  }
  return sum;
};

/**
 * Construction lines for a smooth shape, which has no edges of its own to draw: the frames and stringers of a
 * lofted body, the ribs and spars of a wing, the meridians of a turned shape. Pairs of points, or null when the
 * shape's own edges already say enough. Shown in the looks that draw with light, not in the blueprint.
 */
export const partGuides = (p: DesignPart): number[] | null => {
  const out: number[] = [];
  const line = (pts: [number, number, number][], closed: boolean): void => {
    for (let i = 0; i + 1 < pts.length; i += 1) out.push(...pts[i], ...pts[i + 1]);
    if (closed && pts.length > 2) out.push(...pts[pts.length - 1], ...pts[0]);
  };
  if (p.kind === 'loft') {
    const steps = 10;
    const around = 64;
    const rings = loftRings(p, around, steps);
    if (!rings.length) return null;
    // A frame at every written section, and eight stringers from end to end.
    const curved = p.smooth !== false && (p.sections?.length ?? 0) > 2;
    for (let i = 0; i < rings.length; i += curved ? steps : 1) {
      if (outlineArea(rings[i].points) >= TINY) line(rings[i].points.map(([x, y]) => [x, y, rings[i].z]), true);
    }
    for (let j = 0; j < around; j += around / 8) line(rings.map((r) => [r.points[j][0], r.points[j][1], r.z]), false);
  } else if (p.kind === 'wing') {
    const per = 20;
    for (const half of wingHalves(p, per)) {
      const root = half[0];
      const tip = half[half.length - 1];
      if (half.length === 2) {
        // Ribs between root and tip: the skin runs straight from one to the other, so a rib is their blend.
        for (const s of [0.2, 0.4, 0.6, 0.8]) line(root.points.map((a, k) => [a[0] + (tip.points[k][0] - a[0]) * s, a[1] + (tip.points[k][1] - a[1]) * s, a[2] + (tip.points[k][2] - a[2]) * s]), true);
      } else {
        for (const station of half.slice(1, -1)) line(station.points, true);
      }
      // The leading edge and a spar a third of the way back, over and under.
      for (const k of [0, 7, 2 * per - 7]) line(half.map((station) => station.points[k]), false);
    }
  } else if (p.kind === 'lathe') {
    const profile = outlineOf(p);
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      line(profile.map(([r, z]) => [Math.max(0, r) * Math.cos(a), Math.max(0, r) * Math.sin(a), z]), true);
    }
  } else if (p.kind === 'sphere') {
    const r = p.radius ?? 1;
    const circle = (f: (c: number, s: number) => [number, number, number]) => line(Array.from({ length: 48 }, (_, i) => f(Math.cos((i / 48) * Math.PI * 2) * r, Math.sin((i / 48) * Math.PI * 2) * r)), true);
    circle((c, s) => [c, s, 0]);
    circle((c, s) => [c, 0, s]);
    circle((c, s) => [0, c, s]);
  } else return null;
  return out.length ? out : null;
};
