// What a departure board works out from its rows and the clock: how each one runs, which ones can still be caught, what
// goes to the same place instead of a cancelled one, and where each stands on a line of minutes. Pure.
import type { TransitDeparture } from '../../../../apiTypes';

export const MINUTE = 60_000;

export const leavesAt = (d: TransitDeparture): number => Date.parse(d.expected ?? d.planned ?? '');
export const keyOf = (d: TransitDeparture): string => `${d.line}|${d.to}|${d.planned ?? d.expected}|${d.platform ?? ''}`;

/** Letters and digits only, without accents: "Zürich HB" and "zurich hb" are one place. */
const plain = (s: string): string => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The stop at which a departure gets to a place: its last one, or one on the way. Null when it does not go there. */
export const stopFor = (d: TransitDeparture, place: string): { name: string; at?: string } | null => {
  const want = plain(place);
  if (!want) return null;
  const on = d.stops?.find((s) => plain(s.name).includes(want));
  return on ?? (plain(d.to).includes(want) ? { name: d.to } : null);
};

/** Every place the board goes to, the ones most departures reach first. */
export const placesOf = (all: readonly TransitDeparture[]): string[] => {
  const seen = new Map<string, { name: string; n: number }>();
  for (const d of all) {
    if (d.cancelled) continue;
    for (const name of new Set([d.to, ...(d.stops ?? []).map((s) => s.name)])) {
      const id = plain(name);
      seen.set(id, { name: seen.get(id)?.name ?? name, n: (seen.get(id)?.n ?? 0) + 1 });
    }
  }
  return [...seen.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).map((s) => s.name);
};

/** It leaves after somebody who needs `walk` minutes is on the platform. */
export const canCatch = (d: TransitDeparture, now: number, walk: number): boolean => !d.cancelled && leavesAt(d) - now >= walk * MINUTE;

/** The next one that still goes to the last stop of a cancelled one. */
export const insteadOf = (d: TransitDeparture, all: readonly TransitDeparture[], now: number): TransitDeparture | null =>
  all.find((o) => o !== d && !o.cancelled && leavesAt(o) >= Math.max(now, Date.parse(d.planned ?? d.expected ?? '')) && stopFor(o, d.to)) ?? all.find((o) => o !== d && !o.cancelled && leavesAt(o) >= now && stopFor(o, d.to)) ?? null;

const SPANS = [10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360, 720, 1440];
/** How many minutes the line shows: enough for the next six, and never more than it needs. */
export const spanFor = (all: readonly TransitDeparture[], now: number, walk = 0): number => {
  const sixth = all[Math.min(all.length, 6) - 1];
  const need = Math.max(walk, sixth ? (leavesAt(sixth) - now) / MINUTE : 0, 1);
  return SPANS.find((s) => s >= need) ?? SPANS[SPANS.length - 1];
};
/** Every how many minutes the line is marked. */
export const stepFor = (span: number, width: number): number => [1, 2, 5, 10, 15, 30, 60, 120, 240].find((s) => (span / s) * 56 <= width && span / s <= 8) ?? 480;

export interface Placed {
  key: string;
  x: number;
  /** Which row of words above the line. Null when there is no room for them: the mark stays. */
  lane: number | null;
}
/** The names above the line in as few rows as they fit in, the soonest first. */
export const placeNames = (items: readonly { key: string; x: number; w: number }[], width: number, lanes: number): Placed[] => {
  const ends = Array.from({ length: lanes }, () => -Infinity);
  return items.map(({ key, x, w }) => {
    const left = Math.max(0, Math.min(width - w, x - w / 2));
    const lane = ends.findIndex((e) => left >= e + 8);
    if (lane >= 0) ends[lane] = left + w;
    return { key, x: left + w / 2, lane: lane < 0 ? null : lane };
  });
};
