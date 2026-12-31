import type { DesignEngineModule, EngineCheck } from '../engines.js';
import type { SolvedDesign } from '../solve.js';
import { tidyNumber } from '../solve.js';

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
    loads
  };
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
  run: ({ solved }) => {
    const pic = powerPicture(solved);
    const checks: EngineCheck[] = [];
    const metrics = [];
    const peakA = pic.busV ? pic.peakW / pic.busV : null;
    if (pic.sources.length) metrics.push({ label: 'Supply', value: `${pic.busV ? `${tidyNumber(pic.busV)} V, ` : ''}${tidyNumber(pic.energyWh)} Wh` });
    metrics.push({ label: 'Full draw', value: `${tidyNumber(pic.peakW)} W${peakA ? ` (${tidyNumber(peakA)} A)` : ''}` });
    if (pic.typicalW !== pic.peakW) metrics.push({ label: 'Normal draw', value: `${tidyNumber(pic.typicalW)} W` });

    let headline = `The loads draw ${tidyNumber(pic.peakW)} W at full use.`;
    if (!pic.sources.length) {
      checks.push({ level: 'note', text: 'There is no battery or supply in the design, so there is no running time.' });
    } else if (pic.energyWh <= 0) {
      checks.push({ level: 'note', text: 'The supply gives its capacity in mAh but no voltage, so its energy cannot be worked out.' });
    } else if (pic.typicalW > 0) {
      const hours = (pic.energyWh * USABLE_ENERGY) / pic.typicalW;
      metrics.push({ label: 'Runs for', value: `about ${timeWords(hours)}` });
      headline = `It runs for about ${timeWords(hours)} in normal use.`;
      if (hours * 60 < 1) checks.push({ level: 'warn', text: 'The supply is empty in under a minute at this draw.' });
    }
    if (peakA !== null && pic.supplyA !== null && pic.supplyA > 0 && peakA > pic.supplyA) {
      checks.push({ level: 'fail', text: `At full use the loads draw ${tidyNumber(peakA)} A but the supply gives at most ${tidyNumber(pic.supplyA)} A. Use a supply rated for more, or lighter loads.` });
    } else if (peakA !== null && pic.supplyA === null && pic.capacityAh > 0 && peakA / pic.capacityAh > 40) {
      checks.push({ level: 'warn', text: `Full use draws ${tidyNumber(peakA / pic.capacityAh)} times the battery's capacity per hour. Check the pack's current rating.` });
    }
    for (const l of pic.loads) {
      if (pic.busV && l.voltage && Math.abs(l.voltage - pic.busV) / pic.busV > 0.1) {
        checks.push({ level: 'warn', text: `${l.name} needs ${tidyNumber(l.voltage)} V but the supply is ${tidyNumber(pic.busV)} V, so it needs a regulator.`, parts: [l.id] });
      }
    }
    const normalA = pic.busV ? pic.typicalW / pic.busV : null;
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
        `Running time uses ${Math.round(USABLE_ENERGY * 100)}% of the stored energy and the normal draw.`,
        'Wire sizes carry the normal draw over short runs inside equipment; long runs and long bursts need thicker wire.'
      ]
    };
  }
};
