// What can be moved on the car card, as the person counts it: the scale of each slider, its words, and where on it the
// cheapest car changes. All of it stands still while a hand moves.
import { changesOver, changeWords, FUEL_NAMES, isPlugIn, percent, type Change, type Lever } from '../../../../shared/cars/cost';
import { shownDistance, shownFuel, typedDistance, typedFuel, unitPrice, type Units } from '../../../../shared/cars/units';
import type { Moved } from '../../../../shared/cars/own';
import type { Drive } from './useDriving';

export type LeverId = Lever | 'plug' | 'keep';
export interface LeverView {
  id: LeverId;
  label: string;
  /** In the numbers the person sees. */
  value: number | undefined;
  min: number;
  max: number;
  step: number;
  /** "12,000 miles", "$3.19 a gallon". */
  say: (n: number) => string;
  /** Stands before and after the number where it is typed. */
  before?: string;
  after?: string;
  /** Turns a number the person sees into what the sums use. */
  change: (n: number) => Moved;
  /** Where the cheapest car changes, on this scale. */
  marks: { at: number; words: string; to: string }[];
}

/** A round step that cuts a span into about a hundred. */
const stepFor = (span: number): number => {
  const raw = span / 100;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return Number(((raw / mag < 1.5 ? 1 : raw / mag < 3.5 ? 2 : raw / mag < 7.5 ? 5 : 10) * mag).toPrecision(3));
};
/** A scale around a price, wide enough to ask "what if". The usual one holds as long as the price is inside it. */
export const priceSpan = (anchor: number, usual?: readonly [number, number, number]): readonly [number, number, number] => {
  if (usual && anchor >= usual[0] && anchor <= usual[1]) return usual;
  const step = stepFor(anchor * 1.6);
  return [Number((Math.floor((anchor * 0.4) / step) * step).toPrecision(6)), Number((Math.ceil((anchor * 2) / step) * step).toPrecision(6)), step];
};

const signOf = (u: Units): string => unitPrice(0, u).replace(/[\d.,\s]+/g, '');

/** The scales start from here and not from the moving value, so nothing slides under the hand. */
export interface Anchors { fuel?: number; power?: number }

export const leversOf = (drive: Drive, anchors: Anchors): LeverView[] => {
  const { u, setup, runners } = drive;
  const { driving, lead } = setup;
  const out: LeverView[] = [];
  const add = (v: Omit<LeverView, 'marks'>, toModel: (n: number) => number) => {
    const lever = v.id === 'plug' || v.id === 'keep' ? null : v.id;
    const now = v.value;
    const span: [number, number] = [toModel(v.min), toModel(v.max)];
    const changes: Change[] = lever && now !== undefined && runners.length > 1 ? changesOver(runners, driving, lever, toModel(now), span, lead) : [];
    out.push({
      ...v,
      marks: changes.map((c) => ({
        at: ((lever === 'miles' ? shownDistance(c.value, u) : lever === 'fuel' ? shownFuel(c.value, u) : lever === 'city' ? c.value * 100 : c.value) - v.min) / (v.max - v.min),
        to: c.to,
        words: `The ${drive.names[c.to]} is cheapest ${changeWords(c, lead, u)}.`
      }))
    });
  };

  const miles = Math.round(shownDistance(driving.miles, u));
  const [lo, most, step] = u.km ? [1_000, 60_000, 500] : [1_000, 40_000, 500];
  add({ id: 'miles', label: u.km ? 'Kilometres a year' : 'Miles a year', value: miles, min: Math.min(lo, miles), max: Math.max(most, miles), step, say: (n) => `${n.toLocaleString('en-US')} ${u.km ? 'km' : 'miles'}`, change: (n) => ({ miles: typedDistance(n, u) }) }, (n) => typedDistance(n, u));
  add({ id: 'city', label: 'In town', value: Math.round(driving.city * 100), min: 0, max: 100, step: 5, say: (n) => `${n}%`, after: '%', change: (n) => ({ city: n / 100 }) }, (n) => n / 100);

  if (lead) {
    const price = driving.fuel[lead];
    const shown = price === undefined ? undefined : Number(shownFuel(price, u).toFixed(3));
    const [min, max, s] = priceSpan(anchors.fuel ?? shown ?? 1, u.litres ? undefined : [1.5, 7, 0.05]);
    const name = FUEL_NAMES[lead].replace(/^regular gas$/, u.litres ? 'fuel' : 'gas');
    add({ id: 'fuel', label: `${name.charAt(0).toUpperCase()}${name.slice(1)}, a ${u.litres ? 'litre' : 'gallon'}`, value: shown, min: Math.min(min, shown ?? min), max: Math.max(max, shown ?? max), step: s, say: (n) => unitPrice(n, u), before: signOf(u), change: (n) => ({ fuel: typedFuel(n, u) }) }, (n) => typedFuel(n, u));
  }
  if (runners.some((r) => r.use.kwh)) {
    const shown = driving.power === undefined ? undefined : Number(driving.power.toFixed(3));
    const [min, max, s] = priceSpan(anchors.power ?? shown ?? 0.3, u.money === 'USD' ? [0.05, 0.6, 0.01] : undefined);
    add({ id: 'power', label: 'Electricity, a kWh', value: shown, min: Math.min(min, shown ?? min), max: Math.max(max, shown ?? max), step: s, say: (n) => unitPrice(n, u), before: signOf(u), change: (n) => ({ power: n }) }, (n) => n);
  }
  if (runners.some((r) => isPlugIn(r.use))) {
    const own = driving.electricShare;
    const tested = runners.find((r) => isPlugIn(r.use) && r.use.electricShare !== undefined)?.use.electricShare;
    const share = own ?? tested;
    add({ id: 'plug', label: 'Plug-in driven on power', value: share === undefined ? undefined : Math.round(share * 100), min: 0, max: 100, step: 5, say: (n) => percent(n / 100), after: '%', change: (n) => ({ plug: n / 100 }) }, (n) => n);
  }
  return out;
};

export const keepLever = (drive: Drive): LeverView => ({ id: 'keep', label: 'Years you keep it', value: drive.setup.keep, min: 1, max: 15, step: 1, say: (n) => `${n} ${n === 1 ? 'year' : 'years'}`, change: (n) => ({ keep: n }), marks: [] });

/** A typed number: "1,85" and "1.85", "12,000" and "12 000". Null for anything else. */
export const readNumber = (raw: string): number | null => {
  const s = raw.replace(/[^\d.,]/g, '');
  if (!/\d/.test(s)) return null;
  const comma = /^\d+,\d{1,2}$/.test(s);
  const n = Number(comma ? s.replace(',', '.') : s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
