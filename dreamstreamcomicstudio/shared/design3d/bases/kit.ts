// Bases: whole objects laid out by calculation. A base takes a few figures and returns components and parts in the
// same language a model writes, so everything in it can then be changed part by part. It is the difference between
// asking a model to recall sixty coordinates and giving it a sound machine to style.

import type { DesignEnvironment } from '../spec.js';
import { assemble } from '../components/index.js';
import { solveDesign } from '../solve.js';
import { tidied, type ParamSpec, type Values } from '../components/kit.js';

export interface BaseResult {
  title: string;
  components: Record<string, unknown>[];
  parts: Record<string, unknown>[];
  environment?: DesignEnvironment;
}

export interface BaseModule {
  use: string;
  also?: readonly string[];
  label: string;
  /** The knowledge table's name for what it makes. */
  object: string;
  about: string;
  params: Record<string, ParamSpec>;
  /** Figures that are the finished size along X (0), Y (1) or Z (2), everything counted. */
  fit?: Record<string, 0 | 1 | 2>;
  make: (v: Values) => BaseResult;
}

/** The size asked for is the size it comes out, probes, nozzles and winglets included: made, measured, and made again. */
const toSize = (b: BaseModule, v: Values): BaseResult => {
  let made = b.make(v);
  if (!b.fit) return made;
  const n = { ...v.n };
  for (let pass = 0; pass < 3; pass += 1) {
    const { size } = solveDesign(assemble(made.components, made.parts));
    let off = 0;
    for (const [name, axis] of Object.entries(b.fit)) {
      if (!v.n[name] || !size[axis]) continue;
      const share = v.n[name] / size[axis];
      off = Math.max(off, Math.abs(1 - share));
      n[name] *= share;
    }
    if (off < 0.003) break;
    made = b.make({ ...v, n: { ...n } });
  }
  return made;
};

/** A base's figures are written to a thousandth of a millimetre, as a component's are. */
export const defineBase = (b: BaseModule): BaseModule => ({
  ...b,
  make: (v) => {
    const made = toSize(b, v);
    return { ...made, components: tidied(made.components) as BaseResult['components'], parts: tidied(made.parts) as BaseResult['parts'] };
  }
});
