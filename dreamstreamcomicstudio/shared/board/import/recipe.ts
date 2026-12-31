// A recipe pasted from anywhere: with headings, without them, or copied off a page with the story still attached.
import { ingredientAmount, parseIngredient } from '../data/kitchen.js';
import { hasFigure } from '../data/numbers.js';
import type { Ingredient, Recipe } from '../data/types.js';
import { hashId, type ImportResult, type ReadContext, type Skipped } from './types.js';

const ING_HEAD = /^(?:ingredients?|what you(?:'|\u2019)?ll need|you(?:'|\u2019)?ll need|you will need|shopping list)\b[^a-z]*(?:\(.*\))?:?$/i;
const STEP_HEAD = /^(?:method|instructions?|directions?|steps?|preparation|how to make(?: it)?|procedure|to make)\b[^a-z]*:?$/i;
const END_HEAD = /^(?:notes?|nutrition(?:al)?(?: facts| information)?|tips?|comments?|reviews?|storage|related|more recipes|equipment|tags|keywords?|did you make this.*|leave a (?:reply|comment).*|faqs?)\b[^a-z]*:?$/i;
const SUB_HEAD = /^(?:for the|for|to serve|to garnish)\b.{0,40}:?$/i;
const JUNK = /^(?:print|save|pin|share|jump to recipe|rate|us customary|metric|cook mode.*|1x|2x|3x|advertisement|yield.*|prep time.*|cook time.*|total time.*|servings?.*|serves.*|course.*|cuisine.*|calories.*|author.*|by .{2,40})$/i;

const minutesIn = (s: string): number | undefined => {
  const h = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/i.exec(s);
  const m = /(\d+)\s*(?:minutes?|mins?|m)\b/i.exec(s);
  const n = (h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0);
  return n > 0 && n < 3000 ? Math.round(n) : undefined;
};
const looksIngredient = (l: string): boolean => {
  if (l.length > 110 || /[.!?]$/.test(l) && l.length > 60) return false;
  const i = parseIngredient(l);
  // "One pot pasta" is a name: a line without a figure needs a unit to be an amount.
  if (!hasFigure(l) && i.unit === undefined) return false;
  return i.qty !== undefined && !!i.item && (i.unit !== undefined || l.split(' ').length <= 7) && !/^\d+[.)]\s/.test(l);
};
const cleanStep = (l: string) => l.replace(/^(?:step\s*)?\d{1,2}\s*[.):-]\s*/i, '').replace(/^step\s*\d{1,2}\s*/i, '').replace(/^[\s\u2022\u25a2*-]+/, '').trim();

export const parseRecipe = (text: string): { recipe: Omit<Recipe, 'id'>; skipped: Skipped[] } | null => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map((l, i) => ({ n: i + 1, t: l.replace(/[\u00a0\t]+/g, ' ').replace(/\s+/g, ' ').trim() })).filter((l) => l.t);
  if (lines.length < 3) return null;
  const servings = /\b(?:serves|servings?|yields?|makes|portions?)\s*:?\s*(?:about\s+)?(\d{1,3})/i.exec(text) ?? /\b(\d{1,3})\s+(?:servings|portions|people)\b/i.exec(text);
  const total = /\btotal(?:\s+time)?\s*:?\s*([^\n]{1,30})/i.exec(text)?.[1];
  const prep = /\bprep(?:aration)?(?:\s+time)?\s*:?\s*(\d[^\n]{1,30})/i.exec(text)?.[1];
  const cook = /\bcook(?:ing)?(?:\s+time)?\s*:?\s*(\d[^\n]{1,30})/i.exec(text)?.[1];
  const minutes = (total && minutesIn(total)) || ((prep && minutesIn(prep)) ?? 0) + ((cook && minutesIn(cook)) ?? 0) || undefined;

  const ingredients: Ingredient[] = [];
  const steps: string[] = [];
  const skipped: Skipped[] = [];
  // Pages repeat the word "ingredients" in a table of contents: take the last heading that ingredients follow.
  const ingHeads = lines.map((l, i) => (ING_HEAD.test(l.t) ? i : -1)).filter((i) => i >= 0 && lines.slice(i + 1, i + 6).some((l) => looksIngredient(l.t)));
  const ingAt = ingHeads.length ? ingHeads[ingHeads.length - 1] : -1;
  let part: 'before' | 'ing' | 'steps' | 'after' = 'before';
  let title = '';
  lines.forEach((l, i) => {
    if (i === ingAt || (ingAt < 0 && ING_HEAD.test(l.t))) {
      part = 'ing';
      return;
    }
    if (STEP_HEAD.test(l.t) && (part === 'ing' || ingredients.length)) {
      part = 'steps';
      return;
    }
    if (END_HEAD.test(l.t) && (part === 'steps' || (part === 'ing' && ingredients.length))) {
      part = part === 'steps' ? 'after' : part;
      return;
    }
    if (part === 'after') return;
    if (part === 'before') {
      if (!title && !JUNK.test(l.t) && !looksIngredient(l.t) && l.t.length < 100 && !/^https?:/i.test(l.t)) title = l.t.replace(/\s+recipe$/i, '').replace(/[|\u2013\u2014].*$/, '').trim() || l.t;
      else if (ingAt < 0 && looksIngredient(l.t)) ingredients.push(parseIngredient(l.t));
      else if (ingAt < 0 && ingredients.length && (/^\d{1,2}\s*[.)]/.test(l.t) || l.t.length > 25)) {
        part = 'steps';
        steps.push(cleanStep(l.t));
      }
      return;
    }
    if (part === 'ing') {
      if (JUNK.test(l.t) || SUB_HEAD.test(l.t) || /:$/.test(l.t)) return;
      // Numbered sentences after the list with no heading between them are the steps.
      if (ingredients.length >= 2 && ((/^\d{1,2}\s*[.)]\s+[A-Z]/.test(l.t) && l.t.length > 25) || (l.t.length > 90 && /[.!]$/.test(l.t)))) {
        part = 'steps';
        steps.push(cleanStep(l.t));
        return;
      }
      if (l.t.length > 140) skipped.push({ line: l.n, text: l.t.slice(0, 120), why: 'Too long to be an ingredient' });
      else ingredients.push(parseIngredient(l.t));
      return;
    }
    const s = cleanStep(l.t);
    if (s.length < 3 || JUNK.test(s)) return;
    // "Step 1" on its own line, then the words under it.
    if (/^(?:step\s*)?\d{1,2}\.?$/i.test(l.t)) return;
    steps.push(s);
  });
  const flat = steps.length === 1 && steps[0].length > 260 ? steps[0].split(/(?<=[.!?])\s+(?=[A-Z])/).reduce<string[]>((acc, s) => {
    if (acc.length && acc[acc.length - 1].length < 110) acc[acc.length - 1] += ` ${s}`;
    else acc.push(s);
    return acc;
  }, []) : steps;
  if (ingredients.length < 2) return null;
  const n = servings ? Number(servings[1]) : undefined;
  return {
    recipe: { title: (title || 'Untitled recipe').slice(0, 100), ...(n && n <= 100 ? { servings: n } : {}), ...(minutes ? { minutes } : {}), ingredients: ingredients.slice(0, 80), steps: flat.slice(0, 60).map((s) => s.slice(0, 1200)), tags: [] },
    skipped
  };
};

export const readRecipe = (text: string, ctx: ReadContext, sourceUrl?: string): ImportResult<'kitchen'> | null => {
  const read = parseRecipe(text);
  if (!read) return null;
  return recipeResult(read.recipe, read.skipped, sourceUrl);
};
export const recipeResult = (recipe: Omit<Recipe, 'id'>, skipped: Skipped[], sourceUrl?: string): ImportResult<'kitchen'> => {
  const id = hashId('r', `${recipe.title.toLowerCase()}|${recipe.ingredients.map((i) => i.raw).join('|')}`);
  const full: Recipe = { ...recipe, id, ...(sourceUrl ? { sourceUrl } : {}) };
  return {
    kind: 'kitchen', format: 'recipe', count: '1 recipe', headings: ['Amount', 'Ingredient'], title: recipe.title,
    rows: recipe.ingredients.map((i, n) => ({ id: String(n), cells: [ingredientAmount(i), i.item + (i.note ? `, ${i.note}` : '')] })),
    skipped, choices: {}, ask: {},
    note: `${recipe.steps.length ? `${recipe.steps.length} ${recipe.steps.length === 1 ? 'step' : 'steps'}` : 'No steps found, so only the ingredients are kept'}${recipe.servings ? `, serves ${recipe.servings}` : ''}${recipe.minutes ? `, ${recipe.minutes} minutes` : ''}.`,
    apply: (data, leaveOut) => {
      if (data.recipes.some((r) => r.id === id)) return { data, added: 0, already: 1 };
      const kept = leaveOut?.size ? { ...full, ingredients: full.ingredients.filter((_, n) => !leaveOut.has(String(n))) } : full;
      return { data: { ...data, recipes: [kept, ...data.recipes] }, added: 1, already: 0 };
    }
  };
};
export const looksLikeRecipe = (text: string): number => {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const head = lines.some((l) => ING_HEAD.test(l));
  const ing = lines.filter(looksIngredient).length;
  if (head && ing >= 2) return 0.97;
  return ing >= 3 && ing / lines.length > 0.25 ? 0.8 : 0;
};
