// A second pair of eyes. The engines say whether a design would work; the review says whether it is well made: that
// nothing floats, that what turns has room, that it has the proportions and the parts of the thing it claims to be,
// and that it is drawn as real components and not as bare blocks. Each finding says exactly what to do about it.
//
// `must` findings hold the design back; `should` findings are what would lift it.

import { aim, type Sweep } from './components/kit.js';
import { reportLevel, type EngineReport } from './engines.js';
import { knowledgeOf } from './knowledge.js';
import { clustersOf, holds, nearestOf, touchTolerance, type Cluster, type Solid } from './measure.js';
import { rotation, tidyNumber, transformPoint, type SolvedDesign } from './solve.js';
import type { DesignScene, Vec3 } from './spec.js';

export interface Finding {
  level: 'must' | 'should';
  text: string;
  parts: string[];
}

const names = (list: string[], most = 4): string => {
  const all = [...new Set(list)];
  return all.length > most ? `${all.slice(0, most).join(', ')} and ${all.length - most} more` : all.join(', ');
};
const at = (v: Vec3): string => `[${v.map((n) => Math.round(n * 10) / 10).join(', ')}]`;

/** What a hand-written part is called when the library has a proper one. */
const LIBRARY_WORDS: [RegExp, string, string[]][] = [
  [/\b(?:tyres?|tires?|wheels?|rims?|spokes?)\b/i, 'wheel', ['cylinder', 'torus', 'tube', 'box']],
  [/\b(?:propellers?|props?|rotor blades?)\b/i, 'propeller', ['box', 'cylinder', 'wing', 'extrude']],
  [/\bmotors?\b(?! ?(?:controller|mount|driver|plate|bracket))/i, 'motor (small, for propellers) or drive_motor', ['box', 'cylinder']],
  [/\bbatter(?:y|ies)|\bpack\b/i, 'battery_pack', ['box']],
  [/\bcameras?\b/i, 'camera', ['box', 'cylinder', 'sphere']],
  [/\b(?:shocks?|springs?|dampers?)\b/i, 'shock', ['cylinder', 'pipe']],
  [/\bfork (?:leg|tube)|front fork/i, 'fork', ['cylinder', 'pipe', 'box']],
  [/\b(?:gears?|sprockets?|pinions?)\b/i, 'gear', ['cylinder', 'extrude']],
  [/\bheat ?sinks?\b/i, 'heatsink', ['box']],
  [/\b(?:circuit board|pcb|flight controller|avionics)\b/i, 'circuit_board', ['box']],
  [/\bhead ?(?:light|lamp)s?\b/i, 'headlight', ['box', 'cylinder', 'sphere']],
  [/\b(?:seat|saddle)\b/i, 'seat', ['box']],
  [/\b(?:jet engine|ducted fan|edf|thruster)\b/i, 'ducted_fan', ['cylinder', 'tube']],
  [/\blanding (?:gear|legs?|skids?)\b/i, 'landing_gear', ['cylinder', 'box', 'pipe']],
  [/\b(?:display|screen|dashboard)\b/i, 'screen', ['box']],
  [/\bgrippers?|claws?\b/i, 'gripper', ['box']]
];

/** Which way a part belongs, by its name: 1 front, −1 back. */
const SIDE: [RegExp, 1 | -1][] = [
  [/\b(?:nose|headlight|headlamp|front wheel|front fork|windscreen|windshield|bow)\b/i, 1],
  [/\b(?:tail ?light|tail ?fin|tail|rear wheel|exhaust|stern|nozzle|rudder|pusher)\b/i, -1]
];

const inFrame = (solved: SolvedDesign, component: string, sweep: Sweep): { at: Vec3; dir: Vec3 }[] =>
  (solved.frames.find((f) => f.component.id === component)?.matrices ?? []).map((m) => {
    const c = transformPoint(m, sweep.at);
    const e = transformPoint(m, [sweep.at[0] + sweep.dir[0], sweep.at[1] + sweep.dir[1], sweep.at[2] + sweep.dir[2]]);
    return { at: c, dir: [e[0] - c[0], e[1] - c[1], e[2] - c[2]] };
  });

/** More turning things than this are not each checked for room: the rest are copies of these in any real machine. */
const MOST_DISCS = 64;

/** Points over the outer half of a turning disc. */
const discPoints = (at: Vec3, dir: Vec3, radius: number): { q: Vec3; r: number }[] => {
  const m = rotation(aim(dir));
  return [0.55, 0.66, 0.77, 0.88, 0.97].flatMap((f) =>
    Array.from({ length: 40 }, (_, i) => {
      const a = (i / 40) * Math.PI * 2;
      const v = transformPoint(m, [Math.cos(a) * radius * f, Math.sin(a) * radius * f, 0]);
      return { q: [at[0] + v[0], at[1] + v[1], at[2] + v[2]] as Vec3, r: radius * f };
    })
  );
};

const within = (a: Solid['bounds'], b: Solid['bounds']): boolean => [0, 1, 2].every((k) => a.min[k] >= b.min[k] - 0.01 && a.max[k] <= b.max[k] + 0.01);

export interface ReviewInput {
  scene: DesignScene;
  solved: SolvedDesign;
  solids: Solid[];
  clusters?: Cluster[];
  sweeps: { component: string; sweep: Sweep }[];
  reports: EngineReport[];
}

export const reviewDesign = ({ scene, solved, solids, clusters, sweeps, reports }: ReviewInput): Finding[] => {
  const out: Finding[] = [];
  const must = (text: string, parts: string[] = []): void => void out.push({ level: 'must', text, parts: [...new Set(parts)].slice(0, 12) });
  const should = (text: string, parts: string[] = []): void => void out.push({ level: 'should', text, parts: [...new Set(parts)].slice(0, 12) });
  const title = new Map(solved.frames.map((f) => [f.component.id, f.component.name]));
  const nameOf = (s: Solid): string => title.get(s.part.of ?? '') ?? s.part.name;

  for (const w of solved.warnings) must(w);

  // 1. Joined up.
  const tol = touchTolerance(solved);
  const [main, ...loose] = clusters ?? clustersOf(solids, tol);
  for (const group of loose.slice(0, 6)) {
    const hit = nearestOf(group.solids, main.solids);
    if (!hit) continue;
    must(`${names(group.solids.map(nameOf))} float${new Set(group.solids.map(nameOf)).size === 1 ? 's' : ''} in the air, ${tidyNumber(hit.gap.distance)} mm from the nearest part joined to the body (${nameOf(hit.to)}). Move by ${at(hit.gap.move)} in the design's axes, or attach it to what holds it.`, group.solids.map((s) => s.part.id));
  }
  if (loose.length > 6) must(`${loose.length - 6} more groups of parts float in the air. Attach parts to what holds them instead of giving coordinates.`);

  // 2. Room to turn.
  const discs = sweeps.flatMap((s) => inFrame(solved, s.component, s.sweep).map((f) => ({ ...s, ...f, points: discPoints(f.at, f.dir, s.sweep.radius) }))).slice(0, MOST_DISCS);
  const hits = new Map<string, { what: string; whom: string[]; ids: string[]; deep: number }>();
  const holderOf = new Map(solved.frames.map((f) => [f.component.id, f.component.attach?.to ?? f.component.parent]));
  for (const d of discs) {
    // The box round the disc: what is outside it cannot be hit.
    const wide = [0, 1, 2].map((k) => d.sweep.radius * Math.sqrt(Math.max(0, 1 - d.dir[k] ** 2)) + d.sweep.half * Math.abs(d.dir[k]) + 0.01);
    const kin = new Set([d.component, holderOf.get(d.component) ?? d.component]);
    for (const s of solids) {
      if ([0, 1, 2].some((k) => s.bounds.min[k] > d.at[k] + wide[k] || s.bounds.max[k] < d.at[k] - wide[k])) continue;
      if (kin.has(s.part.of ?? s.part.id) || holderOf.get(s.part.of ?? '') === d.component) continue;
      // A ducted fan turns inside its own duct, and the duct may run through a hollow body.
      if (d.sweep.what === 'the fan' && s.part.kind === 'loft') continue;
      let deep = 0;
      for (const q of s.points) {
        const v: Vec3 = [q[0] - d.at[0], q[1] - d.at[1], q[2] - d.at[2]];
        const along = v[0] * d.dir[0] + v[1] * d.dir[1] + v[2] * d.dir[2];
        if (Math.abs(along) > d.sweep.half * 0.92) continue;
        const r = Math.sqrt(Math.max(0, v[0] ** 2 + v[1] ** 2 + v[2] ** 2 - along ** 2));
        // Near the axle things are meant to be close: the hub, the calipers, the fork's foot.
        if (r > d.sweep.radius * 0.5 && r < d.sweep.radius - tol) deep = Math.max(deep, d.sweep.radius - r);
      }
      // And the other way about: points of the disc inside the solid, for a post or a plate it slices through.
      if (!deep) for (const { q, r } of d.points) if (holds(s.bounds, q, 0) && s.distance(q) < -tol * 0.5) deep = Math.max(deep, d.sweep.radius - r);
      if (deep > tol) {
        const key = `${d.component}|${s.part.of ?? s.part.id}`;
        const one = hits.get(key) ?? { what: `${title.get(d.component) ?? d.component}`, whom: [], ids: [], deep: 0 };
        one.whom.push(nameOf(s));
        one.ids.push(s.part.id, d.component);
        one.deep = Math.max(one.deep, deep);
        hits.set(key, one);
      }
    }
  }
  for (const h of [...hits.values()].slice(0, 4)) must(`${h.what} would hit ${names(h.whom)} as it turns, by up to ${tidyNumber(h.deep)} mm. Move one of them apart by more than that.`, h.ids);
  for (let i = 0; i < discs.length; i += 1) {
    for (let j = i + 1; j < discs.length; j += 1) {
      const [a, b] = [discs[i], discs[j]];
      if (!/propeller/.test(a.sweep.what) || !/propeller/.test(b.sweep.what)) continue;
      const v: Vec3 = [b.at[0] - a.at[0], b.at[1] - a.at[1], b.at[2] - a.at[2]];
      const along = Math.abs(v[0] * a.dir[0] + v[1] * a.dir[1] + v[2] * a.dir[2]);
      const apart = Math.sqrt(Math.max(0, v[0] ** 2 + v[1] ** 2 + v[2] ** 2 - along ** 2));
      const need = a.sweep.radius + b.sweep.radius;
      if (along < a.sweep.half + b.sweep.half && apart > 1 && apart < need) {
        must(`Two propellers' discs overlap: their centres are ${tidyNumber(apart)} mm apart and need more than ${tidyNumber(need)} mm. Lengthen the arms or shrink the propellers.`, [a.component, b.component]);
        i = discs.length;
        break;
      }
    }
  }

  // 3. The right way round.
  const lean = { front: [] as number[], back: [] as number[] };
  for (const p of solved.parts) {
    const called = `${title.get(p.of ?? '') ?? ''} ${p.part.name}`;
    for (const [word, side] of SIDE) if (word.test(called)) for (const i of p.instances) (side > 0 ? lean.front : lean.back).push(i.center[1]);
  }
  const mean = (v: number[]): number => v.reduce((sum, n) => sum + n, 0) / v.length;
  if (lean.front.length && lean.back.length && mean(lean.front) > mean(lean.back) + solved.size[1] * 0.1) {
    must('It is built back to front: the parts named as its nose or front stand at +Y and its tail at -Y. The front of a design is -Y, and wings and engines are read that way. Turn every Y the other way round.');
  }

  // 4. What it is.
  const kind = knowledgeOf(scene.object);
  if (kind) {
    const text = [...solved.parts.map((p) => p.part.name), ...solved.frames.flatMap((f) => [f.component.name, f.component.use.replace(/_/g, ' ')])].join(' \n ');
    const missing = kind.needs.filter(([, what]) => !what.test(text)).map(([what]) => what);
    if (missing.length) (missing.length >= Math.max(2, kind.needs.length * 0.3) ? must : should)(`A ${kind.label} needs ${names(missing, 8)}, and this has none.`);
    const [w, d, h] = solved.size;
    const judge = (label: string, value: number, range: [number, number] | undefined): void => {
      if (!range || !Number.isFinite(value) || (value >= range[0] * 0.92 && value <= range[1] * 1.08)) return;
      // Name what sticks out: the parts that reach the edge that is too far.
      const axis = label === 'tall' ? 2 : 0;
      const far = [...solids].sort((a, b) => Math.max(Math.abs(b.bounds.max[axis] - solved.center[axis]), Math.abs(b.bounds.min[axis] - solved.center[axis])) - Math.max(Math.abs(a.bounds.max[axis] - solved.center[axis]), Math.abs(a.bounds.min[axis] - solved.center[axis]))).slice(0, 3);
      must(`It is ${tidyNumber(value)} times as ${label} as it is long; a ${kind.label} is ${range[0]} to ${range[1]}.${value > range[1] ? ` ${names(far.map(nameOf), 3)} reach${far.length === 1 ? 'es' : ''} farthest.` : ''} Correct the proportions.`, value > range[1] ? far.map((s) => s.part.id) : []);
    };
    judge('tall', h / d, kind.shape?.height);
    judge('wide', w / d, kind.shape?.width);
    if (kind.usual && d >= kind.usual.depth[0] && d <= kind.usual.depth[1]) {
      const kg = solved.mass / 1000;
      if (kg > kind.usual.mass[1] * 1.35 || kg < kind.usual.mass[0] * 0.6) should(`At ${tidyNumber(kg)} kg it is outside what a ${kind.label} this size weighs (${kind.usual.mass[0]} to ${kind.usual.mass[1]} kg). Check materials, and give hollow parts a fill.`);
    }
  }

  // 5. Pairs that should match.
  const pairs = new Map<string, { left?: Vec3; right?: Vec3; ids: string[] }>();
  for (const p of solved.parts) {
    if (p.of || p.instances.length !== 1) continue;
    const m = /\b(left|right)\b/i.exec(p.part.name);
    if (!m) continue;
    const key = p.part.name.toLowerCase().replace(/\b(left|right)\b/, '*');
    const one = pairs.get(key) ?? { ids: [] };
    one[m[1].toLowerCase() as 'left' | 'right'] = p.instances[0].center;
    one.ids.push(p.part.id);
    pairs.set(key, one);
  }
  const uneven = [...pairs.values()].filter((p) => p.left && p.right && Math.hypot(p.left[0] + p.right[0], p.left[1] - p.right[1], p.left[2] - p.right[2]) > Math.max(tol * 2, solved.size[0] * 0.01));
  if (uneven.length) should(`Left and right do not match for ${uneven.length} pair${uneven.length === 1 ? '' : 's'}. Write one side and give it repeat {type:"mirror", axis:"x"}.`, uneven.flatMap((p) => p.ids));

  // 6. Real parts, and enough of them.
  const own = scene.parts.filter((p) => !p.of && !p.cut);
  const bare = new Map<string, string[]>();
  for (const p of own) {
    const match = /\b(?:mount|bracket|plate|tray|holder|cover|guard|stay|clamp|seat|rail|strut|cage|trim|housing|fairing|nacelle|pod|mast|boom|arm)\b/i.test(p.name) ? undefined : LIBRARY_WORDS.find(([word, , kinds]) => word.test(p.name) && kinds.includes(p.kind));
    if (match) bare.set(match[1], [...(bare.get(match[1]) ?? []), p.name]);
  }
  if (bare.size) should(`Bare shapes stand where the library has the real thing: ${[...bare].slice(0, 6).map(([use, list]) => `${names(list, 2)} → component ${use}`).join('; ')}. Remove those parts and use the components; they come with their detail and mount exactly.`, own.filter((p) => [...bare.values()].flat().includes(p.name)).map((p) => p.id));
  const drawn = solved.parts.length;
  if (drawn < 24) should(`It has only ${drawn} parts, so it reads as a sketch. Real things show how they are made: seams, fixings, controls, vents, cables, feet, labels. Aim for 50 or more, with components doing most of the work.`);
  const blocks = own.filter((p) => p.kind === 'box').length;
  if (own.length > 8 && blocks / own.length > 0.45) should(`${blocks} of its ${own.length} hand-written parts are plain blocks. Shape bodies with loft, run frames and trim with pipe and a section, and round the blocks that stay.`);

  // 7. Shown, not buried.
  const hidden: Solid[] = [];
  const big = solids.filter((s) => (s.part.opacity ?? 1) > 0.9 && s.part.kind !== 'pipe').sort((a, b) => b.points.length - a.points.length);
  for (const s of solids) {
    if (s.copy || s.part.of || !/light|spoke|vent|logo|trim|badge|button|screen|led|stripe/i.test(s.part.name)) continue;
    if (big.some((b) => b.part.id !== s.part.id && s.points.length > 0 && within(s.bounds, b.bounds) && s.points.every((q) => b.distance(q) < -0.05))) hidden.push(s);
  }
  if (hidden.length) must(`${names(hidden.map((s) => s.part.name))} cannot be seen: ${hidden.length === 1 ? 'it is' : 'they are'} wholly inside another part. Move ${hidden.length === 1 ? 'it' : 'them'} out to the surface.`, hidden.map((s) => s.part.id));

  // 8. What the engines could not pass.
  for (const r of reports) {
    if (reportLevel(r) !== 'fail') continue;
    for (const c of r.checks.filter((k) => k.level === 'fail').slice(0, 3)) must(`${r.label}: ${c.text}`, c.parts);
  }
  return out;
};
