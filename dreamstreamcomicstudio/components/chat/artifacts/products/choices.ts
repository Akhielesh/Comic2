import { useCallback, useMemo } from 'react';
import type { ProductFinderArtifact } from '../../../../apiTypes';
import { startChoices, type Criterion, type ProductChoices, type Weight } from '../../../../shared/products/rank';
import { type OwnRow, ownRows } from '../ownRows';

// What someone set on a product card: their budget, what matters how much, what they left out, their pick. It is kept in
// this browser under the card's own id, which is the same when the same need is asked again (ownRows.ts). No price from a
// shop is in it.
//
// The same need can be asked again with another budget. What was set stands beside what the question said when it was
// set, and a question that says something else since then wins.
type Kept = ProductChoices & { asked: Asked };
type Asked = Pick<ProductChoices, 'budget' | 'used' | 'must'> & { limits: Record<string, number> };
const askedIn = (d: ProductFinderArtifact): Asked => {
  const { budget, used, must } = startChoices(d);
  return { budget, used, must, limits: Object.fromEntries(d.needs.flatMap((n) => (n.limit === undefined ? [] : [[n.id, n.limit]]))) };
};
const ROWS = ownRows<Kept>('ds.products.v1', 40);

const isWeight = (v: unknown): v is Weight => v === 0 || v === 1 || v === 2 || v === 3;
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** What was kept, laid over what the question asked for. Anything that is not in the right shape is left out. */
const laidOver = (d: ProductFinderArtifact, row: OwnRow | null): ProductChoices => {
  const start = startChoices(d);
  const kept = row?.value as Partial<Kept> | undefined;
  if (!kept || typeof kept !== 'object') return start;
  const [now, then] = [askedIn(d), (kept.asked ?? {}) as Partial<Asked>];
  const sameNeed = (id: string) => Boolean(then.must?.[id]) === Boolean(now.must[id]) && then.limits?.[id] === now.limits[id];
  const known = new Set(d.products.map((p) => p.id));
  const out = strings(kept.out).filter((id) => known.has(id));
  return {
    budget: (then.budget ?? null) === now.budget && (kept.budget === null || (typeof kept.budget === 'number' && kept.budget > 0)) ? kept.budget : start.budget,
    weights: { ...start.weights, ...Object.fromEntries(Object.entries(kept.weights ?? {}).filter(([, w]) => isWeight(w))) },
    must: { ...start.must, ...Object.fromEntries(Object.entries(kept.must ?? {}).filter(([id, m]) => typeof m === 'boolean' && sameNeed(id))) },
    used: typeof kept.used === 'boolean' && (then.used ?? false) === now.used ? kept.used : start.used,
    // Never all of them: a card with nothing on it helps nobody.
    out: out.length < known.size ? out : [],
    pick: typeof kept.pick === 'string' && known.has(kept.pick) ? kept.pick : null
  };
};

export const keptChoices = (d: ProductFinderArtifact): ProductChoices => laidOver(d, ROWS.get(d.id));

export const useChoices = (d: ProductFinderArtifact): [ProductChoices, (change: Partial<ProductChoices>) => void] => {
  const row = ROWS.use(d.id);
  const choices = useMemo(() => laidOver(d, row), [d, row]);
  const change = useCallback((next: Partial<ProductChoices>) => ROWS.put(d.id, { ...keptChoices(d), ...next, asked: askedIn(d) }), [d]);
  return [choices, change];
};

// One control for how much a thing matters. Its last stop is "must have", for what can be met or missed.

export const canMust = (c: Criterion): boolean => c.need !== undefined && (c.need.kind === 'yes' || c.need.limit !== undefined);
export const stopOf = (c: Criterion): number => (c.must ? 4 : c.weight);
export const STOP_WORDS = ['Does not matter', 'Matters a little', 'Matters', 'Matters a lot', 'Must have'] as const;
export const withStop = (choices: ProductChoices, c: Criterion, stop: number): Partial<ProductChoices> => ({
  weights: { ...choices.weights, [c.id]: Math.min(3, stop) as Weight },
  ...(c.need ? { must: { ...choices.must, [c.id]: stop === 4 } } : {})
});
