// The person's own driving and what they typed about a car, kept with their other lists and nowhere else. What is set on
// a card comes first, then what they said when they asked, then what they set on an earlier card, then the official
// test's own figures.

import type { CarChooserArtifact, CarFuel } from '../../apiTypes.js';
import type { DrivingData, OwnCar, OwnDriving } from '../board/data/types.js';
import { daysBetween } from '../board/data/dates.js';
import { movePrices, USUAL_CITY, usualMiles, type Driving, type Typed } from './cost.js';
import { fuelLed } from './words.js';
import { unitsFor, type Units } from './units.js';

/** A price somebody typed longer ago than this is not used on a new card. */
export const OWN_PRICE_DAYS = 60;
export const USUAL_KEEP = 5;

/** What was moved on this card. A price of null is the published one again. */
export interface Moved { miles?: number; city?: number; fuel?: number | null; power?: number | null; plug?: number; keep?: number }
export interface Setup {
  driving: Driving;
  /** Years the car is kept. */
  keep: number;
  /** The fuel the price slider stands for. */
  lead: CarFuel | null;
  /** This price is the person's own and not the published one. */
  mine: { fuel: boolean; power: boolean };
}

const meOf = (data: DrivingData | undefined): OwnDriving | undefined => data?.me[0];

export const setupFor = (d: CarChooserArtifact, data: DrivingData | undefined, moved: Moved, today: string): Setup => {
  const me = meOf(data);
  const said = d.driving;
  const u = unitsFor(d);
  const typed = typedFor(data, u);
  const lead = fuelLed(d, typed);
  // What they set after this card was made is newer than what they said for it.
  const newer = Boolean(me && me.at > d.checkedAt);
  const pick = <T>(now: T | undefined, own: T | undefined, asked: T | undefined): T | undefined => now ?? (newer ? (own ?? asked) : (asked ?? own));
  const fresh = Boolean(me?.pricesOn && me.money === u.money && Math.abs(daysBetween(me.pricesOn, today)) <= OWN_PRICE_DAYS);
  const ownFuel = fresh && me?.fuel !== undefined ? { kind: me.fuelKind ?? lead, price: me.fuel } : undefined;
  const fuel = moved.fuel === null ? undefined : pick(moved.fuel === undefined ? undefined : { kind: lead, price: moved.fuel }, ownFuel, said.fuel === undefined ? undefined : { kind: lead, price: said.fuel });
  const power = moved.power === null ? undefined : pick(moved.power, fresh ? me?.power : undefined, said.power);
  const plug = moved.plug ?? me?.plug;
  return {
    driving: {
      miles: pick(moved.miles, me?.miles, said.miles) ?? usualMiles(u),
      city: pick(moved.city, me?.city, said.city) ?? USUAL_CITY,
      fuel: fuel?.kind ? movePrices(d.prices.fuel, fuel.kind, fuel.price) : d.prices.fuel,
      ...((power ?? d.prices.power) !== undefined ? { power: power ?? d.prices.power } : {}),
      ...(plug !== undefined ? { electricShare: plug } : {})
    },
    keep: pick(moved.keep, me?.keep, said.years) ?? USUAL_KEEP,
    lead,
    mine: { fuel: Boolean(fuel?.kind), power: power !== undefined }
  };
};

/** What they typed for each car, by its id. Money typed in another currency is left out. */
export const typedFor = (data: DrivingData | undefined, u: Units): Record<string, Typed> =>
  Object.fromEntries((data?.cars ?? []).map((c) => [c.id, { ...(c.money === u.money ? { ...(c.price !== undefined ? { price: c.price } : {}), ...(c.yearly !== undefined ? { yearly: c.yearly } : {}) } : {}), ...(c.mpg ? { mpg: c.mpg } : {}), ...(c.kwh ? { kwh: c.kwh } : {}) }]));

/** The driving as it stands on the card, kept for the next one. Prices only when they were moved. */
export const saveDriving = (data: DrivingData, moved: Moved, setup: Setup, u: Units, now: Date, today: string): DrivingData => {
  const { fuel: _f, fuelKind: _k, power: _p, money: _m, pricesOn: _o, ...rest } = meOf(data) ?? ({ id: 'me', at: '' } as OwnDriving);
  const priced = setup.mine.fuel || setup.mine.power;
  const lead = setup.lead;
  return {
    ...data,
    me: [{
      ...rest,
      id: 'me',
      miles: setup.driving.miles,
      city: setup.driving.city,
      ...(moved.keep !== undefined ? { keep: moved.keep } : {}),
      ...(moved.plug !== undefined ? { plug: moved.plug } : {}),
      ...(setup.mine.fuel && lead && setup.driving.fuel[lead] !== undefined ? { fuel: setup.driving.fuel[lead], fuelKind: lead } : {}),
      ...(setup.mine.power ? { power: setup.driving.power } : {}),
      ...(priced ? { money: u.money, pricesOn: today } : {}),
      at: now.toISOString()
    }]
  };
};

const MOST_CARS = 40;
export const saveCar = (data: DrivingData, car: { id: string; name: string }, change: Typed & { pick?: boolean }, u: Units, today: string): DrivingData => {
  const was = data.cars.find((c) => c.id === car.id);
  const sameMoney = !was?.money || was.money === u.money;
  const next: OwnCar = { ...(was ?? {}), ...(sameMoney ? {} : { price: undefined, yearly: undefined }), ...change, id: car.id, name: car.name, money: u.money, on: today };
  for (const k of ['price', 'yearly', 'mpg', 'kwh', 'pick'] as const) if (!next[k]) delete next[k];
  const rest = data.cars.filter((c) => c.id !== car.id);
  const holds = next.price !== undefined || next.yearly !== undefined || next.mpg !== undefined || next.kwh !== undefined || next.pick;
  return { ...data, cars: holds ? [next, ...rest].slice(0, MOST_CARS) : rest };
};
export const pickedIn = (data: DrivingData | undefined, ids: readonly string[]): string | undefined => data?.cars.find((c) => c.pick && ids.includes(c.id))?.id;
