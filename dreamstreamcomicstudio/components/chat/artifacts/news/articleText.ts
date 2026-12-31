// The words of an article, for finding, copying, asking about and reading aloud. Pure.

import type { ArticleBlock, ArticleSpan, ReadArticleResult } from '../../../../shared/article';
import type { NewsItem } from '../../../../apiTypes';

/** The runs of text a block shows, in the order it shows them. ArticleBody draws them by the same number. */
export const unitsOf = (b: ArticleBlock): string[] => {
  switch (b.type) {
    case 'list':
      return b.items.map(wordsOf);
    case 'table':
      return [b.caption ?? '', ...(b.head ?? []), ...b.rows.flat()];
    case 'img':
      return [b.caption ?? ''];
    case 'p':
    case 'quote':
      return [wordsOf(b)];
    default:
      return [b.text];
  }
};
export const wordsOf = (x: { text: string; spans?: ArticleSpan[] }): string => (x.spans?.length ? x.spans.map((s) => s.text).join('') : x.text);

export interface Found {
  block: number;
  unit: number;
  at: number;
  end: number;
}

/** One character as it is looked for: no case, no accent. Always one character, so places stay where they are. */
const plain = (c: string): string => {
  const base = c.normalize('NFD')[0] ?? c;
  const low = base.toLowerCase();
  return low.length === 1 ? low : base;
};
const folded = (s: string): string => [...Array(s.length).keys()].map((i) => plain(s[i])).join('');

const MOST_FOUND = 500;

export const findInArticle = (blocks: readonly ArticleBlock[], query: string): Found[] => {
  const q = folded(query.trim());
  if (!q) return [];
  const found: Found[] = [];
  blocks.forEach((b, block) =>
    unitsOf(b).forEach((text, unit) => {
      const hay = folded(text);
      for (let at = hay.indexOf(q); at >= 0 && found.length < MOST_FOUND; at = hay.indexOf(q, at + q.length)) found.push({ block, unit, at, end: at + q.length });
    })
  );
  return found;
};

export interface Piece extends ArticleSpan {
  /** Which match this piece is part of. */
  match?: number;
}

/** A run of text cut where its look changes and where a match starts or ends. */
export const piecesOf = (x: { text: string; spans?: ArticleSpan[] }, marks: ReadonlyArray<{ at: number; end: number; match: number }>): Piece[] => {
  const spans: ArticleSpan[] = x.spans?.length ? x.spans : [{ text: x.text }];
  if (!marks.length) return spans;
  const out: Piece[] = [];
  let from = 0;
  for (const span of spans) {
    const to = from + span.text.length;
    let at = from;
    for (const m of marks) {
      if (m.end <= at || m.at >= to) continue;
      const start = Math.max(m.at, at);
      const end = Math.min(m.end, to);
      if (start > at) out.push({ ...span, text: span.text.slice(at - from, start - from) });
      out.push({ ...span, text: span.text.slice(start - from, end - from), match: m.match });
      at = end;
    }
    if (at < to) out.push({ ...span, text: span.text.slice(at - from) });
    from = to;
  }
  return out;
};

/** What a story is called, who wrote it and where it is: the page's own answer first, then what the feed said. */
export const sourceOf = (item: NewsItem, article?: ReadArticleResult | null): { title: string; source: string; url: string } => ({
  title: article?.title || item.title,
  source: article?.siteName || item.source || article?.resolvedHost || article?.host || '',
  url: article?.resolvedUrl || item.url
});

const tidy = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Words copied out of an article, with where they are from. */
export const quoteWithSource = (words: string, from: { title: string; source: string; url: string }): string => `“${tidy(words)}”\n${from.title}${from.source ? `, ${from.source}` : ''}\n${from.url}`;

/** A question about an article, ready for the person to finish. */
export const askAbout = (from: { title: string; source: string; url: string }, words?: string): string => {
  const what = `“${from.title}”${from.source ? ` (${from.source})` : ''}: ${from.url}`;
  return words ? `About this part of ${what}\n\n> ${tidy(words).slice(0, 1200)}\n\n` : `About ${what}\n\n`;
};

export interface SpokenBlock {
  block: number;
  text: string;
}

/** What Listen reads, block by block. Pictures, tables and code are for the eyes. */
export const spokenBlocks = (blocks: readonly ArticleBlock[]): SpokenBlock[] =>
  blocks.flatMap((b, block) => {
    if (b.type === 'img' || b.type === 'table' || b.type === 'code') return [];
    const text = b.type === 'list' ? b.items.map((i) => (/[.!?…。]$/.test(i.text) ? i.text : `${i.text}.`)).join(' ') : b.text;
    return text.trim() ? [{ block, text: b.type === 'h' && !/[.!?…。]$/.test(text) ? `${text}.` : text }] : [];
  });

/** Minutes left at this place in the article. */
export const minutesLeft = (minutes: number | undefined, place: number): number => (minutes ? Math.max(0, Math.ceil(minutes * (1 - Math.min(1, Math.max(0, place))))) : 0);

/** The first lines of a page that was read: its own standfirst, or its first paragraph. */
export const firstLines = (article: ReadArticleResult | undefined, max = 280): string => {
  const words = tidy(article?.dek || article?.blocks.find((b) => b.type === 'p' && b.text.length > 60)?.text || '');
  if (words.length <= max) return words;
  return `${words.slice(0, max).replace(/\s+\S*$/, '').replace(/[,;:]$/, '')}…`;
};
