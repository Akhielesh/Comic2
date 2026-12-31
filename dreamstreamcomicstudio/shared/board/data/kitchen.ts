// Recipes that can be scaled, shopped for and timed. Reads what the text says and leaves the rest empty.
import { findDate, without } from './dates.js';
import { endsInNumber, FIGURES, FRACTION_CHARS, GRAMS, hasFigure, inUnit, ML, NUMBER_WORDS, numberOf, PART_WORDS, plainSlashes } from './numbers.js';
import type { Ingredient, KitchenData, Meal, FoodAmount, PlannedMeal, Recipe, ShoppingItem } from './types.js';

const UNITS: [string, RegExp][] = [
  ['tbsp', /^(?:tbsps?|tbs|tablespoons?|tblsp)\.?$/i], ['tsp', /^(?:tsps?|teaspoons?)\.?$/i], ['cup', /^cups?$/i], ['oz', /^(?:oz|ounces?)\.?$/i],
  ['lb', /^(?:lbs?|pounds?)\.?$/i], ['g', /^(?:g|grams?|gr)\.?$/i], ['kg', /^(?:kg|kilos?|kilograms?)\.?$/i], ['ml', /^(?:ml|millilit(?:er|re)s?)\.?$/i],
  ['l', /^(?:l|lit(?:er|re)s?)\.?$/i], ['pint', /^pints?$/i], ['quart', /^(?:quarts?|qts?)$/i], ['clove', /^cloves?$/i], ['can', /^(?:cans?|tins?)$/i], ['pinch', /^pinch(?:es)?$/i], ['handful', /^handfuls?$/i],
  ['bunch', /^bunch(?:es)?$/i], ['slice', /^slices?$/i], ['stick', /^sticks?$/i], ['sprig', /^sprigs?$/i], ['pack', /^(?:packs?|packets?|packages?|pkgs?)$/i], ['piece', /^pieces?$/i], ['head', /^heads?$/i], ['stalk', /^stalks?$/i], ['fl oz', /^fl\.?oz\.?$/i], ['dash', /^dash(?:es)?$/i]
];
const PLURAL: Record<string, string> = { cup: 'cups', pint: 'pints', quart: 'quarts', clove: 'cloves', can: 'cans', pinch: 'pinches', handful: 'handfuls', bunch: 'bunches', slice: 'slices', stick: 'sticks', sprig: 'sprigs', pack: 'packs', piece: 'pieces', head: 'heads', stalk: 'stalks', dash: 'dashes' };

/** Figures, or "half a", "two", "a dozen": at the start of a line. "Half and half" and "a little" are no numbers. */
const COUNT = new RegExp(`^(?:(?:about|approx\\.?|around|roughly)\\s+)?(?:(${FIGURES})(?:\\s*(-|\\u2013|\\u2014|\\bto\\b|\\bor\\b)\\s*(${FIGURES}))?|(${PART_WORDS})(?=\\s)(?!\\s+(?:and|&|fat|the)\\b)|(${NUMBER_WORDS}|a\\s+dozen|an?)(?:\\s+(?:to|or)\\s+(${NUMBER_WORDS}))?(?=\\s)(?!\\s+(?:few|little|bit|lot|touch|couple|handful|pinch|dash|bunch)\\b))\\s*(?:x\\s+|\\u00d7\\s*)?`, 'i');
const MEASURES = 'fl\\.?\\s?oz|tbsps?|tablespoons?|tblsp|tbs|tsps?|teaspoons?|cups?|ounces?|oz|pounds?|lbs?|kilograms?|kilos?|kg|grams?|gr|g|millilit(?:er|re)s?|ml|lit(?:er|re)s?|l|pints?|quarts?|qts?|sticks?';
/** One measure: "9 oz", "4 1/2 oz", "2lb". */
const MEASURE = `(${FIGURES})(?:\\s*(?:-|\\u2013|to)\\s*(${FIGURES}))?[\\s-]*(${MEASURES})\\b\\.?`;
const AT_MEASURE = new RegExp(`^${MEASURE}`, 'i');
const unitOf = (word: string): string | undefined => UNITS.find(([, re]) => re.test(word))?.[0];

/** "2 lb 4 oz", "1 cup + 2 tbsp": one amount in two units. */
const readMeasure = (text: string): { more: FoodAmount; length: number } | null => {
  const m = AT_MEASURE.exec(text);
  const unit = m && unitOf(m[3].replace(/^fl\.?\s?oz$/i, 'fl oz'));
  if (!unit) return null;
  const qty = numberOf(m[1], unit);
  const max = m[2] ? numberOf(m[2], unit) : 0;
  if (!(qty > 0)) return null;
  return joined({ more: { qty, ...(max > qty ? { qtyMax: max } : {}), unit }, length: m[0].length }, text);
};
const joined = <T extends { more: FoodAmount; length: number }>(first: T, text: string): T => {
  const plus = /^\s*(?:(\+|&|plus\b|and\b|minus\b|less\b)\s*)?/i.exec(text.slice(first.length))!;
  const at = first.length + plus[0].length;
  const m = first.more.qtyMax ? null : AT_MEASURE.exec(text.slice(at));
  const unit = m && !m[2] ? unitOf(m[3]) : undefined;
  const one = unit ? inUnit(unit, first.more.unit!) : null;
  // The second part is the smaller unit: "2 lb 4 oz". Anything else is another amount, not more of this one.
  if (!m || !one || one >= 1) return first;
  const length = at + m[0].length;
  return { ...first, more: { ...first.more, qty: first.more.qty + numberOf(m[1], unit) * one * (/minus|less/i.test(plus[1] ?? '') ? -1 : 1), written: text.slice(0, length).trim() }, length };
};
const ABOUT = '(?:(?:about|approx(?:imately|\\.)?|around|roughly|or|scant|total(?:\\s+of)?|~|\\u2248|=)\\s*)*';
/** The same amount said again, and nothing else: "120 g", "about 4 1/2 oz / 125 g". Null when it says anything more. */
const sayAgain = (text: string): FoodAmount[] | null => {
  const out: FoodAmount[] = [];
  let rest = text.trim();
  while (rest && out.length < 4) {
    rest = rest.slice(new RegExp(`^${ABOUT}`, 'i').exec(rest)![0].length);
    const one = readMeasure(rest);
    if (!one) return null;
    out.push(one.more);
    rest = rest.slice(one.length).replace(/^\s*(?:(?:in\s+)?total|altogether|combined|in all)\b/i, '').replace(/^\s*[;,/|]\s*/, '').trim();
  }
  return out.length && !rest ? out : null;
};
const MEASURED = new Set([...Object.keys(ML), ...Object.keys(GRAMS), 'stick']);

/**
 * "1 1/2 cups plain flour, sifted" into a quantity, a unit, an item and a note. The line itself is always kept. An
 * amount said twice ("250 g/9 oz", "1 cup (120 g)") goes into `also`, so that both follow the servings.
 */
export const parseIngredient = (line: string): Ingredient => {
  const raw = line.replace(/^[\s\u2022\u25aa\u25a2\u25e6*\-\u2013\u2014]+/, '').replace(/\s+/g, ' ').trim();
  const text = plainSlashes(raw);
  // "Juice of 1 lemon": the lemon is what is counted.
  const part = /^((?:finely |freshly )?(?:grated |squeezed )?(?:juice|zest|rind|peel)(?:(?: and| &) (?:juice|zest))?) (?:of|from) (?=\S)/i.exec(text);
  if (part) {
    const of = parseIngredient(text.slice(part[0].length));
    if (of.qty !== undefined && !of.unit) return { ...of, note: [part[1].toLowerCase(), of.note].filter(Boolean).join(', '), raw };
  }
  const m = COUNT.exec(text);
  let rest = m ? text.slice(m[0].length).trim() : '';
  if (!m || !rest) {
    const pinch = /^(?:an?\s+)?(pinch|handful|dash|bunch|splash|knob|drizzle)\s+(?:of\s+)?(.+)$/i.exec(text);
    const unit = pinch && unitOf(pinch[1]);
    return unit ? { ...splitNote(pinch[2]), qty: 1, unit, raw } : { ...splitNote(text), raw };
  }
  // "1-inch piece of ginger": a size, not a count.
  const size = /^-?\s*(?:inch(?:es)?|cm|mm|")(?=[\s-])[\s-]+(?:(?:long|thick)\s+)?(?:(piece|knob|length|chunk|stick|strip)s?\s+(?:of\s+)?)?/i.exec(rest);
  if (size) {
    const words = `${m[0]}${rest.slice(0, /^-?\s*(?:inch(?:es)?|cm|mm|")/i.exec(rest)![0].length)}`.trim();
    if (!size[1]) return { ...splitNote(text), qty: 1, raw };
    const of = splitNote(rest.slice(size[0].length));
    return { item: of.item, note: [words, of.note].filter(Boolean).join(', '), qty: 1, unit: 'piece', raw };
  }
  // "1 (14 oz) can tomatoes": the pack size stays in the note.
  const pack = /^\(([^)]*)\)\s*/.exec(rest);
  if (pack) rest = rest.slice(pack[0].length);
  const two = /^(fl\.?\s?oz\.?)(?=[\s/(]|$)/i.exec(rest);
  const word = two ? two[1] : (/^([a-zA-Z]+\.?)(?=[\s/(,+]|$)/.exec(rest)?.[1] ?? '');
  const unit = two ? 'fl oz' : unitOf(word);
  let main: FoodAmount = { qty: numberOf(m[1] ?? m[4] ?? m[5], unit), ...(unit ? { unit } : {}) };
  const max = m[3] || m[6] ? numberOf(m[3] ?? m[6], unit) : 0;
  // "2-1/2 cups" is two and a half: no range goes down.
  if (m[2] === '-' && max > 0 && max < 1 && main.qty >= 1) main = { ...main, qty: main.qty + max };
  else if (max > main.qty) main = { ...main, qtyMax: max };
  const also: FoodAmount[] = [];
  const asides = pack?.[1] ? [pack[1]] : [];
  if (unit) {
    rest = rest.slice(word.length);
    if (MEASURED.has(unit)) {
      const start = text.length - rest.length - word.length;
      const sum = joined({ more: main, length: 0 }, rest);
      if (sum.length) main = { ...sum.more, written: `${text.slice(0, start)}${word}${rest.slice(0, sum.length)}`.trim() };
      rest = rest.slice(sum.length);
      for (let next = /^\s*(?:\/|=|or\b)\s*/i.exec(rest); next; next = /^\s*(?:\/|=|or\b)\s*/i.exec(rest)) {
        const one = readMeasure(rest.slice(next[0].length));
        if (!one) break;
        also.push(one.more);
        rest = rest.slice(next[0].length + one.length);
      }
      const aside = /^\s*\(([^)]*)\)/.exec(rest);
      if (aside) {
        const same = sayAgain(aside[1]);
        if (same) also.push(...same);
        else aside[1].trim() && asides.push(aside[1].trim());
        rest = rest.slice(aside[0].length);
      }
    }
    rest = rest.trim().replace(/^of\s+/i, '');
  }
  let split = splitNote(rest || word);
  // "Flour (120 g)" after a cup, or "2 chicken breasts (about 1 lb)": the same again. "(150 g)" beside a count could be one of them.
  const same = split.note && (MEASURED.has(unit ?? '') || /^\s*(?:about|approx|around|roughly|~|\u2248)|\b(?:total|altogether|combined|in all)\b/i.test(split.note)) ? sayAgain(split.note) : null;
  if (same) {
    also.push(...same);
    split = splitNote(split.item);
  }
  // "Eggs plus 1 yolk": the yolk is not part of the count.
  const extra = new RegExp(`\\s+((?:\\+|&|plus|and|minus|less)\\s+(?:${FIGURES})\\s.*)$`, 'i').exec(split.item);
  if (extra) {
    asides.push(extra[1]);
    split = { ...split, item: split.item.slice(0, extra.index) };
  }
  const note = [...asides, split.note].filter(Boolean).join(', ');
  return { item: split.item, ...(note ? { note } : {}), ...(main.qty > 0 ? main : {}), ...(also.length && main.qty > 0 ? { also } : {}), raw };
};
const splitNote = (s: string): { item: string; note?: string } => {
  const paren = /^([^(]+)\(([^)]*)\)\s*(.*)$/.exec(s);
  if (paren && paren[1].trim()) return { item: `${paren[1].trim()} ${paren[3]}`.replace(/\s*,\s*$/, '').trim(), note: paren[2].trim() || undefined };
  const at = s.indexOf(', ');
  return at > 0 ? { item: s.slice(0, at).trim(), note: s.slice(at + 2).trim() || undefined } : { item: s.trim() };
};

const COUNTED = new RegExp(`^(?:from\\s+|${ABOUT})(?:${FIGURES}|${NUMBER_WORDS}|an?\\b|half\\b)(?!\\s*-?\\s*(?:inch(?:es)?|cm|mm|"|%|\\u00b0|degrees?|minutes?|mins?|hours?|days?)(?![a-z]))`, 'i');
const EXTRA = new RegExp(`^(?:\\+|&|plus|and|minus|less)\\s+(?:${FIGURES}|${NUMBER_WORDS}|an?\\b|half\\b)`, 'i');
/**
 * The note as it holds for this many servings. "About 3 medium" is true of the recipe as written only; a size, a time,
 * a pack ("14 oz" on a can) and what is said of each one stay.
 */
export const noteAt = (i: Ingredient, scale = 1): string | undefined => {
  if (!i.note || scale === 1) return i.note;
  if (EXTRA.test(i.note)) return `${i.note} (not scaled)`;
  if (['can', 'pack', 'piece'].includes(i.unit ?? '') || /\b(?:each|per|apiece)\b/i.test(i.note) || !COUNTED.test(i.note)) return i.note;
  return i.note.split(', ').slice(1).join(', ') || undefined;
};
/** A line with a number in it that could not be read as an amount: it does not follow the servings, and that has to be said. */
export const staysAsWritten = (i: Ingredient): boolean => i.qty === undefined && hasFigure(i.item.replace(/\d+(?:[.,]\d+)?\s?%/g, ''));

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
  if (i.written && scale === 1) return i.written;
  const low = niceQty(i.qty * scale, i.unit);
  const high = i.qtyMax ? niceQty(i.qtyMax * scale, i.unit) : '';
  const range = high && high !== low ? `${low} to ${high}` : low;
  if (!i.unit) return range;
  const many = (i.qtyMax ?? i.qty) * scale > 1;
  return `${range} ${many ? (PLURAL[i.unit] ?? i.unit) : i.unit}`;
};

export interface StepTimer { seconds: number; /** The longer end of a range. */ most?: number; label: string; start: number; end: number }
const TIME_COUNT = `(?:${FIGURES}|${NUMBER_WORDS}|${PART_WORDS}|an?\\s+couple(?:\\s+of)?|an?)`;
const TIME_UNIT = '(hours?|hrs?|h|minutes?|mins?|seconds?|secs?)\\b';
const TIME = new RegExp(`(?<![a-z\\d])(${TIME_COUNT})(?:\\s*(-|\\u2013|\\u2014|\\bto\\b|\\bor\\b)\\s*(${TIME_COUNT}))?\\s*(?:more\\s+)?${TIME_UNIT}`, 'gi');
/** "1 hour 15 minutes", "an hour and a half". */
const TIME_MORE = new RegExp(`^\\s*(?:and\\s+)?(?:(${FIGURES}|${NUMBER_WORDS})\\s*${TIME_UNIT}|(?<=\\sand\\s+)(a\\s+(?:half|quarter)|three[\\s-]+quarters)\\b)`, 'i');
const TIME_TO = new RegExp(`^\\s*(?:-|\\u2013|\\u2014|to\\b|or\\b)\\s*(${TIME_COUNT})\\s*${TIME_UNIT}`, 'i');
/** "20 minutes per pound" depends on the piece. */
const TIME_EACH = /^\s*(?:\/|(?:for\s+)?(?:per|each|every)\b)\s*(?:\d+\s*)?(?:g|kg|kilos?|kilograms?|lbs?|pounds?|half)\b/i;
const secondsIn = (unit: string): number => (/^h/i.test(unit) ? 3600 : /^m/i.test(unit) ? 60 : 1);
/**
 * Every time a step names. A range uses the shorter end, so nothing burns while the timer still runs. A time that is
 * only partly understood gets no timer: a wrong one is worse than none.
 */
export const stepTimers = (step: string): StepTimer[] => {
  const text = plainSlashes(step);
  const out: StepTimer[] = [];
  TIME.lastIndex = 0;
  for (let m = TIME.exec(text); m; m = TIME.exec(text)) {
    const [, count, dash, to, unitWord] = m;
    const unit = secondsIn(unitWord);
    let end = m.index + m[0].length;
    let n = numberOf(count);
    let most = to ? numberOf(to) : 0;
    // "2-1/2 hours" is two and a half.
    if (dash === '-' && most > 0 && most < 1 && n >= 1) [n, most] = [n + most, 0];
    const more = (from: number, one: number): [number, number] => {
      const t = TIME_MORE.exec(text.slice(from, from + 60));
      const rest = !t ? 0 : t[3] ? numberOf(t[3]) * one : secondsIn(t[2]) < one ? numberOf(t[1]) * secondsIn(t[2]) : 0;
      return rest ? [rest, from + t![0].length] : [0, from];
    };
    const [rest, after] = more(end, unit);
    end = after;
    let seconds = Math.round(n * unit + (most > n ? 0 : rest));
    let long = most > n ? Math.round(most * unit + rest) : 0;
    const on = TIME_TO.exec(text.slice(end, end + 60));
    if (on) {
      const one = secondsIn(on[2]);
      const [tail, last] = more(end + on[0].length, one);
      const other = Math.round(numberOf(on[1]) * one + tail);
      if (other > seconds) [long, end] = [other, last];
    }
    TIME.lastIndex = end;
    // Half a number before it, or another right after it ("1 hour 30"), "a second pan", and "20 minutes per pound".
    const lone = /^an?$|^one$/i.test(count);
    if (endsInNumber(text.slice(Math.max(0, m.index - 40), m.index)) || /^\s?\d/.test(text.slice(end)) || TIME_EACH.test(text.slice(end, end + 40))) continue;
    if ((unit === 1 && lone) || (/^h$/i.test(unitWord) && !hasFigure(count)) || seconds < 5 || seconds > 24 * 3600) continue;
    const same = out.find((t) => t.seconds === seconds);
    if (same) same.most = Math.max(same.most ?? 0, long) || undefined;
    else out.push({ seconds, ...(long ? { most: long } : {}), label: timerWords(seconds), start: m.index, end });
  }
  return out.slice(0, 4);
};
export const timerWords = (s: number): string => {
  const [h, m, sec] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), Math.round(s % 60)];
  // Seconds beside hours are noise.
  return [h ? `${h} hr` : '', m ? `${m} min` : '', sec && !h ? `${sec} sec` : ''].filter(Boolean).join(' ') || '0 sec';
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
