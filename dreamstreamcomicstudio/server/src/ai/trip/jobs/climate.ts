// The weather of each stop: what past years were like in every week (so the time slider can stand anywhere), and the
// real forecast for days close enough to have one.

import { addDays, isDay } from '../../../../../shared/trip/when.js';
import type { TripClimate, TripForecastDay, TripGap, TripPlace } from '../../../../../shared/trip/types.js';
import { HEIGHT_GAP_M, movedToHeight, pastWeather, type PastWeather } from '../../../lib/travel/nasaPower.js';
import { orStop } from '../../../lib/travel/wikimedia.js';
import { getMetnoDays } from '../../tools/metno.js';
import { describeWeatherCode } from '../../tools/weather.js';
import type { SourceInput } from '../book.js';
import { nothing, type TripEnv, type TripJob } from '../contract.js';

/** How far ahead there is a forecast. */
const FORECAST_DAYS = 9;

const metres = (m: number): string => `${Math.round(m).toLocaleString('en-US')} m`;
const degrees = (v: number, plus: string, minus: string): string => `${Math.abs(v).toFixed(1)}° ${v < 0 ? minus : plus}`;

/** Where the figures come from, in words that hold for this place. */
const sourceOf = (w: PastWeather, place: TripPlace): SourceInput =>
  w.station
    ? {
        url: `https://meteostat.net/en/station/${encodeURIComponent(w.station.id)}`,
        title: `Weather station ${w.station.name}`,
        snippet: `Daily highs, lows and rain measured at ${w.station.name} (${metres(w.heightM)}), ${w.station.km} km from ${place.name}, ${w.firstYear} to ${w.lastYear}.`,
        credit: 'Meteostat and its data providers, CC BY 4.0'
      }
    : {
        url: 'https://power.larc.nasa.gov/',
        title: 'NASA POWER daily weather records',
        snippet: `Daily highs, lows and rain for the area around ${place.name} (${degrees(place.lat, 'N', 'S')}, ${degrees(place.lng, 'E', 'W')}; average height ${metres(w.heightM)}), ${w.firstYear} to ${w.lastYear}.`,
        credit: 'NASA Langley Research Center, POWER Project'
      };

/** The past weather of a stop as the board keeps it: at the height of the place, with what to know about it. */
export const climateOf = (w: PastWeather, place: TripPlace): Omit<TripClimate, 'src'> => {
  const years = `${w.firstYear} to ${w.lastYear}`;
  if (w.station) {
    const caution = `Measured at ${w.station.name}, ${w.station.km ? `${w.station.km} km away` : 'in town'}, at ${metres(w.heightM)}.`;
    return { placeKey: place.key, weeks: w.weeks, years, caution };
  }
  const area = 'Average for an area about 50 km wide, from NASA weather records.';
  const height = place.elevationM;
  if (height !== undefined && Math.abs(height - w.heightM) > HEIGHT_GAP_M) {
    const change = height > w.heightM ? 'colder' : 'warmer';
    return {
      placeKey: place.key,
      weeks: movedToHeight(w.weeks, w.heightM, height),
      years,
      caution: `${area} That area is ${metres(w.heightM)} high on average and ${place.name} is at ${metres(height)}, so the temperatures were made ${change} by 6.5 °C for each 1,000 m. Nights can differ more.`
    };
  }
  const unsure = height === undefined && w.heightM >= 500 ? ` That area is ${metres(w.heightM)} high on average: it is colder higher up and warmer lower down.` : '';
  return { placeKey: place.key, weeks: w.weeks, years, caution: `${area}${unsure}` };
};

const forecastFor = async (env: TripEnv, place: TripPlace): Promise<TripForecastDay[]> => {
  const { windowFrom, windowTo } = env.brief;
  if (!isDay(env.today) || windowFrom > addDays(env.today, FORECAST_DAYS) || windowTo < env.today) return [];
  const days = await orStop(getMetnoDays(place.lat, place.lng, place.tz), env.signal, []);
  const wanted = days.filter((d) => d.date >= windowFrom && d.date <= windowTo);
  if (!wanted.length) return [];
  const src = env.book.src({
    url: 'https://www.met.no/en',
    title: 'Forecast by MET Norway',
    snippet: `Forecast for ${place.name}, read on ${env.today}, for ${wanted[0].date} to ${wanted[wanted.length - 1].date}.`,
    credit: 'MET Norway, CC BY 4.0'
  });
  return wanted.map((d) => ({
    placeKey: place.key,
    date: d.date,
    highC: d.highC,
    lowC: d.lowC,
    ...(d.rainChance !== undefined ? { rainChance: d.rainChance } : {}),
    ...(d.code !== undefined ? { text: describeWeatherCode(d.code) } : {}),
    src
  }));
};

const list = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

export const climateJob: TripJob = {
  section: 'climate',
  step: 'trip_climate',
  ms: 24_000,
  key: (brief) =>
    ['climate', ...brief.stops.map((s) => `${s.key}@${s.lat.toFixed(2)},${s.lng.toFixed(2)},${s.elevationM ?? ''},${s.tz ?? ''}`), brief.windowFrom, brief.windowTo].join('|'),
  run: async (env) => {
    const stops = env.brief.stops;
    if (!stops.length) return nothing('No place to look up');
    const found = await Promise.all(
      stops.map(async (place) => {
        const [past, forecast] = await Promise.all([orStop(pastWeather(place, env.today), env.signal, null), forecastFor(env, place)]);
        return { place, past, forecast };
      })
    );
    const climate: TripClimate[] = found.flatMap(({ place, past }) => (past ? [{ ...climateOf(past, place), src: env.book.src(sourceOf(past, place)) }] : []));
    const forecast = found.flatMap((f) => f.forecast);
    const gaps: TripGap[] = found
      .filter((f) => !f.past)
      .map(({ place }) => ({
        key: `climate-${place.key}`,
        section: 'climate',
        placeKey: place.key,
        text: `The weather records for ${place.name} could not be read just now.`,
        links: [{ label: 'Climate by month', provider: 'Google', template: `https://www.google.com/search?q=${encodeURIComponent(`climate by month ${place.name} ${place.country ?? ''}`.trim())}` }]
      }));
    if (!climate.length && !forecast.length) return { patch: { gaps }, state: 'none', note: 'The weather records did not answer' };
    const days = new Set(forecast.map((f) => f.date)).size;
    const note = [
      climate.length ? `Past weather for ${list(found.filter((f) => f.past).map((f) => f.place.name))}, ${climate[0].years}` : 'No past weather',
      ...(days ? [`a forecast for ${days} ${days === 1 ? 'day' : 'days'}`] : [])
    ].join(', and ');
    return { patch: { climate, forecast, gaps }, state: gaps.length ? 'partial' : 'ready', note };
  }
};
