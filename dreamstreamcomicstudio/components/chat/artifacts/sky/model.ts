// What the card needs besides the shared sums: which hour it opens at, what stands on the hour chart, and the words for
// one picked light. Pure.
import type { SkyTonightArtifact } from '../../../../apiTypes';
import { bodySpot, HOUR_MS, lifted, type Spot, sunSpot } from '../../../../shared/sky/frame';
import { type Best, canSee, faintest, type Hour, lightsAt, radiantSpot, type SiteId, spanOf, viewOf } from '../../../../shared/sky/judge';
import { showerNamed } from '../../../../shared/sky/showers';
import { CONSTELLATIONS, STARS } from '../../../../shared/sky/stars';
import type { SkyBody, SkyLook, SkyNight, SkyPass, SkyPlace } from '../../../../shared/sky/types';
import { clock24, dayThere, plusDays } from '../../../../shared/sky/when';
import { aheadLine, aheadTitle, bodyLine, brightWords, capital, type Clock, HELPED, lookShort, lookWords, passLine, planetsUp, TELLING, viewHours } from '../../../../shared/sky/words';

export const STEP_MS = 5 * 60_000;
const DAY = 24 * HOUR_MS;

/**
 * The night it is there now, by the rule the server goes by (nightNow in shared/sky/night.ts) and without the star library:
 * in the hours before midday it is still yesterday's while the Sun is down. Another day has its midday, and its Sun, at
 * about the same hour as the day of the card.
 */
export const tonightThere = (night: SkyNight, place: SkyPlace, now: number): string => {
  const today = dayThere(now, place.tz);
  const on = Math.floor((now - night.from) / DAY);
  return today > plusDays(night.date, on) && sunSpot(night, place, now - on * DAY).alt < -0.83 ? plusDays(today, -1) : today;
};

const onStep = (ms: number): number => Math.round(ms / STEP_MS) * STEP_MS;
export const within = (night: SkyNight, ms: number): number => {
  const [from, to] = spanOf(night);
  return Math.min(to, Math.max(from, onStep(ms)));
};
/** Where the hour stands when the card opens: the moment asked about, now when it is dark now, else the best hour. */
export const openingHour = (night: SkyNight, best: Best | null, now: number, look?: SkyLook): number =>
  within(night, look ? look.at : night.dusk !== undefined && night.dawn !== undefined && now > night.dusk && now < night.dawn ? now : best ? best.at : night.lowest.at);

export const bodyOf = (night: SkyNight, id: string): SkyBody | undefined => (id === 'moon' ? night.moon : night.bodies.find((b) => b.id === id));

/** What the card points at first: what was asked about, else the brightest planet that is up, else the Moon or a star. */
export const openingPick = (d: SkyTonightArtifact, night: SkyNight, at: number): string | null => {
  const f = d.focus;
  if (f === 'meteors') return night.showers[0] ? `shower:${night.showers[0].id}` : null;
  if (f === 'station') return d.station?.passes.some((p) => p.top.at >= night.from && p.top.at < night.to) ? f : null;
  if (f && f !== 'eclipse' && f !== 'aurora') return f;
  if (f === 'aurora') return null;
  return brightestUp(night, d.place, at);
};
export const brightestUp = (night: SkyNight, place: SkyPlace, at: number): string | null => {
  const sun = sunSpot(night, place, at).alt;
  const moon = bodySpot(night, place, night.moon, at);
  const limit = faintest(sun, moon.alt, night.moon.lit, 'suburb');
  const planets = night.bodies.filter((b) => b.need === 'eye' && canSee(b.mag, bodySpot(night, place, b, at).alt, limit)).sort((a, b) => a.mag - b.mag);
  if (planets[0]) return planets[0].id;
  if (moon.alt > 2 && night.moon.lit > 0.01) return 'moon';
  return [0, 90, 180, 270].flatMap((az) => lightsAt(night, place, az, at, [], 45)).filter((l) => l.kind === 'star').sort((a, b) => a.mag - b.mag)[0]?.id ?? null;
};

/** A star with a name, and where it stands at this hour. */
const starNow = (name: string, place: SkyPlace, at: number): { mag: number; con: string; spot: Spot } | undefined => {
  const row = STARS.find((s) => s[4] === name);
  if (!row) return undefined;
  const s = radiantSpot(row[0], row[1], at, place);
  return { mag: row[2], con: row[3], spot: { alt: lifted(s.alt), az: s.az } };
};

/** Which way to face for a light at an hour. */
export const facingFor = (night: SkyNight, place: SkyPlace, id: string | null, at: number): number => {
  const body = id ? bodyOf(night, id) : undefined;
  if (body) {
    const s = bodySpot(night, place, body, at);
    if (s.alt > -1) return s.az;
    const view = viewOf(night, place, body);
    if (view) return bodySpot(night, place, body, view.from).az;
  }
  const shower = id?.startsWith('shower:') ? night.showers.find((x) => id === `shower:${x.id}`) : undefined;
  if (shower) return radiantSpot(shower.ra, shower.dec, at, place).az;
  const star = id ? starNow(id, place, at) : undefined;
  // The planets and the Moon go round on the side of the equator.
  return star && star.spot.alt > 0 ? star.spot.az : place.lat < 0 ? 0 : 180;
};

export interface Lane {
  id: string;
  name: string;
  /** Where it is at the hour, or when to come back. */
  say: string;
  runs: { from: number; to: number }[];
  best?: number;
  /** Short crossings are drawn as marks, not as bars. */
  marks?: boolean;
}
const stretches = (hours: readonly Hour[], on: (h: Hour) => boolean): Lane['runs'] => {
  const out: Lane['runs'] = [];
  let open: Lane['runs'][number] | null = null;
  for (const h of hours) {
    if (!on(h)) {
      open = null;
      continue;
    }
    if (!open) out.push((open = { from: h.at, to: h.at }));
    open.to = h.at;
  }
  return out.filter((r) => r.to - r.from >= HOUR_MS / 4);
};
/** Everything that has hours tonight: the Moon, the planets the eye finds, a shower, and crossings of the station. */
export const lanesOf = (night: SkyNight, place: SkyPlace, hours: readonly Hour[], at: number, passes: readonly SkyPass[], clock: Clock, site: SiteId): Lane[] => {
  const lane = (body: SkyBody, id: string, name: string): Lane[] => {
    const view = viewOf(night, place, body, site === 'city' ? 'city' : 'suburb');
    if (!view) return [];
    const s = bodySpot(night, place, body, at);
    const say = at < view.from ? `${view.starts === 'rises' ? 'rises' : 'from'} ${clock(view.from)}` : at > view.to ? (view.ends === 'sets' ? `set ${clock(view.to)}` : `gone ${clock(view.to)}`) : lookShort(s);
    return [{ id, name, say, runs: [{ from: view.from, to: view.to }], best: view.best }];
  };
  const showers = night.showers.slice(0, 1).flatMap((s): Lane[] => {
    const runs = stretches(hours, (h) => h.sun < -12 && radiantSpot(s.ra, s.dec, h.at, place).alt > 12);
    if (!runs.length) return [];
    const now = radiantSpot(s.ra, s.dec, at, place);
    return [{ id: `shower:${s.id}`, name: showerNamed(s.id)?.name ?? 'Meteors', say: at < runs[0].from ? `from ${clock(runs[0].from)}` : now.alt > 0 ? 'all over the sky' : 'over', runs }];
  });
  const mine = passes.filter((p) => p.top.at >= night.from && p.top.at < night.to);
  const next = mine.find((p) => p.path[p.path.length - 1].at >= at) ?? mine[mine.length - 1];
  return [
    ...planetsUp(night, place).flatMap(({ body }) => lane(body, body.id, body.name)),
    ...lane(night.moon, 'moon', 'Moon'),
    ...showers,
    ...(next ? [{ id: 'station', name: 'Space station', say: next.path[0].at >= at - 60_000 ? `at ${clock(next.path[0].at)}` : `was at ${clock(next.path[0].at)}`, runs: mine.map((p) => ({ from: p.path[0].at, to: p.path[p.path.length - 1].at })), marks: true }] : [])
  ];
};

export interface PickWords {
  name: string;
  /** Where to look, or when. */
  line: string;
  /** What it looks like, and where it stands among the stars. */
  about: string;
  /** What binoculars or a telescope add. */
  help?: string;
  hours?: string;
  /** The hour to turn to when it is not up now. */
  goTo?: number;
}
/** `site`: how dark it is where they look from. A star the map draws there is told as in sight, by the same measure. */
export const pickWords = (d: SkyTonightArtifact, night: SkyNight, id: string, at: number, clock: Clock, day: Clock, site: SiteId = 'suburb'): PickWords | null => {
  const { place } = d;
  const body = bodyOf(night, id);
  if (body) {
    const view = viewOf(night, place, body, site === 'city' ? 'city' : 'suburb');
    const con = CONSTELLATIONS[body.con];
    const moon = body.id === 'moon';
    const eclipse = moon ? d.ahead.find((a) => a.kind === 'lunar_eclipse' && a.night === night.date) : undefined;
    return {
      name: moon ? 'The Moon' : body.name,
      line: bodyLine(night, place, body, at, clock, view),
      about: [...(moon ? [] : [`${TELLING[body.id]}.`, ...(view ? [`${capital(brightWords(body.mag))}.`] : [])]), ...(eclipse ? [`${aheadTitle(eclipse)} this night. ${aheadLine(eclipse, clock)}`] : []), ...(con ? [`It stands in ${con}.`] : [])].join(' '),
      ...(HELPED[body.id] ? { help: HELPED[body.id] } : {}),
      ...(view ? { hours: viewHours(view, clock) } : {}),
      ...(view && (at < view.from || at > view.to) ? { goTo: view.starts === 'rises' && at < view.from ? Math.min(view.best, view.from + HOUR_MS) : view.best } : {})
    };
  }
  if (id === 'station') {
    const mine = (d.station?.passes ?? []).filter((p) => p.top.at >= night.from && p.top.at < night.to);
    const next = mine.find((p) => p.path[p.path.length - 1].at >= at) ?? mine[mine.length - 1];
    return next ? { name: 'Space station', line: passLine(next, clock), about: 'It looks like a bright star that moves steadily and never blinks.', ...(Math.abs(next.top.at - at) > STEP_MS ? { goTo: next.top.at } : {}) } : null;
  }
  if (id.startsWith('shower:')) {
    const s = night.showers.find((x) => `shower:${x.id}` === id);
    const known = s && showerNamed(s.id);
    if (!s || !known) return null;
    const spot = radiantSpot(s.ra, s.dec, at, place);
    return { name: known.name, line: `${s.best ? 'At their best this night' : `Active now, most of them around ${day(s.peak)}`}. Look at any dark part of the sky. The trails seem to come from ${spot.alt > 0 ? `the ${lookShort(spot).replace(/^(low|high) in the /, '')}` : 'below the horizon'} at this hour.`, about: `At most ${known.zhr} an hour, right at the peak and under a perfectly dark sky. Usually far fewer.` };
  }
  const star = starNow(id, place, at);
  if (!star) return null;
  const limit = faintest(sunSpot(night, place, at).alt, bodySpot(night, place, night.moon, at).alt, night.moon.lit, site);
  const con = CONSTELLATIONS[star.con];
  return { name: id, line: canSee(star.mag, star.spot.alt, limit) ? `${capital(lookWords(star.spot))}.` : 'Not in sight at this hour.', about: `A star${con ? ` in ${con}` : ''}, ${brightWords(star.mag)}.` };
};

/** The bright planets that cannot be seen this night, and why, in one sentence. */
export const notTonight = (night: SkyNight, place: SkyPlace): string | null => {
  if (night.kind === 'sun_up') return null;
  const up = new Set(planetsUp(night, place).map((p) => p.body.id));
  const gone = night.bodies.filter((b) => b.need === 'eye' && !up.has(b.id)).map((b) => b.name);
  return gone.length ? `${gone.length === 1 ? gone[0] : `${gone.slice(0, -1).join(', ')} and ${gone[gone.length - 1]}`} ${gone.length === 1 ? 'is' : 'are'} not to be seen this night: too close to the Sun or below the horizon.` : null;
};

/** Full hours on the clock there, for the axis. */
export const fullHours = (from: number, to: number, tz: string): number[] => {
  const past = Number(clock24(from, tz).slice(3));
  const first = from + ((60 - past) % 60) * 60_000;
  const out: number[] = [];
  for (let t = first; t <= to && out.length < 26; t += HOUR_MS) out.push(t);
  return out;
};
export const nightsAway = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
