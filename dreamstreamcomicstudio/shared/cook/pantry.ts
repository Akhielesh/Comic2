// "What can I make with this": real recipes, the ones that miss the least first. Names are compared by what they name,
// so rice is not rice vinegar and milk is not coconut milk.
import type { CookIngredient, CookRecipe, Diet } from './types.js';
import { foodWords } from './method.js';
import type { Allergen } from './foodWords.js';
import { avoided, swapsFor, type Swap } from './swaps.js';

/** Taken to be in every kitchen, and said so on the card. */
export const STAPLES = ['water', 'salt', 'pepper', 'cooking oil'] as const;
const STAPLE = /^(?:(?:tap|cold|warm|hot|boiling|ice)\s+)*water$|^(?:sea |table |kosher |fine |flaky )*salt(?: (?:and|&) (?:black |freshly ground |ground )*pepper)?$|^(?:freshly |ground |black |white |cracked )*pepper(?: (?:and|&) salt)?$|^(?:olive|vegetable|sunflower|canola|rapeseed|neutral|cooking|extra virgin olive|light olive)?\s*oil(?: (?:for|to) .*)?$|^(?:cooking spray|ice(?: cubes)?)$/i;
export const isStaple = (item: string): boolean => STAPLE.test(item.trim());

/** Things that are not the first word in another form: they are bought on their own. */
const OWN =
  /\b(?:coconut|almond|oat|soy|rice|condensed|evaporated|butter)\s?milk\b|\bbuttermilk\b|\b(?:peanut|almond|cashew|nut|apple) butter\b|\bbutter bean\b|\bbutternut\b|\bsweet potato\b|\b(?:spring|green) onion\b|\bsour cream\b|\bice cream\b|\bcream cheese\b|\bcottage cheese\b|\bcream of tartar\b|\b(?:almond|coconut|rice|corn|buckwheat|chickpea|potato) (?:flour|starch)\b|\bbaking (?:soda|powder)\b|\b(?:bell|cayenne|chilli|chili|jalapeno|red|green|yellow) pepper\b|\bpepper flake\b/;
/** A last word that makes a new thing of the words before it: tomato paste, fish sauce, chicken stock. */
const MADE = new Set('vinegar stock broth bouillon paste puree sauce powder flour oil wine syrup noodle seed extract starch salt ketchup jam cracker crumb breadcrumb chip soup dressing seasoning'.split(' '));

/** Whether something in the kitchen is what the recipe asks for. */
export const isSameFood = (have: string, asked: string): boolean => {
  const h = foodWords(have);
  const a = foodWords(asked);
  if (!h.length || !a.length) return false;
  const within = (x: string[], y: string[]) => x.every((w) => y.includes(w));
  if (!within(h, a) && !within(a, h)) return false;
  const [hs, as] = [h.join(' '), a.join(' ')];
  if (hs === as) return true;
  const own = (s: string) => OWN.exec(s)?.[0];
  if (own(hs) !== own(as)) return false;
  const made = (x: string[]) => x.filter((w) => MADE.has(w)).join(' ');
  return made(h) === made(a);
};

/** Words like "pepper or chilli" and "any pasta": each side is a thing to have. */
const choices = (item: string): string[] => item.split(/\s+or\s+|\s*\/\s*/i).map((s) => s.trim()).filter(Boolean);

export interface Need {
  index: number;
  /** A swap made only of what is there. */
  swap?: Swap;
}
export interface Ranked {
  recipe: CookRecipe;
  /** Places in the recipe's list. */
  have: number[];
  missing: Need[];
  /** Missing things with nothing to use instead. */
  short: number;
}

/** What the person eats, so that no swap goes against it. */
export interface Eats {
  diet?: Diet;
  avoid?: readonly Allergen[];
}

/** What is there for one recipe, and what is missing. */
export const compareWith = (recipe: CookRecipe, have: readonly string[], eats: Eats = {}): Ranked => {
  const got: number[] = [];
  const missing: Need[] = [];
  const there = (name: string) => isStaple(name) || have.some((h) => isSameFood(h, name));
  recipe.ingredients.forEach((i: CookIngredient, index) => {
    if (choices(i.item).some(there)) return void got.push(index);
    if (i.optional) return;
    const swap = swapsFor(i.item, eats.diet, eats.avoid).find((s) => s.needs?.length && s.needs.some((n) => have.some((h) => isSameFood(h, n))));
    missing.push({ index, ...(swap ? { swap } : {}) });
  });
  return { recipe, have: got, missing, short: missing.filter((m) => !m.swap).length };
};

/** An ingredient names something the person avoids, and nobody said the dish works without it. */
export const namesAvoided = (r: Pick<CookRecipe, 'ingredients'>, avoid: readonly Allergen[] = []): boolean => avoid.length > 0 && r.ingredients.some((i) => !i.optional && avoided(i.item, avoid).yes.length > 0);

/** The ones that can be cooked first: least missing, then least missing without a swap, then what uses most of what is there. */
export const rankIdeas = (ideas: readonly CookRecipe[], have: readonly string[], eats: Eats = {}): Ranked[] => {
  const used = (r: Ranked) => have.filter((h) => r.recipe.ingredients.some((i) => !isStaple(i.item) && choices(i.item).some((c) => isSameFood(h, c)))).length;
  return ideas
    .map((recipe, order) => ({ order, r: compareWith(recipe, have, eats) }))
    .map((x) => ({ ...x, used: used(x.r) }))
    .sort((a, b) => a.r.missing.length - b.r.missing.length || a.r.short - b.r.short || b.used - a.used || (a.r.recipe.minutes ?? 999) - (b.r.recipe.minutes ?? 999) || a.order - b.order)
    .map((x) => x.r);
};
