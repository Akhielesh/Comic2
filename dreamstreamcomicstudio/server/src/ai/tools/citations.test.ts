// @vitest-environment node
// What the reading tools hand on about a source: the words they found, copied, so a link in the answer can show them
// without another request. The page a tool read stays on the server (`text`); settleCitations takes the passage.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const webSearch = vi.hoisted(() => vi.fn());
const fetchNews = vi.hoisted(() => vi.fn());
const readArticle = vi.hoisted(() => vi.fn());
vi.mock('./search.js', () => ({ webSearch }));
vi.mock('./news.js', async (orig) => ({ ...(await orig<typeof import('./news.js')>()), fetchNews }));
vi.mock('./readArticle.js', async (orig) => ({ ...(await orig<typeof import('./readArticle.js')>()), readArticle }));

import { resolveTools } from './registry.js';
import { __resetReadCache } from './readCache.js';
import { dedupeCitations } from '../chat.js';
import { SNIPPET_MAX } from '../../../../shared/citations.js';

const tool = (name: string) => resolveTools([name], {})[0];

beforeEach(() => {
  webSearch.mockReset();
  fetchNews.mockReset();
  readArticle.mockReset();
  __resetReadCache();
});

describe('web_search', () => {
  it('sends the words of each result with its link, and numbers each page once', async () => {
    webSearch.mockResolvedValue({
      status: 'ok', provider: 'searxng', tried: ['searxng'],
      results: [
        { title: 'Trains', url: 'https://www.perurail.com/trains/', snippet: 'The first train leaves\n at 05:05.' },
        { title: 'Trains again', url: 'http://perurail.com/trains?utm_source=x', snippet: 'Same page.' },
        { title: 'Long', url: 'https://a.example/long', snippet: 'word '.repeat(300) },
        { title: 'Bare', url: 'https://a.example/bare', snippet: '' }
      ]
    });
    const out = await tool('web_search').execute({ query: 'trains' });
    expect(out.citations).toEqual([
      { url: 'https://www.perurail.com/trains/', title: 'Trains', n: 1, snippet: 'The first train leaves at 05:05.', readAt: expect.any(String) },
      { url: 'https://a.example/long', title: 'Long', n: 2, snippet: expect.any(String), readAt: expect.any(String) },
      { url: 'https://a.example/bare', title: 'Bare', n: 3 }
    ]);
    expect(out.citations![1].snippet!.length).toBeLessThanOrEqual(SNIPPET_MAX);
    // [2] in the answer is the second source the person sees.
    expect(out.content).toContain('[2] Long');
    expect(out.content).toContain('(3 results via searxng)');
  });
});

describe('get_news', () => {
  it('names the outlet behind the news redirect, and when it was published', async () => {
    fetchNews.mockResolvedValue({
      query: 'peru',
      items: [
        { title: 'Trail reopens', url: 'https://news.google.com/rss/articles/abc', source: 'Andina', sourceDomain: 'andina.pe', publishedAt: '2026-12-01T08:00:00.000Z', snippet: 'The trail reopens on Monday.' },
        { title: 'No words', url: 'https://news.google.com/rss/articles/def', source: 'El Comercio' }
      ]
    });
    const out = await tool('get_news').execute({ query: 'peru' });
    expect(out.citations).toEqual([
      { url: 'https://news.google.com/rss/articles/abc', title: 'Trail reopens', site: 'andina.pe', publishedAt: '2026-12-01T08:00:00.000Z', snippet: 'The trail reopens on Monday.', readAt: expect.any(String) },
      { url: 'https://news.google.com/rss/articles/def', title: 'No words', site: 'El Comercio' }
    ]);
  });
});

describe('read_url', () => {
  const PAGE = {
    url: 'https://a.example/tickets', host: 'a.example', title: 'Tickets', byline: 'Rosa', ok: true,
    blocks: [
      { type: 'p', text: 'Welcome to the official page for visitors of the ruins.' },
      { type: 'h', text: 'Prices' },
      { type: 'p', text: 'Circuit 2 costs 152 soles for adults. Children pay 70 soles.' }
    ]
  };

  it('the answer shows the passage it used, the first time and from the cache', async () => {
    readArticle.mockResolvedValue(PAGE);
    for (const turn of ['read', 'cached']) {
      const out = await tool('read_url').execute({ url: PAGE.url });
      expect(out.citations![0], turn).toMatchObject({ url: PAGE.url, title: 'Tickets', text: expect.stringContaining('152 soles') });
      const [shown] = dedupeCitations(out.citations!, `Adults pay [152 soles for circuit 2](${PAGE.url}).`);
      expect(shown.snippet, turn).toBe('Circuit 2 costs 152 soles for adults. Children pay 70 soles.');
      expect(shown, turn).not.toHaveProperty('text');
    }
    expect(readArticle).toHaveBeenCalledTimes(1);
  });
});
