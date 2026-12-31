// Reads back what each data provider was already asked today and this month, from the usage log the server writes
// (provider_usage_daily sums provider_usage_log). Runs once at start-up (lib/providerUsage.ts restoreProviderTotals).
import type { SupabaseClient } from '@supabase/supabase-js';
import { monthlyBudgetedProviders, type ProviderDayTotal } from '../lib/providerUsage.js';

const PAGE = 1000;
/** Far above a month of rows today; a read that is still not done is given up rather than believed. */
const MAX_PAGES = 30;

type Query = ReturnType<ReturnType<SupabaseClient['from']>['select']>;

const readAll = async (admin: SupabaseClient, narrow: (q: Query) => Query): Promise<ProviderDayTotal[]> => {
  const out: ProviderDayTotal[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await narrow(admin.from('provider_usage_daily').select('provider, day, calls, errors, blocked') as unknown as Query)
      .order('day', { ascending: true })
      .order('provider', { ascending: true })
      .order('account_id', { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as ProviderDayTotal[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
  throw new Error('more usage rows than expected');
};

/** Today for every provider, and the earlier days of the month for those whose plan counts by the month. */
export const loadProviderTotals = async (admin: SupabaseClient, monthStart: string, today: string): Promise<ProviderDayTotal[]> => {
  const [now, earlier] = await Promise.all([
    readAll(admin, (q) => q.eq('day', today)),
    monthStart < today ? readAll(admin, (q) => q.gte('day', monthStart).lt('day', today).in('provider', monthlyBudgetedProviders())) : Promise.resolve([])
  ]);
  return [...now, ...earlier];
};
