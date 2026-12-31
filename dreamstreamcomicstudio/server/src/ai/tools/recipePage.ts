// The recipe a page publishes about itself for programs: schema.org Recipe in JSON-LD. Amounts, times and names are
// facts and go on the card. The method's wording is its author's: it is only handed over to be said again in other
// words, and it never reaches the card (cookAlong.ts).
//
// The pages come from strangers, so every field is optional, every text is cut short, and one bad block of data does
// not lose the next one.

import { parseIngredient } from '../../../../shared/board/data/kitchen.js';
import type { CookIngredient, CookRecipe, CookStep } from '../../../../shared/cook/types.js';
import { hostOf } from './http.js';
import { asciiLower, stripTagsLinear } from './htmlScan.js';
import { decodeText } from './pageTree.js';

const MAX_DATA_CHARS = 400_000;
const MAX_NODES = 3_000;
export const MAX_INGREDIENTS = 60;
export const MAX_STEPS = 40;
const MAX_METHOD_CHARS = 8_000;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);

/** Plain words out of a field that may hold markup, twice encoded as often as not. */
export const plainText = (v: unknown, max = 300): string => {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  const once = decodeText(stripTagsLinear(String(v).slice(0, max * 4 + 2_000)));
  return decodeText(stripTagsLinear(once)).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
};

/** The JSON-LD blocks of a page, without building the page: one pass, and nothing else in it is looked at. */
export const jsonLdBlocks = (html: string): string[] => {
  const lower = asciiLower(html);
  const out: string[] = [];
  let size = 0;
  for (let at = lower.indexOf('<script'); at >= 0 && size < MAX_DATA_CHARS; ) {
    const open = lower.indexOf('>', at);
    if (open < 0) break;
    const close = lower.indexOf('</script', open);
    if (close < 0) break;
    if (open - at < 500 && lower.slice(at, open).includes('ld+json')) {
      const body = html.slice(open + 1, close);
      size += body.length;
      if (size <= MAX_DATA_CHARS) out.push(body);
    }
    at = lower.indexOf('<script', close);
  }
  return out;
};

const readJson = (text: string): unknown => {
  const body = text.replace(/^\s*(?:<!--|\/\/\s*<!\[CDATA\[|<!\[CDATA\[)/, '').replace(/(?:-->|\/\/\s*\]\]>|\]\]>)\s*;?\s*$/, '').trim().replace(/;$/, '');
  for (const t of [body, body.replace(/[\u0000-\u001f]+/g, ' ')]) {
    try {
      return JSON.parse(t);
    } catch {
      /* the next way */
    }
  }
  return null;
};

const isType = (node: Json, type: string): boolean => listOf(node['@type']).some((t) => typeof t === 'string' && t.replace(/^(?:https?:\/\/schema\.org\/|schema:)/i, '').toLowerCase() === type);

/** Every Recipe in the data, wherever it sits: the top, @graph, a list, the main thing of a page. */
const recipeNodes = (data: unknown): Json[] => {
  const out: Json[] = [];
  const queue: unknown[] = [data];
  for (let i = 0; i < queue.length && i < MAX_NODES; i += 1) {
    const node = queue[i];
    if (Array.isArray(node)) queue.push(...node.slice(0, 200));
    else if (isObject(node)) {
      if (isType(node, 'recipe')) out.push(node);
      else for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item', 'hasPart']) if (key in node) queue.push(node[key]);
    }
  }
  return out;
};

/** "PT1H30M", "P0DT45M", "90 minutes", 45 (minutes) as minutes; null when it says nothing. */
export const minutesOf = (v: unknown): number | null => {
  const text = plainText(isObject(v) ? (v.maxValue ?? v.value ?? v['@value']) : Array.isArray(v) ? v[0] : v, 60);
  if (!text) return null;
  const iso = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(text);
  let min = 0;
  if (iso) min = Number(iso[1] ?? 0) * 1440 + Number(iso[2] ?? 0) * 60 + Number(iso[3] ?? 0) + Number(iso[4] ?? 0) / 60;
  else {
    const h = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/i.exec(text);
    const m = /(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)\b/i.exec(text);
    min = Number(h?.[1] ?? 0) * 60 + Number(m?.[1] ?? 0) + (!h && !m && /^\d+$/.test(text) ? Number(text) : 0);
  }
  min = Math.round(min);
  return min > 0 && min <= 7 * 1440 ? min : null;
};

/** How many it serves, or how many of what it makes. */
export const yieldOf = (v: unknown): { servings?: number; makes?: string } => {
  const said = listOf(v).map((x) => plainText(isObject(x) ? [x.value, x.unitText].filter((p) => typeof p === 'string' || typeof p === 'number').join(' ') : x, 80)).filter(Boolean);
  // "4" and "4 servings" come as a pair: the one with words says more.
  const text = said.find((s) => /\d/.test(s) && /[a-z]/i.test(s)) ?? said.find((s) => /\d/.test(s));
  if (!text) return {};
  const m = /(\d{1,3})(?:\.\d+)?(?!\d|\s*[x\u00d7])(?:\s*(?:-|\u2013|to)\s*\d{1,3})?\s*([a-z][a-z -]*)?/i.exec(text);
  const servings = Number(m?.[1] ?? 0);
  if (!(servings >= 1 && servings <= 200)) return {};
  const noun = (m?.[2] ?? '').trim().toLowerCase();
  // "1 loaf", "24 cookies". A size ("9 inch pie", "2 cups") is not a count.
  if (/^(?:inch|cm|cups?|g|kg|ml|l|lit|oz|lb|quarts?|pints?|pounds?|ounces?)\b/.test(noun)) return {};
  if (!noun || /^(?:servings?|serves?|people|persons?|portions?|pax|adults?|guests?|or|and)\b/.test(noun)) return { servings };
  return { servings, makes: noun.split(/\s+/).slice(0, 3).join(' ').slice(0, 30) };
};

const OPTIONAL = /\b(?:optional(?:ly)?|to taste|to serve|for serving|for garnish(?:ing)?|to garnish|for (?:the )?garnish|if you like|for dusting)\b/i;
/** Ingredient lines as a list, with "For the sauce:" as the name of the lines after it. */
export const ingredientLines = (lines: readonly unknown[]): CookIngredient[] => {
  const out: CookIngredient[] = [];
  let part: string | undefined;
  for (const line of lines.slice(0, MAX_INGREDIENTS * 2)) {
    const text = plainText(line, 240);
    if (!text) continue;
    if (/^(?:for (?:the )?[^\d]{2,40}|[^\d]{2,40}):$/i.test(text)) {
      part = text.slice(0, -1);
      continue;
    }
    const i = parseIngredient(text);
    if (!i.item || out.some((o) => o.raw === i.raw && o.part === part)) continue;
    const item = i.item.replace(OPTIONAL, ' ').replace(/[\s,;:.*]+$/, '').replace(/\s+/g, ' ').trim() || i.item;
    out.push({ ...i, item, ...(part ? { part } : {}), ...(OPTIONAL.test(text) ? { optional: true as const } : {}) });
    if (out.length >= MAX_INGREDIENTS) break;
  }
  return out;
};

const stepsOfText = (html: string): string[] => {
  const lines = html.slice(0, 20_000).replace(/<\/(?:p|li|div|h\d)>|<br\s*\/?>/gi, '\n').split(/\r?\n+/).map((l) => plainText(l, 1_500).replace(/^(?:step\s*)?\d{1,2}[.):]\s+/i, '')).filter((l) => l.length > 2 && !/^step\s*\d+$/i.test(l));
  return lines;
};
const methodOf = (v: unknown): CookStep[] => {
  const out: CookStep[] = [];
  let chars = 0;
  const put = (text: string, part?: string) => {
    if (!text || out.length >= MAX_STEPS || chars > MAX_METHOD_CHARS || out[out.length - 1]?.text === text) return;
    chars += text.length;
    out.push({ text, ...(part ? { part } : {}) });
  };
  const walk = (node: unknown, part: string | undefined, depth: number): void => {
    if (depth > 5 || out.length >= MAX_STEPS) return;
    if (typeof node === 'string') return stepsOfText(node).forEach((t) => put(t, part));
    if (Array.isArray(node)) return node.slice(0, 200).forEach((n) => walk(n, part, depth + 1));
    if (!isObject(node)) return;
    const inside = node.itemListElement ?? node.steps ?? node.step;
    const text = plainText(node.text ?? node.description, 1_500);
    if (isType(node, 'howtosection') || (inside && !text)) return walk(inside, plainText(node.name, 60).replace(/:$/, '') || part, depth + 1);
    put(text || plainText(node.name, 1_500), part);
  };
  walk(v, undefined, 0);
  return out;
};

export interface PageRecipe {
  /** The facts of it, with no steps: those are its author's words. */
  recipe: CookRecipe;
  /** The author's own method, to be said again in other words. Never shown and never kept with a chat. */
  method: CookStep[];
  /** The page says it is for subscribers. */
  paid?: true;
}

export const recipeId = (url: string, title: string): string => {
  let h = 5381;
  for (const c of `${url}|${title}`) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return `r${h.toString(36)}`;
};

/** The recipe on a page, or null. With several, the one with the most to it. */
export const recipeFromPage = (html: string, url: string, readAt: string): PageRecipe | null => {
  const nodes = jsonLdBlocks(html).flatMap((b) => recipeNodes(readJson(b)));
  const read = nodes.flatMap((n): PageRecipe[] => {
    const title = plainText(n.name ?? n.headline, 140);
    const ingredients = ingredientLines(listOf(n.recipeIngredient ?? n.ingredients).flatMap((x) => (typeof x === 'string' && /\n/.test(x) ? x.split('\n') : [x])));
    if (!title || !ingredients.length) return [];
    const who = listOf(n.author)[0];
    const author = plainText(isObject(who) ? who.name : who, 80);
    const [prep, cook, total] = [minutesOf(n.prepTime), minutesOf(n.cookTime ?? n.performTime), minutesOf(n.totalTime)];
    const minutes = total ?? ((prep ?? 0) + (cook ?? 0) || null);
    const free = n.isAccessibleForFree;
    return [
      {
        recipe: {
          id: recipeId(url, title), title, from: 'page', url, site: hostOf(url).replace(/^www\./, ''), readAt,
          ...(author && !/^https?:/i.test(author) ? { author } : {}), ...yieldOf(n.recipeYield ?? n.yield), ...(minutes ? { minutes } : {}), ...(prep ? { prepMinutes: prep } : {}), ...(cook ? { cookMinutes: cook } : {}), ingredients, steps: []
        },
        method: methodOf(n.recipeInstructions),
        ...(free === false || /^(?:false|https?:\/\/schema\.org\/False)$/i.test(String(free ?? '')) ? { paid: true as const } : {})
      }
    ];
  });
  return read.sort((a, b) => b.recipe.ingredients.length + b.method.length - (a.recipe.ingredients.length + a.method.length))[0] ?? null;
};

/** One record of TheMealDB or TheCocktailDB: numbered ingredient and measure fields, one text for the method. */
export const recipeFromCollection = (r: unknown, kind: 'meal' | 'drink', readAt: string): PageRecipe | null => {
  if (!isObject(r)) return null;
  const [title, id] = [plainText(r[kind === 'meal' ? 'strMeal' : 'strDrink'], 140), plainText(r[kind === 'meal' ? 'idMeal' : 'idDrink'], 20)];
  if (!title || !/^\d+$/.test(id)) return null;
  const lines: string[] = [];
  for (let n = 1; n <= 20; n += 1) {
    const [item, amount] = [plainText(r[`strIngredient${n}`], 100), plainText(r[`strMeasure${n}`], 60)];
    if (item) lines.push(`${amount} ${item}`.trim());
  }
  const ingredients = ingredientLines(lines);
  if (!ingredients.length) return null;
  const url = kind === 'meal' ? `https://www.themealdb.com/meal/${id}` : `https://www.thecocktaildb.com/drink/${id}`;
  return {
    recipe: { id: recipeId(url, title), title, from: 'page', url, site: kind === 'meal' ? 'TheMealDB' : 'TheCocktailDB', readAt, ingredients, steps: [] },
    method: stepsOfText(typeof r.strInstructions === 'string' ? r.strInstructions : '').slice(0, MAX_STEPS).map((text) => ({ text }))
  };
};
