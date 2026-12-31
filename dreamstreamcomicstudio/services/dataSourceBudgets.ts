// DreamStream's own allowances with the services answers look things up in, for admins: calls made today, and this month
// where the plan counts by the month, against what each may be asked (server/src/lib/providerUsage.ts). Counts only.

import { ownerBearer } from './accountProviderUsage';
import { buildApiUrl } from './clientConfig';

export interface DataSourceBudget {
  id: string;
  name: string;
  /** The period its budget runs by. */
  period: 'day' | 'month';
  used: number;
  budget: number;
  /** False right after a restart, when the month so far could not be read back: only calls since then are known. */
  known: boolean;
}

const count = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const NAMES: Record<string, string> = {
  'google-routes': 'Google Routes', 'us-state': 'US State Department', 'us-treasury': 'US Treasury', 'sec-edgar': 'SEC filings', 'open-meteo': 'Open-Meteo',
  metno: 'MET Norway', bis: 'Bank for International Settlements', osrm: 'OSRM', fred: 'FRED', serpapi: 'SerpApi', liteapi: 'LiteAPI', coingecko: 'CoinGecko', youtube: 'YouTube', govuk: 'GOV.UK',
  tfl: 'Transport for London', tvmaze: 'TVmaze', 'opendata-ch': 'Swiss timetable', 'github-files': 'Football fixtures', themealdb: 'TheMealDB', thecocktaildb: 'TheCocktailDB'
};
const nameOf = (id: string): string => NAMES[id] ?? `${id.charAt(0).toUpperCase()}${id.slice(1).replace(/-/g, ' ')}`;

/** The fullest first; services nobody has asked today or this month are left out. */
export function dataSourceBudgets(raw: unknown): DataSourceBudget[] {
  if (!Array.isArray(raw)) return [];
  const rows = raw.flatMap((entry): DataSourceBudget[] => {
    const row = entry as Record<string, unknown> | null;
    if (typeof row?.provider !== 'string') return [];
    const base = { id: row.provider, name: nameOf(row.provider) };
    const perMonth = count(row.perMonth);
    const month = count(row.monthCalls);
    if (perMonth && month !== null) return month ? [{ ...base, period: 'month', used: month, budget: perMonth, known: row.monthKnown !== false }] : [];
    const perDay = count(row.perDay);
    const today = count(row.todayCalls);
    return perDay && today ? [{ ...base, period: 'day', used: today, budget: perDay, known: true }] : [];
  });
  return rows.sort((a, b) => b.used / b.budget - a.used / a.budget || a.name.localeCompare(b.name));
}

export async function fetchDataSourceBudgets(ownerId: string, signal: AbortSignal): Promise<DataSourceBudget[]> {
  const response = await fetch(buildApiUrl('/api/usage/providers'), {
    headers: { Authorization: await ownerBearer(ownerId, signal) }, cache: 'no-store', redirect: 'error', signal
  });
  const data = response.ok ? await response.json() : null;
  if (!Array.isArray(data?.providers)) throw new Error('Data sources unavailable');
  return dataSourceBudgets(data.providers);
}
