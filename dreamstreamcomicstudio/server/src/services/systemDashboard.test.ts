// @vitest-environment node
//
// A source's health is what it answered the tools, not what a separate test call got.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dependencyInfo, readToolHealth } from './systemDashboard.js';
import { __resetProviderUsage, assertProviderBudget, noteProviderCall } from '../lib/providerUsage.js';
import { noteEndpointFailure, endpointOf } from '../lib/providerRest.js';

const NOW = Date.parse('2026-06-10T12:00:00Z');
const PLACES = 'https://places-api.foursquare.com/places/search?query=tea';
const asked = vi.fn(async (_url: string) => new Response('ok', { status: 200 }));
const row = async (id: string) => (await readToolHealth(Date.now())).find((t) => t.id === id);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  vi.stubGlobal('fetch', asked);
  vi.stubEnv('FOURSQUARE_API_KEY', 'key-1');
  vi.stubEnv('TAVILY_API_KEY', '');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  asked.mockClear();
  __resetProviderUsage();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('never spends a keyed source’s calls to test it: nothing asked yet is said as that', async () => {
  expect(await row('foursquare')).toEqual({ id: 'foursquare', label: 'Places (Foursquare)', ok: true, idle: true });
  const hosts = asked.mock.calls.map(([u]) => new URL(u).host).sort();
  expect(hosts).toEqual(['nominatim.openstreetmap.org', 'overpass.private.coffee']);
});

it('shows the last thing a source said to a tool, good or bad', async () => {
  noteProviderCall(PLACES, true);
  expect(await row('foursquare')).toMatchObject({ ok: true, lastOkAt: new Date(NOW).toISOString() });
  vi.setSystemTime(NOW + 60_000);
  noteProviderCall(PLACES, false, Date.now(), undefined, 'refused (403)');
  expect(await row('foursquare')).toMatchObject({ ok: false, error: 'Last answer: refused (403)', lastOkAt: new Date(NOW).toISOString() });
  vi.setSystemTime(NOW + 120_000);
  noteProviderCall(PLACES, true);
  expect(await row('foursquare')).toMatchObject({ ok: true });
});

it('a source that is resting or has used up its day is down, and says until when', async () => {
  for (const at of [0, 3_000, 6_000]) noteEndpointFailure(endpointOf(PLACES), 'sign_in', { reason: 'the key was not accepted', now: NOW + at });
  expect(await row('foursquare')).toMatchObject({ ok: false, error: 'Left alone until 13:00 UTC: the key was not accepted' });
  __resetProviderUsage();
  for (let i = 0; i < 16; i += 1) {
    vi.setSystemTime(NOW + i * 61_000);
    assertProviderBudget(PLACES);
  }
  expect(await row('foursquare')).toMatchObject({ ok: false, error: 'Its share for today is used up' });
});

it('a source without its key is not listed as working; what to add is under dependencies', async () => {
  expect(await row('tavily')).toBeUndefined();
  expect(dependencyInfo().find((d) => d.id === 'tavily')).toMatchObject({ connected: false, envVar: 'TAVILY_API_KEY' });
});
