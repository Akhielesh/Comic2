// FRED (St. Louis Fed): US economic series and the days they are published. Needs FRED_API_KEY (free).
// Shared by the indicator tiles, the release calendar, the yield curve's backup and the spot-price backup of quotes.
//
// Series move at most once a day, so answers are kept. A figure from here is a published reading for a period, never a
// live market price: the callers show its date.

import { TtlCache } from '../../lib/cache.js';
import { envKey, fetchJson } from './http.js';

const API = 'https://api.stlouisfed.org/fred';
const HOUR = 3_600_000;

export const fredEnabled = (): boolean => Boolean(envKey('FRED_API_KEY'));
export const fredSeriesUrl = (id: string): string => `https://fred.stlouisfed.org/series/${encodeURIComponent(id)}`;

export interface FredObservation {
  date: string;
  value: number;
}
/** How FRED should turn the series: as published, the change since the reading before, or the change over a year in %. */
export type FredUnits = 'lin' | 'chg' | 'pch' | 'pc1';

const ask = <T>(path: string, params: Record<string, string>, timeoutMs: number): Promise<T> => {
  const key = envKey('FRED_API_KEY');
  if (!key) throw new Error('FRED is not set up');
  return fetchJson<T>(`${API}/${path}?${new URLSearchParams({ ...params, api_key: key, file_type: 'json' })}`, { timeoutMs });
};

const observations = new TtlCache<FredObservation[]>(HOUR, 300);

/** The newest readings of one series, newest first. Days without a value (holidays) are left out. */
export const fredSeries = (
  id: string,
  opts: { limit?: number; units?: FredUnits; timeoutMs?: number } = {}
): Promise<FredObservation[]> => {
  const { limit = 14, units = 'lin', timeoutMs = 6_000 } = opts;
  return observations.getOrSet(`${id}|${units}|${limit}`, async () => {
    const body = await ask<{ observations?: { date?: string; value?: string }[] }>(
      'series/observations',
      { series_id: id, sort_order: 'desc', limit: String(limit), ...(units === 'lin' ? {} : { units }) },
      timeoutMs
    );
    return (body.observations ?? []).flatMap((o) => {
      // "." is FRED's way to say there was no value that day.
      const value = o.value === undefined || o.value.trim() === '' ? NaN : Number(o.value);
      return o.date && Number.isFinite(value) ? [{ date: o.date, value }] : [];
    });
  });
};

export interface FredSeriesInfo {
  title: string;
  /** "Percent", "Index 1982-1984=100", "Bil. of $". */
  units: string;
  /** "M", "Q", "D", "W", "A". */
  frequency: string;
  /** Its owner keeps the rights: FRED's terms ask for the owner's leave before it is shown elsewhere. */
  restricted: boolean;
}
const infos = new TtlCache<FredSeriesInfo | null>(24 * HOUR, 300);

/** What a series is, for one this server has no words for. Null when FRED does not know it. */
export const fredSeriesInfo = (id: string): Promise<FredSeriesInfo | null> =>
  infos.getOrSet(id, async () => {
    const body = await ask<{ seriess?: { title?: string; units_short?: string; frequency_short?: string; notes?: string }[] }>('series', { series_id: id }, 5_000);
    const s = body.seriess?.[0];
    return s?.title
      ? { title: s.title, units: s.units_short ?? '', frequency: s.frequency_short ?? '', restricted: /copyright|\(c\)|©|permission/i.test(s.notes ?? '') }
      : null;
  });

export interface FredReleaseDate {
  releaseId?: number;
  name: string;
  date: string;
}
const calendars = new TtlCache<FredReleaseDate[]>(6 * HOUR, 20);

/** The days US statistics are published between two days, planned ones included. Days only: FRED gives no time. */
export const fredReleaseDates = (from: string, to: string): Promise<FredReleaseDate[]> =>
  calendars.getOrSet(`${from}|${to}`, async () => {
    const body = await ask<{ release_dates?: { release_id?: number; release_name?: string; date?: string }[] }>(
      'releases/dates',
      { realtime_start: from, realtime_end: to, include_release_dates_with_no_data: 'true', sort_order: 'asc', limit: '1000' },
      7_000
    );
    return (body.release_dates ?? []).flatMap((r) =>
      r.release_name && r.date && r.date >= from && r.date <= to ? [{ releaseId: r.release_id, name: r.release_name, date: r.date }] : []
    );
  });

/** Test helper. */
export const __resetFred = (): void => {
  observations.clear();
  infos.clear();
  calendars.clear();
};
