// Release copy rules (PUB-1; docs/features/publishing-releases.md): every line a release offers — the link card's line,
// a kicker, a Director's suggestion — passes copyCheck before anyone sees it. Copy names a character, place or the title
// of THIS book; no hype words; kids get short, plain words; no links, @handles or prices; nothing from the last 40% of
// the story (no spoilers). Pure and deterministic; the same rules on the client (suggestions) and the server (the
// Director's design_release and propose_release_copy).

import type { ComicDoc } from '../doc.js';

export type CopyProblem = 'empty' | 'too_long' | 'no_name' | 'hype' | 'link' | 'handle' | 'price' | 'kids_words' | 'spoiler';

/** What each problem means, in words a creator reads. */
export const COPY_PROBLEM_WORDS: Record<CopyProblem, string> = {
  empty: 'Say something first.',
  too_long: 'That’s too long for the card.',
  no_name: 'Name someone or somewhere from the story.',
  hype: 'Let the story speak: skip the sales words.',
  link: 'The card already carries the link.',
  handle: 'Leave out @names.',
  price: 'No prices on a release.',
  kids_words: 'Shorter, plainer words read better here.',
  spoiler: 'That gives away the ending.'
};

/** Sales words and clichés a release never uses (lower case, matched on word boundaries). */
export const HYPE_WORDS: readonly string[] = [
  'must-read', 'must read', 'epic', 'unforgettable', "you won't believe", 'you wont believe', 'mind-blowing', 'mind blowing',
  'masterpiece', 'like never before', 'jaw-dropping', 'jaw dropping', 'game-changer', 'game changer', 'rollercoaster',
  'roller coaster', 'page-turner', 'page turner', 'edge of your seat', 'breathtaking', 'unmissable', 'best ever',
  'best comic', 'the best', 'viral', 'click here', 'subscribe', 'limited time', 'smash that', 'insane', 'legendary',
  'iconic', 'next level', 'next-level', 'out of this world', 'a must', 'like and share'
];

export interface CopyFacts {
  /** The comic's title. */
  title: string;
  /** Cast and place names. */
  names: string[];
  /** A children's book or a young creator: short, plain words. */
  kids: boolean;
  /** Lines from the last 40% of pages (the ending a release never gives away). */
  lateLines: string[];
}

const words = (s: string): string[] => s.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}']+/gu) ?? [];
const fold = (s: string) => words(s).join(' ');

/** The facts copy is checked against, from the doc (the source language). */
export function copyFactsOf(doc: Pick<ComicDoc, 'brief' | 'cover' | 'cast' | 'places' | 'pages'>, opts: { kids?: boolean } = {}): CopyFacts {
  const pages = [...doc.pages].sort((a, b) => a.n - b.n);
  const firstLate = Math.floor(pages.length * 0.6);
  const lateLines = pages
    .slice(firstLate)
    .flatMap((p) => p.panels.flatMap((panel) => panel.lines.map((l) => l.text)))
    .filter((t) => words(t).length >= 4);
  return {
    title: String(doc.cover?.title || doc.brief?.title || ''),
    names: [...doc.cast.map((c) => c.name), ...doc.places.map((p) => p.name)].filter((n) => typeof n === 'string' && n.trim().length > 1),
    kids: !!opts.kids,
    lateLines
  };
}

/** True when `text` names a cast member, a place, or a distinctive word of the title (case and accents folded). */
export const namesThisBook = (text: string, facts: Pick<CopyFacts, 'title' | 'names'>): boolean => {
  const t = ` ${fold(text)} `;
  for (const n of facts.names) {
    const f = fold(n);
    if (f && t.includes(` ${f} `)) return true;
    // A first name alone counts ("Mira" for "Mira Okafor").
    const first = words(n)[0];
    if (first && first.length >= 3 && t.includes(` ${first} `)) return true;
  }
  const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'on', 'at', 'to', 'for', 'with', 'my', 'our', 'your', 'little', 'big', 'story', 'comic']);
  return words(facts.title).some((w) => w.length >= 4 && !STOP.has(w) && t.includes(` ${w} `));
};

/**
 * The verdict on one piece of release copy. `max` is the character cap (the card line's 40 by default); `needName` asks
 * for a name from the book (off for the book's own quoted lines, which are its words already).
 */
export function copyCheck(text: string, facts: CopyFacts, opts: { max?: number; needName?: boolean } = {}): { ok: boolean; problems: CopyProblem[] } {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  const problems: CopyProblem[] = [];
  if (!clean) return { ok: false, problems: ['empty'] };
  if (Array.from(clean).length > (opts.max ?? 40)) problems.push('too_long');
  const lower = ` ${clean.toLowerCase().replace(/[’]/g, "'")} `;
  if (HYPE_WORDS.some((h) => new RegExp(`(^|[^\\p{L}])${h.replace(/[-]/g, '[- ]?').replace(/'/g, "'?")}([^\\p{L}]|$)`, 'u').test(lower))) problems.push('hype');
  if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|app|co|me|ly|gg|tv)\b/i.test(clean)) problems.push('link');
  if (/(^|\s)@[A-Za-z0-9_.]{2,}/.test(clean)) problems.push('handle');
  if (/[$€£¥₹]\s?\d|\b\d+(?:[.,]\d+)?\s?(usd|dollars?|cents?|bucks)\b/i.test(clean)) problems.push('price');
  if (opts.needName !== false && !namesThisBook(clean, facts)) problems.push('no_name');
  if (facts.kids) {
    const sentences = clean.split(/[.!?…]+/).map((s) => words(s)).filter((w) => w.length);
    const names = new Set(facts.names.flatMap(words));
    const long = words(clean).some((w) => w.length > 10 && !names.has(w));
    if (sentences.some((s) => s.length > 12) || long) problems.push('kids_words');
  }
  const t = fold(clean);
  if (t && facts.lateLines.some((line) => {
    const l = fold(line);
    return l.length >= 12 && (t.includes(l) || l.includes(t) && words(t).length >= 4);
  })) problems.push('spoiler');
  return { ok: problems.length === 0, problems };
}

/** Only the copy that passes, in order, at most `limit`. */
export const passingCopy = (items: readonly string[], facts: CopyFacts, opts: { max?: number; needName?: boolean; limit?: number } = {}): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
    const key = fold(text);
    if (!key || seen.has(key) || !copyCheck(text, facts, opts).ok) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= (opts.limit ?? 3)) break;
  }
  return out;
};
