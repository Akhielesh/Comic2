// Travel widget tools — wallet-style cards the model composes for trips: boarding
// pass, world clocks, packing list, trip countdown. These are model-authored (the
// model supplies the facts), but trip_countdown is enriched server-side with LIVE
// destination weather (Open-Meteo, keyless) the same way plan_trip is.

import type { ChatTool } from './types.js';
import type {
  BoardingPassArtifact,
  BoardingPassEndpoint,
  BoardingPassStatus,
  WorldClocksArtifact,
  WorldClockZone,
  PackingListArtifact,
  PackingGroup,
  TripCountdownArtifact,
  FlightStatusArtifact,
  FlightEndpointStatus,
  FlightPhase,
  FlightUnavailableReason,
  TripBudgetArtifact,
  BudgetCategory,
  BudgetExpense,
  LocalCheatsheetArtifact,
  CheatsheetPhrase,
  LoyaltyWalletArtifact,
  PointsOffer,
  LoyaltyCard
} from '../../../../apiTypes.js';
import { awakeWords, bestStarts, changeWords, HOUR, inPlace, knownZone, thereAt } from '../../../../shared/clocks/zones.js';
import { dayPart, daysBetween, tripDays, tripForecast } from '../../../../shared/clocks/trip.js';
import { callNumbers, callWords, LOCAL_NUMBER } from '../../../../shared/medicines/callNumbers.js';
import { NUMBERS_CHECKED } from '../../../../shared/medicines/emergency.js';
import { momentOf, stampAt } from '../../../../shared/weather/time.js';
import { planDayTool } from './dayPlan.js';
import { getWeatherDetailed } from './weather.js';
import { usualAt } from './weatherMore.js';
import { fetchJson, envKey } from './http.js';
import { ProviderBudgetError } from '../../lib/providerUsage.js';
import { airportByCode, kmBetween } from '../../lib/airports.js';
import { findCity } from '../../lib/geo/cities.js';
import { countryName, ukAdvice } from '../../lib/travel/advisories.js';
import { countryPractical } from '../../lib/travel/practical.js';
import { latestRates } from './fx.js';
import { territoryIn } from '../trip/place.js';
import { countryFrom } from './geo.js';
import { zoneAt } from './geocode.js';

const str = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const strList = (v: unknown, maxItems: number, maxLen: number): string[] =>
  Array.isArray(v) ? v.map((x) => str(x, maxLen)).filter((x): x is string => !!x).slice(0, maxItems) : [];

/** Stable-enough id for locally-persisted widget state when the model omits one. */
const slugId = (seed: string): string =>
  `${seed.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item'}-${Date.now().toString(36)}`;

// ---------------------------------------------------------------- boarding pass ---

const PASS_STATUSES: BoardingPassStatus[] = ['on-time', 'delayed', 'boarding', 'departed', 'cancelled'];

const coerceEndpoint = (v: unknown): BoardingPassEndpoint | null => {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const code = str(r.code, 5)?.toUpperCase();
  if (!code) return null;
  const known = airportByCode(code);
  const tz = known ? zoneAt(known.lat, known.lng) : undefined;
  return {
    code,
    city: str(r.city, 80) ?? (known?.city || undefined),
    time: str(r.time, 20),
    date: str(r.date, 24),
    terminal: str(r.terminal, 20),
    ...(tz ? { tz } : {})
  };
};

export const boardingPassTool: ChatTool = {
  name: 'render_boarding_pass',
  description:
    'Show a booked flight ready for the gate: when it boards, gate, seat and group in large figures, a countdown, the flight on a line, a full-screen view for the gate, a place for a picture of the pass the airline made (it stays in the browser), the booking code, baggage and notes. Use when the user shares the details of a flight they have booked. Fill ONLY what the user or their booking said and omit the rest: never invent a gate, seat, time or status. For the live status of a flight use get_flight_status.',
  parameters: {
    type: 'object',
    properties: {
      airline: { type: 'string', description: 'Airline name, e.g. "United".' },
      flightNumber: { type: 'string', description: 'e.g. "UA 82".' },
      from: {
        type: 'object',
        properties: { code: { type: 'string', description: 'IATA, e.g. "IAD".' }, city: { type: 'string' }, time: { type: 'string', description: 'Local, e.g. "10:45".' }, date: { type: 'string', description: 'The local day, YYYY-MM-DD, so the card can count down.' }, terminal: { type: 'string' } },
        required: ['code']
      },
      to: {
        type: 'object',
        properties: { code: { type: 'string' }, city: { type: 'string' }, time: { type: 'string', description: 'Local, e.g. "13:05".' }, date: { type: 'string', description: 'The local day, YYYY-MM-DD.' } },
        required: ['code']
      },
      gate: { type: 'string' },
      seat: { type: 'string' },
      boardingGroup: { type: 'string' },
      boardingTime: { type: 'string', description: 'Local, e.g. "10:05". Only when the pass or the user says it.' },
      passenger: { type: 'string' },
      status: { type: 'string', enum: PASS_STATUSES },
      statusNote: { type: 'string', description: 'e.g. "Delayed 40 min — inbound aircraft".' },
      confirmation: { type: 'string', description: 'Booking code (record locator).' },
      fareClass: { type: 'string' },
      baggage: { type: 'string', description: 'e.g. "1 checked + carry-on".' },
      durationMin: { type: 'number' },
      aircraft: { type: 'string' },
      notes: { type: 'array', items: { type: 'string' }, description: 'Things worth knowing that the user or a source said. No guesses about walking times.' },
      accent: { type: 'string', description: 'Airline brand color hex, e.g. "#1414D2".' }
    },
    required: ['airline', 'flightNumber', 'from', 'to']
  },
  execute: async (args) => {
    const from = coerceEndpoint(args?.from);
    const to = coerceEndpoint(args?.to);
    const airline = str(args?.airline, 60);
    const flightNumber = str(args?.flightNumber, 16);
    if (!from || !to || !airline || !flightNumber) {
      return { content: 'A boarding pass needs airline, flightNumber and from/to airport codes.' };
    }
    const accent = typeof args?.accent === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(args.accent) ? args.accent : undefined;
    const data: BoardingPassArtifact = {
      airline,
      flightNumber,
      from,
      to,
      gate: str(args?.gate, 12),
      seat: str(args?.seat, 8),
      boardingGroup: str(args?.boardingGroup, 12),
      boardingTime: str(args?.boardingTime, 20),
      passenger: str(args?.passenger, 80),
      status: PASS_STATUSES.includes(args?.status as BoardingPassStatus) ? (args?.status as BoardingPassStatus) : undefined,
      statusNote: str(args?.statusNote, 140),
      confirmation: str(args?.confirmation, 20),
      fareClass: str(args?.fareClass, 40),
      baggage: str(args?.baggage, 80),
      durationMin: num(args?.durationMin),
      aircraft: str(args?.aircraft, 60),
      notes: strList(args?.notes, 6, 160),
      accent
    };
    return {
      content: `Rendered the boarding pass for ${airline} ${flightNumber}, ${from.code} → ${to.code}${data.status ? ` (${data.status})` : ''}. The card shows it large and opens full screen for the gate. The user can add a picture of the airline\'s own pass on the card; it stays in their browser, so do not ask for it here. One line of prose is enough.`,
      artifacts: [{ type: 'boarding_pass', data }]
    };
  }
};

// ----------------------------------------------------------------- world clocks ---

const validTz = (tz: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const pair = (workStart?: number, workEnd?: number) => (workStart !== undefined && workEnd !== undefined ? { workStart, workEnd } : {});

/** What the card shows, in words for the answer: worked out from the zone rules, so nobody adds hours in their head. */
const clocksSaid = (zones: WorldClockZone[], now: number, minutes: number, meet?: string): string => {
  const say = { clock: (stamp: string) => stamp.slice(11, 16), day: (day: string, today: string) => (day === today ? 'today' : day) };
  const everywhere = (ms: number) => zones.map((z) => `${stampAt(ms, z.tz)!.replace('T', ' ')} ${inPlace(z.label)}`).join(', ');
  const lines = [`Now: ${everywhere(now)}.`];
  if (zones.length > 1) {
    lines.push(awakeWords(zones, now, say));
    const starts = bestStarts(zones, now, 7, minutes).slice(0, 3).sort((a, b) => a.at - b.at);
    lines.push(`Best starts for ${minutes} minutes: ${starts.map((s) => `${everywhere(s.at)}${s.worst === 'asleep' ? ' (night for someone)' : ''}`).join('; ')}.`);
  }
  if (meet) lines.push(`The time asked about: ${everywhere(Date.parse(meet))}.`);
  lines.push(...changeWords(zones, now, 60, (ms, tz) => thereAt(ms, tz).day).map((c) => c.words));
  lines.push('Working hours are taken as 9 to 17 on weekdays and waking hours as 8 to 22 unless given. The card shows all of this: one or two lines are enough.');
  return lines.join('\n');
};

export const worldClocksTool: ChatTool = {
  name: 'render_world_clocks',
  description:
    'Show live clocks for 1 to 8 places on one scale of hours: who is awake or at work now, the hours that suit everyone, a meeting time to slide along the day, the fairest starts of the week and the clock changes ahead. Use for time-zone questions between places, for finding a time for a call or meeting, or for home against a destination. The first zone is the one times are said in: put the user\'s own place first when it is one of them. Pass IANA zone ids (e.g. "Asia/Kolkata"). The answer lists the shared hours and best starts it worked out: use those, do not work them out yourself.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      zones: {
        type: 'array',
        description: '1 to 8 zones. label = the place name; tz = IANA zone id.',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string', description: 'The place, e.g. "Washington DC".' },
            tz: { type: 'string', description: 'IANA zone, e.g. "America/New_York".' },
            wakeStart: { type: 'number', description: 'Waking hours start (default 8).' },
            wakeEnd: { type: 'number', description: 'Waking hours end (default 22).' },
            workStart: { type: 'number', description: 'Working hours start, only when the user said so (default 9).' },
            workEnd: { type: 'number', description: 'Working hours end, only when the user said so (default 17).' }
          },
          required: ['label', 'tz']
        }
      },
      meetingAt: { type: 'string', description: 'A meeting time the user named, ISO with its offset, e.g. "2026-05-14T15:00:00+01:00". The card opens on it.' },
      meetingMinutes: { type: 'number', description: 'How long the call or meeting takes, 15 to 480.' }
    },
    required: ['zones']
  },
  execute: async (args) => {
    const zones: WorldClockZone[] = (Array.isArray(args?.zones) ? args.zones : [])
      .flatMap((z): WorldClockZone[] => {
        if (!z || typeof z !== 'object') return [];
        const r = z as Record<string, unknown>;
        const label = str(r.label, 60);
        const tz = str(r.tz, 60);
        if (!label || !tz || !validTz(tz)) return [];
        const hour = (v: unknown) => {
          const n = num(v);
          return n !== undefined && n >= 0 && n <= 24 ? Math.round(n) : undefined;
        };
        return [{ label, tz, wakeStart: hour(r.wakeStart), wakeEnd: hour(r.wakeEnd), ...pair(hour(r.workStart), hour(r.workEnd)) }];
      })
      .slice(0, 8);
    if (!zones.length) return { content: 'No usable time zones were provided (each needs a label and a valid IANA tz).' };
    const now = Date.now();
    const at = Date.parse(str(args?.meetingAt, 40) ?? '');
    const minutes = num(args?.meetingMinutes);
    const long = minutes !== undefined && minutes >= 15 && minutes <= 480 ? Math.round(minutes) : undefined;
    const meet = { ...(Number.isFinite(at) && at > now && at < now + 400 * 24 * HOUR ? { at: new Date(at).toISOString() } : {}), ...(long ? { minutes: long } : {}) };
    const data: WorldClocksArtifact = { title: str(args?.title, 80), zones, ...(meet.at || meet.minutes ? { meet } : {}) };
    return {
      content: clocksSaid(zones, now, long ?? 60, meet.at),
      artifacts: [{ type: 'world_clocks', data }]
    };
  }
};

// ----------------------------------------------------------------- packing list ---

export const packingListTool: ChatTool = {
  name: 'render_packing_list',
  description:
    "Render an interactive PACKING LIST the user can check off (progress persists on their device). Generate the items yourself from the trip's destination weather, length and activities — group them (Clothing / Documents / Tech / Toiletries / Extras) and keep items short. Use after planning a trip, when the user asks what to pack, or alongside a forecast. Include a context line summarizing what informed the list.",
  parameters: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'Stable id for saved progress; omit to auto-generate.' },
      title: { type: 'string', description: 'e.g. "Packing — 5 days in Tokyo".' },
      destination: { type: 'string' },
      context: { type: 'string', description: 'What informed the list, e.g. "5 days · highs 31°C · rain likely".' },
      groups: {
        type: 'array',
        description: 'Grouped items (2–6 groups, short item names).',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'e.g. "Clothing".' },
            items: { type: 'array', items: { type: 'string' } }
          },
          required: ['items']
        }
      },
      tips: { type: 'array', items: { type: 'string' } }
    },
    required: ['title', 'groups']
  },
  execute: async (args) => {
    const title = str(args?.title, 120);
    const groups: PackingGroup[] = (Array.isArray(args?.groups) ? args.groups : [])
      .flatMap((g): PackingGroup[] => {
        if (!g || typeof g !== 'object') return [];
        const r = g as Record<string, unknown>;
        const items = strList(r.items, 24, 80);
        return items.length ? [{ name: str(r.name, 40), items }] : [];
      })
      .slice(0, 8);
    if (!title || !groups.length) return { content: 'A packing list needs a title and at least one group with items.' };
    const data: PackingListArtifact = {
      id: str(args?.id, 60) ?? slugId(title),
      title,
      destination: str(args?.destination, 80),
      context: str(args?.context, 160),
      groups,
      tips: strList(args?.tips, 6, 160)
    };
    const total = groups.reduce((s, g) => s + g.items.length, 0);
    return {
      content: `Rendered the packing list "${title}" (${total} items in ${groups.length} groups). It is interactive — check-offs persist on the user's device. Keep prose to one line.`,
      artifacts: [{ type: 'packing_list', data }]
    };
  }
};

// --------------------------------------------------------------- trip countdown ---

export const tripCountdownTool: ChatTool = {
  name: 'render_trip_countdown',
  description:
    'Show how long it is until a trip and what is left to do before it: a line to the day with the things that are due on it, a list to tick off, the forecast for the days of the trip once it reaches them (attached here, with what is usual there in that week before that) and the time difference. Use when the user has a trip with a known start date ("Bali on July 3rd"), after building an itinerary, or when they ask "how long until my trip". Put into the checklist what this trip really needs from what the user said or what you looked up, each with the day it has to be done by when that is known.',
  parameters: {
    type: 'object',
    properties: {
      destination: { type: 'string', description: 'e.g. "Bali, Indonesia".' },
      startDate: { type: 'string', description: 'ISO date or datetime the trip starts, e.g. "2026-07-03" or "2026-07-03T10:45".' },
      endDate: { type: 'string', description: 'ISO date the trip ends.' },
      title: { type: 'string', description: 'Optional, e.g. "Honeymoon".' },
      checklist: {
        type: 'array',
        description: 'What has to be done before the trip. Mark as done only what the user said is done.',
        items: {
          type: 'object',
          properties: {
            text: { type: 'string', description: 'Short, starting with a verb: "Book the train to Kyoto".' },
            done: { type: 'boolean' },
            by: { type: 'string', description: 'ISO date it has to be done by, only when it is known.' },
            url: { type: 'string', description: 'The https page where it is done, only one you have seen in a tool result.' }
          },
          required: ['text']
        }
      }
    },
    required: ['destination', 'startDate']
  },
  execute: async (args, signal) => {
    const destination = str(args?.destination, 100);
    const startDate = str(args?.startDate, 32);
    if (!destination || !startDate || !dayPart(startDate)) {
      return { content: 'A trip countdown needs a destination and a valid ISO startDate.' };
    }
    const checklist = (Array.isArray(args?.checklist) ? args.checklist : [])
      .flatMap((c) => {
        if (!c || typeof c !== 'object') return [];
        const r = c as Record<string, unknown>;
        const text = str(r.text, 120);
        const by = dayPart(str(r.by, 32));
        const url = str(r.url, 500);
        return text ? [{ text, done: r.done === true, ...(by ? { by } : {}), ...(url && /^https:\/\/[^\s]+$/.test(url) ? { link: { url } } : {}) }] : [];
      })
      .slice(0, 20);
    const data: TripCountdownArtifact = {
      destination,
      startDate,
      endDate: str(args?.endDate, 32),
      title: str(args?.title, 80),
      checklist: checklist.length ? checklist : undefined
    };
    // The weather there, if it can be had: the card works without it. A trip the forecast does not reach yet gets what is
    // usual in that week instead.
    let today = new Date().toISOString().slice(0, 10);
    const said: string[] = [];
    try {
      const { weather: wx } = await getWeatherDetailed(destination, signal);
      if (wx.tz) {
        data.tz = wx.tz;
        today = stampAt(Date.now(), wx.tz)?.slice(0, 10) ?? today;
      }
      if (wx.coords) data.coords = wx.coords;
      const daily = (wx.daily ?? []).slice(0, 14);
      data.weather = { description: wx.current?.description, tempC: wx.current?.tempC, daily, ...(wx.source ? { source: wx.source } : {}), ...(wx.readAt ? { readAt: wx.readAt } : {}) };
      const trip = tripDays(data, today);
      const reached = trip ? tripForecast(daily, trip, today) : [];
      if (reached.length) said.push(`Forecast for the trip: ${reached.map((d) => `${d.date} ${d.description}, ${Math.round(d.minC)} to ${Math.round(d.maxC)}°C`).join('; ')}.`);
      else if (trip?.phase === 'before') {
        const usual = wx.coords ? await usualAt({ ...wx.coords, name: wx.location, ...(wx.elevationM !== undefined ? { elevationM: wx.elevationM } : {}) }, trip.start).catch(() => null) : null;
        if (usual) data.weather.usual = usual;
        said.push(usual ? `The forecast does not reach the trip yet. Usual there in that week (${usual.years}, ${usual.source.name}): highs of ${Math.round(usual.highC.low)} to ${Math.round(usual.highC.high)}°C, rain on ${Math.round(usual.wet * 100)}% of days.` : 'The forecast does not reach the trip yet: do not describe the weather for it.');
      }
    } catch {
      said.push('The weather there could not be read.');
    }
    const days = daysBetween(today, dayPart(startDate) ?? today);
    const left = checklist.filter((c) => !c.done).length;
    return {
      content: [`${destination}: ${days > 0 ? `${days} day${days === 1 ? '' : 's'} to go` : days === 0 ? 'it starts today' : `it started ${-days} day${days === -1 ? '' : 's'} ago`}.${checklist.length ? ` ${left} of ${checklist.length} things left to do.` : ''}`, ...said, 'The card shows all of this and the user can tick things off: one line is enough.'].join('\n'),
      artifacts: [{ type: 'trip_countdown', data }]
    };
  }
};

// ---------------------------------------------------------------- flight status ---
// Live via aviationstack when AVIATIONSTACK_API_KEY is set to a key that works over HTTPS (a paid
// plan). The request is never retried over plain HTTP: the key travels in the query string, so a free
// key (HTTP-only) counts as no key. Without live data the card carries the flight number only — no
// times, gates, terminals or delays, not even ones the model remembers — and a link to check it on the
// web. See docs/DATA_CONNECTORS.md.

const FLIGHT_PHASES: FlightPhase[] = ['scheduled', 'active', 'landed', 'cancelled', 'diverted', 'unknown'];

const MIN = 60_000;
type RawEnd = Record<string, unknown>;
type StampKey = 'scheduled' | 'estimated' | 'actual';

/**
 * aviationstack writes an airport's own clock and puts "+00:00" behind it. That is not stated in its documentation, so it is
 * checked for each flight: read both ways, the reading that gives the flight a possible length and no departure in the future wins.
 */
export const clocksAreLocal = (dep: RawEnd, arr: RawEnd, km: number | undefined, now = Date.now()): boolean => {
  const read = (end: RawEnd, key: string, local: boolean): number => {
    const raw = str(end[key], 40);
    if (!raw) return NaN;
    return local ? (momentOf(raw.slice(0, 16), str(end.timezone, 60)) ?? NaN) : Date.parse(raw);
  };
  const wrongBy = (local: boolean): number => {
    const minutes = (read(arr, 'scheduled', local) - read(dep, 'scheduled', local)) / MIN;
    // Gate to gate: about 13.5 km a minute, and half an hour on the ground and climbing.
    const length = km !== undefined && Number.isFinite(minutes) ? Math.abs(minutes - (km / 13.5 + 30)) : 0;
    return length + (read(dep, 'actual', local) > now + 10 * MIN ? 10_000 : 0);
  };
  return wrongBy(true) <= wrongBy(false);
};

/** 0–100 along the route from departure/arrival times (best-effort). */
const progressFromTimes = (dep?: FlightEndpointStatus, arr?: FlightEndpointStatus): number | undefined => {
  const start = new Date(dep?.actual ?? dep?.estimated ?? dep?.scheduled ?? '').getTime();
  const end = new Date(arr?.estimated ?? arr?.scheduled ?? '').getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return undefined;
  return Math.round(Math.max(0, Math.min(1, (Date.now() - start) / (end - start))) * 100);
};

interface AvsFlight {
  flight_status?: string;
  airline?: { name?: string };
  flight?: { iata?: string };
  departure?: Record<string, unknown>;
  arrival?: Record<string, unknown>;
  aircraft?: Record<string, unknown> | null;
  live?: { altitude?: number; speed_horizontal?: number; is_ground?: boolean; latitude?: number; longitude?: number; updated?: string } | null;
}

const avsEndpoint = (raw: RawEnd | undefined, local: boolean): FlightEndpointStatus | null => {
  if (!raw) return null;
  const code = str(raw.iata, 5)?.toUpperCase();
  if (!code) return null;
  const known = airportByCode(code);
  const tz = str(raw.timezone, 60);
  const zone = tz && knownZone(tz) ? tz : undefined;
  const when = (key: StampKey): string | undefined => {
    const stamp = str(raw[key], 40);
    if (!stamp || !zone) return stamp;
    const ms = local ? momentOf(stamp.slice(0, 16), zone) : Date.parse(stamp);
    return ms === null || !Number.isFinite(ms) ? undefined : new Date(ms).toISOString();
  };
  const name = str(raw.airport, 80);
  const delay = num(raw.delay);
  return {
    code,
    city: known?.city || name,
    ...(known?.city && name && name !== known.city ? { airport: name } : {}),
    scheduled: when('scheduled'),
    estimated: when('estimated'),
    actual: when('actual'),
    terminal: str(raw.terminal, 12),
    gate: str(raw.gate, 12),
    ...(zone ? { tz: zone } : {}),
    ...(str(raw.baggage, 12) ? { belt: str(raw.baggage, 12) } : {}),
    ...(delay !== undefined ? { delayMin: delay } : {}),
    ...(known ? { lat: known.lat, lng: known.lng } : {})
  };
};

/** Where it reported itself, when it is in the air and that is a place on earth. */
const reported = (live: AvsFlight['live']): FlightStatusArtifact['position'] => {
  const lat = num(live?.latitude);
  const lng = num(live?.longitude);
  if (!live || live.is_ground || lat === undefined || lng === undefined || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return undefined;
  const at = str(live.updated, 40);
  return { lat, lng, ...(at && Number.isFinite(Date.parse(at)) ? { at: new Date(Date.parse(at)).toISOString() } : {}) };
};

const placeOf = (p: FlightEndpointStatus): { lat: number; lng: number } | null => (p.lat !== undefined && p.lng !== undefined ? { lat: p.lat, lng: p.lng } : null);

/** One end of the flight for the answer, on the airport's own clock. */
const endSaid = (verb: string, p: FlightEndpointStatus): string => {
  const clock = (iso?: string): string | null => (iso && p.tz ? (stampAt(Date.parse(iso), p.tz)?.replace('T', ' ') ?? null) : null);
  const planned = clock(p.scheduled);
  const now = clock(p.actual ?? p.estimated);
  const best = now ?? planned;
  return `${verb} ${p.city ?? p.code} (${p.code})${best ? ` ${best} local time${planned && now && planned !== now ? `, planned ${planned}` : ''}` : ''}${p.terminal ? `, terminal ${p.terminal}` : ''}${p.gate ? `, gate ${p.gate}` : ''}${p.belt ? `, baggage belt ${p.belt}` : ''}.`;
};

/**
 * Why aviationstack gave no live record. `https_refused`: the key's plan has no HTTPS (it counts as no
 * key); `busy`: our call budget or the plan's usage/rate limit is spent; `unavailable`: no usable answer
 * (network, deadline, server error, a reply without a `data` list); `no_record`: it answered with an
 * empty list.
 */
type AvsMiss = 'https_refused' | 'busy' | 'unavailable' | 'no_record';
type AvsAnswer = { ok: true; flight: AvsFlight } | { ok: false; miss: AvsMiss };

const AVS_HTTPS_CODES = new Set(['https_access_restricted']);
const AVS_BUSY_CODES = new Set(['usage_limit_reached', 'rate_limit_reached']);

/** The HTTP status fetchJson names in its error ("<host> returned 403"), if any. */
const statusOf = (err: unknown): number | undefined => {
  const m = /\breturned (\d{3})\b/.exec(err instanceof Error ? err.message : '');
  return m ? Number(m[1]) : undefined;
};

/** One HTTPS request; never a plain-HTTP retry (the key is in the query string). */
const fetchAviationstack = async (flightIata: string, key: string, signal?: AbortSignal): Promise<AvsAnswer> => {
  const query = `access_key=${encodeURIComponent(key)}&flight_iata=${encodeURIComponent(flightIata)}`;
  let data: { data?: unknown; error?: { code?: unknown } } | null;
  try {
    data = await fetchJson<{ data?: unknown; error?: { code?: unknown } } | null>(`https://api.aviationstack.com/v1/flights?${query}`, { signal });
  } catch (err) {
    if (err instanceof ProviderBudgetError) return { ok: false, miss: 'busy' };
    const status = statusOf(err);
    if (status === 403) return { ok: false, miss: 'https_refused' };
    if (status === 429) return { ok: false, miss: 'busy' };
    return { ok: false, miss: 'unavailable' };
  }
  // aviationstack can also answer 200 with an error body instead of a `data` list.
  const code = data && typeof data === 'object' && data.error && typeof data.error.code === 'string' ? data.error.code : undefined;
  if (code && AVS_HTTPS_CODES.has(code)) return { ok: false, miss: 'https_refused' };
  if (code && AVS_BUSY_CODES.has(code)) return { ok: false, miss: 'busy' };
  if (!data || typeof data !== 'object' || !Array.isArray(data.data)) return { ok: false, miss: 'unavailable' };
  const flight = data.data[0];
  return flight && typeof flight === 'object' ? { ok: true, flight: flight as AvsFlight } : { ok: false, miss: 'no_record' };
};

const NO_TIMES = 'Do not state times, gates or delays.';
const FLIGHT_UNAVAILABLE = `Live status needs a data source. ${NO_TIMES}`;
const FLIGHT_CARD_NOTE = 'The card shows the flight number and a link to check it on the web.';

/** The card without live data: the flight number and airline, nothing that reads like a schedule. */
const unavailableFlight = (flightNumber: string, airline: string | undefined, reason?: FlightUnavailableReason): FlightStatusArtifact => ({
  flightNumber,
  ...(airline ? { airline } : {}),
  live: false,
  unavailable: true,
  ...(reason && reason !== 'no_source' ? { unavailableReason: reason } : {})
});

type FlightNotice = { level: 'info' | 'warn'; message: string; fix?: string };

/** What the model is told, what the card says and what the notice says, for each way there is no live record. */
const flightMiss = (flightNumber: string, miss: AvsMiss | 'no_key'): { content: string; reason: FlightUnavailableReason; notice: FlightNotice } => {
  switch (miss) {
    case 'no_key':
      return {
        content: FLIGHT_UNAVAILABLE,
        reason: 'no_source',
        notice: {
          level: 'info',
          message: 'Live flight status needs a data source.',
          fix: 'Set AVIATIONSTACK_API_KEY to an aviationstack key that works over HTTPS (a paid plan)'
        }
      };
    case 'https_refused':
      return {
        content: FLIGHT_UNAVAILABLE,
        reason: 'no_source',
        notice: {
          level: 'warn',
          message: 'aviationstack refused HTTPS for this key. A free key works only over plain HTTP, which is never used.',
          fix: 'Use an aviationstack plan with HTTPS for AVIATIONSTACK_API_KEY'
        }
      };
    case 'busy':
      return {
        content: `The live flight data source is busy right now. ${NO_TIMES} Suggest checking again later.`,
        reason: 'busy',
        notice: {
          level: 'warn',
          message: 'Live flight status is busy: the aviationstack call budget or the plan limit is used up for now.',
          fix: 'Raise the aviationstack entry in PROVIDER_BUDGETS to match the plan, or wait for the limit to reset'
        }
      };
    case 'unavailable':
      return {
        content: `The live flight data source did not answer. ${NO_TIMES}`,
        reason: 'no_answer',
        notice: { level: 'warn', message: 'aviationstack did not answer with flight data.' }
      };
    case 'no_record':
      return {
        content: `The live flight data source has no record for ${flightNumber} right now. ${NO_TIMES}`,
        reason: 'no_record',
        notice: { level: 'info', message: `aviationstack has no live record for ${flightNumber} right now.` }
      };
  }
};

export const flightStatusTool: ChatTool = {
  name: 'get_flight_status',
  description:
    'Track a FLIGHT by its IATA flight number (e.g. "UA2402"). With a configured live flight data source it returns the live status (scheduled, in the air, landed, cancelled), the planned and expected times at both airports, terminal, gate, baggage belt and where the plane is; the card also works out whether a connection still fits and when to leave for the airport. Without live data (no source, or the source is busy, did not answer or has no record) the card shows only the flight number and a link to check it on the web: then tell the user the reason this tool gives, and do not state times, gates or delays — not even ones you remember.',
  parameters: {
    type: 'object',
    properties: {
      flightNumber: { type: 'string', description: 'IATA flight number, e.g. "UA2402".' },
      airline: { type: 'string', description: 'Airline name, e.g. "United" (optional).' }
    },
    required: ['flightNumber']
  },
  execute: async (args, signal) => {
    const flightNumber = str(args?.flightNumber, 10)?.toUpperCase().replace(/\s+/g, '');
    if (!flightNumber) return { content: 'A flight number is required, e.g. "UA2402".' };
    const airline = str(args?.airline, 60);
    const key = envKey('AVIATIONSTACK_API_KEY');
    const answer = key ? await fetchAviationstack(flightNumber, key, signal) : undefined;
    const flight = answer?.ok ? answer.flight : null;
    const a = airportByCode(str(flight?.departure?.iata, 5) ?? '');
    const b = airportByCode(str(flight?.arrival?.iata, 5) ?? '');
    const km = a && b ? Math.round(kmBetween(a, b)) : undefined;
    const local = clocksAreLocal(flight?.departure ?? {}, flight?.arrival ?? {}, km);
    const dep = avsEndpoint(flight?.departure, local);
    const arr = avsEndpoint(flight?.arrival, local);
    if (flight && dep && arr) {
      const status = FLIGHT_PHASES.includes(flight.flight_status as FlightPhase) ? (flight.flight_status as FlightPhase) : 'unknown';
      const delayMin = num(flight.departure?.delay);
      const position = status === 'active' ? reported(flight.live) : undefined;
      const from = placeOf(dep);
      const to = placeOf(arr);
      const leftKm = position && to ? Math.round(kmBetween(position, to)) : undefined;
      const flownKm = position && from ? Math.round(kmBetween(from, position)) : undefined;
      const byPosition = leftKm !== undefined && flownKm !== undefined && leftKm + flownKm > 0 ? Math.round((flownKm / (leftKm + flownKm)) * 100) : undefined;
      const byTimes = status === 'active' ? progressFromTimes(dep, arr) : undefined;
      const plane = [str(flight.aircraft?.iata, 8), str(flight.aircraft?.registration, 12)].filter(Boolean).join(', ');
      const asOf = new Date().toISOString();
      const data: FlightStatusArtifact = {
        airline: str(flight.airline?.name, 60) ?? airline,
        flightNumber,
        status,
        departure: dep,
        arrival: arr,
        progressPct: status === 'landed' ? 100 : status === 'active' ? (byPosition ?? byTimes) : status === 'scheduled' ? 0 : undefined,
        ...(status === 'active' && (byPosition ?? byTimes) !== undefined ? { progressFrom: byPosition !== undefined ? ('position' as const) : ('times' as const) } : {}),
        ...(position ? { position } : {}),
        ...(km ? { distanceKm: km } : {}),
        ...(leftKm !== undefined ? { leftKm } : {}),
        ...(plane ? { aircraft: plane } : {}),
        altitudeM: num(flight.live?.altitude),
        speedKmh: num(flight.live?.speed_horizontal),
        delayMin,
        live: true,
        asOf,
        source: { name: 'aviationstack', url: 'https://aviationstack.com/', at: asOf }
      };
      return {
        content: [
          `Live flight status for ${flightNumber}: ${status}${delayMin ? `, departure delayed ${delayMin} min` : ''}.`,
          endSaid(dep.actual ? 'Left' : 'Leaves', dep),
          endSaid(arr.actual || status === 'landed' ? 'Landed in' : 'Lands in', arr),
          ...(leftKm !== undefined ? [`About ${leftKm} km to go from its reported position.`] : []),
          'The card shows all of this, works out a connection and when to leave for the airport, and tells the user what is not known: one short line is enough.'
        ].join('\n'),
        artifacts: [{ type: 'flight_status', data }]
      };
    }
    // A record without both airports cannot draw a route: it is no live record either.
    const miss = flightMiss(flightNumber, !answer ? 'no_key' : 'miss' in answer ? answer.miss : 'no_record');
    return {
      content: `${miss.content} ${FLIGHT_CARD_NOTE}`,
      artifacts: [{ type: 'flight_status', data: unavailableFlight(flightNumber, airline, miss.reason) }],
      notice: miss.notice
    };
  }
};

// ------------------------------------------------------------------ trip budget ---

export const tripBudgetTool: ChatTool = {
  name: 'render_trip_budget',
  description:
    'Show a TRIP BUDGET against its days: what each day left may cost, spent and planned by kind, spending by day, where it ends at this pace, both currencies, and a place to add an expense. Use when the user shares trip spending, asks "am I on budget" or tells you about an expense. Put in ONLY amounts the user gave; list single expenses with their day when they told you. Never estimate what they spent.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      currency: { type: 'string' },
      total: { type: 'number', description: 'Total trip budget.' },
      spent: { type: 'number', description: 'Spent so far, in all. Leave out to add up `expenses`.' },
      startDate: { type: 'string', description: 'ISO trip start (enables the pace verdict).' },
      endDate: { type: 'string', description: 'ISO trip end.' },
      categories: {
        type: 'array',
        items: {
          type: 'object',
          properties: { label: { type: 'string' }, spent: { type: 'number' }, budget: { type: 'number', description: 'Only when the user set one for this kind.' } },
          required: ['label', 'spent']
        }
      },
      expenses: {
        type: 'array',
        description: 'Single expenses the user named, in `currency`.',
        items: {
          type: 'object',
          properties: { label: { type: 'string' }, amount: { type: 'number' }, date: { type: 'string', description: 'YYYY-MM-DD' }, kind: { type: 'string', description: 'One of the category labels.' } },
          required: ['label', 'amount']
        }
      },
      otherCurrency: { type: 'string', description: 'ISO code of the second currency: the money used there, or the one at home. The rate is looked up.' },
      notCounted: { type: 'array', items: { type: 'string' }, description: 'What the user said is not in these numbers, e.g. "flights".' }
    },
    required: ['total']
  },
  execute: async (args, signal) => {
    const total = num(args?.total);
    const expenses: BudgetExpense[] = (Array.isArray(args?.expenses) ? args.expenses : [])
      .flatMap((e): BudgetExpense[] => {
        const r = (e && typeof e === 'object' ? e : {}) as Record<string, unknown>;
        const label = str(r.label, 80);
        const amount = num(r.amount);
        const date = str(r.date, 24)?.slice(0, 10);
        const kind = str(r.kind, 40);
        return label && amount !== undefined ? [{ label, amount, ...(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? { date } : {}), ...(kind ? { kind } : {}) }] : [];
      })
      .slice(0, 200);
    const spent = num(args?.spent) ?? (expenses.length ? Math.round(expenses.reduce((n, e) => n + e.amount, 0) * 100) / 100 : undefined);
    if (total === undefined || spent === undefined || total <= 0) {
      return { content: 'A trip budget needs a positive total and the amount spent so far.' };
    }
    const categories: BudgetCategory[] = (Array.isArray(args?.categories) ? args.categories : [])
      .flatMap((c): BudgetCategory[] => {
        if (!c || typeof c !== 'object') return [];
        const r = c as Record<string, unknown>;
        const label = str(r.label, 40);
        const catSpent = num(r.spent);
        if (!label || catSpent === undefined) return [];
        return [{ label, spent: catSpent, budget: num(r.budget) }];
      })
      .slice(0, 10);
    const notCounted = strList(args?.notCounted, 8, 60);
    const data: TripBudgetArtifact = {
      title: str(args?.title, 80),
      currency: str(args?.currency, 8),
      total,
      spent,
      startDate: str(args?.startDate, 24),
      endDate: str(args?.endDate, 24),
      categories: categories.length ? categories : undefined,
      expenses: expenses.length ? expenses : undefined,
      ...(notCounted.length ? { notCounted } : {})
    };
    const other = str(args?.otherCurrency, 8)?.toUpperCase();
    const base = (data.currency ?? 'USD').toUpperCase();
    let noRate = '';
    if (other && other !== base) {
      const fx = await latestRates(base, [other], signal).catch(() => null);
      const rate = fx?.rates[other];
      if (fx && rate) data.other = { currency: other, rate, date: fx.dates[other], source: { name: fx.sources[other].title, url: fx.sources[other].url } };
      else noRate = ` No published rate for ${base} to ${other} could be read, so the card shows ${base} only; say so if the user asked for both.`;
    }
    return {
      content: `The trip budget card is shown: ${spent.toFixed(0)} of ${total.toFixed(0)} ${base} spent (${Math.round((spent / total) * 100)}%). It works out what a day may cost and where the trip ends at this pace, and the user can add an expense on it (that stays in their browser). One line of prose is enough.${data.other ? ` 1 ${base} = ${data.other.rate} ${other}, published ${data.other.date ?? 'lately'}.` : ''}${noRate}`,
      artifacts: [{ type: 'trip_budget', data }],
      ...(data.other ? { citations: [{ url: data.other.source.url, title: data.other.source.name }] } : {})
    };
  }
};

// --------------------------------------------------------------- local cheat-sheet ---

/** The official page to find the number on, when neither the checked list nor the public source has one. */
const officialHelp = async (code: string): Promise<LocalCheatsheetArtifact['official'] | null> => {
  const advice = await ukAdvice({ code, name: countryName(code) });
  const part = advice?.parts.find((p) => /help/i.test(`${p.slug} ${p.title}`));
  return advice ? { title: `${advice.title} on GOV.UK`, url: part?.url ?? advice.url } : null;
};

export const cheatsheetTool: ChatTool = {
  name: 'render_cheatsheet',
  description:
    "Show what to know at a destination: phrases that can be shown large to someone and spoken aloud, emergency numbers to tap, plugs and mains, tipping, cash and card, tap water, scams and customs. The emergency numbers are looked up for you: the card shows a checked number or none, so never give one yourself. Plugs and mains are looked up too; give yours only as a fallback and never guess them (use web_search if unsure). Write 6 to 12 useful phrases yourself, in the local script, polite form. Use before or during a trip or when the user asks 'what should I know about X'.",
  parameters: {
    type: 'object',
    properties: {
      destination: { type: 'string', description: 'A city or a country. Add the country to a city: "Porto, Portugal".' },
      countryCode: { type: 'string', description: 'ISO 3166-1 alpha-2 of the destination, e.g. "PT".' },
      homeCountry: { type: 'string', description: 'Where the user comes from, ONLY if they said so: the card then says whether their plugs fit.' },
      language: { type: 'string' },
      languageCode: { type: 'string', description: 'BCP 47 of the phrases, e.g. "pt-PT", "ja".' },
      currency: { type: 'string' },
      tipping: { type: 'string', description: 'e.g. "Not expected; round up taxis".' },
      plug: { type: 'string', description: 'e.g. "Type A / B".' },
      voltage: { type: 'string', description: 'e.g. "100V · 50/60Hz".' },
      cashNorm: { type: 'string', description: 'e.g. "Cash-heavy; many izakaya card-free".' },
      tapWater: { type: 'string', description: '"Safe to drink" or "Stick to bottled".' },
      phrases: {
        type: 'array',
        items: {
          type: 'object',
          properties: { local: { type: 'string' }, meaning: { type: 'string' }, say: { type: 'string', description: 'How to say it, for somebody who reads English.' }, topic: { type: 'string', description: 'One or two words, the same for phrases that belong together: "Eating", "Getting around", "Help".' } },
          required: ['local', 'meaning']
        }
      },
      warnings: { type: 'array', items: { type: 'string' }, description: 'Common scams / safety notes.' },
      etiquette: { type: 'array', items: { type: 'string' } }
    },
    required: ['destination']
  },
  execute: async (args) => {
    const destination = str(args?.destination, 80);
    if (!destination) return { content: 'A cheat-sheet needs a destination.' };
    const phrases: CheatsheetPhrase[] = (Array.isArray(args?.phrases) ? args.phrases : [])
      .flatMap((p): CheatsheetPhrase[] => {
        if (!p || typeof p !== 'object') return [];
        const r = p as Record<string, unknown>;
        const local = str(r.local, 80);
        const meaning = str(r.meaning, 80);
        const topic = str(r.topic, 24);
        return local && meaning ? [{ local, meaning, say: str(r.say, 80), ...(topic ? { topic } : {}) }] : [];
      })
      .slice(0, 24);
    const country = (words: unknown): string | null => {
      const text = str(words, 80);
      return text ? (countryFrom(text) ?? countryFrom(text.split(',').pop()!) ?? findCity(text)?.city.countryCode ?? null) : null;
    };
    const given = country(args?.countryCode) ?? country(destination);
    const code = given && (territoryIn(destination, given) ?? given);
    const homeCode = country(args?.homeCountry);
    const [there, home] = await Promise.all([code ? countryPractical(code) : null, homeCode && homeCode !== code ? countryPractical(homeCode) : null]);
    const calls = callNumbers(code ?? undefined, there?.emergency);
    const official = calls || !code ? null : await officialHelp(code);
    const languageCode = str(args?.languageCode, 16);
    const data: LocalCheatsheetArtifact = {
      destination,
      language: str(args?.language, 40),
      currency: str(args?.currency, 24),
      ...(code ? { countryCode: code } : {}),
      ...(official ? { official } : {}),
      tipping: str(args?.tipping, 120),
      ...(there?.plugs.length ? {} : { plug: str(args?.plug, 40) }),
      ...(there?.volts.length ? {} : { voltage: str(args?.voltage, 32) }),
      cashNorm: str(args?.cashNorm, 120),
      tapWater: str(args?.tapWater, 60),
      phrases: phrases.length ? phrases : undefined,
      warnings: strList(args?.warnings, 5, 160),
      etiquette: strList(args?.etiquette, 5, 160),
      ...(languageCode && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/i.test(languageCode) ? { languageCode } : {}),
      ...(there ? { sourced: { country: there.country, plugs: there.plugs, volts: there.volts, emergency: there.emergency, source: { name: 'Wikidata', url: there.url } } } : {}),
      ...(there && home ? { home: { country: home.country, plugs: home.plugs, volts: home.volts } } : {})
    };
    const basics = there
      ? `From Wikidata for ${there.country}, shown in place of anything you gave: plugs ${there.plugs.join(', ') || 'none listed'}; mains ${there.volts.join(', ') || 'none listed'}.`
      : 'No public source answered for plugs and mains, so the card marks yours as not checked. Say so if you name them.';
    const numbers = calls
      ? `Emergency numbers on the card, ${calls.from === 'checked' ? `checked against official pages on ${NUMBERS_CHECKED}` : `from Wikidata for ${there!.country}`}: ${callWords(calls.list)}.${calls.note ? ` ${calls.note}` : ''} Say these numbers and no others.`
      : `Nothing we trust gives an emergency number for ${destination}, so the card says "${LOCAL_NUMBER}"${official ? ` and links ${official.title}` : ''}. Name no number yourself.`;
    return {
      content: `The ${destination} card is shown with ${phrases.length} phrases, which the user can show large or have spoken. ${numbers} ${basics} One line of prose is enough.`,
      artifacts: [{ type: 'local_cheatsheet', data }],
      ...(there ? { citations: [{ url: there.url, title: `${there.country}: Wikidata (CC0)` }] } : {})
    };
  }
};

// ---------------------------------------------------------------- loyalty wallet ---

export const loyaltyWalletTool: ChatTool = {
  name: 'render_loyalty_wallet',
  description:
    "Show the user's LOYALTY PROGRAMS (airline, hotel, rail, shop): balances, how far the next tier is, what expires when, and what a point is worth for a booking given in points and in money. Use when the user shares program balances or asks how to use their points. Only figures the user gave or a tool returned: never a balance, a rule or a point value from memory. Member numbers: last 4 digits only.",
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      cards: {
        type: 'array',
        description: '1–6 programs.',
        items: {
          type: 'object',
          properties: {
            program: { type: 'string' },
            member: { type: 'string' },
            number: { type: 'string', description: 'Last 4 digits only.' },
            points: { type: 'number' },
            pointsLabel: { type: 'string', description: '"miles", "points", "nights".' },
            tier: { type: 'string' },
            tierProgress: {
              type: 'object',
              properties: { value: { type: 'number' }, max: { type: 'number' }, nextTier: { type: 'string' }, unit: { type: 'string', description: 'What counts for the tier, e.g. "nights", when it is not the points.' }, by: { type: 'string', description: 'YYYY-MM-DD, when the count starts again.' } },
              required: ['value', 'max']
            },
            expiry: { type: 'string', description: 'YYYY-MM-DD when points expire.' },
            expiring: { type: 'number', description: 'How many of them expire then, when it is not all.' },
            note: { type: 'string', description: 'One idea for these points, from figures in this chat.' }
          },
          required: ['program']
        }
      },
      offers: {
        type: 'array',
        description: 'Bookings with a price in points AND in money, as the user or a tool gave them. The card works out what a point is worth.',
        items: {
          type: 'object',
          properties: { label: { type: 'string' }, program: { type: 'string' }, points: { type: 'number' }, cash: { type: 'number' }, fees: { type: 'number', description: 'Still to pay in money with points.' }, currency: { type: 'string' } },
          required: ['label', 'program', 'points', 'cash', 'currency']
        }
      }
    },
    required: ['cards']
  },
  execute: async (args) => {
    const cards: LoyaltyCard[] = (Array.isArray(args?.cards) ? args.cards : [])
      .flatMap((c): LoyaltyCard[] => {
        if (!c || typeof c !== 'object') return [];
        const r = c as Record<string, unknown>;
        const program = str(r.program, 60);
        if (!program) return [];
        const progRaw = r.tierProgress as Record<string, unknown> | undefined;
        const progValue = num(progRaw?.value);
        const progMax = num(progRaw?.max);
        const number = str(r.number, 24);
        return [
          {
            program,
            member: str(r.member, 60),
            // Defense in depth: never carry more than the last 4 digits forward.
            number: number ? number.replace(/.(?=.{4})/g, '•') : undefined,
            points: num(r.points),
            pointsLabel: str(r.pointsLabel, 16),
            tier: str(r.tier, 32),
            tierProgress:
              progValue !== undefined && progMax !== undefined && progMax > 0
                ? { value: progValue, max: progMax, nextTier: str(progRaw?.nextTier, 32), ...(str(progRaw?.unit, 16) ? { unit: str(progRaw?.unit, 16) } : {}), ...(dayPart(str(progRaw?.by, 24)) ? { by: dayPart(str(progRaw?.by, 24))! } : {}) }
                : undefined,
            expiry: str(r.expiry, 24),
            expiring: num(r.expiring),
            note: str(r.note, 160)
          }
        ];
      })
      .slice(0, 6);
    if (!cards.length) return { content: 'No usable loyalty cards were provided (each needs a program name).' };
    const offers: PointsOffer[] = (Array.isArray(args?.offers) ? args.offers : [])
      .flatMap((o): PointsOffer[] => {
        const r = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
        const [label, program, currency] = [str(r.label, 80), str(r.program, 60), str(r.currency, 8)?.toUpperCase()];
        const [points, cash, fees] = [num(r.points), num(r.cash), num(r.fees)];
        return label && program && currency && points && points > 0 && cash !== undefined && cash > 0 ? [{ label, program, points, cash, currency, ...(fees !== undefined && fees >= 0 ? { fees } : {}) }] : [];
      })
      .slice(0, 12);
    const data: LoyaltyWalletArtifact = { title: str(args?.title, 80), cards, ...(offers.length ? { offers } : {}) };
    return {
      content: `The programs are shown (${cards.map((c) => c.program).join(', ')}) with balances, tiers and what expires.${offers.map((o) => ` ${o.label}: ${(((o.cash - (o.fees ?? 0)) / o.points) * 100).toFixed(2)} ${o.currency} cents a point.`).join('')} The user can work out what a point is worth on the card. Say your one best idea, if the figures support one.`,
      artifacts: [{ type: 'loyalty_wallet', data }]
    };
  }
};

export const TRAVEL_WIDGET_TOOLS: ChatTool[] = [
  boardingPassTool,
  worldClocksTool,
  packingListTool,
  tripCountdownTool,
  flightStatusTool,
  tripBudgetTool,
  cheatsheetTool,
  loyaltyWalletTool,
  planDayTool
];
