// Geography & reference tools — countries, IP geolocation, public holidays,
// sunrise/sunset, world time and postal codes. Free; all keyless except
// IP geolocation (a free IPinfo token). Holidays, sun and clocks are worked out on this server:
// only a place name that is not a known city needs to be asked about (geocode.ts).
// Structured results also emit rich artifact cards (metric_board / data_table /
// world_clocks) so they render as widgets and pin to dashboards.

import type { ChatTool } from './types.js';
import type { DataTableArtifact, MetricBoardArtifact, MetricTile, WorldClocksArtifact, WorldClockZone } from '../../../../apiTypes.js';
import { countryCodeOf, countryName } from '../trip/place.js';
import { citiesOf } from '../../lib/geo/cities.js';
import { localStamp, sunDay, type SunDay } from '../../lib/geo/sun.js';
import { publicHolidays, type HolidayList, type PublicHoliday } from '../../lib/travel/holidays.js';
import { envKey, failureKind, fetchJson } from './http.js';
import { locate, zoneAt, type Located } from './geocode.js';
import { notAnswered, notFound } from './sourceAnswers.js';
import { wikidataCountry, type CountryFacts } from './wikipedia.js';
import { ProviderBudgetError } from '../../lib/providerUsage.js';

/** A two-letter code, or a country's name in any usual form. Null when it is neither: "Austria" is AT, never AU. */
export const countryFrom = (words: string): string | null => {
  const named = countryCodeOf(words);
  if (named) return named;
  const code = words.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) && countryName(code) ? code : null;
};

/** The answer for a place nobody could look up, or that is not on the map. */
const noPlace = (at: Exclude<Located, { status: 'found' }>, place: string, want: string) =>
  at.status === 'none'
    ? { content: `No place called "${place}" was found. Ask which place they mean, or try again with the country.`, failure: 'empty' as const, notice: { level: 'warn' as const, message: `No place called "${place}" was found.` } }
    : {
        content: `The place look-up did not answer (${at.reason}), so ${want} for "${place}" could not be worked out. Say so in one line; it does not mean the place does not exist.`,
        failure: 'provider' as const,
        notice: { level: 'warn' as const, message: 'The place search did not answer just now. Try again in a moment.' }
      };

// --- Country facts (Wikidata, CC0) ----------------------------------------------
// REST Countries retired its keyless API (v3.1 answers an error object, not a list); its v5 needs a
// paid key. Wikidata is free, keyless and CC0; the flag image comes from flagcdn.com as before.

/** ISO 3166-1 alpha-2 → flag emoji via regional indicator symbols. Pure. */
export const flagEmoji = (cca2?: string): string => {
  const code = (cca2 || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return '';
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
};

/** Map Wikidata country facts to a KPI metric board (flag emoji in the title). Pure. */
export const countryToMetrics = (c: CountryFacts): MetricBoardArtifact => {
  const tiles: MetricTile[] = [];
  if (typeof c.population === 'number') tiles.push({ label: 'Population', value: c.population });
  if (typeof c.areaKm2 === 'number') tiles.push({ label: 'Area', value: c.areaKm2, unit: 'km²' });
  tiles.push({ label: 'Capital', value: c.capitals.join(', ') || '—' });
  tiles.push({ label: 'Continent', value: c.continents.join(', ') || '—' });
  if (c.currencies.length) {
    tiles.push(
      c.currencies.length === 1
        ? { label: 'Currency', value: c.currencies[0] }
        : { label: 'Currencies', value: c.currencies.slice(0, 3).join(', ') }
    );
  }
  if (c.languages.length) {
    tiles.push(
      c.languages.length <= 2
        ? { label: 'Languages', value: c.languages.join(', ') }
        : { label: 'Languages', value: c.languages.length, unit: `incl. ${c.languages[0]}` }
    );
  }
  const flag = flagEmoji(c.alpha2);
  return { title: `${flag ? `${flag} ` : ''}${c.name || 'Country'}`, columns: 3, tiles, source: { name: 'Wikidata' } };
};

const COUNTRY_OFFLINE = 'The country facts source is offline right now. Do not state figures from memory as current; say the facts could not be checked.';
const COUNTRY_BUSY = 'The country facts source is busy right now (too many look-ups this minute). Try again shortly; do not state figures from memory as current.';

export const countryInfoTool: ChatTool = {
  name: 'country_info',
  description:
    'Get facts about a country from Wikidata: capital, population, continent, official languages, currency, area and flag. Use whenever the user asks about a country or compares countries.',
  parameters: {
    type: 'object',
    properties: { country: { type: 'string', description: 'Country name or ISO code, e.g. "Japan", "Brazil", "DE", "IND".' } },
    required: ['country']
  },
  execute: async (args, signal) => {
    const country = String(args?.country || '').trim();
    if (!country) return { content: 'No country was provided.', failure: 'input' };
    let c: CountryFacts | null;
    try {
      c = await wikidataCountry(country, { signal });
    } catch (err) {
      // Never "not found": the source did not answer (network, API error, a reply in another shape).
      const out = notAnswered({ source: 'The country facts source', title: `Look up ${country}`, search: `${country} country facts` }, err, signal);
      return { ...out, failure: 'provider', content: err instanceof ProviderBudgetError ? COUNTRY_BUSY : COUNTRY_OFFLINE };
    }
    if (!c) return notFound({ source: 'The country facts source', title: `Look up ${country}`, search: country }, `No country found matching "${country}".`);
    const content =
      `${c.name}\n` +
      `• Capital: ${c.capitals.join(', ') || '—'}\n` +
      `• Population: ${typeof c.population === 'number' ? `${c.population.toLocaleString('en-US')}${c.populationYear ? ` (${c.populationYear})` : ''}` : '—'}\n` +
      `• Continent: ${c.continents.join(', ') || '—'}\n` +
      `• Official languages: ${c.languages.join(', ') || '—'}\n` +
      `• Currency: ${c.currencies.join(', ') || '—'}\n` +
      `• Area: ${typeof c.areaKm2 === 'number' ? `${c.areaKm2.toLocaleString('en-US')} km²` : '—'}\n` +
      `Source: Wikidata (CC0), ${c.url}\n` +
      `(A country fact board is shown to the user — don't repeat the numbers.)`;
    const flag = c.alpha2 ? `https://flagcdn.com/w320/${c.alpha2.toLowerCase()}.png` : undefined;
    return {
      content,
      ...(flag ? { images: [{ url: flag, title: `Flag of ${c.name}`, source: 'flagcdn.com' }] } : {}),
      citations: [{ url: c.url, title: `${c.name} — Wikidata` }],
      artifacts: [{ type: 'metric_board', data: countryToMetrics(c) }]
    };
  }
};

// --- IP / domain geolocation (IPinfo Lite) ----------------------------------------
// IPinfo Lite (free token, unlimited, commercial use allowed with attribution), country and
// network level, over HTTPS. Without IPINFO_TOKEN the tool says it needs a data source: there is
// no keyless fallback (ip-api.com's free tier is plain HTTP and non-commercial).
const IP_UNAVAILABLE = 'IP lookup needs a configured data source.';

export const ipLookupTool: ChatTool = {
  name: 'ip_lookup',
  description:
    'Geolocate an IP address or domain: country, continent and network/ISP (IPinfo Lite). Use for "where is this IP/server", network diagnostics, or locating a hostname. When it says IP lookup needs a configured data source, tell the user so; never guess a location.',
  parameters: {
    type: 'object',
    properties: { ip: { type: 'string', description: 'An IPv4/IPv6 address or a domain name, e.g. "8.8.8.8" or "github.com".' } },
    required: ['ip']
  },
  execute: async (args, signal) => {
    const ip = String(args?.ip || '').trim();
    if (!ip) return { content: 'No IP address or domain was provided.', failure: 'input' };
    const token = envKey('IPINFO_TOKEN');
    if (!token) {
      return {
        content: `${IP_UNAVAILABLE} Do not guess where this address is.`,
        failure: 'not_configured',
        notice: { level: 'info', message: 'Looking up an IP address is not available here yet.' }
      };
    }
    try {
      const d = await fetchJson<Record<string, unknown>>(
        `https://api.ipinfo.io/lite/${encodeURIComponent(ip)}?token=${encodeURIComponent(token)}`,
        { signal }
      );
      const content =
        `${d.ip || ip}\n` +
        `• Country: ${[d.country, d.country_code ? `(${d.country_code})` : ''].filter(Boolean).join(' ') || '—'}\n` +
        `• Continent: ${d.continent || '—'}\n` +
        `• Network: ${[d.asn, d.as_name].filter(Boolean).join(' — ') || '—'}\n` +
        `• Operator domain: ${d.as_domain || '—'}\n` +
        `(Country/network-level via IPinfo Lite.)`;
      return { content, citations: [{ url: 'https://ipinfo.io', title: 'IP data by IPinfo' }] };
    } catch (err) {
      const out = notAnswered({ source: 'The IP look-up', title: `Look up ${ip}` }, err, signal);
      return { ...out, content: `IP lookup failed: ${out.content} Do not guess where this address is.` };
    }
  }
};

// --- Public holidays (lib/travel/holidays.ts: a list on this server) ---------------

/** Weekday name (UTC) for an ISO yyyy-mm-dd date. Pure. */
export const weekdayUtc = (isoDate: string): string => {
  const d = new Date(`${isoDate}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
};

const daysOf = (h: PublicHoliday): number => Math.round((Date.parse(h.to) - Date.parse(h.from)) / 86_400_000) + 1;

/** One row a holiday: date, name, weekday. Pure. */
export const holidaysToTable = (country: string, year: number, holidays: PublicHoliday[], credit: string): DataTableArtifact => {
  const moon = holidays.some((h) => h.moon);
  return {
    title: `Public holidays in ${country}, ${year}`,
    columns: [{ label: 'Date' }, { label: 'Holiday' }, { label: 'Weekday' }],
    rows: holidays.map((h) => [
      h.from,
      { value: h.name, sub: [daysOf(h) > 1 ? `${daysOf(h)} days, to ${h.to}` : '', h.moon ? 'Set by the moon: can move a day or two' : ''].filter(Boolean).join('. ') || undefined },
      daysOf(h) > 1 ? `${weekdayUtc(h.from)} to ${weekdayUtc(h.to)}` : weekdayUtc(h.from)
    ]),
    caption: `National holidays only; regions can have more.${moon ? ' Dates that follow the moon are worked out.' : ''} Source: ${credit}`
  };
};

export const publicHolidaysTool: ChatTool = {
  name: 'public_holidays',
  description:
    'List the national public holidays of a country for a year. Use for "holidays in X", "is Y a holiday", "next holiday in country Z", or trip/leave planning. Holidays of one region or state are not in it.',
  parameters: {
    type: 'object',
    properties: {
      country: { type: 'string', description: 'Country name or 2-letter ISO code, e.g. "Austria", "GB", "India".' },
      year: { type: 'number', description: 'Calendar year (default current year).' }
    },
    required: ['country']
  },
  execute: async (args) => {
    const asked = String(args?.country || '').trim();
    const today = new Date().toISOString().slice(0, 10);
    const wanted = Number(args?.year);
    const year = Number.isFinite(wanted) && wanted > 1900 ? Math.floor(wanted) : Number(today.slice(0, 4));
    const code = asked ? countryFrom(asked) : null;
    if (!code) return { content: asked ? `"${asked}" is not a country this tool knows. Pass the country's name or its 2-letter code, or ask which country they mean.` : 'No country was provided.', failure: 'input' };
    const name = countryName(code) ?? code;
    const missing = { source: 'The holiday list', title: `Find the public holidays in ${name}, ${year}`, search: `official public holidays in ${name} ${year}` };
    const list: HolidayList | null = await publicHolidays(code, [year]);
    if (!list) return notFound(missing, `The holiday list does not have ${name}. Look it up on the web; do not list holidays from memory as checked.`);
    if (list.missingYears.includes(year)) return notFound(missing, `The holiday list does not reach ${year}. Look for the official dates on the web; do not work them out from memory.`);
    if (!list.holidays.length) return notFound(missing, `The holiday list has no national holidays for ${name} in ${year}. Look it up on the web.`);
    const next = list.holidays.find((h) => h.to >= today);
    const content =
      `Public holidays in ${name} for ${year}:\n` +
      list.holidays.map((h) => `• ${h.from}${daysOf(h) > 1 ? ` to ${h.to}` : ''} (${weekdayUtc(h.from)}) ${h.name}${h.moon ? ' (set by the moon, can move a day or two)' : ''}`).join('\n') +
      (next && next.from.startsWith(today.slice(0, 4)) ? `\nNext one from today (${today}): ${next.name}, ${next.from}.` : '') +
      (list.incomplete ? `\nThis country also has holidays that follow the moon and are not in the list. Say that some are missing.` : '') +
      `\n(National holidays only. A holiday table is shown to the user — don't repeat the list.)`;
    return {
      content,
      citations: [{ url: list.source.url, title: list.source.title }],
      artifacts: [{ type: 'data_table', data: holidaysToTable(name, year, list.holidays, list.source.credit) }],
      ...(list.incomplete ? { notice: { level: 'info' as const, message: `Some holidays in ${name} follow the moon and are not in this list.` } } : {})
    };
  }
};

// --- Sunrise / sunset (lib/geo/sun.ts: worked out on this server) --------------------

/** "05:14" from "2026-06-21T05:14"; the day is added when it is not the one asked about. */
const clockOn = (ms: number | undefined, tz: string, day: string): string => {
  const stamp = ms === undefined ? undefined : localStamp(ms, tz);
  if (!stamp) return '—';
  return stamp.slice(0, 10) === day ? stamp.slice(11) : `${stamp.slice(11)} (${weekdayUtc(stamp.slice(0, 10)).slice(0, 3)})`;
};
const lengthOf = (minutes: number): string => `${Math.floor(minutes / 60)} h ${minutes % 60} min`;

/** The sun over one day as a board, by the clock of the place. Pure. */
export const sunTimesToMetrics = (place: string, day: string, sun: SunDay, tz: string): MetricBoardArtifact => {
  const at = (ms: number | undefined) => clockOn(ms, tz, day);
  const source = { name: 'worked out with the NOAA solar equations', url: 'https://gml.noaa.gov/grad/solcalc/' };
  const light: MetricTile[] = [
    { label: 'First light', value: at(sun.dawn) },
    { label: 'Last light', value: at(sun.dusk) }
  ];
  if (sun.all) {
    return {
      title: `Sun in ${place}, ${day}`,
      source,
      columns: 2,
      tiles: [{ label: 'Sun', value: sun.all === 'day' ? 'Up all day' : 'Down all day' }, { label: 'Highest at', value: at(sun.noon) }, ...(sun.dawn !== undefined ? light : [])]
    };
  }
  return {
    title: `Sun in ${place}, ${day}`,
    source,
    columns: 3,
    tiles: [
      { label: 'Sunrise', value: at(sun.sunrise) },
      { label: 'Sunset', value: at(sun.sunset) },
      { label: 'Daylight', value: lengthOf(sun.dayMinutes), progress: { value: sun.dayMinutes, max: 1440 } },
      { label: 'Warm light from', value: at(sun.goldenFrom) },
      ...light
    ]
  };
};

export const sunTimesTool: ChatTool = {
  name: 'sun_times',
  description:
    'Get sunrise, sunset, first and last light, golden hour and day length for a place on a day, by the clock of that place. Use for "what time is sunset in X", golden hour, daylight planning, or photography timing.',
  parameters: {
    type: 'object',
    properties: {
      location: { type: 'string', description: 'A city or place name, e.g. "Reykjavik" or "Sydney, Australia".' },
      date: { type: 'string', description: 'The day, YYYY-MM-DD. Default: today there.' }
    },
    required: ['location']
  },
  execute: async (args, signal) => {
    const location = String(args?.location || '').trim();
    if (!location) return { content: 'No location was provided.', failure: 'input' };
    const at = await locate(location, signal);
    if (at.status !== 'found') return noPlace(at, location, 'the sun times');
    const { lat, lng, label } = at.spot;
    const tz = at.spot.tz ?? 'UTC';
    const asked = /^\d{4}-\d{2}-\d{2}$/.test(String(args?.date ?? '')) && !Number.isNaN(Date.parse(String(args.date))) ? String(args.date) : null;
    const day = asked ?? localStamp(Date.now(), tz)!.slice(0, 10);
    const sun = sunDay(lat, lng, day, tz);
    const board = sunTimesToMetrics(label, day, sun, tz);
    return {
      content:
        `Sun in ${label} on ${day}, local time (${tz}):\n${board.tiles.map((t) => `• ${t.label}: ${t.value}`).join('\n')}\n` +
        `Worked out from the position; hills and buildings change what is seen.${at.spot.isCountry ? ' The place is a whole country, so this is for its middle: say so, or ask for a town.' : ''}\n` +
        "(A sun-times board is shown to the user — don't repeat the times.)",
      citations: [{ url: 'https://gml.noaa.gov/grad/solcalc/', title: 'Worked out with NOAA solar equations' }, at.source],
      artifacts: [{ type: 'metric_board', data: board }]
    };
  }
};

// --- World time (worked out here via Intl) ------------------------------------------
const offsetForZone = (tz: string, at: Date): string => {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(at);
    const tzName = parts.find((p) => p.type === 'timeZoneName')?.value || '';
    return tzName.replace('GMT', 'UTC');
  } catch {
    return '';
  }
};

/** Short names people write for a clock, where one meaning is clearly the usual one. */
const CLOCK_NAMES: Record<string, WorldClockZone> = {
  UTC: { label: 'UTC', tz: 'UTC' }, GMT: { label: 'GMT', tz: 'UTC' },
  ET: { label: 'New York (Eastern time)', tz: 'America/New_York' }, CT: { label: 'Chicago (Central time)', tz: 'America/Chicago' },
  MT: { label: 'Denver (Mountain time)', tz: 'America/Denver' }, PT: { label: 'Los Angeles (Pacific time)', tz: 'America/Los_Angeles' },
  CET: { label: 'Central European time', tz: 'Europe/Paris' }, JST: { label: 'Japan', tz: 'Asia/Tokyo' }
};
for (const [short, long] of [['ET', ['EST', 'EDT']], ['CT', ['CDT']], ['MT', ['MST', 'MDT']], ['PT', ['PST', 'PDT']], ['CET', ['CEST']]] as const) {
  for (const name of long) CLOCK_NAMES[name] = CLOCK_NAMES[short];
}

/** A country's clocks: one zone per different time shown there now, named after its largest city, west to east. */
export const countryClocks = (code: string, now = new Date()): WorldClockZone[] => {
  const byOffset = new Map<string, WorldClockZone & { lng: number }>();
  for (const city of citiesOf(code)) {
    const tz = zoneAt(city.lat, city.lng);
    const offset = tz && offsetForZone(tz, now);
    if (tz && offset && !byOffset.has(offset)) byOffset.set(offset, { label: city.name, tz, lng: city.lng });
  }
  return [...byOffset.values()].sort((a, b) => a.lng - b.lng).map(({ label, tz }) => ({ label, tz }));
};

export const worldTimeTool: ChatTool = {
  name: 'world_time',
  description:
    'Get the current local date/time and UTC offset for a place, a country or an IANA timezone. Use for "what time is it in X", scheduling across timezones, or time-difference questions.',
  parameters: {
    type: 'object',
    properties: { location: { type: 'string', description: 'A city/place ("Tokyo"), a country ("Brazil") or an IANA timezone ("Europe/Paris").' } },
    required: ['location']
  },
  execute: async (args, signal) => {
    const input = String(args?.location || '').trim();
    if (!input) return { content: 'No location was provided.', failure: 'input' };
    const now = new Date();
    let zones: WorldClockZone[] = [];
    let title = input;
    let source: { url: string; title: string } | undefined;
    const country = countryCodeOf(input);
    if (CLOCK_NAMES[input.toUpperCase()]) {
      zones = [CLOCK_NAMES[input.toUpperCase()]];
      title = zones[0].label;
    } else if (/^[A-Za-z_]+\/[\w/+-]+$/.test(input) && offsetForZone(input, now)) {
      zones = [{ label: input.split('/').pop()!.replace(/_/g, ' '), tz: input }];
      title = zones[0].label;
    } else if (country) {
      title = countryName(country) ?? input;
      zones = countryClocks(country, now);
      if (zones.length === 1) zones = [{ ...zones[0], label: zones[0].label === title ? title : `${zones[0].label}, ${title}` }];
    }
    if (!zones.length) {
      const at = await locate(input, signal);
      if (at.status !== 'found') return noPlace(at, input, 'the time');
      if (!at.spot.tz) return { content: `The time zone of "${at.spot.label}" is not known.`, failure: 'empty' };
      zones = [{ label: at.spot.label, tz: at.spot.tz, coords: { lat: at.spot.lat, lng: at.spot.lng } }];
      title = at.spot.label;
      source = at.source;
    }
    const said = (z: WorldClockZone): string => {
      const time = new Intl.DateTimeFormat('en-US', { timeZone: z.tz, weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).format(now);
      return `${time} (${offsetForZone(z.tz, now)})`;
    };
    // The world_clocks card ticks live client-side.
    const clocks: WorldClocksArtifact = { title: `Time in ${title}`, zones: zones.slice(0, 8) };
    return {
      content:
        zones.length === 1
          ? `Current time in ${zones[0].label} (${zones[0].tz}): ${said(zones[0])}\n(A live clock card is shown to the user, with who is awake there and the difference to their own time.)`
          : `${title} has ${zones.length} different times now. By the largest city of each:\n${zones.map((z) => `• ${z.label}: ${said(z)}`).join('\n')}\n(Live clocks are shown to the user. Say in one line that it depends on the place, and give the capital's or the asked city's time.)`,
      ...(source ? { citations: [source] } : {}),
      artifacts: [{ type: 'world_clocks', data: clocks }]
    };
  }
};

// --- Postal / ZIP codes (Zippopotam) --------------------------------------------

// A blank/garbage coordinate string must become null, not 0 (Number('') === 0).
const coordOrNull = (v?: string): number | null => {
  const s = (v || '').trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

/** Map Zippopotam places to a data table (place, region, coordinates). Pure. */
export const zipPlacesToTable = (
  postcode: string,
  country: string,
  places: Record<string, string>[]
): DataTableArtifact => ({
  title: `${postcode}, ${country}`,
  columns: [
    { label: 'Place' },
    { label: 'State / region' },
    { label: 'Latitude', kind: 'number', align: 'right' },
    { label: 'Longitude', kind: 'number', align: 'right' }
  ],
  rows: places.map((p) => [p['place name'] || '—', p.state || '—', coordOrNull(p.latitude), coordOrNull(p.longitude)]),
  caption: 'Source: Zippopotam'
});

/** The country a code can only be from, by its shape. Five digits are a US ZIP code unless they said another country. */
export const countryOfPostcode = (zip: string): string | null => {
  if (/^\d{5}(-\d{4})?$/.test(zip)) return 'US';
  if (/^[A-Z]\d[A-Z](\s?\d[A-Z]\d)?$/.test(zip)) return 'CA';
  if (/^[A-Z]{1,2}\d[A-Z\d]?(\s?\d[A-Z]{2})?$/.test(zip)) return 'GB';
  return null;
};
/** The part of the code the list is kept by: districts for Britain, the first half for Canada, five digits for the US. */
const listedPart = (zip: string, code: string): string => {
  if (code === 'GB') return zip.replace(/\s*\d[A-Z]{2}$/, '') || zip;
  if (code === 'CA') return zip.slice(0, 3);
  if (code === 'US') return zip.slice(0, 5);
  if (code === 'NL') return zip.slice(0, 4);
  return zip;
};

export const zipLookupTool: ChatTool = {
  name: 'zip_lookup',
  description:
    'Look up the place(s), state/region and coordinates for a postal/ZIP code (via Zippopotam). Use for "what city is ZIP X", validating addresses, or resolving a postcode to a location.',
  parameters: {
    type: 'object',
    properties: {
      zip: { type: 'string', description: 'The postal/ZIP code, e.g. "90210" or "SW1A".' },
      country: { type: 'string', description: 'Country name or 2-letter code, e.g. "US", "Germany". Leave it out only when they did not say.' }
    },
    required: ['zip']
  },
  execute: async (args, signal) => {
    const zip = String(args?.zip || '').trim().toUpperCase();
    if (!zip) return { content: 'No postal/ZIP code was provided.', failure: 'input' };
    const said = String(args?.country || '').trim();
    const code = said ? countryFrom(said) : countryOfPostcode(zip);
    if (!code) {
      return {
        content: said ? `"${said}" is not a country this tool knows. Pass the country's name or its 2-letter code.` : `The code "${zip}" could belong to several countries. Ask which country it is in.`,
        failure: 'input'
      };
    }
    const country = countryName(code) ?? code;
    const none = { source: 'The postal code list', title: `Find postal code ${zip} in ${country}`, search: `postal code ${zip} ${country}` };
    try {
      const d = await fetchJson<{ 'post code'?: string; country?: string; places?: Record<string, string>[] }>(
        `https://api.zippopotam.us/${code.toLowerCase()}/${encodeURIComponent(listedPart(zip, code))}`,
        { signal, timeoutMs: 5_000 }
      );
      const places = d.places || [];
      if (!places.length) return notFound(none, `No location found for ${zip} (${code}).`);
      const shown = places.slice(0, 5);
      const content = `${zip}, ${country}:\n${shown
        .map((p) => `• ${p['place name']}${p.state ? `, ${p.state}` : ''} (${p.latitude}, ${p.longitude})`)
        .join('\n')}\n(A place table is shown to the user.)`;
      return { content, artifacts: [{ type: 'data_table', data: zipPlacesToTable(zip, country, shown) }] };
    } catch (err) {
      if (signal?.aborted) throw err;
      // Neither "no such code there" nor silence is the last word: the map knows many codes too.
      const at = await locate(`${zip}, ${country}`, signal, 5_000);
      if (at.status === 'found' && (!at.spot.countryCode || at.spot.countryCode === code)) {
        const place = at.spot.full?.split(',').map((s) => s.trim()).filter((s) => s.toUpperCase() !== zip).slice(0, 2).join(', ') || at.spot.label;
        return {
          content: `${zip}, ${country}: ${at.spot.full ?? at.spot.label} (${at.spot.lat}, ${at.spot.lng}).\n(A place table is shown to the user.)`,
          citations: [at.source],
          artifacts: [{ type: 'data_table', data: { ...zipPlacesToTable(zip, country, [{ 'place name': place, latitude: String(at.spot.lat), longitude: String(at.spot.lng) }]), caption: 'Source: OpenStreetMap contributors' } }]
        };
      }
      return failureKind(err) === 'missing' && at.status === 'none' ? notFound(none, `No location found for ${zip} (${code}).`) : notAnswered(none, failureKind(err) === 'missing' ? new Error('the second source did not answer') : err, signal);
    }
  }
};

export const GEO_TOOLS: ChatTool[] = [
  countryInfoTool,
  ipLookupTool,
  publicHolidaysTool,
  sunTimesTool,
  worldTimeTool,
  zipLookupTool
];
