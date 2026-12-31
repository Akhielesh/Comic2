import { afterEach, describe, it, expect, vi } from 'vitest';
import { issToMarker, quakesToMarkers, issLocationTool, earthquakesTool, nasaApodTool } from './space.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';

describe('issToMarker', () => {
  it('builds a labeled marker with telemetry in the description', () => {
    const m = issToMarker({ latitude: -23.41, longitude: 151.06, altitude: 421.3, velocity: 27571.8, visibility: 'daylight', timestamp: 1781234567 });
    expect(m.lat).toBe(-23.41);
    expect(m.lng).toBe(151.06);
    expect(m.label).toContain('ISS');
    expect(m.description).toBe('altitude ~421 km · speed ~27,572 km/h · in sunlight · position at 03:22 UTC');
  });

  it('omits the description when only the position is known', () => {
    const m = issToMarker({ latitude: 10, longitude: 20 });
    expect(m.description).toBeUndefined();
  });
});

describe('quakesToMarkers', () => {
  const quake = (mag: number, place: string, lng = 142.1, lat = 38.3, depth = 29.9, time = 1781234567000) => ({
    properties: { mag, place, time, url: 'https://earthquake.usgs.gov/x' },
    geometry: { coordinates: [lng, lat, depth] }
  });

  it('maps magnitude + place to the label and depth/time to the description', () => {
    const [m] = quakesToMarkers([quake(6.2, '98 km E of Honshu, Japan')]);
    expect(m.label).toBe('M6.2 — 98 km E of Honshu, Japan');
    expect(m.lat).toBe(38.3);
    expect(m.lng).toBe(142.1);
    expect(m.description).toContain('depth 30 km');
    expect(m.description).toContain(new Date(1781234567000).toUTCString());
  });

  it('caps the markers at 10', () => {
    const many = Array.from({ length: 14 }, (_, i) => quake(5 + i / 10, `Place ${i}`));
    expect(quakesToMarkers(many)).toHaveLength(10);
  });

  it('skips features with missing coordinates or magnitude', () => {
    const bad = [{ properties: { mag: 5 } }, { geometry: { coordinates: [1, 2] }, properties: {} }];
    expect(quakesToMarkers(bad)).toHaveLength(0);
  });
});

describe('what was asked is what is answered', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const quakes = (n: number) => Response.json({ features: Array.from({ length: n }, (_, i) => ({ properties: { mag: 6 - i / 10, place: `Place ${i}`, time: 1781234567000 }, geometry: { coordinates: [139, 35, 10] } })) });
  const answering = (body: () => Response): URL[] => {
    __resetProviderUsage();
    const asked: URL[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      asked.push(new URL(String(input)));
      return body();
    }));
    return asked;
  };

  it('looks around the place that was asked, over exactly the time that was asked', async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 5, 10, 15, 30), toFake: ['Date'] });
    const asked = answering(() => quakes(0));
    // Coordinates need no place search.
    const out = await earthquakesTool.execute({ near: '35.68, 139.69', days: 1 });
    const q = Object.fromEntries(asked[0].searchParams);
    expect(q).toMatchObject({ starttime: '2026-06-09T15:30:00', latitude: '35.680', longitude: '139.690', maxradiuskm: '300', minmagnitude: '2.5' });
    expect(out.content).toContain('no earthquakes of magnitude 2.5 or more within 300 km of 35.68, 139.69 in the last 24 hours');
    expect(out.failure).toBeUndefined();
  });

  it('says that a list of the strongest is not the whole list', async () => {
    answering(() => quakes(10));
    expect((await earthquakesTool.execute({})).content).toMatch(/^The 10 strongest earthquakes of magnitude 4\.5 or more worldwide.*do not say that a place had none/);
    answering(() => quakes(2));
    expect((await earthquakesTool.execute({})).content).toMatch(/^Earthquakes of magnitude 4\.5 or more worldwide in the last 24 hours, strongest first\.\n/);
  });

  it('gives the place of the space station with its time, never as something that follows it', async () => {
    answering(() => Response.json({ latitude: 10, longitude: 20, timestamp: 1781234567 }));
    const out = await issLocationTool.execute({});
    expect(out.content).toContain('at 03:22 UTC');
    expect(out.artifacts?.[0].data).toMatchObject({ title: 'Space station at 03:22 UTC' });
    expect(JSON.stringify(out)).not.toMatch(/\blive\b/i);
  });

  it('names the photographer of a picture that is not NASA\'s own', async () => {
    answering(() => Response.json({ title: 'A nebula', url: 'https://apod.nasa.gov/x.jpg', media_type: 'image', date: '2026-06-10', copyright: '\nJane Doe' }));
    expect((await nasaApodTool.execute({})).images?.[0].source).toBe('© Jane Doe, NASA APOD');
  });
});

describe('a source that does not answer', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('is a failure with a next step, in words without the raw error', async () => {
    __resetProviderUsage();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<h1>nginx boom</h1>', { status: 502 })));
    for (const tool of [issLocationTool, earthquakesTool]) {
      const out = await tool.execute({});
      expect(out).toMatchObject({ failure: 'provider', notice: { message: expect.stringContaining('did not answer just now') }, nextStep: { routes: [{ kind: 'send' }] } });
      expect(out.content).not.toMatch(/nginx|<h1>/);
    }
  });
});
