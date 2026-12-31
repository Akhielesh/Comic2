// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { __resetGeocode } from './maps.js';
import { resolveTools } from './registry.js';
import { __resetProviderUsage, getProviderUsageSnapshot } from '../../lib/providerUsage.js';

const KNOWN: Record<string, object> = { 'North pier': { lat: '51.5', lon: '-0.1', display_name: 'North pier, Harbour' }, 'Old mill': { lat: '51.6', lon: '-0.2' } };
let down = false;
const asked = vi.fn(async (url: string) => {
  if (down || new URL(url).searchParams.get('q') === 'Unlucky bay') return new Response('busy', { status: 503 });
  const hit = KNOWN[new URL(url).searchParams.get('q') ?? ''];
  return new Response(JSON.stringify(hit ? [hit] : []), { status: 200 });
});
const [tool] = resolveTools(['show_map']);
const show = (...places: string[]) => tool.execute({ places }, undefined as never);

beforeEach(() => {
  down = false;
  asked.mockClear();
  __resetGeocode();
  __resetProviderUsage();
  vi.stubGlobal('fetch', asked);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('puts the places on the map, counts each call, and asks for a place once', async () => {
  const out = await show('North pier', 'Old mill');
  expect((out.artifacts![0].data as { markers: object[] }).markers).toEqual([
    { lat: 51.5, lng: -0.1, label: 'North pier', description: 'North pier, Harbour' },
    { lat: 51.6, lng: -0.2, label: 'Old mill', description: undefined }
  ]);
  await show('north pier');
  expect(asked).toHaveBeenCalledTimes(2);
  expect(getProviderUsageSnapshot().find((u) => u.provider === 'nominatim')?.todayCalls).toBe(2);
});

it('names a place it could not find instead of leaving it out silently', async () => {
  expect((await show('North pier', 'Nowhere at all')).content).toContain('could not be found: Nowhere at all');
  expect(await show('Nowhere at all')).toMatchObject({ failure: 'empty' });
});

it('a map service that does not answer is not "no such place"', async () => {
  down = true;
  const out = await show('North pier');
  expect(out.failure).toBe('provider');
  expect(out.content).not.toMatch(/Couldn't locate/);
});

it('says for each missing place whether it does not exist or could not be asked about', async () => {
  const out = await show('North pier', 'Unlucky bay', 'Nowhere at all');
  expect(out.artifacts).toHaveLength(1);
  expect(out.content).toMatch(/could not be found: Nowhere at all/);
  expect(out.content).toMatch(/did not answer for them \(this does not mean they do not exist\): Unlucky bay/);
});

it('names the places past the first eight instead of calling them unknown', async () => {
  const many = Array.from({ length: 9 }, (_, i) => `${40 + i}.5, 2.5`);
  const out = await show(...many);
  expect(out.content).toContain('A map takes 8 places; not on it: 48.5, 2.5');
  expect(out.content).not.toContain('could not be found');
});
