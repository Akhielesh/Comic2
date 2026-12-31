// Ferries from Ferryhopper's public service for AI apps (MCP over HTTP, no key): sailings of one day with operator,
// times and price. Always shown with its name and its own booking link.
//
// Two traps. Its search answers any name with the closest-looking port (Prague becomes a port in Minnesota), so a
// place is only asked about when it stands in Ferryhopper's own port list, in the right country. And it names no
// currency; its euro prices are only trusted between euro countries.

import { readTextCapped } from '../../ai/tools/cappedBody.js';
import { TtlCache } from '../cache.js';
import { withProviderMeter } from '../providerUsage.js';
import { TRAVEL_USER_AGENT } from './post.js';

const MCP_URL = 'https://mcp.ferryhopper.com/mcp';
const TIMEOUT_MS = 6_000;
const MAX_BYTES = 4_000_000;
export const FERRY_CREDIT = 'Ferryhopper';

export interface FerryPlace {
  name: string;
  country?: string;
  countryCode?: string;
  tz?: string;
}

export interface Sailing {
  operator: string;
  vessel?: string;
  fromPort: string;
  toPort: string;
  /** Local clock at the port: "2027-07-15T07:00". */
  departs: string;
  arrives: string;
  minutes?: number;
  changes: number;
  /** Cheapest place on board for one adult, in euros. */
  euros?: number;
  link?: string;
}

// ------------------------------------------------------------------ rpc ------

interface Rpc {
  result?: { isError?: boolean; content?: { text?: string }[]; structuredContent?: Record<string, unknown> };
  error?: { message?: string };
}

/** The last answer in an event stream, or the body itself when it is plain JSON. */
export const parseRpc = (body: string): Rpc | null => {
  const frames = body.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim());
  for (const one of [...frames.reverse(), body]) {
    try {
      const data = JSON.parse(one) as Rpc;
      if (data && typeof data === 'object' && (data.result || data.error)) return data;
    } catch {
      // Not this one.
    }
  }
  return null;
};

const call = async (name: string, args: Record<string, unknown>): Promise<Rpc> =>
  withProviderMeter(MCP_URL, async () => {
    const res = await fetch(MCP_URL, {
      method: 'POST',
      redirect: 'error',
      headers: { 'User-Agent': TRAVEL_USER_AGENT, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(`mcp.ferryhopper.com returned ${res.status}`);
    }
    const rpc = parseRpc((await readTextCapped(res, MAX_BYTES)).text);
    if (!rpc || rpc.error) throw new Error('mcp.ferryhopper.com did not answer the question');
    return rpc;
  });

// ---------------------------------------------------------------- ports ------

interface Port {
  name: string;
  country: string;
}
/** Their guide asks clients to keep the port list for a day. In memory only. */
const portCache = new TtlCache<Port[]>(24 * 3_600_000, 1);

const fold = (s: string): string =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}(),-]+/gu, ' ').trim();

/** The names a port answers to: "SANTA LUCIA (PIAZZALE ROMA), VENICE" is Santa Lucia, Piazzale Roma and Venice. */
export const portNames = (port: string): string[] =>
  [...new Set(fold(port).split(/[(),]| - /).map((s) => s.trim()).filter((s) => s && s !== 'all ports'))];

/** The word to search with when a place is one of Ferryhopper's ports in its own country, else null. */
export const portFor = (place: FerryPlace, ports: Port[]): string | null => {
  const name = fold(place.name.split(',')[0]);
  const country = place.country ? fold(place.country) : '';
  if (!name || !country) return null;
  return ports.some((p) => fold(p.country) === country && portNames(p.name).includes(name)) ? place.name.split(',')[0].trim() : null;
};

const ports = (): Promise<Port[]> =>
  portCache.getOrSet('ports', async () => {
    const list = (await call('get_ports', {})).result?.structuredContent?.ports;
    const found = (Array.isArray(list) ? list : []).flatMap((p: { name?: unknown; countryName?: unknown }) =>
      typeof p?.name === 'string' && typeof p.countryName === 'string' ? [{ name: p.name, country: p.countryName }] : []
    );
    if (!found.length) throw new Error('mcp.ferryhopper.com sent no ports');
    return found;
  });

// ------------------------------------------------------------- sailings ------

const EURO = new Set('AD AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MC ME MT NL PT SI SK SM VA XK'.split(' '));
const isEuro = (p: FerryPlace): boolean => EURO.has((p.countryCode ?? '').toUpperCase());

/** Their times sometimes end in Z although they are the port's own clock, so a zone is only believed when written out. */
const clock = (s: string): string => s.slice(0, 16);
const utcOffset = (day: string, tz: string): number | null => {
  try {
    const at = new Date(`${day}T12:00:00Z`);
    const name = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? '';
    const m = /GMT(?:([+-])(\d{2}):(\d{2}))?/.exec(name);
    return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)) : null;
  } catch {
    return null;
  }
};
const lasts = (departs: string, arrives: string, from: FerryPlace, to: FerryPlace): number | undefined => {
  const zoned = /[+-]\d{2}:\d{2}$/;
  let minutes: number;
  if (zoned.test(departs) && zoned.test(arrives)) minutes = (Date.parse(arrives) - Date.parse(departs)) / 60_000;
  else {
    const plain = (Date.parse(`${clock(arrives)}:00Z`) - Date.parse(`${clock(departs)}:00Z`)) / 60_000;
    const shift =
      from.tz && to.tz ? (utcOffset(departs.slice(0, 10), from.tz) ?? NaN) - (utcOffset(arrives.slice(0, 10), to.tz) ?? NaN)
      : from.countryCode && from.countryCode === to.countryCode ? 0
      : NaN;
    minutes = plain + shift;
  }
  return Number.isFinite(minutes) && minutes > 0 && minutes < 4 * 24 * 60 ? Math.round(minutes) : undefined;
};

interface Segment {
  departurePort?: { name?: string };
  arrivalPort?: { name?: string };
  departureDateTime?: string;
  arrivalDateTime?: string;
  ownerCompany?: { name?: string };
  marketingCompany?: { name?: string };
  vessel?: { name?: string };
  accommodations?: { expectedPrice?: { totalPriceInCents?: number } }[];
}

export const parseSailings = (rpc: Rpc, from: FerryPlace, to: FerryPlace): Sailing[] => {
  const list = rpc.result?.structuredContent?.foundDirectItinerariesForTrip;
  const euro = isEuro(from) && isEuro(to);
  const out: Sailing[] = [];
  for (const it of (Array.isArray(list) ? list : []) as { segments?: Segment[]; deepLink?: string }[]) {
    const segs = it?.segments ?? [];
    const [first, last] = [segs[0], segs[segs.length - 1]];
    const operator = first?.marketingCompany?.name || first?.ownerCompany?.name;
    if (!operator || !first.departurePort?.name || !last.arrivalPort?.name || !first.departureDateTime || !last.arrivalDateTime) continue;
    // Checked again here: the search may still have moved to another port than the one asked for.
    const meets = (port: string, place: FerryPlace) => portNames(port).some((n) => n === fold(place.name.split(',')[0]));
    if (!meets(first.departurePort.name, from) || !meets(last.arrivalPort.name, to)) continue;
    const cheapest = segs.map((s) => Math.min(...(s.accommodations ?? []).map((a) => a.expectedPrice?.totalPriceInCents ?? 0).filter((c) => c > 0)));
    const cents = cheapest.reduce((a, b) => a + b, 0);
    const minutes = lasts(first.departureDateTime, last.arrivalDateTime, from, to);
    let link: string | undefined;
    try {
      const u = new URL(it.deepLink ?? '');
      if (u.protocol === 'https:' && /(^|\.)ferryhopper\.com$/.test(u.hostname)) link = u.href.replace(/[{}]/g, '');
    } catch {
      // No usable link: the sailing is still true.
    }
    out.push({
      operator,
      ...(first.vessel?.name ? { vessel: first.vessel.name } : {}),
      fromPort: first.departurePort.name,
      toPort: last.arrivalPort.name,
      departs: clock(first.departureDateTime),
      arrives: clock(last.arrivalDateTime),
      ...(minutes ? { minutes } : {}),
      changes: segs.length - 1,
      ...(euro && Number.isFinite(cents) && cents > 0 ? { euros: Math.round(cents) / 100 } : {}),
      ...(link ? { link } : {})
    });
  }
  return out;
};

const tripCache = new TtlCache<Sailing[]>(30 * 60_000, 300);

export type FerryAnswer =
  /** One end is not a port it knows: there is nothing to say about ferries. */
  | { state: 'no-port' }
  | { state: 'error' }
  /** An empty list: ports on both ends, no sailing sold for that day. */
  | { state: 'ok'; sailings: Sailing[] };

/** Sailings between two places on one day (YYYY-MM-DD). */
export const ferries = async (from: FerryPlace, to: FerryPlace, day: string): Promise<FerryAnswer> => {
  try {
    const list = await ports();
    const [a, b] = [portFor(from, list), portFor(to, list)];
    if (!a || !b) return { state: 'no-port' };
    const sailings = await tripCache.getOrSet(`${a}|${from.countryCode}|${b}|${to.countryCode}|${day}`, async () => {
      const rpc = await call('search_trips', { departureLocation: a, arrivalLocation: b, date: day });
      if (rpc.result?.isError) {
        // "No route found for A - B on <date>" is an answer; anything else is a failure.
        if (/no route found/i.test(rpc.result.content?.[0]?.text ?? '')) return [];
        throw new Error('mcp.ferryhopper.com could not search');
      }
      return parseSailings(rpc, from, to);
    });
    return { state: 'ok', sailings };
  } catch {
    return { state: 'error' };
  }
};

/** Test hook. */
export const __resetFerryhopper = (): void => {
  portCache.clear();
  tripCache.clear();
};
