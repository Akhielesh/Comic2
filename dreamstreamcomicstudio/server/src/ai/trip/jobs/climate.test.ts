import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClimateWeek, TripBrief, TripPlace } from '../../../../../shared/trip/types.js';
import type { PastWeather } from '../../../lib/travel/nasaPower.js';
import { SourceBook } from '../book.js';
import type { TripEnv } from '../contract.js';
import { climateFor } from '../../../../../shared/trip/when.js';

const svc = vi.hoisted(() => ({ pastWeather: vi.fn(), getMetnoDays: vi.fn() }));
vi.mock('../../../lib/travel/nasaPower.js', async (real) => ({ ...(await real<object>()), pastWeather: svc.pastWeather }));
vi.mock('../../tools/metno.js', async (real) => ({ ...(await real<object>()), getMetnoDays: svc.getMetnoDays }));
const { climateJob, climateOf } = await import('./climate.js');

const cusco: TripPlace = { key: 'cusco', name: 'Cusco', country: 'Peru', countryCode: 'PE', lat: -13.517, lng: -71.978, elevationM: 3_399, tz: 'America/Lima' };
const lima: TripPlace = { key: 'lima', name: 'Lima', country: 'Peru', countryCode: 'PE', lat: -12.05, lng: -77.04, elevationM: 161 };
const weeks: ClimateWeek[] = Array.from({ length: 52 }, (_, week) => ({ week, highC: { low: 14, mid: 16, high: 18 }, lowC: { low: 0, mid: 2, high: 4 }, wet: 0.5, rainMm: 4 }));
const past = (over: Partial<PastWeather> = {}): PastWeather => ({ from: 'power', weeks, firstYear: 2006, lastYear: 2025, heightM: 3_300, ...over });
const brief = (over: Partial<TripBrief> = {}): TripBrief => ({
  title: 'T', stops: [cusco], windowFrom: '2027-06-01', windowTo: '2027-08-31', nights: 5, adults: 2, diet: [], pace: 'steady', interests: [], mustDo: [], avoid: [], assumed: [], ...over
});
const makeEnv = (b: TripBrief, today = '2026-12-30') => {
  const book = new SourceBook('c');
  const env: TripEnv = {
    brief: b, when: { start: b.windowFrom, nights: b.nights }, today, book, signal: new AbortController().signal,
    search: async () => ({ results: [], status: 'empty' }), read: async () => null, research: async () => ({ docs: [], status: 'empty' }), pull: async () => []
  };
  return { env, book };
};

beforeEach(() => {
  svc.pastWeather.mockReset().mockResolvedValue(past());
  svc.getMetnoDays.mockReset().mockResolvedValue([]);
});

describe('climateOf', () => {
  it('shows the figures as they are when the heights agree', () => {
    const c = climateOf(past(), cusco);
    expect(c.weeks[0].highC.mid).toBe(16);
    expect(c.years).toBe('2006 to 2025');
    expect(c.caution).toBe('Average for an area about 50 km wide, from NASA weather records.');
  });

  it('moves them to the height of the town and says both heights', () => {
    const c = climateOf(past({ heightM: 4_199 }), cusco);
    // 800 m lower than the square: 5.2 degrees warmer.
    expect(c.weeks[0].highC).toEqual({ low: 19.2, mid: 21.2, high: 23.2 });
    expect(c.caution).toContain('That area is 4,199 m high on average and Cusco is at 3,399 m, so the temperatures were made warmer by 6.5 °C for each 1,000 m.');
    expect(climateOf(past({ heightM: 1_000 }), cusco).caution).toContain('made colder');
  });

  it('does not guess a height nobody gave', () => {
    const c = climateOf(past({ heightM: 2_000 }), { ...cusco, elevationM: undefined });
    expect(c.weeks).toEqual(weeks);
    expect(c.caution).toContain('That area is 2,000 m high on average');
  });

  it('names the station it was measured at', () => {
    const c = climateOf(past({ from: 'station', firstYear: 2011, heightM: 3_248, station: { id: '84686', name: 'Cuzco', km: 4 } }), cusco);
    expect(c).toMatchObject({ years: '2011 to 2025', caution: 'Measured at Cuzco, 4 km away, at 3,248 m.' });
  });
});

describe('climateJob', () => {
  it('gives every stop its year with a source, and no forecast for a far trip', async () => {
    const { env, book } = makeEnv(brief({ stops: [cusco, lima] }));
    svc.pastWeather.mockImplementation(async (p: TripPlace) => (p.key === 'lima' ? past({ heightM: 300 }) : past()));
    const r = await climateJob.run(env);
    expect(r.state).toBe('ready');
    expect(r.note).toBe('Past weather for Cusco and Lima, 2006 to 2025');
    expect(r.patch.climate!.map((c) => c.placeKey)).toEqual(['cusco', 'lima']);
    const source = book.get(r.patch.climate![1].src[0])!;
    expect(source).toMatchObject({ site: 'power.larc.nasa.gov', credit: 'NASA Langley Research Center, POWER Project' });
    expect(source.snippet).toBe('Daily highs, lows and rain for the area around Lima (12.1° S, 77.0° W; average height 300 m), 2006 to 2025.');
    expect(svc.getMetnoDays).not.toHaveBeenCalled();
  });

  it('adds the days of the forecast that fall in the window, and keeps a missing chance of rain missing', async () => {
    svc.getMetnoDays.mockResolvedValue([
      { date: '2027-05-31', highC: 20, lowC: 1, rainChance: 5, code: 0 },
      { date: '2027-06-01', highC: 21, lowC: 2, rainChance: 10, code: 0 },
      { date: '2027-06-02', highC: 19, lowC: 1, code: 61 }
    ]);
    const { env, book } = makeEnv(brief(), '2027-05-30');
    const r = await climateJob.run(env);
    expect(r.patch.forecast).toEqual([
      { placeKey: 'cusco', date: '2027-06-01', highC: 21, lowC: 2, rainChance: 10, text: 'Clear sky', src: r.patch.forecast![0].src },
      { placeKey: 'cusco', date: '2027-06-02', highC: 19, lowC: 1, text: 'Light rain', src: r.patch.forecast![0].src }
    ]);
    expect(book.get(r.patch.forecast![0].src[0])).toMatchObject({ url: 'https://www.met.no/en', credit: 'MET Norway, CC BY 4.0' });
    expect(r.note).toBe('Past weather for Cusco, 2006 to 2025, and a forecast for 2 days');
    // The slider still shows the range of past years for a stay the forecast does not cover.
    expect(climateFor({ climate: r.patch.climate!, forecast: r.patch.forecast! }, 'cusco', { start: '2027-06-01', nights: 5 })?.from).toBe('history');
  });

  it('says what could not be read', async () => {
    svc.pastWeather.mockImplementation(async (p: TripPlace) => (p.key === 'lima' ? null : past()));
    const some = await climateJob.run(makeEnv(brief({ stops: [cusco, lima] })).env);
    expect(some.state).toBe('partial');
    expect(some.patch.gaps).toMatchObject([{ key: 'climate-lima', section: 'climate', text: 'The weather records for Lima could not be read just now.' }]);
    svc.pastWeather.mockResolvedValue(null);
    expect((await climateJob.run(makeEnv(brief()).env)).state).toBe('none');
  });

  it('answers in the time it has when a service hangs', async () => {
    const stop = new AbortController();
    svc.pastWeather.mockReturnValue(new Promise(() => undefined));
    const { env } = makeEnv(brief());
    env.signal = stop.signal;
    const run = climateJob.run(env);
    stop.abort();
    expect((await run).state).toBe('none');
  });
});
