// What US agencies publish about a car, one reader each: ask, find the fields by name, hand back plain facts.
//
//  - Fuel use, versions and gas prices: FuelEconomy.gov (EPA and DOE).
//  - Crash tests and owners' reports: NHTSA. Its recalls are read by recalls.ts.
//  - What a VIN says about a car: NHTSA's decoder, asked once with the part of the VIN that names no single car.
//  - A state's price for electricity: the EIA, only with a free key.
//
// The agencies spell a car differently, so every name is taken from the agency's own list for that make and year
// (shared/cars/names.ts). Each read is limited in time and size, kept in memory and made only because someone asked. An
// owner's words are data from outside: cleaned, cut and shown, never followed.

import type { CarCrashTest, CarEconomy, CarFuel, CarFuelUse, CarPriceFrom, CarReport, CarYear } from '../../../../apiTypes.js';
import { bodiesOf, bodyWords, matchNames, niceModel, pickVersion, safetyMake, traitsOf, versionScore, type CarAsked, type NameMatch } from '../../../../shared/cars/names.js';
import { partsIn } from '../../../../shared/cars/years.js';
import { opening } from '../../../../shared/recalls/words.js';
import { TtlCache } from '../../lib/cache.js';
import { envKey, fetchTextCapped, HttpBodyError, HttpStatusError, postJson } from './http.js';
import { clean, nhtsaDays, readList } from './recallSources.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MB = 1024 * 1024;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
/** A field by any of its names, whatever the capitals. */
const pick = (o: unknown, ...names: string[]): unknown => {
  if (!isRec(o)) return undefined;
  for (const name of names) if (o[name] !== undefined && o[name] !== null) return o[name];
  const lower = names.map((n) => n.toLowerCase());
  for (const [key, value] of Object.entries(o)) if (value !== undefined && value !== null && lower.includes(key.toLowerCase())) return value;
  return undefined;
};
const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
/** A figure inside what it can be, or nothing. Zero stands for "not known" in both agencies' lists. */
const within = (v: unknown, lo: number, hi: number): number | undefined => {
  const n = num(v);
  return n !== undefined && n >= lo && n <= hi ? n : undefined;
};
const yes = (v: unknown): boolean => v === true || /^(?:y|yes|true|1)$/i.test(clean(v));

const JSON_TYPES = /json|text\/plain/i;
const readBody = async (url: string, maxBytes: number, timeoutMs: number): Promise<{ text: string; truncated: boolean }> =>
  fetchTextCapped(url, { maxBytes, timeoutMs: Math.max(1, timeoutMs), accept: 'application/json', contentTypes: JSON_TYPES });
/** A small answer, whole. No content at all is an answer too: it has nothing. */
const readJson = async (url: string, timeoutMs: number): Promise<unknown> => {
  const { text, truncated } = await readBody(url, MB, timeoutMs);
  if (!text.trim()) return null;
  try {
    if (!truncated) return JSON.parse(text) as unknown;
  } catch {
    // Said below.
  }
  throw new HttpBodyError(`${new URL(url).hostname} sent something that could not be read`);
};
const notThere = (err: unknown): boolean => err instanceof HttpStatusError && (err.status === 400 || err.status === 404);

/** At most this many big answers at once, over everyone: each can be megabytes. */
const gate = (most: number) => {
  let busy = 0;
  const waiting: (() => void)[] = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (busy >= most) await new Promise<void>((go) => waiting.push(go));
    busy += 1;
    try {
      return await work();
    } finally {
      busy -= 1;
      waiting.shift()?.();
    }
  };
};

// ------------------------------------------------------- FuelEconomy.gov ---

const EPA = 'https://www.fueleconomy.gov/ws/rest';
export const epaPage = (id: string): string => `https://www.fueleconomy.gov/feg/Find.do?action=sbs&id=${encodeURIComponent(id)}`;

export interface MenuItem { text: string; value: string }
/** Its menus. One entry comes as an object and not as a list of one, and no entry as null. */
export const readMenu = (body: unknown): MenuItem[] => {
  const item = pick(body, 'menuItem');
  return (Array.isArray(item) ? item : isRec(item) ? [item] : []).flatMap((x) => {
    const [text, value] = [clean(pick(x, 'text')), clean(pick(x, 'value'))];
    return value || text ? [{ text: text || value, value: value || text }] : [];
  });
};

const FUELS: [RegExp, CarFuel][] = [[/premium/i, 'premium'], [/midgrade/i, 'midgrade'], [/regular/i, 'regular'], [/diesel/i, 'diesel'], [/e85/i, 'e85'], [/natural gas|cng/i, 'cng'], [/hydrogen/i, 'hydrogen']];
const fuelOf = (v: unknown): CarFuel | undefined => FUELS.find(([re]) => re.test(clean(v)))?.[1];
const isPower = (v: unknown): boolean => /electric/i.test(clean(v));
/** Energy in a gallon of gas, in kWh: what "MPGe" is defined by. */
const GALLON_KWH = 33.705;

const mpgFrom = (r: unknown, end: '08' | 'A08'): CarEconomy | undefined => {
  // The figure with decimals when it is there: "city08U". It is 0 where the agency has only the rounded one.
  const one = (name: string) => within(pick(r, `${name}${end}U`), 4, 300) ?? within(pick(r, `${name}${end}`), 4, 300);
  const combined = one('comb');
  return combined ? { city: one('city') ?? 0, highway: one('highway') ?? 0, combined } : undefined;
};
const powerFrom = (r: unknown, end: '08' | 'A08'): CarEconomy | undefined => {
  const mpge = mpgFrom(r, end);
  const one = (name: 'city' | 'highway' | 'comb', e: number | undefined) => within(pick(r, `${name}E`), 10, 150) ?? (e ? (GALLON_KWH * 100) / e : 0);
  const combined = one('comb', mpge?.combined);
  return combined ? { city: one('city', mpge?.city), highway: one('highway', mpge?.highway), combined } : undefined;
};

/** One version's official figures. Null when the answer is not about a car. */
export const readVehicle = (body: unknown, label?: string): CarFuelUse | null => {
  const id = clean(pick(body, 'id'));
  if (!id) return null;
  const [one, two] = [pick(body, 'fuelType1'), pick(body, 'fuelType2')];
  const allPower = isPower(one) && !clean(two);
  const plug = !allPower && isPower(two);
  const mpg = allPower ? undefined : mpgFrom(body, '08');
  const kwh = allPower ? powerFrom(body, '08') : plug ? powerFrom(body, 'A08') : undefined;
  const share = plug ? within(pick(body, 'combinedUF'), 0.01, 1) : undefined;
  // Some burn gas on their electric miles too: Mazda, Toyota and others sold them so. It comes in gallons for 100 miles.
  const mixes = plug && (yes(pick(body, 'phevBlended')) || within(pick(body, 'combinedCD'), 0.01, 20) !== undefined);
  const also = mixes ? within(pick(body, 'combinedCD'), 0.01, 20) : undefined;
  const electricGas = also ? { city: within(pick(body, 'cityCD'), 0.01, 20) ?? 0, highway: within(pick(body, 'highwayCD'), 0.01, 20) ?? 0, combined: also } : undefined;
  const electricMiles = plug ? within(pick(body, 'rangeA'), 1, 400) ?? within(clean(pick(body, 'rangeA')).split('/')[0], 1, 400) : undefined;
  const range = within(pick(body, 'range'), 20, 1_200);
  const trans = clean(pick(body, 'trany')).replace(/^Automatic/, 'Auto');
  const size = clean(pick(body, 'VClass'));
  const [cylinders, litres] = [within(pick(body, 'cylinders'), 2, 16), within(pick(body, 'displ'), 0.5, 9)];
  const own = [clean(pick(body, 'model')), label || [trans, cylinders ? `${cylinders} cyl` : '', litres ? `${litres.toFixed(1)} L` : ''].filter(Boolean).join(', ')].filter(Boolean).join(', ');
  return {
    id,
    version: own.slice(0, 140),
    url: epaPage(id),
    ...(allPower ? {} : { fuel: fuelOf(one) ?? fuelOf(pick(body, 'fuelType')) }),
    ...(clean(pick(body, 'fuelType')) ? { fuelName: clean(pick(body, 'fuelType')).slice(0, 60) } : {}),
    ...(mpg ? { mpg } : {}),
    ...(kwh ? { kwh } : {}),
    ...(share ? { electricShare: share } : {}),
    ...(mixes ? { mixes: true as const } : {}),
    ...(electricGas ? { electricGas } : {}),
    ...(electricMiles ? { electricMiles } : {}),
    ...(range && !plug ? { range } : {}),
    ...(size ? { size: size.slice(0, 60) } : {})
  };
};

const menus = new TtlCache<MenuItem[]>(7 * DAY, 400);
const vehicles = new TtlCache<CarFuelUse>(7 * DAY, 300);
const menu = (path: string, timeoutMs: number): Promise<MenuItem[]> =>
  menus.getOrSet(path, async () => {
    try {
      return readMenu(await readJson(`${EPA}/vehicle/menu/${path}`, timeoutMs));
    } catch (err) {
      if (notThere(err)) return [];
      throw err;
    }
  });

export interface Version { id: string; name: string }
/** Ram was a Dodge until 2010, and is asked for both ways. */
const eraOf = (car: CarAsked & { year: number }): CarAsked & { year: number } => {
  if (car.make === 'Dodge' && car.year > 2010 && /^ram\b/i.test(car.model)) return { ...car, make: 'Ram', model: car.model.replace(/^ram\s*/i, '') || car.model };
  if (car.make === 'Ram' && car.year <= 2010) return { ...car, make: 'Dodge', model: `Ram ${car.model}` };
  return car;
};

/** The models that are this car, with the ones nobody asked for (the hybrid, the one with a plug) at the end. */
const versionModels = (car: CarAsked, matches: readonly NameMatch[]): NameMatch[] => {
  const said = `${car.model} ${car.version ?? ''}`;
  const best = pickVersion(said, matches, (m) => m.name);
  return best ? [best, ...matches.filter((m) => m !== best)] : [];
};

export interface UseRead {
  use?: CarFuelUse;
  versions: Version[];
  /** The agency's names for that make and year, when this one is not among them. */
  names?: string[];
}
/** Models whose engines are listed to choose from. Each is one more call. */
const MODELS_READ = 3;
/**
 * The official fuel use of one version: the one that was chosen, else the one the words fit best. The others come along by
 * name, so a person can say which one is theirs.
 */
export const askFuelUse = async (asked: CarAsked & { year: number }, timeoutMs: number, versionId?: string): Promise<UseRead> => {
  const until = Date.now() + timeoutMs;
  const left = () => Math.max(1, until - Date.now());
  const car = eraOf(asked);
  if (!car.make) return { versions: [] };
  const where = `year=${car.year}&make=${encodeURIComponent(car.make)}`;
  const models = await menu(`model?${where}`, left());
  const ranked = versionModels(car, matchNames(car, models.map((m) => m.value)));
  if (!ranked.length) return { versions: [], ...(models.length ? { names: models.map((m) => m.text).slice(0, 60) } : {}) };
  const lists = await Promise.allSettled(ranked.slice(0, MODELS_READ).map(async (m) => ({ m, options: await menu(`options?${where}&model=${encodeURIComponent(m.name)}`, left()) })));
  const versions = lists.flatMap((l) => (l.status === 'fulfilled' ? l.value.options.map((o) => ({ id: o.value, name: `${l.value.m.name}, ${o.text}`, model: l.value.m.name, option: o.text })) : [])).filter((v) => /^\d{1,7}$/.test(v.id));
  const failed = lists.find((l): l is PromiseRejectedResult => l.status === 'rejected');
  if (!versions.length) {
    if (failed) throw failed.reason;
    return { versions: [] };
  }
  const chosen = versions.find((v) => v.id === versionId) ?? pickVersion(car.version, versions.filter((v) => v.model === versions[0].model), (v) => v.name)!;
  const use = await vehicles.getOrSet(chosen.id, async () => {
    const read = readVehicle(await readJson(`${EPA}/vehicle/${chosen.id}`, left()), chosen.option);
    if (!read) throw new HttpBodyError('www.fueleconomy.gov sent something else than a car');
    return read;
  });
  return { use: { ...use, version: chosen.name.slice(0, 140) }, versions: versions.slice(0, 24).map(({ id, name }) => ({ id, name: name.slice(0, 140) })) };
};

export type FuelPrices = Partial<Record<CarFuel, number>>;
/** The US averages it shows this week. A figure no pump has is left out. */
export const readFuelPrices = (body: unknown): { fuel: FuelPrices; power?: number } => {
  const fuel: FuelPrices = {};
  for (const [name, key] of [['regular', 'regular'], ['midgrade', 'midgrade'], ['premium', 'premium'], ['diesel', 'diesel'], ['e85', 'e85'], ['cng', 'cng']] as const) {
    const price = within(pick(body, key), 0.5, 15);
    if (price) fuel[name] = price;
  }
  const power = within(pick(body, 'electric', 'electricity'), 0.03, 1.5);
  return { fuel, ...(power ? { power } : {}) };
};
/** `at`: when they were read. A kept answer keeps its own time. */
export interface FuelPricesRead { fuel: FuelPrices; power?: number; at: string }
const pricesKept = new TtlCache<FuelPricesRead>(12 * HOUR, 1, 7 * DAY);
export const FUEL_PRICE_PAGE = 'https://www.fueleconomy.gov/feg/gasprices/';
export const askFuelPrices = (timeoutMs: number): Promise<FuelPricesRead> =>
  pricesKept.getOrSet('us', async () => {
    const read = readFuelPrices(await readJson(`${EPA}/fuelprices`, timeoutMs));
    if (!Object.keys(read.fuel).length) throw new HttpBodyError('www.fueleconomy.gov sent no prices');
    return { ...read, at: new Date().toISOString() };
  });

// --------------------------------------------------- electricity by state ---

const STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky',
  LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota',
  OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming'
};
export const stateOf = (v: unknown): string | undefined => {
  const s = clean(v);
  const code = s.replace(/^US-/i, '').toUpperCase();
  return STATES[code] ? code : Object.keys(STATES).find((k) => STATES[k].toLowerCase() === s.toLowerCase());
};

/** The latest month's home price for a kWh, in dollars. The agency writes cents. */
export const readStatePower = (body: unknown): { price: number; month?: string } | null => {
  const rows = pick(pick(body, 'response'), 'data') ?? pick(body, 'data');
  const all = (Array.isArray(rows) ? rows : []).flatMap((r) => {
    const cents = within(pick(r, 'price'), 3, 150);
    const month = /^\d{4}-\d{2}/.exec(clean(pick(r, 'period')))?.[0];
    return cents ? [{ price: Math.round(cents * 100) / 10_000, ...(month ? { month } : {}) }] : [];
  });
  return all.sort((a, b) => (b.month ?? '').localeCompare(a.month ?? ''))[0] ?? null;
};
const powerKept = new TtlCache<{ price: number; month?: string }>(DAY, 60);
export const canAskPower = (): boolean => Boolean(envKey('EIA_API_KEY'));
export const askStatePower = async (state: string, timeoutMs: number): Promise<{ price: number; from: CarPriceFrom }> => {
  const got = await powerKept.getOrSet(state, async () => {
    const q = new URLSearchParams({ api_key: envKey('EIA_API_KEY') ?? '', frequency: 'monthly', 'data[0]': 'price', 'facets[stateid][]': state, 'facets[sectorid][]': 'RES', 'sort[0][column]': 'period', 'sort[0][direction]': 'desc', length: '3' });
    const read = readStatePower(await readJson(`https://api.eia.gov/v2/electricity/retail-sales/data/?${q}`, timeoutMs));
    if (!read) throw new HttpBodyError('api.eia.gov sent no price');
    return read;
  });
  return { price: got.price, from: { source: 'U.S. Energy Information Administration', url: 'https://www.eia.gov/electricity/monthly/', place: STATES[state], ...(got.month ? { month: got.month } : {}) } };
};

// ------------------------------------------------------------ NHTSA names ---

const NHTSA = 'https://api.nhtsa.gov';
const names = new TtlCache<string[]>(2 * DAY, 300);
/** The agency's own names: of the cars it tested, or of those owners reported on. */
const safetyNames = (what: 'ratings' | 'reports', make: string, year: number, timeoutMs: number): Promise<string[]> =>
  names.getOrSet(`${what}|${make}|${year}`, async () => {
    const at = encodeURIComponent(safetyMake(make));
    try {
      const { text, truncated } = await readBody(what === 'ratings' ? `${NHTSA}/SafetyRatings/modelyear/${year}/make/${at}` : `${NHTSA}/products/vehicle/models?modelYear=${year}&make=${at}&issueType=c`, MB, timeoutMs);
      const list = readList(text, truncated);
      if (!list) throw new HttpBodyError('api.nhtsa.gov sent something else than a list');
      return [...new Set(list.rows.map((r) => clean(pick(r, 'Model', 'model'))).filter(Boolean))].sort();
    } catch (err) {
      if (notThere(err)) return [];
      throw err;
    }
  });

/**
 * The agency's names for this car. The hybrid or the electric one often has a line of its own: it is taken when it was
 * asked for, and left out when it was not.
 */
export const safetyMatches = (car: CarAsked, known: readonly string[]): string[] => {
  const all = matchNames(car, known);
  const want = traitsOf(`${car.model} ${car.version ?? ''}`);
  const power = ['hybrid', 'phev', 'electric'] as const;
  const wanted = power.filter((t) => want.has(t));
  const alike = all.filter((m) => wanted.length ? wanted.some((t) => traitsOf(m.name).has(t)) : !power.some((t) => traitsOf(m.name).has(t)));
  const from = alike.length ? alike : all;
  const same = from.filter((m) => m.fit === 'same');
  return (same.length ? same : from).map((m) => m.name);
};

// ------------------------------------------------------------ crash tests ---

const stars = (v: unknown): number | undefined => {
  const n = within(v, 1, 5);
  return n !== undefined && Number.isInteger(n) ? n : undefined;
};
const SEATS: [string, string][] = [
  ['FrontCrashDriversideRating', 'Front crash, driver'],
  ['FrontCrashPassengersideRating', 'Front crash, passenger'],
  ['SideCrashDriversideRating', 'Side crash, front seat'],
  ['SideCrashPassengersideRating', 'Side crash, back seat'],
  ['SidePoleCrashRating', 'Side crash into a pole']
];
const AIDS: [string, string][] = [
  ['NHTSAForwardCollisionWarning', 'Forward collision warning'],
  ['NHTSALaneDepartureWarning', 'Lane departure warning'],
  ['NHTSAElectronicStabilityControl', 'Stability control']
];
const photoOf = (v: unknown): string | undefined => {
  try {
    const u = new URL(clean(v).replace(/^http:/i, 'https:'));
    return u.protocol === 'https:' && !u.username && !u.port && /(^|\.)nhtsa\.gov$|(^|\.)nhtsa\.dot\.gov$/i.test(u.hostname) ? u.href : undefined;
  } catch {
    return undefined;
  }
};

export const readTested = (body: unknown): Version[] => {
  const rows = pick(body, 'Results', 'results');
  return (Array.isArray(rows) ? rows : []).flatMap((r) => {
    const [id, name] = [clean(pick(r, 'VehicleId')), clean(pick(r, 'VehicleDescription'))];
    return /^\d+$/.test(id) && Number(id) > 0 ? [{ id, name: name || `Vehicle ${id}` }] : [];
  });
};
/** One tested car. "Not Rated" and a missing field are both no stars, never none out of five. */
export const readCrash = (body: unknown): CarCrashTest | null => {
  const rows = pick(body, 'Results', 'results');
  const r = Array.isArray(rows) ? rows[0] : undefined;
  const id = clean(pick(r, 'VehicleId'));
  if (!id) return null;
  const seats = SEATS.flatMap(([key, label]) => {
    const n = stars(pick(r, key));
    return n ? [{ label, stars: n }] : [];
  });
  const aids = AIDS.flatMap(([key, label]) => {
    const s = clean(pick(r, key)).toLowerCase();
    return s === 'standard' || s === 'optional' ? [{ label, fit: s } as const] : [];
  });
  const risk = within(pick(r, 'RolloverPossibility'), 0.001, 100);
  const looks = within(pick(r, 'InvestigationCount'), 1, 1_000);
  const photo = photoOf(pick(r, 'VehiclePicture'));
  const parts = { overall: stars(pick(r, 'OverallRating')), front: stars(pick(r, 'OverallFrontCrashRating')), side: stars(pick(r, 'OverallSideCrashRating')), rollover: stars(pick(r, 'RolloverRating')) };
  return {
    id,
    name: clean(pick(r, 'VehicleDescription')) || `${clean(pick(r, 'ModelYear'))} ${clean(pick(r, 'Make'))} ${clean(pick(r, 'Model'))}`.trim(),
    url: 'https://www.nhtsa.gov/ratings',
    ...Object.fromEntries(Object.entries(parts).filter(([, v]) => v !== undefined)),
    // Written as a share by some answers and as percent by others: no car has a risk under one percent.
    ...(risk ? { rolloverRisk: Math.round((risk < 1 ? risk * 100 : risk) * 10) / 10 } : {}),
    ...(seats.length ? { seats } : {}),
    ...(aids.length ? { aids } : {}),
    ...(photo ? { photo } : {}),
    ...(looks ? { investigations: Math.round(looks) } : {})
  };
};

const tested = new TtlCache<Version[]>(DAY, 300);
const crashes = new TtlCache<CarCrashTest>(DAY, 300);
export interface CrashRead { crash?: CarCrashTest; also: { name: string; overall?: number }[]; names?: string[] }
/** The crash test of the version that fits best, and the names of the others that were tested. */
export const askCrash = async (asked: CarAsked & { year: number }, timeoutMs: number): Promise<CrashRead> => {
  const until = Date.now() + timeoutMs;
  const left = () => Math.max(1, until - Date.now());
  const car = eraOf(asked);
  if (!car.make) return { also: [] };
  const known = await safetyNames('ratings', car.make, car.year, left());
  const mine = safetyMatches(car, known);
  if (!mine.length) return { also: [], ...(known.length ? { names: known.slice(0, 60) } : {}) };
  const name = pickVersion(car.version, mine, String)!;
  const list = await tested.getOrSet(`${car.make}|${name}|${car.year}`, async () => readTested(await readJson(`${NHTSA}/SafetyRatings/modelyear/${car.year}/make/${encodeURIComponent(safetyMake(car.make!))}/model/${encodeURIComponent(name)}`, left())));
  const best = pickVersion(car.version, list, (v) => v.name);
  if (!best) return { also: [] };
  const crash = await crashes.getOrSet(best.id, async () => {
    const read = readCrash(await readJson(`${NHTSA}/SafetyRatings/VehicleId/${best.id}`, left()));
    if (!read) throw new HttpBodyError('api.nhtsa.gov sent something else than a crash test');
    return read;
  });
  // Each body is tested by itself. When it is not sure that this one is theirs, the stars say whose they are.
  const bodyOf = (v: string): string[] => bodiesOf(`${name} ${v}`);
  const [theirs, its] = [bodiesOf(car.version), bodyOf(best.name)];
  const bodies = new Set([...list.map((v) => bodyOf(v.name)[0]), ...mine.map((n) => bodiesOf(n)[0])].filter(Boolean));
  const sure = theirs.length ? theirs.some((b) => its.includes(b)) : bodies.size < 2;
  const testedAs = sure ? undefined : (bodyWords(`${name} ${best.name}`) ?? 'version that was tested');
  const also = [...list.filter((v) => v !== best).map((v) => v.name), ...mine.filter((n) => n !== name).map((n) => `${car.year} ${car.make} ${niceModel(n)}`)];
  return { crash: testedAs ? { ...crash, testedAs } : crash, also: [...new Set(also)].slice(0, 6).map((n) => ({ name: n })) };
};

// --------------------------------------------------------- owners' reports ---

const REPORTS_KEPT = 6;
const REPORT_CHARS = 260;
/** Much more than is shown, and little enough that no text can keep the server busy. */
const READ_CHARS = 4_000;
/** All capitals are read as shouting. The words stay the owner's. */
const calm = (s: string): string => {
  const letters = s.replace(/[^A-Za-z]/g, '');
  if (letters.length < 20 || letters.replace(/[^A-Z]/g, '').length / letters.length < 0.8) return s;
  return s.toLowerCase().replace(/(^|[.!?]\s+)([a-z])/g, (_m, lead: string, c: string) => lead + c.toUpperCase()).replace(/\bi\b/g, 'I');
};
/** Words that could lead to a person: a VIN, a phone number, an address for mail. The agency takes most out itself. */
const withoutPeople = (s: string): string =>
  s
    .replace(/information redacted pursuant to[^.]*\(b\)\(6\)\.?/gi, '')
    .replace(/\[?x{3,}\]?/gi, '…')
    .replace(/\b(?=[A-HJ-NPR-Z0-9]*\d)[A-HJ-NPR-Z0-9]{17}\b/gi, '…')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '…')
    .replace(/\(?\b\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g, '…')
    .replace(/\s+/g, ' ')
    .trim();

/** One year's reports, added up. `part`: the list came back cut, so the parts are at least this many. */
export const readReports = (year: number, text: string, truncated: boolean): CarYear | null => {
  const list = readList(text, truncated);
  if (!list) return null;
  const seen = new Set<string>();
  const parts: Record<string, number> = {};
  const all: (CarReport & { said: unknown })[] = [];
  let [crashCount, fireCount, hurt, total] = [0, 0, 0, 0];
  for (const r of list.rows) {
    const id = clean(pick(r, 'odiNumber', 'ODINumber', 'odi_number'));
    if (!isRec(r) || (id && seen.has(id))) continue;
    if (id) seen.add(id);
    total += 1;
    const groups = partsIn(clean(pick(r, 'components', 'component')));
    for (const g of groups) parts[g] = (parts[g] ?? 0) + 1;
    const [crash, fire] = [yes(pick(r, 'crash')), yes(pick(r, 'fire'))];
    if (crash) crashCount += 1;
    if (fire) fireCount += 1;
    hurt += within(pick(r, 'numberOfInjuries'), 1, 99) ?? 0;
    const words = clean(pick(r, 'summary'));
    if (/^\d+$/.test(id) && words.length >= 40) all.push({ id, parts: groups, text: words, said: pick(r, 'dateComplaintFiled', 'dateOfIncident'), ...(crash ? { crash } : {}), ...(fire ? { fire } : {}), url: `https://www.nhtsa.gov/?nhtsaId=${id}` });
  }
  // How many there are is said before the list, so a list that was cut still has its true length.
  const counted = truncated ? within(/"count"\s*:\s*(\d+)/i.exec(text.slice(0, 400))?.[1], 1, 100_000) : undefined;
  const days = nhtsaDays(all.map((r) => r.said));
  const dated = all.map(({ said: _said, ...r }, i): CarReport => ({ ...r, ...(days[i] ? { date: days[i] } : {}) })).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || Number(b.id) - Number(a.id));
  // The newest report for each of the parts named most, so that a press on a cell has one to read.
  const kept: CarReport[] = [];
  for (const [part] of Object.entries(parts).sort((a, b) => b[1] - a[1])) {
    const one = dated.find((r) => r.parts.includes(part) && !kept.includes(r));
    if (one && kept.length < REPORTS_KEPT) kept.push(one);
  }
  for (const r of dated) if (kept.length < REPORTS_KEPT && !kept.includes(r)) kept.push(r);
  return {
    year,
    state: list.cut ? 'part' : 'ok',
    total: Math.max(total, counted ?? 0),
    parts,
    crashes: crashCount,
    fires: fireCount,
    hurt,
    reports: kept.map((r) => {
      const words = calm(withoutPeople(r.text.slice(0, READ_CHARS)));
      const short = opening(words, REPORT_CHARS);
      return { ...r, text: short.length > REPORT_CHARS * 1.6 ? `${short.slice(0, REPORT_CHARS).replace(/\s+\S*$/, '')}…` : short.length < words.length ? `${short} …` : short };
    })
  };
};

const addYears = (a: CarYear, b: CarYear): CarYear => {
  const parts = { ...a.parts };
  for (const [p, n] of Object.entries(b.parts)) parts[p] = (parts[p] ?? 0) + n;
  return { year: a.year, state: a.state === 'part' || b.state === 'part' ? 'part' : 'ok', total: a.total + b.total, parts, crashes: a.crashes + b.crashes, fires: a.fires + b.fires, hurt: a.hurt + b.hurt, reports: [...a.reports, ...b.reports].slice(0, REPORTS_KEPT) };
};
const blankYear = (year: number, state: CarYear['state']): CarYear => ({ year, state, total: 0, parts: {}, crashes: 0, fires: 0, hurt: 0, reports: [] });

const REPORT_BYTES = 6 * MB;
const reportsKept = new TtlCache<CarYear | null>(DAY, 600);
const oneOfFive = gate(5);
/** Null: the agency turns the name down, as it does for a car it does not know. */
const reportsFor = (make: string, name: string, year: number, timeoutMs: number): Promise<CarYear | null> =>
  reportsKept.getOrSet(`${make}|${name}|${year}`.toLowerCase(), () =>
    oneOfFive(async () => {
      try {
        const { text, truncated } = await readBody(`${NHTSA}/complaints/complaintsByVehicle?make=${encodeURIComponent(safetyMake(make))}&model=${encodeURIComponent(name)}&modelYear=${year}`, REPORT_BYTES, timeoutMs);
        const read = readReports(year, text, truncated);
        if (!read) throw new HttpBodyError('api.nhtsa.gov sent something else than reports');
        return read;
      } catch (err) {
        if (notThere(err)) return null;
        throw err;
      }
    })
  );

/** Names one car's reports are read under. A pickup has one for each cab, and each is a call for every year. */
const NAMES_READ = 2;
export interface ReportsRead { years: CarYear[]; countedAs: string[]; names?: string[] }
/** A year that does not come in time is a year not read, and the others stand. */
const orMissed = (work: Promise<CarYear>, year: number, ms: number): Promise<CarYear> =>
  new Promise((resolve) => {
    const late = setTimeout(() => resolve(blankYear(year, 'missed')), Math.max(1, ms));
    work.catch(() => blankYear(year, 'missed')).then((y) => {
      clearTimeout(late);
      resolve(y);
    });
  });

/** The agency's names for one car in one year, for its reports and its recalls. */
export const reportNames = async (asked: CarAsked & { year: number }, timeoutMs: number): Promise<{ make: string; mine: string[]; known: string[] }> => {
  const car = eraOf(asked);
  if (!car.make) return { make: '', mine: [], known: [] };
  const known = await safetyNames('reports', car.make, car.year, timeoutMs);
  return { make: car.make, mine: safetyMatches(car, known), known };
};

/** Owners' reports for these model years. Throws only when not even the names could be read. */
export const askReports = async (asked: CarAsked & { year: number }, years: readonly number[], timeoutMs: number): Promise<ReportsRead> => {
  const until = Date.now() + timeoutMs;
  const left = () => Math.max(1, until - Date.now());
  const car = eraOf(asked);
  const { make, mine, known } = await reportNames(asked, Math.min(left(), 6_000));
  // The cab that was named first, so that the names left out are the ones least meant.
  const best = (list: readonly string[]): string[] => [...list].sort((a, b) => versionScore(car.version, b) - versionScore(car.version, a)).slice(0, NAMES_READ);
  const under = best(mine);
  // Reports under a name that was not read are not in the count, so it is "at least".
  const counted = (y: CarYear, all: number): CarYear => (all > NAMES_READ && y.state === 'ok' ? { ...y, state: 'part' } : y);
  if (!make || !under.length) return { years: [], countedAs: [], ...(known.length ? { names: known.slice(0, 60) } : {}) };
  const one = async (year: number): Promise<CarYear> => {
    const read = async (list: readonly string[]): Promise<CarYear | null> => {
      const got = (await Promise.all(list.map((n) => reportsFor(make, n, year, left())))).filter((y): y is CarYear => y !== null);
      return got.length ? got.reduce(addYears) : null;
    };
    const first = await read(under);
    if (first?.total) return counted(first, mine.length);
    // Nothing under that name: is the car on that year's list at all, or under another name?
    const all = safetyMatches(car, await safetyNames('reports', make, year, left()));
    const there = best(all);
    if (!there.length) return blankYear(year, 'none');
    if (there.every((n) => under.includes(n))) return counted(first ?? blankYear(year, 'ok'), all.length);
    return counted((await read(there)) ?? blankYear(year, 'ok'), all.length);
  };
  return { years: await Promise.all(years.map((y) => orMissed(one(y), y, left()))), countedAs: under.map(niceModel) };
};

// -------------------------------------------------------------------- VIN ---

export { readVin, type VinCheck } from '../../../../shared/cars/vin.js';

/** What the decoder says, as a car. Null when it does not name one. */
export const readDecoded = (body: unknown): (CarAsked & { year: number }) | null => {
  const rows = pick(body, 'Results', 'results');
  const r = Array.isArray(rows) ? rows[0] : undefined;
  const [make, model, year] = [clean(pick(r, 'Make')), clean(pick(r, 'Model')), within(pick(r, 'ModelYear'), 1981, 2100)];
  if (!make || !model || !year) return null;
  const power = clean(pick(r, 'ElectrificationLevel'));
  const drive = clean(pick(r, 'DriveType'));
  const litres = within(pick(r, 'DisplacementL'), 0.5, 9);
  const words = [
    /plug|phev/i.test(power) ? 'plug-in hybrid' : /hybrid|hev/i.test(power) ? 'hybrid' : /battery|bev/i.test(power) ? 'electric' : /diesel/i.test(clean(pick(r, 'FuelTypePrimary'))) ? 'diesel' : '',
    /awd|4wd|all.?wheel|four.?wheel/i.test(drive) ? 'AWD' : /fwd|front/i.test(drive) ? 'FWD' : /rwd|rear|4x2/i.test(drive) ? 'RWD' : '',
    litres ? `${litres.toFixed(1)}L` : '',
    clean(pick(r, 'Trim')).slice(0, 24)
  ].filter(Boolean);
  return { make, model, year, ...(words.length ? { version: words.join(' ') } : {}) };
};
/** Asked once and never kept: the characters go in the body of the request, so that no address and no log holds them. */
export const decodeVin = async (front: string, timeoutMs: number, signal?: AbortSignal): Promise<(CarAsked & { year: number }) | null> =>
  readDecoded(await postJson<unknown>('https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVINValuesBatch/', new URLSearchParams({ format: 'json', DATA: front }), { timeoutMs, signal, maxBytes: MB, retry: false }));

/** For tests. */
export const __resetCarSources = (): void => {
  for (const c of [menus, vehicles, pricesKept, powerKept, names, tested, crashes, reportsKept]) c.clear();
};
