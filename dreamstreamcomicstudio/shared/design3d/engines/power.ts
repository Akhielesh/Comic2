import type { DesignEngineModule, EngineCheck } from '../engines.js';
import type { DesignEnvironment } from '../spec.js';
import type { SolvedDesign } from '../solve.js';
import { tidyNumber } from '../solve.js';
import { cruiseOf } from './aero.js';
import { hoverOf } from './flight.js';

// Whether the supply can run the loads, and for how long. A source is a part with stored energy; a load is a
// part that draws power. Everything is per copy, so four motors written once count four times.

/** The share of a battery's stored energy that is used before it must be recharged. */
export const USABLE_ENERGY = 0.8;

/** The largest steady current, in amps, for short runs of copper wire inside equipment, by gauge. */
const WIRE: [number, number][] = [
  [3.5, 24],
  [7, 22],
  [11, 20],
  [16, 18],
  [22, 16],
  [32, 14],
  [41, 12],
  [55, 10],
  [73, 8]
];

export interface PowerPicture {
  busV: number | null;
  energyWh: number;
  /** The most the supply can give, in amps, when every source says. */
  supplyA: number | null;
  capacityAh: number;
  peakW: number;
  typicalW: number;
  sources: string[];
  /** The voltages that regulators and converters in the design supply. */
  regulated: number[];
  loads: { id: string; name: string; watts: number; typical: number; count: number; voltage?: number; thrust: boolean }[];
}

/** What the design says about electricity, added up. Shared with the flight engine. */
export const powerPicture = (solved: SolvedDesign): PowerPicture => {
  const sources = solved.parts.filter((p) => p.part.specs?.capacityWh || p.part.specs?.capacityMah);
  const busV = sources.find((p) => p.part.specs?.voltage)?.part.specs?.voltage ?? solved.parts.find((p) => p.part.specs?.voltage && (p.part.specs.powerW || p.part.specs.currentA))?.part.specs?.voltage ?? null;
  let energyWh = 0;
  let capacityAh = 0;
  let supplyA: number | null = sources.length ? 0 : null;
  for (const p of sources) {
    const s = p.part.specs ?? {};
    const n = p.instances.length;
    const v = s.voltage ?? busV ?? 0;
    energyWh += (s.capacityWh ?? ((s.capacityMah ?? 0) / 1000) * v) * n;
    capacityAh += (s.capacityMah ? s.capacityMah / 1000 : v > 0 && s.capacityWh ? s.capacityWh / v : 0) * n;
    if (supplyA !== null) supplyA = s.maxCurrentA ? supplyA + s.maxCurrentA * n : null;
  }
  const loads = solved.parts
    .filter((p) => !sources.includes(p) && (p.part.specs?.powerW || p.part.specs?.currentA))
    .map((p) => {
      const s = p.part.specs ?? {};
      const watts = s.powerW ?? (s.currentA ?? 0) * (s.voltage ?? busV ?? 0);
      return { id: p.part.id, name: p.part.name, watts, typical: watts * (s.duty ?? 1), count: p.instances.length, voltage: s.voltage, thrust: Boolean(s.thrustG) };
    });
  return {
    busV,
    energyWh,
    supplyA,
    capacityAh,
    peakW: loads.reduce((sum, l) => sum + l.watts * l.count, 0),
    typicalW: loads.reduce((sum, l) => sum + l.typical * l.count, 0),
    sources: sources.map((p) => p.part.name),
    regulated: solved.parts.flatMap((p) => (p.part.specs?.outputVoltage ? [p.part.specs.outputVoltage] : [])),
    loads
  };
};

/** What a craft draws in the air: hovering on its thrust, or cruising on its wing. Null for anything that does not fly. */
const flightPower = (solved: SolvedDesign, env: DesignEnvironment): { watts: number; how: string } | null => {
  const hover = hoverOf(solved, env);
  if (hover) return { watts: hover.watts, how: 'hovering' };
  const cruise = cruiseOf(solved, env);
  return cruise ? { watts: cruise.watts, how: `cruising at ${Math.round(cruise.kmh)} km/h` } : null;
};

export const timeWords = (hours: number): string => {
  // Estimates: two figures say all that is known.
  const two = (n: number) => (n < 10 ? String(Math.round(n * 10) / 10) : String(Math.round(n)));
  const minutes = hours * 60;
  if (minutes < 1) return `${Math.max(1, Math.round(minutes * 60))} seconds`;
  if (minutes < 90) return `${two(minutes)} minutes`;
  if (hours < 48) return `${two(hours)} hours`;
  return `${two(hours / 24)} days`;
};

export const powerEngine: DesignEngineModule = {
  id: 'power',
  label: 'Electricity',
  about: 'whether the supply can run the loads, and for how long',
  inputs: 'on a battery or supply: specs {voltage, capacityMah or capacityWh, maxCurrentA}; on anything that draws power: specs {powerW or currentA, voltage, duty (the share of full use in normal running)}.',
  applies: ({ solved }) => solved.parts.some((p) => p.part.specs && (p.part.specs.capacityWh || p.part.specs.capacityMah || p.part.specs.powerW || p.part.specs.currentA)),
  run: ({ solved, environment }) => {
    const pic = powerPicture(solved);
    const flying = flightPower(solved, environment);
    const typicalW = flying ? flying.watts : pic.typicalW;
    const use = flying ? flying.how : 'in normal use';
    const checks: EngineCheck[] = [];
    const metrics = [];
    const peakA = pic.busV ? pic.peakW / pic.busV : null;
    if (pic.sources.length) metrics.push({ label: 'Supply', value: `${pic.busV ? `${tidyNumber(pic.busV)} V, ` : ''}${tidyNumber(pic.energyWh)} Wh` });
    metrics.push({ label: 'Full draw', value: `${tidyNumber(pic.peakW)} W${peakA ? ` (${tidyNumber(peakA)} A)` : ''}` });
    if (typicalW !== pic.peakW) metrics.push({ label: flying ? 'Draw in flight' : 'Normal draw', value: `${tidyNumber(typicalW)} W` });

    let headline = `The loads draw ${tidyNumber(pic.peakW)} W at full use.`;
    if (!pic.sources.length) {
      checks.push({ level: 'note', text: 'There is no battery or supply in the design, so there is no running time.' });
    } else if (pic.energyWh <= 0) {
      checks.push({ level: 'note', text: 'The supply gives its capacity in mAh but no voltage, so its energy cannot be worked out.' });
    } else if (typicalW > 0) {
      const hours = (pic.energyWh * USABLE_ENERGY) / typicalW;
      metrics.push({ label: 'Runs for', value: `about ${timeWords(hours)}` });
      headline = `It runs for about ${timeWords(hours)} ${use}.`;
      if (hours * 60 < 1) checks.push({ level: 'warn', text: 'The supply is empty in under a minute at this draw.' });
    }
    if (peakA !== null && pic.supplyA !== null && pic.supplyA > 0 && peakA > pic.supplyA) {
      checks.push({ level: 'fail', text: `At full use the loads draw ${tidyNumber(peakA)} A but the supply gives at most ${tidyNumber(pic.supplyA)} A. Use a supply rated for more, or lighter loads.` });
    } else if (peakA !== null && pic.supplyA === null && pic.capacityAh > 0 && peakA / pic.capacityAh > 40) {
      checks.push({ level: 'warn', text: `Full use draws ${tidyNumber(peakA / pic.capacityAh)} times the battery's capacity per hour. Check the pack's current rating.` });
    }
    // Loads at a voltage the supply does not give. A regulator in the design serves everything at its voltage or below
    // (small parts carry their own step-down); without one, they are named together, once.
    const odd = pic.busV ? pic.loads.filter((l) => l.voltage && Math.abs(l.voltage - (pic.busV as number)) / (pic.busV as number) > 0.15) : [];
    const served = Math.max(0, ...pic.regulated) * 1.1;
    const unserved = odd.filter((l) => (l.voltage as number) > served);
    if (unserved.length) {
      const volts = [...new Set(unserved.map((l) => l.voltage as number))].sort((a, b) => b - a);
      const names = [...new Set(unserved.map((l) => l.name))];
      checks.push({
        level: 'warn',
        text: `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''} ${names.length === 1 ? 'needs' : 'need'} ${volts.map(tidyNumber).join(' or ')} V but the supply is ${tidyNumber(pic.busV as number)} V. Add one regulator (specs.outputVoltage ${tidyNumber(volts[0])}).`,
        parts: unserved.slice(0, 8).map((l) => l.id)
      });
    } else if (odd.length) checks.push({ level: 'ok', text: `A regulator supplies the ${pic.regulated.map((v) => `${tidyNumber(v)} V`).join(' and ')} parts from the ${tidyNumber(pic.busV as number)} V supply.` });
    const normalA = pic.busV ? typicalW / pic.busV : null;
    if (normalA !== null && normalA > 0) {
      const gauge = WIRE.find(([amps]) => normalA <= amps);
      metrics.push({ label: 'Main leads', value: gauge ? `${gauge[1]} AWG or thicker` : 'thicker than 8 AWG, or split across leads' });
    }
    if (!checks.some((c) => c.level === 'fail' || c.level === 'warn') && pic.sources.length && pic.energyWh > 0) checks.push({ level: 'ok', text: 'The supply covers the loads.' });
    return {
      id: 'power',
      label: 'Electricity',
      headline,
      metrics,
      checks,
      assumptions: [
        `Running time uses ${Math.round(USABLE_ENERGY * 100)}% of the stored energy and the ${flying ? 'power it needs to stay in the air' : 'normal draw'}.`,
        'Wire sizes carry the normal draw over short runs inside equipment; long runs and long bursts need thicker wire.'
      ]
    };
  }
};
