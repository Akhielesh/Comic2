// @vitest-environment node
// A stock quote when Yahoo refuses this backend directly: every call retries through the edge relay
// with the relay key, and the fundamentals' session cookie crosses the relay in x-upstream-cookie,
// never as a cookie header.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getStockQuote } from './stocks.js';

vi.mock('./news.js', () => ({ fetchNews: async () => ({ items: [] }) }));

const RELAY = 'https://dreamstreamstudio.ai/egress/fetch?url=';

type Call = { url: string; target?: URL; headers: Headers };
let calls: Call[] = [];

const chart = {
  chart: {
    result: [
      {
        meta: { regularMarketPrice: 101, chartPreviousClose: 100, currency: 'USD' },
        timestamp: [1_767_000_000, 1_767_086_400],
        indicators: { quote: [{ open: [99, 100], high: [101, 102], low: [98, 99], close: [100, 101] }] }
      }
    ]
  }
};

beforeEach(() => {
  calls = [];
  delete process.env.DATA_EGRESS_URL;
  process.env.DATA_EGRESS_SECRET = 'relay-key';
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    if (!url.startsWith(RELAY)) {
      calls.push({ url, headers });
      throw new TypeError('fetch failed');
    }
    const target = new URL(decodeURIComponent(url.slice(RELAY.length)));
    calls.push({ url, target, headers });
    if (target.hostname === 'fc.yahoo.com') {
      return new Response('', { status: 404, headers: { 'x-upstream-cookie': 'A=1; B=2' } });
    }
    if (target.pathname.endsWith('/getcrumb')) return new Response('crumb-1', { headers: { 'content-type': 'text/plain' } });
    if (target.pathname.includes('/quoteSummary/')) {
      return Response.json({ quoteSummary: { result: [{ summaryDetail: { marketCap: { raw: 2_500_000 }, trailingPE: { raw: 21.5 } } }] } });
    }
    if (target.pathname.includes('/chart/')) return Response.json(chart);
    if (target.pathname.includes('/recommendationsbysymbol/')) return Response.json({ finance: { result: [{ recommendedSymbols: [] }] } });
    throw new Error(`unexpected relay target ${target.href}`);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.DATA_EGRESS_SECRET;
});

describe('stock quotes through the relay', () => {
  it('sends the relay key on every relay call and carries the Yahoo cookie in x-upstream-cookie', async () => {
    const quote = await getStockQuote('RELAYTEST');
    expect(quote.price).toBe(101);
    expect(quote.stats?.marketCap).toBe(2_500_000);
    expect(quote.stats?.peRatio).toBe(21.5);

    const relayed = calls.filter((c) => c.target);
    expect(relayed.length).toBeGreaterThan(0);
    for (const c of relayed) {
      expect(c.headers.get('x-egress-key'), c.target!.href).toBe('relay-key');
      expect(c.headers.get('cookie'), c.target!.href).toBeNull();
    }

    const crumb = relayed.find((c) => c.target!.pathname.endsWith('/getcrumb'));
    const summary = relayed.find((c) => c.target!.pathname.includes('/quoteSummary/'));
    expect(crumb?.headers.get('x-upstream-cookie')).toBe('A=1; B=2');
    expect(summary?.headers.get('x-upstream-cookie')).toBe('A=1; B=2');
    expect(summary?.target!.searchParams.get('crumb')).toBe('crumb-1');
  });
});
