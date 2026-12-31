import { describe, expect, it } from 'vitest';
import { fillLink } from '../../../../shared/trip/when.js';
import type { TripLink } from '../../../../shared/trip/types.js';
import { dayOfStop, directionsLink, directionsMode, flightLinks, groundLinks, mapLink, osmLink, placeWords, rideLinks, stayLinks } from './links.js';

const when = { start: '2027-04-12', nights: 6 };
const brief = { adults: 2 };
const fill = (l: TripLink) => fillLink(l, when, brief);
const by = (links: TripLink[], provider: string) => fill(links.find((l) => l.provider === provider)!);

const lisbon = { name: 'Lisbon', country: 'Portugal', countryCode: 'PT', lat: 38.7223, lng: -9.1393 };
const porto = { name: 'Porto', country: 'Portugal', countryCode: 'PT', lat: 41.1496, lng: -8.611 };
const cusco = { name: 'Cusco', country: 'Peru', countryCode: 'PE', lat: -13.517, lng: -71.978 };
const aguas = { name: 'Aguas Calientes', country: 'Peru', countryCode: 'PE', lat: -13.155, lng: -72.525 };
const chicago = { name: 'Chicago', country: 'United States', countryCode: 'US', lat: 41.88, lng: -87.63 };

describe('flight links', () => {
  it('writes both dates of a round trip the way each site reads them', () => {
    const links = flightLinks('ord', ' LIS ');
    expect(by(links, 'Google Flights')).toBe('https://www.google.com/travel/flights?q=Flights%20from%20ORD%20to%20LIS%20on%202027-04-12%20through%202027-04-18&hl=en');
    expect(by(links, 'Skyscanner')).toBe('https://www.skyscanner.net/transport/flights/ord/lis/270412/270418/?adultsv2=2&cabinclass=economy&rtn=1');
    expect(by(links, 'Kayak')).toBe('https://www.kayak.com/flights/ORD-LIS/2027-04-12/2027-04-18?sort=price_a');
    expect(by(links, 'Momondo')).toBe('https://www.momondo.com/flight-search/ORD-LIS/2027-04-12/2027-04-18?sort=price_a');
  });
  it('goes one way on the first day, on the last, or on a day in between', () => {
    expect(by(flightLinks('ORD', 'LIS', { way: 'out' }), 'Kayak')).toBe('https://www.kayak.com/flights/ORD-LIS/2027-04-12?sort=price_a');
    expect(by(flightLinks('OPO', 'ORD', { way: 'back' }), 'Skyscanner')).toBe('https://www.skyscanner.net/transport/flights/opo/ord/270418/?adultsv2=2&cabinclass=economy&rtn=0');
    expect(by(flightLinks('LIS', 'FNC', { day: 4 }), 'Skyscanner')).toContain('/lis/fnc/270416/?');
    expect(by(flightLinks('LIS', 'FNC', { day: 4 }), 'Google Flights')).toContain('on%202027-04-16&hl=en');
  });
  it('makes nothing from words that are not airport codes', () => {
    expect(flightLinks('Chicago', 'LIS')).toEqual([]);
    expect(flightLinks('LIS', 'lis')).toEqual([]);
  });
});

describe('stay links', () => {
  it('fills dates, adults, rooms and children', () => {
    expect(by(stayLinks(lisbon, { hotel: 'Casa & Co', children: 1, rooms: 2 }), 'Booking.com')).toBe(
      'https://www.booking.com/searchresults.html?ss=Casa%20%26%20Co%2C%20Lisbon%2C%20Portugal&checkin=2027-04-12&checkout=2027-04-18&group_adults=2&no_rooms=2&group_children=1'
    );
  });
  it('asks only for the nights spent at that stop', () => {
    const two = { stops: [{ ...lisbon, key: 'a', nights: 4 }, { ...porto, key: 'b', nights: 2 }] };
    const from = dayOfStop(two, 1);
    expect(from).toBe(4);
    const url = by(stayLinks(porto, { from, to: 6 }), 'Booking.com')!;
    expect(url).toContain('checkin=2027-04-16&checkout=2027-04-18');
    expect(by(stayLinks(lisbon, { from: 0, to: from }), 'Booking.com')).toContain('checkin=2027-04-12&checkout=2027-04-16');
    expect(dayOfStop({ stops: [{ ...lisbon, key: 'a' }, { ...porto, key: 'b' }] }, 1)).toBeNull();
  });
  it('never runs past the way home when the stay is made shorter', () => {
    const link = stayLinks(porto, { from: 4 })[0];
    expect(fillLink(link, { start: '2027-04-12', nights: 3 }, brief)).toContain('checkin=2027-04-15&checkout=2027-04-15');
  });
});

describe('ground, ride and map links', () => {
  it('sends a dated ticket search only where the seller works', () => {
    expect(by(groundLinks(lisbon, porto, { mode: 'train', day: 4 }), 'Omio')).toBe(
      'https://www.omio.com/links/626fa8a9-f982-43d0-ace9-9a13f6b14612?departurePosTerm=Lisbon&arrivalPosTerm=Porto&departureDate=2027-04-16&travelMode=TRAIN&locale=en'
    );
    expect(groundLinks(lisbon, porto)[0].note).toMatch(/pick your day/);
    expect(groundLinks(cusco, aguas).map((l) => l.provider)).toEqual(['Rome2Rio', 'Google Maps']);
  });
  it('names the country so the right town opens', () => {
    expect(by(groundLinks(cusco, aguas), 'Rome2Rio')).toBe('https://www.rome2rio.com/map/Cusco-Peru/Aguas%20Calientes-Peru');
    expect(placeWords({ name: 'Peru Rail station, Peru', country: 'Peru' })).toBe('Peru Rail station, Peru');
    // The country alone does not say which Portland.
    expect(placeWords({ name: 'Portland', region: 'Maine', country: 'United States' })).toBe('Portland, Maine, United States');
    expect(placeWords({ name: 'New York', region: 'New York', country: 'United States' })).toBe('New York, United States');
  });
  it('fills in both ends of a ride, and offers Lyft only in the United States and Canada', () => {
    expect(rideLinks(cusco, aguas).map((l) => l.provider)).toEqual(['Uber']);
    const ohare = { ...chicago, name: "O'Hare", lat: 41.98, lng: -87.9 };
    const rides = rideLinks(ohare, chicago);
    expect(rides.map((l) => l.provider)).toEqual(['Uber', 'Lyft']);
    const uber = new URL(fill(rides[0])!);
    expect(JSON.parse(uber.searchParams.get('pickup')!)).toEqual({ latitude: 41.98, longitude: -87.9, addressLine1: "O'Hare", addressLine2: 'United States' });
    expect(JSON.parse(uber.searchParams.get('drop[0]')!)).toMatchObject({ latitude: 41.88, longitude: -87.63 });
    expect(new URL(fill(rides[1])!).searchParams.get('destination[longitude]')).toBe('-87.63');
    expect(rideLinks({ name: 'Nowhere' }, chicago)).toEqual([]);
  });
  it('offers the app that runs there where Uber does not', () => {
    const almaty = { name: 'Almaty', country: 'Kazakhstan', countryCode: 'KZ', lat: 43.2389, lng: 76.8897 };
    const airport = { ...almaty, name: 'Almaty International Airport', lat: 43.3521, lng: 77.0405 };
    const [ride, ...rest] = rideLinks(airport, almaty);
    expect(rest).toEqual([]);
    expect(ride.provider).toBe('Yandex Go');
    const url = new URL(fill(ride)!);
    expect(['start-lat', 'start-lon', 'end-lat', 'end-lon'].map((k) => url.searchParams.get(k))).toEqual(['43.3521', '77.0405', '43.2389', '76.8897']);
  });
  it('opens a place by its name and a way by its mode', () => {
    expect(fill(mapLink({ ...lisbon, name: 'Belém Tower' }, { placeId: 'abc' }))).toBe('https://www.google.com/maps/search/?api=1&query=Bel%C3%A9m%20Tower%2C%20Portugal&query_place_id=abc');
    expect(fill(directionsLink(lisbon, porto, directionsMode('train')))).toBe('https://www.google.com/maps/dir/?api=1&origin=38.7223%2C-9.1393&destination=41.1496%2C-8.611&travelmode=transit');
    expect(fill(directionsLink(null, 'Porto', 'walking'))).toBe('https://www.google.com/maps/dir/?api=1&destination=Porto&travelmode=walking');
    expect(fill(osmLink('node', 42))).toBe('https://www.openstreetmap.org/node/42');
  });
});

it('gives only https links that need nothing but the dates and the party', () => {
  const all = [...flightLinks('ORD', 'LIS'), ...stayLinks('Lisbon {depart}'), ...groundLinks(lisbon, porto), ...rideLinks(chicago, chicago), mapLink('Lisbon')];
  for (const l of all) {
    expect(fill(l), l.provider).toMatch(/^https:\/\//);
    expect(l.provider).toBeTruthy();
  }
  // A place name cannot smuggle a date slot in.
  expect(stayLinks('Lisbon {depart}')[0].template).toContain('ss=Lisbon%20depart&');
});
