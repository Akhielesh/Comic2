import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { weekOf } from '../../../../shared/trip/when.js';
import { __resetProviderUsage } from '../providerUsage.js';
import {
  __resetPastWeather, lastRecordYear, movedToHeight, pastWeather, percentile, readPower, readStationYear, stationsNear, weeksFrom, type PastDay
} from './nasaPower.js';

// The daily answer has the shape of NASA POWER's own documentation (power.larc.nasa.gov/docs/services/api/temporal/daily):
// GeoJSON with [longitude, latitude, height], one object per parameter keyed YYYYMMDD, -999 for a missing value, and the
// unit of every parameter. The station files have the columns of dev.meteostat.net/data/timeseries/daily. The figures
// are made up for the test: this machine cannot reach either service.

const DAY = 86_400_000;
const daysOf = (from: number, to: number, make: (date: string, i: number) => Omit<PastDay, 'date'>): PastDay[] => {
  const out: PastDay[] = [];
  for (let t = Date.UTC(from, 0, 1), i = 0; t <= Date.UTC(to, 11, 31); t += DAY, i += 1) {
    const date = new Date(t).toISOString().slice(0, 10);
    out.push({ date, ...make(date, i) });
  }
  return out;
};

describe('percentile', () => {
  it('stands between the two nearest values', () => {
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(percentile([10, 20], 0.5)).toBe(15);
    expect(percentile([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 0.1)).toBe(10);
    expect(percentile([7], 0.9)).toBe(7);
  });
});

describe('weeksFrom', () => {
  it('gives 52 weeks, and the last days of December belong to week 51 as the slider reads them', () => {
    // The high of a day is the number of its week, so a week can only show itself and its neighbours.
    const weeks = weeksFrom(daysOf(2006, 2025, (d) => ({ highC: weekOf(d), lowC: 0, rainMm: 0 })));
    expect(weeks).toHaveLength(52);
    expect(weeks.map((w) => w.week)).toEqual(Array.from({ length: 52 }, (_, i) => i));
    for (const w of weeks) expect(w.highC.mid).toBe(w.week);
    expect(weeks[25].highC).toEqual({ low: 24, mid: 25, high: 26 });
  });

  it('counts the days of the week and three on either side over every year, 29 February included', () => {
    const only = (from: string, to: string) => weeksFrom(daysOf(2006, 2025, (d) => ({ highC: 10, lowC: 5, rainMm: d.slice(5) >= from && d.slice(5) <= to ? 4 : 0 })));
    // Week 8 is 26 February to 4 March; with three days around it, 23 February to 7 March (6 March in a leap year).
    const w = only('02-29', '02-29')[8];
    // Five leap years (2008 to 2024) have the day; 13 days in each of 20 years are counted.
    expect(w.wet).toBeCloseTo(5 / 260, 2);
    expect(w.rainMm).toBeCloseTo((5 * 4) / 260, 1);
  });

  it('takes the days around New Year from the year next to it', () => {
    const weeks = weeksFrom(daysOf(2006, 2025, (d) => ({ highC: d.slice(5, 7) === '12' ? 30 : 10, lowC: 0, rainMm: 0 })));
    // Week 0 holds 29 to 31 December of the year before: 3 of 13 days (none before the first year).
    expect(weeks[0].highC.high).toBe(30);
    expect(weeks[0].highC.mid).toBe(10);
  });

  it('keeps the seasons of the southern hemisphere where they are', () => {
    // A cold and dry June and July, a warm and wet January, like the Andes south of the equator.
    const weeks = weeksFrom(daysOf(2006, 2025, (d, i) => {
      const summer = Math.cos((2 * Math.PI * (Number(d.slice(5, 7)) - 1)) / 12);
      return { highC: 19 + 3 * summer, lowC: 4 + 4 * summer, rainMm: summer > 0.4 && i % 2 ? 9 : 0 };
    }));
    const january = weeks[weekOf('2027-01-15')];
    const july = weeks[weekOf('2027-07-15')];
    expect(january.highC.mid).toBeGreaterThan(july.highC.mid);
    expect(january.wet).toBeCloseTo(0.5, 1);
    expect(july.wet).toBe(0);
  });

  it('counts a wet day from 1 mm and leaves missing and impossible values out', () => {
    const weeks = weeksFrom(daysOf(2006, 2025, (_, i) => ({ highC: i % 10 === 0 ? -999 : 20, lowC: i % 10 === 1 ? undefined : 8, rainMm: [0, 0.9, 1, 3][i % 4] })));
    expect(weeks[20].highC).toEqual({ low: 20, mid: 20, high: 20 });
    expect(weeks[20].lowC).toEqual({ low: 8, mid: 8, high: 8 });
    expect(weeks[20].wet).toBeCloseTo(0.5, 1);
  });

  it('leaves out a week with too few days instead of filling it', () => {
    expect(weeksFrom(daysOf(2024, 2025, () => ({ highC: 20, lowC: 8, rainMm: 0 })))).toEqual([]);
  });
});

describe('movedToHeight', () => {
  const week = { week: 0, highC: { low: 10, mid: 20, high: 30 }, lowC: { low: -2, mid: 0, high: 2 }, wet: 0.4, rainMm: 3 };
  it('is 6.5 degrees colder for each 1,000 m up, and leaves rain alone', () => {
    expect(movedToHeight([week], 2_400, 3_400)[0]).toEqual({ week: 0, highC: { low: 3.5, mid: 13.5, high: 23.5 }, lowC: { low: -8.5, mid: -6.5, high: -4.5 }, wet: 0.4, rainMm: 3 });
    expect(movedToHeight([week], 3_400, 2_400)[0].highC.mid).toBe(26.5);
  });
});

// ------------------------------------------------------------- services ------

const FIRST = 2006;
const LAST = 2025;
interface PowerOpts { heightM?: number; highC?: number; rain?: number; sources?: string[]; units?: string }
const powerBody = ({ heightM = 180, highC = 20, rain = 2, sources = ['MERRA2', 'POWER'], units = 'C' }: PowerOpts = {}) => {
  const parameter: Record<string, Record<string, number>> = { T2M_MAX: {}, T2M_MIN: {}, PRECTOTCORR: {} };
  for (const { date } of daysOf(FIRST, LAST, () => ({}))) {
    const k = date.replace(/-/g, '');
    parameter.T2M_MAX[k] = date.endsWith('-03') ? -999 : highC;
    parameter.T2M_MIN[k] = highC - 12;
    parameter.PRECTOTCORR[k] = rain;
  }
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-72, -13.5, heightM] },
    properties: { parameter },
    header: { title: 'NASA/POWER Source Native Resolution Daily Data', api: { version: 'v2.5.6' }, sources, fill_value: -999, time_standard: 'LST', start: `${FIRST}0101`, end: `${LAST}1231` },
    messages: [],
    parameters: { T2M_MAX: { units, longname: 'Temperature at 2 Meters Maximum' }, T2M_MIN: { units, longname: 'Temperature at 2 Meters Minimum' }, PRECTOTCORR: { units: 'mm/day', longname: 'Precipitation Corrected' } }
  };
};

const stationCsv = (year: number, highC = 21): string => {
  const rows = daysOf(year, year, () => ({})).map(({ date }) => {
    const [y, m, d] = date.split('-').map(Number);
    return `${y},${m},${d},14,dwd_daily,${highC - 14},dwd_daily,${highC},dwd_daily,60,x,0.4,dwd_daily`;
  });
  return ['year,month,day,temp,temp_source,tmin,tmin_source,tmax,tmax_source,rhum,rhum_source,prcp,prcp_source', ...rows].join('\n');
};

const calls: string[] = [];
let power: () => Response;
let climatology: () => Response;
let station: (year: number) => Response;

beforeEach(() => {
  __resetPastWeather();
  __resetProviderUsage();
  calls.length = 0;
  power = () => Response.json(powerBody());
  climatology = () => new Response('', { status: 500 });
  station = () => new Response('', { status: 404 });
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('/daily/point')) return power();
    if (url.includes('/climatology/point')) return climatology();
    const m = /daily\/(\d{4})\//.exec(url);
    if (m) return station(Number(m[1]));
    throw new Error(`Unexpected address ${url}`);
  });
});
afterEach(() => vi.unstubAllGlobals());

const TODAY = '2026-12-30';
/** In the middle of the Pacific: no station is near. */
const SEA = { lat: -30.02, lng: -120.04 };
const CUSCO = { lat: -13.517, lng: -71.978, elevationM: 3_399 };

describe('the record of NASA POWER', () => {
  it('reads days, the height of the square and missing values', () => {
    const r = readPower(powerBody({ heightM: 3_811.4 }));
    expect(r.heightM).toBe(3_811.4);
    expect(r.days).toHaveLength(7_305);
    expect(r.days[0]).toEqual({ date: '2006-01-01', highC: 20, lowC: 8, rainMm: 2 });
    expect(r.days[2].highC).toBeUndefined();
  });

  it('refuses other units and an error answer', () => {
    expect(() => readPower(powerBody({ units: 'K' }))).toThrow(/units/);
    expect(() => readPower({ header: 'Invalid request', messages: ['...'] })).toThrow();
  });

  it('ends at the last full year that has been over for a while', () => {
    expect(lastRecordYear('2026-12-30')).toBe(2025);
    expect(lastRecordYear('2027-02-01')).toBe(2025);
    expect(lastRecordYear('2027-05-01')).toBe(2026);
  });
});

describe('pastWeather', () => {
  it('asks once for twenty years at the tenth of a degree, and keeps the answer', async () => {
    const w = await pastWeather(SEA, TODAY);
    expect(w).toMatchObject({ from: 'power', firstYear: 2006, lastYear: 2025, heightM: 180 });
    expect(w!.weeks).toHaveLength(52);
    expect(w!.weeks[10]).toMatchObject({ highC: { low: 20, mid: 20, high: 20 }, wet: 1, rainMm: 2 });
    const url = new URL(calls[0]);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ latitude: '-30', longitude: '-120', start: '20060101', end: '20251231', parameters: 'T2M_MAX,T2M_MIN,PRECTOTCORR', community: 'AG' });
    await pastWeather({ lat: SEA.lat + 0.01, lng: SEA.lng }, TODAY);
    expect(calls).toHaveLength(1);
  });

  it('does not use rain that is many times the average NASA publishes itself', async () => {
    power = () => Response.json(powerBody({ rain: 48, sources: ['MERRA2', 'GEOSIT', 'POWER'] }));
    climatology = () => Response.json({ properties: { parameter: { PRECTOTCORR: { JAN: 2.1, ANN: 2 } } } });
    expect(await pastWeather(SEA, TODAY)).toBeNull();
    expect(calls.filter((c) => c.includes('climatology'))).toHaveLength(1);
  });

  it('believes heavy rain when the long-term average agrees', async () => {
    power = () => Response.json(powerBody({ rain: 11 }));
    climatology = () => Response.json({ properties: { parameter: { PRECTOTCORR: { ANN: 10.2 } } } });
    expect((await pastWeather(SEA, TODAY))?.weeks[0].rainMm).toBe(11);
  });

  it('takes a real station when the square is at another height than the town', async () => {
    power = () => Response.json(powerBody({ heightM: 4_100, highC: 12 }));
    station = (year) => new Response(gzipSync(stationCsv(year)));
    const w = await pastWeather(CUSCO, TODAY);
    expect(w).toMatchObject({ from: 'station', firstYear: 2011, lastYear: 2025, station: { id: '84686' } });
    expect(w!.weeks[25]).toMatchObject({ highC: { mid: 21 }, wet: 0 });
    expect(Math.abs(w!.heightM - CUSCO.elevationM)).toBeLessThanOrEqual(300);
  });

  it('gives back the square, with its own height, when no station has enough days', async () => {
    power = () => Response.json(powerBody({ heightM: 4_100 }));
    station = (year) => (year > 2020 ? new Response(gzipSync(stationCsv(year))) : new Response('', { status: 404 }));
    expect(await pastWeather(CUSCO, TODAY)).toMatchObject({ from: 'power', heightM: 4_100 });
  });

  it('falls back to a station when NASA does not answer, and says nothing when neither does', async () => {
    power = () => new Response('busy', { status: 503 });
    // A server that names the encoding has it undone already: the text arrives plain.
    station = (year) => new Response(stationCsv(year));
    expect(await pastWeather(CUSCO, TODAY)).toMatchObject({ from: 'station' });
    expect(await pastWeather(SEA, TODAY)).toBeNull();
  });
});

describe('stations', () => {
  it('finds the ones near by, at about the same height', () => {
    const near = stationsNear(CUSCO.lat, CUSCO.lng, CUSCO.elevationM);
    expect(near[0]).toMatchObject({ id: '84686' });
    expect(near.every((s) => s.km <= 50 && Math.abs(s.heightM - CUSCO.elevationM) <= 300)).toBe(true);
    expect(stationsNear(CUSCO.lat, CUSCO.lng, 500)).toEqual([]);
  });

  it('reads both kinds of file, and not the forecasts that fill holes', () => {
    expect(readStationYear('time,tavg,tmin,tmax,prcp\n2024-01-01 00:00:00,10,4,,0.2')).toEqual([{ date: '2024-01-01', highC: undefined, lowC: 4, rainMm: 0.2 }]);
    const csv = 'year,month,day,tmin,tmin_source,tmax,tmax_source,prcp,prcp_source\n2024,3,9,4.5,dwd_daily,17,metno_forecast,1.2,dwd_mosmix';
    expect(readStationYear(csv)).toEqual([{ date: '2024-03-09', highC: undefined, lowC: 4.5, rainMm: undefined }]);
  });
});
