import type { DesignPartKind, Vec3 } from '../spec.js';
import type { Mat4, SolvedDesign, SolvedPart } from '../solve.js';

// Which way thrust points. A motor, fan or nozzle pushes along its own axis, which for the round shapes is the
// part's own Z until it is turned. The flight, aerodynamics and structure engines all ask the same question.

/** A thruster leaning more than 60° from upright pushes the craft along; it does not hold it up. */
const UPRIGHT_SHARE = 0.5;

/** Shapes whose own Z is the line a motor, fan or nozzle pushes along. */
const AXIAL: ReadonlySet<DesignPartKind> = new Set(['cylinder', 'cone', 'capsule', 'tube', 'torus', 'lathe', 'loft']);

/** The line a placed thruster pushes along, in the design, or null when its shape has no axis to read. */
export const thrustLine = (kind: DesignPartKind, matrix: Mat4): Vec3 | null => (AXIAL.has(kind) ? [matrix[8], matrix[9], matrix[10]] : null);

export interface Lifter {
  part: SolvedPart;
  /** Where this copy stands, seen from above. */
  x: number;
  y: number;
  /** Grams of its thrust that hold the craft up. */
  thrust: number;
}

/** Every copy of a thruster that pushes upward. A shape with no axis to read is taken to point up. */
export const lifters = (solved: SolvedDesign): Lifter[] =>
  solved.parts.flatMap((p) => {
    const grams = p.part.specs?.thrustG;
    if (!grams) return [];
    return p.instances.flatMap((i) => {
      const line = thrustLine(p.part.kind, i.matrix);
      const up = line ? Math.abs(line[2]) : 1;
      return up >= UPRIGHT_SHARE ? [{ part: p, x: i.center[0], y: i.center[1], thrust: grams * up }] : [];
    });
  });
