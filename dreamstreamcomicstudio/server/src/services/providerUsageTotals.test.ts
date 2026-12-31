// @vitest-environment node
// The start-up read of what today and this month already used (lib/providerUsage.ts restoreProviderTotals).
import type { SupabaseClient } from '@supabase/supabase-js';
import { expect, it } from 'vitest';
import { loadProviderTotals } from './providerUsageTotals.js';

interface Row { account_id: string; provider: string; day: string; calls: number; errors: number; blocked: number }

/** Just enough of the client: filters, order and range over rows held here. */
const adminOver = (all: Row[], reads: string[], error?: string): SupabaseClient => {
  const from = (table: string) => {
    let rows = [...all];
    const said: string[] = [table];
    const q = {
      select: () => q,
      order: () => q,
      eq: (c: keyof Row, v: string) => ((rows = rows.filter((r) => r[c] === v)), said.push(`${c}=${v}`), q),
      gte: (c: keyof Row, v: string) => ((rows = rows.filter((r) => r[c] >= v)), said.push(`${c}>=${v}`), q),
      lt: (c: keyof Row, v: string) => ((rows = rows.filter((r) => r[c] < v)), said.push(`${c}<${v}`), q),
      in: (c: keyof Row, v: string[]) => ((rows = rows.filter((r) => v.includes(String(r[c])))), q),
      range: async (a: number, b: number) => {
        reads.push(`${said.join(' ')} ${a}-${b}`);
        return error ? { data: null, error: { message: error } } : { data: rows.slice(a, b + 1), error: null };
      }
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
};
const row = (provider: string, day: string, calls = 1, account = 'anon'): Row => ({ account_id: account, provider, day, calls, errors: 0, blocked: 0 });

it('reads today for every provider and the earlier days only for monthly plans, a page at a time', async () => {
  const reads: string[] = [];
  const many = Array.from({ length: 1200 }, (_, i) => row('yahoo', '2026-06-11', 1, `u${i}`));
  const out = await loadProviderTotals(
    adminOver([...many, row('tavily', '2026-06-03', 7), row('yahoo', '2026-06-03', 99), row('tavily', '2026-05-31', 50)], reads),
    '2026-06-01', '2026-06-11'
  );
  expect(out.filter((r) => r.provider === 'yahoo')).toHaveLength(1200);
  expect(out.filter((r) => r.provider === 'tavily')).toEqual([expect.objectContaining({ day: '2026-06-03', calls: 7 })]);
  expect(reads).toHaveLength(3);
});

it('on the first of the month there is nothing earlier to read; a refused read throws', async () => {
  const reads: string[] = [];
  await loadProviderTotals(adminOver([], reads), '2026-06-01', '2026-06-01');
  expect(reads).toEqual(['provider_usage_daily day=2026-06-01 0-999']);
  await expect(loadProviderTotals(adminOver([], [], 'relation missing'), '2026-06-01', '2026-06-11')).rejects.toThrow('relation missing');
});
