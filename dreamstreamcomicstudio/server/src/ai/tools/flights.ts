// search_flights: fares for one route and exact dates.
//
// Ignav comes first (live fares, IGNAV_API_KEY). Travelpayouts stands in (fares travellers have seen in the last days,
// TRAVELPAYOUTS_TOKEN, shown as such). Without an answer the card holds a link that opens the exact route and dates on
// a fare site: a price is never taken from web search, whose snippets are about other days.
// Every price says what it covers: per person, round trip or one way.

import type { FlightLegTimes, FlightOffer, FlightResultsArtifact } from '../../../../apiTypes.js';
import { fillLink, isDay } from '../../../../shared/trip/when.js';
import { airlineName, connectionsOf, minutesWords, partyOf, partyWords, type Fare, type FareLeg, type FareMiss } from '../../lib/travel/fares.js';
import { ignavFares, ignavOn, type Cabin } from '../../lib/travel/ignav.js';
import { seenFares, travelpayoutsOn, type SeenFare } from '../../lib/travel/travelpayouts.js';
import { flightLinks } from '../trip/links.js';
import type { ChatTool, ToolExecResult } from './types.js';

const MAX_OFFERS = 6;
/** The chat waits 20 s for this tool (toolDeadline.ts). Stopping sooner leaves time to give the link at least. */
const SOFT_LIMIT_MS = 16_000;

/** The fare search for these days, to open in a browser. */
export const googleFlightsUrl = (origin: string, dest: string, date: string, returnDate?: string): string => {
  const link = flightLinks(origin, dest, { way: returnDate ? 'round' : 'out' }).find((l) => l.provider === 'Google Flights');
  const nights = returnDate ? Math.round((Date.parse(returnDate) - Date.parse(date)) / 86_400_000) : 0;
  return (link && fillLink(link, { start: date, nights }, { adults: 1 })) ?? 'https://www.google.com/travel/flights?hl=en';
};

const layoversOf = (leg: FareLeg): string[] =>
  connectionsOf(leg).map((c) => `${minutesWords(c.minutes)} in ${c.next ? `${c.at}, then on from ${c.next}` : c.at}${c.overnight ? ' overnight' : ''}`);

const timesOf = (leg: FareLeg): FlightLegTimes => {
  const first = leg.segments[0];
  const last = leg.segments[leg.segments.length - 1];
  const layovers = layoversOf(leg);
  const flightNumbers = leg.segments.map((s) => s.flight).filter((f): f is string => !!f);
  return {
    ...(leg.minutes ? { durationMinutes: leg.minutes } : {}),
    stops: leg.stops,
    ...(layovers.length ? { layovers } : {}),
    ...(first.departs ? { departTime: first.departs } : {}),
    ...(last.arrives ? { arriveTime: last.arrives } : {}),
    ...(first.departTz ? { departTz: first.departTz } : {}),
    ...(last.arriveTz ? { arriveTz: last.arriveTz } : {}),
    departCode: first.from,
    arriveCode: last.to,
    ...(flightNumbers.length ? { flightNumbers } : {})
  };
};

/** One fare as the card shows it: one person's share, and what it covers. */
export const toFlightOffer = (fare: Fare, party: { people: number; words: string }, checkedAt: string): FlightOffer | null => {
  const [out, back] = fare.legs;
  // The card sorts by time, so a journey of unknown length cannot be on it.
  if (!out?.minutes) return null;
  return {
    airline: out.airline,
    ...(out.airlineCode ? { airlineCode: out.airlineCode } : {}),
    price: Math.round((fare.total / party.people) * 100) / 100,
    currency: fare.currency,
    covers: `${back ? 'round trip' : 'one way'} per person${party.people > 1 ? `, one share of the price for ${party.words}` : ''}${fare.confirmed ? '' : ', to be confirmed when booking'}`,
    ...timesOf(out),
    stops: out.stops,
    durationMinutes: out.minutes,
    ...(back ? { returnLeg: timesOf(back) } : {}),
    ...(fare.bags ? { bags: fare.bags } : {}),
    provider: 'Ignav',
    checkedAt
  };
};

/** A fare a traveller has seen for the same days. */
export const seenOffer = (f: SeenFare, origin: string, destination: string, checkedAt: string): FlightOffer | null => {
  if (!f.minutes || f.stops === undefined || !f.airlineCode) return null;
  return {
    airline: airlineName(f.airlineCode),
    airlineCode: f.airlineCode,
    price: f.price,
    currency: f.currency,
    covers: `${f.back ? 'round trip' : 'one way'} for one adult, as a traveller has seen it lately`,
    durationMinutes: f.minutes,
    stops: f.stops,
    ...(f.departs ? { departTime: f.departs } : {}),
    departCode: f.from ?? origin,
    arriveCode: f.to ?? destination,
    ...(f.flight ? { flightNumbers: [f.flight] } : {}),
    ...(f.back
      ? {
          returnLeg: {
            ...(f.returnMinutes ? { durationMinutes: f.returnMinutes } : {}), ...(f.returnStops !== undefined ? { stops: f.returnStops } : {}), ...(f.returns ? { departTime: f.returns } : {}), departCode: f.to ?? destination, arriveCode: f.from ?? origin
          }
        }
      : {}),
    ...(f.url ? { url: f.url } : {}),
    provider: 'Aviasales',
    checkedAt
  };
};

const IATA = /^[A-Z]{3}$/;
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const CABINS: Record<string, Cabin> = { ECONOMY: 'economy', PREMIUM_ECONOMY: 'premium_economy', BUSINESS: 'business', FIRST: 'first' };

const legLine = (l: FlightLegTimes): string =>
  [
    l.durationMinutes ? minutesWords(l.durationMinutes) : '',
    l.stops === undefined ? '' : l.stops === 0 ? 'nonstop' : `${l.stops} stop${l.stops > 1 ? 's' : ''}`,
    l.layovers ? `(${l.layovers.join(', ')})` : ''
  ].filter(Boolean).join(', ');
const offerLine = (o: FlightOffer): string =>
  `${o.airline}: ${o.currency} ${o.price} (${o.covers}), ${legLine(o)}${o.returnLeg && legLine(o.returnLeg) ? `; back ${legLine(o.returnLeg)}` : ''}`;

const WHY: Record<FareMiss, string> = {
  no_key: 'No fare service is connected.',
  budget: "Today's share of fare searches is used up.",
  busy: 'The fare service did not answer.',
  refused: 'The fare service could not take this search.'
};

export const flightSearchTool: ChatTool = {
  name: 'search_flights',
  description:
    'Search airline fares for a route and exact dates (one way or round trip) and show a flight card: airline, price per person, total time, stops and layovers, cheapest first. Use whenever the user wants flight prices, deals or options between two places. Pass 3-letter IATA airport codes (resolve city names yourself, e.g. Washington Dulles is IAD, Bengaluru is BLR) and dates as YYYY-MM-DD. When no fare service answers, the card holds a link that opens the exact route and dates: say so and do not quote prices from web_search.',
  parameters: {
    type: 'object',
    properties: {
      origin: { type: 'string', description: '3-letter IATA origin airport code, e.g. "IAD".' },
      destination: { type: 'string', description: '3-letter IATA destination airport code, e.g. "BLR".' },
      departureDate: { type: 'string', description: 'Departure date, YYYY-MM-DD.' },
      returnDate: { type: 'string', description: 'Optional return date, YYYY-MM-DD (omit for one-way).' },
      adults: { type: 'number', description: 'Adults (default 1).' },
      children: { type: 'number', description: 'Children with a seat (default 0).' },
      nonStop: { type: 'boolean', description: 'Only non-stop flights.' },
      travelClass: { type: 'string', enum: ['ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST'] },
      market: { type: 'string', description: 'Two-letter country the ticket is bought in, e.g. "US". It decides the currency. Default US.' }
    },
    required: ['origin', 'destination', 'departureDate']
  },
  execute: async (args, signal): Promise<ToolExecResult> => {
    const origin = str(args?.origin).toUpperCase();
    const destination = str(args?.destination).toUpperCase();
    const departureDate = str(args?.departureDate);
    const returnDate = str(args?.returnDate) || undefined;
    if (!IATA.test(origin) || !IATA.test(destination) || origin === destination) {
      return { content: 'Flight search needs two different 3-letter IATA airport codes for origin and destination (e.g. IAD, BLR). Resolve the city names to codes and retry.' };
    }
    if (!isDay(departureDate)) return { content: 'Flight search needs a departure date as YYYY-MM-DD.' };
    if (returnDate && (!isDay(returnDate) || returnDate < departureDate)) return { content: 'The return date must be YYYY-MM-DD and not before the departure date.' };
    // Yesterday somewhere is still today elsewhere: only days that are over everywhere are refused.
    if (departureDate < new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)) {
      return { content: `${departureDate} is in the past. Ask the user for a future date.` };
    }

    const party = partyOf(Number(args?.adults) || 1, Number(args?.children) || 0);
    const cabin = CABINS[str(args?.travelClass).toUpperCase()] ?? 'economy';
    const nonstop = args?.nonStop === true;
    const market = str(args?.market) || undefined;
    const trip = `${origin} to ${destination}, ${returnDate ? `${departureDate} to ${returnDate}` : departureDate}`;
    const card: FlightResultsArtifact = {
      origin, destination, departureDate, returnDate, adults: party.people, offers: [],
      searchUrl: googleFlightsUrl(origin, destination, departureDate, returnDate), live: false, asOf: new Date().toISOString()
    };
    const show = (data: FlightResultsArtifact) => [{ type: 'flight_results' as const, data }];

    // What travellers have seen is economy for one adult; it says nothing about another cabin. It is free and quick, so
    // it is asked at the same time and read only when there is no live fare.
    const seen = travelpayoutsOn() && cabin === 'economy'
      ? seenFares({ from: origin, to: destination, market, depart: departureDate, ...(returnDate ? { back: returnDate } : {}), nonstop }, signal)
      : null;
    seen?.catch(() => undefined);

    let why: FareMiss = 'no_key';
    let nobodyFlies = false;
    if (ignavOn()) {
      const legs = [{ from: origin, to: destination, date: departureDate }, ...(returnDate ? [{ from: destination, to: origin, date: returnDate }] : [])];
      const soft = AbortSignal.timeout(SOFT_LIMIT_MS);
      const r = await ignavFares({ legs, adults: party.adults, children: party.children, cabin, nonstop, market }, signal ? AbortSignal.any([signal, soft]) : soft).catch((err: unknown) => {
        if (signal?.aborted) throw err;
        return { ok: false as const, why: 'busy' as const };
      });
      if (r.ok === true) {
        const said = { people: party.people, words: partyWords(party) };
        const offers = r.fares.map((f) => toFlightOffer(f, said, r.checkedAt)).filter((o): o is FlightOffer => !!o).slice(0, MAX_OFFERS);
        if (offers.length) {
          return {
            content: `Live fares ${trip}, cheapest first, checked ${r.checkedAt}:\n${offers.map(offerLine).join('\n')}\n\nA flight card with these fares is shown. Prices are per person. Add a short read of the trade-offs (cheapest against quickest); do not restate every row.`,
            artifacts: show({ ...card, offers, live: true, asOf: r.checkedAt }),
            citations: [{ url: 'https://ignav.com/', title: 'Ignav live fare search' }]
          };
        }
        nobodyFlies = !r.fares.length;
      } else why = r.why;
    }

    if (seen) {
      const r = await seen;
      if (r.ok === true) {
        const offers = r.fares
          .filter((f) => f.depart === departureDate && (f.back ?? undefined) === returnDate)
          .map((f) => seenOffer(f, origin, destination, r.checkedAt))
          .filter((o): o is FlightOffer => !!o)
          .slice(0, MAX_OFFERS);
        if (offers.length) {
          return {
            content: `Fares travellers have seen lately for ${trip} (not live, one adult, economy):\n${offers.map(offerLine).join('\n')}\n\nA flight card with these fares is shown. Say that they were seen in the last days and may have changed, and that the link opens the current ones.`,
            artifacts: show({ ...card, offers }),
            citations: offers.filter((o) => o.url).slice(0, 1).map((o) => ({ url: o.url!, title: 'Aviasales' }))
          };
        }
      } else if (why === 'no_key') why = r.why;
    }

    const reason = nobodyFlies ? `The fare service has nothing for these ${nonstop ? 'nonstop ' : ''}dates.` : WHY[why];
    return {
      content: `${reason} There is no checked fare for ${trip}. A card with a link that opens this exact route and these dates is shown. Do NOT quote prices or airlines from web_search for this: those are about other dates and would mislead. Tell the user in one sentence to open the card for current fares${nobodyFlies ? ', and suggest nearby dates or airports' : ''}.`,
      artifacts: show(card),
      notice:
        why === 'no_key' && !nobodyFlies
          ? { level: 'info', message: 'No fare service is connected, so the card links to live fares instead.', fix: 'Set IGNAV_API_KEY (ignav.com) or TRAVELPAYOUTS_TOKEN (travelpayouts.com).' }
          : { level: 'info', message: reason }
    };
  }
};

export const FLIGHT_TOOLS: ChatTool[] = [flightSearchTool];
