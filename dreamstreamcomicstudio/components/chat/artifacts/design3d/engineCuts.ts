import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Float32BufferAttribute, Matrix4, Ray, Vector3 } from 'three';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import { MeshBVH } from 'three-mesh-bvh';
import type { DesignPart } from '../../../../shared/design3d/spec';
import type { Mat4 } from '../../../../shared/design3d/solve';
import { partGeometry } from './geometry';

// Openings: the shapes a design cuts out of a part (an intake, a window, a row of vents), taken out of the
// part's triangles once, in the part's own axes, so every copy of the part shows them. The cut is done by
// three-bvh-csg, which can fail on awkward shapes; a cut that fails is left out and the part is drawn without
// it, never dropped. A cut shape's edges cannot be found the usual way (a cut leaves faces whose corners sit
// part-way along a neighbour's edge), so `featureEdges` finds them by what lies across each edge instead.

export interface PartCut {
  part: DesignPart;
  matrices: Mat4[];
}

/** Past this many triangles a part is drawn uncut, and past this many openings the rest are left out: the cut would hold the page for too long. */
const MAX_TRIANGLES = 90_000;
const MAX_CUTS = 96;

/** Turn every face of a three-corners-per-face shape inside out (after it was mirrored). */
const flipFaces = (g: BufferGeometry): void => {
  for (const name of ['position', 'normal']) {
    const attr = g.getAttribute(name);
    if (!attr) continue;
    for (let i = 0; i + 2 < attr.count; i += 3) {
      const [x, y, z] = [attr.getX(i + 1), attr.getY(i + 1), attr.getZ(i + 1)];
      attr.setXYZ(i + 1, attr.getX(i + 2), attr.getY(i + 2), attr.getZ(i + 2));
      attr.setXYZ(i + 2, x, y, z);
    }
  }
};

/** Positions and normals only, three corners per face, with faces of no area taken out. Null when nothing is left. */
const tidy = (g: BufferGeometry): BufferGeometry | null => {
  const flat = g.index ? g.toNonIndexed() : g;
  const pos = flat.getAttribute('position');
  const nor = flat.getAttribute('normal');
  if (!pos || !nor) return null;
  const outP: number[] = [];
  const outN: number[] = [];
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    const area = b.sub(a).cross(c.sub(a)).lengthSq();
    if (!(area > 1e-16)) continue;
    for (let k = 0; k < 3; k += 1) {
      outP.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k));
      outN.push(nor.getX(i + k), nor.getY(i + k), nor.getZ(i + k));
    }
  }
  if (flat !== g) flat.dispose();
  if (!outP.length || outP.some((n) => !Number.isFinite(n))) return null;
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(outP, 3));
  out.setAttribute('normal', new Float32BufferAttribute(outN, 3));
  return out;
};

/** Each opening's shape where it sits in the part's own axes, one per copy. The caller disposes them. */
export const placedCutters = (cuts: readonly PartCut[]): BufferGeometry[] => {
  const out: BufferGeometry[] = [];
  const m = new Matrix4();
  for (const cut of cuts) {
    const shape = partGeometry(cut.part);
    for (const matrix of cut.matrices) {
      if (out.length >= MAX_CUTS) break;
      const placed = shape.clone().applyMatrix4(m.fromArray(matrix));
      // A mirrored copy is inside out until its faces are turned back.
      if (m.determinant() < 0) flipFaces(placed);
      out.push(placed);
    }
    shape.dispose();
  }
  return out;
};

/**
 * The part's shape with its openings cut out, or null when no cut could be made (the caller then draws `base`
 * as it is). `base` and the cutters are not changed.
 */
export const cutGeometry = (base: BufferGeometry, cutters: readonly BufferGeometry[]): BufferGeometry | null => {
  if (!cutters.length || base.getAttribute('position').count / 3 > MAX_TRIANGLES) return null;
  const evaluator = new Evaluator();
  evaluator.attributes = ['position', 'normal'];
  evaluator.useGroups = false;
  let current = new Brush(base.clone());
  current.updateMatrixWorld();
  let made = 0;
  for (const cutter of cutters) {
    const tool = new Brush(cutter);
    tool.updateMatrixWorld();
    try {
      const next = evaluator.evaluate(current, tool, SUBTRACTION);
      const count = next.geometry.getAttribute('position')?.count ?? 0;
      if (count >= 9 && count / 3 <= MAX_TRIANGLES * 2) {
        current.geometry.dispose();
        current.disposeCacheData();
        current = next;
        made += 1;
      } else {
        // Nothing would be left of the part: an opening cannot swallow the part it is in.
        next.geometry.dispose();
      }
    } catch {
      // This one opening could not be cut: the part keeps the others.
    }
    tool.disposeCacheData();
  }
  const result = made ? tidy(current.geometry) : null;
  current.disposeCacheData();
  current.geometry.dispose();
  return result;
};

/** A test for "is this point inside one of these closed shapes": lines that cross an opening are left out with it. */
export const insideTest = (shapes: readonly BufferGeometry[]): ((x: number, y: number, z: number) => boolean) => {
  const trees = shapes.map((g) => {
    g.computeBoundingBox();
    return { box: g.boundingBox as Box3, bvh: null as MeshBVH | null, g };
  });
  const ray = new Ray();
  // A direction no face is likely to lie along.
  ray.direction.set(0.5377, 0.2671, 0.7996).normalize();
  return (x, y, z) => {
    ray.origin.set(x, y, z);
    for (const t of trees) {
      if (!t.box.containsPoint(ray.origin)) continue;
      t.bvh ??= new MeshBVH(t.g, { indirect: true });
      // Inside a closed shape, a line to far away crosses its surface an odd number of times.
      if (t.bvh.raycast(ray, DoubleSide).length % 2 === 1) return true;
    }
    return false;
  };
};

const key = (x: number, y: number, z: number, q: number): string => `${Math.round(x / q)},${Math.round(y / q)},${Math.round(z / q)}`;

/**
 * The lines to draw on a shape: every edge where the surface turns by more than `degrees`, and every open
 * border. Works on a cut shape, where a face's corner may sit part-way along its neighbour's edge: an edge
 * with no exact twin is judged by the faces that touch its middle.
 */
export const featureEdges = (geometry: BufferGeometry, degrees: number): BufferGeometry => {
  const pos = geometry.getAttribute('position');
  const faces = Math.floor(pos.count / 3);
  const cosLimit = Math.cos((degrees * Math.PI) / 180);
  geometry.computeBoundingBox();
  const size = geometry.boundingBox ? geometry.boundingBox.getSize(new Vector3()).length() : 1;
  const q = Math.max(size * 2e-6, 1e-7);
  const tol = Math.max(size * 2e-5, 1e-6);

  const normals = new Float32Array(faces * 3);
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const n = new Vector3();
  for (let f = 0; f < faces; f += 1) {
    a.fromBufferAttribute(pos, f * 3);
    b.fromBufferAttribute(pos, f * 3 + 1);
    c.fromBufferAttribute(pos, f * 3 + 2);
    n.crossVectors(b.sub(a), c.sub(a)).normalize();
    normals.set([n.x, n.y, n.z], f * 3);
  }
  const agree = (f: number, g: number): boolean => normals[f * 3] * normals[g * 3] + normals[f * 3 + 1] * normals[g * 3 + 1] + normals[f * 3 + 2] * normals[g * 3 + 2] > cosLimit;
  /** One of two faces that meet at a hard edge draws it: the one whose normal sorts first. */
  const first = (f: number, g: number): boolean => {
    for (let k = 0; k < 3; k += 1) {
      const d = normals[f * 3 + k] - normals[g * 3 + k];
      if (Math.abs(d) > 1e-6) return d > 0;
    }
    return f < g;
  };

  // Edges by their two ends, whichever way round.
  const byEnds = new Map<string, number[]>();
  for (let f = 0; f < faces; f += 1) {
    for (let e = 0; e < 3; e += 1) {
      const i = f * 3 + e;
      const j = f * 3 + ((e + 1) % 3);
      const ka = key(pos.getX(i), pos.getY(i), pos.getZ(i), q);
      const kb = key(pos.getX(j), pos.getY(j), pos.getZ(j), q);
      if (ka === kb) continue;
      const k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const list = byEnds.get(k);
      if (list) list.push(f * 3 + e);
      else byEnds.set(k, [f * 3 + e]);
    }
  }

  const out: number[] = [];
  const emit = (slot: number): void => {
    const f = Math.floor(slot / 3);
    const e = slot % 3;
    const i = f * 3 + e;
    const j = f * 3 + ((e + 1) % 3);
    out.push(pos.getX(i), pos.getY(i), pos.getZ(i), pos.getX(j), pos.getY(j), pos.getZ(j));
  };

  const lone: number[] = [];
  for (const list of byEnds.values()) {
    if (list.length === 1) lone.push(list[0]);
    else if (list.length === 2) {
      if (!agree(Math.floor(list[0] / 3), Math.floor(list[1] / 3))) emit(list[0]);
    } else if (list.some((s) => !agree(Math.floor(s / 3), Math.floor(list[0] / 3)))) emit(list[0]);
  }

  if (lone.length) {
    // `indirect` leaves the shape's own order of faces alone, so a face number here is a face number there.
    const bvh = new MeshBVH(geometry, { indirect: true });
    const mid = new Vector3();
    const hit = new Vector3();
    for (const slot of lone) {
      const f = Math.floor(slot / 3);
      const e = slot % 3;
      a.fromBufferAttribute(pos, f * 3 + e);
      b.fromBufferAttribute(pos, f * 3 + ((e + 1) % 3));
      mid.addVectors(a, b).multiplyScalar(0.5);
      let smooth = false;
      let other = -1;
      bvh.shapecast({
        intersectsBounds: (box) => box.distanceToPoint(mid) <= tol,
        intersectsTriangle: (tri, index) => {
          if (index === f) return false;
          tri.closestPointToPoint(mid, hit);
          if (hit.distanceToSquared(mid) > tol * tol) return false;
          if (agree(f, index)) {
            smooth = true;
            return true;
          }
          if (other < 0) other = index;
          return false;
        }
      });
      if (smooth) continue;
      if (other < 0 || first(f, other)) emit(slot);
    }
  }

  const edges = new BufferGeometry();
  edges.setAttribute('position', new BufferAttribute(new Float32Array(out), 3));
  return edges;
};
