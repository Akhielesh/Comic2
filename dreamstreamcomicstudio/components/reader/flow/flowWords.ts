// Comparing words the way a reader means them: capitals, accents, curly or straight quotes, short or long dashes and the
// kind of space do not matter, and a match is still told in the letters of the text itself.

export interface Folded {
  text: string;
  /** Where each letter of `text` stands in the words it came from. Null: at the same place. */
  at: readonly number[] | null;
}

const SAME: Record<string, string> = {
  '\u2018': "'", '\u2019': "'", '\u201a': "'", '\u201b': "'", '\u02bc': "'", '\u2032': "'",
  '\u201c': '"', '\u201d': '"', '\u201e': '"', '\u201f': '"', '\u00ab': '"', '\u00bb': '"', '\u2033': '"',
  '\u2010': '-', '\u2011': '-', '\u2012': '-', '\u2013': '-', '\u2014': '-', '\u2015': '-', '\u2212': '-',
  '\u2026': '...'
};
/** Letters one types another way. Not when capitals count: then the letters themselves are meant. */
const LOOSE: Record<string, string> = { '\u00df': 'ss', '\u1e9e': 'ss', '\u00e6': 'ae', '\u00c6': 'ae', '\u0153': 'oe', '\u0152': 'oe', '\u00f8': 'o', '\u00d8': 'o', '\u0111': 'd', '\u0110': 'd', '\u0142': 'l', '\u0141': 'l', '\u0131': 'i', '\u0439': '\u0439', '\u0419': '\u0439' };
/** Not there for the eye: a soft hyphen, joiners, the marks over and under Latin, Hebrew and Arabic letters, a drawn-out line. */
const UNSEEN = /[\u00ad\u200b-\u200f\u2060\ufeff\u0300-\u036f\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7\u0610-\u061a\u0640\u064b-\u065f\u0670]/;
/** Scripts whose letters are made of a base and a mark, or are one letter in another width. */
const COMPOSED = /[\u00a8-\u024f\u0370-\u052f\u0600-\u06ff\u1e00-\u1fff\ufb00-\ufb4f\uff01-\uff5e]/;
/** Raised and lowered figures and letters, which are typed as plain ones whether or not capitals count. */
const RAISED = /[\u00b2\u00b3\u00b9\u1d2c-\u1d6a\u1dbb\u2070-\u209c\u2c7c\u2c7d]/;
const PLAIN = /^[\x21-\x7e ]*$/;

export const fold = (text: string, keepCase = false): Folded => {
  if (PLAIN.test(text)) return { text: keepCase ? text : text.toLowerCase(), at: null };
  let out = '';
  let from = 0;
  let at: number[] | null = null;
  const plain = (to: number): void => {
    if (to <= from) return;
    const piece = text.slice(from, to);
    if (at) for (let i = from; i < to; i += 1) at.push(i);
    out += keepCase ? piece : piece.toLowerCase();
  };
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if ((code > 0x20 && code < 0x7f) || (code > 0x3000 && code < 0xfb00)) continue;
    const letter = text[i];
    let put: string;
    if (/\s/.test(letter)) put = ' ';
    else if (UNSEEN.test(letter)) put = '';
    else if (letter in SAME) put = SAME[letter];
    else if (RAISED.test(letter)) put = keepCase ? letter.normalize('NFKD') : letter.normalize('NFKD').toLowerCase();
    else if (keepCase) put = letter;
    else if (letter in LOOSE) put = LOOSE[letter];
    else if (COMPOSED.test(letter)) put = letter.normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f]/g, '').toLowerCase().replace(/[\u0300-\u036f]/g, '') || letter;
    else put = letter.toLowerCase().length === 1 ? letter.toLowerCase() : letter;
    plain(i);
    from = i + 1;
    if (put.length !== 1 && !at) at = Array.from({ length: out.length }, (_, k) => k);
    if (at) for (let k = 0; k < put.length; k += 1) at.push(i);
    out += put;
  }
  plain(text.length);
  return { text: out, at };
};

/** A stretch of folded letters, in the letters it came from. */
export const unfold = (folded: Folded, from: number, to: number, length: number): [from: number, to: number] => {
  if (!folded.at) return [from, to];
  const last = folded.at[to - 1] ?? 0;
  return [folded.at[from] ?? length, Math.max(last + 1, folded.at[to] ?? length)];
};

/** Every place a folded word stands in folded words. */
export function* places(words: string, needle: string): Generator<number> {
  if (!needle) return;
  for (let at = words.indexOf(needle); at !== -1; at = words.indexOf(needle, at + needle.length)) yield at;
}

const NOTHING = /[\s|]/;
/** Without its spaces, line ends and the bars between cells: how words are told again when the layout has moved. */
export const squeeze = (text: string): Folded => {
  const folded = fold(text);
  let out = '';
  const at: number[] = [];
  for (let i = 0; i < folded.text.length; i += 1) {
    if (NOTHING.test(folded.text[i])) continue;
    out += folded.text[i];
    at.push(folded.at ? folded.at[i] : i);
  }
  return { text: out, at };
};
