// Recipes that can be scaled, shopped for and timed. Reads what the text says and leaves the rest empty.
import { findDate, without } from './dates.js';
import type { Ingredient, KitchenData, Meal, PlannedMeal, Recipe, ShoppingItem } from './types.js';

const FRACTIONS: Record<string, number> = { '\u00bd': 1 / 2, '\u2153': 1 / 3, '\u2154': 2 / 3, '\u00bc': 1 / 4, '\u00be': 3 / 4, '\u215b': 1 / 8, '\u215c': 3 / 8, '\u215d': 5 / 8, '\u215e': 7 / 8, '\u2155': 1 / 5 };
const FRACTION_CHARS = Object.keys(FRACTIONS).join('');
const UNITS: [string, RegExp][] = [
  ['tbsp', /^(?:tbsps?|tbs|tablespoons?|tblsp)\.?$/i], ['tsp', /^(?:tsps?|teaspoons?)\.?$/i], ['cup', /^cups?$/i], ['oz', /^(?:oz|ounces?)\.?$/i],
  ['lb', /^(?:lbs?|pounds?)\.?$/i], ['g', /^(?:g|grams?|gr)\.?$/i], ['kg', /^(?:kg|kilos?|kilograms?)\.?$/i], ['ml', /^(?:ml|millilit(?:er|re)s?)\.?$/i],
  ['l', /^(?:l|lit(?:er|re)s?)\.?$/i], ['pint', /^pints?$/i], ['quart', /^(?:quarts?|qts?)$/i], ['clove', /^cloves?$/i], ['can', /^(?:cans?|tins?)$/i], ['pinch', /^pinch(?:es)?$/i], ['handful', /^handfuls?$/i],
  ['bunch', /^bunch(?:es)?$/i], ['slice', /^slices?$/i], ['stick', /^sticks?$/i], ['sprig', /^sprigs?$/i], ['pack', /^(?:packs?|packets?|packages?|pkgs?)$/i], ['piece', /^pieces?$/i], ['head', /^heads?$/i], ['stalk', /^stalks?$/i], ['fl oz', /^fl\.?oz\.?$/i], ['dash', /^dash(?:es)?$/i]
];
const PLURAL: Record<string, string> = { cup: 'cups', pint: 'pints', quart: 'quarts', clove: 'cloves', can: 'cans', pinch: 'pinches', handful: 'handfuls', bunch: 'bunches', slice: 'slices', stick: 'sticks', sprig: 'sprigs', pack: 'packs', piece: 'pieces', head: 'heads', stalk: 'stalks', dash: 'dashes' };

const NUM = `(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?\\s*[${FRACTION_CHARS}]?|[${FRACTION_CHARS}])`;
const toNumber = (s: string): number => {
  let total = 0;
  for (const part of s.trim().replace(new RegExp(`([${FRACTION_CHARS}])`, 'g'), ' $1 ').split(/\s+/).filter(Boolean)) {
    if (part in FRACTIONS) total += FRACTIONS[part];
    else if (part.includes('/')) {
      const [a, b] = part.split('/').map(Number);
      total += b ? a / b : 0;
    } else total += Number(part.replace(',', '.'));
  }
  return total;
};

/** "1 1/2 cups plain flour, sifted" into a quantity, a unit, an item and a note. The line itself is always kept. */
export const parseIngredient = (line: string): Ingredient => {
  const raw = line.replace(/^[\s\u2022\u25aa\u25a2\u25e6*\-\u2013\u2014]+/, '').replace(/\s+/g, ' ').trim();
  const m = new RegExp(`^(?:(?:about|approx\\.?|around)\\s+)?(${NUM})(?:\\s*(?:-|\\u2013|to)\\s*(${NUM}))?\\s*(?:x\\s+)?(.*)$`, 'i').exec(raw);
  if (!m || !m[3]) {
    const pinch = /^(?:an?\s+)?(pinch|handful|dash|bunch|splash|knob|drizzle)\s+(?:of\s+)?(.+)$/i.exec(raw);
    if (pinch) {
      const unit = UNITS.find(([, re]) => re.test(pinch[1]))?.[0];
      if (unit) return { ...splitNote(pinch[2]), qty: 1, unit, raw };
    }
    return { ...splitNote(raw), raw };
  }
  const qty = toNumber(m[1]);
  const max = m[2] ? toNumber(m[2]) : undefined;
  let rest = m[3].trim();
  // "1 (14 oz) can tomatoes": the pack size stays in the note.
  const pack = /^\(([^)]*)\)\s*/.exec(rest);
  if (pack) rest = rest.slice(pack[0].length);
  const two = /^(fl\.?\s?oz\.?)\s+/i.exec(rest);
  const word = two ? two[1] : (/^([a-zA-Z]+\.?)(?=\s|$)/.exec(rest)?.[1] ?? '');
  const unit = two ? 'fl oz' : UNITS.find(([, re]) => re.test(word))?.[0];
  if (unit) rest = rest.slice(word.length).trim().replace(/^of\s+/i, '');
  const split = splitNote(rest || word);
  const note = [pack?.[1], split.note].filter(Boolean).join(', ');
  return { item: split.item, ...(note ? { note } : {}), ...(qty > 0 ? { qty } : {}), ...(max && max > qty ? { qtyMax: max } : {}), ...(unit ? { unit } : {}), raw };
};
const splitNote = (s: string): { item: string; note?: string } => {
  const paren = /^([^(]+)\(([^)]*)\)\s*(.*)$/.exec(s);
  if (paren && paren[1].trim()) return { item: `${paren[1].trim()} ${paren[3]}`.replace(/\s*,\s*$/, '').trim(), note: paren[2].trim() || undefined };
  const at = s.indexOf(', ');
  return at > 0 ? { item: s.slice(0, at).trim(), note: s.slice(at + 2).trim() || undefined } : { item: s.trim() };
};

const NICE = [0, 1 / 8, 1 / 4, 1 / 3, 3 / 8, 1 / 2, 5 / 8, 2 / 3, 3 / 4, 7 / 8, 1];
const GLYPH: Record<number, string> = { [1 / 8]: '\u215b', [1 / 4]: '\u00bc', [1 / 3]: '\u2153', [3 / 8]: '\u215c', [1 / 2]: '\u00bd', [5 / 8]: '\u215d', [2 / 3]: '\u2154', [3 / 4]: '\u00be', [7 / 8]: '\u215e' };
const METRIC = new Set(['g', 'kg', 'ml', 'l']);
/** A quantity a cook can measure: fractions for cups and spoons, rounded numbers for grams. */
export const niceQty = (n: number, unit?: string): string => {
  if (!(n > 0)) return '';
  if (unit && METRIC.has(unit)) {
    if (unit === 'kg' || unit === 'l') return String(Math.round(n * 100) / 100);
    return String(n >= 100 ? Math.round(n / 5) * 5 : n >= 10 ? Math.round(n) : Math.round(n * 10) / 10);
  }
  const whole = Math.floor(n + 1e-9);
  const rest = n - whole;
  const near = NICE.reduce((a, b) => (Math.abs(b - rest) < Math.abs(a - rest) ? b : a), 0);
  if (near === 1) return String(whole + 1);
  if (near === 0) return whole ? String(whole) : '\u215b';
  return `${whole || ''}${GLYPH[near]}`;
};
export const ingredientAmount = (i: Ingredient, scale = 1): string => {
  if (i.qty === undefined) return '';
  const low = niceQty(i.qty * scale, i.unit);
  const high = i.qtyMax ? niceQty(i.qtyMax * scale, i.unit) : '';
  const range = high && high !== low ? `${low} to ${high}` : low;
  if (!i.unit) return range;
  const many = (i.qtyMax ?? i.qty) * scale > 1;
  return `${range} ${many ? (PLURAL[i.unit] ?? i.unit) : i.unit}`;
};

export interface StepTimer { seconds: number; label: string; start: number; end: number }
/** Every time a step names. A range uses the shorter end, so nothing burns while the timer still runs. */
export const stepTimers = (step: string): StepTimer[] => {
  const re = /(\d+(?:\.\d+)?|\u00bd|half an?|an?|one|two|three|five|ten|fifteen|twenty|thirty)(?:\s*(?:-|\u2013|to)\s*(\d+))?\s*(?:more\s+)?(hours?|hrs?|minutes?|mins?|seconds?|secs?)\b(?:\s*(?:and\s+)?(\d+)\s*(minutes?|mins?))?/gi;
  const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, '\u00bd': 0.5, 'half a': 0.5, 'half an': 0.5 };
  const out: StepTimer[] = [];
  for (const m of step.matchAll(re)) {
    const word = m[1].toLowerCase();
    const n = words[word] ?? Number(word);
    if (!Number.isFinite(n)) continue;
    const unit = /^h/i.test(m[3]) ? 3600 : /^m/i.test(m[3]) ? 60 : 1;
    const seconds = Math.round(n * unit) + (m[4] ? Number(m[4]) * 60 : 0);
    if (seconds < 5 || seconds > 24 * 3600) continue;
    // "a minute" inside "for a minute" is a time; "a second pan" is not.
    if (unit === 1 && (word === 'a' || word === 'an' || word === 'one')) continue;
    const start = m.index ?? 0;
    out.push({ seconds, label: timerWords(seconds), start, end: start + m[0].length });
  }
  return out.filter((t, i) => out.findIndex((x) => x.seconds === t.seconds) === i).slice(0, 4);
};
export const timerWords = (s: number): string => {
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (!h && s < 60) return `${s} sec`;
  return [h ? `${h} hr` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
};
/** The ingredients a step uses, by name, so cook mode can show how much without scrolling back. */
export const stepIngredients = (step: string, all: readonly Ingredient[]): Ingredient[] => {
  const s = ` ${step.toLowerCase().replace(/[^a-z\u00c0-\u024f ]+/g, ' ')} `;
  return all.filter((i) => {
    const words = i.item.toLowerCase().replace(/[^a-z\u00c0-\u024f ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !WEAK.has(w));
    if (!words.length) return false;
    const last = words[words.length - 1];
    const stem = last.replace(/(?:es|s)$/, '');
    return s.includes(` ${last}`) || (stem.length > 2 && s.includes(` ${stem}`)) || (words.length > 1 && s.includes(` ${words[0]} `) && !COMMON.has(words[0]));
  });
};
const WEAK = new Set(['fresh', 'large', 'small', 'medium', 'chopped', 'plain', 'all', 'purpose', 'extra', 'virgin', 'finely', 'ground', 'dried', 'and', 'for', 'the', 'more', 'plus', 'taste', 'serve', 'ripe', 'whole', 'sliced', 'grated', 'unsalted']);
const COMMON = new Set(['black', 'white', 'red', 'green', 'sea', 'hot', 'cold', 'baking', 'brown', 'yellow', 'olive', 'soy']);

export const AISLES = ['Produce', 'Meat and fish', 'Dairy and eggs', 'Bakery', 'Pantry', 'Spices', 'Frozen', 'Drinks', 'Household', 'Other'] as const;
const AISLE_WORDS: [string, RegExp][] = [
  ['Household', /\b(foil|cling ?film|paper towels?|kitchen roll|toilet (?:paper|roll)|detergent|soap|bin bags|trash bags|sponges?|batteries|shampoo)\b/i],
  ['Frozen', /\bfrozen\b|\bice cream\b/i],
  ['Spices', /\b(?:ground|dried) (?:cumin|coriander|ginger|cinnamon|chilli|chili|oregano|thyme|basil|turmeric|nutmeg|black pepper)\b|\b(cumin|paprika|turmeric|cinnamon|nutmeg|oregano|curry powder|garam masala|chil[li]+ (?:flakes|powder)|bay lea(?:f|ves)|peppercorns?|black pepper|salt|vanilla|cardamom|cayenne|allspice|saffron|five[- ]spice)\b/i],
  ['Pantry', /\b(?:coconut milk|peanut butter|(?:chicken|beef|vegetable|fish) (?:stock|broth)|tomato (?:paste|puree|sauce)|(?:canned|tinned|chopped|crushed|plum) tomato(?:es)?|fish sauce|corn ?(?:starch|flour))\b/i],
  ['Meat and fish', /\b(chicken|beef|pork|lamb|turkey|bacon|sausages?|ham|mince|steak|salmon|tuna|cod|fish|shrimp|prawns?|chorizo|pancetta|duck|anchov(?:y|ies)|mussels|crab|veal|prosciutto)\b/i],
  ['Dairy and eggs', /\b(milk|butter|cheese|cheddar|parmesan|mozzarella|feta|ricotta|gruy[e\u00e8]re|cream|yogh?urt|eggs?|cr[e\u00e8]me fra[i\u00ee]che|buttermilk|ghee|halloumi|tofu|mascarpone|paneer)\b/i],
  ['Bakery', /\b(bread|baguette|buns?|rolls?|tortillas?|pita|naan|bagels?|croissants?|sourdough|breadcrumbs|wraps?)\b/i],
  ['Produce', /\b(onions?|garlic|shallots?|tomato(?:es)?|potato(?:es)?|carrots?|celery|peppers?|chill?i(?:es|s)?|spinach|kale|lettuce|cabbage|broccoli|cauliflower|courgettes?|zucchini|aubergine|eggplant|cucumbers?|mushrooms?|ginger|lemons?|limes?|oranges?|apples?|bananas?|berries|strawberr(?:y|ies)|blueberr(?:y|ies)|avocados?|basil|parsley|cilantro|coriander|mint|dill|thyme|rosemary|sage|chives|scallions?|spring onions?|leeks?|peas|green beans|corn|squash|pumpkin|beetroot|beets?|radish(?:es)?|asparagus|fennel|rocket|arugula|salad|herbs?|mangos?|mangoes|pears?|grapes?|sweet potato(?:es)?|bok choy|pak choi)\b/i],
  ['Drinks', /\b(wine|beer|juice|coffee|tea|soda|sparkling water|cola)\b/i],
  ['Pantry', /\b(flour|sugar|rice|pasta|spaghetti|penne|noodles?|oil|vinegar|stock|broth|beans|lentils|chickpeas|oats|honey|syrup|soy sauce|mustard|ketchup|mayonnaise|yeast|baking (?:powder|soda)|cocoa|chocolate|nuts?|almonds?|walnuts?|cashews?|peanuts?|seeds?|quinoa|couscous|cereal|jam|olives|capers|raisins|tahini|miso|crackers|cornflour|polenta)\b/i]
];
export const aisleOf = (item: string): string => AISLE_WORDS.find(([, re]) => re.test(item))?.[0] ?? 'Other';

/** The same thing bought twice: "2 onions" and "1 onion". */
export const shopKey = (item: string): string =>
  item.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z\u00c0-\u024f ]+/g, ' ').split(/\s+/).filter((w) => w && !WEAK.has(w)).map((w) => (w.length > 3 ? w.replace(/(?:oes)$/, 'o').replace(/ies$/, 'y').replace(/([^s])s$/, '$1') : w)).join(' ').trim();

export interface ShopLine { item: string; qty?: string; aisle: string; fromRecipeId?: string }
/** What a recipe needs that is not already on the list. Water, salt and pepper are not shopping. */
export const missingFor = (r: Recipe, k: KitchenData, scale = 1): ShopLine[] => {
  const have = new Set(k.shopping.filter((s) => !s.done).map((s) => shopKey(s.item)));
  const out: ShopLine[] = [];
  for (const i of r.ingredients) {
    const key = shopKey(i.item);
    if (!key || have.has(key) || /^(?:water|salt|pepper|salt pepper|salt and pepper|black pepper|ice)$/.test(key)) continue;
    have.add(key);
    const qty = ingredientAmount(i, scale);
    out.push({ item: i.item[0].toUpperCase() + i.item.slice(1), ...(qty ? { qty } : {}), aisle: aisleOf(i.item), fromRecipeId: r.id });
  }
  return out;
};
/** "2 lemons" into a quantity and an item; plain text otherwise. */
export const parseShopLine = (text: string): ShopLine | null => {
  const raw = text.trim();
  if (!raw) return null;
  const i = parseIngredient(raw);
  // What stands in brackets is part of what to buy: "bread (gluten free)".
  const item = `${i.item || raw}${i.note && /\(/.test(raw) ? ` (${i.note})` : ''}`;
  const qty = ingredientAmount(i);
  return { item: item[0].toUpperCase() + item.slice(1), ...(qty ? { qty } : {}), aisle: aisleOf(item) };
};
export const byAisle = (items: readonly ShoppingItem[]): { aisle: string; items: ShoppingItem[] }[] => {
  const order = (a: string) => { const i = (AISLES as readonly string[]).indexOf(a); return i < 0 ? 99 : i; };
  const groups = new Map<string, ShoppingItem[]>();
  for (const s of items) groups.set(s.aisle, [...(groups.get(s.aisle) ?? []), s]);
  return [...groups].map(([aisle, list]) => ({ aisle, items: list })).sort((a, b) => order(a.aisle) - order(b.aisle));
};

/** "Tacos friday", "Soup for lunch tomorrow". Dinner today unless it says otherwise. */
export const parseMeal = (text: string, today: string): { date: string; meal: Meal; text: string } | null => {
  const date = findDate(text, { today, lean: 'future' });
  const kind = /\b(?:for\s+)?(breakfast|lunch|dinner|tonight)\b/i.exec(text);
  const name = without(text, [date, kind && { start: kind.index, end: kind.index + kind[0].length }]);
  return name ? { date: date?.day ?? today, meal: kind && /breakfast|lunch/i.test(kind[1]) ? (kind[1].toLowerCase() as Meal) : 'dinner', text: name[0].toUpperCase() + name.slice(1, 80) } : null;
};
/** The person's own recipe when the words name one. */
export const recipeFor = (d: KitchenData | null | undefined, words: string): Recipe | undefined => (words.length > 2 ? d?.recipes.find((r) => r.title.toLowerCase().includes(words.toLowerCase())) : undefined);
/** One plan for each meal of each day: the new one takes the place of what was there. */
export const withMeal = (d: KitchenData, m: PlannedMeal): KitchenData => ({ ...d, plan: [...d.plan.filter((p) => !(p.date === m.date && p.meal === m.meal)), m] });
