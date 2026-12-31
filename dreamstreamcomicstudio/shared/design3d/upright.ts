// "On top of the body" means up, however the body's shape was turned to lie down. A model says where a part goes in the
// design's own sense: top is up, front is -Y, an offset runs along X, Y and Z, and the part stands as it was turned,
// not as what it sits on was turned. The solver, though, places a part in the axes of what holds it, so that it moves
// and repeats with it. This turns the first into the second, once, when a part is written.

import type { DesignAxis, DesignFace, DesignRepeat, Vec3 } from './spec.js';
import { normalizeAttach, normalizeRepeat, normalizeTurn, normalizeVec3, slugId } from './normalize.js';
import { multiply, rotation, type Mat4 } from './solve.js';
import { turnsOf } from './components/kit.js';

type Raw = Record<string, unknown>;

const OUT: Record<DesignFace, Vec3> = { right: [1, 0, 0], left: [-1, 0, 0], back: [0, 1, 0], front: [0, -1, 0], top: [0, 0, 1], bottom: [0, 0, -1] };
const AXES: DesignAxis[] = ['x', 'y', 'z'];

const turnedBack = (m: Mat4): Mat4 => [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1];
const along = (m: Mat4, v: Vec3): Vec3 => [0, 1, 2].map((r) => Math.round((m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2]) * 1000) / 1000 || 0) as Vec3;
const nearestAxis = (v: Vec3): number => [0, 1, 2].reduce((a, b) => (Math.abs(v[b]) > Math.abs(v[a]) ? b : a), 0);
const faceFor = (v: Vec3): DesignFace => {
  const k = nearestAxis(v);
  return (['right', 'back', 'top'] as const)[k] && v[k] > 0 ? (['right', 'back', 'top'] as const)[k] : (['left', 'front', 'bottom'] as const)[k];
};

const repeatIn = (back: Mat4, rep: DesignRepeat): DesignRepeat => {
  if (rep.type === 'linear') return { ...rep, step: along(back, rep.step) };
  const unit: Vec3 = [0, 0, 0];
  unit[AXES.indexOf(rep.axis ?? 'z')] = 1;
  const v = along(back, unit);
  const k = nearestAxis(v);
  if (rep.type === 'mirror') return { type: 'mirror', axis: AXES[k] };
  // Turned about the same line seen from its other end, the copies run the other way.
  const flip = v[k] < 0 ? -1 : 1;
  return { ...rep, axis: AXES[k], ...(rep.start ? { start: rep.start * flip } : {}), ...(rep.sweep ? { sweep: rep.sweep * flip } : {}), ...(Array.isArray(rep.about) ? { about: along(back, rep.about) } : {}) };
};

export interface Held {
  holder?: string;
  rotation?: Vec3;
}

/**
 * Rewrites the placement of the items just written (`fresh`), from the design's sense into the axes of what holds
 * them. `known` gives, for everything in the design, what holds it and how it is turned.
 */
export const standUp = (items: Map<string, Raw>, fresh: ReadonlySet<string>, known: ReadonlyMap<string, Held>): void => {
  const world = new Map<string, Mat4>();
  const turnOf = (id: string, depth = 0): Mat4 => {
    const done = world.get(id);
    if (done) return done;
    const item = items.get(id);
    const held = known.get(id);
    if (depth > 24 || (!item && !held)) return rotation(undefined);
    let out: Mat4;
    // What was just written is turned as it says, whatever it sits on.
    if (item && fresh.has(id)) out = rotation(normalizeTurn(item.rotation ?? item.rotate));
    else {
      const holder = held?.holder;
      out = holder ? multiply(turnOf(holder, depth + 1), rotation(held?.rotation)) : rotation(held?.rotation);
    }
    world.set(id, out);
    return out;
  };
  for (const id of fresh) {
    const item = items.get(id);
    if (!item || item.on !== undefined || item.mount !== undefined) continue;
    const at = normalizeAttach(item.attach);
    const holder = at?.to ?? slugId(item.parent);
    if (!holder) continue;
    const under = turnOf(holder);
    if (under.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-9)) continue;
    const back = turnedBack(under);
    const own = multiply(back, turnOf(id));
    const turn = turnsOf([own[0], own[1], own[2]], [own[4], own[5], own[6]], [own[8], own[9], own[10]]);
    item.rotation = turn.some((n) => Math.abs(n) > 1e-3) ? turn : [0, 0, 0];
    if (at) item.attach = { ...at, face: faceFor(along(back, OUT[at.face])), ...(at.offset ? { offset: along(back, at.offset) } : {}) };
    else {
      const position = normalizeVec3(item.position ?? item.at);
      if (position) item.position = along(back, position);
      delete item.at;
    }
    const rep = normalizeRepeat(item.repeat ?? item.pattern);
    if (rep) item.repeat = repeatIn(back, rep);
  }
};
