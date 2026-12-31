// The words of a label, cut into sentences that are still the label's own. A quote is always a stretch of the label as
// it stands; "…" shows where words were left out. Pure.

/** A stretch of a text, and the words that introduce the list it is an item of ("Do not use if you are"). */
export interface Span {
  from: number;
  to: number;
  lead?: { from: number; to: number };
}

const BULLETS = '\u2022\u25a0\u25aa\u25cf\u25e6\u2023\u25a1\u25ab\u2043\u2219\u00b7';
const BULLET = new RegExp(`[${BULLETS}]`);
/** A full stop after these does not end a sentence. */
const SHORT = /\b(?:e\.g|i\.e|vs|dr|mr|mrs|ms|no|nos|fig|approx|etc|incl|max|min|st|u\.s|a\.m|p\.m|resp|al|sec|hr|hrs|wt|vol|inc|ltd|co|corp)$/i;
/** "7.1 Aspirin": a numbered heading in a label for professionals. */
const NUMBERED = /^\d{1,2}(?:\.\d{1,2}){1,2} [A-Z]/;
/** After the last item of a list the label goes on without a full stop: "shock Stomach bleeding warning: This…", "rash If a…". */
const GOES_ON = /^(?:[A-Z][a-z]+(?: [a-z/]+){0,4}:\s|(?:If|When|While|Stop|Do not|Ask|Keep|This|These|The|In case|Take|Use) [a-z])/;

/** Where each sentence, list item and numbered section begins and ends. */
export const spansOf = (text: string): Span[] => {
  const spans: Span[] = [];
  let from = 0;
  let lead: Span['lead'];
  let inList = false;
  const push = (to: number): void => {
    let [a, b] = [from, to];
    while (a < b && (/\s/.test(text[a]) || BULLET.test(text[a]))) a += 1;
    while (b > a && /\s/.test(text[b - 1])) b -= 1;
    if (b > a) spans.push({ from: a, to: b, ...(inList && lead ? { lead } : {}) });
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (BULLET.test(c)) {
      if (!inList) {
        // Words before the first bullet that do not end a sentence introduce the whole list.
        let a = from;
        while (a < i && /\s/.test(text[a])) a += 1;
        const words = text.slice(a, i).trimEnd();
        lead = words && !/[.!?]$/.test(words) && words.length <= 160 ? { from: a, to: a + words.length } : undefined;
        push(i);
        // The introduction is said again with each item, not on its own.
        if (lead) spans.pop();
        inList = true;
      } else push(i);
      from = i + 1;
      continue;
    }
    if ((c === '.' || c === '!' || c === '?') && !(c === '.' && SHORT.test(text.slice(Math.max(0, i - 8), i)))) {
      let end = i + 1;
      while (end < text.length && /["'\u201d\u2019)\]]/.test(text[end])) end += 1;
      // "2.5 mg" and "7.1" go on; so does a full stop with a small letter after it.
      const next = text.slice(end, end + 3);
      if (end < text.length && !(/^\s/.test(next) && new RegExp(`^\\s+["'\\u201c(\\[]?[A-Z0-9${BULLETS}]`).test(next))) continue;
      // "1. Take" is a number of a list and not a sentence.
      if (c === '.' && /^\s*\d{1,2}$/.test(text.slice(from, i))) continue;
      push(end);
      from = end;
      if (inList && !BULLET.test(text.slice(end).trimStart()[0] ?? '')) {
        inList = false;
        lead = undefined;
      }
      i = end - 1;
      continue;
    }
    if (inList && i > from + 1 && /[A-Z]/.test(c) && /[a-z)]\s+$/.test(text.slice(Math.max(from, i - 4), i)) && GOES_ON.test(text.slice(i, i + 60))) {
      push(i);
      from = i;
      inList = false;
      lead = undefined;
      continue;
    }
    if (i > from && /\s/.test(text[i - 1]) && /\d/.test(c) && NUMBERED.test(text.slice(i, i + 12)) && !/\b(?:section|sections|see|and|or|table|figure|than|to)\s$/i.test(text.slice(Math.max(0, i - 10), i))) {
      push(i);
      from = i;
      inList = false;
      lead = undefined;
    }
  }
  push(text.length);
  return spans;
};

const LONGEST = 300;
const AROUND = 130;
const wordStart = (s: string, i: number): number => {
  const at = s.lastIndexOf(' ', i);
  return at < 0 ? 0 : at + 1;
};
const wordEnd = (s: string, i: number): number => {
  const at = s.indexOf(' ', i);
  return at < 0 ? s.length : at;
};

/** The span as it is said on the card: whole, or cut around the word that matters with "…" at the cuts. */
export const quoteOf = (text: string, span: Span, at?: { from: number; to: number }): string => {
  let [a, b] = [span.from, span.to];
  let [before, after] = ['', ''];
  if (b - a > LONGEST) {
    const mid = at ?? { from: a, to: a };
    const a2 = Math.max(a, mid.from - a <= AROUND * 1.4 ? a : wordStart(text, mid.from - AROUND));
    const b2 = Math.min(b, wordEnd(text, Math.min(b, Math.max(mid.to + AROUND, a2 + LONGEST - 60))));
    if (a2 > a) before = '\u2026 ';
    if (b2 < b) after = ' \u2026';
    [a, b] = [a2, b2];
  }
  const said = `${before}${text.slice(a, b)}${after}`;
  if (!span.lead) return said;
  const intro = text.slice(span.lead.from, span.lead.to);
  // Right after its introduction it reads on; further down the list the items between are left out.
  const near = new RegExp(`^[\\s${BULLETS}]*$`).test(text.slice(span.lead.to, span.from));
  return before ? `${intro} ${said}` : `${intro}${near ? '' : ' \u2026'} ${said}`;
};

/** True when every stretch of a quote stands in the text, in that order. The guard for "word for word". */
export const isQuoteOf = (text: string, quote: string): boolean => {
  let at = 0;
  for (const piece of quote.split('\u2026').map((p) => p.trim()).filter(Boolean)) {
    const direct = text.indexOf(piece, at);
    if (direct >= 0) {
      at = direct + piece.length;
      continue;
    }
    // An introduction and its first item have only the bullet between them.
    const plain = (s: string) => s.replace(new RegExp(`[\\s${BULLETS}]+`, 'g'), ' ');
    if (!plain(text).includes(plain(piece).trim())) return false;
  }
  return true;
};

/** The mark of a list item in the lines that go to the card. */
export const ITEM = '\u2022 ';
/** Paragraphs and list items to show, from one stretch of a label. A list item begins with ITEM. */
export const linesOf = (text: string): string[] => {
  const out: string[] = [];
  let line = '';
  const flush = (): void => {
    if (line.trim()) out.push(line.trim());
    line = '';
  };
  if (BULLET.test(text)) {
    text.split(BULLET).forEach((piece, i) => {
      if (piece.trim()) out.push(`${i ? ITEM : ''}${piece.trim()}`);
    });
    return out;
  }
  for (const span of spansOf(text)) {
    const s = text.slice(span.from, span.to);
    if (NUMBERED.test(s) || line.length + s.length > 420) flush();
    line = line ? `${line} ${s}` : s;
  }
  flush();
  return out;
};

const SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'other', 'than', 'that', 'the', 'to', 'use', 'using', 'with', 'without']);
/**
 * "7.2 Drugs that Increase Bleeding Risk Closely monitor patients…" is a heading and a sentence in one line. The heading
 * ends before the last word with a capital that small words follow. Where that is not clear, all of it stays the sentence.
 */
export const headed = (line: string): { heading?: string; text: string } => {
  const number = /^\d{1,2}(?:\.\d{1,2}){1,2}\s+/.exec(line);
  if (!number) return { text: line };
  const words = [...line.slice(number[0].length).matchAll(/\S+/g)];
  const small = words.findIndex((w) => /^[a-z]/.test(w[0]) && !SMALL_WORDS.has(w[0].replace(/[^a-z]+$/, '')));
  let start = small < 0 ? -1 : small - 1;
  while (start > 0 && !/^[A-Z]/.test(words[start][0])) start -= 1;
  if (start < 1) return { text: line };
  const at = number[0].length + words[start].index;
  return { heading: line.slice(0, at).trim(), text: line.slice(at) };
};
