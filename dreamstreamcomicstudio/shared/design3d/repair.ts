// Mistakes that have one right answer are put right, and said, rather than sent back: a ring of copies turned about
// the wrong centre, and a part left hanging a little way off what it belongs to. Anything that needs judgement is
// left for the review to raise.

import { clustersOf, nearestOf, newMeter, solidsOf, touchTolerance, type Cluster, type Meter, type Solid } from './measure.js';
import { solveDesign, type Mat4, type SolvedDesign } from './solve.js';
import type { DesignComponent, DesignPart, DesignScene, Vec3 } from './spec.js';

type Placed = Pick<DesignPart, 'id' | 'name' | 'position' | 'parent' | 'attach' | 'repeat'>;

/** A move in the design's axes, as a move in the axes a part is placed in. */
const intoAxes = (m: Mat4 | undefined, v: Vec3): Vec3 => (m ? [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[4] * v[0] + m[5] * v[1] + m[6] * v[2], m[8] * v[0] + m[9] * v[1] + m[10] * v[2]] : v);

const plus = (a: Vec3 | undefined, b: Vec3): Vec3 => [0, 1, 2].map((k) => Math.round(((a?.[k] ?? 0) + b[k]) * 100) / 100) as Vec3;

export interface Repaired {
  scene: DesignScene;
  solved: SolvedDesign;
  solids: Solid[];
  /** The groups of parts joined to each other, the main body first. */
  clusters: Cluster[];
  /** What was changed, for the model to know. */
  notes: string[];
}

const looseCopies = (scene: DesignScene, meter: Meter): number => {
  const solved = solveDesign(scene);
  const [, ...rest] = clustersOf(solidsOf(solved, meter), touchTolerance(solved));
  return rest.reduce((sum, c) => sum + c.solids.length, 0);
};

/** The farthest a part is moved to meet what it belongs to, as a share of the design's largest side. */
const REACH = 0.16;
/** More loose groups than this are not put right one by one. */
const MOST_LOOSE = 40;

export const repairDesign = (input: DesignScene): Repaired => {
  let scene = input;
  const notes: string[] = [];

  // A part repeated in a ring turns about its parent's origin. Written at a wheel's own centre with no parent, its
  // copies fly round the whole design instead. When turning about itself leaves fewer pieces loose, that was meant.
  const rings = scene.parts.filter((p) => p.repeat?.type === 'radial' && !p.repeat.about && !p.parent && !p.attach && !p.of && p.position?.some((n) => n !== 0));
  if (rings.length) {
    const meter = newMeter(1_000_000);
    let loose = looseCopies(scene, meter);
    // Each try places and joins up the whole design again: fewer tries on a very large one.
    const placed = scene.parts.reduce((n, p) => n + (p.repeat && p.repeat.type !== 'mirror' ? p.repeat.count : 1), 0);
    const tries = Math.min(12, Math.max(2, Math.floor(5000 / placed)));
    for (const ring of loose ? rings.slice(0, tries) : []) {
      const parts = scene.parts.map((p): DesignPart => (p.id === ring.id && p.repeat?.type === 'radial' ? { ...p, repeat: { ...p.repeat, about: 'self' } } : p));
      if (meter.spent > meter.most) break;
      const after = looseCopies({ ...scene, parts }, meter);
      if (after < loose) {
        loose = after;
        scene = { ...scene, parts };
        notes.push(`${ring.name}: its ${ring.repeat?.type === 'radial' ? ring.repeat.count : ''} copies were turning about the design's origin and hung in the air; they now turn about their own centre (repeat.about:"self").`);
      }
    }
  }

  let solved = solveDesign(scene);
  const meter = newMeter();
  let solids = solidsOf(solved, meter);
  let clusters = clustersOf(solids, touchTolerance(solved));
  for (let pass = 0; pass < 3; pass += 1) {
    const tol = touchTolerance(solved);
    const [main, ...loose] = clusters;
    // Pieces all over the place are not a slip: the layout itself is wrong, and the review says so.
    if (!main || !loose.length || loose.length > MOST_LOOSE) break;
    const reach = Math.max(...solved.size) * REACH;
    const moves = new Map<string, Vec3>();
    const frames = new Map(solved.frames.map((f) => [f.component.id, f]));
    const byId = new Map(solved.parts.map((p) => [p.part.id, p]));
    for (const group of loose) {
      const hit = nearestOf(group.solids, main.solids);
      if (!hit || hit.gap.distance > reach) continue;
      const inGroup = new Set(group.solids.map((s) => s.part.id));
      const owners = new Set<string>();
      let whole = true;
      for (const s of group.solids) {
        const frame = s.part.of ? frames.get(s.part.of) : undefined;
        const component = frame?.component;
        // The first copy speaks for the rest: they follow it. For a component, that is its first whole copy.
        const each = frame ? (byId.get(s.part.id)?.instances.length ?? 1) / Math.max(1, frame.matrices.length) : 1;
        if (Math.floor(s.copy / Math.max(1, each)) !== 0) whole = false;
        const item: Placed = component ?? s.part;
        const holder = item.attach?.to ?? item.parent;
        if (component?.on) whole = false;
        if (!holder || !inGroup.has(holder)) owners.add(item.id);
      }
      if (!whole) continue;
      // A hair past touching, so that it is truly joined.
      const k = 1 + Math.min(1, tol) / Math.max(hit.gap.distance, 0.01);
      const move = hit.gap.move.map((v) => v * k) as Vec3;
      let moved = 0;
      for (const id of owners) {
        const item: Placed | undefined = frames.get(id)?.component ?? byId.get(id)?.part;
        if (!item || moves.has(id)) continue;
        const holder = item.attach?.to ?? item.parent;
        const axes = holder ? (frames.get(holder)?.matrices[0] ?? byId.get(holder)?.instances[0]?.matrix) : undefined;
        moves.set(id, intoAxes(axes, move));
        moved += 1;
      }
      if (moved) notes.push(`${[...new Set(group.solids.map((s) => frames.get(s.part.of ?? '')?.component.name ?? s.part.name))].slice(0, 3).join(', ')} hung ${Math.round(hit.gap.distance * 10) / 10} mm off ${hit.to.part.name}; moved by [${move.map((v) => Math.round(v * 10) / 10).join(', ')}] to meet it.`);
    }
    if (!moves.size) break;
    const shift = <T extends DesignPart | DesignComponent>(item: T): T => {
      const v = moves.get(item.id);
      if (!v) return item;
      return item.attach ? { ...item, attach: { ...item.attach, offset: plus(item.attach.offset, v) } } : { ...item, position: plus(item.position, v) };
    };
    scene = { ...scene, parts: scene.parts.map(shift), ...(scene.components ? { components: scene.components.map(shift) } : {}) };
    solved = solveDesign(scene);
    solids = solidsOf(solved, meter);
    clusters = clustersOf(solids, touchTolerance(solved));
  }
  return { scene, solved, solids, clusters, notes };
};
