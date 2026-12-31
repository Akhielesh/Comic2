// What is coming to this place: new and full Moons, eclipses that can be seen from here, showers, and evenings when the
// Moon or two planets stand close together. Uses the full library for where things are, and the light half for the rest,
// so that a year ahead costs little more than one night.
import { Body, Illumination, NextLocalSolarEclipse, NextLunarEclipse, NextMoonQuarter, Observer, SearchLocalSolarEclipse, SearchLunarEclipse, SearchMoonQuarter } from './engine.js';
import { alongTrack, apart, DAY_MS, HOUR_MS, lifted, siderealAt, type Spot, spotOf, toDate } from './frame.js';
import { BODY_OF, moonDrop, nightNow, peakNear, trackOf, type Where } from './night.js';
import { SHOWERS } from './showers.js';
import type { BodyId, SkyAhead, SkyTrack } from './types.js';

const YEAR = 366 * DAY_MS;
/** Eclipses are looked for this far ahead. Nearly every place sees one of the Moon in that time. */
const ECLIPSE_YEARS = 6;
const PAIR_DAYS = 28;
const SHOWERS_SHOWN = 4;

/** Heights over a stretch of time, from a handful of places among the stars. */
const watch = (place: Where, body: BodyId | 'sun', from: number, to: number, step: number): ((ms: number) => Spot) => {
  const track: SkyTrack = trackOf(BODY_OF[body], from, to, step);
  const drop = body === 'moon' ? moonDrop((from + to) / 2) : 0;
  return (ms) => {
    const p = alongTrack(track, from, ms);
    const s = spotOf(p.ra, p.dec, siderealAt(ms, place.lng), place.lat);
    return { alt: lifted(s.alt - drop * Math.cos((s.alt * Math.PI) / 180)), az: s.az };
  };
};

const moons = (now: number, place: Where): SkyAhead[] => {
  const out: SkyAhead[] = [];
  let q = SearchMoonQuarter(new Date(now));
  for (let i = 0; i < 5 && out.length < 2; i++, q = NextMoonQuarter(q)) {
    if (q.quarter % 2) continue;
    const at = q.time.date.getTime();
    const kind = q.quarter ? 'full_moon' : 'new_moon';
    if (!out.some((o) => o.kind === kind)) out.push({ id: `${kind}-${at}`, kind, at, night: nightNow(at, place) });
  }
  return out;
};

export const moonEclipse = (now: number, place: Where): SkyAhead | null => {
  let e = SearchLunarEclipse(new Date(now - 4 * HOUR_MS));
  for (let i = 0; i < 24; i++, e = NextLunarEclipse(e.peak)) {
    const at = e.peak.date.getTime();
    if (at > now + ECLIPSE_YEARS * YEAR) return null;
    // The outer shadow alone is a shading nobody notices.
    if (e.kind === 'penumbral') continue;
    const half = Math.round(e.sd_partial * 60_000);
    if (at + half < now) continue;
    const height = watch(place, 'moon', at - half, at + half, 1);
    if (![-1, -0.5, 0, 0.5, 1].some((k) => height(at + k * half).alt > 3)) continue;
    return { id: `moon-eclipse-${at}`, kind: 'lunar_eclipse', at, night: nightNow(at, place), how: e.kind === 'total' ? 'total' : 'partial', covered: Math.round(e.obscuration * 100) / 100, from: at - half, to: at + half, alt: Math.round(height(at).alt) };
  }
  return null;
};

export const sunEclipse = (now: number, place: Where): SkyAhead | null => {
  const o = new Observer(place.lat, place.lng, 0);
  let e = SearchLocalSolarEclipse(new Date(now - 3 * HOUR_MS), o);
  for (let i = 0; i < 12; i++, e = NextLocalSolarEclipse(e.peak.time, o)) {
    const at = e.peak.time.date.getTime();
    if (at > now + ECLIPSE_YEARS * YEAR) return null;
    const [from, to] = [e.partial_begin.time.date.getTime(), e.partial_end.time.date.getTime()];
    // A touch of the edge, or one that is over before the Sun is up here, is not worth a date.
    if (to < now || e.obscuration < 0.01 || (e.peak.altitude < 0 && e.partial_begin.altitude < 0 && e.partial_end.altitude < 0)) continue;
    return { id: `sun-eclipse-${at}`, kind: 'solar_eclipse', at, how: e.kind === 'total' ? 'total' : e.kind === 'annular' ? 'annular' : 'partial', covered: Math.round(e.obscuration * 100) / 100, from, to, alt: Math.round(e.peak.altitude) };
  }
  return null;
};

/** The highest a place among the stars stands while the sky is dark, and the good moment nearest to the peak. */
const darkTop = (place: Where, at: number, ra: number, dec: number): { alt: number; at: number } => {
  const [from, to] = [at - 12 * HOUR_MS, at + 12 * HOUR_MS];
  const sun = watch(place, 'sun', from, to, 12);
  const p = toDate(at)(ra, dec);
  const seen: { ms: number; alt: number }[] = [];
  for (let ms = from; ms <= to; ms += HOUR_MS / 4) if (sun(ms).alt < -9) seen.push({ ms, alt: spotOf(p.ra, p.dec, siderealAt(ms, place.lng), place.lat).alt });
  const top = seen.reduce((m, x) => Math.max(m, x.alt), -90);
  const good = seen.filter((x) => x.alt >= top * 0.75).sort((x, y) => Math.abs(x.ms - at) - Math.abs(y.ms - at))[0];
  return { alt: top, at: good?.ms ?? at };
};

export const showersAhead = (now: number, place: Where): SkyAhead[] => {
  const coming = SHOWERS.flatMap((s) => {
    const near = peakNear(s, now + 170 * DAY_MS);
    const at = near !== null && near < now - 12 * HOUR_MS ? peakNear(s, near + 365 * DAY_MS) : near;
    return at === null ? [] : [{ s, at }];
  }).sort((a, b) => a.at - b.at);
  const out: SkyAhead[] = [];
  for (const { s, at } of coming) {
    if (out.length >= SHOWERS_SHOWN) break;
    const top = darkTop(place, at, s.ra, s.dec);
    const rate = top.alt > 5 ? Math.round(s.zhr * Math.sin((top.alt * Math.PI) / 180)) : 0;
    if (rate >= 5) out.push({ id: `${s.id}-${at}`, kind: 'shower', at, night: nightNow(top.at, place), shower: s.id, rate, moonLit: Math.round(Illumination(Body.Moon, new Date(at)).phase_fraction * 100) / 100 });
  }
  return out;
};

/** The nights when the Moon and a planet, or two planets, stand close together in a dark enough sky. */
export const pairsAhead = (now: number, place: Where): SkyAhead[] => {
  const to = now + PAIR_DAYS * DAY_MS;
  const sun = watch(place, 'sun', now, to, 24);
  const seen = (['moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'] as const).map((id) => ({ id, at: watch(place, id, now, to, id === 'moon' ? 2 : 24) }));
  const best = new Map<string, SkyAhead>();
  for (let ms = now; ms < to; ms += HOUR_MS / 2) {
    if (sun(ms).alt > -6) continue;
    const up = seen.map((b) => ({ id: b.id, s: b.at(ms) })).filter((b) => b.s.alt > 8);
    for (let i = 0; i < up.length; i++)
      for (let j = i + 1; j < up.length; j++) {
        const gap = apart(up[i].s, up[j].s);
        if (gap > (up[i].id === 'moon' ? 6 : 2)) continue;
        const key = `${up[i].id}-${up[j].id}`;
        const was = best.get(key);
        if (!was || gap < (was.apart ?? 99)) best.set(key, { id: `pair-${key}`, kind: 'pair', at: ms, pair: [up[i].id, up[j].id], apart: Math.round(gap * 10) / 10, alt: Math.round(up[i].s.alt) });
      }
  }
  return [...best.values()].map((p) => ({ ...p, night: nightNow(p.at, place) })).sort((a, b) => a.at - b.at);
};

/** Soonest first. */
export const aheadOf = (place: Where, now: number): SkyAhead[] =>
  [...moons(now, place), moonEclipse(now, place), sunEclipse(now, place), ...showersAhead(now, place), ...pairsAhead(now, place).slice(0, 3)].filter((x): x is SkyAhead => x !== null).sort((a, b) => a.at - b.at);
