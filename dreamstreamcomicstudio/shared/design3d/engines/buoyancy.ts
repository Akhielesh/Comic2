import type { DesignEngineModule, EngineCheck } from '../engines.js';
import { massWords, outerVolume, partVolume, solidShare, tidyNumber } from '../solve.js';

// Whether it floats, how deep it sits, and whether it stays upright. Each copy of a part pushes water aside in
// proportion to how much of its height is under the surface; the waterline is the height at which the water
// pushed aside weighs what the design weighs. Upright stability is the classic check: the centre of the water
// pushed aside, plus how wide the design is at the waterline, against how high its weight sits.

/** g/cm³. */
const DENSITY = { fresh_water: 1.0, sea_water: 1.025 } as const;

interface Float {
  /** mm³ of water this copy pushes aside when fully under. */
  volume: number;
  z0: number;
  z1: number;
  cx: number;
  cy: number;
  wx: number;
  wy: number;
}

const under = (f: Float, z: number): number => (f.z1 - f.z0 <= 0 ? (z >= f.z0 ? 1 : 0) : Math.min(1, Math.max(0, (z - f.z0) / (f.z1 - f.z0))));

export const buoyancyEngine: DesignEngineModule = {
  id: 'buoyancy',
  label: 'Water',
  about: 'whether it floats, how deep it sits and whether it stays upright',
  inputs: 'set environment {fluid:"fresh_water"|"sea_water"}; mark hull or housing parts specs.sealed:true so their whole outer shape pushes water aside (other parts count only their material).',
  applies: ({ environment, solved }) => Boolean(environment.fluid) && solved.instanceCount > 0,
  run: ({ solved, environment }) => {
    const fluid = environment.fluid ?? 'fresh_water';
    const rho = DENSITY[fluid];
    const floats: Float[] = [];
    for (const p of solved.parts) {
      const volume = p.part.specs?.sealed ? outerVolume(p.part) : partVolume(p.part) * solidShare(p.part);
      for (const i of p.instances) {
        floats.push({ volume, z0: i.bounds.min[2], z1: i.bounds.max[2], cx: i.center[0], cy: i.center[1], wx: i.bounds.max[0] - i.bounds.min[0], wy: i.bounds.max[1] - i.bounds.min[1] });
      }
    }
    const floor = solved.bounds.min[2];
    const top = solved.bounds.max[2];
    const lift = (z: number) => (floats.reduce((sum, f) => sum + f.volume * under(f, z), 0) / 1000) * rho;
    const most = lift(top);
    const water = fluid === 'sea_water' ? 'sea water' : 'fresh water';
    const assumptions = [
      'Sealed parts push water aside with their whole outer shape; the rest only with their material.',
      'Each part is sliced as a box at the waterline. Still water, sitting upright.'
    ];
    if (solved.mass >= most) {
      return {
        id: 'buoyancy',
        label: 'Water',
        headline: `It sinks in ${water}.`,
        metrics: [
          { label: 'Weight', value: massWords(solved.mass) },
          { label: 'Most water it can push aside', value: massWords(most) }
        ],
        checks: [{ level: 'fail', text: `It weighs ${massWords(solved.mass)} but can push aside only ${massWords(most)} of water. Make sealed parts bigger, lighten it, or mark the hull as sealed if it keeps water out.` }],
        assumptions
      };
    }
    let lo = floor;
    let hi = top;
    for (let k = 0; k < 48; k += 1) {
      const mid = (lo + hi) / 2;
      if (lift(mid) < solved.mass) lo = mid;
      else hi = mid;
    }
    const line = (lo + hi) / 2;
    const draft = line - floor;
    const freeboard = top - line;
    const reserve = (most - solved.mass) / Math.max(solved.mass, 1e-9);

    // Centre of the water pushed aside, and the waterline's resistance to rolling.
    let vol = 0;
    let bz = 0;
    let bx = 0;
    let by = 0;
    for (const f of floats) {
      const share = under(f, line);
      const v = f.volume * share;
      vol += v;
      bz += v * (f.z0 + (share * (f.z1 - f.z0)) / 2);
      bx += v * f.cx;
      by += v * f.cy;
    }
    const cb = vol > 0 ? [bx / vol, by / vol, bz / vol] : [0, 0, floor];
    const cutting = floats.filter((f) => f.z0 < line && f.z1 >= line && f.wx > 0 && f.wy > 0 && f.z1 > f.z0);
    let area = 0;
    let ax = 0;
    let ay = 0;
    const plane = cutting.map((f) => {
      // The share of its box the part really fills, so a cylinder is not counted as a square.
      const fillShare = Math.min(1, f.volume / (f.wx * f.wy * (f.z1 - f.z0)));
      const a = f.wx * f.wy * fillShare;
      area += a;
      ax += a * f.cx;
      ay += a * f.cy;
      return { f, a, fillShare };
    });
    const px = area > 0 ? ax / area : 0;
    const py = area > 0 ? ay / area : 0;
    let ix = 0;
    let iy = 0;
    for (const { f, a, fillShare } of plane) {
      ix += (f.wx * f.wy ** 3 * fillShare) / 12 + a * (f.cy - py) ** 2;
      iy += (f.wy * f.wx ** 3 * fillShare) / 12 + a * (f.cx - px) ** 2;
    }
    const kb = cb[2] - floor;
    const kg = (solved.balance?.[2] ?? floor) - floor;
    const gm = vol > 0 ? kb + Math.min(ix, iy) / vol - kg : 0;
    const beam = Math.min(solved.size[0], solved.size[1]);

    const checks: EngineCheck[] = [{ level: 'ok', text: `It floats with ${tidyNumber(draft)} mm under water and ${tidyNumber(freeboard)} mm above.` }];
    if (reserve < 0.2) checks.push({ level: 'warn', text: `It floats with little to spare: only ${Math.round(reserve * 100)}% more load would sink it.` });
    if (gm < 0) checks.push({ level: 'fail', text: 'It would roll over: its weight sits too high for how wide it is at the waterline. Lower the heavy parts or widen the hull.' });
    else if (gm < beam * 0.02) checks.push({ level: 'warn', text: 'It floats upright but only just: a small push would roll it. Lower the heavy parts or widen it at the waterline.' });
    if (solved.balance) {
      const off = Math.hypot(solved.balance[0] - cb[0], solved.balance[1] - cb[1]);
      if (off > Math.max(solved.size[0], solved.size[1]) * 0.03) checks.push({ level: 'warn', text: `It would sit tilted: its weight is ${tidyNumber(off)} mm to one side of the water that holds it up.` });
    }
    return {
      id: 'buoyancy',
      label: 'Water',
      headline: gm < 0 ? `It floats in ${water} but would roll over.` : `It floats in ${water}, ${tidyNumber(draft)} mm deep.`,
      metrics: [
        { label: 'Under water', value: `${tidyNumber(draft)} mm` },
        { label: 'Above water', value: `${tidyNumber(freeboard)} mm` },
        { label: 'Spare lift', value: `${Math.round(reserve * 100)}%` },
        { label: 'Upright margin', value: `${tidyNumber(gm)} mm` }
      ],
      checks,
      assumptions
    };
  }
};
