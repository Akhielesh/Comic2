// A page read for the in-app reader: what the server takes out of a public article and what the
// reader draws. Used by server/src/ai/tools/readArticle.ts and components/chat/artifacts/NewsReader.tsx.

/** A run of text with one look. A block carries `spans` only when it has a link or an emphasis. */
export interface ArticleSpan {
  text: string;
  href?: string;
  strong?: true;
  em?: true;
  code?: true;
}

export interface ArticleListItem {
  text: string;
  spans?: ArticleSpan[];
}

export interface ArticlePicture {
  src: string;
  alt?: string;
  caption?: string;
  credit?: string;
  /** Its own size in px when the page states it, so its space is kept before it loads. */
  width?: number;
  height?: number;
}

/** Every block has `text`, so a caller that only wants words can join them. */
export type ArticleBlock =
  | { type: 'h'; text: string; level?: 2 | 3 | 4 }
  | { type: 'p'; text: string; spans?: ArticleSpan[] }
  | { type: 'list'; text: string; ordered?: true; items: ArticleListItem[] }
  | { type: 'quote'; text: string; spans?: ArticleSpan[]; cite?: string }
  | { type: 'code'; text: string }
  | { type: 'table'; text: string; caption?: string; head?: string[]; rows: string[][] }
  | ({ type: 'img'; text: string } & ArticlePicture);

/**
 * Whether the page can be read here.
 *   open         read in full
 *   subscribers  the publisher keeps it for subscribers: we show what it shows everyone and stop there
 *   account      it asks for a free account
 *   refused      the site does not let us read it
 *   gone         the page no longer exists
 *   empty        it loaded, but there is no text to show
 *   unreachable  the site did not answer
 *   unsafe       not a public web page
 */
export type ArticleAccess = 'open' | 'subscribers' | 'account' | 'refused' | 'gone' | 'empty' | 'unreachable' | 'unsafe';

/** The same story at a publisher that is open to read. */
export interface OpenCoverage {
  title: string;
  url: string;
  source?: string;
  sourceDomain?: string;
  publishedAt?: string;
  /** First lines, when the page was read. */
  dek?: string;
  readMinutes?: number;
  /** How this piece differs from the one asked for, in a few plain words. */
  differs?: string;
  /** True when the page was read and holds the full text. */
  ready?: true;
}

export interface ReadArticleResult {
  url: string;
  host: string;
  title?: string;
  /** The standfirst: what the page says about itself in a sentence or two. */
  dek?: string;
  byline?: string;
  siteName?: string;
  section?: string;
  publishedAt?: string;
  modifiedAt?: string;
  /** The lead picture's address (`lead` has its caption, credit and size). */
  image?: string;
  lead?: ArticlePicture;
  /** The number a scientific paper is registered under, when the page states its own. */
  doi?: string;
  /** BCP 47 language of the page, when it states one. */
  lang?: string;
  dir?: 'rtl';
  readMinutes?: number;
  blocks: ArticleBlock[];
  /** Whether we got a usable amount of text. */
  ok: boolean;
  access?: ArticleAccess;
  /**
   * Why a read failed (ok=false). `fetch_failed` = the request itself errored; `empty` = it loaded
   * and there was no full text to show. `access` says which kind.
   */
  reason?: 'fetch_failed' | 'empty';
  /** The refusal is the whole site's, not this page's: other pages there will fail too for a while. */
  siteWide?: true;
  /** The publisher's address when `url` was a news redirect. */
  resolvedUrl?: string;
  resolvedHost?: string;
}

/** Words in the blocks people read (tables and code are looked at, not read through). */
export const articleWords = (blocks: readonly ArticleBlock[]): { words: number; chars: number } => {
  let words = 0;
  let chars = 0;
  for (const b of blocks) {
    if (b.type === 'table' || b.type === 'code' || b.type === 'img') continue;
    chars += b.text.length;
    words += b.text.split(/\s+/).filter(Boolean).length;
  }
  return { words, chars };
};

const NO_SPACES = /[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f]/g;

/** Minutes to read, at least 1: 230 words a minute, or 500 characters where words are not spaced. */
export const articleMinutes = (blocks: readonly ArticleBlock[]): number => {
  const { words, chars } = articleWords(blocks);
  if (!chars) return 0;
  const unspaced = blocks.reduce((n, b) => n + (b.type === 'table' || b.type === 'code' || b.type === 'img' ? 0 : (b.text.match(NO_SPACES) || []).length), 0);
  const minutes = unspaced > chars / 3 ? unspaced / 500 : words / 230;
  return Math.max(1, Math.round(minutes));
};
