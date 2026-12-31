// What a car costs to run, from the official figures and the person's own driving. Plain sums, done here and nowhere
// else: the server, the card and the tests share them, and no model works any of it out.
//
// A price moves a car's cost in a straight line, and so do miles and the city share, so the point where the cheaper car
// changes is found exactly and not by trying values.

import type { CarEconomy as Economy, CarFuel, CarFuelUse } from '../../apiTypes.js';
import { dollars, fuelPriceWords, milesWords, percent, shownDistance, typedDistance, unitPrice, US_UNITS, type Units } from './units.js';

export { dollars, milesWords, percent, unitPrice };

/** What the sums need of a car: miles per gallon, kWh for 100 miles, or both for one with a plug and a tank. */
export type CarUse = Pick<CarFuelUse, 'fuel' | 'mpg' | 'kwh' | 'electricShare' | 'mixes' | 'electricGas'>;

export interface Driving {
  /** Miles a year. */
  miles: number;
  /** Share of them in town, 0 to 1. */
  city: number;
  /** US dollars a gallon, for the fuels that have a price. */
  fuel: Partial<Record<CarFuel, number>>;
  /** US dollars a kWh. */
  power?: number;
  /** The person's own share of electric miles in a plug-in hybrid. */
  electricShare?: number;
}
/**
 * What a person typed for one car: a year's insurance, tax and repairs, what they were asked to pay for it, and its use
 * (miles per gallon, kWh for 100 miles) when no agency lists it.
 */
export interface Typed { yearly?: number; price?: number; mpg?: number; kwh?: number }

export const USUAL_MILES = 15_000;
/** The same as a round number where people count in kilometres. */
export const usualMiles = (u: Units): number => (u.km ? typedDistance(24_000, u) : USUAL_MILES);
/** The share of town driving in the official combined figure. */
export const USUAL_CITY = 0.55;

export const FUEL_NAMES: Record<CarFuel, string> = { regular: 'regular gas', midgrade: 'midgrade gas', premium: 'premium gas', diesel: 'diesel', e85: 'E85', cng: 'natural gas', hydrogen: 'hydrogen' };

const good = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** Gallons for one mile. The two figures are mixed by distance, so it is the use that is averaged and not the mpg. */
export const gallonsPerMile = (mpg: Economy | undefined, city: number): number | null => {
  if (!mpg) return null;
  if (good(mpg.city) && good(mpg.highway)) return city / mpg.city + (1 - city) / mpg.highway;
  return good(mpg.combined) ? 1 / mpg.combined : null;
};
/** Kilowatt hours for one mile. Gallons listed for 100 miles are counted the same way. */
export const kwhPerMile = (kwh: Economy | undefined, city: number): number | null => {
  if (!kwh) return null;
  if (good(kwh.city) && good(kwh.highway)) return (city * kwh.city + (1 - city) * kwh.highway) / 100;
  return good(kwh.combined) ? kwh.combined / 100 : null;
};

export const isPlugIn = (car: CarUse): boolean => Boolean(car.mpg && car.kwh);
/** The share of miles on electricity: all of them, none, or what was typed or tested for a plug-in hybrid. Null when nobody says. */
export const electricPart = (car: CarUse, own?: number): number | null => {
  if (!car.kwh) return 0;
  if (!car.mpg) return 1;
  const share = own ?? car.electricShare;
  return share !== undefined && share >= 0 && share <= 1 ? share : null;
};

export interface Running {
  /** Dollars a year, or null when a figure for it is missing. */
  cost: number | null;
  /** What was missing, in words. */
  why?: string;
  gallons: number;
  kwh: number;
}

/** Fuel and electricity for a year. */
export const running = (car: CarUse, d: Driving): Running => {
  const share = electricPart(car, d.electricShare);
  const none = (why: string): Running => ({ cost: null, why, gallons: 0, kwh: 0 });
  if (!car.mpg && !car.kwh) return none('no official fuel use');
  if (share === null) return none('how much of it is driven on electricity is not listed');
  const gas = share < 1 ? gallonsPerMile(car.mpg, d.city) : 0;
  const power = share > 0 ? kwhPerMile(car.kwh, d.city) : 0;
  if (gas === null || power === null) return none('no official fuel use');
  // Some plug-in hybrids burn gas on their electric miles as well. Left out, they would look cheaper than they are.
  const mixed = share > 0 && car.mpg && car.mixes ? kwhPerMile(car.electricGas, d.city) : 0;
  if (mixed === null) return none('it burns gas on its electric miles too, and how much is not listed');
  const gallons = d.miles * ((1 - share) * gas + share * mixed);
  const kwh = d.miles * share * power;
  const price = car.fuel ? d.fuel[car.fuel] : undefined;
  if (gallons > 0 && !(price !== undefined && price >= 0)) return none(`no price for ${car.fuel ? FUEL_NAMES[car.fuel] : 'its fuel'}`);
  if (kwh > 0 && !(d.power !== undefined && d.power >= 0)) return none('no price for electricity');
  return { cost: gallons * (price ?? 0) + kwh * (d.power ?? 0), gallons, kwh };
};

/** A year with it: fuel, and what the person typed. */
export const yearCost = (car: CarUse, d: Driving, typed?: Typed): number | null => {
  const run = running(car, d).cost;
  return run === null ? null : run + (typed?.yearly ?? 0);
};
/** All the years it is kept, with the price if one was typed. What it sells for later is not known, so it is not in. */
export const keepCost = (car: CarUse, d: Driving, typed: Typed | undefined, years: number): number | null => {
  const year = yearCost(car, d, typed);
  return year === null ? null : year * years + (typed?.price ?? 0);
};

// ------------------------------------------------------------- fuel prices ---

/**
 * One fuel's price moved by hand moves the others by the same amount: premium stays as much dearer as it is now. A price
 * never goes under zero.
 */
export const movePrices = (base: Partial<Record<CarFuel, number>>, fuel: CarFuel, to: number): Partial<Record<CarFuel, number>> => {
  const from = base[fuel];
  // No price is known at all: the one typed stands for every fuel, and the card says so.
  if (!Object.keys(base).length) return Object.fromEntries(Object.keys(FUEL_NAMES).map((f) => [f, to]));
  if (from === undefined) return { ...base, [fuel]: to };
  return Object.fromEntries(Object.entries(base).map(([f, p]) => [f, f === fuel ? to : Math.max(0, Math.round((p + to - from) * 1000) / 1000)]));
};
/** The fuel its slider stands for: the one most of the cars burn, regular first when it is a tie. */
export const leadFuel = (cars: readonly CarUse[]): CarFuel | null => {
  const count = new Map<CarFuel, number>();
  for (const c of cars) if (c.mpg && c.fuel) count.set(c.fuel, (count.get(c.fuel) ?? 0) + 1);
  const rank = (f: CarFuel) => (count.get(f) ?? 0) * 10 - Object.keys(FUEL_NAMES).indexOf(f);
  return [...count.keys()].sort((a, b) => rank(b) - rank(a))[0] ?? null;
};

// ------------------------------------------------------ where the cheaper one changes ---

/** What can be moved. */
export type Lever = 'miles' | 'city' | 'fuel' | 'power';
/** The driving with one thing at another value. `lead` is the fuel whose slider it is. */
export const at = (d: Driving, lever: Lever, value: number, lead: CarFuel | null): Driving => {
  switch (lever) {
    case 'miles': return { ...d, miles: value };
    case 'city': return { ...d, city: value };
    case 'power': return { ...d, power: value };
    case 'fuel': return lead ? { ...d, fuel: movePrices(d.fuel, lead, value) } : d;
  }
};

export interface Runner { id: string; use: CarUse; typed?: Typed }
export interface Change {
  lever: Lever;
  /** Where it changes. */
  value: number;
  /** Cheaper now, and cheaper past that point. */
  from: string;
  to: string;
  /** Which way to go from here. */
  way: 'up' | 'down';
}

/** The cars with a cost, the cheapest first. */
export const byCost = (cars: readonly Runner[], d: Driving): { id: string; cost: number }[] =>
  cars.flatMap((c) => {
    const cost = yearCost(c.use, d, c.typed);
    return cost === null ? [] : [{ id: c.id, cost }];
  }).sort((a, b) => a.cost - b.cost);

/** The straight line a car's cost makes over one lever, from its two ends. */
const lineFor = (c: Runner, d: Driving, lever: Lever, span: readonly [number, number], lead: CarFuel | null): { a: number; b: number } | null => {
  const [lo, hi] = span;
  const [y0, y1] = [yearCost(c.use, at(d, lever, lo, lead), c.typed), yearCost(c.use, at(d, lever, hi, lead), c.typed)];
  return y0 === null || y1 === null || hi === lo ? null : { a: y0, b: (y1 - y0) / (hi - lo) };
};

/** The nearest place, each way, where another car becomes the cheapest. At most one up and one down. */
export const changesOver = (cars: readonly Runner[], d: Driving, lever: Lever, now: number, span: readonly [number, number], lead: CarFuel | null): Change[] => {
  const first = byCost(cars, d)[0];
  const lines = cars.flatMap((c) => {
    const l = lineFor(c, d, lever, span, lead);
    return l ? [{ id: c.id, ...l }] : [];
  });
  const mine = lines.find((l) => l.id === first?.id);
  if (!mine || lines.length < 2) return [];
  const out: Change[] = [];
  for (const way of ['down', 'up'] as const) {
    let best: Change | null = null;
    for (const other of lines) {
      const slope = other.b - mine.b;
      if (other === mine || Math.abs(slope) < 1e-9) continue;
      const value = span[0] + (mine.a - other.a) / slope;
      // Past it the other one is cheaper only when its cost climbs less in that direction.
      if (value < span[0] || value > span[1] || (way === 'up' ? value <= now || slope >= 0 : value >= now || slope <= 0)) continue;
      if (!best || Math.abs(value - now) < Math.abs(best.value - now)) best = { lever, value, from: mine.id, to: other.id, way };
    }
    if (best) out.push(best);
  }
  return out;
};

/**
 * Years until a car that costs more to buy has paid itself back by costing less to run. Null when a price is missing,
 * when it never does, or when the dearer one is not the cheaper one to run.
 */
export const paysBack = (a: Runner, b: Runner, d: Driving): { dearer: string; years: number } | null => {
  const [pa, pb, ya, yb] = [a.typed?.price, b.typed?.price, yearCost(a.use, d, a.typed), yearCost(b.use, d, b.typed)];
  if (pa === undefined || pb === undefined || ya === null || yb === null || pa === pb) return null;
  const [dearer, cheaper] = pa > pb ? [{ id: a.id, y: ya }, { y: yb }] : [{ id: b.id, y: yb }, { y: ya }];
  const saves = cheaper.y - dearer.y;
  return saves > 0.5 ? { dearer: dearer.id, years: Math.abs(pa - pb) / saves } : null;
};

// -------------------------------------------------------------------- words ---

/** "when regular gas costs less than $2.10 a gallon". */
export const changeWords = (c: Change, lead: CarFuel | null, u: Units = US_UNITS): string => {
  const up = c.way === 'up';
  switch (c.lever) {
    case 'miles': return `${up ? 'above' : 'under'} ${milesWords(typedDistance(Math.round(shownDistance(c.value, u) / 100) * 100, u), u)} a year`;
    case 'city': return `with ${up ? 'more' : 'less'} than ${percent(c.value)} of the ${u.km ? 'driving' : 'miles'} in town`;
    case 'power': return `when electricity costs ${up ? 'more' : 'less'} than ${unitPrice(c.value, u)} a kWh`;
    case 'fuel': return `when ${lead ? FUEL_NAMES[lead] : 'fuel'} costs ${up ? 'more' : 'less'} than ${fuelPriceWords(c.value, u)}`;
  }
};
