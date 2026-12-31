// Cities of 100,000 people and more, and every capital, by name. No network: the list is part of the server
// (scripts/cities.mjs, from GeoNames, CC BY 4.0), so a well-known place still has a position, a clock and a forecast
// while the map service is away.

import { CITY_ROWS } from '../../data/cities.js';
import { countryCodeOf } from '../../ai/trip/place.js';
import { plain } from '../../ai/trip/read.js';

export const CITIES_CREDIT = { url: 'https://www.geonames.org', title: 'City positions: GeoNames (CC BY 4.0)' };

export interface City {
  name: string;
  /** ISO 3166-1 alpha-2. */
  countryCode: string;
  /** Two letters, United States only. */
  state?: string;
  lat: number;
  lng: number;
  /** Thousands of people. */
  people: number;
}

/** What people write, where the list has another name. */
const ALSO: Record<string, string> = {
  'new york': 'new york city', nyc: 'new york city', washington: 'washington d c', 'washington dc': 'washington d c', la: 'los angeles', sf: 'san francisco',
  cologne: 'koln', nuremberg: 'nurnberg', hanover: 'hannover', geneva: 'geneve', antwerp: 'antwerpen', seville: 'sevilla', gothenburg: 'goteborg',
  'quebec city': 'quebec', calcutta: 'kolkata', bangalore: 'bengaluru', bombay: 'mumbai', madras: 'chennai', kiev: 'kyiv', saigon: 'ho chi minh city',
  rangoon: 'yangon', macao: 'macau', marrakech: 'marrakesh', cuzco: 'cusco', astana: 'nur sultan', 'tel aviv yafo': 'tel aviv', 'den haag': 'the hague',
  krakow: 'krakow', cracow: 'krakow', 'st petersburg': 'saint petersburg', frankfurt: 'frankfurt am main', ghent: 'gent', odesa: 'odessa', cebu: 'cebu city',
  ulaanbaatar: 'ulan bator'
};
const US_STATES = new Map(
  ('AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|' +
    'IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|' +
    'MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|' +
    'PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|' +
    'WI Wisconsin|WY Wyoming')
    .split('|')
    .map((s) => [plain(s.slice(3)), s.slice(0, 2)] as const)
);
const stateOf = (words: string): string | undefined => US_STATES.get(plain(words)) ?? (/^[A-Za-z]{2}$/.test(words.trim()) && [...US_STATES.values()].includes(words.trim().toUpperCase()) ? words.trim().toUpperCase() : undefined);

let list: City[] | null = null;
/** Read on first use, largest city first. */
const cities = (): City[] => {
  list ??= CITY_ROWS.split('\n')
    .map((row) => {
      const [name, countryCode, state, lat, lng, people] = row.split('|');
      return { name, countryCode, ...(state ? { state } : {}), lat: Number(lat), lng: Number(lng), people: Number(people) };
    })
    .sort((a, b) => b.people - a.people);
  return list;
};
/** The listed cities of a country, largest first. */
export const citiesOf = (countryCode: string): City[] => cities().filter((c) => c.countryCode === countryCode);

let byName: Map<string, City[]> | null = null;
const named = (name: string): City[] => {
  if (!byName) {
    byName = new Map();
    for (const city of cities()) byName.set(plain(city.name), [...(byName.get(plain(city.name)) ?? []), city]);
  }
  const key = plain(name);
  return byName.get(ALSO[key] ?? key) ?? [];
};

/** A name alone means the largest city of that name only when no other comes near it. */
const CLEARLY_LARGER = 3;

/**
 * The city some words mean: "Lyon", "Lyon, France", "Portland, OR". `exact` when a country or state was written and one
 * city fits it. Null when the list has none, or when the name alone could be two cities of like size. Pure.
 */
export const findCity = (text: string): { city: City; exact: boolean } | null => {
  const [name, ...rest] = text.split(',').map((s) => s.trim()).filter(Boolean);
  if (!name) return null;
  const all = named(name);
  if (!all.length) return null;
  if (!rest.length) return all.length === 1 || all[0].people >= all[1].people * CLEARLY_LARGER ? { city: all[0], exact: false } : null;
  const fits = all.filter((c) =>
    rest.every((words) => {
      const state = stateOf(words);
      const cc = countryCodeOf(words) ?? (/^[A-Z]{2}$/.test(words) && !state ? words : null);
      // "Georgia" is a state and a country: either may be meant.
      return (!!state && c.state === state) || (!!cc && c.countryCode === cc);
    })
  );
  return fits.length === 1 ? { city: fits[0], exact: true } : null;
};

/** "OH" for "Ohio" or "OH", nothing for words that are no US state. */
export const usStateOf = (words: string | undefined): string | undefined => (words ? stateOf(words) : undefined);
/** "Ohio" for "OH". */
export const usStateName = (code: string): string | undefined => {
  const name = [...US_STATES].find(([, c]) => c === code)?.[0];
  return name?.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bOf\b/, 'of');
};

/** The names, and the letters that are not also a country's or a US state's. */
const PROVINCES = new Set(
  ('on ontario|qc quebec|bc british columbia|ab alberta|mb manitoba|sk saskatchewan|ns nova scotia|nb new brunswick|nt northwest territories|' +
    'prince edward island|newfoundland and labrador|newfoundland|yukon|nunavut').split('|').flatMap((s) => (/^[a-z]{2} /.test(s) ? [s.slice(3), ...(s.startsWith('sk') ? [] : [s.slice(0, 2)])] : [s]))
);
/** "Ontario" or "ON": London, Ontario is not in England, and the list of cities does not say so. */
export const inCanada = (words: string | undefined): boolean => !!words && PROVINCES.has(plain(words));
