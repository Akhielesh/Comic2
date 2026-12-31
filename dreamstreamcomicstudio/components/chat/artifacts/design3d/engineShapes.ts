import { Box3, BufferGeometry, EdgesGeometry, Float32BufferAttribute } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { SolvedPart } from '../../../../shared/design3d/solve';
import type { DesignPart } from '../../../../shared/design3d/spec';
import { cutGeometry, featureEdges, insideTest, placedCutters } from './engineCuts';
import { partGeometry, partGuides } from './geometry';

// One part's shape, ready to draw: its triangles (with its openings cut out), its edges, its construction
// lines and its box. A shape is built once and shared by every copy of the part, and kept from one version of
// a design to the next while the part's shape stays the same, so a change by the AI rebuilds only what changed.

/** Edges where the surface turns by more than this many degrees are drawn. */
const EDGE_DEGREES = 28;

export interface Shape {
  key: string;
  geometry: BufferGeometry;
  edges: BufferGeometry;
  /** Construction lines of a smooth shape, or null. */
  guides: BufferGeometry | null;
  box: Box3;
  /** For picking: made the first time a pointer comes near. */
  bvh: MeshBVH | null;
}

const FORM_KEYS = ['kind', 'size', 'radius', 'radiusTop', 'innerRadius', 'tubeRadius', 'height', 'sides', 'round', 'profile', 'smooth', 'sections', 'span', 'rootChord', 'tipChord', 'sweep', 'dihedral', 'twist', 'thickness', 'camber', 'side', 'holes', 'path'] as const;

const formOf = (p: DesignPart): unknown[] => FORM_KEYS.map((k) => p[k] ?? null);

/** What decides a part's shape, as text: two parts with the same key have the same triangles. */
export const shapeKey = (sp: SolvedPart): string => JSON.stringify([formOf(sp.part), (sp.cuts ?? []).map((c) => [formOf(c.part), c.matrices])]);

export const buildShape = (sp: SolvedPart, key: string): Shape => {
  const base = partGeometry(sp.part);
  let geometry = base;
  let edges: BufferGeometry | null = null;
  let guideList = partGuides(sp.part);
  if (sp.cuts?.length) {
    let cutters: BufferGeometry[] = [];
    try {
      cutters = placedCutters(sp.cuts);
      const cut = cutGeometry(base, cutters);
      if (cut) {
        geometry = cut;
        edges = featureEdges(cut, EDGE_DEGREES);
        base.dispose();
        if (guideList) {
          // A construction line does not cross an opening.
          const inside = insideTest(cutters);
          const kept: number[] = [];
          for (let i = 0; i + 5 < guideList.length; i += 6) {
            if (!inside((guideList[i] + guideList[i + 3]) / 2, (guideList[i + 1] + guideList[i + 4]) / 2, (guideList[i + 2] + guideList[i + 5]) / 2)) kept.push(...guideList.slice(i, i + 6));
          }
          guideList = kept.length ? kept : null;
        }
      }
    } catch {
      // The openings could not be cut: the part is drawn whole.
      geometry = base;
      edges = null;
    }
    for (const c of cutters) c.dispose();
  }
  edges ??= new EdgesGeometry(geometry, EDGE_DEGREES);
  let guides: BufferGeometry | null = null;
  if (guideList) {
    guides = new BufferGeometry();
    guides.setAttribute('position', new Float32BufferAttribute(guideList, 3));
  }
  geometry.computeBoundingBox();
  return { key, geometry, edges, guides, box: (geometry.boundingBox as Box3).clone(), bvh: null };
};

export const shapeBvh = (shape: Shape): MeshBVH => {
  // `indirect` leaves the triangles in their own order, so nothing drawn from them changes.
  shape.bvh ??= new MeshBVH(shape.geometry, { indirect: true });
  return shape.bvh;
};

export const disposeShape = (shape: Shape): void => {
  shape.geometry.dispose();
  shape.edges.dispose();
  shape.guides?.dispose();
  shape.bvh = null;
};
