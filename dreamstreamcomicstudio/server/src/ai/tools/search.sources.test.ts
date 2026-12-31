// @vitest-environment node
//
// Which sources a search asks, in which order, and what it says when they do not answer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetWebSearch, searchOrder, webSearch } from './search.js';
import { searchNeed } from './searchRank.js';
import { __resetProviderUsage, assertProviderBudget, getProviderUsageSnapshot } from '../../lib/providerUsage.js';

type Answer = Response | 'hang' | Error;
type Route = (url: URL, init: RequestInit) => Answer;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const nothing = () => new Response('blocked', { status: 403 });
const ENGINES: Record<string, string> = {
  'api.tavily.com': 'tavily',
  'api.search.brave.com': 'brave',
  'api.exa.ai': 'exa',
  'google.serper.dev': 'serper',
  'html.duckduckgo.com': 'ddg',
  'lite.duckduckgo.com': 'ddg-lite',
  'api.duckduckgo.com': 'ddg-facts',
  'www.bing.com': 'bing',
  'en.wikipedia.org': 'wikipedia',
  'search.example.org': 'own'
};
/** A fake network: each named source answers as given, the rest refuse. Returns what was asked, in order. */
const net = (routes: Partial<Record<string, Route>>) => {
  const asked: { name: string; url: URL; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const name = ENGINES[url.hostname] ?? 'public';
    asked.push({ name, url, init });
    const answer = routes[name]?.(url, init) ?? nothing();
    if (answer === 'hang') return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    if (answer instanceof Error) throw answer;
    return answer;
  }));
  return { names: () => asked.map((a) => a.name), of: (name: string) => asked.find((a) => a.name === name)! };
};

const tavily = (n: number, from = 1): Route => () =>
  json({ results: Array.from({ length: n }, (_, i) => ({ title: `T${i + from}`, url: `https://t${i + from}.example/`, content: `Text ${i + from}`, published_date: 'Tue, 01 Dec 2026 08:00:00 GMT' })) });
const ddgPage = (n: number): Route => () =>
  new Response(Array.from({ length: n }, (_, i) => `<a class="result__a" href="https://d${i + 1}.example/">D${i + 1}</a><a class="result__snippet" href="#">Found ${i + 1}</a>`).join('') || '<div class="no-results">No results.</div>');
const wiki: Route = () => json({ query: { search: [{ title: 'Tide', snippet: 'The rise and <b>fall</b> of the sea' }, { title: 'Moon', snippet: 'x' }, { title: 'Sea', snippet: 'y' }] } });

beforeEach(() => {
  __resetWebSearch();
  __resetProviderUsage();
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-10T12:00:00Z') });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const spend = (url: string, calls: number) => {
  for (let i = 0; i < calls; i += 1) assertProviderBudget(url, Date.now() - 3_600_000 + i * 10_000);
};
const TAVILY = 'https://api.tavily.com/search';

describe('the order', () => {
  const keys = () => {
    for (const k of ['TAVILY_API_KEY', 'BRAVE_API_KEY', 'EXA_API_KEY', 'SERPER_API_KEY']) vi.stubEnv(k, 'k');
  };

  it('without a key: the free pages, then the encyclopedia', () => {
    expect(searchOrder(searchNeed('hiking boots wide feet'), false)).toEqual(['duckduckgo', 'bing', 'searxng-public', 'wikipedia', 'duckduckgo-facts']);
  });

  it('our own instance comes first, whatever is asked', () => {
    keys();
    vi.stubEnv('SEARXNG_URL', 'https://search.example.org');
    for (const q of ['what is osmosis', 'ferry prices today', 'hiking boots']) expect(searchOrder(searchNeed(q), false)[0]).toBe('searxng');
  });

  it('a question about now and a research run ask the APIs first; a settled subject asks them last', () => {
    keys();
    const apis = ['tavily', 'brave', 'exa', 'serper'];
    expect(searchOrder(searchNeed('ferry prices today'), false).slice(0, 4)).toEqual(apis);
    expect(searchOrder(searchNeed('what is osmosis'), true).slice(0, 4)).toEqual(apis);
    expect(searchOrder(searchNeed('hiking boots'), true).slice(0, 4)).toEqual(apis);
    expect(searchOrder(searchNeed('what is osmosis'), false).slice(0, 2)).toEqual(['duckduckgo', 'bing']);
  });

  it('an API near the end of its day is kept for the questions that need it', () => {
    vi.stubEnv('TAVILY_API_KEY', 'k');
    expect(searchOrder(searchNeed('hiking boots'), false)[0]).toBe('tavily');
    spend(TAVILY, 21);
    expect(searchOrder(searchNeed('hiking boots'), false).slice(0, 3)).toEqual(['duckduckgo', 'bing', 'tavily']);
    expect(searchOrder(searchNeed('ferry prices today'), false)[0]).toBe('tavily');
    spend(TAVILY, 9);
    expect(searchOrder(searchNeed('ferry prices today'), false)).not.toContain('tavily');
  });

  it('nothing calls Google’s web search API, which closes on 2027-01-01', async () => {
    vi.stubEnv('GOOGLE_CSE_KEY', 'k');
    vi.stubEnv('GOOGLE_CSE_CX', 'c');
    const { names } = net({});
    await webSearch('ferry prices today');
    expect(names().length).toBeGreaterThan(3);
    expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('googleapis'))).toBe(false);
  });
});

describe('what a search returns', () => {
  it('a good first answer costs one call, keeps the dates, and the same question again costs none', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'secret-key');
    const { names, of } = net({ tavily: tavily(5) });
    const out = await webSearch('ferry prices today');
    expect(out).toMatchObject({ status: 'ok', provider: 'tavily', tried: ['tavily'] });
    expect(out.results[0]).toEqual({ title: 'T1', url: 'https://t1.example/', snippet: 'Text 1', date: '2026-12-01' });
    await webSearch('  Ferry   prices today ');
    expect(names()).toEqual(['tavily']);
    // The key travels in the header it belongs in, never in the body.
    expect(new Headers(of('tavily').init.headers).get('authorization')).toBe('Bearer secret-key');
    expect(String(of('tavily').init.body)).not.toContain('secret-key');
  });

  it('keeps a settled answer for hours and one about now for minutes', async () => {
    const { names } = net({ ddg: ddgPage(4), 'ddg-facts': () => json({}) });
    await webSearch('hiking boots');
    await webSearch('boots prices today');
    vi.setSystemTime(Date.now() + 10 * 60_000);
    await webSearch('hiking boots');
    expect(names().filter((n) => n === 'ddg')).toHaveLength(2);
    await webSearch('boots prices today');
    expect(names().filter((n) => n === 'ddg')).toHaveLength(3);
  });

  it('a thin first answer is filled from the next source', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'k');
    const { names } = net({ tavily: tavily(1), ddg: ddgPage(4) });
    const out = await webSearch('hiking boots');
    expect(names()).toEqual(['tavily', 'ddg']);
    expect(out.provider).toBe('tavily+duckduckgo');
    expect(out.results.map((r) => r.url)).toEqual(expect.arrayContaining(['https://t1.example/', 'https://d1.example/']));
  });

  it('a window goes to the sources that take one, and older pages are left out', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'k');
    vi.stubEnv('BRAVE_API_KEY', 'k');
    const { of } = net({
      tavily: () => json({ results: [{ title: 'Old', url: 'https://old.example/', content: 'x', published_date: '2026-01-02' }] }),
      brave: () => json({ web: { results: [1, 2, 3].map((n) => ({ title: `B${n}`, url: `https://b${n}.example/`, description: 'x', page_age: '2026-12-09T00:00:00' })) } })
    });
    const out = await webSearch('harbour works', undefined, 6, { recency: 'week' });
    expect(JSON.parse(String(of('tavily').init.body))).toMatchObject({ time_range: 'week' });
    expect(of('brave').url.searchParams.get('freshness')).toBe('pw');
    expect(out.results.map((r) => r.title)).toEqual(['B1', 'B2', 'B3']);
  });

  it('a very long question is cut to what the sources accept', async () => {
    vi.stubEnv('BRAVE_API_KEY', 'k');
    const { of } = net({ brave: () => json({ web: { results: [1, 2, 3].map((n) => ({ title: 'B', url: `https://b${n}.example/` })) } }) });
    await webSearch('ferry '.repeat(120));
    const q = of('brave').url.searchParams.get('q')!;
    expect(q.length).toBeLessThanOrEqual(400);
    expect(q.split(' ').length).toBeLessThanOrEqual(50);
  });

  it('reads the real address behind a Bing link', async () => {
    const real = Buffer.from('https://real.example/page').toString('base64url');
    net({ bing: () => new Response(`<ol id="b_results">${[1, 2, 3].map((n) => `<li class="b_algo"><h2 class=""><a target="_blank" href="https://www.bing.com/ck/a?!&amp;&amp;p=1&amp;u=a1${n === 1 ? real : Buffer.from(`https://r${n}.example/`).toString('base64url')}&amp;ntb=1">P${n}</a></h2><p>Dec 5, 2026 · Text</p></li>`).join('')}</ol>`) });
    const out = await webSearch('hiking boots');
    expect(out.results[0]).toEqual({ title: 'P1', url: 'https://real.example/page', snippet: 'Text', date: '2026-12-05' });
  });
});

describe('when sources do not answer', () => {
  it('a refusal page is not "nothing found"', async () => {
    net({ ddg: () => new Response('<div class="anomaly-modal__title">Unfortunately, bots use DuckDuckGo too.</div>', { status: 202 }) });
    const out = await webSearch('hiking boots');
    expect(out.status).toBe('error');
    expect(out.missed?.find((m) => m.source === 'duckduckgo')).toBeDefined();
  });

  it('an encyclopedia that answers with nothing does not turn an outage into "nothing found"', async () => {
    net({ wikipedia: () => json({ query: { search: [] } }), 'ddg-facts': () => json({}) });
    expect(await webSearch('ferry strike today')).toMatchObject({ status: 'error', results: [] });
  });

  it('a web search that ran and found nothing is "nothing found"', async () => {
    net({ ddg: ddgPage(0), wikipedia: () => json({ query: { search: [] } }) });
    expect(await webSearch('zzkq vrrt')).toMatchObject({ status: 'empty', results: [] });
  });

  it('only the encyclopedia answered: its pages come marked, and are not kept', async () => {
    const { names } = net({ wikipedia: wiki });
    const out = await webSearch('tide tables today');
    expect(out).toMatchObject({ status: 'ok', referenceOnly: true, provider: 'wikipedia' });
    expect(out.results[0]).toMatchObject({ url: 'https://en.wikipedia.org/wiki/Tide', snippet: 'The rise and fall of the sea' });
    const before = names().length;
    await webSearch('tide tables today');
    expect(names().length).toBeGreaterThan(before);
  });

  it('for a settled subject an encyclopedia page beside one web page is a full answer', async () => {
    const { names } = net({ wikipedia: wiki, ddg: ddgPage(1) });
    const out = await webSearch('what is a tide');
    expect(out.referenceOnly).toBeUndefined();
    expect(out.results.map((r) => r.title)).toEqual(expect.arrayContaining(['Tide', 'D1']));
    expect(names().sort()).toEqual(['ddg', 'wikipedia']);
  });

  it('the last good answer stands in, with the time it was found', async () => {
    net({ ddg: ddgPage(4) });
    await webSearch('ferry times today');
    vi.setSystemTime(Date.now() + 30 * 60_000);
    net({});
    const out = await webSearch('ferry times today');
    expect(out).toMatchObject({ status: 'ok', stale: true, asOf: '2026-12-10T12:00:00.000Z' });
    expect(out.results).toHaveLength(4);
    vi.setSystemTime(Date.now() + 8 * 3_600_000);
    expect(await webSearch('ferry times today')).toMatchObject({ status: 'error' });
  });

  it('a spent allowance is named as one, and costs no call', async () => {
    vi.stubEnv('SERPER_API_KEY', 'k');
    vi.stubEnv('PROVIDER_BUDGETS', JSON.stringify({ serper: { perDay: 0 } }));
    __resetProviderUsage();
    const { names } = net({});
    const out = await webSearch('ferry times today');
    expect(out.tried).toContain('serper(budget)');
    expect(names()).not.toContain('serper');
  });

  it("a person's own stop ends the search and counts against nobody", async () => {
    net({ ddg: () => 'hang' });
    const stop = new AbortController();
    const done = webSearch('hiking boots', stop.signal);
    await new Promise((r) => setImmediate(r));
    stop.abort();
    expect(await done).toMatchObject({ results: [] });
    await new Promise((r) => setImmediate(r));
    expect(getProviderUsageSnapshot().find((r) => r.provider === 'duckduckgo')).toMatchObject({ todayCalls: 1, todayErrors: 0 });
  });
});
