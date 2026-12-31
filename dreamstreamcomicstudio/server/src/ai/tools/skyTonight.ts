// The sky over one place on one night: planets, the Moon, showers, eclipses to come, crossings of the space station and
// the chance of northern or southern lights. Where things are is worked out here and in the browser by the same code
// (shared/sky); only cloud, storms around the Earth and the station's orbit are asked for, and a source that does not
// answer is named. The model gets sentences with the figures already in them and adds none.

import type { SkyTonightArtifact } from '../../../../apiTypes.js';
import { aheadOf } from '../../../../shared/sky/ahead.js';
import { DAY_MS, HOUR_MS } from '../../../../shared/sky/frame.js';
import { bestOf, hoursOf, kpNeeded, lightsOf } from '../../../../shared/sky/judge.js';
import { nightNow, nightOf } from '../../../../shared/sky/night.js';
import { showerNamed } from '../../../../shared/sky/showers.js';
import type { SkyAhead, SkyAurora, SkyCheck, SkyCloud, SkyNight, SkyPlace, SkyStation } from '../../../../shared/sky/types.js';
import { clock24, dayFor, isDate, isZone, momentThere, plusDays } from '../../../../shared/sky/when.js';
import { aheadLine, aheadTitle, bodyLine, brightAnswer, brightWords, capital, cloudLine, darkLine, leadWords, lightsLine, moonLine, PHASE_WORDS, passLine, percent, planetsUp } from '../../../../shared/sky/words.js';
import { TtlCache } from '../../lib/cache.js';
import { locate, type Spot, zoneAt } from './geocode.js';
import { failureReason } from './http.js';
import { getMetnoCloud } from './metno.js';
import { getKp, getLights, getOrbit, KP_PAGE, lightsOver, ORBIT_GOOD_MS, passesOf, STATION_PAGE, stationIsOff } from './skySources.js';
import { notAnswered, notFound } from './sourceAnswers.js';
import type { ChatTool, ToolContext, ToolExecResult } from './types.js';

/** The longest wait for the three sources together; the sums need none of them. */
const TOTAL_MS = 9_000;
const YEARS_BACK = 100;
const YEARS_AHEAD = 100;

export const WAYS = { north: 0, 'north east': 45, east: 90, 'south east': 135, south: 180, 'south west': 225, west: 270, 'north west': 315 } as const;
export const FOCUSES = ['moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'meteors', 'eclipse', 'station', 'aurora'] as const;
type Focus = (typeof FOCUSES)[number];

const wayOf = (v: unknown): number | undefined => {
  const key = String(v ?? '').toLowerCase().replace(/[-_\s]+/g, ' ').replace(/^(north|south)(east|west)$/, '$1 $2').trim();
  return key in WAYS ? WAYS[key as keyof typeof WAYS] : undefined;
};
const clockOf = (v: unknown): string | undefined => {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(v ?? '').trim());
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : undefined;
};

/** Everybody who asks about the same place on the same day gets the sums that were made for the first. */
const sums = new TtlCache<{ night: SkyNight; ahead: SkyAhead[] }>(HOUR_MS, 200);
const workOut = (place: SkyPlace, date: string, now: number): Promise<{ night: SkyNight; ahead: SkyAhead[] }> =>
  sums.getOrSet(`${place.lat.toFixed(2)},${place.lng.toFixed(2)},${place.tz},${date},${Math.floor(now / HOUR_MS)}`, async () => ({ night: nightOf(place, date), ahead: aheadOf(place, now) }));
/** Tests only. */
export const __resetSky = (): void => sums.clear();

/** A source that answers in time, or a word on why it did not. The read itself goes on for whoever asks next. */
const inTime = async <T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<{ value: T } | { why: string }> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: (() => void) | undefined;
  try {
    return {
      value: await Promise.race([
        work,
        new Promise<never>((_, no) => {
          timer = setTimeout(() => no(Object.assign(new Error('no answer in time'), { late: true })), TOTAL_MS);
          stop = () => no(signal?.reason ?? new Error('stopped'));
          if (signal?.aborted) return stop();
          signal?.addEventListener('abort', stop, { once: true });
        })
      ])
    };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { why: (err as { late?: true }).late ? 'no answer in time' : failureReason(err) };
  } finally {
    clearTimeout(timer);
    if (stop) signal?.removeEventListener('abort', stop);
    work.catch(() => undefined);
  }
};

interface Outside {
  cloud?: SkyCloud;
  aurora?: SkyAurora;
  station?: SkyStation;
  checks: SkyCheck[];
}
/** Cloud, storms and the station for this night. Each is asked only when it can say something about it. */
const askOutside = async (place: SkyPlace, night: SkyNight, now: number, signal?: AbortSignal): Promise<Outside> => {
  const [out, checks]: [Outside, SkyCheck[]] = [{ checks: [] }, []];
  const days = (night.lowest.at - now) / DAY_MS;
  const iso = (ms: number) => new Date(ms).toISOString();
  const over = night.to < now;

  const cloud = async (): Promise<void> => {
    if (over || days > 9) return void checks.push({ source: 'cloud', state: 'off', why: over ? 'That night is over.' : 'A cloud forecast reaches nine days.' });
    const got = await inTime(getMetnoCloud(place.lat, place.lng), signal);
    if ('why' in got) return void checks.push({ source: 'cloud', state: 'missed', why: got.why });
    out.cloud = { points: got.value.points, checkedAt: iso(got.value.readAt) };
    checks.push({ source: 'cloud', state: 'ok' });
  };
  const aurora = async (): Promise<void> => {
    const need = kpNeeded(place.lat, place.lng);
    if (need === null) return void checks.push({ source: 'aurora', state: 'off', why: 'Too far from the pole.' });
    if (over || days > 3) return void checks.push({ source: 'aurora', state: 'off', why: over ? 'That night is over.' : 'The forecast reaches three days.' });
    const got = await inTime(getKp(), signal);
    if ('why' in got) return void checks.push({ source: 'aurora', state: 'missed', why: got.why });
    out.aurora = { points: got.value.points.filter(([at]) => at > now - DAY_MS), checkedAt: iso(got.value.readAt) };
    checks.push({ source: 'aurora', state: 'ok' });
    // The map of this moment is large, so it is read only where the lights can be overhead and it is dark now.
    const dark = night.dusk !== undefined && night.dawn !== undefined && now > night.dusk && now < night.dawn;
    if (!dark || need > 4) return;
    const map = await inTime(getLights(), signal);
    if ('value' in map && Math.abs(map.value.at - now) < 2 * HOUR_MS) out.aurora.now = { chance: lightsOver(map.value, place.lat, place.lng), at: map.value.at };
  };
  const station = async (): Promise<void> => {
    if (stationIsOff()) return void checks.push({ source: 'station', state: 'off', why: 'Crossings are not looked up here.' });
    if (over || days > 4) return void checks.push({ source: 'station', state: 'off', why: over ? 'That night is over.' : 'Crossings can only be told a few days ahead.' });
    const got = await inTime(getOrbit(), signal);
    if ('why' in got) return void checks.push({ source: 'station', state: 'missed', why: got.why });
    const until = Math.min(got.value.at + ORBIT_GOOD_MS, now + 4 * DAY_MS);
    if (until < night.from) return void checks.push({ source: 'station', state: 'missed', why: 'the orbit on file is too old' });
    out.station = { passes: passesOf(got.value.orbit, place, Math.max(now - HOUR_MS, night.from), until).slice(0, 12), orbitAt: iso(got.value.at), until, checkedAt: iso(got.value.readAt) };
    checks.push({ source: 'station', state: 'ok' });
  };
  await Promise.all([cloud(), aurora(), station()]);
  const order = ['cloud', 'aurora', 'station'];
  return { ...out, checks: checks.sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source)) };
};

export const SOURCE_NAMES = { cloud: 'MET Norway (cloud)', aurora: 'NOAA Space Weather Prediction Center (storms)', station: 'CelesTrak (space station)' } as const;

const placeFor = async (args: Record<string, unknown>, ctx: ToolContext | undefined, signal?: AbortSignal): Promise<{ place: SkyPlace; country?: string; whole?: true } | ToolExecResult> => {
  const written = typeof args.place === 'string' ? args.place.trim() : '';
  const here = ctx?.location;
  if (!written) {
    if (typeof here?.lat !== 'number' || typeof here.lng !== 'number') {
      if (!here?.city) return { content: 'No place is known. Ask which city or town to look from, in one line.', failure: 'input' };
      return placeFor({ place: [here.city, here.region, here.country].filter(Boolean).join(', ') }, undefined, signal);
    }
    const tz = zoneAt(here.lat, here.lng) ?? (ctx?.timezone && isZone(ctx.timezone) ? ctx.timezone : 'UTC');
    // Near enough for the sky, and no nearer than it has to be.
    return { place: { label: here.city || 'where you are', lat: Math.round(here.lat * 100) / 100, lng: Math.round(here.lng * 100) / 100, tz }, ...(here.country ? { country: here.country } : {}) };
  }
  const about = { source: 'The place search', title: `Find ${written}`, tool: 'sky_tonight', args };
  const got = await locate(written, signal);
  if (got.status === 'down') return notAnswered(about, new Error(got.reason), signal);
  if (got.status !== 'found') return notFound(about, `No place called "${written.slice(0, 80)}" was found. Ask for the town and the country in one line.`);
  const s: Spot = got.spot;
  return { place: { label: s.label, lat: Math.round(s.lat * 1000) / 1000, lng: Math.round(s.lng * 1000) / 1000, tz: s.tz && isZone(s.tz) ? s.tz : zoneAt(s.lat, s.lng) ?? 'UTC' }, ...(s.countryCode ? { country: s.countryCode } : {}), ...(s.isCountry ? { whole: true as const } : {}) };
};

const DESCRIPTION = `The night sky over a place, worked out for one night: which planets are up, when and where to look, the Moon, how dark it gets, meteor showers, the next eclipses seen from there, crossings of the space station, the chance of northern or southern lights, cloud, and the best hour to go out. Shows a sky map the person can turn by the hour.
Use it for "what can I see tonight", "what is that bright thing in the west" (give looking, and at if they said a time), "is Jupiter up", "when is the next eclipse here", "can I see the northern lights tonight", "when does the space station pass", "is it dark enough for stars".
It covers any date from 1927 to 2126. Cloud reaches nine days ahead, northern lights three, space station four.
Do NOT use it for: sunrise and sunset alone (sun_times), where the space station is right now over the map (iss_location), the weather, astrology or horoscopes, rocket launches, or facts about a planet or a galaxy that do not depend on a place and a night.`;

export const makeSkyTool = (ctx?: ToolContext): ChatTool => ({
  name: 'sky_tonight',
  description: DESCRIPTION,
  parameters: {
    type: 'object',
    properties: {
      place: { type: 'string', description: 'Town and country, as the person said it. Omit for where they are.' },
      date: { type: 'string', description: 'The day whose evening begins the night, YYYY-MM-DD. Omit for tonight.' },
      looking: { type: 'string', enum: Object.keys(WAYS), description: 'Only when they ask what a light in one direction is: the way they are facing.' },
      at: { type: 'string', description: 'Clock time there, HH:MM (24 hours), when they named one. Omit for now.' },
      focus: { type: 'string', enum: [...FOCUSES], description: 'The one thing the question is about, if there is one.' }
    }
  },
  execute: async (raw, signal): Promise<ToolExecResult> => {
    const args = (raw ?? {}) as Record<string, unknown>;
    const now = Date.now();
    const found = await placeFor(args, ctx, signal);
    if ('content' in found) return found;
    const { place } = found;
    if (args.date !== undefined && args.date !== '' && !isDate(args.date)) return { content: 'The date has to be a day as YYYY-MM-DD.', failure: 'input' };
    const tonight = nightNow(now, place);
    const date = isDate(args.date) ? args.date : tonight;
    const year = Number(date.slice(0, 4));
    const thisYear = new Date(now).getUTCFullYear();
    if (year < thisYear - YEARS_BACK + 1 || year > thisYear + YEARS_AHEAD) return { content: `Only dates within a hundred years of today can be worked out. Say so in one line.`, failure: 'input' };

    const [{ night, ahead }, outside] = await (async () => {
      const made = await workOut(place, date, now);
      return [made, await askOutside(place, made.night, now, signal)] as const;
    })();

    const clock = (ms: number) => clock24(ms, place.tz);
    const time = clockOf(args.at);
    // A time after midnight belongs to the next day of the same night.
    const asked = time ? [date, plusDays(date, 1)].map((d) => momentThere(d, time, place.tz)).find((ms) => ms >= night.from && ms < night.to) : undefined;
    const during = now > night.from && now < night.to ? now : undefined;
    const az = wayOf(args.looking);
    const focus = FOCUSES.find((f) => f === args.focus) as Focus | undefined;
    const lookAt = asked ?? during ?? night.dusk ?? night.lowest.at;
    const answer = az === undefined ? null : brightAnswer(night, place, az, lookAt, clock, outside.station?.passes);

    const data: SkyTonightArtifact = {
      place,
      night,
      ahead,
      ...(outside.cloud ? { cloud: outside.cloud } : {}),
      ...(outside.aurora ? { aurora: outside.aurora } : {}),
      ...(outside.station ? { station: outside.station } : {}),
      checks: outside.checks,
      ...(az !== undefined ? { look: { az, at: lookAt } } : {}),
      ...(focus ?? answer?.lights[0]?.id ? { focus: focus ?? answer!.lights[0].id } : {}),
      checkedAt: new Date(now).toISOString()
    };

    const hours = hoursOf(night, place, outside.cloud);
    const best = bestOf(night, place, hours, during);
    const missed = outside.checks.filter((c) => c.state === 'missed');
    const day = dayFor(place.tz, 'en-GB', true);
    const passes = (outside.station?.passes ?? []).filter((p) => p.top.at >= night.from && p.top.at < night.to);
    const shower = night.showers[0] && showerNamed(night.showers[0].id);
    const seen = lookAt > night.from ? lookAt : night.lowest.at;
    const lines = [
      answer ? `ANSWER to what the light is: ${answer.words}` : '',
      `${place.label}, night of ${date}${date === tonight ? ' (tonight)' : ''}. Times are ${place.tz}, 24 hour clock. It is ${clock(now)} there now.`,
      found.whole ? `"${place.label}" is a whole country, so this is for its middle. Say so and offer a town.` : '',
      leadWords(night, place, best, hours, clock),
      darkLine(night, clock),
      `Cloud: ${outside.cloud ? cloudLine(hours, clock) : outside.checks.find((c) => c.source === 'cloud')?.state === 'missed' ? 'the forecast could not be read just now.' : 'no forecast for this night.'}`,
      `Moon: ${PHASE_WORDS[night.moon.phase]}. ${moonLine(night, hours, clock)}`,
      ...planetsUp(night, place).map(({ body, view }) => `${body.name}: seen ${clock(view.from)} to ${clock(view.to)}, highest ${clock(view.best)}. ${bodyLine(night, place, body, seen, clock, view)} ${capital(brightWords(body.mag))}.`),
      planetsUp(night, place).length ? '' : night.kind === 'sun_up' ? '' : 'No planet can be seen with the eye alone that night.',
      focus && (focus === 'uranus' || focus === 'neptune' || focus === 'mercury') && !planetsUp(night, place).some((p) => p.body.id === focus) ? `${capital(focus)}: ${bodyLine(night, place, night.bodies.find((b) => b.id === focus)!, seen, clock)}` : '',
      shower ? `Meteors: the ${shower.name} are active${night.showers[0].best ? ' and peak this night' : `, peak on ${day(night.showers[0].peak)}`}.` : '',
      `Lights: ${outside.checks.find((c) => c.source === 'aurora')?.state === 'missed' ? 'the forecast could not be read just now.' : lightsLine(lightsOf(outside.aurora, night, place), place.lat, clock)}${outside.aurora?.now ? ` The model of this moment gives ${percent(outside.aurora.now.chance)} overhead.` : ''}`,
      outside.station ? (passes.length ? `Space station: ${passes.slice(0, 3).map((p) => passLine(p, clock)).join(' ')}` : 'Space station: no crossing that can be seen this night.') : '',
      `Coming up: ${ahead.filter((a, i) => i < 5 || a.kind.endsWith('eclipse')).map((a) => `${day(a.at)}: ${aheadTitle(a)}. ${aheadLine(a, clock)}`).join(' | ')}${ahead.some((a) => a.kind === 'lunar_eclipse') ? '' : ' No eclipse of the Moon to be seen from here in the next six years.'}${ahead.some((a) => a.kind === 'solar_eclipse') ? '' : ' No eclipse of the Sun to be seen from here in the next six years.'}`,
      missed.length ? `Did not answer: ${missed.map((c) => SOURCE_NAMES[c.source]).join(', ')}. Everything else was worked out and holds.` : '',
      `The card shows the sky map, the hours and all of this. Answer in one or two sentences with the figures above, in words like "low in the south west". Add no position, time, date or rate of your own, and never say a clear sky when there is no cloud forecast.`
    ];
    return {
      content: lines.filter(Boolean).join('\n'),
      artifacts: [{ type: 'sky_tonight', data }],
      ...(missed.length ? { notice: { level: 'warn' as const, message: `No answer from ${missed.map((c) => SOURCE_NAMES[c.source]).join(' or ')}. The rest of the sky was worked out and holds.` } } : {}),
      citations: [
        ...(outside.cloud ? [{ url: 'https://www.met.no/en', title: 'Weather data by MET Norway' }] : []),
        ...(outside.aurora ? [{ url: KP_PAGE, title: 'NOAA Space Weather Prediction Center' }] : []),
        ...(outside.station ? [{ url: STATION_PAGE, title: 'Orbit data from CelesTrak' }] : [])
      ]
    };
  }
});
