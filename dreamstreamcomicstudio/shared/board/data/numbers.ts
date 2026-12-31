// Numbers the way recipes write them: "1 1/2", "1\u00bd", "2-1/2", "1 and 1/2", "1,200", "forty-five", "an hour and a half".
// One place, so an amount and a time are read the same way. What cannot be read in full is left alone by the readers:
// half of a number is a wrong number.

const FRACTIONS: Record<string, number> = {
  '\u00bd': 1 / 2, '\u2153': 1 / 3, '\u2154': 2 / 3, '\u00bc': 1 / 4, '\u00be': 3 / 4, '\u2155': 1 / 5, '\u2156': 2 / 5, '\u2157': 3 / 5, '\u2158': 4 / 5, '\u2159': 1 / 6, '\u215a': 5 / 6,
  '\u2150': 1 / 7, '\u215b': 1 / 8, '\u215c': 3 / 8, '\u215d': 5 / 8, '\u215e': 7 / 8, '\u2151': 1 / 9, '\u2152': 1 / 10
};
/** For use inside a character class. */
export const FRACTION_CHARS = Object.keys(FRACTIONS).join('');
/** "1\u20442" and "1\u22152" as "1/2". The length stays, so places in the text do too. */
export const plainSlashes = (s: string): string => s.replace(/[\u2044\u2215]/g, '/');

const ONES = 'one two three four five six seven eight nine'.split(' ');
const TEENS = 'ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const WORDS: Record<string, number> = { couple: 2, dozen: 12, half: 1 / 2, quarter: 1 / 4 };
ONES.forEach((w, i) => (WORDS[w] = i + 1));
TEENS.forEach((w, i) => (WORDS[w] = i + 10));
TENS.forEach((w, i) => (WORDS[w] = (i + 2) * 10));

const AND_PART = '(?:[\\s-]+and[\\s-]+(?:a[\\s-]+(?:half|quarter)|three[\\s-]+quarters)\\b)?';
/** A number in figures, as the source of a regular expression without groups of its own. Read it on plainSlashes(text). */
export const FIGURES =
  `(?:\\d+\\s+(?:(?:and|&)\\s+)?\\d{1,3}\\/\\d{1,3}|\\d+\\s*(?:(?:and|&)\\s+)?[${FRACTION_CHARS}]|\\d{1,3}\\/\\d{1,3}|[${FRACTION_CHARS}]|(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?(?!\\d)|\\d+(?:[.,]\\d+)?)${AND_PART})`;
/** A number in words: "forty-five", "one and a half". */
export const NUMBER_WORDS = `(?:(?:(?:${TENS.join('|')})(?:[\\s-]+(?:${ONES.join('|')}))?|${TEENS.join('|')}|${ONES.join('|')})\\b${AND_PART})`;
/** A part of one, in words: "half an", "a quarter of an", "three quarters of an". */
export const PART_WORDS = '(?:(?:(?:an?|one)\\s+)?(?:half|quarter)\\b|three[\\s-]+quarters\\b)(?:\\s+of)?(?:\\s+an?\\b)?';

const FIGURE = new RegExp(`[\\d${FRACTION_CHARS}]`);
/** Whether a text holds a figure. */
export const hasFigure = (s: string): boolean => FIGURE.test(s);
/** Whether a number ends right here, so that what follows would be the rest of it: "2 1/" before "2 hours". */
export const endsInNumber = (before: string): boolean =>
  new RegExp(`(?:[\\d/${FRACTION_CHARS}]|\\b(?:${[...ONES, ...TEENS, ...TENS, 'hundred', 'half', 'quarters?'].join('|')})(?:[\\s-]+and(?:[\\s-]+a)?)?)[\\s-]*$`, 'i').test(before.slice(-40));

/**
 * The number that one of the patterns above found. A comma before three digits marks thousands ("1,200 g"), but nobody
 * writes a thousand kilos in a recipe: there, and after a nought, it is a decimal comma. "1.200 g" is 1,200 too.
 */
export const numberOf = (text: string, unit?: string): number => {
  const s = plainSlashes(text).toLowerCase().replace(/three[\s-]+quarters/g, ' \u00be ').replace(/\b(?:an?|one)\s+quarter\b/g, ' \u00bc ').replace(/\b(?:an?|one)\s+half\b/g, ' \u00bd ').replace(new RegExp(`([${FRACTION_CHARS}])`, 'g'), ' $1 ');
  let total = 0;
  for (const part of s.split(/[\s-]+/)) {
    if (part in FRACTIONS) total += FRACTIONS[part];
    else if (Object.hasOwn(WORDS, part)) total += WORDS[part];
    else if (part.includes('/')) {
      const [a, b] = part.split('/').map(Number);
      total += b ? a / b : 0;
    } else if (/^\d/.test(part)) {
      const thousands = unit === 'kg' || unit === 'l' || /^0/.test(part) ? null : /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(part) ? part.replace(/,/g, '') : (unit === 'g' || unit === 'ml') && /^\d{1,3}\.\d{3}$/.test(part) ? part.replace('.', '') : null;
      total += Number(thousands ?? part.replace(',', '.'));
    }
  }
  // "An hour", "a lemon".
  return total || (/^\s*an?\b/.test(s) ? 1 : 0);
};

/** Millilitres in one of a unit, and grams. US cups and spoons. */
export const ML: Record<string, number> = { tsp: 4.929, tbsp: 14.787, 'fl oz': 29.574, cup: 236.588, pint: 473.176, quart: 946.353, ml: 1, l: 1000 };
export const GRAMS: Record<string, number> = { g: 1, kg: 1000, oz: 28.35, lb: 453.592 };
/** How many of `to` are in one of `from`, when both measure the same kind of thing. */
export const inUnit = (from: string, to: string): number | null => (ML[from] && ML[to] ? ML[from] / ML[to] : GRAMS[from] && GRAMS[to] ? GRAMS[from] / GRAMS[to] : null);
