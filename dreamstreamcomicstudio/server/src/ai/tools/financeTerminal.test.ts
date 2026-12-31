// @vitest-environment node
// A market map drawn from tickers: every figure on it is read, and a tile is sized by market value or not at all.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HeatmapArtifact } from '../../../../apiTypes.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { FINANCE_TERMINAL_TOOLS } from './financeTerminal.js';
import { __resetQuotes } from './stocks.js';
import { __resetYahoo } from './yahoo.js';

vi.mock('./news.js', () => ({ fetchNews: async () => ({ items: [] }) }));

const NOW = Date.UTC(2026, 11, 29, 20, 0);
const heatmapTool = FINANCE_TERMINAL_TOOLS.find((t) => t.name === 'render_heatmap')!;
let asked: URL[] = [];
let answer: (url: URL) => Response | undefined = () => undefined;

beforeEach(() => {
  asked = [];
  answer = () => undefined;
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  for (const k of ['DATA_EGRESS_SECRET', 'ALPACA_API_KEY_ID', 'ALPACA_API_SECRET_KEY', 'FRED_API_KEY']) vi.stubEnv(k, '');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = new URL(String(input));
    asked.push(url);
    const out = answer(url);
    if (out) return out;
    throw new TypeError('fetch failed');
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  __resetProviderUsage();
  __resetYahoo();
  __resetQuotes();
});

const session = (url: URL): Response | undefined =>
  url.hostname === 'fc.yahoo.com' ? new Response('', { status: 404, headers: { 'set-cookie': 'A=1' } }) : url.pathname.endsWith('/getcrumb') ? new Response('crumb') : undefined;
const row = (symbol: string, change: number, cap?: number) => ({ symbol, longName: `${symbol} Inc`, regularMarketPrice: 100, regularMarketChangePercent: change, ...(cap ? { marketCap: cap } : {}), currency: 'USD', regularMarketTime: NOW / 1000 - 30 });
const rows = (list: ReturnType<typeof row>[]) => (url: URL) => session(url) ?? (url.pathname.endsWith('/v7/finance/quote') ? Response.json({ quoteResponse: { result: list } }) : undefined);

describe('a map from tickers', () => {
  it('reads all of them in one call, sizes them by market value and names what has no price', async () => {
    answer = rows([row('AAA', 1.5, 3e12), row('BBB', -2, 1e12)]);
    const out = await heatmapTool.execute({ groups: [{ name: 'One', symbols: ['AAA', 'NOPE'] }, { name: 'Two', symbols: ['BBB', 'AAA'], cells: [{ label: 'ZZZ', value: 99 }] }] });
    const data = out.artifacts?.[0].data as HeatmapArtifact;
    expect(data).toMatchObject({ sizedBy: 'market value', missing: ['NOPE'], stamp: { source: 'Yahoo Finance' }, groups: [{ name: 'One', cells: [{ label: 'AAA', name: 'AAA Inc', value: 1.5, weight: 3e12 }] }, { name: 'Two', cells: [{ label: 'BBB', value: -2 }] }] });
    expect(asked.filter((u) => u.pathname.endsWith('/v7/finance/quote'))).toHaveLength(1);
    expect(out.content).toContain('1 up, 1 down');
    expect(JSON.stringify(out)).not.toContain('ZZZ');
  });
  it('draws equal tiles when one market value is missing', async () => {
    answer = rows([row('AAA', 1.5, 3e12), row('BBB', -2)]);
    const data = (await heatmapTool.execute({ symbols: ['AAA', 'BBB'] })).artifacts?.[0].data as HeatmapArtifact;
    expect(data).not.toHaveProperty('sizedBy');
    expect(data.cells?.map((c) => c.weight)).toEqual([undefined, undefined]);
  });
  it('covers eleven sectors with one word, and shows nothing when nobody answers', async () => {
    expect(await heatmapTool.execute({ market: 'us' })).toMatchObject({ failure: 'provider' });
    answer = (url) => session(url) ?? (url.pathname.endsWith('/v7/finance/quote') ? Response.json({ quoteResponse: { result: (url.searchParams.get('symbols') ?? '').split(',').map((s) => row(s, 1, 1e11)) } }) : undefined);
    __resetYahoo();
    __resetProviderUsage();
    const data = (await heatmapTool.execute({ market: 'us' })).artifacts?.[0].data as HeatmapArtifact;
    expect(data.groups).toHaveLength(11);
    expect(data.groups?.flatMap((g) => g.cells)).toHaveLength(44);
  });
  it('still draws figures another tool brought', async () => {
    const data = (await heatmapTool.execute({ cells: [{ label: 'Team A', value: 12 }], unit: ' points' })).artifacts?.[0].data as HeatmapArtifact;
    expect(data).toMatchObject({ unit: 'points', cells: [{ label: 'Team A', value: 12 }] });
    expect(asked).toHaveLength(0);
  });
});
