// What a person set on a card: their budget, their own figures, what they left out. Kept in this browser under the card's
// own id, for the account that set it (the rule is services/board/owner.ts), and never sent anywhere. Every copy of a card
// on the page reads the same row, and the next account on this device starts with an empty one.
import { useSyncExternalStore } from 'react';
import { BOARD_OWNER_CHANGED, boardOwner, canSee, ownerTag } from '../../../services/board/owner';

export interface OwnRow {
  /** When it was last changed. */
  at: number;
  owner: string;
  /** As it was written, perhaps by an older version: the card checks its shape. */
  value: unknown;
}
export interface OwnRows<T> {
  get: (id: string) => OwnRow | null;
  /** Null takes the row away. `here`: only while this page is open, for a made-up card in the gallery. */
  put: (id: string, value: T | null, how?: { here?: boolean }) => void;
  /** The same row as React state. */
  use: (id: string) => OwnRow | null;
}

type Rows = Record<string, OwnRow>;
const isRow = (v: unknown): v is OwnRow => !!v && typeof v === 'object' && typeof (v as OwnRow).owner === 'string';
/** Rows without an owner are nobody's: they are dropped, never shown to whoever is here now. */
const parse = (raw: string | null): Rows => {
  try {
    const all: unknown = JSON.parse(raw ?? '{}');
    return all && typeof all === 'object' && !Array.isArray(all) ? Object.fromEntries(Object.entries(all).filter((e): e is [string, OwnRow] => isRow(e[1]))) : {};
  } catch {
    return {};
  }
};

/** `most`: rows kept in all, the latest first. */
export const ownRows = <T>(key: string, most: number): OwnRows<T> => {
  let stored: string | null | undefined;
  let rows: Rows = {};
  const here = new Map<string, OwnRow>();
  const fans = new Set<() => void>();
  const tell = () => fans.forEach((f) => f());

  const read = (): Rows => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== stored) [stored, rows] = [raw, parse(raw)];
    } catch {
      // No storage (a private window): what was set holds as long as the page.
    }
    return rows;
  };
  const keyOf = (id: string): string => `${boardOwner() ?? ''}|${id}`;
  const get = (id: string): OwnRow | null => {
    const row = here.get(keyOf(id)) ?? (Object.hasOwn(read(), keyOf(id)) ? rows[keyOf(id)] : null);
    return row && canSee(row.owner) ? row : null;
  };
  const put: OwnRows<T>['put'] = (id, value, how) => {
    const row: OwnRow | null = value === null ? null : { at: Date.now(), owner: ownerTag(), value };
    if (how?.here) {
      if (row) here.set(keyOf(id), row);
      else here.delete(keyOf(id));
      return tell();
    }
    const { [keyOf(id)]: _before, ...others } = read();
    rows = Object.fromEntries(Object.entries(row ? { ...others, [keyOf(id)]: row } : others).sort(([, a], [, b]) => (b.at || 0) - (a.at || 0)).slice(0, most));
    try {
      const raw = JSON.stringify(rows);
      window.localStorage.setItem(key, raw);
      stored = raw;
    } catch {
      // Full or shut: it still holds in this page.
    }
    tell();
  };

  if (typeof window !== 'undefined') {
    // On a sign-out the tab's session goes first and what this browser holds a moment later: look once more after that.
    window.addEventListener(BOARD_OWNER_CHANGED, () => {
      tell();
      queueMicrotask(tell);
    });
    window.addEventListener('storage', (e) => {
      if (e.key === key || e.key === null) tell();
    });
  }
  const subscribe = (f: () => void) => {
    fans.add(f);
    return () => {
      fans.delete(f);
    };
  };
  return { get, put, use: (id) => useSyncExternalStore(subscribe, () => get(id), () => null) };
};
