// Numbers as people read them, and the small true sentences made from them. Pure: every word here is worked out from the
// figures a card was given, and nothing is said that they do not show.
import { compactNumber } from '../kit/format';

/** Currency-like units stand before the number ("$1.2K"); everything else after it ("12%", "82.4 kg"). */
const CURRENCY_PREFIX = new Set(['$', '€', '£', '¥', '₹', '₩']);

/** A value with its unit where people expect it. */
export const formatDatum = (n: number, unit?: string): string => {
  if (!Number.isFinite(n)) return 'no figure';
  const size = Math.abs(n);
  const s =
    size >= 100_000
      ? compactNumber(n)
      : size >= 1000
        ? n.toLocaleString(undefined, { maximumFractionDigits: 1 })
        : size >= 1 || n === 0
          ? `${Math.round(n * 100) / 100}`
          : `${Number(n.toPrecision(3))}`;
  if (!unit) return s;
  if (CURRENCY_PREFIX.has(unit)) return s.startsWith('-') ? `-${unit}${s.slice(1)}` : `${unit}${s}`;
  // "162M" is one word; "82.4 kg" is two.
  return /^[a-z]/i.test(unit) && !/^[KMBT]$/.test(unit) ? `${s} ${unit}` : `${s}${unit}`;
};

/** A unit that is a whole word ("orders") is said once; on every mark of an axis it is only noise. */
export const isWordUnit = (unit?: string): boolean => /^[\p{L} ]{3,}$/u.test((unit ?? '').trim());

/** A share or a change in per cent: whole from ten on, one decimal below. */
export const percentText = (p: number): string => `${Math.abs(p) >= 10 ? Math.round(p) : Math.round(p * 10) / 10}%`;

/** "A", "A and B", "A, B and C". */
export const listWords = (names: readonly string[]): string =>
  names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** Units that are already a share or a level: a change in them is counted in points, never in per cent of per cent. */
export const isLevelUnit = (unit?: string): boolean => /^(?:%|‰|pp|pt|bp|°\s?[cf]?|percent)$/i.test((unit ?? '').trim());

export interface Change {
  dir: 1 | -1 | 0;
  /** "up 38%", "down 5 points", "unchanged". */
  words: string;
  /** Per cent, when there is an honest one. */
  percent: number | null;
}

/** How far a figure moved. Per cent only from a positive start to a positive end: from zero or below it means nothing. */
export const changeBetween = (from: number, to: number, unit?: string): Change => {
  const by = to - from;
  if (!Number.isFinite(by)) return { dir: 0, words: '', percent: null };
  if (by === 0) return { dir: 0, words: 'unchanged', percent: 0 };
  const dir = by > 0 ? 1 : -1;
  const way = dir > 0 ? 'up' : 'down';
  if (isLevelUnit(unit)) {
    const size = Math.round(Math.abs(by) * 10) / 10;
    return { dir, percent: null, words: /^°/.test(unit!.trim()) ? `${way} ${size}°` : `${way} ${size} ${size === 1 ? 'point' : 'points'}` };
  }
  if (from <= 0 || to < 0) return { dir, percent: null, words: `${way} ${formatDatum(Math.abs(by), unit)}` };
  const percent = (by / from) * 100;
  if (percent >= 900) return { dir, percent, words: `${Math.round(to / from)} times as much` };
  const text = percentText(Math.abs(percent));
  return { dir, percent, words: text === '0%' ? `${way} less than 0.1%` : `${way} ${text}` };
};

/** Words that may start a label in the middle of a sentence: "Protein (g)" is "protein (g)", "MMLU" and "iOS" stay. */
export const midSentence = (label: string): string => (/^\p{Lu}\p{Ll}+(?:\s|$|[/(])/u.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label);

const LEVEL_WORDS = /\b(?:price|rate|ratio|average|avg|mean|median|per|score|rating|rank|index|share|percent|percentage|temperature|temp|age|height|speed|high|low|min|max|minimum|maximum|yield|margin|density|latitude|longitude|year|odds|probability|chance|level|bpm|mpg)\b|[%‰°/]/i;
const COUNT_WORDS = /\b(?:total|sum|amount|costs?|spend|spent|spending|paid|budget|revenue|sales|income|profit|turnover|orders?|sold|units?|visits?|visitors?|users?|customers?|people|guests|votes?|seats?|goals?|points|count|number of|quantity|qty|items?|hours?|minutes?|days|nights?|calories|kcal|protein|carbs|fat|fibre|fiber|sugar|downloads?|views?|clicks?|sessions?|signups?|population|tickets?|emails?|messages?|pages?|words|steps|bytes|storage|stock on hand|stock|deaths|cases|employees|headcount|staff)\b/i;

/** Whether adding a column up means something. Unsure counts as no: a total nobody asked for is worse than none. */
export const canTotal = (label: string, unit?: string): boolean => {
  const unitIn = /\(([^)]*)\)/.exec(label)?.[1] ?? '';
  const name = label.replace(/\([^)]*\)/g, ' ');
  return !LEVEL_WORDS.test(name) && !isLevelUnit(unit) && !/[%‰°/]|\bper\b/.test(unitIn) && COUNT_WORDS.test(name);
};

/** Units that add up on their own: money in thousands or millions, and things that are counted. */
export const isCountUnit = (unit?: string): boolean => /^(?:[$€£¥₹₩]|[KMBT]|k|people|visits|visitors|users|orders|units|sales|hours|h|min|minutes|kg|g|t|km|mi|miles|kwh|mwh|twh|gb|mb|tb|kcal|l|votes|items|pages|tickets)$/i.test((unit ?? '').trim());

/** The straight-line link between two measures, -1 to 1, or null when there is too little to say. */
export const correlation = (pairs: readonly (readonly [number, number])[]): number | null => {
  const n = pairs.length;
  if (n < 5) return null;
  const mx = pairs.reduce((a, p) => a + p[0], 0) / n;
  const my = pairs.reduce((a, p) => a + p[1], 0) / n;
  let xy = 0;
  let xx = 0;
  let yy = 0;
  for (const [x, y] of pairs) {
    xy += (x - mx) * (y - my);
    xx += (x - mx) ** 2;
    yy += (y - my) ** 2;
  }
  return xx && yy ? xy / Math.sqrt(xx * yy) : null;
};
