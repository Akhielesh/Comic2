// Is a method said again in other words, and does it say what the page says? Both are checked here in plain code: an
// author's sentences are never put on a card, and a time or an oven temperature that the page does not state is not
// put in its author's mouth.

import { amountsIn } from '../../../../shared/cook/method.js';
import { heatsIn } from '../../../../shared/cook/safeTemps.js';
import { stepTimers, timerWords } from '../../../../shared/board/data/kitchen.js';
import type { CookRecipe, CookStep } from '../../../../shared/cook/types.js';

const wordsOf = (s: string): string[] => s.toLowerCase().normalize('NFKD').match(/[a-z\u00c0-\u024f0-9]+/g) ?? [];
/** A run of this many words in the same order is copying, whatever stands around it. */
const RUN = 10;
const GRAM = 5;
const SHARE = 0.6;
/** Below this a step has only one way to say it: "Serve at once." */
const SHORT = 12;

const runs = (words: string[], n: number): string[] => words.slice(0, Math.max(0, words.length - n + 1)).map((_, i) => words.slice(i, i + n).join(' '));

/** The steps (from 1) that keep the author's sentences. */
export const copiedSteps = (steps: readonly string[], method: readonly CookStep[]): number[] => {
  const page = wordsOf(method.map((m) => m.text).join(' '));
  const long = new Set(runs(page, RUN));
  const short = new Set(runs(page, GRAM));
  return steps.flatMap((s, i) => {
    const words = wordsOf(s);
    if (runs(words, RUN).some((r) => long.has(r))) return [i + 1];
    if (words.length < SHORT) return [];
    const grams = runs(words, GRAM);
    return grams.filter((g) => short.has(g)).length / grams.length >= SHARE ? [i + 1] : [];
  });
};

/** What the steps state and the page does not: "Step 2 says 25 min". Empty when all of it is there. */
export const notOnPage = (steps: readonly string[], page: { method: readonly CookStep[]; recipe: CookRecipe }): string[] => {
  // By sentence: a page that keeps its method in one paragraph names many times in it.
  const all = page.method.flatMap((m) => m.text.split(/(?<=[.;!?])\s+/));
  const times = new Set(all.flatMap((t) => stepTimers(t).flatMap((x) => [x.seconds, ...(x.most ? [x.most] : [])])));
  for (const m of [page.recipe.minutes, page.recipe.prepMinutes, page.recipe.cookMinutes]) if (m) times.add(m * 60);
  const text = all.join(' ');
  const heats = heatsIn(text);
  // "Bake at 180 for 20 minutes" names no scale: a figure that stands on the page is the page's.
  const bare = new Set((text.match(/\d{2,3}/g) ?? []).map(Number));
  const amounts = [...all.flatMap((t) => amountsIn(t)), ...page.recipe.ingredients.flatMap((i) => (i.qty && i.unit ? [{ qty: i.qty, unit: i.unit }] : []))];
  return steps.flatMap((s, i) => [
    ...stepTimers(s).filter((t) => !times.has(t.seconds)).map((t) => `Step ${i + 1} says ${timerWords(t.seconds)}`),
    ...heatsIn(s).filter((h) => !heats.some((p) => Math.abs(p.c - h.c) <= 5) && !bare.has(h.as === 'C' ? h.c : h.f)).map((h) => `Step ${i + 1} says ${h.as === 'C' ? `${h.c} \u00b0C` : `${h.f} \u00b0F`}`),
    ...amountsIn(s).filter((a) => !amounts.some((p) => p.unit === a.unit && a.qty <= p.qty * 1.01)).map((a) => `Step ${i + 1} says ${s.slice(a.start, a.end)}`)
  ]);
};
