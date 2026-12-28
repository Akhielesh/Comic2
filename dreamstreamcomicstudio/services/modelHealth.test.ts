import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelHealth } from '../shared/chatStream';

const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));
vi.mock('./apiClient', () => ({ get: (...a: unknown[]) => getMock(...a) }));

import { __resetModelHealthForTests, fetchModelHealth, healthWords, knownModelTrouble } from './modelHealth';
import { pickFasterModel, type SpeedCandidate } from './modelSpeed';

const NOW = 10_000_000;
const words = (h: Partial<ModelHealth> | undefined, usualMs?: number, reported = true) =>
  healthWords(h ? ({ ok: 0, failed: 0, state: 'unknown', ...h } as ModelHealth) : undefined, { now: NOW, reported, usualMs })?.text ?? null;

describe('healthWords', () => {
  it('says only what the evidence supports', () => {
    expect(words({ state: 'working', ok: 6, p50TtftMs: 1_200 })).toBe('Working, starts in about 1.2 s');
    expect(words({ state: 'working', ok: 0 })).toBe('Not used recently'); // no answer behind it: never "Working"
    expect(words({ state: 'slow', ok: 3, p50TtftMs: 9_400 })).toBe('Slow today, starts in about 9 s');
    expect(words({ state: 'trouble', failed: 4, lastFailAt: NOW - 4 * 60_000 })).toBe('Having trouble, last failed 4 min ago');
    expect(words(undefined)).toBe('Not used recently');
    expect(words(undefined, 3_200)).toBe('Usually answers in about 3 s');
  });
  it('claims nothing at all when there was no report', () => {
    expect(words(undefined, undefined, false)).toBeNull();
  });
});

describe('fetchModelHealth', () => {
  beforeEach(() => { __resetModelHealthForTests(); getMock.mockReset(); });
  it('asks once for two openings close together, and survives a server that has no such route', async () => {
    getMock.mockResolvedValueOnce({ models: {}, providers: {}, checkedAt: 'x' });
    await fetchModelHealth();
    await fetchModelHealth();
    expect(getMock).toHaveBeenCalledTimes(1);
    __resetModelHealthForTests();
    getMock.mockRejectedValueOnce(new Error('404'));
    expect(await fetchModelHealth()).toBeNull();
  });
  it("finds a model under the server's key, whatever date or capitals its id carries", async () => {
    getMock.mockResolvedValueOnce({ models: { 'vendor/model-4': { state: 'trouble', ok: 0, failed: 3 } }, providers: {} });
    await fetchModelHealth();
    expect(knownModelTrouble('Vendor/Model-4-20261101')).toBe('having trouble');
    expect(knownModelTrouble('vendor/model-4:free')).toBeNull(); // the free one is a model of its own
  });
});

describe('pickFasterModel', () => {
  const m = (id: string, price: number, extra: Partial<SpeedCandidate> = {}): SpeedCandidate => ({
    id, isFree: price === 0, outputModalities: ['text'], pricing: { promptPerToken: price, completionPerToken: price }, ...extra
  });
  const speeds = { slow: { p50Ms: 20_000, samples: 9 }, quick: { p50Ms: 2_000, samples: 9 }, dear: { p50Ms: 900, samples: 9 }, free: { p50Ms: 3_000, samples: 9 }, rare: { p50Ms: 500, samples: 1 } };
  const list = [m('slow', 2), m('quick', 1), m('dear', 8), m('free', 0), m('rare', 1)];
  it('takes the quickest measured model that costs no more, and never a dearer one', () => {
    expect(pickFasterModel('slow', list, speeds)?.id).toBe('quick');
    expect(pickFasterModel('free', list, speeds)).toBeNull();
  });
  it('keeps to free models, or away from them, when the chat has to', () => {
    expect(pickFasterModel('slow', list, speeds, { freeOnly: true })?.id).toBe('free');
    expect(pickFasterModel('slow', [m('slow', 2), m('free', 0)], speeds, { avoidFree: true })).toBeNull();
  });
});
