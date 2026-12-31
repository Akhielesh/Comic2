// What a person did with a recipe: how much of it they make, what is ready, where they are in it, what they swapped.
// Kept in this browser under the recipe's id, for the account that did it, and never sent anywhere.
import { useCallback, useSyncExternalStore } from 'react';
import { BOARD_OWNER_CHANGED, boardOwner, canSee, ownerTag } from '../../../../services/board/owner';
import type { UnitMode } from '../../../../shared/cook/amounts';
import type { Diet } from '../../../../shared/cook/types';

export interface CookSaved {
  /** How many times the recipe as written. */
  scale?: number;
  /** "I only have 300 g": which ingredient set the scale. */
  limit?: { index: number; qty: number; unit?: string };
  units?: UnitMode;
  /** Places in the ingredient list that are out on the counter. */
  ready?: number[];
  /** 0 is getting ready, 1 the first step. */
  step?: number;
  /** '' is none, when the card came with one. */
  diet?: Diet | '';
  /** What is used instead, by place in the list. */
  swaps?: Record<number, string>;
  /** What is in the kitchen, for a list of ideas. */
  have?: string[];
}
type Kept = CookSaved & { at: number; owner: string };

const KEY = 'ds.cook.v1';
const MOST = 40;
let all: Record<string, Kept> | null = null;
const fans = new Set<() => void>();

const read = (): Record<string, Kept> => {
  if (all) return all;
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    all = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, Kept>) : {};
  } catch {
    all = {};
  }
  return all;
};
const tell = () => {
  for (const f of fans) f();
};
const EMPTY: CookSaved = {};
/** Two people on one device do not see each other's cooking. */
const keyOf = (id: string): string => `${boardOwner() ?? ''}|${id}`;
const get = (id: string): CookSaved => {
  const kept = read()[keyOf(id)];
  return kept && typeof kept === 'object' && canSee(kept.owner) ? kept : EMPTY;
};
const put = (id: string, change: Partial<CookSaved>): void => {
  const next = { ...read(), [keyOf(id)]: { ...get(id), ...change, at: Date.now(), owner: ownerTag() } };
  const rows = Object.entries(next).sort(([, a], [, b]) => (b.at ?? 0) - (a.at ?? 0));
  all = Object.fromEntries(rows.slice(0, MOST));
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* it still holds in this page */ }
  tell();
};

if (typeof window !== 'undefined') {
  window.addEventListener(BOARD_OWNER_CHANGED, tell);
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    all = null;
    tell();
  });
}
const subscribe = (f: () => void) => {
  fans.add(f);
  return () => {
    fans.delete(f);
  };
};

/** The person's own state of one card, the same in every copy of it on the page. */
export const useCook = (id: string): [CookSaved, (change: Partial<CookSaved>) => void] => {
  const saved = useSyncExternalStore(subscribe, () => get(id), () => EMPTY);
  return [saved, useCallback((change: Partial<CookSaved>) => put(id, change), [id])];
};
/** Tests only. */
export const resetCookForTests = (): void => {
  all = null;
  tell();
};
