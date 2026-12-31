// @vitest-environment node
// A source that keeps failing is left alone for a while, one endpoint at a time.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  __resetProviderRest,
  assertAwake,
  endpointOf,
  noteAwake,
  noteEndpointFailure,
  ProviderRestingError,
  restingEndpoints,
  restLeft
} from './providerRest.js';

const T0 = Date.parse('2026-12-01T12:00:00Z');
const MIN = 60_000;
const E = 'api.example.org/v1/quotes';
const fail = (at: number, why: Parameters<typeof noteEndpointFailure>[1] = 'down', askedWaitMs?: number) =>
  noteEndpointFailure(E, why, { reason: 'returned 503', now: at, askedWaitMs });

beforeEach(() => {
  __resetProviderRest();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

it('an endpoint is the host and the fixed start of the path, never the thing asked for', () => {
  expect(endpointOf('https://query1.example.org/v8/finance/chart/AAPL?range=1d')).toBe('query1.example.org/v8/finance/chart');
  expect(endpointOf('https://query1.example.org/v10/finance/quoteSummary/MSFT')).toBe('query1.example.org/v10/finance/quoteSummary');
  expect(endpointOf('https://api.example.org/api/v1/calendar/economic?token=x')).toBe('api.example.org/api/v1/calendar/economic');
  expect(endpointOf('https://api.example.org/api/v1/calendar/earnings?token=x')).toBe('api.example.org/api/v1/calendar/earnings');
  expect(endpointOf('https://dates.example.org/api/v3/PublicHolidays/2026/US')).toBe('dates.example.org/api/v3/PublicHolidays');
  expect(endpointOf('https://reader.example.org/https://news.example.net/a')).toBe('reader.example.org');
  expect(endpointOf('nonsense')).toBe('unknown');
});

it('rests after three rounds of failures, not one burst, and one answer wipes the count', () => {
  for (let i = 0; i < 10; i += 1) fail(T0 + i); // ten cards asked at once: one round
  expect(restLeft(E, T0 + 20)).toBe(0);
  fail(T0 + 10_000);
  noteAwake(E);
  fail(T0 + 20_000);
  fail(T0 + 30_000);
  expect(restLeft(E, T0 + 31_000)).toBe(0);
  fail(T0 + 40_000);
  expect(restLeft(E, T0 + 40_000)).toBe(2 * MIN);
  expect(restingEndpoints(T0 + 41_000)).toEqual([{ endpoint: E, until: T0 + 40_000 + 2 * MIN, reason: 'returned 503' }]);
});

it('after a rest one try is made; if it fails too the rest is longer, if it answers all is forgotten', () => {
  for (const s of [0, 10, 20]) fail(T0 + s * 1000);
  const wake = T0 + 20_000 + 2 * MIN;
  expect(restLeft(E, wake + 1)).toBe(0);
  fail(wake + 5_000);
  expect(restLeft(E, wake + 5_000)).toBe(5 * MIN);
  noteAwake(E);
  expect(restLeft(E, wake + 6_000)).toBe(0);
  fail(wake + 10_000);
  expect(restLeft(E, wake + 10_000)).toBe(0);
});

it('never counts a missing page, a wrong question, a cancel or our own limit', () => {
  for (const why of ['missing', 'request', 'cancelled', 'budget', 'legal', 'unsafe', 'unknown'] as const) {
    for (let i = 0; i < 6; i += 1) fail(T0 + i * 10_000, why);
  }
  expect(restLeft(E, T0 + MIN)).toBe(0);
});

it('takes the wait a busy service asks for, and gives a refused key an hour', () => {
  fail(T0, 'busy', 40_000);
  expect(restLeft(E, T0)).toBe(40_000);
  __resetProviderRest();
  fail(T0, 'busy', 1_000); // too short to remember
  expect(restLeft(E, T0)).toBe(0);
  for (const s of [10, 20]) fail(T0 + s * 1000, 'sign_in');
  expect(restLeft(E, T0 + 20_000)).toBe(60 * MIN);
});

it('one refusing endpoint leaves the others of the same service awake', () => {
  const economic = 'https://api.example.org/api/v1/calendar/economic?key=a';
  for (const s of [0, 10, 20]) noteEndpointFailure(endpointOf(economic), 'refused', { reason: 'returned 403', now: T0 + s * 1000 });
  expect(() => assertAwake(economic, T0 + 21_000)).toThrow(ProviderRestingError);
  expect(() => assertAwake(economic, T0 + 21_000)).toThrow(/resting after repeated failures \(last: returned 403\)/);
  expect(() => assertAwake('https://api.example.org/api/v1/calendar/earnings?key=a', T0 + 21_000)).not.toThrow();
});
