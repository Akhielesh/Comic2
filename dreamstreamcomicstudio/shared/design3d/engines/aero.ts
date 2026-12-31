import type { DesignEngineModule, EngineCheck, EngineMetric } from '../engines.js';
import type { DesignEnvironment, DesignPart, Vec3 } from '../spec.js';
import { wingPlanform, type WingPlanform } from '../shapes.js';
import { tidyNumber, transformPoint, type Mat4, type SolvedDesign, type SolvedPart } from '../solve.js';
import { airDensity, airShare } from './air.js';
import { USABLE_ENERGY, powerPicture, timeWords } from './power.js';
import { lifters } from './thrust.js';

// How a craft with wings flies: how slowly it can go before the wing lets go, how far it glides, and whether it
// holds its nose steady. Steadiness is one comparison: the neutral point (where all the lift of the wing, tail
// and foreplane acts together) must sit behind the balance point. Flight is toward the front of the design (−Y).

const GRAVITY = 9.81;
/** The most lift a plain wing with no flaps makes before it stalls, as a lift coefficient. */
export const MAX_LIFT = 1.2;
/** Drag with no lift, as a coefficient on the wing's area: a clean small craft. Open wheels, struts and blunt shapes raise it. */
export const ZERO_LIFT_DRAG = 0.03;
/** Oswald factor: how evenly the wing spreads its lift along the span (1 is ideal; 0.7 to 0.85 is usual). */
export const OSWALD = 0.8;
/** A tail flies in air the wing has already pushed down, and in slower air, so it counts for about half its area. */
export const TAIL_IN_DOWNWASH = 0.5;
/** A panel that leans more than about 45° from flat is a fin: it steers, it does not carry the craft. */
const LIFTING_SHARE = 0.7;
/** Weight ÷ wing area to the power 1.5, in kg/m³: it compares craft of different sizes. Gliders are under 4, trainers 5 to 7, aerobatic models 8 to 10, fast scale models and jets 10 to 15. */
const HEAVY_CUBE_LOADING = 15;
/** Past this, on a craft that hovers on its own thrust, the wings are fairings: they could not carry it at any sane speed. */
const FAIRING_CUBE_LOADING = 40;
/** How far ahead of the neutral point the balance point should sit, as a share of the mean chord: under the first is twitchy, over the second sluggish. */
const MARGIN_LOW = 0.05;
const MARGIN_HIGH = 0.25;
/** Where a fix should land: a tenth of the chord when weight moves forward, the middle of the band when it moves back. */
const MARGIN_AIM = 0.1;
const MARGIN_MIDDLE = (MARGIN_LOW + MARGIN_HIGH) / 2;
/** The share of battery power a small motor, its controller and its propeller turn into push at cruise: 0.35 to 0.5 is usual. */
const DRIVE_EFFICIENCY = 0.4;

const RAD = Math.PI / 180;

/** Estimates: two figures say all that is known. */
const rough = (n: number): string => (n < 10 ? String(Math.round(n * 10) / 10) : String(Math.round(n)));

export interface LiftingSurface {
  id: string;
  name: string;
  /** mm² seen from above, every copy and panel. */
  area: number;
  /** mm² as it counts for steadiness in pitch: a leaning panel meets the air at a shallower angle, so it counts for less. */
  pitchArea: number;
  /** How many panels lift, every copy counted. */
  panels: number;
  /** The X of its leftmost and rightmost tips, in the design's axes. */
  reach: [number, number];
  /** mm, tip to tip across the design. */
  span: number;
  /** The mean chord, mm. */
  chord: number;
  /** Where its lift acts (a quarter of the way back along the mean chord), in the design's axes. */
  center: Vec3;
  /** Where the leading edge points in the design: [0, −1, 0] faces the front. */
  heading: Vec3;
}

/** Library components whose wing-shaped parts are blades. */
const SPINS = new Set(['propeller', 'ducted_fan', 'cooling_fan']);

const upAxis = (m: Mat4): Vec3 => [m[8], m[9], m[10]];

/**
 * A wing that sits on a motor or thruster, lying across its axis, is a propeller or rotor blade, not a wing. The
 * thruster must itself sit on something: a body that carries thrust and holds the wings is still a plane.
 */
const isBlade = (p: SolvedPart, byId: Map<string, SolvedPart>): boolean => {
  if (p.part.specs?.thrustG || (p.use && SPINS.has(p.use))) return true;
  const own = p.instances[0] ? upAxis(p.instances[0].matrix) : null;
  let cursor = p.holder;
  for (let depth = 0; own && cursor && depth < 32; depth += 1) {
    const holder = byId.get(cursor);
    if (!holder) return false;
    if (holder.part.specs?.thrustG && holder.holder && holder.instances[0]) {
      const axis = upAxis(holder.instances[0].matrix);
      if (Math.abs(own[0] * axis[0] + own[1] * axis[1] + own[2] * axis[2]) > 0.9) return true;
    }
    cursor = holder.holder;
  }
  return false;
};

export interface WingPanel {
  /** The panel's length along the part's own X. */
  half: number;
  /** Its dihedral, in radians. */
  lean: number;
  /** 1 for a right-hand panel, −1 for a left-hand one, for each panel the part draws. */
  sides: (1 | -1)[];
  /** Area, mean chord and lift point of one panel, measured as a right-hand one: a left-hand panel is its mirror image. */
  plan: WingPlanform;
}

export const panelOf = (part: DesignPart): WingPanel => {
  const both = (part.side ?? 'both') === 'both';
  const half = both ? (part.span ?? 0) / 2 : (part.span ?? 0);
  return { half, lean: (part.dihedral ?? 0) * RAD, sides: both ? [1, -1] : [part.side === 'left' ? -1 : 1], plan: wingPlanform({ ...part, side: 'right', span: half }) };
};

export interface LiftingPanel {
  /** The copy of the part the panel belongs to. */
  matrix: Mat4;
  side: 1 | -1;
  /** The share of the panel seen from above in the design. */
  share: number;
}

/** The panels of one wing part that lie flat enough to lift, every copy. */
export const liftingPanels = (p: SolvedPart, panel = panelOf(p.part)): LiftingPanel[] => {
  const out: LiftingPanel[] = [];
  for (const i of p.instances) {
    for (const side of panel.sides) {
      // A panel's own normal leans inward with its dihedral; the share of it that points up in the design is
      // the share of the panel seen from above.
      const share = Math.abs(i.matrix[2] * -side * Math.sin(panel.lean) + i.matrix[10] * Math.cos(panel.lean));
      if (share >= LIFTING_SHARE) out.push({ matrix: i.matrix, side, share });
    }
  }
  return out;
};

/** Every wing part lying mostly flat, whatever the craft. Upright fins and the blades of propellers and rotors are left out. */
const flatWings = (solved: SolvedDesign): LiftingSurface[] => {
  const byId = new Map(solved.parts.map((p) => [p.part.id, p]));
  const out: LiftingSurface[] = [];
  for (const p of solved.parts) {
    if (p.part.kind !== 'wing' || isBlade(p, byId)) continue;
    const panel = panelOf(p.part);
    const { half, lean, plan } = panel;
    const lifting = liftingPanels(p, panel);
    let area = 0;
    let pitchArea = 0;
    const reach: [number, number] = [Infinity, -Infinity];
    const moment: Vec3 = [0, 0, 0];
    for (const { matrix, side, share } of lifting) {
      const real = plan.area / Math.cos(lean);
      const at = transformPoint(matrix, [side * plan.center[0], plan.center[1], plan.center[2]]);
      const tip = transformPoint(matrix, [side * half, plan.center[1], half * Math.tan(lean)]);
      const root = transformPoint(matrix, [0, plan.center[1], 0]);
      reach[0] = Math.min(reach[0], tip[0], root[0]);
      reach[1] = Math.max(reach[1], tip[0], root[0]);
      area += real * share;
      pitchArea += real * share * share;
      for (let k = 0; k < 3; k += 1) moment[k] += real * share * share * at[k];
    }
    if (!lifting.length || !(pitchArea > 0)) continue;
    const first = p.instances[0].matrix;
    out.push({
      id: p.part.id,
      name: p.part.name,
      area,
      pitchArea,
      panels: lifting.length,
      reach,
      span: reach[1] - reach[0],
      chord: plan.mac,
      center: [moment[0] / pitchArea, moment[1] / pitchArea, moment[2] / pitchArea],
      heading: [-first[4], -first[5], -first[6]]
    });
  }
  return out;
};

/**
 * The surfaces of a solved design that carry it in flight: its wing parts lying mostly flat. A craft that hovers
 * on its own thrust and has only stubs for wings is not carried by them: they are fairings, and it has none.
 * Shared with the flight engine, which hovers only wingless craft, and the structure engine.
 */
export const liftingSurfaces = (solved: SolvedDesign): LiftingSurface[] => {
  const found = flatWings(solved);
  if (!found.length || !(solved.mass > 0)) return found;
  const hover = lifters(solved).reduce((sum, l) => sum + l.thrust, 0);
  const squareMetres = found.reduce((sum, s) => sum + s.area, 0) / 1e6;
  return hover >= solved.mass && solved.mass / 1000 / squareMetres ** 1.5 > FAIRING_CUBE_LOADING ? [] : found;
};

export interface Wing {
  /** The largest lifting surface. */
  main: LiftingSurface;
  /** The main surface and every other one that is part of the wing, by part id. */
  ids: Set<string>;
  /** mm² seen from above, every piece of the wing. */
  area: number;
  /** mm, tip to tip. */
  span: number;
}

/**
 * The wing among a design's lifting surfaces: the largest, with any other whose lift acts within one of its mean
 * chords (a wing drawn in pieces, a biplane). A surface further back is a tail and one further forward a
 * foreplane: both steady the craft but do not carry it.
 */
export const wingOf = (surfaces: LiftingSurface[]): Wing => {
  const main = surfaces.reduce((a, b) => (b.area > a.area ? b : a));
  const pieces = surfaces.filter((s) => Math.abs(s.center[1] - main.center[1]) <= main.chord);
  const left = Math.min(...pieces.map((s) => s.reach[0]));
  const right = Math.max(...pieces.map((s) => s.reach[1]));
  return { main, ids: new Set(pieces.map((s) => s.id)), area: pieces.reduce((sum, s) => sum + s.area, 0), span: right - left };
};

interface Polar {
  /** km/h in level flight at a lift coefficient. */
  speedAt: (lift: number) => number;
  glide: number;
  glideSpeed: number;
  newtons: number;
}

/** How the wing trades lift for drag: drag = ZERO_LIFT_DRAG + lift² ÷ (π × OSWALD × aspect ratio). Glide is best where the two halves are equal. */
const polarOf = (solved: SolvedDesign, wing: Wing, env: DesignEnvironment): Polar => {
  const newtons = (solved.mass / 1000) * GRAVITY;
  const squareMetres = wing.area / 1e6;
  const density = airDensity(env);
  const speedAt = (lift: number): number => Math.sqrt((2 * newtons) / (density * squareMetres * lift)) * 3.6;
  const induced = 1 / (Math.PI * OSWALD * ((wing.span * wing.span) / wing.area));
  const glideLift = Math.min(Math.sqrt(ZERO_LIFT_DRAG / induced), MAX_LIFT);
  return { speedAt, newtons, glide: glideLift / (ZERO_LIFT_DRAG + induced * glideLift * glideLift), glideSpeed: speedAt(glideLift) };
};

/** Level flight at the best-glide speed: drag × speed through the motor and propeller, plus the other loads. Null without a wing or motors. */
export const cruiseOf = (solved: SolvedDesign, env: DesignEnvironment = {}): { watts: number; pushW: number; kmh: number } | null => {
  const surfaces = solved.mass > 0 ? liftingSurfaces(solved) : [];
  if (!surfaces.length || !solved.parts.some((p) => p.part.specs?.thrustG)) return null;
  const { newtons, glide, glideSpeed } = polarOf(solved, wingOf(surfaces), env);
  const pushW = ((newtons / glide) * (glideSpeed / 3.6)) / DRIVE_EFFICIENCY;
  return { pushW, kmh: glideSpeed, watts: pushW + powerPicture(solved).loads.filter((l) => !l.thrust).reduce((sum, l) => sum + l.typical * l.count, 0) };
};

export const aeroEngine: DesignEngineModule = {
  id: 'aero',
  label: 'Aerodynamics',
  about: 'for a craft with wings: stall speed, glide, time in the air, and whether it holds its nose steady',
  inputs: 'a wing part for each wing, tailplane and foreplane; real masses (specs.massG) so the balance point is right; specs.thrustG on each motor or engine, not on the body.',
  applies: ({ solved }) => solved.mass > 0 && liftingSurfaces(solved).length > 0,
  run: ({ solved, environment }) => {
    const surfaces = liftingSurfaces(solved);
    const wing = wingOf(surfaces);
    const { main, span, area: wingArea } = wing;
    const balance = solved.balance ?? solved.center;
    const nose = solved.bounds.min[1];

    // The neutral point: every surface's lift point, weighed by its area. Only a tail counts for less.
    let weight = 0;
    let moment = 0;
    for (const s of surfaces) {
      const tail = !wing.ids.has(s.id) && s.center[1] > main.center[1];
      const counts = s.pitchArea * (tail ? TAIL_IN_DOWNWASH : 1);
      weight += counts;
      moment += counts * s.center[1];
    }
    const neutral = moment / weight;
    const ratio = (span * span) / wingArea;
    const squareMetres = wingArea / 1e6;
    const loading = solved.mass / (wingArea / 1e4);
    const { speedAt, glide, glideSpeed } = polarOf(solved, wing, environment);
    const stall = speedAt(MAX_LIFT);
    const margin = (neutral - balance[1]) / main.chord;
    const percent = Math.round(margin * 100);

    const metrics: EngineMetric[] = [
      { label: 'Wing area', value: `${tidyNumber(wingArea / 1e4)} dm²` },
      { label: 'Wingspan', value: `${tidyNumber(span)} mm` },
      { label: 'Aspect ratio', value: tidyNumber(ratio) },
      { label: 'Wing loading', value: `${tidyNumber(loading)} g/dm²` },
      { label: 'Stall speed', value: `about ${rough(stall)} km/h` },
      { label: 'Best glide', value: `about ${rough(glide)} to 1 at ${rough(glideSpeed)} km/h` },
      { label: 'Neutral point', value: `${tidyNumber(neutral - nose)} mm behind the nose` },
      { label: 'Balance point', value: `${tidyNumber(balance[1] - nose)} mm behind the nose` },
      { label: 'Static margin', value: `${percent}% of the ${tidyNumber(main.chord)} mm mean chord` }
    ];
    const checks: EngineCheck[] = [];
    const stalls = `stalls at about ${rough(stall)} km/h`;
    let headline: string;

    /** How far the balance point must move to sit `aim` of a chord ahead of the neutral point. */
    const move = (aim: number): number => Math.abs(aim - margin) * main.chord;
    if (margin < 0) {
      // Name a real part that would do it: the heaviest that is not a wing, moved by the craft's mass over its own.
      const lifting = new Set(surfaces.map((s) => s.id));
      const heavy = solved.parts
        .filter((p) => !lifting.has(p.part.id))
        .map((p) => ({ id: p.part.id, name: p.part.name, total: p.mass * p.instances.length }))
        .sort((a, b) => b.total - a.total)[0];
      const shift = heavy && heavy.total > 0 ? (move(MARGIN_AIM) * solved.mass) / heavy.total : Infinity;
      const how = shift <= solved.size[1] / 2 ? `Moving ${heavy.name} forward by about ${tidyNumber(shift)} mm would do it.` : 'Add weight in the nose or move the wing back.';
      headline = 'It is tail-heavy and will not fly steadily as drawn.';
      checks.push({
        level: 'fail',
        text: `It is tail-heavy: the balance point is ${tidyNumber(balance[1] - neutral)} mm behind the neutral point, so the nose swings up and it cannot fly steadily. The balance point must move forward by about ${tidyNumber(move(MARGIN_AIM))} mm. ${how}`,
        parts: shift <= solved.size[1] / 2 ? [heavy.id] : [main.id]
      });
    } else if (margin < MARGIN_LOW) {
      headline = `It flies but is twitchy in pitch, and ${stalls}.`;
      checks.push({ level: 'warn', text: `The balance point is only ${percent}% of the mean chord ahead of the neutral point, so it is twitchy in pitch. Move the balance point forward by about ${tidyNumber(move(MARGIN_AIM))} mm.`, parts: [main.id] });
    } else if (margin <= MARGIN_HIGH) {
      headline = `It is steady in pitch, ${stalls} and glides about ${rough(glide)} to 1.`;
      checks.push({ level: 'ok', text: `It holds its nose steady: the balance point is ${tidyNumber(neutral - balance[1])} mm ahead of the neutral point (${percent}% of the mean chord).` });
    } else {
      headline = `It is nose-heavy and sluggish in pitch, and ${stalls}.`;
      checks.push({ level: 'warn', text: `It is nose-heavy: the balance point is ${percent}% of the mean chord ahead of the neutral point, so it answers slowly in pitch and needs a lot of up elevator to land. Move the balance point back by about ${tidyNumber(move(MARGIN_MIDDLE))} mm.`, parts: [main.id] });
    }

    if (main.heading[1] > -0.7) {
      checks.push({ level: 'warn', text: `The leading edge of ${main.name} does not face the front of the design (−Y), which these checks take as the direction of flight. Turn the wing or the whole craft so the nose points to the front; until then these figures mean little.`, parts: [main.id] });
    }
    const aside = balance[0] - main.center[0];
    if (Math.abs(aside) > span * 0.02) {
      checks.push({ level: 'warn', text: `It is heavier on one side: the balance point is ${tidyNumber(Math.abs(aside))} mm to the ${aside > 0 ? 'right' : 'left'} of the wing's centre, so it rolls that way. Even out the two sides.` });
    }
    if (solved.mass / 1000 / squareMetres ** 1.5 > HEAVY_CUBE_LOADING) {
      checks.push({ level: 'warn', text: `It is heavy for its wing: ${tidyNumber(loading)} g/dm² means it must fly fast to stay up (it ${stalls}), so it needs a long run or a strong launch and lands fast. A bigger wing or less weight slows it down.`, parts: [main.id] });
    }

    let thrust = 0;
    for (const p of solved.parts) thrust += (p.part.specs?.thrustG ?? 0) * p.instances.length;
    if (environment.altitudeM && environment.altitudeM >= 300) {
      const lost = Math.round((1 - airShare(environment)) * 100);
      checks.push({ level: 'note', text: `At ${rough(environment.altitudeM)} m the air is ${lost}% thinner: these speeds are for that height, and its thrust is ${lost}% lower there.` });
    }
    thrust *= airShare(environment);
    if (thrust > 0) {
      const push = thrust / solved.mass;
      metrics.push({ label: 'Thrust to weight', value: `${tidyNumber(push)} to 1` });
      if (push < 1 / glide) checks.push({ level: 'warn', text: `Thrust is ${tidyNumber(push)} times its weight, less than its drag in level flight (about ${tidyNumber(1 / glide)} times its weight), so it cannot hold its height. It needs more thrust or less weight.` });
      else if (push < 0.25) checks.push({ level: 'warn', text: `Thrust is only ${tidyNumber(push)} times its weight, so it takes off and climbs weakly. 0.25 is a working minimum; 0.5 or more climbs well.` });
      else if (push >= 1) checks.push({ level: 'note', text: `Thrust is ${tidyNumber(push)} times its weight, so it can climb straight up.` });
      else checks.push({ level: 'ok', text: `Thrust is ${tidyNumber(push)} times its weight: enough to take off and climb.` });

      const pic = powerPicture(solved);
      const fullW = pic.loads.filter((l) => l.thrust).reduce((sum, l) => sum + l.watts * l.count, 0);
      const cruise = cruiseOf(solved, environment);
      if (fullW > 0 && cruise) {
        metrics.push({ label: 'Cruise power', value: `about ${rough(cruise.watts)} W` });
        if (cruise.pushW > fullW) checks.push({ level: 'warn', text: `Level flight needs about ${rough(cruise.pushW)} W at the motors, but they draw ${rough(fullW)} W at full throttle, so it cannot hold its height.` });
        else if (pic.energyWh > 0) metrics.push({ label: 'Flight time', value: `up to about ${timeWords((pic.energyWh * USABLE_ENERGY) / cruise.watts)} at ${rough(glideSpeed)} km/h` });
      }
    } else {
      checks.push({ level: 'note', text: 'No part gives a thrust figure (specs.thrustG), so it is checked as a glider.' });
    }
    const powered = metrics.some((m) => m.label === 'Cruise power');

    return {
      id: 'aero',
      label: 'Aerodynamics',
      headline,
      metrics,
      checks,
      assumptions: [
        `Still air at ${environment.altitudeM ? `${tidyNumber(environment.altitudeM)} m (${tidyNumber(airDensity(environment))}` : 'sea level (1.225'} kg/m³). Flight is toward the front of the design (−Y).`,
        `Stall speed takes a maximum lift coefficient of ${MAX_LIFT} (a plain wing with no flaps) on the wing's area alone.`,
        `Glide takes a zero-lift drag coefficient of ${ZERO_LIFT_DRAG} and an Oswald factor of ${OSWALD}: a clean small craft. Open wheels, struts and blunt shapes glide worse.`,
        `The neutral point comes from simple planform formulas: each surface lifts a quarter of the way back along its mean chord; a tail more than one wing chord behind the wing counts for ${Math.round(TAIL_IN_DOWNWASH * 100)}% of its area (it flies in the wing's downwash); a foreplane counts in full; a leaning panel counts for less.`,
        'No lift from the body, no propeller effects, no flaps. Panels leaning more than 45° are taken as fins and left out; blades on a motor are not wings.',
        'The balance point takes each part\'s weight at the centre of its box.',
        ...(powered ? [`Cruise power and flight time are level flight at the best-glide speed, with ${Math.round(DRIVE_EFFICIENCY * 100)}% of battery power turned into push and ${Math.round(USABLE_ENERGY * 100)}% of the battery used. Flying faster or climbing costs more.`] : [])
      ]
    };
  }
};
