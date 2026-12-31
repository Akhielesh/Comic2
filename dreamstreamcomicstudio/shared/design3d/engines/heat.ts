import type { DesignEngineModule, EngineCheck } from '../engines.js';
import type { SolvedDesign, SolvedPart } from '../solve.js';
import { tidyNumber } from '../solve.js';
import { airShare } from './air.js';

// How hot the things that give off heat run. Heat spreads through the whole of a thing, so a motor sheds its heat
// from its bell, case and base together, not from the one part its figures are written on; a heat sink that touches it
// lends its fins; and air driven past carries away far more than still air does.

/** W per m² per kelvin: a surface cooling by natural convection and radiation in still air. */
const STILL_AIR = 8;
/** The same for a surface cooled by liquid. */
const LIQUID = 400;
/** A propeller, a fan or its own speed drives at least this much air over a part that is said to be air-cooled, in m/s. */
const LEAST_DRAUGHT = 8;
/** An air-cooled motor or finned part is open inside: air also crosses its windings and between its fins. */
const OPEN_INSIDE = 2.4;

/** Forced air over a small surface (the wind-chill form, good from about 2 to 20 m/s). */
const driven = (speed: number): number => {
  const v = Math.max(2, Math.min(20, speed));
  return 10.45 - v + 10 * Math.sqrt(v);
};

/** m²: the outside of one copy of a part, from the box around it (a round part fills about four fifths of that). */
const skinOf = (p: SolvedPart): number => {
  const [x, y, z] = p.size;
  return ((2 * (x * y + y * z + z * x)) / 1e6) * (p.part.kind === 'box' || p.part.kind === 'extrude' ? 1 : 0.8);
};

const SHEDS = new Set(['aluminum', 'steel', 'stainless', 'titanium', 'copper', 'brass', 'magnet', 'battery', 'pcb', 'ceramic', 'carbon_fiber', 'generic', 'abs', 'glass', 'polycarbonate', 'acrylic']);

interface HotThing {
  id: string;
  name: string;
  watts: number;
  area: number;
  cooling?: 'air' | 'liquid';
  limit?: number;
  count: number;
  sinks: string[];
}

const hotThings = (solved: SolvedDesign): HotThing[] => {
  const groups = new Map<string, SolvedPart[]>();
  for (const p of solved.parts) {
    const key = p.of ?? p.part.id;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const uses = new Map(solved.frames.map((f) => [f.component.id, f.component]));
  const boxOf = (parts: SolvedPart[]) => {
    const all = parts.flatMap((p) => p.instances.map((i) => i.bounds));
    return { min: [0, 1, 2].map((k) => Math.min(...all.map((b) => b.min[k]))), max: [0, 1, 2].map((k) => Math.max(...all.map((b) => b.max[k]))) };
  };
  const sinks = [...groups].filter(([key, parts]) => uses.get(key)?.use === 'heatsink' || parts.some((p) => /heat ?sink|cooling fin|radiator/i.test(p.part.name) && !p.part.specs?.heatW));
  const out: HotThing[] = [];
  for (const [key, parts] of groups) {
    const hot = parts.filter((p) => p.part.specs?.heatW);
    if (!hot.length) continue;
    const count = Math.max(1, uses.has(key) ? (solved.frames.find((f) => f.component.id === key)?.matrices.length ?? 1) : hot[0].instances.length);
    const watts = hot.reduce((sum, p) => sum + (p.part.specs?.heatW ?? 0) * (p.part.specs?.duty ?? 1) * p.instances.length, 0) / count;
    let area = parts.filter((p) => SHEDS.has(p.part.material ?? 'generic')).reduce((sum, p) => sum + skinOf(p) * p.instances.length, 0) / count;
    // What is inside it sheds nothing by itself: the outside is at most about the box around the whole thing.
    const extent = uses.get(key)?.extent;
    if (extent) {
      const [x, y, z] = [0, 1, 2].map((k) => extent[1][k] - extent[0][k]);
      area = Math.min(area, (2 * (x * y + y * z + z * x) * 0.8) / 1e6);
    }
    const box = boxOf(parts);
    const lent: string[] = [];
    for (const [sinkKey, sinkParts] of sinks) {
      if (sinkKey === key) continue;
      const s = boxOf(sinkParts);
      const near = [0, 1, 2].every((k) => s.min[k] <= box.max[k] + 3 && s.max[k] >= box.min[k] - 3);
      if (!near) continue;
      area += (sinkParts.reduce((sum, p) => sum + skinOf(p) * p.instances.length, 0) / count) * 0.8;
      lent.push(uses.get(sinkKey)?.name ?? sinkParts[0].part.name);
    }
    const limits = hot.map((p) => p.part.specs?.maxTempC).filter((n): n is number => n !== undefined);
    // What makes thrust stands in the air it moves.
    const cooling = hot.find((p) => p.part.specs?.cooling)?.part.specs?.cooling ?? (hot.some((p) => p.part.specs?.thrustG) ? ('air' as const) : undefined);
    out.push({ id: hot[0].part.id, name: uses.get(key)?.name ?? hot[0].part.name, watts, area, count, sinks: lent, ...(cooling ? { cooling } : {}), ...(limits.length ? { limit: Math.min(...limits) } : {}) });
  }
  return out;
};

export const heatEngine: DesignEngineModule = {
  id: 'heat',
  label: 'Heat',
  about: 'how hot the parts that give off heat run',
  inputs: 'on each part that warms up: specs {heatW (watts of heat: nearly all the power electronics use, about a fifth of a motor\'s), maxTempC, cooling:"air" when a propeller, fan or its own speed drives air over it, or "liquid"}; a heatsink component touching it adds its fins; environment {ambientC, speedKmh, altitudeM} for the air around it.',
  applies: ({ solved }) => solved.parts.some((p) => p.part.specs?.heatW),
  run: ({ solved, environment }) => {
    const air = environment.ambientC ?? 25;
    const speed = Math.max(LEAST_DRAUGHT, (environment.speedKmh ?? 0) / 3.6);
    // Thin air carries heat away less well: forced cooling falls with density to about the power 0.8.
    const thin = airShare(environment) ** 0.8;
    const checks: EngineCheck[] = [];
    let total = 0;
    const hot = hotThings(solved)
      .map((t) => {
        const rate = t.cooling === 'liquid' ? LIQUID : t.cooling === 'air' ? driven(speed) * OPEN_INSIDE * thin : STILL_AIR * (0.5 + 0.5 * thin);
        const rise = t.area > 0 ? t.watts / (rate * t.area) : Infinity;
        total += t.watts * t.count;
        return { ...t, rise, temp: air + rise, how: t.cooling === 'liquid' ? 'with liquid cooling' : t.cooling === 'air' ? 'with air moving over it' : 'in still air' };
      })
      .sort((a, b) => (b.limit ? b.temp / b.limit : b.temp / 120) - (a.limit ? a.temp / a.limit : a.temp / 120));
    const words = (temp: number): string => (temp > 600 || !Number.isFinite(temp) ? 'far too hot' : `about ${Math.round(temp)} °C`);
    for (const h of hot) {
      const helped = h.sinks.length ? `, helped by ${h.sinks.join(' and ')}` : '';
      if (h.limit !== undefined && h.temp > h.limit) {
        checks.push({ level: 'fail', text: `${h.name} would run ${words(h.temp)} ${h.how}${helped}, over its limit of ${tidyNumber(h.limit)} °C. ${h.cooling ? 'Give it more surface, more air or a lighter load' : 'Put a heatsink component on it, drive air over it, or give it more surface'}.`, parts: [h.id] });
      } else if (h.limit !== undefined && h.temp > h.limit - Math.max(5, (h.limit - air) * 0.12)) {
        checks.push({ level: 'warn', text: `${h.name} would run ${words(h.temp)} ${h.how}${helped}, close to its limit of ${tidyNumber(h.limit)} °C. Give it a heat sink or more air.`, parts: [h.id] });
      } else if (h.rise > 70 && h.limit === undefined) {
        checks.push({ level: 'warn', text: `${h.name} would run ${words(h.temp)} ${h.how}${helped}. Plan a heat sink or airflow over it.`, parts: [h.id] });
      } else {
        checks.push({ level: 'ok', text: `${h.name} settles at ${words(h.temp)} ${h.how}${helped}.`, parts: [h.id] });
      }
    }
    const worst = hot[0];
    return {
      id: 'heat',
      label: 'Heat',
      headline: worst ? `Closest to its limit: ${worst.name}, at ${words(worst.temp)} ${worst.how}.` : 'Nothing in the design gives off heat.',
      metrics: [
        { label: 'Heat to shed', value: `${tidyNumber(total)} W` },
        { label: 'Air around it', value: `${tidyNumber(air)} °C${environment.altitudeM ? ` at ${tidyNumber(environment.altitudeM)} m` : ''}` }
      ],
      checks,
      assumptions: [
        `Heat spreads through the whole of a component and leaves from its outside: ${STILL_AIR} W per m² per degree in still air, about ${Math.round(driven(speed) * OPEN_INSIDE * thin)} where air is driven through it.`,
        'A first check, not a thermal simulation: parts packed together in a closed body run hotter.'
      ]
    };
  }
};
