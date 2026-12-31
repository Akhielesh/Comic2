// @vitest-environment node
// Where the news comes from when the first source does not answer: the backup, the last list we had,
// recent web results, or an honest "no". Every address is answered here; nothing goes out.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage, getProviderUsageSnapshot, providerForUrl } from '../../lib/providerUsage.js';
import { __resetProviderRest } from '../../lib/providerRest.js';
import { __resetGdeltQueue, gdeltQuery, parseGdelt } from './gdelt.js';
import { __resetNews, fetchNews, newsAsText, relatedFromDescription, webResultDate } from './news.js';
import { webSearch } from './search.js';

vi.mock('./search.js', () => ({ webSearch: vi.fn(async () => ({ results: [], provider: 'none', tried: [], status: 'empty' })) }));

const FEED = (titles: string[]) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>News</title>${titles
    .map(
      (t, i) =>
        `<item><title>${t} - Outlet ${i}</title><link>https://news.google.com/rss/articles/T${i}</link><pubDate>Wed, 30 Dec 2026 0${i}:00:00 GMT</pubDate><source url="https://outlet${i}.test">Outlet ${i}</source></item>`
    )
    .join('')}</channel></rss>`;
const GDELT_LIST = JSON.stringify({
  articles: [
    { url: 'https://daily.test/ferry', title: 'Night ferry returns to Harbourtown , says mayor', seendate: '20261230T120000Z', socialimage: 'https://daily.test/f.jpg', domain: 'daily.test', language: 'English', sourcecountry: 'United Kingdom' },
    { url: 'https://daily.test/ferry?x', title: 'Night ferry returns to Harbourtown , says mayor', seendate: '20261230T120000Z', domain: 'daily.test' },
    { url: 'https://www.wsj.com/a', title: 'Ferry owners see a market', seendate: '20261230T110000Z', socialimage: '', domain: 'wsj.com' }
  ]
});

type Answer = () => Response | Promise<Response>;
let google: Answer;
let gdelt: Answer;
const calls = { google: 0, gdelt: 0 };
const down: Answer = () => new Response('busy', { status: 503 });

beforeEach(() => {
  __resetNews();
  __resetGdeltQueue();
  __resetProviderUsage();
  __resetProviderRest();
  vi.mocked(webSearch).mockClear();
  calls.google = 0;
  calls.gdelt = 0;
  google = () => new Response(FEED(['Night ferry returns to Harbourtown', 'Tram budget passes']));
  gdelt = () => new Response(GDELT_LIST);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith('https://news.google.com/')) {
        calls.google += 1;
        return google();
      }
      if (url.startsWith('https://api.gdeltproject.org/')) {
        calls.gdelt += 1;
        return gdelt();
      }
      throw new Error(`unexpected request: ${url}`);
    })
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the first source', () => {
  it('answers with its name and the time, and is metered under its own budget', async () => {
    const out = await fetchNews({ query: 'ferry' });
    expect(out.items.map((i) => i.title)).toEqual(['Night ferry returns to Harbourtown', 'Tram budget passes']);
    expect(out.credit?.label).toBe('Google News');
    expect(Date.parse(out.asOf ?? '')).toBeGreaterThan(0);
    expect(getProviderUsageSnapshot().find((r) => r.provider === 'google-news')?.todayCalls).toBe(1);
    expect(providerForUrl('https://api.gdeltproject.org/api/v2/doc/doc')).toBe('gdelt');
  });

  it('is asked once in ten minutes for the same question, whoever asks and however many they want', async () => {
    await Promise.all([fetchNews({ query: 'Acme stock' }), fetchNews({ query: ' acme  STOCK ' }, undefined, 1)]);
    expect((await fetchNews({ query: 'acme stock' }, undefined, 1)).items).toHaveLength(1);
    expect(calls.google).toBe(1);
    await fetchNews({ query: 'acme stock', region: 'GB' });
    expect(calls.google).toBe(2);
  });
});

describe('when it does not answer', () => {
  it('the backup answers, with its own credit', async () => {
    google = down;
    const out = await fetchNews({ query: 'Harbourtown ferry' });
    expect(calls).toEqual({ google: 1, gdelt: 1 });
    expect(out.credit).toEqual({ label: 'GDELT Project', url: 'https://www.gdeltproject.org/' });
    expect(out.items[0]).toMatchObject({ title: 'Night ferry returns to Harbourtown, says mayor', sourceDomain: 'daily.test', publishedAt: '2026-12-30T12:00:00.000Z', image: 'https://daily.test/f.jpg' });
    expect(out.items.find((i) => i.sourceDomain === 'wsj.com')).toMatchObject({ paywall: true });
    expect(newsAsText(out, 'ferry')).toContain('GDELT Project');
  });

  it('a page that is not a feed counts as no answer', async () => {
    google = () => new Response('<!doctype html><title>Before you continue</title>');
    expect((await fetchNews({ topic: 'world' })).credit?.label).toBe('GDELT Project');
  });

  it('the backup is asked once more, five seconds later, when it says it is busy', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    google = down;
    let n = 0;
    gdelt = () => (n++ ? new Response(GDELT_LIST) : new Response('Please limit requests to one every 5 seconds', { status: 200 }));
    const out = fetchNews({ query: 'Harbourtown ferry' });
    await vi.advanceTimersByTimeAsync(4_900);
    expect(calls.gdelt).toBe(1);
    await vi.advanceTimersByTimeAsync(600);
    expect((await out).items).toHaveLength(2);
    expect(calls.gdelt).toBe(2);
  });

  it('two questions at once wait their turn at the backup', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    google = down;
    const both = Promise.all([fetchNews({ query: 'Harbourtown ferry' }), fetchNews({ query: 'tram budget' })]);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(calls.gdelt).toBe(1);
    await vi.advanceTimersByTimeAsync(1_500);
    await both;
    expect(calls.gdelt).toBe(2);
  });

  it('both down with an earlier list: that list, marked with its time', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: Date.parse('2026-12-30T14:05:00Z') });
    await fetchNews({ query: 'ferry' });
    vi.setSystemTime(Date.parse('2026-12-30T15:00:00Z'));
    google = down;
    gdelt = () => new Response('not a list');
    const out = await fetchNews({ query: 'ferry' });
    expect(out).toMatchObject({ stale: true, asOf: '2026-12-30T14:05:00.000Z', credit: { label: 'Google News' } });
    expect(newsAsText(out, 'ferry')).toContain('did not answer now: this is the list from 2026-12-30 14:05 UTC');
    // The sources are left alone for a minute, then asked again.
    const asked = calls.google;
    await fetchNews({ query: 'ferry' });
    expect(calls.google).toBe(asked);
    google = () => new Response(FEED(['Fresh again']));
    vi.setSystemTime(Date.parse('2026-12-30T15:05:00Z'));
    expect((await fetchNews({ query: 'ferry' })).stale).toBeUndefined();
  });

  it('both down with nothing kept: an honest failure, and no web search unless the person asked for news', async () => {
    google = down;
    gdelt = down;
    await expect(fetchNews({ query: 'ferry' })).rejects.toThrow('The news sources did not answer');
    expect(webSearch).not.toHaveBeenCalled();
  });

  it('for a person’s own question, web results that say they are from this week', async () => {
    google = down;
    gdelt = down;
    const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10).replace(/-/g, '/');
    vi.mocked(webSearch).mockResolvedValueOnce({
      provider: 'x',
      tried: ['x'],
      status: 'ok',
      results: [
        { title: 'Ferry sails again', url: `https://port.test/${day(1)}/ferry`, snippet: 'The ferry sails.' },
        { title: 'Ferry history', url: 'https://port.test/history', snippet: 'Since 1920.' },
        { title: 'Old ferry news', url: `https://port.test/${day(40)}/ferry`, snippet: 'Last month.' }
      ]
    });
    const out = await fetchNews({ query: 'ferry' }, undefined, 12, { web: true });
    expect(out.items.map((i) => i.title)).toEqual(['Ferry sails again']);
    expect(out.credit).toEqual({ label: 'Web search' });
  });

  it('a stock card stops waiting early, and the list is there for the next one', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    let answer: (r: Response) => void = () => undefined;
    google = () => new Promise((done) => (answer = done));
    const card = fetchNews({ query: 'acme stock' }, undefined, 3, { maxWaitMs: 2_000 }).catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(2_100);
    expect(await card).toBe('The news sources did not answer');
    answer(new Response(FEED(['Acme opens a plant'])));
    await vi.advanceTimersByTimeAsync(10);
    expect((await fetchNews({ query: 'acme stock' }, undefined, 3)).items).toHaveLength(1);
    expect(calls.google).toBe(1);
  });

  it('a person who leaves gets their cancel back, never an old list', async () => {
    await fetchNews({ query: 'ferry' });
    const stop = new AbortController();
    stop.abort();
    await expect(fetchNews({ query: 'ferry' }, stop.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('the backup’s words and answers', () => {
  it('drops what its search does not take', () => {
    expect(gdeltQuery({ query: 'AI chips when:1d site:x.test' })).toBe('chips sourcelang:english');
    expect(gdeltQuery({ query: 'Acme Robotics OR Borealis', lang: 'fr' })).toBe('("Acme Robotics" OR Borealis) sourcelang:french');
    expect(gdeltQuery({ query: 'AI' })).toBeNull();
    expect(gdeltQuery({ section: 'BUSINESS', region: 'GB' })).toContain('sourcecountry:unitedkingdom');
  });

  it('refuses an answer that is not a list, and reads one with stray control characters', () => {
    expect(() => parseGdelt('Your query was too short')).toThrow();
    expect(parseGdelt(`{"articles":[{"url":"http://daily.test/x","title":"One\u0007 thing | Daily","domain":"daily.test"}]}`)).toEqual([{ title: 'One thing', url: 'https://daily.test/x', source: 'daily.test', sourceDomain: 'daily.test' }]);
  });
});

describe('the small readers', () => {
  it('takes the other outlets out of a headline’s description', () => {
    const li = (t: string, s: string, u: string) => `&lt;li&gt;&lt;a href="${u}" target="_blank"&gt;${t}&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font color="#6f6f6f"&gt;${s}&lt;/font&gt;&lt;/li&gt;`;
    const out = relatedFromDescription(`&lt;ol&gt;${li('Ferry is back', 'Post', 'https://news.google.com/rss/articles/A')}${li('The boat returns', 'Financial Times', 'https://news.google.com/rss/articles/B')}&lt;/ol&gt;`, 'https://news.google.com/rss/articles/A');
    expect(out).toEqual([{ title: 'The boat returns', url: 'https://news.google.com/rss/articles/B', source: 'Financial Times', sourceDomain: 'ft.com', paywall: true }]);
  });

  it('reads a date from an address or the first words, and only from there', () => {
    const now = Date.parse('2026-12-30T12:00:00Z');
    expect(webResultDate({ url: 'https://x.test/2026/12/29/a' }, now)).toBe('2026-12-29T00:00:00.000Z');
    expect(webResultDate({ url: 'https://x.test/a', snippet: '3 hours ago · The ferry' }, now)).toBe('2026-12-30T09:00:00.000Z');
    expect(webResultDate({ url: 'https://x.test/a', snippet: 'Dec 28, 2026 — The ferry' }, now)).toBe('2026-12-28T00:00:00.000Z');
    expect(webResultDate({ url: 'https://x.test/a', snippet: 'The ferry of 2026' }, now)).toBeUndefined();
  });
});
