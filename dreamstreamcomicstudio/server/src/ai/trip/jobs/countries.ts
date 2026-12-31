// Small things the calendar, entry and money specialists share: they answer for countries, not for single stops.

import type { TripBrief, TripLink, TripPlace } from '../../../../../shared/trip/types.js';
import { countryName } from '../../../lib/travel/advisories.js';

export interface TripCountry {
  /** ISO 3166-1 alpha-2, when the place finder knew it. */
  code?: string;
  name: string;
  stops: TripPlace[];
}

/** Every country of the trip once, in the order of the stops. */
export const countriesOf = (brief: Pick<TripBrief, 'stops'>): TripCountry[] => {
  const out = new Map<string, TripCountry>();
  for (const stop of brief.stops) {
    const code = stop.countryCode?.toUpperCase();
    const name = (code && countryName(code)) || stop.country;
    if (!name) continue;
    const known = out.get(code ?? name);
    if (known) known.stops.push(stop);
    else out.set(code ?? name, { ...(code ? { code } : {}), name, stops: [stop] });
  }
  return [...out.values()];
};

/** The stop they spend the most nights at; the first when nobody said. */
export const mainStop = (brief: Pick<TripBrief, 'stops'>): TripPlace | undefined =>
  brief.stops.reduce<TripPlace | undefined>((best, s) => (!best || (s.nights ?? 0) > (best.nights ?? 0) ? s : best), undefined);

/** The one stop these are, for a gap that is about one place. */
export const onlyStop = (stops: TripPlace[]): { placeKey?: string } => (new Set(stops.map((s) => s.key)).size === 1 ? { placeKey: stops[0].key } : {});

/** "Cusco, Peru", "Portland, Maine, United States". A place that is its own country is named once. */
export const placeName = (p: TripPlace): string => [p.name, ...[p.region, p.country].filter((s) => s && s !== p.name)].join(', ');

/** The name inside a sentence: "the United States", "Peru". */
export const withThe = (country: string): string =>
  /^(?:United|Netherlands|Philippines|Bahamas|Maldives|Gambia|Seychelles|Comoros|Dominican Republic|Central African|Vatican|Isle of)|(?:Islands|Territories)$/.test(country) ? `the ${country}` : country;

/** "Peru, Bolivia and Chile". */
export const joined = (list: string[]): string => (list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

/** Lower case with dashes, for the key of an item. */
export const slug = (s: string): string =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

export const searchLink = (label: string, words: string): TripLink => ({
  label,
  provider: 'Google',
  template: `https://www.google.com/search?q=${encodeURIComponent(words)}`
});

/** What `work` gives, or `instead` when it takes longer than `ms`: a slow page never costs what is already found. */
export const inTime = <T, U>(work: Promise<T>, ms: number, instead: U): Promise<T | U> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<U>((done) => {
      timer = setTimeout(() => done(instead), Math.max(0, ms));
    })
  ]).finally(() => clearTimeout(timer));
};
