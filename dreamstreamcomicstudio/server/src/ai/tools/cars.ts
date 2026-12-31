// Two to four real cars side by side: what they use, how they did in crash tests, what was recalled, what owners report by
// part and by model year, and what a year costs for the person's own driving.
//
// The agencies are asked together (carSources.ts), and each one that does not answer is named, so that it never reads as
// "none". Every sum is made by plain code (shared/cars). A VIN is a person's own: only the part that says what the car is
// goes to the decoder, once, and it is taken out of the arguments before anything else happens, so that no saved card, no
// message and no log can hold it.

import type { CarChooserArtifact, CarItem, CarRecallLine, CarSourceCheck, CarSourceId } from '../../../../apiTypes.js';
import { carKey, FIRST_YEAR, readCar, type CarAsked } from '../../../../shared/cars/names.js';
import { factLines, missedWords } from '../../../../shared/cars/words.js';
import { LITRES } from '../../../../shared/cars/units.js';
import { findVin } from '../../../../shared/cars/vin.js';
import { SOLD_UNKNOWN } from '../../../../shared/cars/years.js';
import { countryCodeOf, countryName, currencyOfCountry } from '../trip/place.js';
import { askCrash, askFuelPrices, askFuelUse, askReports, askStatePower, canAskPower, decodeVin, FUEL_PRICE_PAGE, readVin, reportNames, stateOf, type CrashRead, type ReportsRead, type UseRead } from './carSources.js';
import { failureReason } from './http.js';
import { findRecalls } from './recalls.js';
import type { ChatTool, ToolContext, ToolExecResult } from './types.js';

export const MAX_CARS = 4;
/** All of it, inside the time one tool call has (toolDeadline.ts). */
const TOTAL_MS = 17_500;
const VIN_MS = 5_000;

// ---------------------------------------------------------------- what was asked ---

type Args = Record<string, unknown>;
interface AskedCar extends CarAsked {
  /** FuelEconomy.gov's number for the version that was picked. */
  versionId?: string;
  allYears?: boolean;
  fromVin?: boolean;
}

/**
 * Takes every VIN out of the arguments, wherever it was put, and gives back the first. One typed with a mistake counts too. The arguments themselves are
 * changed: a card is saved with them, and a refresh sends them again.
 */
export const takeVin = (args: Args): string | undefined => {
  let found = typeof args.vin === 'string' && args.vin.trim() ? args.vin : undefined;
  delete args.vin;
  const without = (v: unknown): unknown => {
    if (typeof v === 'string') {
      let left = v;
      for (let at = findVin(left), n = 0; at && n < 20; at = findVin(left), n += 1) {
        found ??= at.vin;
        left = at.rest;
      }
      return left;
    }
    if (Array.isArray(v)) return v.map(without);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k, x]) => k !== 'vin' || void (found ??= typeof x === 'string' ? x : undefined)).map(([k, x]) => [k, without(x)]));
    return v;
  };
  for (const [k, v] of Object.entries(args)) args[k] = without(v);
  return found;
};

const number = (v: unknown, lo: number, hi: number): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/[$,%\s]/g, '')) : NaN;
  return Number.isFinite(n) && n >= lo && n <= hi ? n : undefined;
};

/** `unread` gets what somebody typed that names no car. */
const readCars = (raw: unknown, unread: string[]): AskedCar[] =>
  (Array.isArray(raw) ? raw : raw ? [raw] : []).slice(0, 12).flatMap((r): AskedCar[] => {
    const car = readCar(r);
    if (!car) {
      if (typeof r === 'string' && r.trim()) unread.push(r.trim().slice(0, 40));
      return [];
    }
    const o = (r && typeof r === 'object' ? r : {}) as Args;
    const versionId = /^\d{1,7}$/.test(String(o.version_id ?? '')) ? String(o.version_id) : undefined;
    return [{ ...car, ...(versionId ? { versionId } : {}), ...(o.all_years === true ? { allYears: true } : {}), ...(o.from_vin === true ? { fromVin: true } : {}) }];
  });

/** The car as arguments again, for the card's own next question. */
const argOf = (c: AskedCar): Args => ({
  ...(c.make ? { make: c.make } : {}),
  model: c.model,
  ...(c.year ? { year: c.year } : {}),
  ...(c.version ? { version: c.version } : {}),
  ...(c.versionId ? { version_id: c.versionId } : {}),
  ...(c.allYears ? { all_years: true } : {}),
  ...(c.fromVin ? { from_vin: true } : {})
});

/** Model years to compare around the one asked about: fewer for each car when there are more of them. */
export const yearsAround = (year: number, cars: number, all: boolean, now: Date): number[] => {
  const n = all ? 13 : cars <= 1 ? 9 : cars === 2 ? 7 : cars === 3 ? 6 : 5;
  const last = Math.min(now.getFullYear() + (now.getMonth() >= 8 ? 1 : 0), year + Math.floor(n / 2));
  return Array.from({ length: n }, (_, i) => Math.max(last, year) - n + 1 + i).filter((y) => y >= Math.max(FIRST_YEAR, 1995) || y === year);
};

// ------------------------------------------------------------------- one car ---

const cut = (s: string | undefined, max: number): string | undefined => {
  if (!s || s.length <= max) return s || undefined;
  return `${s.slice(0, max).replace(/\s+\S*$/, '')}…`;
};

interface RecallRead { list: CarRecallLine[]; state: CarSourceCheck['state']; why?: string; names?: string[] }
const recallsFor = async (car: AskedCar & { year: number }, timeoutMs: number, signal?: AbortSignal): Promise<RecallRead> => {
  // Asked under the agency's own name for the car, so that a hybrid's recalls are the hybrid's.
  const own = await reportNames(car, Math.min(timeoutMs, 6_000)).catch(() => null);
  // One name is taken as it is. A pickup has one for each cab, and all of them are the car: the model's own name finds them.
  const power = /\b(?:plug-?in hybrid|hybrid|phev|electric|ev|diesel)\b/i.exec(car.version ?? '')?.[0];
  const product = own?.mine.length === 1 ? own.mine[0] : [car.model, power].filter(Boolean).join(' ');
  const a = await findRecalls({ brand: own?.make || car.make, product, year: car.year, category: 'vehicle', country: 'US' }, signal);
  const check = a.checks.find((c) => c.source === 'nhtsa');
  const list = a.notices
    .filter((n) => n.source === 'nhtsa' && n.strength === 'exact')
    .map((n): CarRecallLine => ({ id: n.id, title: n.title, url: n.url, ...(n.number ? { number: n.number } : {}), ...(n.date ? { date: n.date } : {}), ...(n.hazard ? { hazard: cut(n.hazard, 260) } : {}), ...(n.remedy ? { remedy: cut(n.remedy, 260) } : {}), ...(n.urgent ? { urgent: n.urgent } : {}) }))
    .sort((x, y) => Number(Boolean(y.urgent)) - Number(Boolean(x.urgent)) || (y.date ?? '').localeCompare(x.date ?? ''))
    .slice(0, 20);
  if (list.length) return { list, state: check?.state === 'part' || a.found.exact > list.length ? 'part' : 'ok' };
  if (!check || check.state === 'missed') return { list, state: 'missed', why: check?.why ?? 'no answer' };
  if (check.state === 'ask') return { list, state: 'none', ...(a.names?.length ? { names: a.names.slice(0, 60) } : {}) };
  // Nothing in half an answer is not "none".
  return check.state === 'part' ? { list, state: 'part', why: check.why } : { list, state: 'ok' };
};

/** A read that ends in time, one way or the other. */
const inTime = <T>(work: Promise<T>, ms: number, signal?: AbortSignal): Promise<{ value: T } | { why: string }> =>
  new Promise((resolve, reject) => {
    const stop = () => reject(signal?.reason ?? new Error('stopped'));
    if (signal?.aborted) {
      work.catch(() => undefined);
      return stop();
    }
    const late = setTimeout(() => resolve({ why: 'no answer in time' }), Math.max(1, ms));
    signal?.addEventListener('abort', stop, { once: true });
    work
      .then((value) => resolve({ value }), (err: unknown) => resolve({ why: failureReason(err) }))
      .finally(() => {
        clearTimeout(late);
        signal?.removeEventListener('abort', stop);
      });
  });

const checkOf = <T>(source: CarSourceId, got: { value: T } | { why: string }, read: (v: T) => Omit<CarSourceCheck, 'source'>): CarSourceCheck => ({ source, ...('why' in got ? { state: 'missed' as const, why: got.why } : read(got.value)) });

const lookUp = async (car: AskedCar, cars: number, now: Date, ms: number, signal?: AbortSignal): Promise<CarItem> => {
  const year = car.year ?? now.getFullYear();
  const asked = { ...car, year };
  const base = {
    id: carKey({ ...asked, version: car.versionId ?? car.version }),
    make: car.make ?? '',
    model: car.model,
    year,
    ...(car.version ? { version: car.version } : {}),
    ...(car.year ? {} : { yearOurs: true as const }),
    ...(car.fromVin ? { fromVin: true as const } : {})
  };
  // A make that is not sold here: no US agency has it, and asking would only cost time.
  if (!car.make) return { ...base, years: [], checks: (['use', 'crash', 'recalls', 'reports'] as const).map((source) => ({ source, state: 'none' as const })) };
  const [use, crash, recalls, reports] = await Promise.all([
    inTime<UseRead>(askFuelUse(asked, ms - 1_500, car.versionId), ms, signal),
    inTime<CrashRead>(askCrash(asked, ms - 1_500), ms, signal),
    inTime<RecallRead>(recallsFor(asked, ms - 1_500, signal), ms, signal),
    inTime<ReportsRead>(askReports(asked, yearsAround(year, cars, car.allYears === true, now), ms - 1_500), ms, signal)
  ]);
  const years = 'value' in reports ? reports.value.years : [];
  const lost = years.filter((y) => y.state === 'missed').length;
  return {
    ...base,
    ...('value' in use && use.value.use ? { use: use.value.use } : {}),
    ...('value' in use && use.value.versions.length > 1 ? { versions: use.value.versions } : {}),
    ...('value' in crash && crash.value.crash ? { crash: crash.value.crash } : {}),
    ...('value' in crash && crash.value.also.length ? { alsoTested: crash.value.also } : {}),
    ...('value' in recalls && recalls.value.state !== 'missed' ? { recalls: recalls.value.list } : {}),
    years,
    ...('value' in reports && reports.value.countedAs.length ? { countedAs: reports.value.countedAs } : {}),
    checks: [
      checkOf('use', use, (v) => (v.use ? { state: 'ok' } : { state: 'none', ...(v.names ? { names: v.names } : {}) })),
      checkOf('crash', crash, (v) => (v.crash ? { state: 'ok' } : { state: 'none', ...(v.names ? { names: v.names } : {}) })),
      checkOf('recalls', recalls, (v) => ({ state: v.state, ...(v.why ? { why: v.why } : {}), ...(v.names ? { names: v.names } : {}) })),
      checkOf('reports', reports, (v) =>
        !v.years.length ? { state: 'none', ...(v.names ? { names: v.names } : {}) }
        : lost === v.years.length ? { state: 'missed', why: 'no answer in time' }
        : { state: lost || v.years.some((y) => y.state === 'part') ? 'part' : 'ok' })
    ]
  };
};

// ------------------------------------------------------------------ prices ---

const readPrices = async (state: string | undefined): Promise<CarChooserArtifact['prices']> => {
  const [pump, home] = await Promise.all([
    inTime(askFuelPrices(8_000), 8_500),
    state && canAskPower() ? inTime(askStatePower(state, 8_000), 8_500) : Promise.resolve(null)
  ]);
  const fuel = 'value' in pump ? pump.value : null;
  // It gives no day of its own, so the day it was read is the one that is said.
  const us = { source: 'FuelEconomy.gov', url: FUEL_PRICE_PAGE, place: 'US average', ...(fuel ? { read: fuel.at } : {}) };
  const mine = home && 'value' in home ? home.value : null;
  return {
    fuel: fuel?.fuel ?? {},
    ...(fuel ? { fuelFrom: us } : {}),
    ...(mine ? { power: mine.price, powerFrom: mine.from } : fuel?.power ? { power: fuel.power, powerFrom: us } : {}),
    ...(fuel ? {} : { missed: ['FuelEconomy.gov did not answer about gas prices. Type yours.'] })
  };
};

// -------------------------------------------------------------------- the tool ---

const DESCRIPTION =
  'Compare two to four real cars, or check one, with official US data: EPA fuel use or electricity, NHTSA crash ratings, open recalls, what owners report by part and by model year, and what each costs a year to run for the person\'s own miles, city share and fuel or power price. ' +
  'Use for "CR-V or RAV4", "which years of the Ford Escape to avoid", "is a 2018 Nissan Rogue reliable", "what will this car cost me to run", "gas or electric for my commute", or a VIN someone wants checked before buying. ' +
  'When someone only describes what they need, choose two to four real models that fit and pass them; say in one sentence why those. The card has sliders for miles, city share, fuel and power, and shows where the cheaper car changes. ' +
  'US cars only: for another country the running cost still works from numbers the person types. It has NO car prices, no insurance, no resale value and no dealer stock: never state one. Not for recalls of other things (check_recalls), directions, car parts to buy (find_products) or repair instructions.';

export const makeCarTool = (ctx?: ToolContext): ChatTool => ({
  name: 'compare_cars',
  description: DESCRIPTION,
  parameters: {
    type: 'object',
    properties: {
      cars: {
        type: 'array',
        maxItems: MAX_CARS,
        description: `The cars, at most ${MAX_CARS}. To ask which years of one model to avoid, pass that one car.`,
        items: {
          type: 'object',
          properties: {
            make: { type: 'string', description: 'The maker: "Honda".' },
            model: { type: 'string', description: 'The model alone: "CR-V", "F-150", "Model 3".' },
            year: { type: 'integer', description: 'Model year. Leave it out when none was said.' },
            version: { type: 'string', description: 'Engine, drive or trim if it was said: "hybrid", "AWD", "3.5L EcoBoost".' }
          },
          required: ['model']
        }
      },
      vin: { type: 'string', description: 'A VIN the person gave. Pass it here and nowhere else, and never repeat it in your answer.' },
      miles_per_year: { type: 'number', description: 'Only when they said how far they drive. Turn a daily commute or kilometres into miles a year.' },
      city_percent: { type: 'number', description: 'Share of the driving in town, 0 to 100, only when they said it.' },
      fuel_price: { type: 'number', description: 'Only when they said it: the price of a gallon in the US, of a litre elsewhere.' },
      power_price: { type: 'number', description: 'Only when they said it: the price of one kWh, as 0.17.' },
      years: { type: 'integer', description: 'How many years they will keep it, only when they said it.' },
      state: { type: 'string', description: 'US state, only when they said it, for its price of electricity.' },
      country: { type: 'string', description: 'Country, only when they said it. Omit for where they are.' }
    }
  },
  execute: async (args, signal): Promise<ToolExecResult> => {
    // First of all, and before anything can fail: from here on nothing holds the VIN but this one variable.
    const vin = takeVin(args);
    const now = new Date();
    const until = Date.now() + TOTAL_MS;
    const unread: string[] = [];
    let cars = readCars(args.cars ?? (args.model ? { make: args.make, model: args.model, year: args.year, version: args.version } : undefined), unread);
    let vinNote = '';
    if (vin) {
      const read = readVin(vin);
      if (read.ok === false) vinNote = read.why;
      else {
        const decoded = await decodeVin(read.front, VIN_MS, signal).catch(() => 'missed' as const);
        signal?.throwIfAborted();
        const car = decoded && decoded !== 'missed' ? readCar(decoded, now) : null;
        if (car) cars = [{ ...car, fromVin: true }, ...cars.filter((c) => carKey(c) !== carKey(car))];
        else vinNote = decoded === 'missed' ? 'The VIN decoder did not answer just now. The make, model and year work as well.' : 'The decoder does not know a car for that VIN. The make, model and year work as well.';
      }
    }
    const said = cars.length;
    cars = [...new Map(cars.map((c) => [carKey({ ...c, version: c.versionId ?? c.version }), c])).values()].slice(0, MAX_CARS);
    args.cars = cars.map(argOf);
    if (!cars.length) return { content: `${vinNote ? `${vinNote} ` : ''}Say which car: make, model and model year, or its VIN. Do not guess one.`, failure: 'input' };

    const country = countryCodeOf(typeof args.country === 'string' ? args.country : '') ?? (/^[A-Za-z]{2}$/.test(String(args.country ?? '')) ? String(args.country).toUpperCase() : ctx?.location?.country?.toUpperCase());
    const outside = country && country !== 'US' ? (countryName(country) ?? country) : undefined;
    const nameless = cars.filter((c) => !c.make);
    if (nameless.length === cars.length && !outside) return { content: `Which make is the ${nameless.map((c) => c.model).join(' and the ')}? Ask, or name real models sold in the US.`, failure: 'input' };

    const state = outside ? undefined : stateOf(args.state ?? ctx?.location?.region);
    const [items, prices] = await Promise.all([Promise.all(cars.map((c) => lookUp(c, cars.length, now, until - Date.now(), signal))), outside ? Promise.resolve({ fuel: {} }) : readPrices(state)]);
    signal?.throwIfAborted();

    const note = [
      vinNote,
      unread.length ? `“${unread[0]}” could not be read as a car. Give the make, the model and the year.` : '',
      said > MAX_CARS ? `Only ${MAX_CARS} cars fit side by side, so the last ${said - MAX_CARS === 1 ? 'one was' : `${said - MAX_CARS} were`} left out.` : ''
    ].filter(Boolean).join(' ');
    const perLitre = outside ? LITRES : 1;
    const [miles, city, fuel, power, years] = [number(args.miles_per_year, 100, 150_000), number(args.city_percent, 0, 100), number(args.fuel_price, 0.05, outside ? 50_000 : 40), number(args.power_price, 0.005, outside ? 500 : 5), number(args.years, 1, 30)];
    const data: CarChooserArtifact = {
      id: items.map((c) => c.id).sort().join('_').slice(0, 200),
      cars: items,
      driving: { ...(miles ? { miles: Math.round(miles) } : {}), ...(city !== undefined ? { city: city / 100 } : {}), ...(fuel ? { fuel: fuel * perLitre } : {}), ...(power ? { power } : {}), ...(years ? { years } : {}) },
      prices,
      ...(outside ? { outside, place: country, ...(currencyOfCountry(country) ? { money: currencyOfCountry(country) } : {}) } : {}),
      ...(note ? { note } : {}),
      checkedAt: now.toISOString()
    };
    const nobody = items.every((c) => c.checks.every((k) => k.state === 'missed'));
    const missed = missedWords(data);
    const choose = items.flatMap((c) => {
      const names = c.checks.find((k) => k.source === 'use' && k.state === 'none')?.names;
      return names?.length ? [`Official names for ${c.year} ${c.make}: ${names.slice(0, 40).join(', ')}.`] : [];
    });
    return {
      content: [
        ...factLines(data, now),
        ...choose,
        note,
        missed.length ? `NOT ANSWERED OR NOT LISTED: ${missed.join(' ')} That is never "none".` : '',
        outside ? `They are in ${outside}. These figures are for cars sold in the US. Ratings, recalls and owner reports for ${outside} are not here: say so. The card works out a year's cost from the prices they type.` : '',
        `Owner reports are what owners sent in and nobody has checked. ${SOLD_UNKNOWN} Never call a car reliable or unreliable from them, and never say a car is safe: say what the counts say.`,
        'The card shows all of it with sliders. Answer in two or three sentences: which costs least to run and by how much, the one thing to watch, and which years stand out. Use only the figures above. There are no car prices, insurance or resale values here: ask for them or leave them out.'
      ].filter(Boolean).join('\n'),
      artifacts: [{ type: 'car_chooser', data }],
      ...(nobody ? { failed: true as const, summary: 'None of the agencies answered' } : {}),
      ...(missed.length ? { notice: { level: 'warn' as const, message: missed.slice(0, 2).join(' '), fix: 'Press refresh on the card in a few minutes.' } } : {}),
      citations: items
        .flatMap((c) => [
          ...(c.use ? [{ url: c.use.url, title: `Fuel use of the ${c.year} ${c.use.version}`.slice(0, 160), snippet: 'Official EPA figures' }] : []),
          ...(c.recalls?.[0] ? [{ url: c.recalls[0].url, title: `Recall: ${c.recalls[0].title}`.slice(0, 160), ...(c.recalls[0].date?.length === 10 ? { publishedAt: c.recalls[0].date } : {}), ...(c.recalls[0].hazard ? { snippet: c.recalls[0].hazard } : {}) }] : [])
        ])
        .slice(0, 6)
    };
  }
});

