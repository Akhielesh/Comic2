// What somebody adds to a card themselves (an expense, a stop that was done): kept in this browser under their own
// account, gone when they sign out, never sent anywhere. Every copy of the card on the page sees the same value.
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { deviceStore } from '../../../../services/library/deviceStore';
import { libraryOwner } from '../../../../services/library/owner';

const values = new Map<string, unknown>();
const read = new Set<string>();
const listeners = new Set<() => void>();
const tell = (): void => listeners.forEach((l) => l());
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** `id` names the card's own thing. `parse` turns whatever was stored into a safe value, or undefined. */
export const useKept = <T>(id: string, empty: T, parse: (raw: unknown) => T | undefined): [T, (next: T) => void] => {
  const owner = libraryOwner();
  const key = `${owner}\n${id}`;
  const value = useSyncExternalStore(subscribe, () => (values.has(key) ? (values.get(key) as T) : empty), () => empty);
  useEffect(() => {
    if (read.has(key)) return;
    read.add(key);
    void (async () => {
      try {
        const kept = await deviceStore.file(owner, `card:${id}`);
        const found = kept ? parse(JSON.parse(await kept.blob.text())) : undefined;
        if (found === undefined || values.has(key)) return;
        values.set(key, found);
        tell();
      } catch {
        // Nothing usable was kept: the card starts empty.
      }
    })();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = useCallback(
    (next: T) => {
      values.set(key, next);
      tell();
      deviceStore.putFile(owner, `card:${id}`, { blob: new Blob([JSON.stringify(next)], { type: 'application/json' }), compression: 'none' }, true).catch(() => undefined);
    },
    [key] // eslint-disable-line react-hooks/exhaustive-deps
  );
  return [value, set];
};

/** Tests start as a new page does. */
export const __forgetKept = (): void => {
  values.clear();
  read.clear();
};

/** A short name for a card out of its own words, so the same card finds its additions again. */
export const keptName = (...parts: readonly (string | number | undefined)[]): string =>
  parts.filter((p) => p !== undefined && p !== '').join('-').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 80);
