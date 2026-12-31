// Amounts a cook can measure: scaled to the people at the table or to what is in the cupboard, in metric or in US cups.
// A cup of flour is not a cup of sugar, so a volume only becomes a weight through the food's own row (weights.ts).
import type { Ingredient, FoodAmount } from '../board/data/types.js';
import { niceQty, parseIngredient } from '../board/data/kitchen.js';
import { GRAMS, ML } from '../board/data/numbers.js';
import { isPoured, weightOf, type Weight } from './weights.js';

export type UnitMode = 'written' | 'metric' | 'us';

/** Things sold by the piece whose weight does not vary by the shop. */
const STICK_OF_BUTTER = 113;

const PLURAL: Record<string, string> = { cup: 'cups', pint: 'pints', quart: 'quarts', clove: 'cloves', can: 'cans', pinch: 'pinches', handful: 'handfuls', bunch: 'bunches', slice: 'slices', stick: 'sticks', sprig: 'sprigs', pack: 'packs', piece: 'pieces', head: 'heads', stalk: 'stalks', dash: 'dashes' };
/** "2 cups", "250 g", "1\u00bd". */
export const sayAmount = (qty: number, unit?: string, max?: number): string => {
  const low = niceQty(qty, unit);
  const high = max && max > qty ? niceQty(max, unit) : '';
  const n = high && high !== low ? `${low} to ${high}` : low;
  if (!n) return '';
  return unit ? `${n} ${(max ?? qty) > 1 ? (PLURAL[unit] ?? unit) : unit}` : n;
};

/** Grams in one of a unit of this food, or null when nothing says so. */
const gramsIn = (unit: string | undefined, weight: Weight | null): number | null => {
  if (!unit) return weight?.each ?? null;
  if (GRAMS[unit]) return GRAMS[unit];
  if (unit === 'stick') return weight?.name === 'butter' || weight?.name === 'margarine' ? STICK_OF_BUTTER : null;
  if (!ML[unit] || !weight) return null;
  // The table's own spoon where it has one: a spoon is not packed like a cup.
  if (unit === 'tsp' && weight.tsp) return weight.tsp;
  if (unit === 'tbsp' && weight.tbsp) return weight.tbsp;
  if (unit === 'tsp' && weight.tbsp) return weight.tbsp / 3;
  const perMl = weight.cup ? weight.cup / ML.cup : weight.tbsp ? weight.tbsp / ML.tbsp : weight.tsp ? weight.tsp / ML.tsp : null;
  return perMl ? perMl * ML[unit] : null;
};
const mlPerGram = (w: Weight | null): number | null => (w?.cup ? ML.cup / w.cup : w?.tbsp ? ML.tbsp / w.tbsp : w?.tsp ? ML.tsp / w.tsp : null);

export interface Measured {
  text: string;
  /** Worked out with an average weight, so it is near and not exact. */
  about?: true;
  qty?: number;
  unit?: string;
}

/** Small amounts in small units and large ones in large: 8 tablespoons is half a cup. */
export const tidy = (qty: number, unit: string | undefined): { qty: number; unit: string | undefined } => {
  if (unit === 'tsp' && qty >= 3) return tidy(qty / 3, 'tbsp');
  if (unit === 'tbsp' && qty >= 4) return { qty: qty / 16, unit: 'cup' };
  if (unit === 'cup' && qty < 0.24) return tidy(qty * 16, 'tbsp');
  if (unit === 'tbsp' && qty < 0.9) return { qty: qty * 3, unit: 'tsp' };
  if (unit === 'g' && qty >= 1000) return { qty: qty / 1000, unit: 'kg' };
  if (unit === 'kg' && qty < 1) return { qty: qty * 1000, unit: 'g' };
  if (unit === 'ml' && qty >= 1000) return { qty: qty / 1000, unit: 'l' };
  if (unit === 'l' && qty < 1) return { qty: qty * 1000, unit: 'ml' };
  if (unit === 'oz' && qty >= 16) return { qty: qty / 16, unit: 'lb' };
  if (unit === 'lb' && qty < 0.5) return { qty: qty * 16, unit: 'oz' };
  return { qty, unit };
};
const isMetric = (unit?: string): boolean => unit === 'g' || unit === 'kg' || unit === 'ml' || unit === 'l';
const isVolume = (unit?: string): boolean => Boolean(unit && ML[unit]);
const isMass = (unit?: string): boolean => Boolean(unit && GRAMS[unit]);
const PARTS = [0, 1, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4];
/** What a spoon, a cup or a knife can do: 1.875 cloves is 2, and nobody owns an eighth of a tablespoon. Scales take any number. */
const handy = (n: number, unit?: string): number => {
  if (isMetric(unit) || isMass(unit) || n < 0.2) return n;
  if (n >= 10) return Math.round(n);
  const whole = Math.floor(n + 1e-9);
  const off = (p: number) => Math.abs(whole + p - n);
  return whole + (n >= 4 ? [0, 1, 1 / 2] : PARTS).reduce((a, b) => (off(b) < off(a) - 1e-9 ? b : a));
};
const said = (qty: number, unit: string | undefined, max?: number, about?: boolean): Measured => {
  const exact = tidy(qty, unit);
  const t = { qty: handy(exact.qty, exact.unit), unit: exact.unit };
  const factor = qty > 0 ? t.qty / qty : 1;
  return { text: sayAmount(t.qty, t.unit, max === undefined ? undefined : max * factor), qty: t.qty, unit: t.unit, ...(about ? { about: true as const } : {}) };
};

/** An amount the recipe says a second time, scaled like the first. */
const again = (m: FoodAmount, scale: number): Measured => (scale === 1 ? { text: m.written ?? sayAmount(m.qty, m.unit, m.qtyMax), qty: m.qty, unit: m.unit } : said(m.qty * scale, m.unit, m.qtyMax === undefined ? undefined : m.qtyMax * scale));

/**
 * How much of an ingredient, scaled, in the asked way. What cannot be changed honestly (a clove, a cup of a food with
 * no weight on file) stays as the recipe says it, only scaled.
 */
export const measure = (i: Ingredient, scale = 1, mode: UnitMode = 'written'): Measured => {
  if (i.qty === undefined) return { text: '' };
  const qty = i.qty * scale;
  const max = i.qtyMax === undefined ? undefined : i.qtyMax * scale;
  const asWritten = (): Measured => (scale === 1 ? { text: i.written ?? sayAmount(qty, i.unit, max), qty, unit: i.unit } : said(qty, i.unit, max));
  if (mode === 'written' || !i.unit) return asWritten();
  // The recipe's own weight for it says more than an average one.
  const own = i.also?.find((a) => (mode === 'metric' ? isMetric(a.unit) && !isMetric(i.unit) : isMetric(i.unit) && !isMetric(a.unit)));
  if (own) return again(own, scale);
  const w = weightOf(i.item);
  const by = (one: number, unit: string, about: boolean): Measured => said(qty * one, unit, max === undefined ? undefined : max * one, about);

  if (mode === 'metric') {
    if (isMetric(i.unit)) return asWritten();
    if (isMass(i.unit)) return by(GRAMS[i.unit], 'g', false);
    // Teaspoons are teaspoons in every kitchen, and a poured spoon is too.
    if (i.unit === 'tsp' || (i.unit === 'tbsp' && (isPoured(i.item) || qty < 2))) return asWritten();
    if (isVolume(i.unit) && isPoured(i.item)) return by(ML[i.unit], 'ml', false);
    const grams = gramsIn(i.unit, w);
    if (grams) return by(grams, 'g', true);
    // A cup of something with no weight on file is still 240 ml of it, measured in a jug.
    return isVolume(i.unit) && i.unit !== 'tbsp' ? by(ML[i.unit], 'ml', false) : asWritten();
  }

  if (!isMetric(i.unit) && !(isMass(i.unit) && mlPerGram(w))) return asWritten();
  if (i.unit === 'ml' || i.unit === 'l') return by(ML[i.unit] / ML.cup, 'cup', false);
  const perGram = mlPerGram(w);
  if (perGram) return by((GRAMS[i.unit] * perGram) / ML.cup, 'cup', true);
  return by(GRAMS[i.unit] / GRAMS.oz, 'oz', false);
};

/** The amount in words for a peek: "1 cup of flour weighs about 125 g". */
export const weightWords = (item: string): string | null => {
  const w = weightOf(item);
  if (!w) return null;
  if (w.name === 'egg whites' || w.name === 'egg yolks') return `The ${w.name.slice(4, -1)} of a large egg weighs about ${w.each} g`;
  if (w.cup) return `1 cup of ${w.name} weighs about ${Math.round(w.cup)} g`;
  if (w.tbsp) return `1 tablespoon of ${w.name} weighs about ${Math.round(w.tbsp)} g`;
  if (w.tsp) return `1 teaspoon of ${w.name} weighs about ${Math.round(w.tsp)} g`;
return w.each ? `A large egg weighs about ${w.each} g without the shell` : null;
};

/** Every way to say one amount, the written one first and each only once. */
export const allWays = (i: Ingredient, scale = 1): Measured[] => {
  const ways = [measure(i, scale), ...(i.qty === undefined ? [] : (i.also ?? []).map((a) => again(a, scale))), measure(i, scale, 'metric'), measure(i, scale, 'us')];
  if (i.qty !== undefined && !i.unit) {
    const each = weightOf(i.item)?.each;
    if (each) ways.push(said(i.qty * scale * each, 'g', undefined, true));
  }
  // A spoon stays a spoon on the list; whoever has a scale can still see its weight.
  const spoon = i.unit === 'tbsp' || i.unit === 'tsp' ? gramsIn(i.unit, weightOf(i.item)) : null;
  if (i.qty !== undefined && spoon && !isPoured(i.item)) ways.push(said(i.qty * scale * spoon, 'g', undefined, true));
  return ways.filter((m, n) => m.text && ways.findIndex((x) => x.text === m.text) === n);
};

/** The units a person may say what they have in, best first: the recipe's own, then those that can be compared with it. */
export const comparableUnits = (i: Ingredient): string[] => {
  if (i.qty === undefined) return [];
  if (!i.unit) return weightOf(i.item)?.each ? ['', 'g'] : [''];
  const w = weightOf(i.item);
  const mass = ['g', 'kg', 'oz', 'lb'];
  const volume = ['cup', 'tbsp', 'tsp', 'ml', 'l'];
  const list = isMass(i.unit) ? [...mass, ...(mlPerGram(w) ? volume : [])] : isVolume(i.unit) ? [...volume, ...(gramsIn(i.unit, w) ? mass : [])] : i.unit === 'stick' && gramsIn('stick', w) ? ['stick', ...mass, ...volume] : [i.unit];
  return [i.unit, ...list.filter((u) => u !== i.unit)];
};

/** How many times the recipe fits in what is there: 300 g of the 500 g it asks for is 0.6. Null when they cannot be compared. */
export const scaleFor = (i: Ingredient, have: number, unit: string | undefined): number | null => {
  const need = i.qty;
  if (!need || !(have > 0) || !Number.isFinite(have)) return null;
  const from = i.unit || undefined;
  const to = unit || undefined;
  if (from === to) return have / need;
  if (isVolume(from) && isVolume(to)) return (have * ML[to!]) / (need * ML[from!]);
  const w = weightOf(i.item);
  const [a, b] = [gramsIn(from, w), gramsIn(to, w)];
  return a && b ? (have * b) / (need * a) : null;
};

/** "300 g", "2 1/2 cups", "1.5": a number and maybe a unit, as typed. */
export const readAmount = (text: string): { qty: number; unit?: string } | null => {
  const t = text.trim();
  if (!t) return null;
  const i = parseIngredient(`${t} x`);
  return i.qty && i.item === 'x' ? { qty: i.qty, ...(i.unit ? { unit: i.unit } : {}) } : null;
};

/** An egg cannot be cut: what to do with a part of one. */
export const partEgg = (i: Ingredient, scale: number): string | null => {
  if (i.unit || i.qty === undefined || weightOf(i.item)?.name !== 'eggs') return null;
  const n = i.qty * scale;
  const part = n - Math.floor(n + 1e-6);
  // The list already says a whole number.
  if (Number.isInteger(handy(n))) return null;
  const grams = Math.round((part * 50) / 5) * 5;
  return `For part of an egg, beat one and use about ${grams} g of it`;
};
