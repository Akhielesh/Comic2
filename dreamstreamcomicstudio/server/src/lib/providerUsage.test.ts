import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  providerForUrl,
  flushUsageDeltas,
  isKnownConnectorProvider,
  setUsageCloudSink,
  getConfiguredProviderBudget,
  assertProviderBudget,
  noteProviderCall,
  noteProviderCancelled,
  providerRoomToday,
  releaseProviderReservation,
  restoreProviderTotals,
  withProviderMeter,
  getProviderUsageSnapshot,
  ProviderBudgetError,
  __resetProviderUsage
} from './providerUsage.js';

const T0 = Date.parse('2026-06-11T12:00:00Z');

beforeEach(() => {
  __resetProviderUsage();
  delete process.env.PROVIDER_BUDGETS;
});

describe('providerForUrl', () => {
  it('maps known hosts to provider names', () => {
    expect(providerForUrl('https://api.coingecko.com/api/v3/simple/price?x=1')).toBe('coingecko');
    expect(providerForUrl('https://api.met.no/weatherapi/locationforecast/2.0/complete')).toBe('metno');
    expect(providerForUrl('https://query1.finance.yahoo.com/v8/finance/chart/AAPL')).toBe('yahoo');
    expect(providerForUrl('https://www.wikidata.org/w/api.php?action=wbgetentities&ids=Q142')).toBe('wikidata');
    expect(providerForUrl('https://wikidata.org/w/api.php')).toBe('wikidata');
  });
  it('meters Wikidata in its own budget, never the Wikipedia one, and only its API host', () => {
    expect(getConfiguredProviderBudget('wikidata')).toEqual({ perMin: 30, perDay: 1000 });
    expect(providerForUrl('https://en.wikipedia.org/w/api.php?search=wikidata.org')).toBe('wikipedia');
    expect(providerForUrl('https://evil.test/www.wikidata.org/w/api.php')).toBe('evil.test');
    expect(providerForUrl('https://www.wikidata.org.evil.test/w/api.php')).toBe('www.wikidata.org.evil.test');
  });
  it('ip_lookup no longer calls ip-api.com, so it has no named budget', () => {
    expect(providerForUrl('http://ip-api.com/json/x')).toBe('ip-api.com');
    expect(getConfiguredProviderBudget('ip-api')).toBeNull();
  });
  it('meters aviationstack in a small budget of its own, not the generic fallback', () => {
    expect(providerForUrl('https://api.aviationstack.com/v1/flights?access_key=k&flight_iata=UA2402')).toBe('aviationstack');
    expect(getConfiguredProviderBudget('aviationstack')).toEqual({ perMin: 5, perDay: 30 });
    expect(providerForUrl('https://evil.test/api.aviationstack.com/v1/flights')).toBe('evil.test');
    expect(providerForUrl('https://aviationstack.com.evil.test/v1/flights')).toBe('aviationstack.com.evil.test');
  });
  it('maps the configured SearXNG instance', () => {
    process.env.SEARXNG_URL = 'https://searxng-production-e7df.up.railway.app';
    __resetProviderUsage();
    expect(providerForUrl('https://searxng-production-e7df.up.railway.app/search?q=x')).toBe('searxng');
    delete process.env.SEARXNG_URL;
  });
  it('falls back to the hostname for unknown providers', () => {
    expect(providerForUrl('https://example.org/api')).toBe('example.org');
  });
  it('matches the host only: a provider named in the path or query string never decides', () => {
    expect(providerForUrl('https://example.org/api.tavily.com/?q=bing.com')).toBe('example.org');
    expect(providerForUrl('https://en.wikipedia.org/w/api.php?search=api.tavily.com')).toBe('wikipedia');
    expect(providerForUrl('https://html.duckduckgo.com/html/?q=x')).toBe('duckduckgo');
    expect(providerForUrl('https://query2.finance.yahoo.com/v8/finance/chart/X')).toBe('yahoo');
    expect(providerForUrl('https://lz4.overpass-api.de/api/interpreter')).toBe('overpass');
    expect(providerForUrl('not a url')).toBe('unknown');
  });
});

describe('budget enforcement', () => {
  const url = 'https://www.wikidata.org/w/api.php?action=wbgetentities&ids=Q142'; // budget: 30/min, 1000/day

  it('blocks once the per-minute budget is reached', () => {
    for (let i = 0; i < 30; i++) assertProviderBudget(url, T0 + i * 100);
    expect(() => assertProviderBudget(url, T0 + 5000)).toThrow(ProviderBudgetError);
  });

  it('frees the minute window as time passes', () => {
    for (let i = 0; i < 30; i++) assertProviderBudget(url, T0);
    expect(() => assertProviderBudget(url, T0 + 61_000)).not.toThrow();
  });

  it('blocks at the daily cap and resets on a new UTC day', () => {
    process.env.PROVIDER_BUDGETS = JSON.stringify({ wikidata: { perMin: 10_000, perDay: 3 } });
    for (let i = 0; i < 3; i++) assertProviderBudget(url, T0 + i * 120_000);
    expect(() => assertProviderBudget(url, T0 + 600_000)).toThrow(ProviderBudgetError);
    // Next UTC day → fresh budget.
    expect(() => assertProviderBudget(url, T0 + 24 * 60 * 60_000)).not.toThrow();
  });

  it('honors PROVIDER_BUDGETS env overrides', () => {
    process.env.PROVIDER_BUDGETS = JSON.stringify({ coingecko: { perMin: 1 } });
    const cg = 'https://api.coingecko.com/api/v3/search?query=x';
    assertProviderBudget(cg, T0);
    expect(() => assertProviderBudget(cg, T0 + 1000)).toThrow(ProviderBudgetError);
  });

  it('reserves at check time: calls still in flight count, so parallel checks cannot all pass', () => {
    // 50 checks at the same instant, none of them settled yet: only the 30 the minute allows pass.
    let passed = 0;
    for (let i = 0; i < 50; i++) {
      try {
        assertProviderBudget(url, T0);
        passed += 1;
      } catch (err) {
        expect(err).toBeInstanceOf(ProviderBudgetError);
      }
    }
    expect(passed).toBe(30);
  });

  it('recording the outcome does not count the call twice; a release gives the slot back', () => {
    process.env.PROVIDER_BUDGETS = JSON.stringify({ wikidata: { perMin: 2, perDay: 100 } });
    assertProviderBudget(url, T0);
    noteProviderCall(url, true, T0 + 10);
    assertProviderBudget(url, T0 + 20);
    noteProviderCall(url, false, T0 + 30);
    expect(getProviderUsageSnapshot(T0 + 40).find((r) => r.provider === 'wikidata')).toMatchObject({ todayCalls: 2, todayErrors: 1 });
    expect(() => assertProviderBudget(url, T0 + 50)).toThrow(ProviderBudgetError);
    releaseProviderReservation(url, T0 + 60);
    expect(() => assertProviderBudget(url, T0 + 70)).not.toThrow();
    expect(getProviderUsageSnapshot(T0 + 80).find((r) => r.provider === 'wikidata')?.todayCalls).toBe(2);
  });
});

describe('usage snapshot & health', () => {
  it('reports counts, errors and health flags', () => {
    const cg = 'https://api.coingecko.com/api/v3/search?query=x';
    for (let i = 0; i < 6; i++) {
      assertProviderBudget(cg, T0 + i * 5_000);
      noteProviderCall(cg, i % 2 === 0, T0 + i * 5_000);
    }
    const rows = getProviderUsageSnapshot(T0 + 40_000);
    const row = rows.find((r) => r.provider === 'coingecko')!;
    expect(row.todayCalls).toBe(6);
    expect(row.todayErrors).toBe(3);
    expect(row.health).toBe('failing'); // 50% error ratio with ≥5 calls
  });

  it('flags near-cap usage', () => {
    process.env.PROVIDER_BUDGETS = JSON.stringify({ frankfurter: { perMin: 10_000, perDay: 10 } });
    const fx = 'https://api.frankfurter.app/latest?from=USD&to=EUR';
    for (let i = 0; i < 9; i++) assertProviderBudget(fx, T0 + i * 120_000);
    const row = getProviderUsageSnapshot(T0 + 20 * 60_000).find((r) => r.provider === 'frankfurter')!;
    expect(row.dayUsedPct).toBe(90);
    expect(row.health).toBe('near-cap');
  });
});

describe('account-wise cloud deltas', () => {
  it('attributes deltas to the ALS account and accumulates per day', async () => {
    const { runWithAccount } = await import('./accountContext.js');
    const url = 'https://api.frankfurter.app/latest?from=USD&to=EUR';
    const call = (ok: boolean, at: number) => {
      assertProviderBudget(url, at);
      noteProviderCall(url, ok, at);
    };
    runWithAccount('user-123', () => {
      call(true, T0);
      call(false, T0 + 1000);
    });
    call(true, T0 + 2000); // no account context → 'anon'
    const { __pendingUsageDeltas } = await import('./providerUsage.js');
    const deltas = __pendingUsageDeltas();
    const user = deltas.find((d) => d.account_id === 'user-123')!;
    const anon = deltas.find((d) => d.account_id === 'anon')!;
    expect(user).toMatchObject({ provider: 'frankfurter', day: '2026-06-11', calls: 2, errors: 1, blocked: 0 });
    expect(anon).toMatchObject({ calls: 1, errors: 0 });
  });

  it('counts budget blocks per account and survives a failed flush', async () => {
    const { runWithAccount } = await import('./accountContext.js');
    const { setUsageCloudSink, flushUsageDeltas, __pendingUsageDeltas } = await import('./providerUsage.js');
    process.env.PROVIDER_BUDGETS = JSON.stringify({ frankfurter: { perMin: 1, perDay: 1000 } });
    const url = 'https://api.frankfurter.app/latest?from=USD&to=EUR';
    runWithAccount('user-9', () => {
      assertProviderBudget(url, T0);
      expect(() => assertProviderBudget(url, T0 + 100)).toThrow(ProviderBudgetError);
    });
    expect(__pendingUsageDeltas().find((d) => d.account_id === 'user-9')?.blocked).toBe(1);
    // Failing sink → deltas restored for retry.
    setUsageCloudSink(async () => { throw new Error('db down'); });
    await flushUsageDeltas();
    expect(__pendingUsageDeltas().length).toBeGreaterThan(0);
    // Healthy sink → drained.
    const rows: unknown[] = [];
    setUsageCloudSink(async (r) => { rows.push(...r); });
    await flushUsageDeltas();
    expect(rows.length).toBeGreaterThan(0);
    expect(__pendingUsageDeltas()).toHaveLength(0);
  });
});

describe('account connector persistence', () => {
  it('replays the same batch after an ambiguous write and keeps new activity separate', async () => {
    const { runWithAccount } = await import('./accountContext.js');
    const persisted = new Map<string, number>();
    const url = 'https://api.frankfurter.app/latest';
    const count = (id: string) => runWithAccount(id, () => assertProviderBudget(url, T0));
    let failOnce = true;
    let finish!: () => void;
    const waiting = new Promise<void>((resolve) => { finish = resolve; });
    setUsageCloudSink(async (rows) => {
      for (const row of rows) {
        if (!persisted.has(row.id)) persisted.set(row.id, row.calls);
      }
      if (failOnce) {
        failOnce = false;
        await waiting;
        throw new Error('response lost after commit');
      }
    });
    count('owner-a');
    const first = flushUsageDeltas();
    expect(flushUsageDeltas()).toBe(first);
    count('owner-a');
    count('owner-b');
    finish();
    await first;
    await flushUsageDeltas();
    expect([...persisted.values()]).toEqual([1, 1, 1]);
  });

  it('recognizes public meter names and keeps private host names outside the display allowlist', () => {
    expect(isKnownConnectorProvider('frankfurter')).toBe(true);
    expect(isKnownConnectorProvider('web-page')).toBe(true);
    expect(isKnownConnectorProvider('private-workspace.example')).toBe(false);
    expect(isKnownConnectorProvider('constructor')).toBe(false);
  });
});

describe('plans that count by the month', () => {
  const url = 'https://api.tavily.com/search';
  const row = (at: number) => getProviderUsageSnapshot(at).find((r) => r.provider === 'tavily')!;
  // Spaced so no minute ever fills.
  const spend = (from: number, calls: number): number => {
    let passed = 0;
    for (let i = 0; i < calls; i += 1) {
      try {
        assertProviderBudget(url, from + i * 10_000);
        passed += 1;
      } catch {
        /* over the day's limit */
      }
    }
    return passed;
  };

  it('allows only the plain daily share until the month so far is known', async () => {
    expect(spend(T0, 100)).toBe(30);
    __resetProviderUsage();
    await restoreProviderTotals(async () => { throw new Error('no database'); }, T0);
    expect(spend(T0, 100)).toBe(30);
    expect(row(T0 + 3_600_000)).toMatchObject({ monthCalls: 30, perMonth: 950, monthKnown: false });
  });

  it('a quiet month leaves a busy day more room, a spent month none, whatever the restarts', async () => {
    // 11 June: 20 days left. 950 - 150 used = 800, three days' share of it is 120.
    await restoreProviderTotals(async () => [{ provider: 'tavily', day: '2026-06-02', calls: 150 }], T0);
    expect(spend(T0, 200)).toBe(120);
    // The process restarts the same day: today's 120 come back with the rest.
    __resetProviderUsage();
    await restoreProviderTotals(async () => [
      { provider: 'tavily', day: '2026-06-02', calls: 150 },
      { provider: 'tavily', day: '2026-06-11', calls: 100, errors: 2 },
      { provider: 'tavily', day: '2026-06-11', calls: 20 }
    ], T0);
    expect(row(T0)).toMatchObject({ todayCalls: 120, todayErrors: 2, monthCalls: 270, monthKnown: true, health: 'capped' });
    expect(spend(T0, 5)).toBe(0);
    __resetProviderUsage();
    await restoreProviderTotals(async () => [{ provider: 'tavily', day: '2026-06-10', calls: 950 }], T0);
    expect(providerRoomToday('tavily', T0)).toBe(0);
    expect(() => assertProviderBudget(url, T0)).toThrow(ProviderBudgetError);
    // The first of July is a new month.
    expect(() => assertProviderBudget(url, Date.parse('2026-07-01T00:00:01Z'))).not.toThrow();
  });

  it('asks for this month up to today, and counts calls made while the totals were on their way', async () => {
    const load = vi.fn(async () => [{ provider: 'tavily', day: '2026-06-11', calls: 10 }, { provider: 'web-page', day: '2026-06-11', calls: 9 }]);
    const done = restoreProviderTotals(load, T0);
    assertProviderBudget(url, T0);
    await done;
    expect(load).toHaveBeenCalledWith('2026-06-01', '2026-06-11');
    expect(row(T0)).toMatchObject({ todayCalls: 11, monthCalls: 11 });
    expect(getProviderUsageSnapshot(T0)).toHaveLength(1);
  });

  it('writes nothing to the usage log until the totals are in, so no call is counted twice', async () => {
    const written: unknown[] = [];
    let answer!: () => void;
    const restoring = restoreProviderTotals(() => new Promise((resolve) => { answer = () => resolve([]); }), T0);
    setUsageCloudSink(async (rows) => { written.push(...rows); });
    assertProviderBudget(url, T0);
    const flushed = flushUsageDeltas();
    await Promise.resolve();
    await Promise.resolve();
    expect(written).toHaveLength(0);
    answer();
    await restoring;
    await flushed;
    expect(written).toHaveLength(1);
  });

  it('PROVIDER_BUDGETS sets a month, and a daily cap written there holds as written', async () => {
    process.env.PROVIDER_BUDGETS = JSON.stringify({ foursquare: { perMonth: 9000 }, tavily: { perDay: 5 } });
    const fsq = 'https://places-api.foursquare.com/places/search?query=tea';
    await restoreProviderTotals(async () => [], T0);
    assertProviderBudget(fsq, T0);
    expect(getProviderUsageSnapshot(T0).find((r) => r.provider === 'foursquare')).toMatchObject({ perMonth: 9000, perDay: 1350 });
    expect(spend(T0, 20)).toBe(5);
  });
});

describe('what a failure says', () => {
  const url = 'https://api.frankfurter.dev/v1/latest';
  const row = () => getProviderUsageSnapshot().find((r) => r.provider === 'frankfurter')!;

  it('keeps why the last call failed, in a few words', () => {
    assertProviderBudget(url);
    noteProviderCall(url, false, Date.now(), undefined, 'returned 503');
    expect(row()).toMatchObject({ todayErrors: 1, lastError: 'returned 503', lastErrorAt: expect.any(String) });
  });

  it("a person's own cancel is not an error of the provider", async () => {
    assertProviderBudget(url);
    noteProviderCancelled(url);
    const stop = new AbortController();
    await expect(withProviderMeter(url, async () => {
      stop.abort();
      throw new Error('aborted');
    }, stop.signal)).rejects.toThrow('aborted');
    expect(row()).toMatchObject({ todayCalls: 2, todayErrors: 0 });
    await expect(withProviderMeter(url, async () => { throw new Error('boom'); }, new AbortController().signal)).rejects.toThrow('boom');
    expect(row().todayErrors).toBe(1);
  });
});
