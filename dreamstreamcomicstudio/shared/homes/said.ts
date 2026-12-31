// Did the person say this figure? The model reads their message and fills in the form; this looks each figure up in
// their own words, in digits or in words and in the ways money is written around the world, so a price or a rent nobody
// mentioned never reaches the card as theirs.

/** What a unit makes of the figure before it. "mil" is a thousand in Spanish and a million in English: both are tried. */
const UNIT_WORDS: readonly [times: number, words: string][] = [
  [1e3, 'k thousand thousands grand tausend tsd mille mil mila duizend tusen tusind tys tysiące tysięcy тыс тысяч тысячи bin ribu rb hazar hazaar हज़ार ألف آلاف nghìn ngàn'],
  [1e5, 'lakh lakhs lac lacs लाख'],
  [1e6, 'm mm mn mil mio mln million millions millionen millón millon millones milhão milhao milhões milhoes milione milioni miljoen miljon miljoner millioner milion miliony milionów milyon млн миллион миллиона миллионов juta jt triệu مليون ملايين'],
  [1e7, 'crore crores cr करोड़'],
  [1e9, 'bn billion miliar tỷ tỉ']
];
/** Written without a space after them, in Chinese, Japanese and Korean. */
const EAST: Record<string, number> = { 千: 1e3, 천: 1e3, 万: 1e4, 萬: 1e4, 만: 1e4, 億: 1e8, 亿: 1e8, 억: 1e8 };

/** One way of writing: small letters, plain spaces, and 0 to 9 whatever the script. */
const evenOut = (text: string): string =>
  text
    .slice(0, 20_000)
    .replace(/(\d)(?:\s?½|\s1\/2\b)/g, '$1.5')
    .replace(/½/g, '0.5')
    .normalize('NFKC')
    .toLowerCase()
    // Hindi's dotted letters are typed with and without the dot.
    .replace(/\u093c/g, '')
    .replace(/[^\x00-\x7f]/gu, (c) => {
      if (!/\p{Nd}/u.test(c)) return c;
      // Every script keeps its ten digits in a row, from nought to nine.
      const at = c.codePointAt(0)!;
      let zero = at;
      while (at - zero < 9 && /\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero -= 1;
      return String(at - zero);
    });

const UNITS = new Map<string, number[]>();
for (const [times, words] of UNIT_WORDS) for (const w of words.split(' ').map(evenOut)) UNITS.set(w, [...(UNITS.get(w) ?? []), times]);
const UNIT = `(${[...UNITS.keys()].sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}\\p{M}])`;
// Every part has a longest length, so a page of digits is read as fast as a page of words.
const NUMBER = String.raw`\d{1,3}(?:[, '\u2019]\d{3}){1,4}(?:\.\d{1,6})?|\d{1,2}(?:,\d{2}){1,4},\d{3}|\d{1,3}(?:\.\d{3}){1,4}(?:,\d{1,6})?|\d{1,12}(?:[.,]\d{1,6})?`;
const WITH_UNIT = new RegExp(`(${NUMBER})(?:\\s?${UNIT})?`, 'gu');
/** "400 to 450k" gives both ends the same unit. */
const BOTH_ENDS = new RegExp(String.raw`(${NUMBER})\s?(?:-|\u2013|to|or|and|bis|oder|und|à|a|y|e|o|ou|et)\s?\D?(?:${NUMBER})\s?${UNIT}`, 'gu');
const CRORE_AND_LAKH = new RegExp(String.raw`(${NUMBER})\s?(?:crores?|cr|${evenOut('करोड़')})\s(?:and\s)?(${NUMBER})\s?(?:lakhs?|lacs?|${evenOut('लाख')})(?![\p{L}\p{M}])`, 'gu');
const EAST_NUMBER = /(?:(\d[\d,]{0,9}(?:\.\d{1,4})?)\s?(億|亿|억)\s?)?(?:(\d[\d,]{0,9}(?:\.\d{1,4})?)\s?([千천])?\s?([万萬만])|(\d[\d,]{0,9}(?:\.\d{1,4})?)\s?([千천]))?/gu;

/** Every way one written number can be read: "480.000" is 480 in one country and 480,000 in another. */
const readings = (raw: string): number[] => {
  const s = raw.replace(/[ '\u2019]/g, '');
  const out = new Set<number>();
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$|^\d{1,2}(?:,\d{2})+,\d{3}$|^\d+(?:\.\d+)?$/.test(s)) out.add(Number(s.replace(/,/g, '')));
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$|^\d+,\d{1,2}$/.test(s)) out.add(Number(s.replace(/\./g, '').replace(',', '.')));
  return [...out].filter(Number.isFinite);
};

// ----------------------------------------------------------- English words ---

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const SCALES: Record<string, number> = { thousand: 1e3, grand: 1e3, lakh: 1e5, lakhs: 1e5, million: 1e6, crore: 1e7, crores: 1e7 };
const small = (w: string | undefined): number | undefined => {
  const one = w ? ONES.indexOf(w) : -1;
  const ten = w ? TENS.indexOf(w) : -1;
  return one >= 0 ? one : ten >= 0 ? (ten + 2) * 10 : undefined;
};
/** "four hundred and fifty thousand", "a million and a half", "six point five". */
const spokenIn = (s: string): number[] => {
  const words = s.match(/[a-z]+|[^\sa-z-]/g) ?? [];
  const out: number[] = [];
  let [sum, part, last, on] = [0, 0, 1, false];
  const done = () => {
    if (on) out.push(sum + part);
    [sum, part, last, on] = [0, 0, 1, false];
  };
  for (let i = 0; i < words.length; i += 1) {
    const [w, next] = [words[i], words[i + 1]];
    const n = small(w);
    if (n !== undefined) {
      // "five six" is two figures, "twenty five" is one.
      if (on && part > 0 && (n < 10 ? part % 10 !== 0 || part % 100 === 10 : part % 100 !== 0)) done();
      [part, on] = [part + n, true];
    } else if (w === 'hundred' && on) part = (part || 1) * 100;
    else if (Object.hasOwn(SCALES, w) && on) [sum, part, last] = [sum + (part || 1) * SCALES[w], 0, SCALES[w]];
    else if ((w === 'half' && next === 'a') || (w === 'quarter' && next === 'of' && words[i + 2] === 'a')) {
      // "half a million" is no million.
      done();
      i += w === 'half' ? 2 : 3;
      if (Object.hasOwn(SCALES, words[i] ?? '')) out.push(SCALES[words[i]] / (w === 'half' ? 2 : 4));
      else i -= 1;
    } else if ((w === 'a' || w === 'an') && (next === 'hundred' || Object.hasOwn(SCALES, next ?? ''))) {
      done();
      [part, on] = [1, true];
    } else if (on && w === 'and' && next === 'a' && words[i + 2] === 'half') {
      if (part > 0) part += 0.5;
      else sum += last / 2;
      i += 2;
    } else if (on && w === 'and' && small(next) !== undefined && part % 100 === 0) continue;
    else if (on && w === 'point' && (small(next) ?? 10) < 10) {
      let digits = '';
      while ((small(words[i + 1]) ?? 10) < 10) digits += small(words[(i += 1)]);
      part = Number(`${part}.${digits}`);
    } else done();
  }
  done();
  return out;
};
const YEARS_AND_A_HALF = /\b(an?|one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2}) years? and a half\b/g;

/** The figures in some words, with "k", "million" and the like worked out. */
export const figuresIn = (text: string): number[] => {
  const s = evenOut(text);
  const out = new Set<number>();
  const each = (raw: string, times: readonly number[]) => readings(raw).forEach((n) => times.forEach((t) => out.add(n * t)));
  for (const m of s.matchAll(WITH_UNIT)) each(m[1], UNITS.get(m[2]) ?? [1]);
  for (const m of s.matchAll(BOTH_ENDS)) each(m[1], UNITS.get(m[2])!);
  for (const m of s.matchAll(CRORE_AND_LAKH)) for (const c of readings(m[1])) for (const l of readings(m[2])) out.add(c * 1e7 + l * 1e5);
  if (/[千천万萬만億亿억]/.test(s)) {
    const n = (raw: string): number => Number(raw.replace(/,/g, ''));
    for (const m of s.matchAll(EAST_NUMBER)) if (m[0]) out.add((m[1] ? n(m[1]) * EAST[m[2]] : 0) + (m[3] ? n(m[3]) * (m[4] ? 1e3 : 1) * EAST[m[5]] : 0) + (m[6] ? n(m[6]) * 1e3 : 0));
  }
  for (const n of spokenIn(s)) out.add(n);
  for (const m of s.matchAll(YEARS_AND_A_HALF)) out.add((small(m[1]) ?? (Number(m[1]) || 1)) + 0.5);
  if (/\bhalf a year\b/.test(s)) out.add(0.5);
  return [...out];
};

const near = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(1e-9, Math.abs(b) * 0.002);

export interface HowSaid {
  /** An amount a month may have been said for a year, a week or two weeks. */
  month?: boolean;
  /** An amount a year may have been said for a month, a week or two weeks. */
  year?: boolean;
  /** A price said short: "around 480" for 480,000. */
  large?: boolean;
  /** A time in years may have been said in months. */
  time?: boolean;
}
/** `value` is one of the figures, or one of them for another stretch of time. */
export const wasSaid = (value: number, figures: readonly number[], how: HowSaid = {}): boolean =>
  figures.some(
    (f) =>
      near(value, f) ||
      (how.large === true && value >= 10_000 && f >= 10 && near(value, f * 1000)) ||
      (how.time === true && near(value * 12, f)) ||
      (how.month === true && f > 0 && (near(value, f / 12) || [52, 26].some((n) => near(Math.round(value), Math.round((f * n) / 12))))) ||
      (how.year === true && f > 0 && [12, 26, 52].some((n) => near(value, f * n)))
  );

const ENGLISH = new Set(
  'the and my our your you i are do does did can could should would will what how which when if for to of it with than this that at by from but have want keep know think buy buying rent renting house home place flat condo stay price loan rate mortgage month year years pay afford better worth or now'.split(' ')
);
/**
 * Whether every figure in these words can have been read. Digits are read in any language, numbers in words only in
 * English, so in another language a figure that was not found may still have been said.
 */
export const allRead = (text: string): boolean => {
  const words = evenOut(text).match(/(?<![\p{L}\p{M}\d])[\p{L}\p{M}']+/gu) ?? [];
  return words.length === 0 || words.filter((w) => ENGLISH.has(w)).length * 5 >= words.length;
};
