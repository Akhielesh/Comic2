// A flight that changes planes in a country the trip does not visit has a border of its own: some passports need a
// visa even to wait there. Nobody looks that up, so the board says so, by the airports of the flights it shows.

import type { TripBoardData, TripGap } from '../../../../shared/trip/types.js';
import { airportByCode } from '../../lib/airports.js';
import { countryName } from '../../lib/travel/advisories.js';
import { joined, withThe } from './jobs/countries.js';

export const transitGap = (board: Pick<TripBoardData, 'brief' | 'legs'>): TripGap | null => {
  const { brief } = board;
  const known = new Set([brief.origin?.countryCode, ...brief.stops.map((s) => s.countryCode), ...(brief.passports ?? [])].filter(Boolean).map((c) => c!.toUpperCase()));
  const places = new Map<string, string>();
  for (const option of board.legs.flatMap((l) => l.options)) {
    for (const { at } of option.mode === 'flight' ? (option.layovers ?? []) : []) {
      const port = airportByCode(at);
      if (port && !known.has(port.country.toUpperCase())) places.set(at, port.country.toUpperCase());
    }
  }
  if (!places.size) return null;
  const countries = [...new Set(places.values())].map((c) => withThe((countryName(c) ?? c).replace(/ SAR China$/, ''))).slice(0, 4);
  const where = joined(countries);
  return {
    key: 'gap-transit', section: 'entry',
    text: `Some of these flights change planes in ${where}. Whether your passport needs a visa to change there was not looked up: check it before you book.`,
    links: [{ label: 'Transit visa', provider: 'Google', template: `https://www.google.com/search?q=${encodeURIComponent(`airport transit visa ${countries[0]} which passports need one official`)}` }]
  };
};
