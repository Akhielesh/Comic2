// Rocket launches of every country and company, from Launch Library 2 by The Space Devs (thespacedevs.com/llapi): free to
// use in any product that adds something of its own, 15 calls an hour without a key. So there are two lists for
// everyone, each kept a quarter of an hour, and a question about one rocket or company is answered from them.
//
// A launch time is a plan. What is known of it (the minute, the day, only the month) travels with it, and a launch whose
// time has passed is never shown as the next one, whatever the list still says.

import type { LaunchScheduleArtifact, RocketLaunch } from '../../../../apiTypes.js';
import { TtlCache } from '../../lib/cache.js';
import { envKey, fetchJson } from './http.js';
import { notAnswered, notFound } from './sourceAnswers.js';
import type { ChatTool } from './types.js';

const API = 'https://ll.thespacedevs.com/2.3.0/launches';
const SOURCE = { name: 'Launch Library 2', url: 'https://thespacedevs.com/llapi' };
const TTL_MS = 15 * 60_000;
const KEEP_MS = 12 * 3_600_000;

interface LlLaunch {
  id?: string;
  name?: string;
  net?: string;
  net_precision?: { name?: string } | null;
  window_end?: string;
  status?: { id?: number; abbrev?: string } | null;
  launch_service_provider?: { name?: string } | null;
  rocket?: { configuration?: { full_name?: string; name?: string } | null; launcher_stage?: { landing?: { attempt?: boolean | null; success?: boolean | null; location?: { name?: string } | null } | null }[] | null } | null;
  probability?: number | null;
  weather_concerns?: string | null;
  failreason?: string | null;
  holdreason?: string | null;
  mission?: { name?: string; type?: string; description?: string; orbit?: { name?: string } | null; vid_urls?: LlLink[] } | null;
  pad?: { name?: string; latitude?: number | string; longitude?: number | string; location?: { name?: string } | null } | null;
  image?: { image_url?: string; thumbnail_url?: string; credit?: string; license?: { name?: string } | null } | null;
  webcast_live?: boolean;
  vid_urls?: LlLink[];
}
interface LlLink {
  url?: string;
  priority?: number;
}

const words = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/\s+/g, ' ').trim();
  return !s || /^unknown|^tbd$/i.test(s) ? undefined : s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
};
const https = (v: unknown): string | undefined => (typeof v === 'string' && /^https:\/\/[^\s"'<>]+$/.test(v) ? v : undefined);
const stamp = (v: unknown): string | undefined => {
  const ms = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
};

const KNOWN: Record<string, RocketLaunch['known']> = { second: 'minute', minute: 'minute', hour: 'hour', morning: 'day', afternoon: 'day', day: 'day', month: 'month' };
/** Status ids of Launch Library: 1 go, 2 to be determined, 3 success, 4 failure, 5 hold, 6 in flight, 7 partial failure, 8 to be confirmed, 9 payload deployed. */
const STATE: Record<number, RocketLaunch['state']> = { 1: 'go', 2: 'open', 3: 'success', 4: 'failure', 5: 'hold', 6: 'flying', 7: 'partial', 8: 'open', 9: 'success' };

const FLOWN = new Set<RocketLaunch['state']>(['success', 'failure', 'partial']);

/** One launch as the card shows it. Null without a name or a time. Pure. */
export const readLaunch = (l: LlLaunch): RocketLaunch | null => {
  const at = stamp(l.net);
  const [rocketPart, missionPart] = (l.name ?? '').split(' | ');
  const name = words(l.mission?.name, 90) ?? words(missionPart ?? rocketPart, 90);
  if (!at || !name) return null;
  const known = KNOWN[(l.net_precision?.name ?? 'minute').toLowerCase()] ?? 'later';
  const span = known === 'later' ? roughSpan(l.net_precision?.name, at) : undefined;
  const end = stamp(l.window_end);
  const [lat, lng] = [Number(l.pad?.latitude), Number(l.pad?.longitude)];
  const videos = [...(l.vid_urls ?? []), ...(l.mission?.vid_urls ?? [])].filter((v) => https(v.url)).sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));
  const picture = https(l.image?.thumbnail_url) ?? https(l.image?.image_url);
  const credit = words(l.image?.credit, 80);
  const licence = words(l.image?.license?.name, 60);
  const place = words(l.pad?.location?.name, 80);
  const orbit = words(l.mission?.orbit?.name, 60);
  const kind = words(l.mission?.type, 60);
  const about = words(l.mission?.description, 420);
  const by = words(l.launch_service_provider?.name, 80);
  const pad = words(l.pad?.name, 80);
  const state = STATE[l.status?.id ?? 2] ?? 'open';
  const flown = FLOWN.has(state);
  const chance = !flown && typeof l.probability === 'number' && l.probability >= 0 && l.probability <= 100 ? Math.round(l.probability) : undefined;
  const concern = flown ? undefined : words(l.weather_concerns, 160);
  const reason = state === 'hold' ? words(l.holdreason, 200) : state === 'failure' || state === 'partial' ? words(l.failreason, 200) : undefined;
  const stage = (l.rocket?.launcher_stage ?? []).map((s) => s?.landing).find((x) => x?.attempt && words(x.location?.name, 80));
  const landing = stage ? { where: words(stage.location?.name, 80)!, ...(flown && typeof stage.success === 'boolean' ? { ok: stage.success } : {}) } : undefined;
  const rocket = words(l.rocket?.configuration?.full_name ?? l.rocket?.configuration?.name ?? rocketPart, 80);
  return {
    id: String(l.id ?? `${name}:${at}`),
    name,
    ...(rocket ? { rocket } : {}),
    ...(by ? { by } : {}),
    at,
    known,
    ...(span ? { span: span.words, ...(span.from ? { until: at } : {}) } : {}),
    ...(end && known === 'minute' && Date.parse(end) - Date.parse(at) > 60_000 ? { windowEnd: end } : {}),
    state,
    ...(chance !== undefined ? { weatherChance: chance } : {}),
    ...(concern ? { weatherNote: concern } : {}),
    ...(reason ? { reason } : {}),
    ...(landing ? { landing } : {}),
    ...(pad ? { pad } : {}),
    ...(place ? { place } : {}),
    ...(l.pad?.latitude != null && Number.isFinite(lat) && Number.isFinite(lng) ? { coords: { lat, lng } } : {}),
    ...(orbit ? { orbit } : {}),
    ...(kind ? { kind } : {}),
    ...(about ? { about } : {}),
    ...(videos[0] ? { watchUrl: https(videos[0].url)! } : {}),
    ...(l.webcast_live ? { live: true } : {}),
    ...(picture && credit && licence ? { image: { url: picture, credit: `${credit}, ${licence}` } } : {})
  };
};

/** Launches still ahead (or in the air), soonest first; or those that flew, latest first. Pure. */
export const pickLaunches = (all: RocketLaunch[], when: 'upcoming' | 'recent', now: number): RocketLaunch[] =>
  when === 'recent'
    ? all.filter((l) => FLOWN.has(l.state) && Date.parse(l.at) <= now).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    : all
        .filter((l) => !FLOWN.has(l.state) && (l.state === 'flying' || (l.known === 'minute' || l.known === 'hour' ? Date.parse(l.windowEnd ?? l.at) > now - 10 * 60_000 : Date.parse(l.at) > now - 86_400_000)))
        // By the end of a rough stretch, so "some time this year" never stands before a launch with a date.
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
        .map((l) => (l.span ? { ...l, at: firstDayAhead(l, now) } : l));

/** What a card may call "not before": the first day of the stretch, or today once it has begun. */
const firstDayAhead = (l: RocketLaunch, now: number): string => {
  const from = ROUGH.map((p) => roughSpan(p, l.at)).find((s) => s?.words === l.span)?.from;
  return !from || from > l.at ? l.at : new Date(Math.max(Date.parse(from), Math.floor(now / 86_400_000) * 86_400_000)).toISOString();
};

const cache = new TtlCache<RocketLaunch[]>(TTL_MS, 60, KEEP_MS);
/** Test hook. */
export const __resetLaunches = (): void => cache.clear();

const readList = async (when: 'upcoming' | 'recent', search?: string): Promise<RocketLaunch[]> => {
  const params = new URLSearchParams({ limit: search ? '10' : '25', mode: 'detailed', include_suborbital: 'false', ...(when === 'upcoming' ? { hide_recent_previous: 'true' } : {}), ...(search ? { search } : {}) });
  const key = envKey('LAUNCH_LIBRARY_KEY');
  const d = await fetchJson<{ results?: LlLaunch[] }>(`${API}/${when === 'recent' ? 'previous' : 'upcoming'}/?${params}`, {
    timeoutMs: 9_000,
    ...(key ? { headers: { Authorization: `Token ${key}` } } : {})
  });
  if (!Array.isArray(d.results)) throw new Error('The launch list came back in another shape');
  return d.results.map(readLaunch).filter((l): l is RocketLaunch => l !== null);
};

/** A list, read again when it is old. `at` is when it was read: the last one stands in while the service does not answer. */
const launchList = async (when: 'upcoming' | 'recent', search?: string): Promise<{ list: RocketLaunch[]; at: number; old?: boolean }> => {
  const key = `${when}:${search?.toLowerCase() ?? ''}`;
  try {
    const list = await cache.getOrSet(key, () => readList(when, search));
    return { list, at: cache.getStale(key)?.at ?? Date.now() };
  } catch (err) {
    const last = cache.getStale(key, KEEP_MS);
    if (!last) throw err;
    return { list: last.value, at: last.at, old: true };
  }
};

const plain = (s: string): string => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Every word asked for is somewhere in the launch. Words that fit all of them say nothing. Pure. */
export const launchFits = (l: RocketLaunch, about: string): boolean => {
  const hay = ` ${plain([l.name, l.rocket, l.by, l.pad, l.place, l.kind].filter(Boolean).join(' '))} `;
  return plain(about).split(' ').filter((w) => !/^(rocket|rockets|launch|launches|mission|missions|the|next|space)$/.test(w)).every((w) => hay.includes(` ${w}`));
};

const ROUGH = ['quarter', 'half', 'year'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/**
 * The stretch of time a rough date stands for. The list gives such a launch the last day of its stretch, so the bare date
 * would read as "not before March" for something planned from January on. Undefined for anything vaguer. Pure.
 */
export const roughSpan = (precision: string | undefined, at: string): { words: string; from?: string } | undefined => {
  const p = (precision ?? '').toLowerCase();
  if (p === 'week') return { words: `in the week of ${at.slice(0, 10)}` };
  const [year, month] = [at.slice(0, 4), Number(at.slice(5, 7))];
  const months = /^(?:q[1-4]|quarter)\b/.test(p) ? 3 : /^(?:h[12]|half)\b/.test(p) ? 6 : /^year$/.test(p) ? 12 : 0;
  if (!months || !(month >= 1 && month <= 12)) return undefined;
  const first = Math.floor((month - 1) / months) * months;
  return { words: months === 12 ? `some time in ${year}` : `some time from ${MONTHS[first]} to ${MONTHS[first + months - 1]} ${year}`, from: `${year}-${String(first + 1).padStart(2, '0')}-01T00:00:00.000Z` };
};

const STATE_WORDS: Record<RocketLaunch['state'], string> = {
  go: 'time confirmed', open: 'time not confirmed yet', hold: 'on hold', flying: 'in flight', success: 'succeeded', partial: 'partly failed', failure: 'failed'
};
/** The time as far as it is known, in UTC, for the model. Pure. */
export const launchWhen = (l: RocketLaunch): string =>
  l.known === 'minute' || l.known === 'hour'
    ? `${l.at.slice(0, 16).replace('T', ' ')} UTC${l.known === 'hour' ? ', around that hour' : ''}`
    : l.known === 'day'
      ? `${l.at.slice(0, 10)}, hour not set`
      : l.known === 'month'
        ? `in ${l.at.slice(0, 7)}, day not set`
        : l.span
          ? `${l.span}, date not set`
          : `about ${l.at.slice(0, 4)}, date not set`;

export const spaceLaunchesTool: ChatTool = {
  name: 'space_launches',
  description:
    'Get upcoming or recent rocket launches worldwide (every company and country): mission, rocket, time and how sure it is, pad, orbit, status and the broadcast. Use for "next rocket launch", "when does SpaceX launch", "did the launch succeed", or a spaceflight schedule. Shows a launch card with a countdown.',
  parameters: {
    type: 'object',
    properties: {
      when: { type: 'string', enum: ['upcoming', 'recent'], description: 'Launches still ahead, or those that flew (default "upcoming").' },
      about: { type: 'string', description: 'Only launches of this rocket, company, mission or place, e.g. "Falcon Heavy", "ESA", "Cape Canaveral". Leave out for all.' }
    }
  },
  execute: async (args, signal) => {
    const when = args?.when === 'recent' ? ('recent' as const) : ('upcoming' as const);
    const about = typeof args?.about === 'string' ? args.about.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    const ask = {
      source: 'The launch list',
      title: `Find ${when === 'recent' ? 'recent' : 'the next'} ${about ? `${about} ` : 'rocket '}launches`,
      search: `${when === 'recent' ? 'latest' : 'next'} ${about || 'rocket'} launch schedule`,
      tool: 'space_launches',
      args: { when, ...(about ? { about } : {}) }
    };
    try {
      const now = Date.now();
      let read = await launchList(when);
      let fit = pickLaunches(read.list, when, now).filter((l) => !about || launchFits(l, about));
      // Further ahead or back than the shared list reaches.
      if (about && !fit.length) {
        read = await launchList(when, about);
        fit = pickLaunches(read.list, when, now);
      }
      if (!fit.length) return notFound(ask, `The launch list has no ${when === 'recent' ? 'recent' : 'planned'} launches${about ? ` for "${about}"` : ''}. Say so in one line; offer to look on the web.`);
      const launches = fit.slice(0, 8);
      const data: LaunchScheduleArtifact = { when, ...(about ? { about } : {}), launches, source: { ...SOURCE, at: new Date(read.at).toISOString() } };
      return {
        content:
          (read.old ? `The launch list does not answer right now. This was read at ${new Date(read.at).toISOString().slice(0, 16).replace('T', ' ')} UTC: say so, times may have moved.\n` : '') +
          `${when === 'recent' ? 'Recent' : 'Upcoming'} launches${about ? ` for "${about}"` : ''} (now ${new Date(now).toISOString().slice(0, 16).replace('T', ' ')} UTC):\n` +
          launches.map((l) => `• ${l.name}${l.rocket ? ` on ${l.rocket}` : ''}${l.by ? ` (${l.by})` : ''}: ${launchWhen(l)}; ${STATE_WORDS[l.state]}${l.reason ? ` (${l.reason})` : ''}${l.weatherChance !== undefined ? `; ${l.weatherChance}% chance that the weather allows it` : ''}${l.place ? `; from ${l.place}` : ''}`).join('\n') +
          `\nLaunch times often move: say how sure the time is. (A launch card with these and a countdown is shown to the user, so do not repeat the list.)`,
        citations: [{ url: SOURCE.url, title: `${SOURCE.name} by The Space Devs` }, ...launches.filter((l) => l.watchUrl).slice(0, 2).map((l) => ({ url: l.watchUrl!, title: `${l.name}, broadcast` }))],
        artifacts: [{ type: 'launch_schedule', data }]
      };
    } catch (err) {
      return notAnswered(ask, err, signal);
    }
  }
};
