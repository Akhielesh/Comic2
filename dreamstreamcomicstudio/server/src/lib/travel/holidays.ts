// National public holidays of a country.
//
// The list is part of the server (scripts/holidays.mjs, from date-holidays, CC BY-SA 4.0), so it is there at once and
// free for a paid product. Nager.Date is asked first only when NAGER_DATE_SPONSORED is set: its terms want an active
// sponsorship for commercial use. Holidays of one region, and days a government adds late, are in neither.

import { fetchJson } from '../../ai/tools/http.js';
import { HOLIDAY_ROWS, HOLIDAY_YEARS } from '../../data/holidays.js';
import { TtlCache } from '../cache.js';

export interface PublicHoliday {
  name: string;
  /** YYYY-MM-DD */
  from: string;
  to: string;
  /** It follows the moon, so the day can still move by one or two. */
  moon?: true;
}

export interface HolidayList {
  holidays: PublicHoliday[];
  /** Years of the question the list does not reach. */
  missingYears: number[];
  /** Some days of this country are known to be missing (feasts that follow the moon). */
  incomplete?: true;
  source: { url: string; title: string; credit: string };
}

const OFFLINE = { url: 'https://github.com/commenthol/date-holidays', title: 'date-holidays, an open list of public holidays', credit: 'date-holidays, CC BY-SA 4.0' };
const NAGER = { url: 'https://nagerholidays.com', title: 'Nager.Date public holidays', credit: 'Nager.Date' };

let rows: Map<string, string> | null = null;
const rowOf = (code: string): string | undefined => {
  rows ??= new Map(HOLIDAY_ROWS.split('\n').map((line) => [line.slice(0, 2), line.slice(2)]));
  return rows.get(code);
};

const plusDays = (day: string, n: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** From the list that is part of the server. Null for a country it does not have. Pure. */
export const listedHolidays = (code: string, years: number[]): HolidayList | null => {
  const row = rowOf(code.toUpperCase());
  if (!row) return null;
  const [flag, ...cells] = row.split('|');
  const holidays: PublicHoliday[] = [];
  for (const cell of cells) {
    const eq = cell.lastIndexOf('=');
    const moon = cell[eq - 1] === '~';
    const name = cell.slice(0, moon ? eq - 1 : eq);
    const perYear = cell.slice(eq + 1).split('/');
    for (const year of years) {
      const at = HOLIDAY_YEARS.indexOf(year);
      if (at < 0) continue;
      for (const run of (perYear.length === 1 ? perYear[0] : perYear[at] ?? '').split(',')) {
        const m = /^(\d\d)(\d\d)(?:\+(\d+))?$/.exec(run);
        if (!m) continue;
        const from = `${year}-${m[1]}-${m[2]}`;
        holidays.push({ name, from, to: plusDays(from, Number(m[3] ?? 0)), ...(moon ? { moon: true as const } : {}) });
      }
    }
  }
  holidays.sort((a, b) => a.from.localeCompare(b.from) || a.name.localeCompare(b.name));
  return { holidays, missingYears: years.filter((y) => !HOLIDAY_YEARS.includes(y)), ...(flag === '!' ? { incomplete: true as const } : {}), source: OFFLINE };
};

interface NagerRow {
  date?: string;
  name?: string;
  nationalHoliday?: boolean;
  holidayTypes?: string[];
}

/** One year of Nager.Date v4 as holidays for the whole country. Pure. */
export const nagerHolidays = (body: unknown): PublicHoliday[] =>
  (Array.isArray(body) ? (body as NagerRow[]) : []).flatMap((h) =>
    h && typeof h.name === 'string' && typeof h.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h.date) && h.nationalHoliday === true && (h.holidayTypes ?? []).includes('Public')
      ? [{ name: h.name.slice(0, 100), from: h.date, to: h.date }]
      : []
  );

const sponsored = (): boolean => /^(1|true|yes)$/i.test((process.env.NAGER_DATE_SPONSORED ?? '').trim());
const cache = new TtlCache<PublicHoliday[]>(24 * 3_600_000, 300);
/** Test hook. */
export const __resetHolidays = (): void => cache.clear();

/** The public holidays of a country (ISO code) in these years. Null when nobody lists that country. Never throws. */
export const publicHolidays = async (countryCode: string, years: number[]): Promise<HolidayList | null> => {
  const code = countryCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return null;
  if (sponsored()) {
    const found = await Promise.all(
      years.map((year) =>
        cache
          .getOrSet(`${code}:${year}`, async () => {
            const list = nagerHolidays(await fetchJson(`https://nagerholidays.com/api/v4/Holidays/${code}/${year}`, { timeoutMs: 4_000, maxBytes: 500_000 }));
            if (!list.length) throw new Error('No holidays in the answer');
            return list;
          })
          .catch(() => null)
      )
    );
    if (found.length && found.every((f) => f !== null)) return { holidays: found.flat() as PublicHoliday[], missingYears: [], source: NAGER };
  }
  return listedHolidays(code, years);
};
