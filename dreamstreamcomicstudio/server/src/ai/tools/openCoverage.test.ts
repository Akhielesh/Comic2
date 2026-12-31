// @vitest-environment node
// A page that cannot be read here: the kind of refusal, that nobody tries to get round it, and the
// same story from publishers that are open.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewsItem } from '../../../../apiTypes.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetProviderRest } from '../../lib/providerRest.js';
import { runWithAccount } from '../../lib/accountContext.js';
import { __resetGoogleNewsLinks, decodeGoogleNewsUrl } from './googleNews.js';
import { __resetNews } from './news.js';
import { __resetCoverage, findOpenCoverage, howItDiffers, matchPieces } from './openCoverage.js';
import { __resetArticles, readArticle, readArticleKept } from './readArticle.js';
import { __resetReadCache } from './readCache.js';
import { blocksAsText, cannotReadNote } from './readNotes.js';
import { __setNetForTests } from './safeNet.js';

const long = (seed: string) => `<p>${`${seed} `.repeat(Math.ceil(420 / seed.length))}</p>`;
const page = (title: string, seeds: string[], head = '') => `<html><head><title>${title}</title><meta property="og:title" content="${title}"><meta property="og:type" content="article">${head}</head><body><article>${seeds.map(long).join('')}</article></body></html>`;
const html = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } });

/** Public pages by address, and everything that was asked for. */
let pages: Record<string, () => Response | Promise<Response>>;
let asked: string[];
let feed: string;
let restore: () => void;

beforeEach(() => {
  __resetNews();
  __resetCoverage();
  __resetArticles();
  __resetReadCache();
  __resetProviderUsage();
  __resetProviderRest();
  __resetGoogleNewsLinks();
  pages = {};
  asked = [];
  feed = '<rss><channel></channel></rss>';
  restore = __setNetForTests({
    transport: async (url) => {
      asked.push(url);
      return pages[url]?.() ?? html('Not found', 404);
    },
    resolve: async () => [{ address: '93.184.216.34', family: 4 }]
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request) => {
      asked.push(String(input));
      if (String(input).startsWith('https://news.google.com/rss/search')) return new Response(feed);
      return new Response('no', { status: 503 });
    })
  );
});
afterEach(() => {
  restore();
  vi.unstubAllGlobals();
});

describe('why a page cannot be read', () => {
  it.each([
    [403, 'refused', true],
    [429, 'refused', true],
    [402, 'subscribers', undefined],
    [401, 'account', undefined],
    [451, 'refused', undefined],
    [404, 'gone', undefined],
    [410, 'gone', undefined],
    [500, 'unreachable', undefined]
  ])('%i reads "%s"; the whole site is left alone: %s', async (status, access, siteWide) => {
    pages['https://post.test/a'] = () => html('no', status);
    const out = await readArticle('https://post.test/a');
    expect(out).toMatchObject({ ok: false, reason: 'fetch_failed', access, blocks: [] });
    expect(out.siteWide).toBe(siteWide);
  });

  it('a refusal is not taken to anyone else, signed in or not', async () => {
    pages['https://post.test/a'] = () => html('no', 403);
    await runWithAccount('user-1', () => readArticle('https://post.test/a'));
    pages['https://post.test/b'] = () => html(`<html><head><meta property="article:content_tier" content="locked"></head><body><article>${long('Shown to all.')}</article></body></html>`);
    expect((await runWithAccount('user-1', () => readArticle('https://post.test/b'))).access).toBe('subscribers');
    expect(asked).toEqual(['https://post.test/a', 'https://post.test/b']);
  });

  it('a person who leaves says nothing about the site', async () => {
    const stop = new AbortController();
    pages['https://post.test/a'] = () => {
      stop.abort();
      throw new DOMException('aborted', 'AbortError');
    };
    expect((await readArticle('https://post.test/a', stop.signal)).siteWide).toBeUndefined();
  });

  it('an address with a key in it is never sent to the reader proxy', async () => {
    const thin = () => html('<html><body><p>Loading.</p></body></html>');
    pages['https://post.test/a?token=abc'] = thin;
    pages['https://post.test/plain'] = thin;
    await runWithAccount('user-1', () => readArticle('https://post.test/a?token=abc'));
    expect(asked.some((u) => u.includes('r.jina.ai'))).toBe(false);
    await runWithAccount('user-1', () => readArticle('https://post.test/plain'));
    expect(asked.some((u) => u.includes('r.jina.ai'))).toBe(true);
  });

  it('a page drawn by scripts is read from the lighter page the site links', async () => {
    pages['https://post.test/a'] = () => html('<html><head><title>Ferry</title><link rel="amphtml" href="https://post.test/amp/a"></head><body></body></html>');
    pages['https://post.test/amp/a'] = () => html(page('Ferry', ['The ferry sails.', 'It is full.']));
    const out = await readArticle('https://post.test/a');
    expect(out).toMatchObject({ ok: true, access: 'open', url: 'https://post.test/a' });
  });

  it('http addresses are read over https', async () => {
    pages['https://post.test/a'] = () => html(page('Ferry', ['The ferry sails.']));
    expect((await readArticle('http://post.test/a')).ok).toBe(true);
  });

  it('a page read once is not fetched again for ten minutes', async () => {
    pages['https://post.test/a'] = () => html(page('Ferry', ['The ferry sails.']));
    await readArticleKept('https://post.test/a');
    await runWithAccount('user-1', () => readArticleKept('https://post.test/a'));
    expect(asked).toHaveLength(1);
  });
});

const item = (title: string, domain: string, more: Partial<NewsItem> = {}): NewsItem => ({ title, url: `https://${domain}/story`, source: domain.split('.')[0], sourceDomain: domain, publishedAt: '2026-12-30T10:00:00.000Z', ...more });

describe('the same story elsewhere', () => {
  const ask = { url: 'https://ledger.test/x', title: 'Storm Vera shuts airports across the north', source: 'Ledger', publishedAt: '2026-12-30T08:00:00.000Z' };

  it('takes other outlets on this story only: open, this week, one each', () => {
    const out = matchPieces(ask, [
      item('Storm Vera: northern airports shut', 'wire.test'),
      item('Storm Vera: northern airports shut again', 'wire.test'),
      item('Storm Vera shuts airports across the north', 'ledger.test'),
      item('Storm Vera shuts airports in the north', 'wsj.com'),
      item('Storm Vera shuts airports in the north', 'old.test', { publishedAt: '2026-11-01T10:00:00.000Z' }),
      item('Ferry returns to the north quay', 'post.test'),
      item('Airports shut in the north as Vera lands', 'echo.test')
    ]);
    expect(out.map((i) => i.sourceDomain)).toEqual(expect.arrayContaining(['wire.test', 'echo.test']));
    expect(out).toHaveLength(2);
  });

  it('says how a piece differs, from what is in it', () => {
    const text = 'The runway closed at noon, said Marta Ruiz of the airport. Later, as Marta Ruiz explained, the trains from Oldport stopped, and Oldport was cut off.';
    expect(howItDiffers({ publishedAt: '2026-12-30T11:00:00Z', text }, { title: ask.title, publishedAt: ask.publishedAt }, [])).toBe('3 hours newer, also brings in Marta Ruiz and Oldport');
    expect(howItDiffers({ text: 'Short.' }, { title: ask.title }, [])).toBeUndefined();
  });

  const feedOf = (rows: [string, string, string][]) =>
    `<rss><channel>${rows.map(([t, d, u]) => `<item><title>${t} - ${d}</title><link>${u}</link><pubDate>Wed, 30 Dec 2026 10:00:00 GMT</pubDate><source url="https://${d}">${d}</source></item>`).join('')}</channel></rss>`;

  it('offers only what it could open, and remembers it', async () => {
    feed = feedOf([
      ['Storm Vera shuts northern airports', 'wire.test', 'https://wire.test/1'],
      ['Airports shut in the north as Storm Vera lands', 'echo.test', 'https://echo.test/1'],
      ['Storm Vera: airports across the north shut', 'closed.test', 'https://closed.test/1']
    ]);
    pages['https://wire.test/1'] = () => html(page('Storm Vera shuts northern airports', ['Flights were stopped at noon.', 'Trains still run.']));
    pages['https://echo.test/1'] = () => html(page('Airports shut as Vera lands', ['The wind reached the coast early.']));
    pages['https://closed.test/1'] = () => html('no', 403);
    const out = await findOpenCoverage(ask);
    expect(out.map((o) => o.source).sort()).toEqual(['echo.test', 'wire.test']);
    expect(out.every((o) => o.ready && o.readMinutes && o.dek)).toBe(true);
    const before = asked.length;
    await findOpenCoverage(ask);
    expect(asked).toHaveLength(before);
  });

  it('works from the address alone when the site showed us no headline', async () => {
    feed = feedOf([['Storm Vera shuts northern airports', 'wire.test', 'https://wire.test/1']]);
    pages['https://wire.test/1'] = () => html(page('Storm Vera shuts northern airports', ['Flights were stopped at noon.']));
    expect(await findOpenCoverage({ url: 'https://ledger.test/2026/storm-vera-shuts-airports-across-north' })).toHaveLength(1);
    expect(await findOpenCoverage({ url: 'https://ledger.test/48213' })).toEqual([]);
  });

  it('tells the model why, and which open piece to use', async () => {
    feed = feedOf([['Storm Vera shuts northern airports', 'wire.test', 'https://wire.test/1']]);
    pages['https://wire.test/1'] = () => html(page('Storm Vera shuts northern airports', ['Flights were stopped at noon.']));
    const note = await cannotReadNote(ask.url, { url: ask.url, host: 'ledger.test', title: ask.title, blocks: [], ok: false, access: 'subscribers' });
    expect(note).toContain('keeps this piece for its subscribers');
    expect(note).toContain('https://wire.test/1');
    expect(await cannotReadNote(ask.url, { url: ask.url, host: 'ledger.test', blocks: [], ok: false, access: 'gone' })).toContain('no longer exists');
  });
});

describe('a page’s text for a model', () => {
  it('keeps the shape and drops the pictures', () => {
    expect(
      blocksAsText([
        { type: 'h', text: 'Prices' },
        { type: 'list', ordered: true, text: 'a\nb', items: [{ text: 'a' }, { text: 'b' }] },
        { type: 'img', text: 'A ferry', src: 'https://x.test/a.jpg' },
        { type: 'quote', text: 'We sail.', cite: 'The captain' }
      ])
    ).toBe('\n## Prices\n1. a\n2. b\n> We sail. (The captain)');
  });
});

describe('news links', () => {
  const link = 'https://news.google.com/rss/articles/NotAnOldToken123';
  const envelope = `)]}'\n\n[["wrb.fr","Fbv4je","[\\"garturlres\\",\\"https://post.test/a\\"]"]]`;

  it('a link that failed once is asked for again later, and one that worked is kept', async () => {
    let up = false;
    const net = vi.fn(async (_input: unknown, init?: RequestInit) => {
      if (!up) throw new TypeError('fetch failed');
      return new Response(init?.method === 'POST' ? envelope : '<div data-n-a-sg="s" data-n-a-ts="1"></div>');
    });
    vi.stubGlobal('fetch', net);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-30T10:00:00Z') });
    expect(await decodeGoogleNewsUrl(link)).toBeNull();
    const first = net.mock.calls.length;
    up = true;
    expect(await decodeGoogleNewsUrl(link)).toBeNull(); // still within the short memory
    expect(net.mock.calls).toHaveLength(first);
    vi.setSystemTime(Date.parse('2026-12-30T10:03:00Z'));
    expect(await decodeGoogleNewsUrl(link)).toBe('https://post.test/a');
    const known = net.mock.calls.length;
    expect(await decodeGoogleNewsUrl(link)).toBe('https://post.test/a');
    expect(net.mock.calls).toHaveLength(known);
    vi.useRealTimers();
  });

  it('a person who left does not spoil the link for the next one', async () => {
    const stop = new AbortController();
    vi.stubGlobal('fetch', vi.fn(async () => {
      stop.abort();
      throw new DOMException('aborted', 'AbortError');
    }));
    expect(await decodeGoogleNewsUrl(link, stop.signal)).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async (_i: unknown, init?: RequestInit) => new Response(init?.method === 'POST' ? envelope : '<div data-n-a-sg="s" data-n-a-ts="1"></div>')));
    expect(await decodeGoogleNewsUrl(link)).toBe('https://post.test/a');
  });
});
