// The official tables behind a rent or buy card. Both are asked only when someone asks, and kept for a week.
//
//  - Past home prices: the House Price Index of the US Federal Housing Finance Agency, one small file with every state and
//    one for the country, new every three months, in the public domain, no key. The agency asks for its credit line and
//    that nothing suggests it backs the app.
//  - Rents: the Fair Market Rents of the US housing department (HUD USER), with a free token (HUD_API_TOKEN). They are a
//    yearly benchmark for a modest home, not what is advertised today, and every place that shows one says so.
//
// The loan rate has no table here on purpose: the well-known weekly survey may not be shown as our own live figure, so the
// person types their rate and the card links to the survey.

import type { HomePastPrices, HomeRentTable } from '../../../../apiTypes.js';
import { TtlCache, orStopped } from '../../lib/cache.js';
import { ProviderBudgetError } from '../../lib/providerUsage.js';
import { usStateName } from '../../lib/geo/cities.js';
import { plain } from '../trip/read.js';
import { envKey, fetchJson, fetchTextCapped, HttpBodyError } from './http.js';

const WEEK = 7 * 86_400_000;
const FHFA_FILES = 'https://www.fhfa.gov/hpi/download/quarterly_datasets';
export const FHFA_PAGE = 'https://www.fhfa.gov/data/hpi/datasets';
const HUD_API = 'https://www.huduser.gov/hudapi/public/fmr';
export const HUD_PAGE = 'https://www.huduser.gov/portal/datasets/fmr.html';

/** Tables this slow stay right for months: when the office does not answer, the copy from before is told with its date. */
const KEEP = 120 * 86_400_000;
/**
 * A table that did not answer is left alone for a while. The day's few calls are for everyone, so they are not spent on a
 * page that is down, and nobody waits out the same silence twice.
 */
const REST = 20 * 60_000;
const resting = new TtlCache<{ error: unknown }>(REST, 64);
const weekly = async <T>(tables: TtlCache<T>, key: string, read: () => Promise<T>): Promise<T> => {
  let down = resting.get(key);
  if (!down) {
    try {
      return await tables.getOrSet(key, read);
    } catch (error) {
      down = { error };
      // A call that our own limit held back was never made: the next minute may have room for it.
      if (!(error instanceof ProviderBudgetError)) resting.set(key, down);
    }
  }
  const before = tables.getStale(key);
  if (before) return before.value;
  throw down.error;
};

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);

// -------------------------------------------------------- past home prices ---

/** One area's index, by year and quarter. */
export type IndexTable = Map<string, { year: number; quarter: number; index: number }[]>;

const cells = (line: string): string[] => line.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, '').trim());
const HEADS: Record<'area' | 'year' | 'quarter' | 'index', RegExp> = {
  area: /^(?:state|place_id|abbreviation|state_?abbreviation|area|region|place_name)$/i,
  year: /^(?:yr|year)$/i,
  quarter: /^(?:qtr|quarter|period)$/i,
  index: /^(?:index_nsa|index|hpi|index_\(?nsa\)?|all-transactions_index)$/i
};

/**
 * The index file, with a header row or without one. Without one the columns are area, year, quarter, index. A row that
 * does not read as that is skipped; a file with hardly any that do is not this file.
 */
export const readIndex = (file: string): IndexTable => {
  const lines = file.split(/\r?\n/).filter((l) => l.trim());
  let at: Record<keyof typeof HEADS, number> = { area: 0, year: 1, quarter: 2, index: 3 };
  const head = lines.slice(0, 8).findIndex((l) => {
    const c = cells(l);
    return c.some((x) => HEADS.year.test(x)) && c.some((x) => HEADS.index.test(x.replace(/\s+/g, '_')));
  });
  if (head >= 0) {
    const c = cells(lines[head]).map((x) => x.replace(/\s+/g, '_'));
    const find = (re: RegExp): number => c.findIndex((x) => re.test(x));
    // A short code names an area better than its full name, when the file has both.
    const code = c.findIndex((x) => /^(?:place_id|state|abbreviation)$/i.test(x));
    at = { area: code >= 0 ? code : find(HEADS.area), year: find(HEADS.year), quarter: find(HEADS.quarter), index: find(HEADS.index) };
  }
  if (Object.values(at).some((n) => n < 0)) throw new HttpBodyError('the price index has other columns than expected');
  const out: IndexTable = new Map();
  let read = 0;
  for (const line of lines.slice(head + 1)) {
    const c = cells(line);
    const [area, year, quarter, index] = [c[at.area], Number(c[at.year]), Number((c[at.quarter] ?? '').replace(/^Q/i, '')), Number(c[at.index] || NaN)];
    if (!area || !Number.isInteger(year) || year < 1950 || year > 2100 || ![1, 2, 3, 4].includes(quarter) || !(index > 0)) continue;
    const key = area.toUpperCase();
    const rows = out.get(key);
    if (rows) rows.push({ year, quarter, index });
    else out.set(key, [{ year, quarter, index }]);
    read += 1;
  }
  if (read < 40) throw new HttpBodyError('the price index could not be read');
  return out;
};

const ORDINAL = ['first', 'second', 'third', 'fourth'];
/** One figure a year, always from the same quarter as the newest one, so a year is a year. */
export const yearlyIndex = (rows: IndexTable extends Map<string, infer R> ? R : never): { years: { year: number; index: number }[]; asOf: string } | null => {
  const last = [...rows].sort((a, b) => b.year - a.year || b.quarter - a.quarter)[0];
  if (!last) return null;
  const by = new Map(rows.filter((r) => r.quarter === last.quarter).map((r) => [r.year, r.index]));
  const years: { year: number; index: number }[] = [];
  // Back from the newest year until one is missing: a gap would make two years look like one.
  for (let y = last.year; by.has(y); y -= 1) years.unshift({ year: y, index: Math.round(by.get(y)! * 100) / 100 });
  return years.length >= 6 ? { years, asOf: `${ORDINAL[last.quarter - 1]} quarter of ${last.year}` } : null;
};

const files = new TtlCache<{ table: IndexTable; at: number }>(WEEK, 4, KEEP);
const indexFile = (name: string): Promise<{ table: IndexTable; at: number }> =>
  weekly(files, name, async () => {
    const { text, truncated } = await fetchTextCapped(`${FHFA_FILES}/${name}`, { maxBytes: 2_500_000, timeoutMs: 8_000, accept: 'text/csv, text/plain, */*' });
    if (truncated) throw new HttpBodyError('the price index is larger than expected');
    return { table: readIndex(text), at: Date.now() };
  });

/** Home prices in a US state, or in the whole country. */
export const pastPrices = async (state: string | undefined, signal?: AbortSignal): Promise<HomePastPrices | null> => {
  const { table, at } = await orStopped(indexFile(state ? 'hpi_at_state.csv' : 'hpi_at_us_and_census.csv'), signal);
  const rows = state ? table.get(state) : table.get('USA') ?? table.get('US') ?? table.get('UNITED STATES');
  const yearly = rows && yearlyIndex(rows);
  return yearly ? { area: state ? usStateName(state) ?? state : 'the United States', ...yearly, url: FHFA_PAGE, readAt: new Date(at).toISOString() } : null;
};

// ------------------------------------------------------------------- rents ---

const SIZE_NAMES = [['efficiency', 'studio', 'zero'], ['one'], ['two'], ['three'], ['four']] as const;
/** The bedrooms a column is about: "Two-Bedroom", "fmr_2", "2br". */
const bedroomsOf = (column: string): number | undefined => {
  const c = column.toLowerCase().replace(/[^a-z0-9]/g, '');
  const digit = /^(?:fmr|rent)([0-4])$|^([0-4])(?:br|bed|bedrooms?)$/.exec(c);
  if (digit) return Number(digit[1] ?? digit[2]);
  const n = SIZE_NAMES.findIndex((names) => names.some((name) => c === name || c === `${name}bedroom` || c === `${name}bedrooms`));
  return n >= 0 ? n : undefined;
};
/** The rents of one row, whatever way the sizes are written. */
const rentsIn = (row: Rec): { bedrooms: number; rent: number }[] =>
  Object.entries(row)
    .flatMap(([key, v]) => {
      const bedrooms = bedroomsOf(key);
      const rent = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[$,]/g, '')) : NaN;
      return bedrooms !== undefined && rent > 100 && rent < 30_000 ? [{ bedrooms, rent: Math.round(rent) }] : [];
    })
    .sort((a, b) => a.bedrooms - b.bedrooms);

export interface RentArea {
  name: string;
  rents: { bedrooms: number; rent: number }[];
}
export const readRents = (raw: unknown): { year: number; areas: RentArea[] } => {
  const data = isRec(raw) && isRec(raw.data) ? raw.data : isRec(raw) ? raw : {};
  const year = Number(data.year ?? (isRec(raw) ? raw.year : undefined));
  const rows = [data.metroareas, data.metro_areas, data.counties, data.basicdata].flatMap((l) => (Array.isArray(l) ? l : isRec(l) ? [l] : [])).filter(isRec);
  const areas = rows.flatMap((r): RentArea[] => {
    const name = [r.metro_name, r.county_name, r.area_name, r.areaname, r.town_name].find((n): n is string => typeof n === 'string' && !!n.trim());
    const rents = rentsIn(r);
    return name && rents.length ? [{ name: name.replace(/[<>\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90), rents }] : [];
  });
  if (!areas.length || !Number.isInteger(year) || year < 2015 || year > 2100) throw new HttpBodyError('the rent table could not be read');
  return { year, areas };
};

/** The area a city lies in: named before the comma, as "Dayton-Kettering, OH". A county of that name comes second. */
export const areaFor = (city: string, areas: readonly RentArea[]): RentArea | undefined => {
  const want = plain(city);
  const heads = (a: RentArea): string[] => a.name.split(',')[0].split(/[-\u2013/]+/).map((x) => plain(x));
  return areas.find((a) => heads(a)[0] === want) ?? areas.find((a) => heads(a).includes(want)) ?? areas.find((a) => plain(a.name.split(',')[0]) === `${want} county`);
};
/** "Columbus, OH HUD Metro FMR Area" is "Columbus, OH". */
const areaName = (name: string): string => name.replace(/\s+(?:HUD Metro FMR Area|MSA|HMFA|MetroSA)\b.*$/i, '').trim();

export const rentsReady = (): boolean => Boolean(envKey('HUD_API_TOKEN'));
const states = new TtlCache<{ year: number; areas: RentArea[]; at: number }>(WEEK, 60, KEEP);
export const rentTable = async (state: string, city: string, bedrooms: number, signal?: AbortSignal): Promise<HomeRentTable | null> => {
  const key = envKey('HUD_API_TOKEN');
  if (!key) return null;
  const got = await orStopped(
    weekly(states, state, async () => ({
      ...readRents(await fetchJson(`${HUD_API}/statedata/${state}`, { timeoutMs: 7_000, maxBytes: 2_000_000, headers: { Authorization: `Bearer ${key}` } })),
      at: Date.now()
    })),
    signal
  );
  const area = areaFor(city, got.areas);
  return area ? { area: areaName(area.name), year: got.year, rents: area.rents, bedrooms, url: HUD_PAGE, readAt: new Date(got.at).toISOString() } : null;
};

export const __resetHomeTables = (): void => {
  resting.clear();
  files.clear();
  states.clear();
};
