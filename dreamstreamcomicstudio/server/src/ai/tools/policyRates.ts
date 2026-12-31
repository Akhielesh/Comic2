// Central bank policy rates from the Bank for International Settlements (BIS): one daily series per central bank, no key.
//
// Terms (bis.org/terms_statistics.htm): the statistics may be used, commercially too, when the BIS is named as the source
// and nobody is charged for the statistics themselves. The BIS collects the figures from the central banks and publishes
// them with a delay of some days, so a rate always carries the day it is from.

import type { CentralBank } from '../../../../apiTypes.js';
import { TtlCache } from '../../lib/cache.js';
import { fetchTextCapped } from './http.js';

export const BIS_SOURCE = { url: 'https://data.bis.org/topics/CBPOL', title: 'Bank for International Settlements: central bank policy rates' };

interface Bank {
  /** The BIS code of the country or area. */
  area: string;
  name: string;
  code: string;
  rateName?: string;
  /** The bank's own page with its meeting dates. */
  calendarUrl?: string;
  match: RegExp;
}

const BANKS: Bank[] = [
  { area: 'US', name: 'Federal Reserve', code: 'Fed', rateName: 'Middle of the target range', calendarUrl: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', match: /\bfed\b|federal reserve|fomc|\bus\b|united states/i },
  { area: 'XM', name: 'European Central Bank', code: 'ECB', calendarUrl: 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html', match: /\becb\b|european central|euro/i },
  { area: 'GB', name: 'Bank of England', code: 'BoE', rateName: 'Bank Rate', calendarUrl: 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates', match: /\bboe\b|bank of england|\b(uk|gb)\b|united kingdom/i },
  { area: 'JP', name: 'Bank of Japan', code: 'BoJ', calendarUrl: 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm', match: /\bboj\b|japan|\bjp\b/i },
  { area: 'CH', name: 'Swiss National Bank', code: 'SNB', calendarUrl: 'https://www.snb.ch/en/services-events/digital-services/event-schedule', match: /\bsnb\b|swiss|switzerland|\bch\b/i },
  { area: 'CA', name: 'Bank of Canada', code: 'BoC', calendarUrl: 'https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/', match: /\bboc\b|canad|\bca\b/i },
  { area: 'AU', name: 'Reserve Bank of Australia', code: 'RBA', match: /\brba\b|australia|\bau\b/i },
  { area: 'NZ', name: 'Reserve Bank of New Zealand', code: 'RBNZ', match: /\brbnz\b|new zealand|\bnz\b/i },
  { area: 'IN', name: 'Reserve Bank of India', code: 'RBI', match: /\brbi\b|\bindia\b/i },
  { area: 'CN', name: "People's Bank of China", code: 'PBoC', match: /\bpboc\b|china/i },
  { area: 'KR', name: 'Bank of Korea', code: 'BoK', match: /\bbok\b|korea/i },
  { area: 'SE', name: 'Sveriges Riksbank', code: 'SRB', match: /riksbank|swed/i },
  { area: 'NO', name: 'Norges Bank', code: 'NB', match: /norges|norw/i },
  { area: 'BR', name: 'Central Bank of Brazil', code: 'BCB', match: /\bbcb\b|bra[sz]il/i },
  { area: 'MX', name: 'Bank of Mexico', code: 'BdeM', match: /banxico|mexico/i },
  { area: 'ZA', name: 'South African Reserve Bank', code: 'SARB', match: /\bsarb\b|south africa/i },
  { area: 'TR', name: 'Central Bank of Türkiye', code: 'CBRT', match: /\bcbrt\b|\btcmb\b|turk|türk/i },
  { area: 'PL', name: 'National Bank of Poland', code: 'NBP', match: /\bnbp\b|poland/i },
  { area: 'ID', name: 'Bank Indonesia', code: 'BI', match: /indonesia/i }
];
const DEFAULT_AREAS = ['US', 'XM', 'GB', 'JP', 'CA', 'CH'];

export interface RatePoint {
  date: string;
  ratePct: number;
}

const cells = (line: string): string[] => line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));

/** The BIS table as one list of days per area, oldest first. Columns are found by name: their order is not promised. */
export const parsePolicyCsv = (csv: string): Map<string, RatePoint[]> => {
  const [head = '', ...lines] = csv.replace(/^\uFEFF/, '').split(/\r?\n/);
  const names = cells(head).map((n) => n.split(':')[0].toUpperCase());
  const [area, day, value] = ['REF_AREA', 'TIME_PERIOD', 'OBS_VALUE'].map((n) => names.indexOf(n));
  if (area < 0 || day < 0 || value < 0) throw new Error('the BIS table has an unknown shape');
  const out = new Map<string, RatePoint[]>();
  for (const line of lines) {
    const c = cells(line);
    const ratePct = c[value] ? Number(c[value]) : NaN;
    if (!Number.isFinite(ratePct) || !/^\d{4}-\d{2}-\d{2}$/.test(c[day] ?? '')) continue;
    const key = c[area].split(':')[0];
    const list = out.get(key) ?? [];
    list.push({ date: c[day], ratePct });
    out.set(key, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.date.localeCompare(b.date));
  return out;
};

/** Days as steps: the first day, each day the rate moved, and the newest day. */
export const rateSteps = (days: RatePoint[]): RatePoint[] =>
  days.filter((p, i) => i === 0 || i === days.length - 1 || p.ratePct !== days[i - 1].ratePct);

const YEARS_BACK = 3;
const known = new TtlCache<RatePoint[]>(6 * 3_600_000, 60);
let running: Promise<unknown> = Promise.resolve();

const readAreas = async (areas: string[]): Promise<void> => {
  const from = `${new Date().getUTCFullYear() - YEARS_BACK}-${String(new Date().getUTCMonth() + 1).padStart(2, '0')}`;
  const { text, truncated } = await fetchTextCapped(
    `https://stats.bis.org/api/v1/data/WS_CBPOL/D.${areas.join('+')}?startPeriod=${from}&detail=dataonly&format=csv`,
    { accept: 'text/csv', maxBytes: 3_000_000, timeoutMs: 10_000 }
  );
  // A table cut short would show an old day as the newest one.
  if (truncated) throw new Error('the BIS table was too large');
  for (const [area, days] of parsePolicyCsv(text)) known.set(area, rateSteps(days));
};

/** The policy rate of each bank asked for, and the names nobody publishes a rate for. Throws when the BIS does not answer. */
export const policyRates = async (asked: string[]): Promise<{ banks: CentralBank[]; missing: string[] }> => {
  const wanted: Bank[] = [];
  const missing: string[] = [];
  for (const name of asked) {
    const bank = BANKS.find((b) => b.code.toLowerCase() === name.trim().toLowerCase()) ?? BANKS.find((b) => b.match.test(name));
    if (!bank) missing.push(name);
    else if (!wanted.includes(bank)) wanted.push(bank);
  }
  if (!asked.length) wanted.push(...BANKS.filter((b) => DEFAULT_AREAS.includes(b.area)));
  const absent = () => wanted.filter((b) => !known.get(b.area)).map((b) => b.area);
  if (absent().length) {
    // One read at a time: a second question waits and mostly finds its banks already here.
    const mine = running.catch(() => undefined).then(() => (absent().length ? readAreas(absent()) : undefined));
    running = mine;
    await mine;
  }
  const banks = wanted.flatMap((b): CentralBank[] => {
    const steps = known.get(b.area);
    const last = steps?.at(-1);
    if (!steps || !last) {
      missing.push(b.name);
      return [];
    }
    const at = steps.reduce((found, p, i) => (i > 0 && p.ratePct !== steps[i - 1].ratePct ? i : found), 0);
    return [
      {
        name: b.name,
        code: b.code,
        rateName: b.rateName,
        ratePct: last.ratePct,
        history: steps,
        ...(at > 0 ? { changed: { date: steps[at].date, by: Number((steps[at].ratePct - steps[at - 1].ratePct).toFixed(3)) } } : {}),
        asOf: last.date,
        calendarUrl: b.calendarUrl
      }
    ];
  });
  return { banks, missing };
};

/** Test helper. */
export const __resetPolicyRates = (): void => {
  known.clear();
  running = Promise.resolve();
};
