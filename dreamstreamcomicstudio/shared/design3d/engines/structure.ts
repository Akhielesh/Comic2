import type { DesignEngineModule, EngineCheck, EngineMetric } from '../engines.js';
import { materialOf, type DesignMaterialId, type DesignPart, type Vec3 } from '../spec.js';
import { wingHalves } from '../shapes.js';
import { tidyNumber, transformPoint, type Mat4, type SolvedDesign, type SolvedPart } from '../solve.js';
import { liftingPanels, liftingSurfaces, panelOf, wingOf } from './aero.js';
import { thrustLine } from './thrust.js';

// Whether the parts that carry the loads of flight are strong enough, as a first check. Two kinds of part are
// checked, each as a beam held at one end: a wing panel, bent upward by the lift it makes in a hard pull-up,
// and a straight bar that carries a motor or thruster, bent by that thrust. The stress where the beam is held
// is set against a typical strength for its material and reported as a safety factor.

/**
 * MPa: the stress at which each material typically yields (metals) or breaks (the rest) when bent. Typical
 * values for common grades, not a guarantee: the real figure depends on the grade and on how the part is made
 * (a printed part is weaker across its layers, wood across its grain). Materials with no figure are not checked.
 */
export const MATERIAL_STRENGTH: Partial<Record<DesignMaterialId, number>> = {
  aluminum: 240, // 6061-T6
  steel: 250, // mild steel
  stainless: 215, // 304
  titanium: 830, // Ti-6Al-4V
  brass: 200,
  copper: 70, // soft
  carbon_fiber: 500, // woven plate or tube
  abs: 35,
  pla: 45,
  petg: 40,
  nylon: 50,
  polycarbonate: 60,
  acrylic: 65,
  foam: 0.5, // moulded model foam (EPP, EPO)
  wood: 60, // along the grain
  plywood: 40,
  glass: 30,
  pcb: 300 // FR-4
};

/** How many times the craft's weight its wings carry in a hard pull-up or a strong gust. Light aircraft are built for 3.8. */
export const LOAD_FACTOR = 4;
/** The strength a part should have in hand over its worst load. Aircraft practice is 1.5. */
export const SAFETY_FACTOR = 1.5;
/** A bar is a beam when it is at least this many times longer than it is wide. */
const SLENDER = 3;
/** The most parts the report lists, weakest first. */
const LISTED = 8;

const GRAVITY = 9.81;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (from: Vec3, dir: Vec3, t: number): Vec3 => [from[0] + dir[0] * t, from[1] + dir[1] * t, from[2] + dir[2] * t];
/** One of a placed part's own axes, in the design. */
const axisOf = (m: Mat4, k: 0 | 1 | 2): Vec3 => [m[k * 4], m[k * 4 + 1], m[k * 4 + 2]];
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

interface Bar {
  /** The part's own axis it runs along. */
  axis: 0 | 1 | 2;
  length: number;
  /** mm³: how well its section resists bending the weak way (its section modulus). */
  modulus: number;
}

/** A straight bar, rod or tube, long for its width; null for any other shape. */
const barOf = (p: DesignPart): Bar | null => {
  const fill = p.fill ?? 1;
  if (p.kind === 'box' && p.size) {
    const size = p.size;
    const order = ([0, 1, 2] as const).slice().sort((a, b) => size[b] - size[a]);
    const [length, wide, thin] = order.map((k) => size[k]);
    return length >= SLENDER * wide ? { axis: order[0], length, modulus: ((wide * thin * thin) / 6) * fill } : null;
  }
  if (p.kind === 'cylinder' || p.kind === 'capsule' || p.kind === 'tube') {
    const radius = p.radius ?? 0;
    const thin = p.kind === 'cylinder' ? Math.min(radius, p.radiusTop ?? radius) : radius;
    const length = p.height ?? 0;
    if (!(thin > 0) || length < SLENDER * 2 * radius) return null;
    const bore = p.kind === 'tube' ? Math.min(p.innerRadius ?? 0, thin) : 0;
    return { axis: 2, length, modulus: ((Math.PI * (thin ** 4 - bore ** 4)) / (4 * thin)) * fill };
  }
  return null;
};

/** A placed bar: the end it starts from and the direction it runs in, in the design. */
const placed = (bar: Bar, m: Mat4): { from: Vec3; dir: Vec3 } => {
  const end: Vec3 = [0, 0, 0];
  end[bar.axis] = -bar.length / 2;
  return { from: transformPoint(m, end), dir: axisOf(m, bar.axis) };
};

/** mm³: how well a wing's root section resists bending upward, measured from its drawn airfoil outline. */
export const wingRootModulus = (part: DesignPart): number => {
  const outline = wingHalves(part, 24)[0][0].points.map(([, y, z]) => [y, z] as [number, number]);
  let area = 0;
  let first = 0;
  let second = 0;
  for (let i = 0; i < outline.length; i += 1) {
    const [y1, z1] = outline[i];
    const [y2, z2] = outline[(i + 1) % outline.length];
    const cross = y1 * z2 - y2 * z1;
    area += cross / 2;
    first += ((z1 + z2) * cross) / 6;
    second += ((z1 * z1 + z1 * z2 + z2 * z2) * cross) / 12;
  }
  if (!area) return 0;
  const middle = first / area;
  const edge = Math.max(...outline.map(([, z]) => Math.abs(z - middle)));
  return edge > 0 ? (Math.abs(second - area * middle * middle) / edge) * (part.fill ?? 1) : 0;
};

interface Member {
  id: string;
  name: string;
  wing: boolean;
  /** Strength over stress, or null when the part's material has no strength figure. */
  factor: number | null;
  /** MPa at the held end, in the piece that carries the load. */
  stress: number;
  strength: number;
  material: string;
  /** The spar that carries a wing, when one does. */
  spar?: string;
  /** True when the weak place is the wing's own section past the end of that spar. */
  past?: boolean;
}

const strengthOf = (part: DesignPart): number | undefined => MATERIAL_STRENGTH[part.material ?? 'generic'];

/** Every part this engine can say something about, weakest first. */
const members = (solved: SolvedDesign): Member[] => {
  const byId = new Map(solved.parts.map((p) => [p.part.id, p]));
  const newtons = (solved.mass / 1000) * GRAVITY;
  const out: Member[] = [];
  const bars = solved.parts.flatMap((p) => {
    const bar = barOf(p.part);
    return bar ? [{ p, bar, strength: strengthOf(p.part), spans: p.instances.map((i) => placed(bar, i.matrix)) }] : [];
  });

  // The wing: each of its panels is a beam held at its root, loaded evenly over its area. A tail or a foreplane
  // carries little of the weight, and what it does carry is not known here, so it is not checked.
  const surfaces = solved.mass > 0 ? liftingSurfaces(solved) : [];
  if (surfaces.length) {
    const wing = wingOf(surfaces);
    const pressure = (LOAD_FACTOR * newtons) / wing.area;
    for (const s of surfaces) {
      if (!wing.ids.has(s.id)) continue;
      const p = byId.get(s.id) as SolvedPart;
      // A surface fixed along a wing, inside its span (an elevon, a flap), is held along its length, not at one end.
      const host = surfaces.find((other) => other.id === p.holder);
      if (host && s.reach[0] >= host.reach[0] - 1 && s.reach[1] <= host.reach[1] + 1) continue;
      const panel = panelOf(p.part);
      const { half, plan } = panel;
      const root = p.part.rootChord ?? 0;
      const taper = ((p.part.tipChord ?? root) - root) / half;
      const strength = strengthOf(p.part);
      const modulus = wingRootModulus(p.part);
      // Newtons on each mm² of the panel's own outline, and the bending it adds up to at the root.
      const load = (pressure * (s.area / s.panels)) / plan.area;
      const rootMoment = load * plan.area * plan.center[0];
      /** The bending the skin alone must take from `a` mm out to the tip. */
      const momentBeyond = (a: number): number => load * ((root * (half - a) ** 2) / 2 + taper * ((half ** 3 - a ** 3) / 3 - (a * (half * half - a * a)) / 2));
      let worst: Member | null = null;
      for (const lp of liftingPanels(p, panel)) {
        const origin = transformPoint(lp.matrix, [0, 0, 0]);
        const outward = axisOf(lp.matrix, 0).map((n) => n * lp.side) as Vec3;
        const back = axisOf(lp.matrix, 1);
        const up = axisOf(lp.matrix, 2);
        // The skin by itself, then each spar: a straight bar along the span that passes through the root section.
        let best: Member = { id: s.id, name: s.name, wing: true, factor: strength ? (strength * modulus) / rootMoment : null, stress: rootMoment / modulus, strength: strength ?? 0, material: materialOf(p.part).label };
        for (const spar of bars) {
          if (!spar.strength) continue;
          for (const span of spar.spans) {
            if (Math.abs(dot(span.dir, outward)) < 0.95) continue;
            const ends = [sub(span.from, origin), sub(along(span.from, span.dir, spar.bar.length), origin)].sort((a, b) => dot(a, outward) - dot(b, outward));
            const [inner, outer] = ends.map((e) => dot(e, outward));
            if (inner > half * 0.1 || outer <= Math.max(inner, 0)) continue;
            const t = clamp((0 - inner) / (outer - inner), 0, 1);
            const across = (axis: Vec3) => dot(ends[0], axis) + (dot(ends[1], axis) - dot(ends[0], axis)) * t;
            if (Math.abs(across(back)) > root / 2 || Math.abs(across(up)) > root * (p.part.thickness ?? 0.1)) continue;
            // The spar takes the root; past its end the skin is alone again, on a smaller section.
            const end = Math.min(outer, half);
            const chordThere = root + taper * end;
            const beyond = end < half && strength ? (strength * modulus * (chordThere / root) ** 3) / momentBeyond(end) : Infinity;
            const atRoot = (spar.strength * spar.bar.modulus) / rootMoment;
            const factor = Math.min(atRoot, beyond);
            if (best.factor === null || factor > best.factor) {
              best = atRoot <= beyond
                ? { id: s.id, name: s.name, wing: true, factor, stress: rootMoment / spar.bar.modulus, strength: spar.strength, material: materialOf(spar.p.part).label, spar: spar.p.part.name }
                : { id: s.id, name: s.name, wing: true, factor, stress: momentBeyond(end) / (modulus * (chordThere / root) ** 3), strength: strength ?? 0, material: materialOf(p.part).label, spar: spar.p.part.name, past: true };
            }
          }
        }
        if (!worst || (best.factor ?? -1) < (worst.factor ?? -1)) worst = best;
      }
      if (worst) out.push(worst);
    }
  }

  // Bars that carry a motor or thruster: each copy is bent by the thrust of what hangs on it.
  const carried = new Map<SolvedPart, SolvedPart[]>();
  for (const thruster of solved.parts) {
    if (!thruster.part.specs?.thrustG) continue;
    let cursor = thruster.holder;
    for (let depth = 0; cursor && depth < 32; depth += 1) {
      const holder = byId.get(cursor);
      if (!holder) break;
      if (barOf(holder.part)) carried.set(holder, [...(carried.get(holder) ?? []), thruster]);
      cursor = holder.holder;
    }
  }
  for (const { p, bar, strength, spans } of bars) {
    const thrusters = carried.get(p);
    if (!thrusters) continue;
    const pulls = spans.map(() => [] as { at: number; force: number }[]);
    for (const thruster of thrusters) {
      for (const copy of thruster.instances) {
        // Each copy of the thruster bends the copy of the bar it is nearest to.
        let nearest = 0;
        let gap = Infinity;
        let at = 0;
        spans.forEach((span, k) => {
          const here = dot(sub(copy.center, span.from), span.dir);
          const point = along(span.from, span.dir, clamp(here, 0, bar.length));
          const far = Math.hypot(...sub(copy.center, point));
          if (far < gap) {
            nearest = k;
            gap = far;
            at = here;
          }
        });
        // Only the share of the thrust that pushes across the bar bends it; with no axis to read, all of it.
        const line = thrustLine(thruster.part.kind, copy.matrix);
        const across = line ? Math.sqrt(Math.max(0, 1 - dot(line, spans[nearest].dir) ** 2)) : 1;
        pulls[nearest].push({ at, force: ((thruster.part.specs?.thrustG ?? 0) / 1000) * GRAVITY * across });
      }
    }
    let moment = 0;
    spans.forEach((span, k) => {
      // Held where it meets the part it sits on; the first part of a design is held at the balance point.
      const middle = along(span.from, span.dir, bar.length / 2);
      const holder = p.holder ? byId.get(p.holder) : undefined;
      const anchor = holder?.instances.length
        ? holder.instances.reduce((a, b) => (Math.hypot(...sub(b.center, middle)) < Math.hypot(...sub(a.center, middle)) ? b : a)).center
        : (solved.balance ?? solved.center);
      const held = clamp(dot(sub(anchor, span.from), span.dir), 0, bar.length);
      let one = 0;
      let other = 0;
      for (const pull of pulls[k]) {
        if (pull.at > held) one += pull.force * (pull.at - held);
        else other += pull.force * (held - pull.at);
      }
      moment = Math.max(moment, one, other);
    });
    if (moment < 1e-6) continue;
    out.push({ id: p.part.id, name: p.part.name, wing: false, factor: strength ? (strength * bar.modulus) / moment : null, stress: moment / bar.modulus, strength: strength ?? 0, material: materialOf(p.part).label });
  }
  return out.sort((a, b) => (a.factor ?? Infinity) - (b.factor ?? Infinity));
};

/** Estimates: two figures say all that is known. */
const factorWords = (factor: number): string => (factor >= 20 ? 'over 20' : factor < 10 ? String(Math.round(factor * 10) / 10) : String(Math.round(factor)));
/** A material's name inside a sentence: "aluminium", but "ABS plastic". */
const plain = (label: string): string => (/^[A-Z]{2}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1));

export const structureEngine: DesignEngineModule = {
  id: 'structure',
  label: 'Structure',
  about: 'whether wings, and the arms that carry motors, are strong enough for the loads of flight',
  inputs: 'a material on every wing and on every arm, boom or pylon that carries a motor (a plain box, cylinder or tube). A wing that would break needs a spar: a straight rod, tube or bar along the span, inside it.',
  applies: ({ solved }) => members(solved).length > 0,
  run: ({ solved }) => {
    const all = members(solved);
    const checked = all.filter((m): m is Member & { factor: number } => m.factor !== null);
    const checks: EngineCheck[] = [];
    for (const m of all.slice(0, LISTED)) {
      const loadWords = m.wing ? `a pull-up at ${LOAD_FACTOR} times its weight` : 'the full thrust of what it carries';
      if (m.factor === null) {
        checks.push({ level: 'note', text: `${m.name} is not checked: there is no strength figure for ${m.material === 'Material not chosen' ? 'a part with no material' : plain(m.material)}.`, parts: [m.id] });
        continue;
      }
      const where = m.past ? `its own section past the end of ${m.spar}` : m.spar ? `its spar (${m.spar})` : m.wing ? 'its root' : 'the end where it is held';
      const figures = `${loadWords} puts about ${tidyNumber(m.stress)} MPa on ${where}, and ${plain(m.material)} takes about ${tidyNumber(m.strength)} MPa`;
      const fix = !m.wing ? 'Make it deeper or shorter, or use a stronger material.' : m.past ? 'Run the spar further out toward the tip.' : m.spar ? 'Use a deeper or stronger spar.' : 'Add a spar along the span, make the root thicker, or use a stronger material.';
      if (m.factor < 1) checks.push({ level: 'fail', text: `${m.name} would break: ${figures} (safety factor ${factorWords(m.factor)}). ${fix}`, parts: [m.id] });
      else if (m.factor < SAFETY_FACTOR) checks.push({ level: 'warn', text: `${m.name} is close to its limit: ${figures} (safety factor ${factorWords(m.factor)}; aim for ${SAFETY_FACTOR} or more). ${fix}`, parts: [m.id] });
      else checks.push({ level: 'ok', text: `${m.name} has a safety factor of ${factorWords(m.factor)} against ${loadWords}${m.spar ? `, carried by ${m.spar}` : ''}.`, parts: [m.id] });
    }
    const weakest = checked[0];
    const metrics: EngineMetric[] = [];
    if (weakest) metrics.push({ label: 'Weakest', value: `${weakest.name}, safety factor ${factorWords(weakest.factor)}` });
    if (all.some((m) => m.wing)) metrics.push({ label: 'Load on the wing', value: `${LOAD_FACTOR} × its weight (${tidyNumber((LOAD_FACTOR * solved.mass * GRAVITY) / 1000)} N)` });
    metrics.push({ label: 'Parts checked', value: String(checked.length) });
    const headline = !weakest
      ? 'Nothing here could be checked: the parts that carry the loads have no material.'
      : weakest.factor < 1
        ? `${weakest.name} would break under the loads of flight as drawn.`
        : weakest.factor < SAFETY_FACTOR
          ? `${weakest.name} is close to its limit under the loads of flight.`
          : `The parts that carry the loads of flight are strong enough; the weakest is ${weakest.name}, with a safety factor of ${factorWords(weakest.factor)}.`;
    return {
      id: 'structure',
      label: 'Structure',
      headline,
      metrics,
      checks,
      assumptions: [
        `The wing carries ${LOAD_FACTOR} times the craft's weight (a hard pull-up or a strong gust), spread evenly over its area; each panel bends as a beam held at its root.`,
        'A wing is as strong as its own section at the root (solid, or its fill share of solid) or one spar along its span, whichever is stronger; past the end of a spar the skin is checked alone.',
        'A bar that carries a motor or thruster is bent by the share of its full thrust that pushes across the bar (all of it when the thruster\'s shape has no axis to read), held where it meets the part it sits on, and bent the weak way.',
        'Strengths are typical for each material (where it yields or breaks), not a guarantee: grades, printed layers, grain, joints and glue lines can all be weaker.',
        'Not checked: tails, foreplanes and control surfaces, twisting, flutter, buckling of thin skins, joints and fasteners, landings and crashes. A first check, not a stress analysis.'
      ]
    };
  }
};
