import { useMemo } from 'react';
import { ownRows } from '../ownRows';

// What the person ticked and added on a trip's list: one row for each trip (its place and its first day) in this browser,
// for the account that made it (ownRows). Every card of the same trip on the page reads the same row, so a tick in the
// answer is a tick on the board.

export interface TripList {
  ticked: Record<string, boolean>;
  own: string[];
}
const EMPTY: TripList = { ticked: {}, own: [] };

/** The last 40 trips changed are kept. */
const lists = ownRows<TripList>('ds.trip.v1', 40);

/** A row may be from an older version, or damaged: only what still reads as a list counts. */
const listOf = (value: unknown): TripList => {
  if (!value || typeof value !== 'object') return EMPTY;
  const { ticked, own } = value as Partial<Record<keyof TripList, unknown>>;
  return {
    ticked: Object.fromEntries(Object.entries(ticked && typeof ticked === 'object' ? ticked : {}).filter((e): e is [string, boolean] => typeof e[1] === 'boolean')),
    own: Array.isArray(own) ? own.filter((t): t is string => typeof t === 'string') : []
  };
};

export const tripId = (destination: string, start: string): string => `${destination.trim().toLowerCase()}|${start}`;

export const useTripList = (id: string): TripList & { tick(key: string, done: boolean): void; add(text: string): void; remove(text: string): void } => {
  const row = lists.use(id);
  return useMemo(() => {
    const change = (next: (l: TripList) => TripList) => lists.put(id, next(listOf(lists.get(id)?.value)));
    return {
      ...listOf(row?.value),
      tick: (key, done) => change((l) => ({ ...l, ticked: { ...l.ticked, [key]: done } })),
      add: (text) => change((l) => (l.own.includes(text) ? l : { ...l, own: [...l.own, text] })),
      remove: (text) =>
        change((l) => {
          const { [text]: _gone, ...ticked } = l.ticked;
          return { ticked, own: l.own.filter((t) => t !== text) };
        })
    };
  }, [id, row]);
};
