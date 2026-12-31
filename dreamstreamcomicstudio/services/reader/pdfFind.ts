// Finding words on a PDF page, and finding a passage again. Case, accents, the shape of a quotation mark or a dash, and a
// word that a line's end cut in two make no difference: both sides are folded the same way, and what is found is given back
// as places in the page's own words (PageWords.text), so it can be marked exactly.
//
// Pure: no DOM and no pdf.js.

/** The words as they are compared, and for each character of them where it stands in the page's words. */
export interface Folded {
  text: string;
  /** Where the character that made it starts, and where that one ends. */
  at: Int32Array;
  until: Int32Array;
}
export interface Span {
  from: number;
  to: number;
}

/** Marks that only colour a letter. The vowel signs of Indian scripts are letters and stay. */
const COLOURING = /[\u0300-\u036f\u0483-\u0487\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7\u0610-\u061a\u0640\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7\u06e8\u06ea-\u06ed\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/g;
const SAME: Record<string, string> = {
  '\u2018': "'", '\u2019': "'", '\u201a': "'", '\u201b': "'", '\u2032': "'", '`': "'", '\u00b4': "'",
  '\u201c': '"', '\u201d': '"', '\u201e': '"', '\u201f': '"', '\u2033': '"', '\u00ab': '"', '\u00bb': '"',
  '\u2010': '-', '\u2011': '-', '\u2012': '-', '\u2013': '-', '\u2014': '-', '\u2015': '-', '\u2212': '-', '\u00ad': '-',
  '\u00df': 'ss', '\u00e6': 'ae', '\u00c6': 'AE', '\u0153': 'oe', '\u0152': 'OE', '\u00f8': 'o', '\u00d8': 'O', '\u0142': 'l', '\u0141': 'L', '\u0111': 'd', '\u0110': 'D', '\u0131': 'i',
  // A bar stands between the cells of a table where the words are given out; on the page there is only room.
  '|': ' '
};
const known = new Map<string, string>();
const plainOf = (character: string): string => {
  let out = known.get(character);
  if (out !== undefined) return out;
  out = SAME[character] ?? '';
  if (!out) {
    out = [...character.normalize('NFKD').replace(COLOURING, '')].map((c) => SAME[c] ?? c).join('');
    if (/^\s+$/.test(out)) out = ' ';
    // eslint-disable-next-line no-control-regex
    else out = out.replace(/[\u0000-\u0008\u000e-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g, '');
  }
  if (known.size < 8000) known.set(character, out);
  return out;
};
const isLetter = (character: string): boolean => /\p{L}/u.test(character);

export const fold = (text: string, matchCase = false): Folded => {
  const out: string[] = [];
  const at: number[] = [];
  const until: number[] = [];
  let i = 0;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    let next = i + 1;
    let plain: string;
    if (code > 0x20 && code < 0x7f && code !== 0x60 && code !== 0x7c) plain = text[i];
    else if (code === 0x20 || code === 9 || code === 10 || code === 13) plain = ' ';
    else {
      const point = text.codePointAt(i)!;
      const character = String.fromCodePoint(point);
      next = i + character.length;
      plain = plainOf(character);
    }
    if (!matchCase) plain = plain.toLowerCase();
    // A mark that is left out goes with the letter it stands on.
    if (!plain && until.length && until[until.length - 1] === i && /\p{M}/u.test(text.slice(i, next))) until[until.length - 1] = next;
    for (const c of plain) {
      if (c === ' ' && (!out.length || out[out.length - 1] === ' ')) continue;
      for (let k = 0; k < c.length; k += 1) {
        out.push(c[k]);
        at.push(i);
        until.push(next);
      }
    }
    i = next;
  }
  // "re-read", "reread" and "re-" at the end of a line are one word to somebody looking for it.
  const keep: number[] = [];
  for (let k = 0; k < out.length; k += 1) {
    if (out[k] === '-' && k > 0 && isLetter(out[k - 1])) {
      if (k + 1 < out.length && isLetter(out[k + 1])) continue;
      if (out[k + 1] === ' ' && text[at[k] + 1] === '\n' && k + 2 < out.length && isLetter(out[k + 2])) {
        k += 1;
        continue;
      }
    }
    keep.push(k);
  }
  if (keep.length === out.length) return { text: out.join(''), at: Int32Array.from(at), until: Int32Array.from(until) };
  return { text: keep.map((k) => out[k]).join(''), at: Int32Array.from(keep, (k) => at[k]), until: Int32Array.from(keep, (k) => until[k]) };
};

const spanOf = (page: Folded, from: number, length: number): Span => ({ from: page.at[from], to: page.until[from + length - 1] });

/** Every place where the words stand on the page, in order. */
export const findIn = (page: Folded, words: string, matchCase = false): Span[] => {
  // "well-" is somebody on the way to "well-known", which is kept without its hyphen.
  const wanted = fold(words, matchCase).text.trim().replace(/(?<=\p{L})-$/u, '');
  const out: Span[] = [];
  if (!wanted) return out;
  for (let i = page.text.indexOf(wanted); i !== -1; i = page.text.indexOf(wanted, i + wanted.length)) out.push(spanOf(page, i, wanted.length));
  return out;
};

const tidy = (words: string): string => words.replace(/\u00ad/g, '-').replace(/\s+/g, ' ');
const AROUND = 48;
/** The words with a little of what stands around them, cut between two words. */
export const around = (text: string, { from, to }: Span, room = AROUND): { before: string; match: string; after: string } => {
  let start = Math.max(0, from - room);
  if (start > 0) {
    const gap = text.slice(start, from).search(/\s/);
    if (gap >= 0 && gap < room - 8) start += gap + 1;
  }
  let end = Math.min(text.length, to + room);
  if (end < text.length) {
    const gap = text.slice(to, end).search(/\s\S*$/);
    if (gap > 8) end = to + gap;
  }
  return { before: tidy(text.slice(start, from)).trimStart(), match: tidy(text.slice(from, to)).trim(), after: tidy(text.slice(to, end)).trimEnd() };
};

export interface Sought {
  text: string;
  before?: string;
  after?: string;
  /** Where it was, 0 to 1 down the page. */
  down?: number;
  /** Which of the same words on the page, from 1. */
  nth?: number;
}
export interface Found extends Span {
  /** `start`: the rest is on a later page. `end`: it began on an earlier one. */
  whole: 'whole' | 'start' | 'end';
}

const sharedEnd = (a: string, b: string): number => {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n += 1;
  return n;
};
const sharedStart = (a: string, b: string): number => {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n += 1;
  return n;
};

/**
 * Where a passage stands on this page. Words that stand there more than once are told apart by what was around them and by
 * how far down they were; a passage that runs over the page's end, or whose middle has changed, is found by its two ends.
 */
export const locate = (page: Folded, sought: Sought, downOf?: (offset: number) => number): Found | null => {
  const wanted = fold(sought.text).text.trim();
  if (!wanted) return null;
  const before = fold(sought.before ?? '').text.trimEnd();
  const after = fold(sought.after ?? '').text.trimStart();
  const best = (words: string, near: (at: number, nth: number) => number): number => {
    let top = -Infinity;
    let out = -1;
    let seen = 0;
    for (let i = page.text.indexOf(words); i !== -1 && seen < 500; i = page.text.indexOf(words, i + 1), seen += 1) {
      const score = near(i, seen + 1);
      if (score > top) {
        top = score;
        out = i;
      }
    }
    return out;
  };
  const away = (i: number): number => (sought.down === undefined || !downOf ? 0 : Math.abs(downOf(page.at[i]) - sought.down) * 24);
  // The same word twice in one line, with nothing else to go by: then the count decides, and never against the place.
  const whole = best(wanted, (i, nth) => (nth === (sought.nth ?? 1) ? 0.2 : 0) + Math.min(24, sharedEnd(page.text.slice(Math.max(0, i - 40), i).trimEnd(), before)) + Math.min(24, sharedStart(page.text.slice(i + wanted.length, i + wanted.length + 40).trimStart(), after)) - away(i));
  if (whole >= 0) return { ...spanOf(page, whole, wanted.length), whole: 'whole' };
  if (wanted.length < 24) return null;

  const PART = Math.min(40, wanted.length >> 1);
  const lead = (i: number): number => Math.min(24, sharedEnd(page.text.slice(Math.max(0, i - 40), i).trimEnd(), before));
  const follow = (i: number): number => Math.min(24, sharedStart(page.text.slice(i).trimStart(), after));
  let head = best(wanted.slice(0, PART).trimEnd(), (i) => lead(i) - away(i));
  let tailWords = wanted.slice(-PART).trimStart();
  if (head >= 0) {
    const tail = page.text.indexOf(tailWords, head + 1);
    if (tail >= 0 && tail - head < wanted.length * 2 + 80) return { from: page.at[head], to: page.until[tail + tailWords.length - 1], whole: 'whole' };
    // It goes on to the foot of the page as far as it can be followed.
    const rest = page.text.length - head;
    if (rest <= wanted.length * 1.5) return { from: page.at[head], to: page.until[page.text.length - 1], whole: 'start' };
    const run = sharedStart(page.text.slice(head), wanted);
    return { ...spanOf(page, head, Math.max(PART, run)), whole: 'whole' };
  }
  const tail = page.text.indexOf(tailWords);
  if (tail >= 0 && tail <= wanted.length * 1.5) return { from: page.at[0], to: page.until[tail + tailWords.length - 1], whole: 'end' };
  // Only a few of its words are on this page, at the foot or at the head; so few must stand where they stood.
  for (const few of [24, 14]) {
    if (few >= PART) continue;
    const words = wanted.slice(0, few).trimEnd();
    head = page.text.indexOf(words, Math.max(0, page.text.length - PART - 80));
    if (head >= 0 && lead(head) >= Math.min(6, before.length)) return { from: page.at[head], to: page.until[page.text.length - 1], whole: 'start' };
    tailWords = wanted.slice(-few).trimStart();
    const end = page.text.lastIndexOf(tailWords, PART + 80);
    if (end >= 0 && follow(end + tailWords.length) >= Math.min(6, after.length)) return { from: page.at[0], to: page.until[end + tailWords.length - 1], whole: 'end' };
  }
  return null;
};
