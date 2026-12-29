// @vitest-environment node
// Model health is made of real turns only. A key, a limit or a stop says nothing about a model, and what
// browsers reported earlier in the day is shown but never keeps Auto away.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecentTextOutcome } from '../services/telemetryAnalytics.js';

const stored = vi.hoisted(() => ({ rows: [] as unknown[], reads: 0 }));
vi.mock('../services/telemetryAnalytics.js', () => ({
  getRecentTextOutcomes: async () => {
    stored.reads += 1;
    return stored.rows as RecentTextOutcome[];
  }
}));
const { __resetTextModelHealth, expectedFirstTokenMs, healthOf, isInTrouble, recordTextOutcome, seedTextModelHealth, textModelHealthReport } = await import('./textModelHealth.js');

const M = 'vendor/smart';
const ok = (extra = {}) => recordTextOutcome({ provider: 'openrouter', model: M, ok: true, byok: false, ttftMs: 900, ...extra });
const fail = (code: string, extra = {}) => recordTextOutcome({ provider: 'openrouter', model: M, ok: false, code: code as never, byok: false, ...extra });

beforeEach(() => {
  __resetTextModelHealth();
  stored.rows = [];
  stored.reads = 0;
});

describe('text model health', () => {
  it('one miss is no state; two failures in a row are trouble; an answer ends it', () => {
    fail('MODEL_TIMEOUT');
    expect(healthOf(M).state).toBe('unknown');
    fail('MODEL_OVERLOADED');
    expect(healthOf(M)).toMatchObject({ state: 'trouble', failed: 2, reason: 'MODEL_OVERLOADED' });
    expect(isInTrouble(M)).toBe(true);
    ok();
    expect(healthOf(M)).toMatchObject({ state: 'working', ok: 1, failed: 2, p50TtftMs: 900 });
    expect(isInTrouble(M)).toBe(false);
  });

  it('one answer is enough to say it works, and one "no longer offered" enough to say it is not available', () => {
    ok();
    expect(healthOf(M)).toMatchObject({ state: 'working', ok: 1 });
    fail('MODEL_UNAVAILABLE');
    expect(healthOf(M)).toMatchObject({ state: 'trouble', reason: 'MODEL_UNAVAILABLE' });
  });

  it('a service that is down counts against the model, and a long first wait is slow without any usual figure', () => {
    fail('MODEL_DOWN');
    fail('MODEL_DOWN');
    expect(healthOf(M)).toMatchObject({ state: 'trouble', reason: 'MODEL_DOWN' });
    ok({ model: 'vendor/slow', ttftMs: 9_000 });
    expect(healthOf('vendor/slow').state).toBe('slow');
  });

  it('a refused key, a spend limit or a rate limit on someone’s own key is not the model’s fault', () => {
    fail('KEY_INVALID');
    fail('PLATFORM_CAPPED');
    fail('RATE_LIMITED', { byok: true });
    expect(textModelHealthReport().models).toEqual({});
  });

  it('a model someone’s own key may not use is still fine for everyone else', () => {
    fail('MODEL_UNAVAILABLE', { byok: true });
    fail('MODEL_UNAVAILABLE', { byok: true });
    expect(isInTrouble(M)).toBe(false);
    expect(textModelHealthReport().models).toEqual({});
    // On the shared key it is a model nobody here can be served by.
    fail('MODEL_UNAVAILABLE');
    fail('MODEL_UNAVAILABLE');
    expect(isInTrouble(M)).toBe(true);
  });

  it('Auto tries a model in trouble again after eight minutes', () => {
    const at = Date.now() - 9 * 60_000;
    fail('MODEL_TIMEOUT', { at });
    fail('MODEL_TIMEOUT', { at });
    expect(healthOf(M).state).toBe('trouble');
    expect(isInTrouble(M)).toBe(false);
  });

  it('a dated id is the same model; its free copy is not', () => {
    ok({ model: 'vendor/smart-2026-05-01' });
    ok({ model: 'vendor/smart:nitro' });
    ok({ model: 'vendor/smart:free' });
    expect(healthOf(M).ok).toBe(2);
  });

  it('one dead model is not a provider outage; several are', () => {
    fail('MODEL_TIMEOUT');
    fail('MODEL_TIMEOUT');
    expect(textModelHealthReport().providers.openrouter.state).not.toBe('trouble');
    recordTextOutcome({ provider: 'openrouter', model: 'vendor/other', ok: false, code: 'MODEL_OVERLOADED', byok: false });
    expect(textModelHealthReport().providers.openrouter.state).toBe('trouble');
  });

  it('an earlier failure that may have been one person’s key is not held against the model', async () => {
    const at = Date.now() - 3 * 3_600_000;
    stored.rows = ['MODEL_UNAVAILABLE', 'MODEL_UNAVAILABLE', 'RATE_LIMITED'].map((code) => ({ at, model: M, ok: false, code }));
    await seedTextModelHealth();
    expect(textModelHealthReport().models).toEqual({});
  });

  it('starts from today’s earlier turns, read once, marked as such, and never kept from Auto', async () => {
    const at = Date.now() - 3 * 3_600_000;
    stored.rows = [
      { at, model: M, ok: false, code: 'MODEL_TIMEOUT' },
      { at, model: M, ok: false, code: 'MODEL_TIMEOUT' },
      ...[700, 800, 900].map((ttftMs) => ({ at, model: 'vendor/quick', ok: true, ttftMs }))
    ];
    await Promise.all([seedTextModelHealth(), seedTextModelHealth()]);
    expect(stored.reads).toBe(1);
    expect(healthOf(M)).toMatchObject({ state: 'trouble', seeded: true });
    expect(isInTrouble(M)).toBe(false);
    expect(expectedFirstTokenMs('vendor/quick')).toBe(800);
    expect(expectedFirstTokenMs('vendor/never-seen')).toBeUndefined();
  });
});
