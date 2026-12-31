// plan_day: one day out in one place. The model hands over the stops; this looks up where they are, when they are open
// that day, how long it is from one to the next, the weather and pictures, and says what does not fit. A trip with
// nights, fares or stays is plan_trip.
//
// Sources: OpenStreetMap through Nominatim (places, hours) and OSRM (ways), ODbL; the forecast of weather.ts; public
// holidays of lib/travel/holidays.ts; pictures from Wikimedia Commons with the name of who took them. One place is one
// request and the map service allows one a second, so a day holds twelve stops and all of it shares one time limit.

import type { ItineraryArtifact, ItineraryStop, ItineraryStopKind, ItineraryTransport } from '../../../../apiTypes.js';
import { dayLine, readClock, type Clash } from '../../../../shared/trip/dayLine.js';
import { kmBetween } from '../../lib/airports.js';
import { orStopped } from '../../lib/cache.js';
import { searchOsm, type OsmPlace } from '../../lib/geo/osmSearch.js';
import { publicHolidays } from '../../lib/travel/holidays.js';
import { roadLines, roadTimes, type RoadMode, type RoadTime } from '../../lib/travel/osrm.js';
import { picturesFor } from '../../lib/travel/wikimediaPhotos.js';
import { countryFilterOf, countryName } from '../trip/place.js';
import { locate } from './geocode.js';
import { notAnswered, notFound } from './sourceAnswers.js';
import type { ChatTool } from './types.js';
import { getWeatherDetailed } from './weather.js';

export const MAX_STOPS = 12;
/** Further from the place than this, a found name is another one. */
const NEAR_KM = 80;
/** Longer on foot than this, the way by car is asked for too. */
const LONG_WALK_MIN = 30;
const LOOKUP_MS = 13_000;
const EXTRAS_MS = 4_000;

const KINDS: ItineraryStopKind[] = ['flight', 'transit', 'train', 'bus', 'car', 'ferry', 'walk', 'hotel', 'food', 'sight', 'activity', 'shopping', 'other'];
const MODES: NonNullable<ItineraryTransport['mode']>[] = ['flight', 'train', 'bus', 'car', 'ferry', 'walk', 'transit'];

const text = (v: unknown, max = 160): string | undefined => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : undefined);
const amount = (v: unknown, most: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= most ? v : undefined);
const clock = (v: unknown): string | undefined => {
  const min = readClock(text(v, 12));
  return min === null ? undefined : hhmm(min);
};
const hhmm = (min: number): string => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(Math.round(min) % 60).padStart(2, '0')}`;
const link = (v: unknown): string | undefined => {
  const url = text(v, 400);
  return url && /^https?:\/\//i.test(url) ? url : undefined;
};

/** What was asked for as a stop, with only what was said. Pure. */
export const askedStop = (raw: unknown): ItineraryStop | null => {
  const s = (raw ?? {}) as Record<string, unknown>;
  const name = text(s.name);
  if (!name) return null;
  const mode = MODES.find((m) => m === s.mode);
  const transport: ItineraryTransport = { mode, from: text(s.from), to: text(s.to), carrier: text(s.carrier), code: text(s.code, 20), depart: clock(s.depart), arrive: clock(s.arrive) };
  const moves = Boolean(transport.mode || transport.depart || (transport.from && transport.to));
  return clean({
    name,
    kind: KINDS.find((k) => k === s.kind),
    time: clock(s.time) ?? transport.depart,
    durationMin: amount(s.minutes, 1440) || undefined,
    booked: typeof s.booked === 'boolean' ? s.booked : undefined,
    cost: amount(s.cost, 1e9),
    address: text(s.address),
    notes: text(s.note, 300),
    url: link(s.url),
    transport: moves ? clean(transport) : undefined
  });
};
const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** The row of the map that is this stop: near the place, and not the town itself. Pure. */
export const bestRow = (rows: readonly OsmPlace[], place: { lat: number; lng: number }): OsmPlace | null => {
  const near = rows.filter((r) => Number.isFinite(Number(r.lat)) && r.lat !== undefined && kmBetween({ lat: Number(r.lat), lng: Number(r.lon) }, place) <= NEAR_KM);
  const thing = near.find((r) => !['city', 'town', 'municipality', 'country', 'state', 'region', 'province'].includes(r.addresstype ?? ''));
  return thing ?? null;
};

const span = (from: number, to: number): string => `${hhmm(from)} to ${to >= 1440 && to % 1440 === 0 ? '24:00' : hhmm(to)}`;
/** What does not fit, for the model. Pure. */
export const clashWords = (c: Clash): string => {
  switch (c.kind) {
    case 'late': return `they get there ${c.minutes} min late`;
    case 'tight': return `${c.minutes} min too little to get there${c.way ? ` (the way takes ${c.way} min)` : ''}`;
    case 'closed': return 'CLOSED that day';
    case 'opens': return `not open yet, it opens at ${hhmm(c.at)}`;
    case 'shuts': return `closes at ${hhmm(c.at)}, ${c.minutes} min before the visit ends`;
    case 'shut': return `already closed by then (it closes at ${hhmm(c.at)})`;
  }
};

const within = <T>(work: Promise<T>, ms: number, otherwise: T): Promise<T> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(otherwise), ms);
    work.then(resolve, () => resolve(otherwise)).finally(() => clearTimeout(timer));
  });

export const planDayTool: ChatTool = {
  name: 'plan_day',
  description:
    'One day out in one place, stop by stop: "plan my Saturday in Lisbon", "a day in Kyoto with these four places", "does this day work?". Give the stops in order with the times and lengths you suggest or they said. It looks up where each one is, its opening hours that day, the way from one to the next, the weather, the holiday and pictures, shows the day as a line of time, and returns what does not fit (closed, too tight), so call it again with the stops moved when something clashes. Use real, named places. For a trip with nights, fares or somewhere to stay use plan_trip.',
  parameters: {
    type: 'object',
    properties: {
      place: { type: 'string', description: 'The town and country the day is in, e.g. "Lisbon, Portugal".' },
      title: { type: 'string', description: 'A short name for the day.' },
      date: { type: 'string', description: 'YYYY-MM-DD, when it is known. Without it there are no opening hours and no weather.' },
      travelBy: { type: 'string', enum: ['walk', 'bike', 'drive', 'transit'], description: 'How they get about, when they said so. Walking otherwise.' },
      currency: { type: 'string', description: 'ISO 4217 code of the costs.' },
      stops: {
        type: 'array',
        description: `The stops in order, up to ${MAX_STOPS}.`,
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'The name of the place as a map has it: "Museu do Azulejo".' },
            kind: { type: 'string', enum: KINDS },
            time: { type: 'string', description: 'When they get there, HH:MM on a 24 hour clock.' },
            minutes: { type: 'number', description: 'How long they stay.' },
            booked: { type: 'boolean', description: 'true only when they said it is booked, false when it needs booking and is not. Leave out otherwise.' },
            cost: { type: 'number', description: 'Only a price they gave or a tool returned.' },
            note: { type: 'string', description: 'One short thing to know there.' },
            address: { type: 'string' },
            url: { type: 'string' },
            mode: { type: 'string', enum: MODES, description: 'Only for a ride with its own departure: a train, a boat, a flight.' },
            from: { type: 'string' },
            to: { type: 'string' },
            carrier: { type: 'string' },
            code: { type: 'string' },
            depart: { type: 'string', description: 'HH:MM' },
            arrive: { type: 'string', description: 'HH:MM' }
          },
          required: ['name']
        }
      }
    },
    required: ['place', 'stops']
  },
  execute: async (args, signal) => {
    const place = text(args?.place, 120);
    const stops = (Array.isArray(args?.stops) ? args.stops : []).flatMap((s) => askedStop(s) ?? []).slice(0, MAX_STOPS);
    if (!place || !stops.length) return { content: 'Say which town, and name at least one stop. Ask the user if they did not say.', failure: 'input' };
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(args?.date ?? '')) && !Number.isNaN(Date.parse(String(args.date))) ? String(args.date) : undefined;
    const travelBy = (['walk', 'bike', 'drive', 'transit'] as const).find((m) => m === args?.travelBy);
    const mode: RoadMode = travelBy === 'bike' || travelBy === 'drive' ? travelBy : 'walk';
    const currency = /^[A-Za-z]{3}$/.test(String(args?.currency ?? '')) ? String(args.currency).toUpperCase() : undefined;

    const ask = { source: 'The map service', title: `Find ${place}`, search: `${place} things to do` };
    const at = await locate(place, signal);
    if (at.status === 'down') return notAnswered(ask, new Error(at.reason), signal);
    if (at.status === 'none') return notFound(ask, `The map has no place called "${place}". Ask which town they mean.`);
    const { spot } = at;

    // Where the stops are, and at the same time what the day itself is like.
    const country = countryFilterOf(place) ?? undefined;
    const town = spot.label.split(',')[0];
    let unanswered = 0;
    const look = async (s: ItineraryStop): Promise<OsmPlace | null> => {
      if (s.transport) return null;
      try {
        return bestRow(await searchOsm(`${s.name}, ${town}`, { country, timeoutMs: LOOKUP_MS }), spot);
      } catch {
        unanswered += 1;
        return null;
      }
    };
    const [rows, forecast, holidays] = await orStopped(
      Promise.all([
        Promise.all(stops.map(look)),
        date ? within(getWeatherDetailed(place).catch(() => null), LOOKUP_MS, null) : null,
        date && spot.countryCode ? publicHolidays(spot.countryCode, [Number(date.slice(0, 4))]).catch(() => null) : null
      ]),
      signal
    );
    stops.forEach((s, i) => {
      const row = rows[i];
      if (!row) return;
      s.lat = Number(Number(row.lat).toFixed(5));
      s.lng = Number(Number(row.lon).toFixed(5));
      const { opening_hours: hours, website } = row.extratags ?? {};
      if (hours) s.hours = hours.slice(0, 300);
      if (!s.url && link(website)) s.url = link(website);
    });

    // The way from each stop to the next one, where both are known and no ride stands between them.
    const located = (s: ItineraryStop | undefined): s is ItineraryStop & { lat: number; lng: number } => s?.lat !== undefined && s.lng !== undefined;
    const legs = stops.flatMap((s, i) => (i > 0 && located(s) && located(stops[i - 1]) ? [{ s, from: stops[i - 1] as { lat: number; lng: number }, to: s as { lat: number; lng: number } }] : []));
    const wishes = stops.flatMap((s, i) => (located(s) && s.kind !== 'food' && s.kind !== 'shopping' ? [{ s, wish: { name: s.name, near: { name: town, country: countryName(spot.countryCode), lat: s.lat, lng: s.lng }, ...(rows[i]?.extratags?.wikidata ? { wikidata: rows[i]!.extratags!.wikidata } : {}) } }] : []));
    const pairs = legs.map((l): [typeof l.from, typeof l.to] => [l.from, l.to]);
    const none = legs.map((): null => null);
    const inRow = stops.filter(located);
    const [ways, lines, pictures] = await orStopped(
      Promise.all([
        within<(RoadTime | null)[]>(roadTimes(mode, pairs), EXTRAS_MS + 2_000, none),
        within<([number, number][] | null)[]>(roadLines(mode, inRow), EXTRAS_MS + 2_000, []),
        within(picturesFor(wishes.map((w) => w.wish)), EXTRAS_MS, wishes.map(() => null))
      ]),
      signal
    );
    legs.forEach((l, i) => {
      const way = ways[i];
      if (!way) return;
      const line = lines[inRow.indexOf(l.s as (typeof inRow)[number]) - 1];
      l.s.way = { mode, minutes: way.minutes, km: way.km, ...(line ? { line } : {}) };
    });
    wishes.forEach((w, i) => {
      if (pictures[i]) w.s.photo = pictures[i]!;
    });
    const long = legs.filter((l) => l.s.way?.mode === 'walk' && l.s.way.minutes > LONG_WALK_MIN);
    if (long.length) {
      const byCar = await orStopped(within<(RoadTime | null)[]>(roadTimes('drive', long.map((l) => [l.from, l.to])), EXTRAS_MS, long.map(() => null)), signal);
      long.forEach((l, i) => {
        if (byCar[i]) l.s.way!.drive = { minutes: byCar[i]!.minutes, km: byCar[i]!.km };
      });
    }

    const holiday = date ? holidays?.holidays.find((h) => h.from <= date && h.to >= date)?.name : undefined;
    const wx = forecast?.weather;
    const daily = wx?.daily.find((d) => d.date === date);
    const hourly = (wx?.hourly ?? []).filter((h) => date && h.time.startsWith(date)).map((h) => clean({ time: h.time, tempC: h.tempC, precipProb: h.precipProb }));
    const now = new Date().toISOString();
    const data: ItineraryArtifact = clean({
      title: text(args?.title, 80) ?? `A day in ${town}`,
      destination: spot.label,
      ...(date ? { startDate: date, endDate: date } : {}),
      currency,
      tz: spot.tz,
      travelBy,
      days: [clean({ date, holiday, stops })],
      weather: daily
        ? clean({
          daily: [clean({ date: daily.date, minC: daily.minC, maxC: daily.maxC, description: daily.description, precipProb: daily.precipProb, sunset: daily.sunset })],
          hourly: hourly.length ? hourly : undefined,
          source: wx?.source ? { ...wx.source, at: wx.readAt ?? wx.madeAt ?? now } : undefined
        })
        : undefined,
      source: { name: 'OpenStreetMap', url: 'https://www.openstreetmap.org/copyright', at: now }
    });

    const slots = dayLine(stops, { date, holiday: Boolean(holiday) });
    const lost = stops.filter((s, i) => !s.transport && !rows[i]).map((s) => s.name);
    const said = stops.map((s, i) => {
      const slot = slots[i];
      const hours = slot.open ? (slot.open.spans.length ? `open ${slot.open.spans.map((o) => span(o.from, o.to)).join(' and ')}` : 'closed') : s.hours ? `hours as published: ${s.hours}` : !s.transport && rows[i] ? 'hours not published' : '';
      const way = s.way ? `${s.way.minutes} min ${s.way.mode === 'walk' ? 'on foot' : s.way.mode === 'bike' ? 'by bike' : 'by car'} from the stop before${s.way.drive ? ` (${s.way.drive.minutes} by car)` : ''}` : '';
      return `${i + 1}. ${slot.at === null ? '' : `${slot.given ? '' : 'about '}${hhmm(slot.at)} `}${s.name}${[way, hours, ...slot.clashes.map((c) => `PROBLEM: ${clashWords(c)}`)].filter(Boolean).map((w) => `; ${w}`).join('')}`;
    });
    const clashes = slots.filter((s) => s.clashes.length).length;
    return {
      content: [
        `${data.title}, ${spot.label}${date ? `, ${date}` : ', no date'}${holiday ? `. It is a public holiday there (${holiday}), so hours can differ` : ''}.`,
        ...said,
        lost.length ? (unanswered ? `Not looked up, the map service is busy: ${lost.join(', ')}. Do not say they do not exist.` : `Not on the map under these names: ${lost.join(', ')}. Say so, or use the exact name.`) : '',
        daily ? `Weather: ${Math.round(daily.minC)} to ${Math.round(daily.maxC)} °C, ${daily.description.toLowerCase()}${daily.precipProb !== undefined ? `, rain ${daily.precipProb}%` : ''} (${wx?.source?.name ?? 'forecast'}).` : date ? 'No forecast reaches that day.' : '',
        clashes ? 'Something does not fit. Either call plan_day once more with those stops moved or swapped, or tell them what clashes and what you would change.' : '',
        'The day is shown as a card with all of this on it. In your answer say only what matters most: when to start, what clashes, what to book. Public transport times are not known here.'
      ].filter(Boolean).join('\n'),
      citations: [
        { url: 'https://www.openstreetmap.org/copyright', title: 'Places, hours and ways: OpenStreetMap contributors' },
        ...(daily && forecast ? [{ url: forecast.source.url, title: forecast.source.attribution }] : []),
        ...(holiday && holidays ? [{ url: holidays.source.url, title: `Public holidays: ${holidays.source.credit}` }] : [])
      ],
      artifacts: [{ type: 'itinerary', data }]
    };
  }
};
