// Reads a step the way a cook does: which ingredients it uses, how long it takes, how hot it is.
import { parseIngredient, stepTimers, timerWords } from '../board/data/kitchen.js';
import { endsInNumber, FIGURES, NUMBER_WORDS, numberOf, PART_WORDS, plainSlashes } from '../board/data/numbers.js';
import type { CookIngredient, CookRecipe, CookStep } from './types.js';
import { heatsIn, type Heat } from './safeTemps.js';

/** Words that say how a thing is, not what it is. */
const HOW = new Set(
  'fresh freshly large small medium big chopped finely roughly coarsely thinly sliced diced minced grated crushed peeled plain all purpose extra virgin ground dried dry whole ripe unsalted salted softened melted cold warm hot boiling skinless boneless lean raw cooked canned tinned frozen good quality free range organic about plus more for the and of to taste serve serving garnish optional or with into cut toasted torn packed heaped level'.split(' ')
);
/** A first word that many things share: alone it does not name one of them. */
const SHARED = new Set('black white red green yellow brown sea baking olive soy fish cream lemon lime coconut vegetable chicken beef tomato garlic onion rice egg peanut sesame almond maple vanilla spring sweet sour bay star curry chilli chili mustard bread corn'.split(' '));

const plainWord = (w: string): string => {
  if (w.length < 4) return w;
  if (/(?:oes|shes|ches|xes|sses)$/.test(w)) return w.slice(0, -2);
  if (/ies$/.test(w)) return `${w.slice(0, -3)}y`;
  if (/leaves$/.test(w)) return 'leaf';
  return /[^s]s$/.test(w) ? w.slice(0, -1) : w;
};
const wordsOf = (s: string): string[] => s.toLowerCase().match(/[a-z\u00c0-\u024f]+/g) ?? [];
/** "large ripe tomatoes, chopped" as what it is: ["tomato"]. */
export const nameWords = (item: string): string[] => wordsOf(item).filter((w) => w.length > 1 && !HOW.has(w)).map(plainWord);

/** Cuts and shapes: "chicken thighs" is chicken, "garlic cloves" is garlic. */
const CUT = new Set('breast thigh leg wing drumstick fillet filet loin tenderloin chop steak rib shoulder shank mince leaf clove floret stalk stick bulb head wedge zest juice slice cube strip chunk piece sprig bunch can tin pack jar kernel sheet'.split(' '));
/** The same without the cut, unless the cut is all there is: "steak". */
export const foodWords = (item: string): string[] => {
  const all = nameWords(item);
  const kept = all.filter((w) => !CUT.has(w));
  return kept.length ? kept : all;
};

interface Word { w: string; start: number; end: number }
const placed = (text: string): Word[] => [...text.matchAll(/[A-Za-z\u00c0-\u024f]+/g)].map((m) => ({ w: plainWord(m[0].toLowerCase()), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));

export interface Mention { start: number; end: number; ingredients: number[] }
/**
 * Where a step names an ingredient. A name in full wins over its last word ("soy sauce" is never "fish sauce"), and a
 * bare "oil" with two oils on the list means either of them.
 */
export const mentions = (text: string, all: readonly CookIngredient[]): Mention[] => {
  const words = placed(text);
  const names = all.map((i) => nameWords(i.item));
  const found: Mention[] = [];
  const free = (a: number, b: number) => !found.some((m) => a < m.end && b > m.start);
  const put = (at: number, n: number, i: number) => {
    const [start, end] = [words[at].start, words[at + n - 1].end];
    const same = found.find((m) => m.start === start && m.end === end);
    if (same) {
      if (!same.ingredients.includes(i)) same.ingredients.push(i);
    } else if (free(start, end)) found.push({ start, end, ingredients: [i] });
  };
  // Full names first, the longest first.
  const order = names.map((n, i) => ({ n, i })).filter((x) => x.n.length).sort((a, b) => b.n.length - a.n.length);
  for (const { n, i } of order) for (let at = 0; at + n.length <= words.length; at++) if (n.every((w, k) => words[at + k].w === w)) put(at, n.length, i);
  for (const { i } of order) {
    const n = foodWords(all[i].item);
    if (n.length < names[i].length) for (let at = 0; at + n.length <= words.length; at++) if (n.every((w, k) => words[at + k].w === w)) put(at, n.length, i);
  }
  const whole = new Set(found.flatMap((m) => m.ingredients));
  // Then the word that names it: the last one ("thighs" for "chicken thighs"), or a first one nothing else shares.
  for (const { n, i } of order) {
    if (n.length < 2) continue;
    const last = n[n.length - 1];
    const first = n[0];
    const mine = (w: string) => !names.some((o, k) => k !== i && whole.has(k) && o.includes(w));
    words.forEach((word, at) => {
      if (word.w === last && (mine(last) || !whole.size)) put(at, 1, i);
      else if (word.w === first && !SHARED.has(first) && first.length > 3) put(at, 1, i);
    });
  }
  // "Chicken" for "chicken thighs": the kind of meat names it when no other line has that meat.
  for (const { n, i } of order) {
    if (n.length < 2) continue;
    const kind = n.find((w) => /^(?:chicken|beef|pork|lamb|turkey|salmon|cod|prawn|shrimp|tofu|duck)$/.test(w));
    if (kind && !names.some((o, k) => k !== i && o.includes(kind) && !/stock|broth/.test(o.join(' ')))) words.forEach((word, at) => word.w === kind && put(at, 1, i));
  }
  return found.sort((a, b) => a.start - b.start);
};
/** The ingredients a step uses, in the order of the list. */
export const usesIn = (text: string, all: readonly CookIngredient[]): number[] => [...new Set(mentions(text, all).flatMap((m) => m.ingredients))].sort((a, b) => a - b);

const VERB =
  /\b(simmer|bake|roast|boil|rest|chill|marinate|prove|proof|rise|fry|stir[- ]fry|saut[e\u00e9]|cook|toast|steam|poach|grill|broil|braise|sear|brown|soak|cool|freeze|knead|whisk|beat|reduce|soften|infuse|steep|refrigerate|blanch|stand|melt|heat|warm|drain|set aside|leave|let)\b((?:\s+(?!for\b|until\b|over\b|at\b|on\b|in\b|about\b|another\b|around\b|and\b|then\b|uncovered\b|covered\b|gently\b|to\b|it\b|them\b)[a-z\u00c0-\u024f'-]+){0,3})/gi;
/** What to call a timer: "Simmer the sauce", or "Step 3" when the step does not say. */
export const timerName = (text: string, at: number, stepNo: number): string => {
  const clauseStart = Math.max(text.lastIndexOf('.', at - 1), text.lastIndexOf(';', at - 1)) + 1;
  const clause = text.slice(clauseStart, at);
  const verbs = [...clause.matchAll(VERB)].filter((m) => !/^(?:let|leave|set aside)$/i.test(m[1]) || m[2]);
  const last = verbs[verbs.length - 1];
  if (!last) return `Step ${stepNo}`;
  // Two steps may both only say "Roast for": then the step tells the timers apart.
  const words = `${last[1]}${last[2] ?? ''}`.replace(/(?:\s+(?:the|a|an|with|of|your|this|all|each))+$/i, '').trim();
  return `${words[0].toUpperCase()}${words.slice(1).toLowerCase()}${words.includes(' ') ? '' : `, step ${stepNo}`}`.slice(0, 40);
};

export type StepPart =
  | { kind: 'text'; text: string }
  | { kind: 'ingredient'; text: string; ingredients: number[] }
  | { kind: 'amount'; text: string; qty: number; qtyMax?: number; unit: string }
  | { kind: 'time'; text: string; seconds: number; label: string; name: string }
  | { kind: 'heat'; text: string; heat: Heat };
/** A measure that belongs to a pan or a jug: "a 900 g loaf tin", "a 2 litre pot". */
const VESSEL = '(?!\\s+(?:[\\w-]+\\s+){0,2}(?:tins?|pans?|saucepans?|skillets?|pots?|casseroles?|dish(?:es)?|jars?|jugs?|cans?|bowls?|basins?|moulds?|molds?|ramekins?|bags?|containers?|bottles?|blenders?|cookers?|kettles?|pitchers?)\\b)';
const AMOUNT = new RegExp(
  `(?<![\\w.,-]|\\d\\/)(?:(?:${FIGURES}|${NUMBER_WORDS}|${PART_WORDS})(?:\\s*(?:-|\\u2013|to|or)\\s*(?:${FIGURES}|${NUMBER_WORDS}))?\\s*(?:kg|kilos?|grams?|g|ml|millilit(?:er|re)s?|lit(?:er|re)s?|l|cups?|tbsps?|tablespoons?|tsps?|teaspoons?|oz|ounces?|lbs?|pounds?)\\b|an?\\s+(?:cup|tablespoon|teaspoon|pound|ounce|lit(?:er|re)|kilo)(?=\\s+of\\b))${VESSEL}`,
  'gi'
);
/** "40 g balls", "100 g portions": how much is in one of them. */
const ONE_AFTER = /^\s*(?:balls?|patties|patty|portions?|pieces?|rounds?|scoops?|mounds?|dollops?|discs?|lumps?|logs?|servings?|batches|rolls)\b/i;
const ONE_BEFORE = /\b(?:balls?|patties|portions?|pieces?|rounds?|scoops?|mounds?|dollops?|discs?|lumps?|logs?|batches|lots) (?:of|weighing) (?:about |around |roughly |approximately )?$/i;
const EACH = /\b(?:each|every|apiece|per|at a time|a time)\b(?! (?:addition|time|other|few|couple|minute|so|\d+ (?:min|sec|hour)))/i;
/** Whether an amount is for one ball, one bun or one side: that stays the same however many are made. */
const isForOne = (text: string, start: number, end: number): boolean => {
  const near = text.slice(Math.max(0, start - 300), start);
  const sentence = near.slice(Math.max(...['. ', '; ', '! '].map((x) => near.lastIndexOf(x))) + 1);
  const clause = sentence.slice(Math.max(sentence.lastIndexOf(', '), sentence.lastIndexOf(' then ')) + 1);
  const after = text.slice(end, end + 300);
  const rest = after.slice(0, /[.,;!](?:\s|$)|\sthen\s/.exec(after)?.index);
  return ONE_AFTER.test(after) || ONE_BEFORE.test(near) || EACH.test(`${clause}#${rest}`) || /^\s*for (?:each|every)\b/i.test(sentence);
};

export interface StepAmount { start: number; end: number; qty: number; qtyMax?: number; unit: string; /** For one piece: it does not follow the servings. */ each?: true }
/** The amounts of food a step names. A "900 g loaf tin" is a tin. */
export const amountsIn = (step: string): StepAmount[] => {
  const text = plainSlashes(step);
  return [...text.matchAll(AMOUNT)].flatMap((m) => {
    const i = parseIngredient(`${m[0]} x`);
    const [start, end] = [m.index ?? 0, (m.index ?? 0) + m[0].length];
    return i.qty && i.unit ? [{ start, end, qty: i.qty, ...(i.qtyMax ? { qtyMax: i.qtyMax } : {}), unit: i.unit, ...(isForOne(text, start, end) ? { each: true as const } : {}) }] : [];
  });
};
const COUNT_BEFORE = new RegExp(`(?<![\\w.,/-])(${FIGURES}|${NUMBER_WORDS})\\s+(?:(?:${[...HOW].join('|')})\\s+)?$`, 'i');
/** "Crack in the 2 eggs", when 2 is all the eggs there are: that number follows the servings. */
const countsIn = (text: string, all: readonly CookIngredient[], found: readonly Mention[]): StepAmount[] =>
  found.flatMap((m) => {
    const ing = m.ingredients.length === 1 ? all[m.ingredients[0]] : undefined;
    const near = ing?.qty && !ing.unit && !ing.qtyMax ? COUNT_BEFORE.exec(plainSlashes(text.slice(Math.max(0, m.start - 40), m.start))) : null;
    if (!near || numberOf(near[1]) !== ing!.qty) return [];
    const start = m.start - near[0].length;
    const end = start + near[1].length;
    return isForOne(text, start, end) || endsInNumber(text.slice(0, start)) ? [] : [{ start, end, qty: ing!.qty!, unit: '' }];
  });

/** A step cut into its words, its ingredients, its amounts, its times and its temperatures, in order. Joined again it is the step. */
export const stepParts = (text: string, all: readonly CookIngredient[], stepNo = 1): StepPart[] => {
  const marks: { start: number; end: number; part: StepPart }[] = [];
  const add = (start: number, end: number, part: StepPart) => {
    if (!marks.some((m) => start < m.end && end > m.start)) marks.push({ start, end, part });
  };
  for (const t of stepTimers(text)) add(t.start, t.end, { kind: 'time', text: text.slice(t.start, t.end), seconds: t.seconds, label: t.label, name: timerName(text, t.start, stepNo) });
  for (const h of heatsIn(text)) add(h.start, h.end, { kind: 'heat', text: text.slice(h.start, h.end), heat: h });
  const named = mentions(text, all);
  for (const a of [...amountsIn(text), ...countsIn(text, all, named)]) if (!a.each) add(a.start, a.end, { kind: 'amount', text: text.slice(a.start, a.end), qty: a.qty, ...(a.qtyMax ? { qtyMax: a.qtyMax } : {}), unit: a.unit });
  for (const m of named) add(m.start, m.end, { kind: 'ingredient', text: text.slice(m.start, m.end), ingredients: m.ingredients });
  marks.sort((a, b) => a.start - b.start);
  const out: StepPart[] = [];
  let at = 0;
  for (const m of marks) {
    if (m.start > at) out.push({ kind: 'text', text: text.slice(at, m.start) });
    out.push(m.part);
    at = m.end;
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
  return out;
};

/** Ingredients no step names: something to notice before cooking, not after. Water, salt and pepper go without saying. */
export const unusedIn = (r: Pick<CookRecipe, 'ingredients' | 'steps'>): number[] => {
  if (!r.steps.length) return [];
  const used = new Set(r.steps.flatMap((s) => usesIn(s.text, r.ingredients)));
  // "Add all the spices", "mix the dry ingredients": then nobody can say what was left out.
  if (r.steps.some((s) => /\b(?:all (?:of )?the|remaining|rest of the|other|dry|wet)\s+(?:\w+\s+)?ingredients\b|\b(?:spices|vegetables|herbs|seasonings?|toppings?|dressing|marinade)\b/i.test(s.text))) return [];
  return r.ingredients.flatMap((i, n) => (used.has(n) || i.optional || /^(?:water|salt|pepper|black pepper|salt and pepper|ice|oil)$/i.test(i.item) ? [] : [n]));
};

/** Dough and batter: amounts scale, but pans, rising and oven time do not follow in a straight line. */
export const isBaking = (r: Pick<CookRecipe, 'title' | 'ingredients' | 'steps'>): boolean => {
  const has = (re: RegExp) => r.ingredients.some((i) => re.test(i.item));
  const oven = /\b(?:cake|bread|loaf|cookies?|biscuits?|muffins?|brownies?|scones?|pastry|pie|tart|buns?|rolls?|focaccia|pizza)\b/i.test(r.title) || r.steps.some((s) => /\b(?:bake|oven)\b/i.test(s.text));
  return oven && has(/\bflour\b/i) && has(/\b(?:baking (?:powder|soda)|yeast|eggs?|bicarb\w*|sourdough|starter)\b/i);
};

/** Minutes the steps name, added up: for a recipe that gives no time of its own. Overlapping work makes it a little long. */
export const minutesInSteps = (steps: readonly CookStep[]): number => Math.round(steps.reduce((n, s) => n + stepTimers(s.text).reduce((m, t) => m + t.seconds, 0), 0) / 60);

/** "1 hr 20 min" */
export const minutesWords = (min: number): string => timerWords(Math.round(min) * 60);
