// The size someone named, in the words of a question, a shop's title or a shop's option: "king", "256 GB", "65 inch",
// "size 10". A Twin is not a cheaper King, so a price only stands beside another one of the same size.

const BED = /\b(california king|cal king|split king|king|queen|twin xl|twin|full|double|single)\b/gi;
/** "Full" and "double" are ordinary words: in a question or a title they are a size only beside one of these. */
const BED_THING = /\b(?:mattress(?:es)?|topper|bed(?:ding|frame)?|sheets?|duvet|comforter|quilt|blanket|pillowcases?)\b/i;
const AMOUNTS: readonly [family: string, find: RegExp, times: (unit: string) => number][] = [
  ['gb', /(?<![\d.,])(\d{1,4}) ?-?(gb|tb)\b/gi, (u) => (/^t/i.test(u) ? 1000 : 1)],
  ['in', /(?<![\d.,])(\d{1,3}(?:\.\d{1,2})?) ?-?(inch(?:es)?\b|in\b(?! )|in\b(?= ?[,)/]|$)|["″”])/gi, () => 1],
  ['oz', /(?<![\d.,])(\d{1,3}(?:\.\d{1,2})?) ?-?(oz|ounces?)\b/gi, () => 1],
  ['ml', /(?<![\d.,])(\d{1,4}(?:\.\d{1,2})?) ?-?(ml|l|lit(?:er|re)s?)\b/gi, (u) => (/^m/i.test(u) ? 1 : 1000)],
  ['qt', /(?<![\d.,])(\d{1,2}(?:\.\d{1,2})?) ?-?(qt|quarts?)\b/gi, () => 1]
];
const WORN = /\bsize\s+(?:us|uk|eu)?\s*(\d{1,2}(?:\.5)?|x{0,3}[sl]|m|small|medium|large)\b/gi;
const LETTER: Record<string, string> = { small: 's', medium: 'm', large: 'l' };
const worn = (w: string): string => LETTER[w.toLowerCase()] ?? w.toLowerCase();

const read = (raw: string, option: boolean): string[] => {
  const text = raw.slice(0, 400);
  const out: string[] = [];
  if (option || BED_THING.test(text)) for (const m of text.matchAll(BED)) out.push(`bed:${m[1].toLowerCase().replace('california', 'cal')}`);
  for (const [family, find, times] of AMOUNTS) for (const m of text.matchAll(find)) out.push(`${family}:${Number(m[1]) * times(m[2])}`);
  for (const m of text.matchAll(WORN)) out.push(`size:${worn(m[1])}`);
  // "10 / Black", "US 10", "M": an option is short, so a part that is only a size is one.
  if (option)
    for (const part of text.split(/\s*[/,|]\s*/)) {
      const m = /^(?:us|uk|eu)?\s*(\d{1,2}(?:\.5)?|x{0,3}[sl]|m|small|medium|large)$/i.exec(part.trim());
      if (m) out.push(`size:${worn(m[1])}`);
    }
  return [...new Set(out)];
};
/** The sizes that a question names. */
export const sizesIn = (text: string): string[] => read(text, false);
export const sizesOf = (option: string | undefined): string[] => (option ? read(option, true) : []);

const isSize = (v: unknown): v is string => typeof v === 'string' && /^(?:bed|gb|in|oz|ml|qt|size):[a-z0-9. ]{1,14}$/.test(v);
/** Sizes that came back from a saved card, so from anyone. */
export const readSizes = (v: unknown): string[] => (Array.isArray(v) ? v.filter(isSize).slice(0, 6) : []);

const family = (s: string): string => s.slice(0, s.indexOf(':'));
const alike = (a: string, b: string): boolean => a === b || (family(a) === 'in' && family(b) === 'in' && Math.abs(Number(a.slice(3)) - Number(b.slice(3))) <= 0.6);
/** Whether an offer is of the size that was asked for. "silent" when neither its option nor its title says. */
export const sizeFit = (offer: { option?: string }, title: string, wanted: readonly string[]): 'same' | 'other' | 'silent' => {
  const [own, listed] = [sizesOf(offer.option), sizesIn(title)];
  let said = false;
  for (const w of wanted) {
    const kin = (all: readonly string[]) => all.filter((s) => family(s) === family(w));
    const has = kin(own).length ? kin(own) : kin(listed);
    if (!has.length) continue;
    if (!has.some((s) => alike(s, w))) return 'other';
    said = true;
  }
  return said ? 'same' : 'silent';
};
