// The sentences of a page that bear on a claim, cut out by plain code so that every quote stands on the page word for
// word, and which pages carry one and the same story. No network, no model.

import type { ArticleBlock } from '../../../../shared/article.js';
import { pointsBack, takesUp, TURNS } from '../../../../shared/evidence/quotes.js';
import { headlineOverlap, headlineWords } from '../tools/storyMatch.js';
import { plain } from '../trip/read.js';

const LONGEST = 340;
/** With the sentence it cannot be read without. Longer than this and it is not quoted at all. */
const WITH_NEIGHBOUR = 600;
const SHORTEST = 40;
const SHORT = 90;

/** A heading that says what follows is only what others say: "Claim", "Myth 3". */
const ONLY_CLAIMED = /^(?:the )?(?:common )?(?:claims?|myths?|rumou?rs?|misconceptions?|fiction|what (?:was|is|people) (?:claimed|said|say|shared))(?: ?#?\d{1,2})?:?$/i;

/**
 * The paragraphs people read. A heading, a table, code or a picture between two of them is an empty one: nothing is
 * quoted across it. What stands right under a heading like "Claim" is left out: alone it would read as the page's word.
 */
export const paragraphsOf = (blocks: readonly ArticleBlock[]): string[] =>
  blocks.flatMap((b, i) => {
    const above = blocks[i - 1];
    if (above?.type === 'h' && ONLY_CLAIMED.test(above.text.trim())) return [''];
    return b.type === 'p' || b.type === 'quote' ? [b.text] : b.type === 'list' ? b.items.map((item) => item.text) : [''];
  }).map((t) => t.replace(/\s+/g, ' ').trim());

const NOT_THE_END = /(?:\b(?:et al|e\.g|i\.e|vs|Dr|Prof|Mr|Mrs|Ms|St|No|Fig|Figs|Eq|approx|ca|cf|Inc|Ltd|Co|Jr|Sr|U\.S|U\.K|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\.|\b\p{Lu}\.)\s*$/u;
const splitter = new Intl.Segmenter('en', { granularity: 'sentence' });

/** Where each sentence starts and ends in the paragraph. */
export const sentencesIn = (paragraph: string): { from: number; to: number }[] => {
  const out: { from: number; to: number }[] = [];
  let open: { from: number; to: number } | null = null;
  for (const s of splitter.segment(paragraph)) {
    const to = s.index + s.segment.length;
    open = open ? { from: open.from, to } : { from: s.index, to };
    // Only the last few letters say whether it ends here. "A. A. A." is one long sentence, and is not read again each time.
    if (NOT_THE_END.test(paragraph.slice(Math.max(open.from, open.to - 24), open.to))) continue;
    out.push(open);
    open = null;
  }
  if (open) out.push(open);
  return out;
};

const CUES =
  /\b(?:found|finds?|findings?|show(?:s|ed|n)?|conclu\w+|evidence|associat\w+|link(?:ed|s)?|risks?|likely|significant\w*|caus\w+|reduc\w+|increas\w+|decreas\w+|confirm\w*|den(?:y|ies|ied)|false|debunk\w*|retract\w*|incorrect|misleading|unproven|data|results?|contrary|myth|no (?:link|association|evidence|difference|effect|increase|proof)|officials?|according to|announced|stated?|ruled)\b/gi;
const NOT_CONTENT = /\b(?:cookies?|subscribe|newsletter|sign up|log ?in|all rights reserved|advertis\w+|click here|read more|share this|follow us|privacy policy|javascript|terms of (?:use|service))\b/i;

/** How much a sentence has to do with the claim. 0 when it is about something else. */
export const bearing = (sentence: string, about: Map<string, number>): number => {
  if (NOT_CONTENT.test(sentence)) return 0;
  const { score, shared } = headlineOverlap(headlineWords(sentence), about);
  if (shared < Math.min(2, about.size)) return 0;
  const cues = new Set((sentence.match(CUES) ?? []).map((c) => c.toLowerCase())).size;
  return score + Math.min(3, cues) * 0.15 - (/\?["\u201d')]*\s*$/.test(sentence) ? 0.5 : 0);
};

export interface Passage {
  text: string;
  /** How much it has to do with the claim, against the others. */
  score: number;
}
/** Up to `most` passages of one to three whole sentences, in the order of the page. Each is an exact piece of it. */
export const passagesOn = (paragraphs: readonly string[], about: Map<string, number>, most = 3): Passage[] => {
  /** Every sentence in its place. An empty one is a break of the page, and `ends` says that its paragraph ends with it. */
  const all = paragraphs.slice(0, 400).flatMap((p) => {
    const parts = sentencesIn(p).map(({ from, to }) => p.slice(from, to).trim());
    return parts.length ? parts.map((text, i) => ({ text, ends: i === parts.length - 1 })) : [{ text: '', ends: true }];
  });
  const found: { at: number; text: string; score: number }[] = [];
  all.forEach(({ text, ends }, at) => {
    const score = text ? bearing(text, about) : 0;
    if (score <= 0) return;
    const before = all[at - 1]?.text;
    const after = all[at + 1]?.text;
    let quote = text;
    const grow = (longer: string): boolean => {
      if (longer.length > WITH_NEIGHBOUR) return false;
      quote = longer;
      return true;
    };
    // "It is not true" says nothing alone, and "Coffee stunts growth" says the opposite of a page that goes on "This is
    // false". Such a sentence goes with its neighbour, or is not quoted at all.
    if (pointsBack(text) && (!before || !grow(`${before} ${quote}`))) return;
    if (takesUp(text) && before) grow(`${before} ${quote}`);
    if (after && TURNS.test(after)) {
      if (!grow(`${quote} ${after}`)) return;
    } else if (text.length < SHORT && !ends && after && quote.length + after.length < LONGEST) {
      // A short sentence is easier to judge with the one after it.
      grow(`${quote} ${after}`);
    }
    if (quote.length >= SHORTEST && text.length <= LONGEST) found.push({ at, text: quote, score });
  });
  const kept: typeof found = [];
  for (const one of found.sort((a, b) => b.score - a.score || a.at - b.at)) {
    if (kept.length >= most) break;
    const same = plain(one.text);
    if (kept.some((k) => Math.abs(k.at - one.at) < 2 || plain(k.text).includes(same) || same.includes(plain(k.text)))) continue;
    kept.push(one);
  }
  return kept.sort((a, b) => a.at - b.at).map(({ text, score }) => ({ text, score }));
};

// ---------------------------------------------------------------------- one story, many pages ---

export interface StoryPage {
  title: string;
  text: string;
  /** Papers it names by DOI. */
  dois: readonly string[];
  /** Its own DOI, for a paper. */
  doi?: string;
  /** A paper put online before review. Its reviewed version, where there is one, stands for both. */
  preprint?: true;
  /** Only these can be a copy or a retelling: a paper or an official page speaks for itself. */
  retells: boolean;
}

const WIRE = /\((AP|Reuters|AFP|UPI|PA|dpa)\)|\b(?:by|from|source:?) (?:the )?(associated press|reuters|agence france-presse|press association)\b/i;
const wireOf = (text: string): string | undefined => {
  const m = WIRE.exec(`${text.slice(0, 500)} ${text.slice(-300)}`);
  const name = (m?.[1] ?? m?.[2])?.toLowerCase();
  return name === 'associated press' ? 'ap' : name === 'agence france-presse' ? 'afp' : name === 'press association' ? 'pa' : name;
};

const RUN = 5;
const runsOf = (text: string): Set<string> => {
  const words = plain(text).split(' ').slice(0, 900);
  const out = new Set<string>();
  for (let i = 0; i + RUN <= words.length; i += 1) out.add(words.slice(i, i + RUN).join(' '));
  return out;
};
/** How much of the shorter text stands in the other, 0 to 1. */
export const sharedText = (a: string, b: string): number => {
  const [x, y] = [runsOf(a), runsOf(b)].sort((p, q) => p.size - q.size);
  if (x.size < 25) return 0;
  let n = 0;
  for (const run of x) if (y.has(run)) n += 1;
  return n / x.size;
};

/** One paper is often on several sites: its journal, a library of papers, a draft. Their titles are the same to the letter. */
const sameTitle = (a: string, b: string): boolean => {
  const [x, y] = [plain(a), plain(b)].sort((p, q) => p.length - q.length);
  return x.length >= 30 && x.split(' ').length >= 5 && (y === x || y.startsWith(`${x} `));
};

const sameOrigin = (a: StoryPage, b: StoryPage): boolean => {
  if (a.doi && a.doi === b.doi) return true;
  if (!a.retells && !b.retells) return sameTitle(a.title, b.title);
  if (!a.retells || !b.retells) {
    // A report that rests on one paper is that paper told again.
    const [paper, report] = a.doi ? [a, b] : [b, a];
    return Boolean(report.retells && paper.doi && report.dois.length === 1 && report.dois[0] === paper.doi);
  }
  if (sharedText(a.text, b.text) >= 0.4) return true;
  if (a.dois.length === 1 && b.dois.length === 1 && a.dois[0] === b.dois[0]) return true;
  const wire = wireOf(a.text);
  return Boolean(wire && wire === wireOf(b.text) && headlineOverlap(headlineWords(a.title), headlineWords(b.title)).score >= 0.6);
};

/** Pages in groups of one origin, by their place in the list. The first of each group is where it comes from, as far as that can be told. */
export const originsOf = (pages: readonly StoryPage[]): number[][] => {
  const groupOf = pages.map((_, i) => i);
  const root = (i: number): number => (groupOf[i] === i ? i : (groupOf[i] = root(groupOf[i])));
  for (let i = 0; i < pages.length; i += 1) for (let j = i + 1; j < pages.length; j += 1) if (sameOrigin(pages[i], pages[j])) groupOf[Math.max(root(i), root(j))] = Math.min(root(i), root(j));
  const groups = new Map<number, number[]>();
  pages.forEach((_, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), i]));
  // The paper itself before a page that retells it; else the page found first.
  return [...groups.values()].map((g) => [...g].sort((a, b) => Number(pages[a].retells) - Number(pages[b].retells) || Number(pages[a].preprint ?? false) - Number(pages[b].preprint ?? false) || a - b));
};
