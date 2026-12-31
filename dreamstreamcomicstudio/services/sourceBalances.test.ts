import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProviderBalanceReport } from '../shared/providerBalances';

const mocks = vi.hoisted(() => ({ check: vi.fn(), platform: vi.fn(), disabled: new Set<string>() }));
vi.mock('./accountProviderUsage', () => ({ checkPersonalProviderBalance: mocks.check }));
vi.mock('./adminProviderBalances', () => ({ refreshPlatformBalance: mocks.platform }));
vi.mock('./sourceGovernance', async (load) => ({ ...(await load<object>()), isProviderEnabled: (p: string) => !mocks.disabled.has(p) }));
vi.mock('./localOwner', async (load) => ({ ...(await load<object>()), getLocalOwner: () => 'owner-1' }));

import { addKey, clearAllKeys, setAccountKeyMeta, setActiveKey } from './apiKeys';
import {
  READ_GAP_MS, SETTLE_MS, __resetSourceBalances, followTurnSpend, listSourceCredentials, noteSpend, platformCredential, readingOf, refreshCredential, seedReading
} from './sourceBalances';
import { leftNowUsd } from './spendLedger';

const FIRST = 'sk-or-v1-first-key-value-for-tests-aaaa';
const SECOND = 'sk-or-v1-second-key-value-for-tests-bbbb';
const reading = (left: number, usage: number, checkedAt = Date.now(), over: Partial<ProviderBalanceReport> = {}) => ({
  report: { provider: 'openrouter', status: 'reported', checkedAt, accountBalances: [{ currency: 'USD', remaining: left }], keyQuotaUsd: { limit: null, remaining: null, usage }, ...over },
  saved: true
});
const left = (id: string) => leftNowUsd(readingOf(id).report, readingOf(id).counted);
const flush = () => vi.advanceTimersByTimeAsync(0);
const only = () => listSourceCredentials()[0];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-01-05T10:00:00Z') });
  localStorage.clear();
  clearAllKeys();
  setAccountKeyMeta([]);
  mocks.disabled.clear();
  mocks.check.mockReset();
  mocks.platform.mockReset();
  __resetSourceBalances();
});
afterEach(() => vi.useRealTimers());

describe('every key a person has', () => {
  it('lists several per provider, the one in use first, and never the key itself', () => {
    addKey({ provider: 'openrouter', key: FIRST, label: 'Home' });
    const second = addKey({ provider: 'openrouter', key: SECOND });
    addKey({ provider: 'deepseek', key: 'sk-deepseek-value-for-tests-cccc' });
    setActiveKey(second.id);
    const list = listSourceCredentials();
    expect(list.map((c) => [c.provider, c.tail, c.inUse, c.name])).toEqual([
      ['openrouter', 'bbbb', true, ''], ['openrouter', 'aaaa', false, 'Home'], ['deepseek', 'cccc', true, '']
    ]);
    expect(JSON.stringify(list)).not.toContain('sk-');
  });
  it('a key saved to the account is its own row, unless it is the one on this device', () => {
    addKey({ provider: 'openrouter', key: FIRST });
    setAccountKeyMeta([{ provider: 'openrouter', suffix: 'aaaa' }, { provider: 'xai', suffix: 'dddd' }] as never);
    expect(listSourceCredentials().map((c) => [c.provider, c.where, c.inUse])).toEqual([['openrouter', 'device', true], ['xai', 'account', true]]);
  });
  it('says when a provider is turned off', () => {
    addKey({ provider: 'openrouter', key: FIRST });
    mocks.disabled.add('openrouter');
    expect(only().off).toBe(true);
  });
});

describe('reading', () => {
  it('asks with the right key, keeps one reading each, and not again within 15 minutes', async () => {
    addKey({ provider: 'openrouter', key: FIRST });
    addKey({ provider: 'openrouter', key: SECOND });
    setAccountKeyMeta([{ provider: 'openrouter', suffix: 'eeee' }] as never);
    mocks.check.mockImplementation(async (_o, _p, _s, key) => reading(key === FIRST ? 1 : key === SECOND ? 2 : 3, 0));
    const all = listSourceCredentials();
    await Promise.all(all.map((c) => refreshCredential('owner-1', c)));
    expect(Object.fromEntries(all.map((c) => [c.tail, left(c.id)]))).toEqual({ aaaa: 1, bbbb: 2, eeee: 3 });
    expect(mocks.check.mock.calls.map((c) => c[3]).sort()).toEqual([FIRST, SECOND, null].sort());
    await Promise.all(all.map((c) => refreshCredential('owner-1', c)));
    expect(mocks.check).toHaveBeenCalledTimes(3);
  });
  it('never asks a provider that has nothing to report, or one that is turned off', async () => {
    addKey({ provider: 'anthropic', key: 'sk-ant-value-for-tests-ffff' });
    await refreshCredential('owner-1', only(), { force: true });
    addKey({ provider: 'openrouter', key: FIRST });
    mocks.disabled.add('openrouter');
    await refreshCredential('owner-1', listSourceCredentials().find((c) => c.provider === 'openrouter')!, { force: true });
    expect(mocks.check).not.toHaveBeenCalled();
  });
  it('a refused key says so and keeps no hope; a failure keeps the last reading', async () => {
    addKey({ provider: 'openrouter', key: FIRST });
    mocks.check.mockResolvedValueOnce(reading(4, 0));
    await refreshCredential('owner-1', only());
    mocks.check.mockRejectedValueOnce(new Error('down'));
    await refreshCredential('owner-1', only(), { force: true });
    expect(readingOf(only().id)).toMatchObject({ state: 'unavailable', refused: false });
    expect(left(only().id)).toBe(4);
    mocks.check.mockResolvedValueOnce({ report: { provider: 'openrouter', status: 'unavailable', refused: true, checkedAt: 1, accountBalances: null, keyQuotaUsd: null }, saved: false });
    await refreshCredential('owner-1', only(), { force: true });
    expect(readingOf(only().id).refused).toBe(true);
  });
  it('another account signing in starts with nothing', async () => {
    mocks.platform.mockResolvedValue(reading(9, 0));
    const key = platformCredential('openrouter');
    await refreshCredential('owner-1', key);
    expect(left(key.id)).toBe(9);
    seedReading('deepseek/platform', { ...reading(1, 0).report, provider: 'deepseek' } as ProviderBalanceReport, 'owner-2');
    expect(readingOf(key.id).report).toBeNull();
  });
});

describe('live between readings', () => {
  const start = async (usd = 5, usage = 1) => {
    addKey({ provider: 'openrouter', key: FIRST });
    mocks.check.mockResolvedValueOnce(reading(usd, usage));
    await refreshCredential('owner-1', only());
    return only().id;
  };

  it('takes an answer off at once, then asks once and settles it', async () => {
    const id = await start();
    await vi.advanceTimersByTimeAsync(120_000);
    followTurnSpend({ source: 'openrouter', own: true }).answered({ source: 'openrouter', usage: { providerCostUsd: 0.25 }, billing: { byokBypass: true } });
    expect(left(id)).toBeCloseTo(4.75);
    expect(readingOf(id).counted).toHaveLength(1);
    expect(mocks.check).toHaveBeenCalledTimes(1);
    mocks.check.mockImplementation(async () => reading(4.75, 1.25));
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(mocks.check).toHaveBeenCalledTimes(2);
    expect(readingOf(id).counted).toEqual([]);
    expect(left(id)).toBe(4.75);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(mocks.check).toHaveBeenCalledTimes(2);
  });

  it('asks at most once a minute, however many answers land', async () => {
    const id = await start();
    mocks.check.mockImplementation(async () => reading(4.7, 1.3));
    for (let i = 0; i < 3; i += 1) {
      await vi.advanceTimersByTimeAsync(4_000);
      noteSpend(id, 'openrouter', 0.1);
    }
    await vi.advanceTimersByTimeAsync(READ_GAP_MS - 12_000 - 1);
    expect(mocks.check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(mocks.check).toHaveBeenCalledTimes(2);
  });

  it('a provider that is behind is asked again when somebody looks, never on a clock', async () => {
    const id = await start();
    await vi.advanceTimersByTimeAsync(120_000);
    mocks.check.mockImplementation(async () => reading(5, 1));
    noteSpend(id, 'openrouter', 0.25);
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(left(id)).toBeCloseTo(4.75);
    // Too soon for anything new, and nobody asked: the figure stays counted here.
    await refreshCredential('owner-1', only());
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(mocks.check).toHaveBeenCalledTimes(2);
    expect(left(id)).toBeCloseTo(4.75);
    mocks.check.mockImplementation(async () => reading(4.75, 1.25));
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.check).toHaveBeenCalledTimes(3);
    expect(readingOf(id).counted).toEqual([]);
  });

  it('nobody looking: the look waits for the person to come back', async () => {
    const id = await start();
    await vi.advanceTimersByTimeAsync(120_000);
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    noteSpend(id, 'openrouter', 0.25);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(600_000);
    expect(mocks.check).toHaveBeenCalledTimes(1);
    hidden.mockRestore();
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.check).toHaveBeenCalledTimes(2);
  });

  it('counts on the key the message was sent with, even after a switch', async () => {
    const id = await start();
    const spend = followTurnSpend({ source: 'openrouter', own: true });
    const second = addKey({ provider: 'openrouter', key: SECOND });
    setActiveKey(second.id);
    spend.answered({ source: 'openrouter', usage: { providerCostUsd: 1 }, billing: { byokBypass: true } });
    expect(left(id)).toBe(4);
  });

  it('a free answer and DreamStream usage take nothing off; an estimate says it is one', async () => {
    const id = await start();
    followTurnSpend({ source: 'openrouter', own: true }).answered({ source: 'openrouter', usage: { providerCostUsd: 0 }, billing: { byokBypass: true } });
    followTurnSpend({ source: 'openrouter', own: false }).answered({ source: 'openrouter', usage: { providerCostUsd: 1 }, billing: { governed: true } });
    expect(left(id)).toBe(5);
    followTurnSpend({ source: 'openrouter', own: true }).answered({ source: 'openrouter', billing: { byokBypass: true, settled: { providerCostUsd: 0.5 } } });
    expect(readingOf(id).counted[0].estimated).toBe(true);
  });

  it('a stopped answer is only a doubt, and one no model began is nothing', async () => {
    const id = await start();
    followTurnSpend({ source: 'openrouter', own: true }).ended(false);
    expect(readingOf(id).unsure).toBe(false);
    const stopped = followTurnSpend({ source: 'openrouter', own: true });
    stopped.ended(true);
    stopped.ended(true);
    expect(readingOf(id).unsure).toBe(true);
    expect(left(id)).toBe(5);
    mocks.check.mockImplementation(async () => reading(4.99, 1.01));
    await vi.advanceTimersByTimeAsync(400_000);
    expect(readingOf(id).unsure).toBe(false);
  });

  it('an answer picked up later is looked up on the key its receipt names, not on the one the page would have guessed', async () => {
    addKey({ provider: 'openrouter', key: FIRST });
    addKey({ provider: 'deepseek', key: 'sk-deepseek-value-for-tests-cccc' });
    const [router, deepseek] = ['openrouter', 'deepseek'].map((p) => listSourceCredentials().find((c) => c.provider === p)!.id);
    const receipt = { source: 'deepseek', usage: { providerCostUsd: 0.3 }, billing: { byokBypass: true } };
    followTurnSpend({ own: true }).ended(true, receipt);
    expect([readingOf(router).unsure, readingOf(deepseek).unsure]).toEqual([false, true]);
    expect(readingOf(deepseek).counted).toEqual([]);
    // DreamStream usage paid, or it cost nothing: no key is asked about.
    followTurnSpend({ own: true }).ended(true, { source: 'openrouter', usage: { providerCostUsd: 0.3 }, billing: { governed: true } });
    followTurnSpend({ own: true }).ended(true, { source: 'openrouter', usage: { providerCostUsd: 0 }, billing: { byokBypass: true } });
    expect(readingOf(router).unsure).toBe(false);
  });

  it('an admin’s DreamStream answers come off the platform key; nobody else’s do', async () => {
    mocks.platform.mockResolvedValue(reading(8, 1));
    const key = platformCredential('openrouter');
    await refreshCredential('owner-1', key);
    const answer = { source: 'openrouter', usage: { providerCostUsd: 0.5 }, billing: { byokBypass: false, governed: false } };
    followTurnSpend({ source: 'openrouter', own: false }).answered(answer);
    expect(left(key.id)).toBe(8);
    followTurnSpend({ source: 'openrouter', own: false, admin: true }).answered(answer);
    expect(left(key.id)).toBe(7.5);
  });

  it('a removed key is forgotten, and nothing is asked for it any more', async () => {
    const id = await start();
    noteSpend(id, 'openrouter', 0.25);
    clearAllKeys();
    await vi.advanceTimersByTimeAsync(600_000);
    await flush();
    expect(mocks.check).toHaveBeenCalledTimes(1);
  });
});
