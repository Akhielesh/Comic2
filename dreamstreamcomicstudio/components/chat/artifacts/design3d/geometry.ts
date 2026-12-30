import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Path,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DesignPart } from '../../../../shared/design3d/spec';
import { loftRings, outlineArea, outlineOf } from '../../../../shared/design3d/shapes';

// A part's shape as triangles, in the part's own axes: Z up, centred the way shared/design3d/solve.ts
// localBounds measures it. three.js builds round shapes along Y, so those are turned onto Z here, once,
// and every placement after that is the solver's matrix alone.

const HALF_TURN = Math.PI / 2;
/** Faces that meet at more than this angle keep a hard edge; shallower ones shade as one curved surface. */
const CREASE = 0.7;

const upright = <T extends BufferGeometry>(g: T): T => g.rotateX(HALF_TURN) as T;

/** A lofted body: a skin over its rings, closed at both ends. */
const loft = (p: DesignPart): BufferGeometry => {
  const rings = loftRings(p, 56, 8);
  const around = rings[0]?.points.length ?? 0;
  const positions: number[] = [];
  const index: number[] = [];
  for (const ring of rings) for (const [x, y] of ring.points) positions.push(x, y, ring.z);
  for (let i = 0; i + 1 < rings.length; i += 1) {
    for (let j = 0; j < around; j += 1) {
      const a = i * around + j;
      const b = i * around + ((j + 1) % around);
      index.push(a, b, b + around, a, b + around, a + around);
    }
  }
  const cap = (ringIndex: number, flip: boolean) => {
    const ring = rings[ringIndex];
    if (outlineArea(ring.points) < 1e-6) return;
    const centre = positions.length / 3;
    const cx = ring.points.reduce((sum, pt) => sum + pt[0], 0) / around;
    const cy = ring.points.reduce((sum, pt) => sum + pt[1], 0) / around;
    positions.push(cx, cy, ring.z);
    for (let j = 0; j < around; j += 1) {
      const a = ringIndex * around + j;
      const b = ringIndex * around + ((j + 1) % around);
      if (flip) index.push(centre, b, a);
      else index.push(centre, a, b);
    }
  };
  if (rings.length) {
    cap(0, true);
    cap(rings.length - 1, false);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
};

const build = (p: DesignPart): BufferGeometry => {
  const r = p.radius ?? 1;
  const h = p.height ?? 1;
  switch (p.kind) {
    case 'box': {
      const [x, y, z] = p.size ?? [1, 1, 1];
      return p.round ? new RoundedBoxGeometry(x, y, z, 4, Math.min(p.round, Math.min(x, y, z) / 2 - 1e-3)) : new BoxGeometry(x, y, z);
    }
    case 'cylinder':
      return upright(new CylinderGeometry(p.radiusTop ?? r, r, h, p.sides ?? 48));
    case 'cone':
      return upright(new CylinderGeometry(0, r, h, p.sides ?? 48));
    case 'sphere':
      return upright(new SphereGeometry(r, 40, 20));
    case 'capsule':
      return upright(new CapsuleGeometry(r, Math.max(0, h - 2 * r), 8, 32));
    case 'torus':
      return new TorusGeometry(r, p.tubeRadius ?? r / 4, 16, 64);
    case 'tube': {
      const inner = p.innerRadius ?? r * 0.8;
      const outline = [new Vector2(inner, -h / 2), new Vector2(r, -h / 2), new Vector2(r, h / 2), new Vector2(inner, h / 2), new Vector2(inner, -h / 2)];
      return upright(new LatheGeometry(outline, p.sides ?? 48));
    }
    case 'lathe': {
      const pts = outlineOf(p).map(([pr, z]) => new Vector2(Math.max(0, pr), z));
      if (pts.length) pts.push(pts[0].clone());
      return upright(new LatheGeometry(pts, 48));
    }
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
      return new ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 24 }).translate(0, 0, -h / 2);
    }
    case 'loft':
      return loft(p);
    case 'pipe': {
      const points = (p.path ?? []).map(([x, y, z]) => new Vector3(x, y, z));
      const curve = new CatmullRomCurve3(points, false, 'catmullrom', 0.15);
      return new TubeGeometry(curve, Math.min(120, Math.max(8, (points.length - 1) * 12)), r, 12, false);
    }
    default:
      return new BoxGeometry(1, 1, 1);
  }
};

/** The part's triangles with hard edges kept hard. A shape three.js cannot build becomes a small block, never a throw. */
export const partGeometry = (p: DesignPart): BufferGeometry => {
  let geometry: BufferGeometry;
  try {
    geometry = build(p);
  } catch {
    geometry = new BoxGeometry(1, 1, 1);
  }
  const creased = toCreasedNormals(geometry, CREASE);
  if (creased !== geometry) geometry.dispose();
  return creased;
};

/** Shapes whose inside can be seen (open ends, thin walls), so both sides of every face are drawn. */
export const seenFromInside = (p: DesignPart): boolean => p.kind === 'pipe' || p.kind === 'lathe' || p.kind === 'tube' || p.repeat?.type === 'mirror';
