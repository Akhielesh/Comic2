// What every fare service is turned into, and what can be read off a journey without guessing: stops, waits, nights.

import { agesOf, childrenInWords, seatsFor } from '../../../../shared/trip/ages.js';

export interface FareSegment {
  /** Two-letter airline code and number, "TP204". */
  flight?: string;
  /** Who flies it, when the service says. */
  operator?: string;
  from: string;
  to: string;
  /** Local clock at the airport, no zone: 2027-04-12T18:05:00. */
  departs?: string;
  arrives?: string;
  departTz?: string;
  arriveTz?: string;
  /** The same moments in UTC, when given. */
  departsUtc?: string;
  arrivesUtc?: string;
}

/** One direction of a journey. */
export interface FareLeg {
  airline: string;
  airlineCode?: string;
  minutes?: number;
  stops: number;
  segments: FareSegment[];
}

export interface Fare {
  /** What the service asks for everybody in `party`. */
  total: number;
  currency: string;
  /** The service checked the price just now. False: it says the price may have moved. */
  confirmed: boolean;
  legs: FareLeg[];
  /** Bags in the price for each person. Absent: the service does not say, which is not the same as none. */
  bags?: { cabin?: number; checked?: number };
}

/** Why a service gave no answer. `none` never appears here: an empty list is an answer. */
export type FareMiss = 'no_key' | 'budget' | 'busy' | 'refused';
export type FareReply<T> = ({ ok: true; checkedAt: string } & T) | { ok: false; why: FareMiss };

export interface Party {
  adults: number;
  children?: number;
  /** How old the children are, one age for each. */
  childAges?: number[];
}
/** The fare services take nine people at most. The ages count only while everybody is asked for. */
export const partyOf = (adults: number, children = 0, childAges?: number[]): { adults: number; children: number; people: number; childAges?: number[] } => {
  const a = Math.max(1, Math.min(9, Math.round(adults) || 1));
  const c = Math.max(0, Math.min(9 - a, Math.round(children) || 0));
  const ages = a === adults ? agesOf({ children: c, childAges }) : null;
  return { adults: a, children: c, people: a + c, ...(ages ? { childAges: ages } : {}) };
};
/** "2 adults and 1 child"; with ages "2 adults and 2 children aged 1 and 9, 1 of them on a lap". */
export const partyWords = (p: Party): string => {
  const ages = agesOf(p);
  const onLap = ages ? seatsFor(p.adults, ages).onLap : 0;
  return `${p.adults} ${p.adults === 1 ? 'adult' : 'adults'}${p.children ? ` and ${childrenInWords(p)}${onLap ? `, ${p.children === 1 ? '' : `${onLap} of them `}on a lap` : ''}` : ''}`;
};

/** The caller may leave; the shared request goes on for whoever else is waiting for it. */
export const leaveOn = async <T>(signal: AbortSignal | undefined, work: Promise<T>): Promise<T> => {
  if (!signal) return work;
  let stop: (() => void) | undefined;
  const left = new Promise<never>((_, reject) => {
    stop = () => reject(signal.reason ?? new DOMException('Stopped', 'AbortError'));
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
  // When the caller leaves, a later failure of the shared request has nobody to tell.
  work.catch(() => undefined);
  try {
    return await Promise.race([work, left]);
  } finally {
    if (stop) signal.removeEventListener('abort', stop);
  }
};

// ------------------------------------------------------------- journeys ------

export interface Connection {
  /** Where they wait. */
  at: string;
  /** Where the next flight leaves from, when it is another airport. */
  next?: string;
  minutes: number;
  /** At least five hours that include three in the morning. */
  overnight: boolean;
}

const clock = (local?: string): number => (local ? Date.parse(`${local.slice(0, 19)}Z`) : NaN);

/** The waits between flights. A wait that cannot be worked out from the times given is left out. */
export const connectionsOf = (leg: FareLeg): Connection[] => {
  const out: Connection[] = [];
  leg.segments.slice(0, -1).forEach((a, i) => {
    const b = leg.segments[i + 1];
    // Local clocks agree only inside one airport; between two, UTC has to say.
    const ms = a.arrivesUtc && b.departsUtc ? Date.parse(b.departsUtc) - Date.parse(a.arrivesUtc) : a.to === b.from ? clock(b.departs) - clock(a.arrives) : NaN;
    if (!Number.isFinite(ms) || ms <= 0) return;
    const minutes = Math.round(ms / 60_000);
    const start = clock(a.arrives);
    const three = Number.isFinite(start) ? Math.floor((start - 3 * 3_600_000) / 86_400_000) + 1 : NaN;
    const overnight = minutes >= 300 && three * 86_400_000 + 3 * 3_600_000 <= start + ms;
    out.push({ at: a.to, ...(b.from !== a.to ? { next: b.from } : {}), minutes, overnight });
  });
  return out;
};

/** "2 h 05 min". */
export const minutesWords = (min: number): string => {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? (m ? `${h} h ${String(m).padStart(2, '0')} min` : `${h} h`) : `${m} min`;
};

/** Airline names by their IATA code, for services that send only the code. A code not listed here is shown as it is. */
const AIRLINES: Record<string, string> = Object.fromEntries(
  (
    'AA American Airlines|AC Air Canada|AF Air France|AI Air India|AK AirAsia|AM Aeromexico|AR Aerolineas Argentinas|AS Alaska Airlines|AT Royal Air Maroc|AV Avianca|AY Finnair|AZ ITA Airways|A3 Aegean Airlines|' +
    'B6 JetBlue|BA British Airways|BG Biman Bangladesh Airlines|BR EVA Air|BT airBaltic|CA Air China|CI China Airlines|CM Copa Airlines|CX Cathay Pacific|CZ China Southern Airlines|D7 AirAsia X|DE Condor|DL Delta Air Lines|DY Norwegian|' +
    'EI Aer Lingus|EK Emirates|ET Ethiopian Airlines|EW Eurowings|EY Etihad Airways|F9 Frontier Airlines|FI Icelandair|FJ Fiji Airways|FR Ryanair|FZ flydubai|G3 Gol|G4 Allegiant Air|GA Garuda Indonesia|GF Gulf Air|H2 SKY Airline|HA Hawaiian Airlines|HU Hainan Airlines|HV Transavia|' +
    'IB Iberia|IX Air India Express|JA JetSMART|JL Japan Airlines|JQ Jetstar|JU Air Serbia|KE Korean Air|KL KLM|KQ Kenya Airways|KU Kuwait Airways|LA LATAM Airlines|LH Lufthansa|LO LOT Polish Airlines|LX SWISS|LY El Al|MH Malaysia Airlines|MS EgyptAir|MU China Eastern Airlines|' +
    'NH ANA|NK Spirit Airlines|NZ Air New Zealand|OS Austrian Airlines|OU Croatia Airlines|OZ Asiana Airlines|PC Pegasus Airlines|PG Bangkok Airways|PK Pakistan International Airlines|PR Philippine Airlines|QF Qantas|QR Qatar Airways|RJ Royal Jordanian|RO TAROM|' +
    'SA South African Airways|SK SAS|SN Brussels Airlines|SQ Singapore Airlines|SU Aeroflot|SV Saudia|TG Thai Airways|TK Turkish Airlines|TP TAP Air Portugal|TR Scoot|TS Air Transat|U2 easyJet|UA United Airlines|UL SriLankan Airlines|UX Air Europa|' +
    'VA Virgin Australia|VJ VietJet Air|VN Vietnam Airlines|VS Virgin Atlantic|VY Vueling|W6 Wizz Air|WN Southwest Airlines|WS WestJet|Y4 Volaris|5J Cebu Pacific|6E IndiGo'
  )
    .split('|')
    .map((row) => [row.slice(0, 2), row.slice(3)])
);
export const airlineName = (code: string): string => AIRLINES[code.toUpperCase()] ?? `Airline code ${code.toUpperCase()}`;
