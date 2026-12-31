// What to use instead, when something is missing or does not fit a diet. These are common kitchen swaps kept by us, not
// taken from a source, and they are about taste and habit only: nothing here says that a dish is safe for an allergy.
import type { Ingredient } from '../board/data/types.js';
import type { Diet } from './types.js';
import { measure, type UnitMode } from './amounts.js';
import { holds, holdsWords, isMeat, type Allergen, type Holds } from './foodWords.js';

export const DIETS: Record<Diet, string> = { vegetarian: 'Vegetarian', vegan: 'Vegan', no_dairy: 'No dairy', no_gluten: 'No gluten' };

export interface Swap {
  use: string;
  /** Of the original amount: 0.75 is three quarters as much. Left out when `how` says it better. */
  ratio?: number;
  how?: string;
  /** What changes in the dish. */
  changes?: string;
  /** The diets it fits. */
  fits?: readonly Diet[];
  /** Words that name it, to find it among what is in the kitchen. */
  needs?: readonly string[];
}
interface Row { re: RegExp; swaps: Swap[] }

const PLANT: readonly Diet[] = ['vegetarian', 'vegan', 'no_dairy', 'no_gluten'];
const MEATLESS: readonly Diet[] = ['vegetarian', 'vegan', 'no_dairy'];
const ROWS: Row[] = [
  { re: /\bbuttermilk\b/i, swaps: [{ use: 'milk with lemon juice', how: '1 tablespoon of lemon juice in a cup of milk, left for 5 minutes', needs: ['milk', 'lemon'], fits: ['vegetarian', 'no_gluten'] }, { use: 'plain yogurt', ratio: 0.75, how: 'thinned with a little water', needs: ['yogurt'], fits: ['vegetarian', 'no_gluten'] }] },
  { re: /\b(?:parmesan|parmigiano|pecorino|grana)\b/i, swaps: [{ use: 'nutritional yeast', ratio: 0.5, changes: 'nutty and less salty', needs: ['nutritional yeast'], fits: PLANT }, { use: 'any hard aged cheese', ratio: 1, needs: ['cheddar', 'gruyere', 'manchego'], fits: [] }] },
  { re: /\b(?:peanut|almond|cashew|nut|cocoa) butter\b/i, swaps: [{ use: 'tahini', ratio: 1, changes: 'more savoury', needs: ['tahini'], fits: PLANT }] },
  { re: /\bbutter\b(?! beans?)/i, swaps: [{ use: 'olive oil', ratio: 0.75, changes: 'softer in baking, no butter taste', needs: ['oil'], fits: PLANT }, { use: 'a plant-based block', ratio: 1, needs: ['margarine', 'plant butter'], fits: PLANT }] },
  { re: /\bcoconut milk\b/i, swaps: [{ use: 'cream', ratio: 1, changes: 'no coconut taste', needs: ['cream'], fits: ['vegetarian', 'no_gluten'] }, { use: 'cashew cream', ratio: 1, needs: ['cashews'], fits: PLANT }] },
  { re: /\b(?:sour cream|cr[e\u00e8]me fra[i\u00ee]che)\b/i, swaps: [{ use: 'plain yogurt', ratio: 1, how: 'stirred in off the heat so it does not split', needs: ['yogurt'], fits: ['vegetarian', 'no_gluten'] }, { use: 'plant-based yogurt', ratio: 1, needs: [], fits: PLANT }] },
  { re: /\bcream cheese\b|\bmascarpone\b/i, swaps: [{ use: 'thick strained yogurt', ratio: 1, changes: 'sharper', needs: ['yogurt'], fits: ['vegetarian', 'no_gluten'] }, { use: 'a plant-based cream cheese', ratio: 1, fits: PLANT }] },
  { re: /\bcream\b(?! of tartar)/i, swaps: [{ use: 'coconut milk', ratio: 1, changes: 'a light coconut taste, does not whip', needs: ['coconut milk'], fits: PLANT }, { use: 'milk with butter', how: '3 parts milk to 1 part melted butter, for sauces only', needs: ['milk', 'butter'], fits: ['vegetarian', 'no_gluten'] }] },
  { re: /\byogh?urt\b/i, swaps: [{ use: 'sour cream', ratio: 1, changes: 'richer', needs: ['sour cream'], fits: ['vegetarian', 'no_gluten'] }, { use: 'plant-based yogurt', ratio: 1, fits: PLANT }] },
  { re: /^(?!.*\b(?:almond|oat|soya?|rice|coconut)\b).*\bmilk\b/i, swaps: [{ use: 'oat or soy milk', ratio: 1, needs: ['oat milk', 'soy milk', 'almond milk'], fits: MEATLESS }, { use: 'water with a little butter', ratio: 1, how: '2 teaspoons of butter in a cup', needs: ['butter'], fits: ['vegetarian', 'no_gluten'] }] },
  { re: /\b(?:feta|halloumi|goat'?s? cheese)\b/i, swaps: [{ use: 'firm tofu in lemon and salt', ratio: 1, needs: ['tofu'], fits: PLANT }] },
  { re: /\b(?:cheddar|mozzarella|gruy[e\u00e8]re|swiss cheese|cheese)\b/i, swaps: [{ use: 'a plant-based cheese that melts', ratio: 1, fits: PLANT }, { use: 'another cheese that melts', ratio: 1, needs: ['cheddar', 'mozzarella', 'gouda', 'gruyere'], fits: ['no_gluten'] }] },
  { re: /\begg whites?\b/i, swaps: [{ use: 'the liquid from canned chickpeas', how: '2 tablespoons for each white, whipped', needs: ['chickpeas'], fits: PLANT }] },
  { re: /\beggs?\b(?! noodles?)/i, swaps: [{ use: 'ground flaxseed and water', how: '1 tablespoon of flaxseed in 3 of water for each egg, for baking only', needs: ['flaxseed', 'flax'], fits: PLANT }, { use: 'mashed banana', how: 'half a banana for each egg, for cakes only', changes: 'tastes of banana', needs: ['banana'], fits: PLANT }] },
  { re: /\bhoney\b/i, swaps: [{ use: 'maple syrup', ratio: 1, needs: ['maple syrup'], fits: PLANT }, { use: 'sugar', ratio: 1.25, how: 'with a splash of water', needs: ['sugar'], fits: PLANT }] },
  { re: /\bmaple syrup\b/i, swaps: [{ use: 'honey', ratio: 1, needs: ['honey'], fits: ['vegetarian', 'no_dairy', 'no_gluten'] }] },
  { re: /\bbrown sugar\b/i, swaps: [{ use: 'white sugar', ratio: 1, how: 'with a spoon of molasses or honey if there is some', changes: 'less caramel', needs: ['sugar'], fits: PLANT }] },
  { re: /\bself[- ]rais(?:ing|ed) flour\b|\bself[- ]rising flour\b/i, swaps: [{ use: 'plain flour and baking powder', how: '1\u00bd teaspoons of baking powder in a cup of flour', needs: ['flour', 'baking powder'], fits: MEATLESS }] },
  { re: /\bcake flour\b/i, swaps: [{ use: 'plain flour and cornstarch', how: 'swap 2 tablespoons of each cup of flour for cornstarch', needs: ['flour', 'cornstarch'], fits: MEATLESS }] },
  { re: /^(?!.*\b(?:rice|almond|corn|buckwheat|coconut|oat|gluten)\b).*\bflour\b/i, swaps: [{ use: 'a gluten-free flour blend', ratio: 1, changes: 'crumbles more; bread needs its own recipe', needs: ['gluten free flour'], fits: PLANT }] },
  { re: /\bbaking powder\b/i, swaps: [{ use: 'baking soda with something sour', how: '\u00bc teaspoon of soda and \u00bd teaspoon of lemon juice for each teaspoon', needs: ['baking soda', 'lemon'], fits: PLANT }] },
  { re: /\bbread ?crumbs?\b|\bpanko\b/i, swaps: [{ use: 'crushed crackers or cornflakes', ratio: 1, needs: ['crackers', 'cornflakes'], fits: ['vegetarian'] }, { use: 'ground almonds', ratio: 1, changes: 'browns faster', needs: ['almonds'], fits: PLANT }] },
  { re: /^(?!.*\brice\b).*\b(?:pasta|spaghetti|linguine|penne|fusilli|tagliatelle|macaroni|lasagn[ae](?: sheets)?|rigatoni|fettuccine|farfalle)\b/i, swaps: [{ use: 'pasta made of corn, rice or lentils', ratio: 1, how: 'cooked a little short', fits: PLANT }] },
  { re: /\bsoy sauce\b/i, swaps: [{ use: 'tamari made without wheat', ratio: 1, needs: ['tamari'], fits: PLANT }, { use: 'salt and a little Worcestershire sauce', how: 'to taste', needs: ['worcestershire'], fits: [] }] },
  { re: /\b(?:fish|oyster) sauce\b/i, swaps: [{ use: 'soy sauce', ratio: 1, changes: 'less funky', needs: ['soy sauce'], fits: MEATLESS }] },
  { re: /\bworcestershire\b/i, swaps: [{ use: 'soy sauce with a drop of vinegar', ratio: 1, needs: ['soy sauce', 'vinegar'], fits: MEATLESS }] },
  { re: /\banchov(?:y|ies)\b/i, swaps: [{ use: 'capers', ratio: 1, changes: 'salty without the fish', needs: ['capers'], fits: PLANT }] },
  { re: /\b(?:chicken|beef|fish|veal|bone|lamb) (?:stock|broth|bouillon)\b/i, swaps: [{ use: 'vegetable stock', ratio: 1, needs: ['vegetable stock', 'vegetable broth'], fits: MEATLESS }] },
  { re: /\b(?:stock|broth)\b/i, swaps: [{ use: 'water with salt and a bay leaf', ratio: 1, changes: 'plainer, so taste before serving', fits: PLANT }] },
  { re: /\bgelatin[e]?\b/i, swaps: [{ use: 'agar powder', how: 'about a third as much, boiled for 2 minutes', needs: ['agar'], fits: PLANT }] },
  { re: /\b(?:guanciale|pancetta|bacon|prosciutto|lardons?)\b/i, swaps: [{ use: 'smoked tofu or mushrooms, fried crisp', ratio: 1, needs: ['tofu', 'mushrooms'], fits: MEATLESS }, { use: 'pancetta or thick bacon', ratio: 1, needs: ['pancetta', 'bacon'], fits: [] }] },
  { re: /\b(?:ground|minced?) (?:beef|lamb|pork|turkey|chicken|meat|veal)\b|\b(?:beef|lamb|pork|turkey|chicken) mince\b|\bsausages?\b/i, swaps: [{ use: 'cooked lentils with chopped walnuts', ratio: 1, needs: ['lentils'], fits: PLANT }, { use: 'chopped mushrooms', ratio: 1.5, changes: 'cooks down a lot', needs: ['mushrooms'], fits: PLANT }] },
  { re: /\bchicken\b/i, swaps: [{ use: 'firm tofu', ratio: 1, how: 'pressed dry first', needs: ['tofu'], fits: PLANT }, { use: 'chickpeas', ratio: 0.75, needs: ['chickpeas'], fits: PLANT }] },
  { re: /\b(?:beef|pork|lamb|veal|steak)\b/i, swaps: [{ use: 'thick mushrooms', ratio: 1, needs: ['mushrooms'], fits: PLANT }] },
  { re: /\b(?:shrimp|prawns?|salmon|cod|tuna|fish)\b/i, swaps: [{ use: 'firm tofu', ratio: 1, needs: ['tofu'], fits: PLANT }] },
  { re: /\bshallots?\b/i, swaps: [{ use: 'onion', ratio: 1, changes: 'a little stronger', needs: ['onion'], fits: PLANT }] },
  { re: /\b(?:spring|green) onions?\b|\bscallions?\b/i, swaps: [{ use: 'chives', ratio: 0.5, needs: ['chives'], fits: PLANT }, { use: 'finely sliced onion', ratio: 0.5, needs: ['onion'], fits: PLANT }] },
  { re: /\bonions?\b/i, swaps: [{ use: 'leek or shallot', ratio: 1, needs: ['leek', 'shallot'], fits: PLANT }] },
  { re: /\bgarlic\b(?! powder)/i, swaps: [{ use: 'garlic powder', how: '\u215b teaspoon for each clove', needs: ['garlic powder'], fits: PLANT }] },
  { re: /\blemons?\b|\blemon juice\b/i, swaps: [{ use: 'lime', ratio: 1, needs: ['lime'], fits: PLANT }, { use: 'white wine vinegar', ratio: 0.5, changes: 'sharp without the fruit', needs: ['vinegar'], fits: PLANT }] },
  { re: /\blimes?\b/i, swaps: [{ use: 'lemon', ratio: 1, needs: ['lemon'], fits: PLANT }] },
  { re: /\b(?:cilantro|fresh coriander|coriander leaves)\b/i, swaps: [{ use: 'parsley with a little lime', ratio: 1, needs: ['parsley'], fits: PLANT }] },
  { re: /\bbasil\b/i, swaps: [{ use: 'dried basil', how: 'a third as much, added earlier', needs: ['dried basil'], fits: PLANT }, { use: 'parsley or spinach', ratio: 1, needs: ['parsley', 'spinach'], fits: PLANT }] },
  { re: /\b(?:red|white) wine\b(?! vinegar)/i, swaps: [{ use: 'stock with a splash of vinegar', ratio: 1, needs: ['stock', 'broth'], fits: [] }] },
  { re: /\bcorn ?(?:starch|flour)\b/i, swaps: [{ use: 'plain flour', ratio: 2, how: 'and a longer simmer', needs: ['flour'], fits: MEATLESS }] },
  { re: /\btomato (?:paste|pur[e\u00e9]e)\b/i, swaps: [{ use: 'ketchup or cooked-down tomato sauce', ratio: 2, needs: ['ketchup', 'tomato sauce'], fits: PLANT }] }
];

/** What to use instead of a food: only what fits the diet, and nothing that holds, or often holds, what the person avoids. */
export const swapsFor = (item: string, diet?: Diet, avoid: readonly Allergen[] = []): readonly Swap[] => {
  const all = ROWS.find((r) => r.re.test(item))?.swaps ?? [];
  return all.filter((s) => (!diet || s.fits?.includes(diet)) && !avoid.some((a) => holds(s.use, a)));
};
/** What a swap brings into the dish that some people cannot have: "Has nuts". */
export const swapHolds = (s: Swap): string => holdsWords(s.use);

/** "\u00be cup olive oil", or the words of the swap when it is not a plain share of the amount. */
export const swapAmount = (s: Swap, i: Ingredient, scale: number, mode: UnitMode): string => (s.ratio && i.qty !== undefined && i.unit ? measure(i, scale * s.ratio, mode).text : '');

const worst = (...all: Holds[]): Holds => (all.includes('yes') ? 'yes' : all.includes('maybe') ? 'maybe' : null);
/**
 * Whether the name alone says that something does not fit a diet: "yes" it breaks it, "maybe" the packet has to be read
 * (a dough, a sauce, a stock), null when the name says nothing. It cannot see what is inside a packet.
 */
export const dietClash = (item: string, diet: Diet): Holds => {
  if (diet === 'no_dairy') return holds(item, 'milk');
  if (diet === 'no_gluten') return holds(item, 'gluten');
  const meat = isMeat(item);
  // Parmesan and its kind are made with calf rennet.
  if (diet === 'vegetarian') return worst(meat, /\b(?:parmesan|parmigiano|pecorino|grana)\b/i.test(item) && !/\bvegetarian\b/i.test(item) ? 'yes' : null);
  if (/\bvegan\b/i.test(item)) return null;
  return worst(meat, holds(item, 'milk'), holds(item, 'egg'), /\bhoney\b/i.test(item) ? 'yes' : null);
};
export const breaksDiet = (item: string, diet: Diet): boolean => dietClash(item, diet) === 'yes';
/** What a person avoids that the name of a food holds, or often holds. */
export const avoided = (item: string, avoid: readonly Allergen[] = []): { yes: Allergen[]; maybe: Allergen[] } => ({ yes: avoid.filter((a) => holds(item, a) === 'yes'), maybe: avoid.filter((a) => holds(item, a) === 'maybe') });
