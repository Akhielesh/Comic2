// What leaves a station next. Only networks whose own data may be used in a commercial product are read:
//  - London: Transport for London open data (Tube, Overground, Elizabeth line, DLR, tram, bus);
//  - Switzerland: transport.opendata.ch over the national timetable (opentransportdata.swiss, credit required);
//  - Norway: Entur's national journey planner (NLOD).
// Everywhere else the operator's own page is found and read, and the answer says so. Kept half a minute: that is how
// often these sources renew.

import type { DepartureBoardArtifact, TransitDeparture } from '../../../../apiTypes.js';
import { TtlCache, orStopped } from '../../lib/cache.js';
import { findCity } from '../../lib/geo/cities.js';
import { countryName } from '../trip/place.js';
import { countryFrom } from './geo.js';
import { locate } from './geocode.js';
import { envKey, fetchJson, postJson } from './http.js';
import { readOfficial } from './officialAnswer.js';
import { notAnswered, notFound } from './sourceAnswers.js';
import type { ChatTool } from './types.js';

type Board = Omit<DepartureBoardArtifact, 'source'> & { source: Omit<DepartureBoardArtifact['source'], 'at'> };
interface Network {
  id: 'ch' | 'no' | 'london';
  name: string;
  /** Null: the network has no such stop. */
  read: (station: string) => Promise<Board | null>;
}

const TIMEOUT_MS = 7_000;
const text = (v: unknown, max = 80): string | undefined => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : undefined);
const iso = (v: unknown): string | undefined => {
  const ms = typeof v === 'string' ? Date.parse(v.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) : NaN;
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
};
const plain = (s: string): string => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// --- Switzerland --------------------------------------------------------------------------------

interface ChEntry {
  stop?: { departure?: string | null; delay?: number | null; platform?: string | null; prognosis?: { departure?: string | null; platform?: string | null } | null };
  category?: string | null;
  number?: string | null;
  to?: string | null;
  operator?: string | null;
  cancelled?: boolean;
  /** The stops from this one on; the first is this one. */
  passList?: { station?: { name?: string | null } | null; arrival?: string | null }[] | null;
}
const chMode = (category: string): TransitDeparture['mode'] =>
  /^(b|bus|exb|bn|nfb|ev)$/i.test(category) ? 'bus' : /^(t|tram|nft)$/i.test(category) ? 'tram' : /^m$/i.test(category) ? 'metro' : /^(bat|sch|fae)$/i.test(category) ? 'ferry' : /^(cc|fun|gb|pb|sl|asc)$/i.test(category) ? 'other' : 'train';

/** One line of a Swiss board. Pure. */
export const chDeparture = (e: ChEntry): TransitDeparture | null => {
  const planned = iso(e.stop?.departure);
  const to = text(e.to);
  if (!planned || !to) return null;
  const category = text(e.category, 12) ?? '';
  const number = text(e.number, 12) ?? '';
  const mode = chMode(category);
  // Buses and trams are known by their number; "S 12", "IC 5" for trains.
  const line = mode === 'bus' || mode === 'tram' || mode === 'metro' ? number || category : `${category}${number && !/^\d{4,}$/.test(number) ? (category.length === 1 ? number : ` ${number}`) : ''}`;
  const expected = iso(e.stop?.prognosis?.departure) ?? (typeof e.stop?.delay === 'number' ? new Date(Date.parse(planned) + e.stop.delay * 60_000).toISOString() : undefined);
  const set = text(e.stop?.platform, 12)?.replace(/!$/, '');
  const platform = text(e.stop?.prognosis?.platform, 12)?.replace(/!$/, '') ?? set;
  const stops = (e.passList ?? []).slice(1, 60).flatMap((p) => {
    const name = text(p.station?.name);
    const at = iso(p.arrival);
    return name ? [{ name, ...(at ? { at } : {}) }] : [];
  });
  return {
    line: line || 'Service', mode, to, planned,
    ...(expected ? { expected } : {}),
    ...(platform ? { platform, ...(set && set !== platform ? { moved: true } : {}) } : {}),
    ...(e.cancelled ? { cancelled: true } : {}),
    ...(text(e.operator) ? { operator: text(e.operator) } : {}),
    ...(stops.length ? { stops } : {})
  };
};
const readSwiss = async (station: string): Promise<Board | null> => {
  const d = await fetchJson<{ station?: { name?: string } | null; stationboard?: ChEntry[] }>(`https://transport.opendata.ch/v1/stationboard?station=${encodeURIComponent(station)}&limit=40`, { timeoutMs: TIMEOUT_MS });
  if (!d.station?.name) return null;
  return {
    station: d.station.name,
    tz: 'Europe/Zurich',
    departures: (d.stationboard ?? []).map(chDeparture).filter((x): x is TransitDeparture => x !== null),
    source: { name: 'opentransportdata.swiss', url: 'https://opentransportdata.swiss/', note: 'Swiss public transport timetable' }
  };
};

// --- Norway --------------------------------------------------------------------------------------

const NO_MODE: Record<string, TransitDeparture['mode']> = { rail: 'train', metro: 'metro', tram: 'tram', bus: 'bus', coach: 'bus', trolleybus: 'bus', water: 'ferry' };
const NO_QUERY = `query Board($id: String!) { stopPlace(id: $id) { name estimatedCalls(numberOfDepartures: 40, timeRange: 21600, includeCancelledTrips: true) {
  realtime cancellation aimedDepartureTime expectedDepartureTime quay { publicCode } scheduledQuay { publicCode } destinationDisplay { frontText }
  serviceJourney { journeyPattern { line { publicCode name transportMode operator { name } } } } } } }`;
interface NoCall {
  realtime?: boolean;
  cancellation?: boolean;
  aimedDepartureTime?: string;
  expectedDepartureTime?: string;
  quay?: { publicCode?: string | null } | null;
  scheduledQuay?: { publicCode?: string | null } | null;
  destinationDisplay?: { frontText?: string | null } | null;
  serviceJourney?: { journeyPattern?: { line?: { publicCode?: string | null; name?: string | null; transportMode?: string; operator?: { name?: string } | null } } | null };
}
/** One Norwegian departure. Pure. */
export const noDeparture = (c: NoCall): TransitDeparture | null => {
  const planned = iso(c.aimedDepartureTime);
  const to = text(c.destinationDisplay?.frontText);
  const line = c.serviceJourney?.journeyPattern?.line;
  if (!planned || !to || !line) return null;
  const expected = c.realtime ? iso(c.expectedDepartureTime) : undefined;
  const platform = text(c.quay?.publicCode, 12);
  const set = text(c.scheduledQuay?.publicCode, 12);
  return {
    line: text(line.publicCode, 14) ?? text(line.name, 40) ?? 'Service',
    mode: NO_MODE[line.transportMode ?? ''] ?? 'other',
    to, planned,
    ...(expected ? { expected } : {}),
    ...(platform ? { platform, ...(set && set !== platform ? { moved: true } : {}) } : {}),
    ...(c.cancellation ? { cancelled: true } : {}),
    ...(text(line.operator?.name) ? { operator: text(line.operator?.name) } : {})
  };
};
const readNorway = async (station: string): Promise<Board | null> => {
  const headers = { 'ET-Client-Name': 'dreamstream-assistant' };
  const found = await fetchJson<{ features?: { properties?: { id?: string; name?: string; label?: string } }[] }>(
    `https://api.entur.io/geocoder/v1/autocomplete?text=${encodeURIComponent(station)}&layers=venue&size=5&lang=en`,
    { timeoutMs: TIMEOUT_MS, headers }
  );
  const stops = (found.features ?? []).flatMap((f) => (f.properties?.id && /^NSR:StopPlace:\d+$/.test(f.properties.id) ? [{ id: f.properties.id, label: f.properties.label ?? f.properties.name ?? '' }] : []));
  if (!stops.length) return null;
  const d = await postJson<{ data?: { stopPlace?: { name?: string; estimatedCalls?: NoCall[] } | null } }>('https://api.entur.io/journey-planner/v3/graphql', { query: NO_QUERY, variables: { id: stops[0].id } }, { timeoutMs: TIMEOUT_MS, headers });
  const stop = d.data?.stopPlace;
  if (!stop) throw new Error('The journey planner answered without the stop');
  return {
    station: stop.name ?? stops[0].label,
    tz: 'Europe/Oslo',
    departures: (stop.estimatedCalls ?? []).map(noDeparture).filter((x): x is TransitDeparture => x !== null),
    ...(stops.length > 1 ? { others: stops.slice(1, 4).map((s) => s.label).filter(Boolean) } : {}),
    source: { name: 'Entur', url: 'https://entur.no/', note: 'Data under NLOD, the Norwegian licence for open government data' }
  };
};

// --- London -------------------------------------------------------------------------------------

const TFL = 'https://api.tfl.gov.uk';
const TFL_MODE: Record<string, TransitDeparture['mode']> = { tube: 'metro', dlr: 'metro', overground: 'train', 'elizabeth-line': 'train', tram: 'tram', bus: 'bus', 'river-bus': 'ferry' };
interface TflArrival {
  lineName?: string;
  modeName?: string;
  platformName?: string;
  destinationName?: string;
  towards?: string;
  expectedArrival?: string;
}
interface TflStop {
  id?: string;
  name?: string;
  stopType?: string;
  children?: TflStop[];
}
const tidy = (name: string): string => name.replace(/ (Underground|DLR|Rail) Station$/i, '').replace(/ Station$/i, '');

/** One London arrival: only the expected time is given, never the planned one. Pure. */
export const londonDeparture = (a: TflArrival): TransitDeparture | null => {
  const expected = iso(a.expectedArrival);
  const to = text(a.destinationName ? tidy(a.destinationName) : a.towards);
  if (!expected || !to || !a.lineName) return null;
  // "Northbound - Platform 5" says both; "null" is what a bus stop has.
  const platform = a.platformName && a.platformName !== 'null' ? /platform\s+(\w+)/i.exec(a.platformName)?.[1] ?? (/^\w{1,3}$/.test(a.platformName) ? a.platformName : undefined) : undefined;
  return { line: a.lineName, mode: TFL_MODE[a.modeName ?? ''] ?? 'other', to, expected, ...(platform && !/unknown/i.test(platform) ? { platform } : {}) };
};
const tfl = <T>(path: string, params: Record<string, string> = {}): Promise<T> => {
  const key = envKey('TFL_APP_KEY');
  const query = new URLSearchParams({ ...params, ...(key ? { app_key: key } : {}) }).toString();
  return fetchJson<T>(`${TFL}${path}${query ? `?${query}` : ''}`, { timeoutMs: TIMEOUT_MS });
};
const readLondon = async (station: string): Promise<Board | null> => {
  const search = (modes: string) => tfl<{ matches?: TflStop[] }>(`/StopPoint/Search/${encodeURIComponent(station)}`, { modes, maxResults: '6' });
  const wantsBus = /\bbus\b/i.test(station);
  let found = (await search(wantsBus ? 'bus' : 'tube,dlr,overground,elizabeth-line,tram')).matches ?? [];
  if (!found.length && !wantsBus) found = (await search('bus')).matches ?? [];
  const best = found.find((m) => plain(tidy(m.name ?? '')) === plain(tidy(station))) ?? found[0];
  if (!best?.id) return null;
  let ids = [best.id];
  // An interchange and a pair of bus stops only group the stops that have a board of their own.
  if (/^(HUB|490G)/.test(best.id)) {
    const group = await tfl<TflStop>(`/StopPoint/${encodeURIComponent(best.id)}`);
    const own = (group.children ?? []).filter((c) => c.id && /Naptan(Metro|Rail)Station|NaptanPublicBusCoachTram/.test(c.stopType ?? ''));
    ids = (own.length ? own : (group.children ?? [])).flatMap((c) => c.id ?? []).slice(0, 4);
  }
  const boards = await Promise.allSettled(ids.map((id) => tfl<TflArrival[]>(`/StopPoint/${encodeURIComponent(id)}/Arrivals`)));
  const read = boards.flatMap((b) => (b.status === 'fulfilled' && Array.isArray(b.value) ? b.value : []));
  if (!boards.some((b) => b.status === 'fulfilled')) throw (boards[0] as PromiseRejectedResult)?.reason ?? new Error('No board came back');
  return {
    station: tidy(best.name ?? station),
    tz: 'Europe/London',
    departures: read.map(londonDeparture).filter((x): x is TransitDeparture => x !== null),
    ...(found.length > 1 ? { others: [...new Set(found.filter((m) => m !== best).map((m) => tidy(m.name ?? '')))].filter(Boolean).slice(0, 3) } : {}),
    source: { name: 'Transport for London', url: 'https://tfl.gov.uk/', note: 'Powered by TfL Open Data. National Rail trains are not in it' }
  };
};

// --- Where the station is -------------------------------------------------------------------------

const NETWORKS: Record<Network['id'], Network> = {
  ch: { id: 'ch', name: 'Swiss public transport', read: readSwiss },
  no: { id: 'no', name: 'Norwegian public transport', read: readNorway },
  london: { id: 'london', name: 'Transport for London', read: readLondon }
};
const inLondon = (lat: number, lng: number): boolean => lat > 51.28 && lat < 51.7 && lng > -0.52 && lng < 0.34;

/** Whose page has the departures, by country. The operator's own hosts only. */
const OPERATORS: Record<string, string[]> = {
  AT: ['oebb.at'], AU: ['transportnsw.info', 'ptv.vic.gov.au'], BE: ['belgiantrain.be'], CA: ['viarail.ca', 'ttc.ca'], CZ: ['cd.cz'], DE: ['bahn.de', 'bahnhof.de'], DK: ['dsb.dk', 'rejseplanen.dk'],
  ES: ['adif.es', 'renfe.com'], FI: ['vr.fi', 'hsl.fi'], FR: ['garesetconnexions.sncf', 'sncf-connect.com', 'ratp.fr'], GB: ['nationalrail.co.uk'], IE: ['irishrail.ie'], IN: ['indianrail.gov.in'],
  IT: ['trenitalia.com', 'rfi.it'], JP: ['jreast.co.jp'], NL: ['ns.nl'], PL: ['portalpasazera.pl', 'pkp.pl'], PT: ['cp.pt'], SE: ['sj.se', 'trafikverket.se'], US: ['mta.info', 'amtrak.com', 'bart.gov', 'mbta.com', 'caltrain.com', 'transitchicago.com', 'wmata.com', 'septa.org']
};

type Where = { network?: Network; country?: string };
const whereIs = async (station: string, place: string, signal?: AbortSignal): Promise<Where | { down: string }> => {
  const country = place ? countryFrom(place) : null;
  const byCountry = (cc: string): Where => (cc === 'CH' || cc === 'LI' ? { network: NETWORKS.ch, country: cc } : cc === 'NO' ? { network: NETWORKS.no, country: cc } : { country: cc });
  if (country && country !== 'GB') return byCountry(country);
  const city = findCity(place && !country ? place : station)?.city;
  if (city) return city.countryCode === 'GB' && inLondon(city.lat, city.lng) ? { network: NETWORKS.london, country: 'GB' } : byCountry(city.countryCode);
  const at = await locate([station, place].filter(Boolean).join(', '), signal);
  if (at.status === 'down') return { down: at.reason };
  if (at.status === 'none') return country ? byCountry(country) : {};
  const cc = at.spot.countryCode;
  if (inLondon(at.spot.lat, at.spot.lng)) return { network: NETWORKS.london, country: 'GB' };
  return cc ? byCountry(cc) : {};
};

const cache = new TtlCache<{ board: Board | null; at: number }>(30_000, 300);
/** Test hook. */
export const __resetDepartures = (): void => cache.clear();

const clock = (at: string, tz: string): string => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(new Date(at));

/** Still to leave, soonest first. Pure. */
export const nextOut = (all: readonly TransitDeparture[], now: number): TransitDeparture[] => {
  const when = (d: TransitDeparture) => Date.parse(d.expected ?? d.planned ?? '');
  return all.filter((d) => when(d) > now - 60_000).sort((a, b) => when(a) - when(b));
};

const STOPS_KEPT = 12;
/** It ends there, or it calls there on the way when the source lists the stops. Pure. */
export const goesTo = (d: TransitDeparture, to: string): boolean => plain(d.to).includes(plain(to)) || Boolean(d.stops?.some((s) => plain(s.name).includes(plain(to))));
/** A bus can have fifty stops: the next ones, the one asked for and the last are kept. Pure. */
export const fewStops = (d: TransitDeparture, to: string): TransitDeparture => {
  if (!d.stops || d.stops.length <= STOPS_KEPT) return d;
  const asked = to ? d.stops.findIndex((s) => plain(s.name).includes(plain(to))) : -1;
  const keep = new Set([asked, d.stops.length - 1]);
  for (let i = 0; i < d.stops.length && keep.size - (keep.has(-1) ? 1 : 0) < STOPS_KEPT; i += 1) keep.add(i);
  return { ...d, stops: d.stops.filter((_, i) => keep.has(i)) };
};

export const transitDeparturesTool: ChatTool = {
  name: 'transit_departures',
  description:
    'The next departures from a station or stop: line, destination, planned and expected time, platform, delays and cancellations. Live for London (Tube, Overground, Elizabeth line, DLR, tram, bus), Switzerland and Norway, shown as a departure board. For anywhere else it finds and reads the operator\'s own page. Use for "next train from X", "departures at X", "when is the next tram to Y". Directions between two places: get_directions.',
  parameters: {
    type: 'object',
    properties: {
      station: { type: 'string', description: 'The station or stop, e.g. "Zürich HB", "Oxford Circus", "Bergen stasjon".' },
      place: { type: 'string', description: 'Its city or country, when known: "London", "Norway".' },
      to: { type: 'string', description: 'Where they are going, when they said so: only departures that end or call there.' }
    },
    required: ['station']
  },
  execute: async (args, signal) => {
    const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const [station, place, to] = [clean(args?.station), clean(args?.place), clean(args?.to)];
    if (!station) return { content: 'Say which station or stop. Ask the user if they did not say.', failure: 'input' };
    const search = `${station}${place ? ` ${place}` : ''} live departures${to ? ` to ${to}` : ''}`;
    const ask = { source: 'The departure board', title: `Find departures from ${station}`, search, tool: 'transit_departures', args: { station, ...(place ? { place } : {}), ...(to ? { to } : {}) } };
    const where = await whereIs(station, place, signal);
    if ('down' in where) return notAnswered({ ...ask, source: 'The place look-up' }, new Error(where.down), signal);
    const { network, country } = where;
    const elsewhere = (why: string) => readOfficial({ query: search, hosts: OPERATORS[country ?? ''] ?? [], why, ask }, signal);
    if (!network) return elsewhere(`Live departures${country ? ` in ${countryName(country) ?? country}` : ' there'} are not in a source this app may use.`);
    let read: { board: Board | null; at: number };
    try {
      read = await orStopped(cache.getOrSet(`${network.id}:${plain(station)}`, async () => ({ board: await network.read(station), at: Date.now() })), signal);
    } catch (err) {
      return notAnswered({ ...ask, source: network.name }, err, signal);
    }
    const { board } = read;
    if (!board) {
      return network.id === 'london'
        ? elsewhere(`Transport for London has no stop called "${station}"; it may be a National Rail station.`)
        : notFound(ask, `${network.name} has no stop called "${station}". Ask for its exact name.`);
    }
    const all = nextOut(board.departures, Date.now());
    const wanted = to ? all.filter((d) => goesTo(d, to)) : all;
    const shown = (wanted.length ? wanted : all).slice(0, 20).map((d) => fewStops(d, to));
    const at = new Date(read.at).toISOString();
    if (!shown.length) {
      return {
        content: `Nothing leaves ${board.station} in the next hours, says ${board.source.name} (read ${clock(at, board.tz)} local time). Say so, and that it can be the wrong stop${board.others?.length ? `: others are ${board.others.join(', ')}` : ''}.`,
        citations: [{ url: board.source.url, title: board.source.name }]
      };
    }
    const data: DepartureBoardArtifact = { ...board, departures: shown, ...(to && wanted.length ? { toward: to } : {}), source: { ...board.source, at } };
    const calls = (d: TransitDeparture): string => {
      const stop = to && !plain(d.to).includes(plain(to)) ? d.stops?.find((s) => plain(s.name).includes(plain(to))) : undefined;
      return stop ? `, calls at ${stop.name}${stop.at ? ` at ${clock(stop.at, board.tz)}` : ''}` : '';
    };
    const line = (d: TransitDeparture): string => {
      const lead = d.planned ?? d.expected!;
      const late = d.planned && d.expected ? Math.round((Date.parse(d.expected) - Date.parse(d.planned)) / 60_000) : 0;
      return `• ${clock(lead, board.tz)}${d.cancelled ? ' CANCELLED' : late > 0 ? ` (${late} min late)` : ''} ${d.line} to ${d.to}${d.platform ? `, platform ${d.platform}${d.moved ? ' (changed)' : ''}` : ''}${calls(d)}`;
    };
    return {
      content:
        `Departures from ${board.station}, read ${clock(at, board.tz)} local time (${board.source.name}):\n${shown.slice(0, 10).map(line).join('\n')}\n` +
        (to && !wanted.length ? `None of them has ${to} as its last stop, so all are shown. A service can still call there on the way: say that, and offer directions to ${to}.\n` : '') +
        (network.id === 'london' ? 'National Rail trains are not on this board. ' : '') +
        `(A departure board is shown to the user, so give only the one or two that answer them.)`,
      citations: [{ url: board.source.url, title: `${board.source.name}. ${board.source.note ?? ''}`.trim() }],
      artifacts: [{ type: 'departure_board', data }]
    };
  }
};

export const TRANSIT_TOOLS: ChatTool[] = [transitDeparturesTool];
