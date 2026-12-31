// What a model reads about a page: its text, or why there is none and what to do instead.

import type { ArticleBlock, OpenCoverage, ReadArticleResult } from '../../../../shared/article.js';
import { findOpenCoverage } from './openCoverage.js';

/** A page's blocks as plain text with light Markdown. Pictures are left out. Pure. */
export const blocksAsText = (blocks: readonly ArticleBlock[]): string =>
  blocks
    .flatMap((b): string[] => {
      switch (b.type) {
        case 'h':
          return [`\n## ${b.text}`];
        case 'list':
          return b.items.map((item, i) => `${b.ordered ? `${i + 1}.` : '-'} ${item.text}`);
        case 'quote':
          return [`> ${b.text}${b.cite ? ` (${b.cite})` : ''}`];
        case 'img':
          return [];
        default:
          return [b.text];
      }
    })
    .join('\n');

const WHY: Record<string, string> = {
  subscribers: 'the publisher keeps this piece for its subscribers',
  account: 'the site asks for an account to read this piece',
  refused: 'the site does not let us read it',
  gone: 'the page no longer exists',
  unreachable: 'the site did not answer',
  unsafe: 'this is not a public web page',
  empty: 'the page has no text to read (it may be built by scripts, or be a video or an app)'
};

/** Reading a page and finding another both have to fit in one tool call. */
const COVERAGE_WAIT_MS = 8_000;

const within = <T>(work: Promise<T>, ms: number, otherwise: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<T>((done) => {
      timer = setTimeout(() => done(otherwise), ms);
    })
  ]).finally(() => clearTimeout(timer));
};

/** Why a page could not be read, with open pieces on the same story when there are any. */
export const cannotReadNote = async (url: string, data: ReadArticleResult, signal?: AbortSignal): Promise<string> => {
  const access = data.access ?? 'empty';
  const closed = access === 'subscribers' || access === 'account' || access === 'refused';
  const others: OpenCoverage[] =
    closed && !signal?.aborted
      ? await within(findOpenCoverage({ url: data.resolvedUrl ?? url, title: data.title, source: data.siteName, publishedAt: data.publishedAt, lang: data.lang }), COVERAGE_WAIT_MS, [])
      : [];
  const preview = closed && data.blocks.length ? `\nWhat the page shows everyone:\n${blocksAsText(data.blocks).slice(0, 1200)}` : '';
  const open = others.length
    ? `\nThe same story, open to read (open one with read_url, and name the outlet you used):\n${others
        .map((o) => `- ${o.title}${o.source ? ` (${o.source})` : ''}${o.differs ? `: ${o.differs}` : ''}\n  ${o.url}`)
        .join('\n')}`
    : '';
  return `Could not read ${url}: ${WHY[access]}. Do NOT fabricate its contents. Tell the user in one line that it couldn't be read and why, then ${others.length ? 'use one of the open pieces below' : 'try a different source or web_search'}.${preview}${open}`;
};
