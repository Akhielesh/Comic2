// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { TtlCache } from './cache.js';

it.each(['clear', 'delete'] as const)('a stale account credential load cannot reappear after %s', async mode => {
  const cache = new TtlCache<string>();
  let finishOld!: (value: string) => void;
  let finishNew!: (value: string) => void;
  const old = cache.getOrSet('owner', () => new Promise(resolve => { finishOld = resolve; }));
  await Promise.resolve();
  if (mode === 'delete') cache.delete('owner');
  else cache.clear();
  const fresh = cache.getOrSet('owner', () => new Promise(resolve => { finishNew = resolve; }));
  await Promise.resolve();
  finishOld('previous');
  await old;
  expect(cache.get('owner')).toBeUndefined();
  const duplicate = vi.fn(async () => 'wrong');
  const join = cache.getOrSet('owner', duplicate);
  finishNew('replacement');
  expect(await fresh).toBe('replacement');
  expect(await join).toBe('replacement');
  expect(duplicate).not.toHaveBeenCalled();
  expect(cache.get('owner')).toBe('replacement');
});

afterEach(() => vi.useRealTimers());

it('an expired value can still stand in, with the time it was read, until it is too old', () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 });
  const cache = new TtlCache<string>(1_000, 10, 60_000);
  cache.set('rate', '1.08');
  vi.setSystemTime(1_005_000);
  expect(cache.get('rate')).toBeUndefined();
  expect(cache.getStale('rate')).toEqual({ value: '1.08', at: 1_000_000 });
  expect(cache.getStale('rate', 4_000)).toBeUndefined();
  vi.setSystemTime(1_000_000 + 61_001);
  expect(cache.getStale('rate')).toBeUndefined();
  // Without a keep time nothing outlives its limit.
  const plain = new TtlCache<string>(1_000);
  plain.set('rate', '1.08');
  vi.setSystemTime(Date.now() + 1_001);
  expect(plain.getStale('rate')).toBeUndefined();
});

it('writing a key again does not push another one out', () => {
  const cache = new TtlCache<number>(60_000, 2);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.set('b', 3);
  expect([cache.get('a'), cache.get('b')]).toEqual([1, 3]);
});
