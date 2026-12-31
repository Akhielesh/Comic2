// One recipe as this person cooks it: scaled, in their units, with their swaps. Every figure comes from shared/cook.
import { useMemo } from 'react';
import { noteAt, staysAsWritten } from '../../../../shared/board/data/kitchen';
import { measure, type Measured, type UnitMode } from '../../../../shared/cook/amounts';
import { isBaking, minutesInSteps, unusedIn, usesIn } from '../../../../shared/cook/method';
import { compareWith, isStaple } from '../../../../shared/cook/pantry';
import { safePoints, type SafePoint } from '../../../../shared/cook/safeTemps';
import { avoided, dietClash, swapAmount, swapsFor, type Swap } from '../../../../shared/cook/swaps';
import { ALLERGENS, type Allergen, type Holds } from '../../../../shared/cook/foodWords';
import type { CookAlongArtifact, CookIngredient, CookRecipe, Diet } from '../../../../shared/cook/types';
import { useCook, type CookSaved } from './cookState';
import type { ToBuy } from './useKitchen';

export interface Cooking {
  r: CookRecipe;
  scale: number;
  units: UnitMode;
  diet: Diet | undefined;
  /** What the person said they cannot have. */
  avoid: readonly Allergen[];
  /** Any amount is shown in cups or grams through an average weight. */
  weighed: boolean;
  limit: CookSaved['limit'];
  step: number;
  ready: ReadonlySet<number>;
  safe: SafePoint[];
  baking: boolean;
  unused: number[];
  minutes: number | null;
  /** The minutes are added up from the steps, not given. */
  minutesFromSteps: boolean;
  amount(i: number): Measured;
  /** An amount a step names, scaled the same way. */
  inStep(qty: number, unit: string, max?: number): string;
  swapOf(i: number): Swap | undefined;
  /** What stands in the list: the ingredient, or what is used instead. */
  name(i: number): string;
  /** Its note, without what is only true of the recipe as written. */
  note(i: number): string | undefined;
  /** Its amount could not be read, so it does not follow the servings. */
  asWritten(i: number): boolean;
  /** Its name says that it does not fit the diet, or that the packet has to be read. Null once something is used instead. */
  clash(i: number): Holds;
  /** What it holds, or may hold, of what the person avoids: "nuts". */
  holds(i: number): { yes: string; maybe: string };
  swapsOf(i: number): readonly Swap[];
  toBuy(i: number): ToBuy;
  /** Not ticked yet, without water, salt and the like. */
  open: number[];
  set(change: Partial<CookSaved>): void;
  setScale(scale: number): void;
  toggleReady(i: number): void;
  swap(i: number, use: Swap | null): void;
}

/** `have` is what the person said is in the kitchen: that is out of the way before they start ticking. */
export const useCooking = (data: CookAlongArtifact, r: CookRecipe, have: readonly string[] = []): Cooking => {
  const [saved, set] = useCook(r.id);
  const facts = useMemo(() => {
    const steps = minutesInSteps(r.steps);
    return { safe: safePoints(r, usesIn), baking: isBaking(r), unused: unusedIn(r), minutes: r.minutes ?? (steps || null), minutesFromSteps: !r.minutes && steps > 0 };
  }, [r]);
  const scale = saved.scale && saved.scale > 0 && saved.scale <= 100 ? saved.scale : 1;
  const units = saved.units ?? data.units ?? 'written';
  const diet = saved.diet === undefined ? data.diet : saved.diet || undefined;
  const readyList = (saved.ready ?? (have.length ? compareWith(r, have).have.filter((i) => !isStaple(r.ingredients[i].item)) : [])).filter((i) => i < r.ingredients.length);
  const ready = new Set(readyList);
  const at = (i: number): CookIngredient => r.ingredients[i];
  const avoid = (data.avoid ?? []).filter((a) => a in ALLERGENS);
  const swapsOf = (i: number) => swapsFor(at(i).item, diet, avoid);
  const swapOf = (i: number) => (saved.swaps?.[i] ? swapsFor(at(i).item, undefined, avoid).find((s) => s.use === saved.swaps![i]) : undefined);
  const names = (all: readonly Allergen[]) => all.map((a) => ALLERGENS[a]).join(' and ');
  const amount = (i: number): Measured => {
    const s = swapOf(i);
    return s ? { text: swapAmount(s, at(i), scale, units) } : measure(at(i), scale, units);
  };
  const name = (i: number) => swapOf(i)?.use ?? at(i).item;
  return {
    r, scale, units, diet, avoid, limit: saved.limit, ready, ...facts,
    // Tofu in place of the chicken needs no temperature for chicken.
    safe: facts.safe.filter((s) => !s.ingredients.length || s.ingredients.some((i) => !swapOf(i))),
    step: Math.min(Math.max(0, saved.step ?? 0), r.steps.length),
    weighed: units !== 'written' && r.ingredients.some((i) => measure(i, scale, units).about),
    amount, swapOf, swapsOf, name,
    note: (i) => noteAt(at(i), scale),
    asWritten: (i) => scale !== 1 && !swapOf(i) && staysAsWritten(at(i)),
    inStep: (qty, unit, max) => measure({ qty, unit, ...(max ? { qtyMax: max } : {}), item: '', raw: '' }, scale).text,
    clash: (i) => (diet && !swapOf(i) ? dietClash(at(i).item, diet) : null),
    holds: (i) => {
      const has = swapOf(i) ? { yes: [], maybe: [] } : avoided(at(i).item, avoid);
      return { yes: names(has.yes), maybe: names(has.maybe) };
    },
    toBuy: (i) => ({ item: name(i), ...(amount(i).text ? { qty: amount(i).text } : {}) }),
    open: r.ingredients.flatMap((ing, i) => (ready.has(i) || (isStaple(ing.item) && !swapOf(i)) ? [] : [i])),
    set,
    setScale: (n) => set({ scale: n, limit: undefined }),
    toggleReady: (i) => set({ ready: ready.has(i) ? readyList.filter((x) => x !== i) : [...readyList, i] }),
    swap: (i, use) => {
      const { [i]: _was, ...rest } = saved.swaps ?? {};
      set({ swaps: use ? { ...rest, [i]: use.use } : rest });
    }
  };
};

const half = (n: number): string => (Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : String(Math.round(n * 10) / 10));
/** "4 servings", "12 cookies", "twice the recipe". */
export const servingsWords = (r: CookRecipe, scale: number): string => {
  if (!r.servings) return scale === 1 ? 'As written' : scale === 0.5 ? 'Half the recipe' : `${half(scale)} times`;
  const n = r.servings * scale;
  return r.makes ? `${half(n)} ${Math.abs(n - 1) < 0.05 ? r.makes.replace(/([^s])s$/, '$1') : r.makes}` : `${half(n)} ${Math.abs(n - 1) < 0.05 ? 'serving' : 'servings'}`;
};
/** One fewer or one more, in whole servings, or in halves of a recipe that does not say what it serves. */
export const nextScale = (r: CookRecipe, scale: number, by: 1 | -1): number => {
  const step = r.servings ? 1 / r.servings : 0.5;
  const n = scale / step;
  const next = by > 0 ? Math.floor(n + 1e-6) + 1 : Math.ceil(n - 1e-6) - 1;
  return Math.min(100, Math.max(1, next)) * step;
};
