// The optional AI read, for text the on-device readers cannot follow. It gives back plain values, and every one is
// looked for in the person's own text: what is not there starts unticked and says "Check this". Bank and broker files
// are never sent.
import { ingredientAmount, parseIngredient } from '../data/kitchen.js';
import { stopKind } from '../data/trip.js';
import type { DatasetKind } from '../data/types.js';
import { recipeResult } from './recipe.js';
import { looksLikeBank } from './bank.js';
import { studyResult, tripResult } from './calendar.js';
import { looksLikeHoldings } from './tables.js';
import type { ImportResult, ReadContext, Skipped } from './types.js';

export const AI_KINDS = ['trip', 'study', 'kitchen'] as const;
export type AiKind = (typeof AI_KINDS)[number];
export const MAX_AI_TEXT = 12_000;

export interface AiStop { date: string; time?: string; endDate?: string; endTime?: string; title: string; place?: string; code?: string }
export interface AiDeadline { date: string; time?: string; title: string; weight?: number }
export interface AiRecipe { title: string; servings?: number; minutes?: number; ingredients: string[]; steps: string[] }
export type AiRead = { kind: 'trip'; stops: AiStop[] } | { kind: 'study'; deadlines: AiDeadline[] } | { kind: 'kitchen'; recipe: AiRecipe };

/** Whether this text may be sent at all. Asked on the device before the button shows, and again on the server. */
export const mayRead = (kind: DatasetKind, text: string): kind is AiKind =>
  (AI_KINDS as readonly string[]).includes(kind) && text.trim().length > 20 && looksLikeBank(text) < 0.5 && looksLikeHoldings(text) < 0.5;

const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : undefined);
const day = (v: unknown): string | undefined => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : undefined;
};
const hour = (v: unknown): string | undefined => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : undefined);
const num = (v: unknown, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : undefined);
const items = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object').slice(0, 120) : []);
const defined = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** Whatever came back, reduced to the shape above, or null when nothing usable did. */
export const cleanAiRead = (kind: AiKind, raw: unknown): AiRead | null => {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  if (kind === 'trip') {
    const stops = items(o.stops).flatMap((s): AiStop[] => {
      const date = day(s.date);
      const title = str(s.title, 120);
      return date && title ? [defined({ date, title, time: hour(s.time), endDate: day(s.endDate), endTime: hour(s.endTime), place: str(s.place, 120), code: str(s.code, 20) })] : [];
    });
    return stops.length ? { kind, stops } : null;
  }
  if (kind === 'study') {
    const deadlines = items(o.deadlines).flatMap((d): AiDeadline[] => {
      const date = day(d.date);
      const title = str(d.title, 140);
      return date && title ? [defined({ date, title, time: hour(d.time), weight: num(d.weight, 100) })] : [];
    });
    return deadlines.length ? { kind, deadlines } : null;
  }
  const lines = (v: unknown, max: number, count: number) => (Array.isArray(v) ? v.flatMap((x) => str(x, max) ?? []).slice(0, count) : []);
  const ingredients = lines(o.ingredients, 140, 80);
  if (!ingredients.length) return null;
  return { kind, recipe: defined({ title: str(o.title, 100) ?? 'Untitled recipe', servings: num(o.servings, 100), minutes: num(o.minutes, 2880), ingredients, steps: lines(o.steps, 1200, 60) }) };
};

const plain = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const wordsOf = (s: string): string[] => plain(s).match(/[a-z0-9]+/g) ?? [];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Looks values up in the person's own text. */
const lookIn = (source: string) => {
  const flat = plain(source);
  const have = new Set(wordsOf(source));
  /** Every number has to be there; of the words, most of them. */
  const says = (value: string, share = 0.7): boolean => {
    const words = wordsOf(value);
    if (words.some((w) => /\d/.test(w) && !have.has(w))) return false;
    const names = words.filter((w) => !/\d/.test(w) && w.length > 2);
    return names.filter((w) => have.has(w)).length >= names.length * share;
  };
  const date = (iso: string): boolean => {
    if (flat.includes(iso)) return true;
    const [, m, d] = iso.split('-').map(Number);
    const month = `${MONTHS[m - 1]}[a-z]*`;
    return new RegExp(`\\b0?${d}(?:st|nd|rd|th)?(?: of)?[\\s.,-]*${month}|\\b${month}[\\s.,-]*0?${d}(?!\\d)|\\b0?${d}[/.-]0?${m}(?!\\d)|\\b0?${m}[/.-]0?${d}(?!\\d)`).test(flat);
  };
  const time = (hhmm: string): boolean => {
    const [h, m] = hhmm.split(':');
    const twelve = String(Number(h) % 12 || 12);
    const minutes = m === '00' ? '(?:[:.]?00)?' : `[:.]?${m}`;
    return new RegExp(`(?<!\\d)(?:0?${Number(h)}[:.h]?${m}|${twelve}${minutes}\\s*${Number(h) < 12 ? 'a' : 'p'}\\.?m)`).test(flat) || (hhmm === '12:00' && /\bnoon\b/.test(flat));
  };
  const code = (value: string): boolean => flat.replace(/[\s-]/g, '').includes(plain(value).replace(/[\s-]/g, ''));
  return { says, date, time, code };
};

const checkNote = (count: number): string | undefined => (count ? `${count} ${count === 1 ? 'row has' : 'rows have'} something your text does not say in the same words. Tick the ones that are right.` : undefined);

/** The rows for the Check step. */
export const fromAiRead = (read: AiRead, source: string, ctx: ReadContext): ImportResult => {
  const find = lookIn(source);
  const time = (t?: string) => !t || find.time(t);
  if (read.kind === 'trip') {
    const drafts = read.stops.map((s) => ({
      ...defined({ date: s.date, title: s.title, kind: stopKind(s.title), time: s.time, endDate: s.endDate && s.endDate > s.date ? s.endDate : undefined, endTime: s.endTime, place: s.place, ref: s.code }),
      ...(find.date(s.date) && time(s.time) && time(s.endTime) && (!s.endDate || find.date(s.endDate)) && find.says(s.title) && (!s.place || find.says(s.place)) && (!s.code || find.code(s.code)) ? {} : { check: true as const })
    }));
    return tripResult(drafts, [], ctx, { note: checkNote(drafts.filter((d) => d.check).length) }) as unknown as ImportResult;
  }
  if (read.kind === 'study') {
    const drafts = read.deadlines.map((d) => {
      const check = !(find.date(d.date) && time(d.time) && find.says(d.title) && (!d.weight || find.says(String(d.weight))));
      return { item: defined({ title: d.title, due: d.date, time: d.time, weight: d.weight }), off: check, check };
    });
    return studyResult(drafts, [], ctx, { note: checkNote(drafts.filter((d) => d.check).length) }) as unknown as ImportResult;
  }
  const { recipe } = read;
  // A step nobody wrote is worse than a missing one, so those are left out and listed.
  const steps = recipe.steps.filter((s) => find.says(s));
  const skipped: Skipped[] = recipe.steps.filter((s) => !steps.includes(s)).map((s) => ({ line: 0, text: s.slice(0, 120), why: 'Your text does not say this' }));
  const ingredients = recipe.ingredients.map((raw) => parseIngredient(raw));
  const check = new Set(recipe.ingredients.flatMap((raw, i) => (find.says(raw) ? [] : [i])));
  const result = recipeResult(defined({ title: recipe.title, servings: recipe.servings && find.says(String(recipe.servings)) ? recipe.servings : undefined, minutes: recipe.minutes && find.says(String(recipe.minutes)) ? recipe.minutes : undefined, ingredients, steps, tags: [] }), skipped);
  return {
    ...result,
    note: checkNote(check.size) ?? result.note,
    rows: result.rows.map((r, i) => (check.has(i) ? { ...r, cells: [ingredientAmount(ingredients[i]), r.cells[1]], check: true, off: true } : r))
  } as unknown as ImportResult;
};
