// How long the way to a place takes, as the person said it. Kept on this device only, by a number that stands for the
// place and not by its address. Nothing is looked up: where somebody goes stays with them.
import { useSyncExternalStore } from 'react';
import { wayKey } from './model';

const STORE = 'ds.calendar.ways.v1';
const MOST = 200;
const EMPTY: Readonly<Record<string, number>> = {};
let now: Readonly<Record<string, number>> | null = null;
const listeners = new Set<() => void>();

const read = (): Readonly<Record<string, number>> => {
  if (now) return now;
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(STORE) ?? '{}');
    now = kept && typeof kept === 'object' && !Array.isArray(kept) ? Object.fromEntries(Object.entries(kept).filter(([, v]) => typeof v === 'number' && v > 0 && v <= 600)) as Record<string, number> : EMPTY;
  } catch {
    now = EMPTY;
  }
  return now;
};
export const setWay = (place: string, minutes: number | null): void => {
  const next = { ...read() };
  delete next[wayKey(place)];
  if (minutes) next[wayKey(place)] = minutes;
  now = Object.fromEntries(Object.entries(next).slice(-MOST));
  try {
    localStorage.setItem(STORE, JSON.stringify(now));
  } catch {
    /* it lasts for this visit */
  }
  listeners.forEach((f) => f());
};
// Changed in another tab, or another account is here now (services/deviceData/personal.ts).
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key !== null && e.key !== STORE) return;
    now = null;
    listeners.forEach((f) => f());
  });
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
export const useWays = (): Readonly<Record<string, number>> => useSyncExternalStore(subscribe, read, () => EMPTY);
