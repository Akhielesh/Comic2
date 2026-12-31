import { afterEach, expect, it, vi } from 'vitest';
import { dataSourceBudgets, fetchDataSourceBudgets } from './dataSourceBudgets';

vi.mock('./accountProviderUsage', () => ({ ownerBearer: vi.fn(async () => 'Bearer own-admin-token') }));
vi.mock('./clientConfig', () => ({ buildApiUrl: (path: string) => 'https://backend.example' + path }));
afterEach(() => vi.unstubAllGlobals());

it('keeps the services with a budget that were asked, the fullest first', () => {
  expect(dataSourceBudgets([
    { provider: 'open-meteo', todayCalls: 10, perDay: 1000 },
    { provider: 'brave', todayCalls: 4, perDay: 100, monthCalls: 900, perMonth: 1000, monthKnown: false },
    { provider: 'fred', todayCalls: 0, perDay: 500 },
    { provider: 'osrm', todayCalls: 7 },
    { provider: 'youtube', todayCalls: 'many', perDay: 100 },
    null, { todayCalls: 3, perDay: 9 }
  ])).toEqual([
    { id: 'brave', name: 'Brave', period: 'month', used: 900, budget: 1000, known: false },
    { id: 'open-meteo', name: 'Open-Meteo', period: 'day', used: 10, budget: 1000, known: true }
  ]);
  expect(dataSourceBudgets(undefined)).toEqual([]);
});

it('asks with the account alone, and an answer it cannot read is a failure, not an empty list', async () => {
  const fetcher = vi.fn(async () => Response.json({ providers: [] }));
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  expect(await fetchDataSourceBudgets('operator', signal)).toEqual([]);
  expect(fetcher).toHaveBeenCalledWith('https://backend.example/api/usage/providers', { headers: { Authorization: 'Bearer own-admin-token' }, cache: 'no-store', redirect: 'error', signal });
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'no' }, { status: 403 })));
  await expect(fetchDataSourceBudgets('operator', signal)).rejects.toThrow();
});
