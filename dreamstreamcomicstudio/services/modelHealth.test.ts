import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelHealth } from '../shared/chatStream';

const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));
vi.mock('./apiClient', () => ({ get: (...a: unknown[]) => getMock(...a) }));

import { __resetModelHealthForTests, fetchModelHealth, healthWords, knownModelTrouble, noteModelAttempt } from './modelHealth';
import { pickFasterModel, type SpeedCandidate } from './modelSpeed';

const NOW = 10_000_000;
const words = (h: Partial<ModelHealth> | undefined, usualMs?: number, reported = true) =>
  healthWords(h ? ({ ok: 0, failed: 0, state: 'unknown', ...h } as ModelHealth) : undefined, { now: NOW, reported, usualMs })?.text ?? null;

describe('healthWords', () => {
  const ago = (min: number) => NOW - min * 60_000;
  it('says plainly how the model is, and when that was last seen', () => {
    expect(words({ state: 'working', ok: 6, p50TtftMs: 1_200, lastOkAt: ago(2) })).toBe('Working, last answered 2 min ago, starts in about 1.2 s');
    expect(words({ state: 'slow', ok: 3, p50TtftMs: 9_400, lastOkAt: ago(5) })).toBe('Slow, starts in about 9 s, last answered 5 min ago');
    expect(words({ state: 'trouble', failed: 4, reason: 'MODEL_DOWN', lastFailAt: ago(4) })).toBe('Not answering, last tried 4 min ago');
    expect(words({ state: 'trouble', ok: 1, failed: 2, reason: 'MODEL_TIMEOUT', lastFailAt: ago(4), lastOkAt: ago(20) })).toBe('Not answering, last tried 4 min ago, last answered 20 min ago');
    expect(words({ state: 'trouble', failed: 2, reason: 'RATE_LIMITED', lastFailAt: ago(1) })).toBe('Too busy, last tried 1 min ago');
    expect(words({ state: 'trouble', failed: 1, reason: 'MODEL_UNAVAILABLE', lastFailAt: ago(4) })).toBe('Not available, last tried 4 min ago');
  });
  it('one miss is told as one miss, never as a state', () => {
    expect(words({ failed: 1, reason: 'RATE_LIMITED', lastFailAt: ago(3) })).toBe('Was too busy 3 min ago');
    expect(words({ state: 'working', ok: 4, failed: 1, reason: 'MODEL_TIMEOUT', lastOkAt: ago(9), lastFailAt: ago(1) })).toBe('Working, but did not answer in time 1 min ago');
  });
  it('claims nothing without evidence: not "Working" when nothing answered, nor from hours ago', () => {
    expect(words({ state: 'working', ok: 0 })).toBe('Not used recently');
    expect(words(undefined)).toBe('Not used recently');
    expect(words(undefined, 3_200)).toBe('Usually answers in about 3 s');
    expect(words({ state: 'working', ok: 5, lastOkAt: ago(180), seeded: true })).toBe('Last answered 3 hours ago');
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
    expect(knownModelTrouble('Vendor/Model-4-20261101')).toBe('not answering');
    expect(knownModelTrouble('vendor/model-4:free')).toBeNull(); // the free one is a model of its own
  });
});

describe('what this device just saw', () => {
  beforeEach(() => { __resetModelHealthForTests(); getMock.mockReset(); });
  const tried = (ok: boolean, code?: string) => ({ provider: 'openrouter', model: 'vendor/a', modelName: 'A', ok, code, ms: 900 }) as never;
  it('is said beside the model at once, without a request, and an answer ends it', () => {
    noteModelAttempt(tried(false, 'MODEL_DOWN'));
    expect(knownModelTrouble('vendor/a')).toBe('did not answer'); // one miss is what happened, not how it is
    noteModelAttempt(tried(false, 'MODEL_DOWN'));
    expect(knownModelTrouble('vendor/a')).toBe('not answering');
    noteModelAttempt(tried(false, 'MODEL_UNAVAILABLE'));
    expect(knownModelTrouble('vendor/a')).toBe('not available');
    noteModelAttempt(tried(true));
    expect(knownModelTrouble('vendor/a')).toBeNull();
    expect(getMock).not.toHaveBeenCalled();
  });
  it('a model one message could not go to is not named, and one that was down for it is', () => {
    noteModelAttempt({ ...(tried(false, 'MODEL_UNAVAILABLE') as object), private: true } as never);
    expect(knownModelTrouble('vendor/a')).toBeNull();
    noteModelAttempt({ ...(tried(false, 'MODEL_DOWN') as object), private: true } as never);
    expect(knownModelTrouble('vendor/a')).toBe('did not answer');
  });
  it('a refused key says nothing about the model, and a new ask makes the next opening read again', async () => {
    getMock.mockResolvedValue({ models: {}, providers: {}, checkedAt: 'x' });
    noteModelAttempt(tried(false, 'KEY_INVALID'));
    noteModelAttempt({ ...(tried(true) as object), ttftMs: 9_000 } as never); // it answered, and took nine seconds
    expect(knownModelTrouble('vendor/a')).toBe('slow');
    __resetModelHealthForTests();
    noteModelAttempt({ ...(tried(false, 'RATE_LIMITED') as object), byok: true } as never); // their own key's limit
    expect(knownModelTrouble('vendor/a')).toBeNull();
    await fetchModelHealth();
    noteModelAttempt(tried(false, 'MODEL_DOWN'));
    await fetchModelHealth();
    expect(getMock).toHaveBeenCalledTimes(2);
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
