// The words behind a link. A source keeps up to 400 characters copied from its page, so a link in an answer can show
// them where it stands without asking anyone. Everything here is pure text work, shared by the server (which passage
// of a page a claim stands on) and the page (which part of that passage to mark). Nothing is ever written, only
// copied: what these functions return is always the source's own words, cut at a word when they are too long.

import type { ChatCitation } from '../apiTypes.js';

/** The most a source's words may take. */
export const SNIPPET_MAX = 400;
/** What a source the answer does not link to may take: enough to know what the page is. */
export const SNIPPET_MAX_UNLINKED = 240;
/** The words of one answer's sources together: an answer is saved with its chat, twice when it has versions. */
export const SNIPPETS_PER_ANSWER = 6_000;

/**
 * One page, whatever way its address is written: `http`, `www.`, a trailing slash, a `#part` and tracking parameters
 * do not make another page. What is not an address stays as it is.
 */
export const canonicalUrl = (raw: string): string => {
  const trimmed = (raw || '').trim();
  try {
    const u = new URL(trimmed);
    // http/https are the same resource for dedup purposes.
    u.protocol = u.protocol === 'http:' ? 'https:' : u.protocol;
    u.hostname = u.hostname.replace(/^www\./i, '').toLowerCase();
    u.hash = '';
    // Strip ONLY tracking params, keep load-bearing ones (e.g. youtube ?v=, ?id=).
    for (const k of [...u.searchParams.keys()]) {
      if (/^utm_/i.test(k) || /^(gclid|fbclid|mc_eid|igshid|ref|ref_src)$/i.test(k)) u.searchParams.delete(k);
    }
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
    return u.toString();
  } catch {
    return trimmed;
  }
};

/** Copies text on one line, cut after a whole word when it is longer than `max` ("…" counts towards it). */
export const copyWords = (text: string | undefined | null, max: number = SNIPPET_MAX): string => {
  const line = (text ?? '').replace(/\s+/g, ' ').trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  // A line without spaces (Chinese, Japanese, Thai) is cut where it is.
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:]+$/, '')}…`;
};

// ------------------------------------------------------------- comparing -----

interface Token {
  /** The word as it is compared: lower case, no accents, a number without its separators. */
  key: string;
  at: number;
  end: number;
  /** What finding it in both texts says: a figure says much, "the" nothing. */
  weight: number;
}

const WORD = /[\p{L}\p{M}]+(?:['’]\p{L}+)?|\p{N}+(?:[.,:]\p{N}+)*/gu;
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const COMMON = new Set(
  ('the and for with from that this these those are was were has have had not but you your can will would its their they there '
    + 'which when where what who how into than then them also more most some any all each other over only about between after '
    + 'before during per our his her out one may must should been being such very just like get use see '
    + 'para con los las una uno por que del des les der die das und von mit est dans pour une sur der den dem ein eine auch').split(' ')
);

const numberKey = (raw: string): string => {
  if (raw.includes(':')) return raw.replace(/^0+(?=\d)/, '');
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(raw)) return raw.replace(/[.,]/g, '');
  return raw.replace(',', '.').replace(/^0+(?=\d)/, '');
};

const numberWeight = (key: string): number => (/^(?:19|20)\d\d$/.test(key) ? 1.5 : /^\d$/.test(key) ? 1 : 3);

const wordKey = (raw: string): string => {
  const plain = raw.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]s$/, '');
  // "train" and "trains" are the same word for a reader.
  return plain.length > 4 && plain.endsWith('s') && !plain.endsWith('ss') ? plain.slice(0, -1) : plain;
};

const tokensOf = (text: string): Token[] => {
  const out: Token[] = [];
  for (const m of text.matchAll(WORD)) {
    const raw = m[0];
    const at = m.index;
    if (/^\p{N}/u.test(raw)) {
      const key = numberKey(raw);
      out.push({ key, at, end: at + raw.length, weight: numberWeight(key) });
    } else if (NO_SPACES.test(raw)) {
      const chars = [...raw];
      let i = at;
      for (let n = 0; n < chars.length; n += 1) {
        const pair = chars[n] + (chars[n + 1] ?? '');
        out.push({ key: pair, at: i, end: i + pair.length, weight: n + 1 < chars.length ? 0.7 : 0 });
        i += chars[n].length;
      }
    } else {
      const key = wordKey(raw);
      out.push({ key, at, end: at + raw.length, weight: raw === 'May' ? 1 : key.length < 3 || COMMON.has(key) ? 0 : key.length === 3 ? 0.5 : 1 });
    }
  }
  return out;
};

const keysOf = (text: string): Set<string> => new Set(tokensOf(text).filter((t) => t.weight > 0).map((t) => t.key));

/** Under this, two texts share nothing worth pointing at: one word in common is chance. */
const ENOUGH = 2;

/** The stretch of `words` that says what `claim` says, or null when nothing does. */
export const matchedRun = (words: string, claim: string): { at: number; end: number } | null => {
  const wanted = keysOf(claim);
  if (!wanted.size) return null;
  // The run with the most in common: a shared word adds its weight, a word of its own takes a little away.
  let best: { at: number; end: number; score: number } | null = null;
  let score = 0;
  let from = 0;
  for (const t of tokensOf(words)) {
    const shared = t.weight > 0 && wanted.has(t.key);
    if (!shared) {
      score -= t.weight > 0 ? 0.35 : 0.08;
      continue;
    }
    if (score <= 0) {
      score = 0;
      from = t.at;
    }
    score += t.weight;
    if (score >= ENOUGH && score > (best?.score ?? 0)) best = { at: from, end: t.end, score };
  }
  return best ? { at: best.at, end: best.end } : null;
};

/** Where a sentence ends: its mark, a closing quote or bracket, then a space. "3.50" and "gov.pe" do not end one. */
const SENTENCE_END = /[.!?…]["'”’)\]]*(?=\s)|[。！？]["'”’)\]]*/gu;

/** The sentences of a text, in order, as positions in it. */
export const sentencesOf = (text: string): { at: number; end: number }[] => {
  const out: { at: number; end: number }[] = [];
  let at = 0;
  const push = (end: number): void => {
    const lead = /^\s*/.exec(text.slice(at, end))?.[0].length ?? 0;
    if (at + lead < end) out.push({ at: at + lead, end });
    at = end;
  };
  for (const m of text.matchAll(SENTENCE_END)) push(m.index + m[0].length);
  push(text.trimEnd().length);
  return out;
};

const sharedWeight = (text: string, wanted: ReadonlySet<string>): number => {
  const seen = new Set<string>();
  let sum = 0;
  for (const t of tokensOf(text)) {
    if (!t.weight || seen.has(t.key) || !wanted.has(t.key)) continue;
    seen.add(t.key);
    sum += t.weight;
  }
  return sum;
};

/**
 * The words of a page a claim stands on: the sentence that shares the most with one of the claims, with the sentences
 * around it as far as `max` allows. Without a claim, or when no sentence comes close, how the page begins. `text` is
 * read by line: a line is a paragraph, and a line that starts with # is a heading, which never joins two paragraphs.
 */
export const passageFor = (text: string, claims: readonly string[], max: number = SNIPPET_MAX): string => {
  const pieces: { text: string; part: number }[] = [];
  let part = 0;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      part += 1;
      continue;
    }
    for (const s of sentencesOf(line)) pieces.push({ text: line.slice(s.at, s.end), part });
  }
  if (!pieces.length) return '';
  let found = -1;
  let most = 0;
  for (const claim of claims) {
    const wanted = keysOf(claim);
    if (!wanted.size) continue;
    pieces.forEach((p, i) => {
      const score = sharedWeight(p.text, wanted);
      if (score >= ENOUGH && score > most) {
        most = score;
        found = i;
      }
    });
  }
  // How the page begins: its first real sentence, not a menu word or a date line.
  if (found < 0) found = Math.max(0, pieces.findIndex((p) => p.text.length >= 40));
  const middle = pieces[found];
  if (middle.text.length > max) {
    // One very long sentence: the part of it that matched, from a word.
    const run = claims.map((c) => matchedRun(middle.text, c)).find(Boolean);
    const start = run && run.end > max ? middle.text.lastIndexOf(' ', Math.max(0, run.at - 40)) + 1 : 0;
    return start > 0 ? `…${copyWords(middle.text.slice(start), max - 1)}` : copyWords(middle.text, max);
  }
  let out = middle.text;
  let [first, last] = [found, found];
  // A menu word, a date line or a caption beside the sentence is not part of what it says.
  const joins = (p: (typeof pieces)[number] | undefined): boolean =>
    Boolean(p) && p!.part === middle.part && out.length + 1 + p!.text.length <= max && (p!.text.length >= 40 || /[.!?…。！？]["'”’)\]]*$/.test(p!.text));
  for (let grew = true; grew; ) {
    grew = false;
    const next = pieces[last + 1];
    if (joins(next)) {
      out = `${out} ${next.text}`;
      last += 1;
      grew = true;
    }
    const before = pieces[first - 1];
    if (joins(before)) {
      out = `${before.text} ${out}`;
      first -= 1;
      grew = true;
    }
  }
  return out;
};

// ------------------------------------------------------- an answer's text -----

const URL_IN_TEXT = /https?:\/\/[^\s<>"'`\]]+/gi;
/** Punctuation after an address belongs to the sentence; a closing bracket only when it opened inside the address. */
const trimUrl = (raw: string): string => {
  let url = raw.replace(/[.,;:!?*_]+$/, '');
  while (url.endsWith(')') && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)) url = url.slice(0, -1).replace(/[.,;:!?*_]+$/, '');
  return url;
};

/** The addresses an answer links to, canonical, in the order they appear. */
export const linkedPages = (answer: string): Set<string> => new Set([...answer.matchAll(URL_IN_TEXT)].map((m) => canonicalUrl(trimUrl(m[0]))));

/** A line of Markdown as a reader sees it: no address, no marks. */
export const plainLine = (line: string): string =>
  line
    .replace(/!?\[([^\]]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/g, '$1')
    .replace(URL_IN_TEXT, ' ')
    .replace(/^\s*(?:[-*+]|\d{1,3}[.)]|#{1,6}|>)\s+/, '')
    .replace(/[*_`|~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** What the answer says where it links to this page: the lines that hold the link. */
export const claimsFor = (answer: string, url: string): string[] => {
  const page = canonicalUrl(url);
  return answer
    .split('\n')
    .filter((line) => [...line.matchAll(URL_IN_TEXT)].some((m) => canonicalUrl(trimUrl(m[0])) === page))
    .map(plainLine)
    .filter(Boolean);
};

/** "[3]", "[1, 3]", "[2-4]" in running text. A link's own words ("[3](…)") and a definition ("[3]: …") are not one. */
const NUMBER_MARK = /\[(\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*)\](?![(:])/g;

/** What a mark's inside means: "1, 3" is 1 and 3, "2-4" is 2, 3 and 4. */
export const markNumbers = (inside: string): number[] => {
  const out: number[] = [];
  for (const part of inside.split(/[,;]/)) {
    const [from, to] = part.split(/[–-]/).map((n) => Number(n.trim()));
    if (!Number.isInteger(from)) continue;
    if (to === undefined || to <= from || to - from > 12) out.push(from, ...(to && to !== from ? [to] : []));
    else for (let n = from; n <= to; n += 1) out.push(n);
  }
  return [...new Set(out)].filter((n) => n > 0);
};

/** The number marks in a line of an answer, with where they stand. */
export const numberMarks = (text: string): { at: number; end: number; numbers: number[] }[] =>
  [...text.matchAll(NUMBER_MARK)].map((m) => ({ at: m.index, end: m.index + m[0].length, numbers: markNumbers(m[1]) }));

const SOURCES_HEADING = /^\s*(?:#{1,6}\s+|\*\*|__)?\s*(?:sources|references|citations|fuentes|quellen|références|fonti|fontes)\b/i;
const LISTED = /^\s*(?:[-*+]\s+)?\[\^?(\d{1,3})\]:?\s+/;

/**
 * The pages the answer's own list of sources gives its numbers ("[3] Title, https://…" or, under a "Sources" heading,
 * "3. [Title](https://…)"). Empty when the answer has no such list.
 */
export const numberedPages = (answer: string): Map<number, string> => {
  const out = new Map<number, string>();
  let inSources = false;
  for (const line of answer.split('\n')) {
    if (SOURCES_HEADING.test(line)) {
      inSources = true;
      continue;
    }
    const mark = LISTED.exec(line) ?? (inSources ? /^\s*(\d{1,3})[.)]\s+/.exec(line) : null);
    if (!mark) continue;
    const url = [...line.slice(mark[0].length).matchAll(URL_IN_TEXT)][0];
    const n = Number(mark[1]);
    if (url && !out.has(n)) out.set(n, trimUrl(url[0]));
  }
  return out;
};

// -------------------------------------------------------------- citations -----

/** A citation as a tool gives it. `text` (what was read of the page) stays on the server: settleCitations takes the words from it. */
export interface CitedPage extends ChatCitation {
  text?: string;
}

/**
 * The sources of one answer: each page once, first seen first, with the words it stands on. A page that was found by a
 * search and then read keeps whichever words say more of what the answer says about it. The words the answer links to
 * come first when there are more than SNIPPETS_PER_ANSWER together; the rest keep their link and lose their words.
 */
export const settleCitations = (citations: readonly CitedPage[], answer = ''): ChatCitation[] => {
  const pages = new Map<string, { first: CitedPage; words: string[]; text: string }>();
  const numberOf = new Map<number, string>();
  let sure = true;
  for (const c of citations) {
    if (!c.url) continue;
    const key = canonicalUrl(c.url);
    const { text, snippet, n, ...rest } = c;
    // Two searches both start at 1: then nobody can say which page "[1]" is, and no number is shown as a link.
    if (n !== undefined) {
      if (numberOf.has(n) && numberOf.get(n) !== key) sure = false;
      numberOf.set(n, key);
    }
    const known = pages.get(key);
    if (!known) {
      pages.set(key, { first: rest, words: snippet ? [snippet] : [], text: text ?? '' });
      continue;
    }
    // The first one keeps its address, title and place; a later one only fills in what it did not say.
    known.first = {
      ...known.first,
      ...(!known.first.title && rest.title ? { title: rest.title } : {}),
      ...(!known.first.site && rest.site ? { site: rest.site } : {}),
      ...(!known.first.publishedAt && rest.publishedAt ? { publishedAt: rest.publishedAt } : {}),
      ...(!known.first.credit && rest.credit ? { credit: rest.credit } : {}),
      ...(!known.first.readAt && rest.readAt ? { readAt: rest.readAt } : {})
    };
    if (snippet) known.words.push(snippet);
    if (text && text.length > known.text.length) known.text = text;
  }

  const linked = linkedPages(answer);
  const lines = answer.split('\n');
  // The answer's own list says what its numbers are; without one, the numbers a single search gave its results.
  const listed = numberedPages(answer);
  const called = new Set(lines.flatMap((l) => numberMarks(l).flatMap((m) => m.numbers)));
  const numbers = new Map<string, number>();
  for (const [n, key] of listed.size ? [...listed].map(([n, url]) => [n, canonicalUrl(url)] as const) : sure ? numberOf : []) {
    if (called.has(n) && !numbers.has(key)) numbers.set(key, n);
  }
  const everything = plainLine(answer.replace(/\n+/g, ' ').slice(0, 12_000));
  const words = new Map<string, string>();
  let left = SNIPPETS_PER_ANSWER;
  const take = (key: string, isLinked: boolean): void => {
    const page = pages.get(key)!;
    if (!page.words.length && !page.text) return;
    // What the answer says about this page: the lines that carry its number, else the lines that link to it, else all of it.
    const n = numbers.get(key);
    let claims = n === undefined ? [] : lines.filter((l) => !LISTED.test(l) && numberMarks(l).some((m) => m.numbers.includes(n))).map(plainLine);
    if (!claims.length && isLinked) claims = claimsFor(answer, page.first.url);
    if (!claims.length && everything) claims = [everything];
    const max = Math.min(isLinked ? SNIPPET_MAX : SNIPPET_MAX_UNLINKED, left);
    // Too little room left to say anything: the link stands without words.
    if (max < 80) return;
    const wanted = new Set(claims.flatMap((c) => [...keysOf(c)]));
    const choices = [...page.words, ...(page.text ? [passageFor(page.text, claims, max)] : [])].map((w) => copyWords(w, max)).filter(Boolean);
    const best = choices.reduce<string>((a, b) => (!a || sharedWeight(b, wanted) > sharedWeight(a, wanted) ? b : a), '');
    if (!best) return;
    words.set(key, best);
    left -= best.length;
  };
  const isUsed = (key: string): boolean => linked.has(key) || numbers.has(key);
  for (const key of pages.keys()) if (isUsed(key)) take(key, true);
  for (const key of pages.keys()) if (!isUsed(key)) take(key, false);

  return [...pages].map(([key, page]) => {
    const snippet = words.get(key);
    const n = numbers.get(key);
    return { ...page.first, ...(snippet ? { snippet } : {}), ...(n !== undefined ? { n } : {}) };
  });
};
