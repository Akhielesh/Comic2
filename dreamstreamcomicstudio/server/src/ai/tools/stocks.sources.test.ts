// @vitest-environment node
// Where a price comes from when the first source is slow, busy or refuses, and what the answer says about it: the time
// and the source are always there, a change that is not known is absent, and with no source there is no figure at all.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetCoins } from './coins.js';
import { __resetFred } from './fred.js';
import { __resetFxCache } from './fx.js';
import { __resetFilings } from './filings.js';
import { QuoteUnavailableError, __resetQuotes, getLightQuotes, getStockQuote, marketFor, quoteUnavailable } from './stocks.js';
import { toolDeadlineMs } from './toolDeadline.js';
import { FINANCE_TERMINAL_TOOLS } from './financeTerminal.js';
import type { FinanceTerminalArtifact } from '../../../../apiTypes.js';
import { __resetYahoo } from './yahoo.js';

vi.mock('./news.js', () => ({ fetchNews: async () => ({ items: [] }) }));

const NOW = Date.UTC(2026, 11, 29, 20, 0);
const secs = (y: number, m: number, d: number, h = 20) => Date.UTC(y, m - 1, d, h) / 1000;
const NY = 'America/New_York';
const HOURS = { currentTradingPeriod: { pre: { start: secs(2026, 12, 29, 9), end: secs(2026, 12, 29, 14) }, regular: { start: secs(2026, 12, 29, 14), end: secs(2026, 12, 29, 21) }, post: { start: secs(2026, 12, 29, 21), end: secs(2026, 12, 30, 1) } } };

const chart = (meta: Record<string, unknown>, bars: [number, number][]) => ({
  chart: { result: [{ meta: { currency: 'USD', exchangeTimezoneName: NY, ...meta }, timestamp: bars.map(([t]) => t), indicators: { quote: [{ open: bars.map(([, c]) => c), high: bars.map(([, c]) => c + 1), low: bars.map(([, c]) => c - 1), close: bars.map(([, c]) => c) }] } }] }
});
const DAYS: [number, number][] = [[secs(2021, 12, 29), 40], [secs(2026, 12, 24), 98], [secs(2026, 12, 28), 100], [secs(2026, 12, 29), 103]];
const live = { regularMarketPrice: 103, regularMarketTime: NOW / 1000 - 30, ...HOURS };

type Answer = (url: URL) => Response | Promise<Response> | undefined;
let asked: URL[] = [];
let answer: Answer = () => undefined;
const chartsOf = (one: (symbol: string) => boolean) => asked.filter((u) => u.hostname.endsWith('yahoo.com') && u.pathname.includes('/chart/') && one(decodeURIComponent(u.pathname.split('/').at(-1) ?? ''))).length;
/** The symbol's own windows. The index beside it is read once for everybody and counted on its own. */
const yahooAsked = () => chartsOf((symbol) => symbol !== '^GSPC');

beforeEach(() => {
  asked = [];
  answer = () => undefined;
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  for (const k of ['DATA_EGRESS_SECRET', 'ALPACA_API_KEY_ID', 'ALPACA_API_SECRET_KEY', 'FRED_API_KEY']) vi.stubEnv(k, '');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = new URL(String(input));
    asked.push(url);
    const out = await answer(url);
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
  __resetCoins();
  __resetFred();
  __resetFxCache();
  __resetFilings();
});

/** Yahoo answering only these windows. */
const yahoo =
  (windows: Record<string, unknown>): Answer =>
  (url) => {
    const key = url.searchParams.get('range') ?? '';
    return url.pathname.includes('/chart/') && windows[key] ? Response.json(windows[key]) : undefined;
  };

describe('one quote from the first source', () => {
  it('names the source, the time and that it is live', async () => {
    answer = yahoo({ '1d': chart({ ...live, chartPreviousClose: 100 }, [[NOW / 1000 - 60, 103]]), '5y': chart(live, DAYS) });
    const q = await getStockQuote('TESTA');
    expect(q).toMatchObject({ price: 103, change: 3, changePercent: 3, marketState: 'open', stamp: { source: 'Yahoo Finance', timing: 'live', at: new Date(NOW - 30_000).toISOString() } });
    expect(q.stamp?.url).toBe('https://finance.yahoo.com/quote/TESTA');
  });

  it('measures the change from yesterday when the day window does not answer, not from five years ago', async () => {
    answer = yahoo({ '5y': chart({ ...live, chartPreviousClose: 39 }, DAYS) });
    const q = await getStockQuote('TESTB');
    expect(q.change).toBe(3);
    expect(q.changePercent).toBeCloseTo(3);
  });

  it('leaves the change out when nothing says what yesterday was', async () => {
    answer = yahoo({ max: chart({ ...live, chartPreviousClose: 5 }, [[secs(2026, 11, 1), 90], [secs(2026, 12, 1), 103]]) });
    const q = await getStockQuote('TESTC');
    expect(q.price).toBe(103);
    expect(q).not.toHaveProperty('change');
    expect(q).not.toHaveProperty('changePercent');
  });

  it('drops a missing close instead of drawing a zero', async () => {
    const body = chart(live, DAYS);
    (body.chart.result[0].indicators.quote[0].close as (number | null)[])[2] = null;
    answer = yahoo({ '5y': body });
    const q = await getStockQuote('TESTD');
    expect(Math.min(...(q.ranges?.['5Y'] ?? []).map((p) => p.close))).toBeGreaterThan(0);
    expect(q.change).toBe(5);
  });

  it('says how late it is, and that a closed market gives its last price', async () => {
    answer = yahoo({ '1d': chart({ ...live, regularMarketTime: NOW / 1000 - 15 * 60, chartPreviousClose: 100 }, [[NOW / 1000 - 900, 103]]) });
    expect((await getStockQuote('TESTE')).stamp).toMatchObject({ timing: 'delayed', delayMin: 15 });
    answer = yahoo({ '1d': chart({ ...live, regularMarketTime: secs(2026, 12, 28, 21), currentTradingPeriod: { regular: { start: secs(2026, 12, 28, 14), end: secs(2026, 12, 28, 21) } }, chartPreviousClose: 100 }, [[secs(2026, 12, 28, 21), 103]]) });
    expect(await getStockQuote('TESTF')).toMatchObject({ marketState: 'closed', asOf: '2026-12-28', stamp: { timing: 'close' } });
  });

  it('shows pence as pounds', async () => {
    answer = yahoo({ '1d': chart({ ...live, currency: 'GBp', regularMarketPrice: 7320, chartPreviousClose: 7200 }, [[NOW / 1000 - 60, 7320]]) });
    const q = await getStockQuote('TESTG.L');
    expect(q).toMatchObject({ price: 73.2, currency: 'GBP', previousClose: 72 });
    expect(q.changePercent).toBeCloseTo(1.667, 2);
  });
});

describe('what a move is measured against', () => {
  it('picks the index of the exchange, and none for a thing without a market', () => {
    expect(['AAPL', 'BRK.B', 'VOD.L', 'SAP.DE', '7203.T', 'ETH-USD', '^IXIC'].map((s) => marketFor(s)?.name)).toEqual(['S&P 500', 'S&P 500', 'FTSE 100', 'DAX', 'Nikkei 225', 'Bitcoin', 'S&P 500']);
    expect(['^GSPC', 'BTC-USD', 'GC=F', 'EURUSD=X', '^TNX', '^VIX', 'X.ZZ'].map((s) => marketFor(s))).toEqual([null, null, null, null, null, null, null]);
  });

  it('puts the market and the sector over the same ranges beside the quote', async () => {
    const line = (from: number, to: number) => [[secs(2025, 12, 31), from], [secs(2026, 12, 1), to - 1], [secs(2026, 12, 28), to], [secs(2026, 12, 29), to]] as [number, number][];
    const of: Record<string, [Record<string, unknown>, [number, number][]]> = {
      TESTM: [{ ...live, chartPreviousClose: 100 }, line(80, 103)],
      '^GSPC': [{ ...live, regularMarketPrice: 5050, chartPreviousClose: 5000 }, line(4000, 5050)],
      XLK: [{ ...live, regularMarketPrice: 198, chartPreviousClose: 200 }, line(180, 198)]
    };
    answer = (url) => {
      const symbol = decodeURIComponent(url.pathname.split('/').at(-1) ?? '');
      if (url.hostname === 'fc.yahoo.com') return new Response('', { status: 404, headers: { 'set-cookie': 'A=1' } });
      if (url.pathname.endsWith('/getcrumb')) return new Response('crumb');
      if (url.pathname.includes('/quoteSummary/')) {
        return Response.json({ quoteSummary: { result: [{
          assetProfile: { sector: 'Technology', industry: 'Software' },
          earningsHistory: { history: [{ quarter: { raw: secs(2026, 9, 30, 0) }, epsActual: { raw: 1.2 }, epsEstimate: { raw: 1.1 } }, { quarter: { raw: secs(2026, 6, 30, 0) }, epsActual: { raw: 0.9 }, epsEstimate: { raw: 1 } }] },
          calendarEvents: { earnings: { earningsDate: [{ raw: secs(2027, 1, 28) }, { raw: secs(2027, 2, 2) }] } }
        }] } });
      }
      if (url.pathname.endsWith('/company_tickers.json')) return Response.json({ 0: { cik_str: 7, ticker: 'TESTM', title: 'Test M' } });
      if (url.hostname === 'data.sec.gov') {
        return Response.json({ name: 'Test M', filings: { recent: { accessionNumber: ['0-1', '0-2', '0-3'], filingDate: ['2026-10-29', '2026-08-01', '2019-01-30'], form: ['8-K', '8-K', '8-K'], items: ['2.02,9.01', '5.02', '2.02'] } } });
      }
      const [meta, bars] = of[symbol] ?? [];
      if (!meta || !bars || !url.pathname.includes('/chart/')) return undefined;
      const body = chart(meta, bars) as { chart: { result: Record<string, unknown>[] } };
      if (url.searchParams.get('events')) body.chart.result[0].events = { dividends: { a: { amount: 0.25, date: secs(2026, 11, 10) } }, splits: { b: { date: secs(2026, 6, 10), numerator: 4, denominator: 1 } } };
      return Response.json(body);
    };
    const q = await getStockQuote('TESTM');
    expect(q.against?.map((a) => [a.kind, a.name, a.changePercent])).toEqual([['market', 'S&P 500', 1], ['sector', 'US technology shares', -1]]);
    expect(q.against?.[0].moves).toMatchObject({ '1D': 1, '1M': 0.02, '1Y': 26.25 });
    expect(q.against?.[0].ranges?.['1Y']?.at(-1)).toEqual({ date: '2026-12-29', close: 5050 });
    // A sector is a figure per range, never another line on the wire.
    expect(q.against?.[1]).not.toHaveProperty('ranges');
    // Only results told inside the chart's own five years stand on it.
    expect(q.events).toEqual([
      { date: '2026-06-10', kind: 'split', ratio: '4:1' },
      { date: '2026-10-29', kind: 'results', url: expect.stringContaining('sec.gov') },
      { date: '2026-11-10', kind: 'dividend', amount: 0.25 }
    ]);
    expect(q.results).toMatchObject({ quarters: [{ end: '2026-06-30', actual: 0.9, expected: 1 }, { end: '2026-09-30', actual: 1.2, expected: 1.1 }], next: { date: '2027-01-28', to: '2027-02-02', estimated: true } });
    expect(q).toMatchObject({ sector: 'Technology', industry: 'Software' });
  });
});

describe('the number of calls', () => {
  it('sends nothing for the same symbol again within the minute, on a card or on a strip', async () => {
    answer = yahoo({ '1d': chart({ ...live, chartPreviousClose: 100 }, [[NOW / 1000 - 60, 103]]), '5y': chart(live, DAYS), '5d': chart(live, DAYS), max: chart(live, DAYS) });
    await Promise.all([getStockQuote('TESTH'), getStockQuote('testh')]);
    expect(yahooAsked()).toBe(4);
    // The index beside it is read once, whoever asks for a share next.
    const index = chartsOf((symbol) => symbol === '^GSPC');
    await getStockQuote('TESTH2');
    expect(chartsOf((symbol) => symbol === '^GSPC')).toBe(index);
    asked = asked.filter((u) => !u.pathname.endsWith('TESTH2'));
    await getStockQuote('TESTH');
    const { quotes } = await getLightQuotes(['TESTH']);
    expect(quotes[0]).toMatchObject({ price: 103, change: 3 });
    expect(yahooAsked()).toBe(4);
  });

  it('reads a strip of seven once for two people at the same time', async () => {
    answer = yahoo({ '1d': chart({ ...live, chartPreviousClose: 100 }, [[NOW / 1000 - 60, 103]]), '1mo': chart(live, DAYS) });
    const strip = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const [a] = await Promise.all([getLightQuotes(strip), getLightQuotes(strip)]);
    expect(a.quotes.map((q) => q.symbol)).toEqual(strip);
    expect(a.quotes[0]).toMatchObject({ sparkRange: 'past month' });
    expect(yahooAsked()).toBe(14);
  });
});

describe('when the first source refuses', () => {
  it('asks the key-holding source for a US stock and says it is one exchange', async () => {
    vi.stubEnv('ALPACA_API_KEY_ID', 'id');
    vi.stubEnv('ALPACA_API_SECRET_KEY', 'secret');
    answer = (url) =>
      url.hostname === 'data.alpaca.markets'
        ? url.pathname.endsWith('/snapshot')
          ? Response.json({ latestTrade: { p: 55, t: new Date(NOW - 20_000).toISOString() }, prevDailyBar: { t: '2026-12-28T05:00:00Z', o: 1, h: 1, l: 1, c: 50, v: 1 } })
          : Response.json({ bars: [] })
        : undefined;
    expect(await getStockQuote('TESTI')).toMatchObject({ price: 55, change: 5, changePercent: 10, stamp: { source: 'Alpaca', timing: 'live', note: 'One exchange only (IEX)' } });
  });

  it('asks for a refused list in one call, not one per symbol', async () => {
    vi.stubEnv('ALPACA_API_KEY_ID', 'id');
    vi.stubEnv('ALPACA_API_SECRET_KEY', 'secret');
    const snap = (p: number) => ({ latestTrade: { p, t: new Date(NOW - 20_000).toISOString() }, prevDailyBar: { t: '2026-12-28T05:00:00Z', o: 1, h: 1, l: 1, c: 50, v: 1 } });
    answer = (url) => (url.hostname === 'data.alpaca.markets' ? Response.json({ TJA: snap(55), TJB: snap(60) }) : undefined);
    const { quotes, missing } = await getLightQuotes(['TJA', 'TJB', 'TJC']);
    expect(quotes.map((q) => [q.symbol, q.price])).toEqual([['TJA', 55], ['TJB', 60]]);
    expect(missing).toEqual(['TJC']);
    expect(asked.filter((u) => u.hostname === 'data.alpaca.markets')).toHaveLength(1);
  });

  it('never gives a kept price as the close: the next source is asked the morning after', async () => {
    vi.stubEnv('ALPACA_API_KEY_ID', 'id');
    vi.stubEnv('ALPACA_API_SECRET_KEY', 'secret');
    const all = { '1d': chart({ ...live, chartPreviousClose: 100 }, [[NOW / 1000 - 60, 103]]), '5d': chart(live, DAYS), '5y': chart(live, DAYS), max: chart(live, DAYS) };
    answer = yahoo(all);
    expect((await getStockQuote('KEPTA')).price).toBe(103);
    const later = Date.UTC(2026, 11, 30, 15, 30); // 10:30 in New York
    vi.setSystemTime(later);
    const bar = (day: string, c: number) => ({ t: `${day}T05:00:00Z`, o: c, h: c, l: c, c, v: 1 });
    answer = (url) =>
      url.hostname !== 'data.alpaca.markets'
        ? undefined
        : url.pathname.endsWith('/snapshot')
          ? Response.json({ latestTrade: { p: 88, t: new Date(later - 20_000).toISOString() }, dailyBar: bar('2026-12-30', 88), prevDailyBar: bar('2026-12-29', 101) })
          : url.pathname.endsWith('/snapshots')
            ? Response.json({ KEPTA: { latestTrade: { p: 88, t: new Date(later - 20_000).toISOString() }, dailyBar: bar('2026-12-30', 88), prevDailyBar: bar('2026-12-29', 101) } })
            : Response.json({ bars: [] });
    expect(await getStockQuote('KEPTA')).toMatchObject({ price: 88, change: -13, stamp: { source: 'Alpaca', timing: 'live' } });
    expect((await getLightQuotes(['KEPTA'])).quotes[0]).toMatchObject({ price: 88, stamp: { source: 'Alpaca' } });
  });

  it('with no other source, a kept price says that it is one', async () => {
    answer = yahoo({ '1d': chart({ ...live, chartPreviousClose: 100 }, [[NOW / 1000 - 60, 103]]), '5y': chart(live, DAYS) });
    await getStockQuote('KEPTB');
    vi.setSystemTime(NOW + 20 * 3_600_000);
    answer = () => undefined;
    const q = await getStockQuote('KEPTB');
    expect(q).toMatchObject({ price: 103, stamp: { timing: 'kept' } });
    expect(q.marketState).toBeUndefined();
  });

  it('a day read before the bell is read again after it, so its passing price is never yesterday’s close', async () => {
    answer = yahoo({ '1d': chart({ ...live, chartPreviousClose: 100 }, [[NOW / 1000 - 60, 103]]), '5y': chart(live, DAYS) });
    await getStockQuote('KEPTC');
    const next = Date.UTC(2026, 11, 30, 1, 0); // the evening after: 20:00 in New York
    vi.setSystemTime(next);
    const closed = { ...HOURS, regularMarketPrice: 90, regularMarketTime: secs(2026, 12, 29, 21) };
    answer = yahoo({ '1d': chart({ ...closed, chartPreviousClose: 100 }, [[secs(2026, 12, 29, 21), 90]]), '5y': chart(closed, [...DAYS.slice(0, -1), [secs(2026, 12, 29), 90]]) });
    const q = await getStockQuote('KEPTC');
    expect(q).toMatchObject({ price: 90, change: -10, stamp: { timing: 'close' } });
    expect(asked.filter((u) => u.searchParams.get('range') === '5y' && u.pathname.includes('KEPTC'))).toHaveLength(2);
  });

  it('measures a change from the price’s own day when the days were read before the market opened', async () => {
    const early = Date.UTC(2026, 11, 29, 13, 0);
    vi.setSystemTime(early);
    const before = { ...HOURS, regularMarketPrice: 100, regularMarketTime: secs(2026, 12, 28, 21) };
    answer = yahoo({ '5y': chart(before, DAYS.slice(0, -1)) });
    expect(await getStockQuote('KEPTD')).toMatchObject({ price: 100, change: 2 });
    vi.setSystemTime(NOW - 3 * 3_600_000);
    answer = yahoo({ '5d': chart({ ...live, regularMarketTime: NOW / 1000 - 3 * 3_600 - 30 }, DAYS) });
    expect(await getStockQuote('KEPTD')).toMatchObject({ price: 103, change: 3 });
  });

  it('before the market opens the backup measures from yesterday’s close, not the one before', async () => {
    vi.stubEnv('ALPACA_API_KEY_ID', 'id');
    vi.stubEnv('ALPACA_API_SECRET_KEY', 'secret');
    const early = Date.UTC(2026, 11, 30, 13, 15);
    vi.setSystemTime(early);
    const bar = (day: string, c: number) => ({ t: `${day}T05:00:00Z`, o: c - 1, h: c + 1, l: c - 1, c, v: 900 });
    const snap = { latestTrade: { p: 111, t: new Date(early - 30_000).toISOString() }, dailyBar: bar('2026-12-29', 110), prevDailyBar: bar('2026-12-28', 100) };
    answer = (url) => (url.hostname !== 'data.alpaca.markets' ? undefined : url.pathname.endsWith('/snapshot') ? Response.json(snap) : url.pathname.endsWith('/snapshots') ? Response.json({ EARLY: snap }) : Response.json({ bars: [] }));
    const q = await getStockQuote('EARLY');
    expect(q).toMatchObject({ price: 111, change: 1, previousClose: 110, asOf: '2026-12-30' });
    expect(q.changePercent).toBeCloseTo(0.909, 2);
    // Yesterday's volume is not today's.
    expect(q.volume).toBeUndefined();
    expect((await getLightQuotes(['EARLYB', 'EARLY'])).quotes[0].change).toBe(1);
  });

  it('answers a currency pair from the published rates, with their day', async () => {
    answer = (url) => {
      if (url.hostname !== 'api.frankfurter.dev') return undefined;
      const quotes = url.searchParams.get('quotes');
      return url.searchParams.get('from')
        ? Response.json([{ date: '2026-12-24', base: 'EUR', quote: 'USD', rate: 1.1 }, { date: '2026-12-28', base: 'EUR', quote: 'USD', rate: 1.2 }])
        : Response.json([{ date: '2026-12-29', base: 'EUR', quote: quotes, rate: 1.26 }]);
    };
    const q = await getStockQuote('EURUSD');
    expect(q).toMatchObject({ symbol: 'EURUSD=X', price: 1.26, currency: 'USD', asOf: '2026-12-29', stamp: { source: 'Frankfurter', at: '2026-12-29', timing: 'daily', note: 'Reference rate, not a market price' } });
    expect(q.changePercent).toBeCloseTo(5);
  });

  it('answers oil from the day\'s published spot price and says it is not the futures price', async () => {
    vi.stubEnv('FRED_API_KEY', 'k');
    answer = (url) => (url.hostname === 'api.stlouisfed.org' ? Response.json({ observations: [{ date: '2026-12-28', value: '70' }, { date: '2026-12-25', value: '.' }, { date: '2026-12-24', value: '69' }] }) : undefined);
    expect(await getStockQuote('oil')).toMatchObject({ symbol: 'CL=F', price: 70, change: 1, asOf: '2026-12-28', stamp: { source: 'FRED', timing: 'daily', note: 'Spot price, not the futures price' } });
  });

  it('shows the last price read, with its own time, when every source is down', async () => {
    answer = yahoo({ '1d': chart({ ...live, chartPreviousClose: 100 }, [[NOW / 1000 - 60, 103]]), '5y': chart(live, DAYS) });
    await getStockQuote('TESTK');
    answer = () => undefined;
    vi.setSystemTime(NOW + 30 * 60_000);
    __resetYahoo();
    const q = await getStockQuote('TESTK');
    expect(q).toMatchObject({ price: 103, stamp: { timing: 'kept', at: new Date(NOW - 30_000).toISOString() } });
    expect(q.marketState).toBeUndefined();
  });

  it('does not ask the relay to repeat that a symbol does not exist', async () => {
    vi.stubEnv('DATA_EGRESS_SECRET', 'relay-key');
    answer = () => new Response('{}', { status: 404 });
    const err = await getStockQuote('NOSUCH').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(QuoteUnavailableError);
    expect((err as QuoteUnavailableError).unknown).toBe(true);
    expect(asked.every((u) => u.hostname === 'query1.finance.yahoo.com')).toBe(true);
    const said = quoteUnavailable('NOSUCH', err);
    expect(said).toMatchObject({ failure: 'empty', routes: [{ kind: 'compose' }] });
  });
});

describe('when nothing has a price', () => {
  it('gives no figure anywhere, and real ways on', async () => {
    const err = await getStockQuote('TESTL').catch((e: unknown) => e);
    const said = quoteUnavailable('TESTL', err);
    expect(said.artifacts).toBeUndefined();
    expect(said.failure).toBe('provider');
    expect(`${said.content} ${said.notice?.message} ${said.notice?.fix}`).not.toMatch(/\d/);
    expect(said.notice?.message).not.toMatch(/fetch|error|timed out/i);
    expect(said.routes?.map((r) => r.kind)).toEqual(['retry_tool', 'open_link', 'open_link', 'monitor']);
    expect(said.routes?.flatMap((r) => (r.kind === 'open_link' ? [r.url] : []))).toEqual(['https://finance.yahoo.com/quote/TESTL', 'https://www.nasdaq.com/market-activity/stocks/testl']);
  });

  it('gives up before the tool is stopped from outside, even when a server never answers', async () => {
    vi.useRealTimers();
    answer = () => new Promise<Response>(() => undefined);
    vi.stubGlobal('fetch', (_: string, init?: RequestInit) => new Promise((_ok, no) => init?.signal?.addEventListener('abort', () => no(init.signal!.reason))));
    const started = Date.now();
    await expect(getStockQuote('TESTM')).rejects.toBeInstanceOf(QuoteUnavailableError);
    expect(Date.now() - started).toBeLessThan(toolDeadlineMs('get_stock') - 3_000);
  }, 20_000);
});

describe('the market panel', () => {
  const panel = FINANCE_TERMINAL_TOOLS.find((t) => t.name === 'build_finance_terminal')!;

  it('carries the time and the source, writes a yield as a percentage and names what has no price', async () => {
    const late = { ...live, regularMarketTime: NOW / 1000 - 15 * 60 };
    const windows = yahoo({ '1d': chart({ ...late, chartPreviousClose: 100 }, [[NOW / 1000 - 900, 103]]), '1mo': chart(late, DAYS) });
    answer = (url) => (/TESTGONE/.test(url.pathname) ? undefined : windows(url));
    const out = await panel.execute({ symbols: ['TESTP', 'TESTGONE'], indices: ['^TNX'] });
    const data = out.artifacts?.[0].data as FinanceTerminalArtifact;
    expect(data).toMatchObject({ title: 'Markets', missing: ['TESTGONE'], stamp: { source: 'Yahoo Finance', timing: 'delayed', delayMin: 15 } });
    expect(data.metrics?.tiles[0].unit).toBe('%');
    expect(out.content).toContain('no source has a price for TESTGONE');
    expect(out.content).toContain('15 minutes behind the market');
  });

  it('draws nothing when no source answers', async () => {
    const out = await panel.execute({ symbols: ['TESTGONE'], indices: ['^TNX'] });
    expect(out.artifacts).toBeUndefined();
    expect(out).toMatchObject({ failure: 'provider', notice: { level: 'warn' } });
  });
});
