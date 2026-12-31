// The lowest safe temperature inside food, from the official chart, and where in a recipe it matters. The figures are
// the government's (FoodSafety.gov, "Cook to a Safe Minimum Internal Temperature"; the row for liver and other organs is
// from the Department of Agriculture's "Beef From Farm to Table"). The rows were held against the department's own chart
// as well (fsis.usda.gov, "Safe Minimum Internal Temperature Chart") on 31 December 2026. Poultry, ground meat, whole cuts,
// fish and egg dishes are the same on both. Rabbit and venison are only on the first. For shellfish the first says what it
// must look like, and the second gives 145 F: the card keeps to the first. To be read again every year. Nothing is worked out for a
// food that is on neither page.
import type { CookIngredient, CookRecipe } from './types.js';

export const SAFE_TEMPS_SOURCE = { name: 'FoodSafety.gov', url: 'https://www.foodsafety.gov/food-safety-charts/safe-minimum-internal-temperatures' } as const;

export type SafeFood = 'poultry' | 'ground' | 'cut' | 'game' | 'organ' | 'fish' | 'shellfish' | 'shells' | 'eggs';
export interface SafeTemp {
  food: SafeFood;
  /** What it is called on the card: "Chicken and other poultry". */
  name: string;
  /** The lowest temperature inside. Left out where the chart goes by the look of it. */
  heat?: { f: number; c: number };
  /** Minutes to leave it before it is cut or eaten. */
  rest?: number;
  /** What the chart says instead of a temperature. */
  look?: string;
  /** The page that says it, when it is not the chart. */
  source?: { name: string; url: string };
}
export const SAFE_TEMPS: Record<SafeFood, SafeTemp> = {
  poultry: { food: 'poultry', name: 'Chicken and other poultry', heat: { f: 165, c: 74 } },
  ground: { food: 'ground', name: 'Ground meat and sausage', heat: { f: 160, c: 71 } },
  cut: { food: 'cut', name: 'Steaks, chops and roasts', heat: { f: 145, c: 63 }, rest: 3 },
  game: { food: 'game', name: 'Rabbit and venison', heat: { f: 160, c: 71 } },
  organ: { food: 'organ', name: 'Liver, kidney, heart and tongue', heat: { f: 160, c: 71 }, source: { name: 'US Department of Agriculture', url: 'https://www.fsis.usda.gov/food-safety/safe-food-handling-and-preparation/meat-catfish/beef-farm-table' } },
  fish: { food: 'fish', name: 'Fish', heat: { f: 145, c: 63 } },
  shellfish: { food: 'shellfish', name: 'Shrimp, lobster, crab and scallops', look: 'cook until the flesh is pearly or white and you cannot see through it' },
  shells: { food: 'shells', name: 'Clams, oysters and mussels', look: 'cook until the shells open' },
  eggs: { food: 'eggs', name: 'Egg dishes', heat: { f: 160, c: 71 } }
};

// Which row a line belongs to. A food is what its last word says: "chicken stock" is stock, "goat cheese" is cheese,
// and "5% fat beef mince" is mince whatever stands before it.

/** Made of an animal and no longer raw meat, wherever the word stands: a stock, a sauce, a spice for it. */
const MADE_OF = /\b(?:stock|broth|bouillon|gravy|soup|sauce|paste|seasoning|powder|flavou?r(?:ed|ing)?)\b/;
/** Cooked or cured already. Smoked haddock and cod are still raw fish. */
const READY = /(?<!\bslow[- ])\bcooked\b|\b(?:leftover|rotisserie|canned|tinned|cured|deli|smoked(?! (?:haddock|cod)))\b/;
/** Not an animal at all. */
const NO_MEAT = /\b(?:vegan|vegetarian|veggie|plant[- ]based|meatless|meat[- ]free|quorn|soya|soy (?:mince|protein|chicken)|seitan|mock|imitation)\b|\b(?:chicken|beef|meat)[- ]style\b/;
/** A burger, a steak or a mince made of these holds no meat unless a meat is named too. */
const FROM_PLANTS = /\b(?:tofu|tempeh|jackfruit|beans?|lentils?|chickpeas?|falafel|mushrooms?|portobello|cauliflower|celeriac|cabbage|aubergine|eggplant|halloumi|paneer|pumpkin|squash|tomato(?:es)?|beetroot|beets?|quinoa|vegetable|watermelon|nut)\b/;
/** Last words that make another thing of the animal before them. */
const OTHER_THING =
  /\b(?:fat|dripping|suet|lard|jerky|roe|oil|juice|crackers?|cheeses?|milk|yogh?urt|butter|tomato(?:es)?|lettuce|mushrooms?|beans?|peas|bread|buns?|(?:burger|hot dog) rolls?|eggs?|noodles?|p[a\u00e2]t[e\u00e9]|rub|marinade|glaze|bones?|gelatine?|salad|bacon|pancetta|guanciale|prosciutto|salami|pepperoni|ham|speck|pastrami|mortadella|frankfurters?|hot ?dogs?|anchov(?:y|ies)|sticks|mince pies?)$/;
const POULTRY = /\b(?:chicken|turkey|duck|goose|poultry|poussin|hen|quail|pheasant|partridge|guinea fowl|giblets|gizzards?)\b/;
const GAME = /\b(?:rabbit|venison|deer)\b/;
const MEAT = /\b(?:beef|pork|veal|lamb|mutton|hogget|goat|bison|steaks?|brisket|sirloin|rib-?eye|(?:short|spare|baby back|prime) ?ribs?|rack of ribs|oxtail|ox|gammon|(?:raw|fresh) ham|(?:stew(?:ing)?|braising) meat)\b/;
const ORGAN = /\blivers?\b|\bkidneys?\b|\btripe\b|\bsweetbreads?\b|\b(?:beef|ox|lamb'?s?|pig'?s?|pork|calf'?s?|calves'?|veal) (?:hearts?|tongues?)\b/;
const GROUND = /\b(?:ground|minced?|sausages?|sausagemeat|bratwurst|meatballs?|(?:ham)?burgers?|patties|patty|kofta|keema|meatloaf|(?:fresh|raw|uncooked|cooking|mexican) chorizo)\b/;
/** Of these the meat need not be named: "burgers", "mince", "sausages". "Ground" alone may be pepper, and "minced" garlic. */
const GROUND_ALONE = /\b(?:mince|sausages?|sausagemeat|bratwurst|meatballs?|(?:ham)?burgers?|kofta|keema|meatloaf|(?:minced|ground) meat|(?:fresh|raw|uncooked|cooking|mexican) chorizo)\b/;
const FISH = /\b(?:fish|salmon|cod|tuna|trout|haddock|halibut|tilapia|sea ?bass|sea ?bream|snapper|mackerel|sardines?|herrings?|pollock|monkfish|swordfish|catfish|hake|sole|plaice|whiting|turbot|barramundi|mahi[- ]mahi|perch)\b/;
const SHELLFISH = /\b(?:shrimps?|prawns?|lobsters?|crabs?|crabmeat|scallops?|langoustines?|cray ?fish|crawfish|scampi)\b/;
const SHELLS = /\b(?:clams?|mussels?|oysters?)\b/;
const EGG_DISH = /\b(?:quiche|frittata|omelett?e?|strata|egg (?:bake|casserole|muffins?|bites)|breakfast casserole|custard|carbonara|tortilla espa[n\u00f1]ola|spanish tortilla|scrambled eggs)\b/i;

/** The row for one ingredient, or null when the official pages do not have it. */
export const safeTempOf = (item: string): SafeTemp | null => {
  const line = item.toLowerCase().replace(/\b(?:bone|skin|shell)[- ](?:in|on|off)\b/g, ' ');
  // "Tuna in oil" is a tin. Otherwise what comes after "with", "in" or "for" is not what the line is about.
  if (/\bin (?:\w+ )?(?:oil|brine|water|juice)\b/.test(line)) return null;
  const food = line.split(/\s+(?:with|in|on|for|from|wrapped|topped|stuffed)\s|[,;(]/)[0].replace(/[^a-z\u00c0-\u024f'%-]+/g, ' ').trim();
  if (MADE_OF.test(food) || READY.test(food) || NO_MEAT.test(food) || (OTHER_THING.test(food) && !/\b(?:raw|fresh) ham$/.test(food))) return null;
  // The chart has one figure for all poultry: whole, minced, and what is inside it.
  if (POULTRY.test(food)) return SAFE_TEMPS.poultry;
  if (GAME.test(food)) return SAFE_TEMPS.game;
  if (ORGAN.test(food)) return SAFE_TEMPS.organ;
  const plants = FROM_PLANTS.test(food);
  if (GROUND.test(food) && MEAT.test(food) && (!plants || /\b(?:beef|pork|veal|lamb)\b/.test(food))) return SAFE_TEMPS.ground;
  if (FISH.test(food)) return SAFE_TEMPS.fish;
  if (SHELLFISH.test(food)) return SAFE_TEMPS.shellfish;
  if (SHELLS.test(food)) return SAFE_TEMPS.shells;
  if (plants && !/\b(?:beef|pork|veal|lamb|mutton|goat|bison)\b/.test(food)) return null;
  if (GROUND_ALONE.test(food)) return SAFE_TEMPS.ground;
  return MEAT.test(food) ? SAFE_TEMPS.cut : null;
};

const HEAT = /\b(?:bak(?:e|ed|ing)|roast(?:ed|ing)?|fr(?:y|ied|ying)|simmer(?:ed|ing)?|grill(?:ed|ing)?|cook(?:ed|ing)?|sear(?:ed|ing)?|brown(?:ed|ing)?|poach(?:ed|ing)?|steam(?:ed|ing)?|brais(?:e|ed|ing)|boil(?:ed|ing)?|barbecue|broil(?:ed|ing)?|saut[e\u00e9](?:ed|ing)?)\b/i;
const INSIDE = /\b(?:inside|internal(?:ly)?|cent(?:er|re)|middle|thermometer|probe|thickest|reach(?:es)?|registers?|reads?)\b/i;

export interface Heat { c: number; f: number; start: number; end: number; /** The scale it is written in. */ as: 'C' | 'F' }
const toF = (c: number): number => (c * 9) / 5 + 32;
const toC = (f: number): number => ((f - 32) * 5) / 9;
/** Every temperature a step names, in both scales. A bare "180 degrees" without a scale is left alone: it could be either. */
export const heatsIn = (text: string): Heat[] => {
  const out: Heat[] = [];
  for (const m of text.matchAll(/(\d{2,3})\s*(?:\u00b0|\u00ba|degrees?\s*|deg\.?\s*)?\s*(C|F|celsius|fahrenheit|centigrade)\b/gi)) {
    const n = Number(m[1]);
    const bare = m[2].length === 1 && !/[\u00b0\u00ba]|deg/i.test(m[0]);
    if (bare && !/^\d{2,3}\s?[CF]$/.test(m[0])) continue;
    const as = /^f/i.test(m[2]) ? 'F' : 'C';
    out.push({ c: Math.round(as === 'C' ? n : toC(n)), f: Math.round(as === 'F' ? n : toF(n)), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length, as });
  }
  return out;
};
/** An oven dial moves in steps of five: "390 \u00b0F" for 200 \u00b0C. */
export const otherScale = (h: Heat): string => (h.as === 'C' ? `${h.f >= 212 ? Math.round(h.f / 5) * 5 : h.f} \u00b0F` : `${h.c >= 100 ? Math.round(h.c / 5) * 5 : h.c} \u00b0C`);
export const bothScales = (t: { c: number; f: number }, metricFirst = true): string => (metricFirst ? `${t.c} \u00b0C (${t.f} \u00b0F)` : `${t.f} \u00b0F (${t.c} \u00b0C)`);
/** What the official page asks for: "74 \u00b0C (165 \u00b0F) inside", "cook until the shells open". */
export const safeWords = (t: SafeTemp): string => (t.heat ? `${bothScales(t.heat)} inside${t.rest ? `, then ${t.rest} min rest` : ''}` : (t.look ?? ''));

export interface SafePoint {
  temp: SafeTemp;
  /** The ingredients it is about, by place in the list. Empty for an egg dish. */
  ingredients: number[];
  /** The step where it is cooked last, or null when the steps do not say. */
  step: number | null;
  /** The recipe names a lower temperature inside it than the official one. */
  low?: { step: number; c: number; f: number };
}

/** Right before a temperature: "until it is", "cook to". */
const UP_TO = /\b(?:to|until|till|hits?|at least)\s+(?:(?:it|they|the [a-z]+)\s+(?:is|are|hits?|reach(?:es)?|reads?|registers?)\s+)?(?:about\s+|around\s+|at least\s+)?$/i;
/** The heat around the food, not inside it. */
const AROUND = /\b(?:oven|preheat(?:ed)?|smoker|water bath|barbecue|bbq|fridge|refrigerator|freezer)\b/i;
/** The temperatures inside food that a step gives. The oven's and the pan's are left out. */
const insideHeats = (text: string): Heat[] =>
  heatsIn(text).filter((h) => {
    if (h.c < 40 || h.c >= 100) return false;
    const before = text.slice(0, h.start);
    const clause = before.slice(Math.max(before.lastIndexOf('. '), before.lastIndexOf('; '), before.lastIndexOf(', ')) + 1);
    return !AROUND.test(clause) && (INSIDE.test(text) || UP_TO.test(before));
  });
const MEAT_WORD = /\b(?:meat|roast|joint|bird|fillets?|steaks?|chops?|burgers?|patties|meatballs?|thickest)\b/i;
/** Things that are warmed to a temperature of their own. */
const LIQUID = /\b(?:water|milk|oil|syrup|sugar|yeast|dough|chocolate|custard|cream|jam|bread|loaf|loaves|cake)\b/i;

/** Where the chart matters in this recipe. `uses(step)` says which ingredients a step names. */
export const safePoints = (r: Pick<CookRecipe, 'title' | 'ingredients' | 'steps'>, uses: (step: string, all: readonly CookIngredient[]) => number[]): SafePoint[] => {
  const rows = r.ingredients.map((ing) => (ing.unit === 'can' || /^(?:already |pre-?)?cooked\b|\b(?:leftover|rotisserie)\b/i.test(ing.note ?? '') ? null : safeTempOf(ing.note && /\bground|minced?\b/i.test(ing.note) ? `${ing.note.replace(/[,;]/g, ' ')} ${ing.item}` : ing.item)));
  const byFood = new Map<SafeFood, number[]>();
  rows.forEach((t, i) => {
    if (t) byFood.set(t.food, [...(byFood.get(t.food) ?? []), i]);
  });
  const used = r.steps.map((s) => uses(s.text, r.ingredients));
  // "Cook on until a thermometer in the thickest part reads 60 \u00b0C" names no food: it is held to the highest figure
  // among the raw meats of the recipe.
  const highest = rows.reduce<SafeTemp | null>((a, b) => (b?.heat && (!a?.heat || b.heat.f > a.heat.f) ? b : a), null);
  const about = (n: number, food: SafeFood): boolean => {
    const named = used[n].flatMap((i) => (rows[i]?.heat ? [rows[i].food] : []));
    if (named.length) return named.includes(food);
    return food === highest?.food && (MEAT_WORD.test(r.steps[n].text) || !LIQUID.test(r.steps[n].text));
  };
  const points: SafePoint[] = [];
  for (const [food, ingredients] of byFood) {
    const temp = SAFE_TEMPS[food];
    let step: number | null = null;
    r.steps.forEach((s, n) => {
      // "Add the chicken back and simmer": the last step that heats it is the one to check it in.
      if (HEAT.test(s.text) && used[n].some((i) => ingredients.includes(i))) step = n;
    });
    let low: SafePoint['low'];
    r.steps.forEach((s, n) => {
      if (low || !temp.heat || !about(n, food)) return;
      const heats = insideHeats(s.text);
      // "Take it out at 60 \u00b0C and let it rest to 63 \u00b0C" ends where it should.
      const said = heats.some((h) => h.f >= temp.heat!.f) ? undefined : heats[heats.length - 1];
      if (said) low = { step: n, c: said.c, f: said.f };
    });
    points.push({ temp, ingredients, step, ...(low ? { low } : {}) });
  }
  if (EGG_DISH.test(r.title) && r.ingredients.some((i) => /\beggs?\b/i.test(i.item))) {
    let step: number | null = null;
    r.steps.forEach((s, n) => {
      if (/\beggs?\b/i.test(s.text)) step = n;
    });
    points.push({ temp: SAFE_TEMPS.eggs, ingredients: [], step });
  }
  return points;
};
