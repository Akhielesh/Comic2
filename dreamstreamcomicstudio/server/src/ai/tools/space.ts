// Space & science tools — ISS position, earthquakes and NASA's Astronomy Picture of the Day (rocket launches:
// launches.ts). Free; NASA uses DEMO_KEY unless a NASA_API_KEY is configured (which lifts the hourly/daily limit).

import type { ChatTool } from './types.js';
import type { MapMarker } from '../../../../apiTypes.js';
import { locate } from './geocode.js';
import { fetchJson, envKey } from './http.js';
import { spaceLaunchesTool } from './launches.js';
import { notAnswered, notFound } from './sourceAnswers.js';

// --- ISS current position (Where the ISS at?) -----------------------------------

export interface IssTelemetry {
  latitude: number;
  longitude: number;
  altitude?: number;
  velocity?: number;
  visibility?: string;
  /** When the position was true, seconds since 1970. */
  timestamp?: number;
}

const utcClock = (seconds: number | undefined): string | undefined => (typeof seconds === 'number' && Number.isFinite(seconds) ? `${new Date(seconds * 1000).toISOString().slice(11, 16)} UTC` : undefined);
/** The tracker's own words are "daylight" and "eclipsed". */
const lightWords = (v: string | undefined): string => (v === 'daylight' ? 'in sunlight' : v === 'eclipsed' ? "in the Earth's shadow" : '');

/** Build the ISS map marker, with telemetry in the pin description. Pure. */
export const issToMarker = (t: IssTelemetry): MapMarker => {
  const bits: string[] = [];
  if (typeof t.altitude === 'number') bits.push(`altitude ~${Math.round(t.altitude)} km`);
  if (typeof t.velocity === 'number') bits.push(`speed ~${Math.round(t.velocity).toLocaleString()} km/h`);
  if (lightWords(t.visibility)) bits.push(lightWords(t.visibility));
  // It flies on at 7 km a second, so the place is only true with its time.
  if (utcClock(t.timestamp)) bits.push(`position at ${utcClock(t.timestamp)}`);
  return {
    lat: t.latitude,
    lng: t.longitude,
    label: 'ISS',
    ...(bits.length ? { description: bits.join(' · ') } : {})
  };
};

export const issLocationTool: ChatTool = {
  name: 'iss_location',
  description:
    'Get where the International Space Station is at this moment (latitude, longitude, altitude, speed), with the time of the reading. Use for "where is the ISS right now".',
  parameters: { type: 'object', properties: {} },
  execute: async (_args, signal) => {
    // Where the ISS at? (position, altitude, speed). It is the one source with HTTPS; the old
    // position-only fallback answered over plain HTTP only and was removed.
    const ask = { source: 'The station tracker', title: 'Find where the space station is', search: 'where is the International Space Station now live tracker' };
    let telemetry: IssTelemetry | undefined;
    let extra = '';
    try {
      const d = await fetchJson<{ latitude?: number; longitude?: number; altitude?: number; velocity?: number; visibility?: string; timestamp?: number }>(
        'https://api.wheretheiss.at/v1/satellites/25544',
        { signal }
      );
      if (typeof d.latitude === 'number' && typeof d.longitude === 'number') {
        telemetry = { latitude: d.latitude, longitude: d.longitude, altitude: d.altitude, velocity: d.velocity, visibility: d.visibility, timestamp: d.timestamp };
        extra = [
          typeof d.altitude === 'number' ? `altitude ${Math.round(d.altitude)} km` : '',
          typeof d.velocity === 'number' ? `speed ${Math.round(d.velocity).toLocaleString()} km/h` : '',
          lightWords(d.visibility)
        ]
          .filter(Boolean)
          .join(', ');
        if (extra) extra = ` (${extra})`;
      }
    } catch (err) {
      return notAnswered(ask, err, signal);
    }
    if (!telemetry) return notAnswered(ask, new Error('the tracker gave no position'), signal);
    const at = utcClock(telemetry.timestamp);
    return {
      content: `The ISS was over ${telemetry.latitude.toFixed(2)}°, ${telemetry.longitude.toFixed(2)}°${at ? ` at ${at}` : ' when this was read'}${extra}. It goes around the Earth in about an hour and a half, so give the time with the place. (A map with that point is shown to the user; it does not move by itself.)`,
      artifacts: [{ type: 'map', data: { title: `Space station${at ? ` at ${at}` : ''}`, markers: [issToMarker(telemetry)] } }],
      citations: [{ url: 'https://wheretheiss.at/', title: 'Where the ISS at?' }]
    };
  }
};

// --- Earthquakes (USGS) ---------------------------------------------------------
export interface QuakeFeature {
  properties?: { mag?: number; place?: string; time?: number; url?: string };
  geometry?: { coordinates?: number[] };
}

/** Map USGS GeoJSON quakes to map markers (label = magnitude + place, description = depth/time), capped at 10. Pure. */
export const quakesToMarkers = (quakes: QuakeFeature[]): MapMarker[] =>
  quakes
    .filter((q) => Array.isArray(q.geometry?.coordinates) && q.geometry!.coordinates!.length >= 2 && q.properties?.mag != null)
    .slice(0, 10)
    .map((q) => {
      const [lng, lat, depth] = q.geometry!.coordinates!;
      const p = q.properties!;
      const bits: string[] = [];
      if (typeof depth === 'number' && Number.isFinite(depth)) bits.push(`depth ${Math.round(depth)} km`);
      if (typeof p.time === 'number') bits.push(new Date(p.time).toUTCString());
      return {
        lat,
        lng,
        label: `M${p.mag!.toFixed(1)} — ${p.place || 'unknown location'}`,
        ...(bits.length ? { description: bits.join(' · ') } : {})
      };
    });

/** How far around a place counts as "there": a town, and the middle of a whole country. */
const NEAR_KM = 300;
const COUNTRY_KM = 1_000;
const MOST = 10;

export const earthquakesTool: ChatTool = {
  name: 'earthquakes',
  description:
    'Get recent earthquakes from USGS — magnitude, location, time and a map: the strongest worldwide, or those around one place. Use for "recent earthquakes", "any earthquakes in X" (always with `near`), or seismic activity questions.',
  parameters: {
    type: 'object',
    properties: {
      near: { type: 'string', description: 'Only around this place: a city, region or country. Without it the whole world is asked, and an earthquake in one place can be missing.' },
      minMagnitude: { type: 'number', description: 'Minimum magnitude (default 4.5, and 2.5 with `near`).' },
      days: { type: 'number', description: 'How many days back to search (default 1, max 30).' }
    }
  },
  execute: async (args, signal) => {
    const near = typeof args?.near === 'string' ? args.near.trim().slice(0, 120) : '';
    const minMag = typeof args?.minMagnitude === 'number' && args.minMagnitude > 0 ? args.minMagnitude : near ? 2.5 : 4.5;
    const days = Math.min(30, Math.max(1, typeof args?.days === 'number' ? Math.floor(args.days) : 1));
    const start = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 19);
    const lately = days === 1 ? 'in the last 24 hours' : `in the last ${days} days`;
    try {
      const at = near ? await locate(near, signal) : null;
      if (at?.status === 'none') return { content: `No place called "${near}" was found, so earthquakes around it were not looked up. Ask which place they mean, or try again with the country.`, failure: 'empty', notice: { level: 'warn', message: `No place called "${near}" was found.` } };
      if (at?.status === 'down') return notAnswered({ source: 'The place search', title: `Look for earthquakes near ${near}`, search: `recent earthquakes near ${near} USGS` }, new Error(at.reason), signal);
      const km = at?.spot.isCountry ? COUNTRY_KM : NEAR_KM;
      const where = at ? ` within ${km.toLocaleString('en-US')} km of ${at.spot.isCountry ? 'the middle of ' : ''}${at.spot.label}` : ' worldwide';
      const circle = at ? `&latitude=${at.spot.lat.toFixed(3)}&longitude=${at.spot.lng.toFixed(3)}&maxradiuskm=${km}` : '';
      const d = await fetchJson<{ features?: QuakeFeature[] }>(
        `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${start}&minmagnitude=${minMag}&orderby=magnitude&limit=${MOST}${circle}`,
        { signal }
      );
      const quakes = (d.features || []).filter((f) => f.properties?.mag != null).slice(0, MOST);
      const small = minMag < 4 && at?.spot.countryCode !== 'US' ? ' The USGS lists small earthquakes mainly in the United States; elsewhere weaker ones can be missing.' : '';
      // An answer, not a failure: the network looked and there were none.
      if (!quakes.length) return { content: `The USGS lists no earthquakes of magnitude ${minMag} or more${where} ${lately}.${small}`, citations: [{ url: 'https://earthquake.usgs.gov/earthquakes/map/', title: 'USGS earthquake map' }] };
      const most = quakes.length === MOST ? `The ${MOST} strongest earthquakes` : 'Earthquakes';
      const content = `${most} of magnitude ${minMag} or more${where} ${lately}, strongest first.${quakes.length === MOST ? ` There may be more: do not say that a place had none because it is not here${near ? '' : ', ask again with `near`'}.` : ''}${small}\n${quakes
        .map((q) => {
          const p = q.properties!;
          return `• M${p.mag?.toFixed(1)} — ${p.place || 'unknown'}${p.time ? ` (${new Date(p.time).toUTCString()})` : ''}`;
        })
        .join('\n')}`;
      const markers = quakesToMarkers(quakes);
      return {
        content: markers.length ? `${content}\n(A quake map is shown to the user — don't repeat the list.)` : content,
        ...(markers.length ? { artifacts: [{ type: 'map', data: { title: at ? `Earthquakes around ${at.spot.label}` : 'Recent earthquakes', markers } }] } : {}),
        citations: quakes.filter((q) => q.properties?.url).map((q) => ({ url: q.properties!.url!, title: q.properties!.place }))
      };
    } catch (err) {
      return notAnswered({ source: 'The earthquake list', title: 'Look for recent earthquakes', search: `earthquakes of the last ${days === 1 ? 'day' : `${days} days`} USGS` }, err, signal);
    }
  }
};

// --- NASA Astronomy Picture of the Day ------------------------------------------
export const nasaApodTool: ChatTool = {
  name: 'nasa_apod',
  description:
    'Get NASA\'s Astronomy Picture of the Day — a stunning space image (or video) with an expert explanation. Use for "astronomy picture of the day", a space image, or "what is the APOD".',
  parameters: {
    type: 'object',
    properties: { date: { type: 'string', description: 'Optional date YYYY-MM-DD (default today). Must be 1995-06-16 or later.' } }
  },
  execute: async (args, signal) => {
    const key = envKey('NASA_API_KEY') || 'DEMO_KEY';
    const date = typeof args?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date) ? `&date=${args.date}` : '';
    try {
      const d = await fetchJson<{ title?: string; explanation?: string; url?: string; hdurl?: string; media_type?: string; date?: string; copyright?: string }>(
        `https://api.nasa.gov/planetary/apod?api_key=${key}${date}`,
        { signal }
      );
      if (!d.title) return notFound({ source: 'NASA', title: 'Find the astronomy picture of the day', search: 'NASA astronomy picture of the day' });
      const content = `NASA APOD${d.date ? ` (${d.date})` : ''} — ${d.title}${d.copyright ? ` © ${d.copyright.trim()}` : ''}:\n${(d.explanation || '').slice(0, 500)}…\n${d.url || ''}`;
      const isImage = d.media_type !== 'video' && (d.url || d.hdurl);
      return {
        content,
        // Not every picture is NASA's own: the photographer is named where the picture is.
        ...(isImage ? { images: [{ url: d.hdurl || d.url!, title: d.title, source: d.copyright ? `© ${d.copyright.replace(/\s+/g, ' ').trim().slice(0, 80)}, NASA APOD` : 'NASA APOD' }] } : {}),
        ...(d.url ? { citations: [{ url: d.url, title: d.title, ...(d.explanation ? { text: d.explanation, readAt: new Date().toISOString() } : {}), ...(d.date ? { publishedAt: d.date } : {}) }] } : {})
      };
    } catch (err) {
      return notAnswered({ source: 'NASA', title: 'Find the astronomy picture of the day', search: 'NASA astronomy picture of the day' }, err, signal);
    }
  }
};

export const SPACE_TOOLS: ChatTool[] = [issLocationTool, earthquakesTool, spaceLaunchesTool, nasaApodTool];
