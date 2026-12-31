// Every dated link the trip hands out, in one place. A link is a way to go and look: it is never shown as a price.
//
// Dates stay as {depart} {return} {adults} {departYYMMDD} ... and are written in by fillLink (shared/trip/when.ts)
// when the time slider moves. Names, codes and coordinates are written in here, encoded. Only address formats that
// several independent sources agree on are used; the rest (Airbnb, 12Go, Busbud, FlixBus, Grab) are left out,
// because a link that opens an empty page is worse than no link.

import type { TripBrief, TripLink, TripMode } from '../../../../shared/trip/types.js';

/** A place as links need it. A TripPlace fits as it is. */
export interface LinkPlace {
  name: string;
  region?: string;
  country?: string;
  countryCode?: string;
  lat?: number;
  lng?: number;
}

/** Text for an address. Braces would be read as a date slot, so they go. */
const enc = (s: string): string => encodeURIComponent(s.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim());
const IATA = /^[A-Z]{3}$/;
const code = (iata: string): string | null => {
  const c = iata.trim().toUpperCase();
  return IATA.test(c) ? c : null;
};
const hasPoint = (p: LinkPlace): p is LinkPlace & { lat: number; lng: number } =>
  Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat!) <= 90 && Math.abs(p.lng!) <= 180;
const round = (n: number): number => Math.round(n * 1e5) / 1e5;
const point = (p: { lat: number; lng: number }): string => `${round(p.lat)},${round(p.lng)}`;

/** "Cusco, Peru", "Portland, Maine, United States": what keeps a search out of the wrong town. */
export const placeWords = (p: LinkPlace | string): string => {
  if (typeof p === 'string') return p.trim();
  const name = p.name.trim();
  const region = p.region && p.region.toLowerCase() !== name.toLowerCase() ? [p.region] : [];
  const country = p.country && !name.toLowerCase().includes(p.country.toLowerCase()) ? [p.country] : [];
  return [name, ...region, ...country].join(', ');
};

/** The day of the trip a stop begins on (0 is the day they leave). Null when an earlier stop does not say how long it is; a town they only pass through says 0. */
export const dayOfStop = (brief: Pick<TripBrief, 'stops'>, index: number): number | null => {
  let day = 0;
  for (const stop of brief.stops.slice(0, index)) {
    if (stop.nights === undefined) return null;
    day += stop.nights;
  }
  return day;
};

/** A date slot: the first day, the last day, or so many days after leaving. */
type DaySlot = 'depart' | 'return' | number;
const slot = (day: DaySlot, short = false): string => {
  const name = typeof day === 'number' ? (day > 0 ? `day${Math.min(60, Math.round(day))}` : 'depart') : day;
  return `{${name}${short ? 'YYMMDD' : ''}}`;
};

// -------------------------------------------------------------- flights ------

export type FlightWay =
  /** Out on the first day, back on the last. */
  | 'round'
  /** One way, on the first day away. */
  | 'out'
  /** One way, on the day they come home. */
  | 'back';

/**
 * Fare searches between two airports for the chosen dates. Empty when a code is not an airport code. `day` makes it one
 * way on a day in the middle of the trip (days after leaving).
 */
export const flightLinks = (fromIata: string, toIata: string, opts: { way?: FlightWay; day?: number } = {}): TripLink[] => {
  const from = code(fromIata);
  const to = code(toIata);
  if (!from || !to || from === to) return [];
  const way = opts.way ?? 'round';
  const round = way === 'round' && opts.day === undefined;
  const on: DaySlot = opts.day ?? (way === 'back' ? 'return' : 'depart');
  const day = slot(on);
  const words = enc(`Flights from ${from} to ${to} on`);
  const path = round ? '{depart}/{return}' : day;
  return [
    {
      label: 'Fares for these dates',
      provider: 'Google Flights',
      template: `https://www.google.com/travel/flights?q=${words}%20${day}${round ? '%20through%20{return}' : ''}&hl=en`,
      note: 'Check the dates and the number of travellers there.'
    },
    {
      label: 'Fares for these dates',
      provider: 'Skyscanner',
      template: `https://www.skyscanner.net/transport/flights/${from.toLowerCase()}/${to.toLowerCase()}/${slot(on, true)}/${round ? '{returnYYMMDD}/' : ''}?adultsv2={adults}&cabinclass=economy&rtn=${round ? 1 : 0}`,
      note: 'Opens with your dates and adults filled in.'
    },
    {
      label: 'Fares for these dates',
      provider: 'Kayak',
      template: `https://www.kayak.com/flights/${from}-${to}/${path}?sort=price_a`,
      note: 'Opens for one adult, cheapest first.'
    },
    {
      label: 'Fares for these dates',
      provider: 'Momondo',
      template: `https://www.momondo.com/flight-search/${from}-${to}/${path}?sort=price_a`,
      note: 'Opens for one adult, cheapest first.'
    }
  ];
};

// ---------------------------------------------------------------- stays ------

/**
 * Rooms for the chosen dates: a named hotel (with its town) or a whole place. With several stops, `from` and `to` are the
 * days this stop begins and ends on (dayOfStop), so the link does not ask for the whole trip in one town.
 */
export const stayLinks = (place: LinkPlace | string, opts: { hotel?: string; children?: number; rooms?: number; from?: number | null; to?: number | null } = {}): TripLink[] => {
  const where = opts.hotel ? `${opts.hotel}, ${placeWords(place)}` : placeWords(place);
  if (!where) return [];
  const children = Math.max(0, Math.min(10, Math.round(opts.children ?? 0)));
  const rooms = Math.max(1, Math.min(9, Math.round(opts.rooms ?? 1)));
  return [
    {
      label: opts.hotel ? 'Price for these dates' : 'Rooms for these dates',
      provider: 'Booking.com',
      template: `https://www.booking.com/searchresults.html?ss=${enc(where)}&checkin=${slot(opts.from ?? 'depart')}&checkout=${slot(opts.to ?? 'return')}&group_adults={adults}&no_rooms=${rooms}&group_children=${children}`,
      note: children ? "Add the children's ages there." : 'Opens with your dates filled in.'
    },
    {
      label: opts.hotel ? 'Reviews and photos' : 'Hotels on the map',
      provider: 'Google Maps',
      template: `https://www.google.com/maps/search/?api=1&query=${enc(opts.hotel ? where : `hotels in ${where}`)}`
    }
  ];
};

// ----------------------------------------------------------------- maps ------

/** One place on the map. A name with its town opens the place itself; bare coordinates only drop a pin. */
export const mapLink = (place: LinkPlace | string, opts: { placeId?: string } = {}): TripLink => {
  const words = placeWords(place);
  const query = words || (typeof place !== 'string' && hasPoint(place) ? point(place) : '');
  const id = opts.placeId ? `&query_place_id=${enc(opts.placeId)}` : '';
  return { label: 'Open the map', provider: 'Google Maps', template: `https://www.google.com/maps/search/?api=1&query=${enc(query)}${id}` };
};

/** An OpenStreetMap object, the page a keyless result came from. */
export const osmLink = (type: 'node' | 'way' | 'relation', id: number | string): TripLink => ({
  label: 'See the map entry',
  provider: 'OpenStreetMap',
  template: `https://www.openstreetmap.org/${type}/${enc(String(id))}`
});

export type DirectionsMode = 'driving' | 'walking' | 'bicycling' | 'transit';
export const directionsMode = (mode: TripMode): DirectionsMode =>
  mode === 'walk' ? 'walking' : mode === 'bike' ? 'bicycling' : mode === 'train' || mode === 'bus' || mode === 'metro' || mode === 'ferry' || mode === 'shuttle' ? 'transit' : 'driving';

const DIRECTIONS_LABEL: Record<DirectionsMode, string> = {
  driving: 'Driving route', walking: 'Walking route', bicycling: 'Cycling route', transit: 'Public transport route'
};

/** The way between two places. A place with coordinates is sent as a point, so the map cannot pick a namesake. */
export const directionsLink = (from: LinkPlace | string | null, to: LinkPlace | string, mode: DirectionsMode = 'transit'): TripLink => {
  const end = (p: LinkPlace | string): string => (typeof p !== 'string' && hasPoint(p) ? point(p) : placeWords(p));
  // Without a start, the map starts from where the person is.
  const origin = from ? `&origin=${enc(end(from))}` : '';
  return {
    label: DIRECTIONS_LABEL[mode],
    provider: 'Google Maps',
    template: `https://www.google.com/maps/dir/?api=1${origin}&destination=${enc(end(to))}&travelmode=${mode}`
  };
};

// --------------------------------------------------------------- ground ------

/** The page Omio's own partner tool builds. It takes place names, so no station codes are needed. */
const OMIO = 'https://www.omio.com/links/626fa8a9-f982-43d0-ace9-9a13f6b14612';
const OMIO_MODE: Partial<Record<TripMode, string>> = { train: 'TRAIN', bus: 'BUS', ferry: 'FERRY' };

/** Where Omio sells tickets worth sending someone to: Europe, the United States and Canada. */
const OMIO_COUNTRIES = new Set(
  'AD AL AT BA BE BG CH CZ DE DK EE ES FI FR GB GR HR HU IE IT LI LT LU LV MC ME MK NL NO PL PT RO RS SE SI SK SM TR US CA'.split(' ')
);

/**
 * Trains, buses and ferries between two places. `day` is the date a dated link opens on: the first day, the last, or so
 * many days after leaving (dayOfStop). `middle` is a day nobody knows yet: it opens on the first and says so.
 */
export const groundLinks = (from: LinkPlace, to: LinkPlace, opts: { mode?: TripMode; day?: 'depart' | 'return' | 'middle' | number | null } = {}): TripLink[] => {
  const day = opts.day ?? 'middle';
  const out: TripLink[] = [];
  const known = (p: LinkPlace) => !!p.countryCode && OMIO_COUNTRIES.has(p.countryCode.toUpperCase());
  if (known(from) && known(to)) {
    const mode = opts.mode ? OMIO_MODE[opts.mode] : undefined;
    out.push({
      label: 'Times and tickets',
      provider: 'Omio',
      template: `${OMIO}?departurePosTerm=${enc(from.name)}&arrivalPosTerm=${enc(to.name)}&departureDate=${slot(day === 'middle' ? 'depart' : day)}${mode ? `&travelMode=${mode}` : ''}&locale=en`,
      note: day === 'middle' ? 'Opens on the first day of the trip: pick your day there.' : 'Opens with your date filled in.'
    });
  }
  out.push(
    {
      label: 'Compare every way',
      provider: 'Rome2Rio',
      // Its addresses join town and country with a dash: Cusco-Peru.
      template: `https://www.rome2rio.com/map/${rome(from)}/${rome(to)}`,
      note: 'No date is passed on.'
    },
    directionsLink(from, to, 'transit')
  );
  return out;
};
const rome = (p: LinkPlace): string => enc(placeWords(p).replace(/,\s*/g, '-').replace(/[/\\]/g, ' '));

// ---------------------------------------------------------------- rides ------

const LYFT_COUNTRIES = new Set(['US', 'CA']);
/** Where Yandex Go is the ride app, by its page in the app store. Uber does not run a service of its own there. */
const YANDEX_COUNTRIES = new Set(['RU', 'BY', 'KZ', 'KG', 'UZ', 'AM', 'GE', 'MD', 'RS']);

/**
 * Ride apps with both ends filled in, only the ones that publish how such a link is written and ask for no partner
 * code (Grab, Bolt, DiDi, Careem and Ola do not). Needs real coordinates at both ends; no price is ever shown for these.
 * Yandex Go: yandex.com/support/taxi-distr/en/api/deeplinks.
 */
export const rideLinks = (from: LinkPlace, to: LinkPlace): TripLink[] => {
  if (!hasPoint(from) || !hasPoint(to)) return [];
  const end = (p: LinkPlace & { lat: number; lng: number }) =>
    encodeURIComponent(JSON.stringify({ latitude: round(p.lat), longitude: round(p.lng), addressLine1: p.name.replace(/[{}]/g, ''), ...(p.country ? { addressLine2: p.country } : {}) }));
  if ([from, to].every((p) => YANDEX_COUNTRIES.has((p.countryCode ?? '').toUpperCase()))) {
    return [
      {
        label: 'Price a ride',
        provider: 'Yandex Go',
        template:
          `https://3.redirect.appmetrica.yandex.com/route?start-lat=${round(from.lat)}&start-lon=${round(from.lng)}&end-lat=${round(to.lat)}&end-lon=${round(to.lng)}` +
          '&ref=dreamstream&appmetrica_tracking_id=1178268795219780156&lang=en',
        note: 'Opens the app, or its page in the store.'
      }
    ];
  }
  const out: TripLink[] = [
    {
      label: 'Price a ride',
      provider: 'Uber',
      template: `https://m.uber.com/looking?pickup=${end(from)}&drop%5B0%5D=${end(to)}`,
      note: 'Uber says there whether it runs here.'
    }
  ];
  // Lyft only drives in the United States and Canada.
  if ([from, to].every((p) => LYFT_COUNTRIES.has((p.countryCode ?? '').toUpperCase()))) {
    out.push({
      label: 'Price a ride',
      provider: 'Lyft',
      template:
        `https://lyft.com/ride?id=lyft&pickup%5Blatitude%5D=${round(from.lat)}&pickup%5Blongitude%5D=${round(from.lng)}` +
        `&destination%5Blatitude%5D=${round(to.lat)}&destination%5Blongitude%5D=${round(to.lng)}`
    });
  }
  return out;
};
