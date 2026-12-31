// @vitest-environment node
// The market cards when a source is slow, partial or in another currency: what is missing is named, nothing is mixed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CurrencyConverterArtifact, MarketSentimentArtifact, PortfolioArtifact, YieldCurveArtifact } from '../../../../apiTypes.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { exchangeRateTool } from './finance2.js';
import { __resetFred } from './fred.js';
import { __resetFxCache } from './fx.js';
import { __resetYieldCurve, compareStocksTool, currencyConverterTool, marketSentimentTool, movesOver, parseTreasuryXml, portfolioTool, tickerTapeTool, yieldCurveTool } from './marketWidgets.js';
import { __resetQuotes } from './stocks.js';
import { __resetYahoo } from './yahoo.js';

vi.mock('./news.js', () => ({ fetchNews: async () => ({ items: [] }) }));

const NOW = Date.UTC(2026, 11, 29, 20, 0);
type Answer = (url: URL, init?: RequestInit) => Response | Promise<Response> | undefined;
let answer: Answer = () => undefined;
let asked: URL[] = [];

beforeEach(() => {
  asked = [];
  answer = () => undefined;
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  for (const k of ['DATA_EGRESS_SECRET', 'ALPACA_API_KEY_ID', 'ALPACA_API_SECRET_KEY', 'FRED_API_KEY']) vi.stubEnv(k, '');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    asked.push(url);
    const out = await answer(url, init);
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
  __resetFxCache();
  __resetFred();
  __resetYieldCurve();
});

const PRICES: Record<string, { price: number; before: number; currency: string }> = {
  AAA: { price: 110, before: 100, currency: 'USD' },
  BBB: { price: 20, before: 20, currency: 'USD' },
  'CCC.DE': { price: 50, before: 40, currency: 'EUR' },
  'DDD.X': { price: 7, before: 7, currency: 'QQQ' }
};
const quotes: Answer = (url) => {
  const symbol = decodeURIComponent(url.pathname.split('/').at(-1) ?? '');
  const p = PRICES[symbol];
  return url.pathname.includes('/chart/') && p
    ? Response.json({ chart: { result: [{ meta: { regularMarketPrice: p.price, chartPreviousClose: p.before, currency: p.currency, regularMarketTime: NOW / 1000 - 30 }, timestamp: [NOW / 1000 - 86_400, NOW / 1000 - 60], indicators: { quote: [{ close: [p.before, p.price] }] } }] } })
    : undefined;
};
const rates: Answer = (url) =>
  url.hostname === 'api.frankfurter.dev' && url.pathname.includes('/v2/') && (url.searchParams.get('quotes') ?? '').includes('EUR')
    ? Response.json([{ date: '2026-12-29', base: 'USD', quote: 'EUR', rate: 0.8 }])
    : undefined;

describe('the ticker strip', () => {
  it('names what has no price instead of dropping it silently', async () => {
    answer = quotes;
    const out = await tickerTapeTool.execute({ symbols: ['AAA', 'nosuch'] });
    expect(out.artifacts?.[0].data).toMatchObject({ items: [{ symbol: 'AAA', price: 110, changePercent: 10 }], missing: ['nosuch'] });
    expect(out.content).toContain('No price for nosuch');
  });
  it('shows no card and no figure when nothing answers', async () => {
    const out = await tickerTapeTool.execute({ symbols: ['AAA', 'BBB'] });
    expect(out).toMatchObject({ failure: 'provider' });
    expect(out.artifacts).toBeUndefined();
  });
});

describe('a portfolio in two currencies', () => {
  it('turns every position into one currency at a dated rate before adding them up', async () => {
    answer = (url) => quotes(url) ?? rates(url);
    const out = await portfolioTool.execute({ holdings: [{ symbol: 'AAA', shares: 1, costBasis: 90 }, { symbol: 'BBB', shares: 5 }, { symbol: 'CCC.DE', shares: 2 }] });
    const data = out.artifacts?.[0].data as PortfolioArtifact;
    // 110 + 100 + (2 × 50 EUR at 1 / 0.8).
    expect(data).toMatchObject({ currency: 'USD', rates: [{ from: 'EUR', rate: 1.25, date: '2026-12-29' }] });
    expect(data.totals?.value).toBeCloseTo(335);
    expect(data.totals?.dayPnl).toBeCloseTo(10 + 2 * 10 * 1.25);
    expect(data.positions.reduce((s, p) => s + (p.weightPct ?? 0), 0)).toBeCloseTo(100);
    expect(out.content).toContain('1 EUR = 1.2500 USD (2026-12-29)');
  });
  it('reads what the shares paid, what they were worth and what the exchange rate did, from days that were published', async () => {
    const day = (i: number) => NOW / 1000 - i * 86_400;
    const line = (now: number, step: number) => Array.from({ length: 60 }, (_, i) => ({ at: day(59 - i), close: now - (59 - i) * step }));
    const lines: Record<string, { at: number; close: number }[]> = { AAA: line(110, 0.5), 'CCC.DE': line(50, 0.1), '^GSPC': line(5000, 5) };
    answer = (url) => {
      const symbol = decodeURIComponent(url.pathname.split('/').at(-1) ?? '');
      if (url.hostname === 'api.frankfurter.dev' && url.searchParams.get('from')) return Response.json(Array.from({ length: 60 }, (_, i) => ({ date: new Date(day(59 - i) * 1000).toISOString().slice(0, 10), base: 'USD', quote: 'EUR', rate: i === 59 ? 0.8 : 1 })));
      if (!lines[symbol]) return rates(url);
      const pts = lines[symbol];
      return Response.json({ chart: { result: [{ meta: { regularMarketPrice: pts.at(-1)!.close, chartPreviousClose: pts.at(-2)!.close, currency: symbol === 'CCC.DE' ? 'EUR' : 'USD', regularMarketTime: NOW / 1000 - 30 }, timestamp: pts.map((p) => p.at), indicators: { quote: [{ close: pts.map((p) => p.close) }] }, ...(symbol === 'AAA' ? { events: { dividends: { a: { amount: 0.5, date: day(20) }, b: { amount: 0.5, date: day(500) } } } } : {}) }] } });
    };
    const data = (await portfolioTool.execute({ holdings: [{ symbol: 'AAA', shares: 2 }, { symbol: 'CCC.DE', shares: 1 }] })).artifacts?.[0].data as PortfolioArtifact;
    expect(data.positions.map((p) => p.paidYear)).toEqual([1, undefined]);
    expect(data.income).toEqual({ year: 1, of: 2 });
    // 49.90 EUR from yesterday, at 1.25 instead of 1.
    expect(data.positions[1].dayFx).toBeCloseTo(49.9 * 0.25, 1);
    expect(data.positions[0]).not.toHaveProperty('dayFx');
    expect(data.past?.points.at(-1)?.close).toBeCloseTo(2 * 110 + 50 * 1.25);
    expect(data.past?.index).toMatchObject({ name: 'S&P 500' });
    expect(data.past?.index?.points[0].date).toBe(data.past?.points[0].date);
  });
  it('says what line of business a holding is in when that is published, and leaves the rest without one', async () => {
    answer = (url) => {
      if (url.hostname === 'fc.yahoo.com') return new Response('', { status: 404, headers: { 'set-cookie': 'A=1' } });
      if (url.pathname.endsWith('/getcrumb')) return new Response('crumb');
      if (url.pathname.includes('/quoteSummary/')) return url.pathname.endsWith('/AAA') ? Response.json({ quoteSummary: { result: [{ assetProfile: { sector: 'Technology', industry: 'Software' } }] } }) : Response.json({ quoteSummary: { result: [] } });
      return quotes(url);
    };
    const data = (await portfolioTool.execute({ holdings: [{ symbol: 'AAA', shares: 1 }, { symbol: 'BBB', shares: 5 }] })).artifacts?.[0].data as PortfolioArtifact;
    expect(data.positions.map((p) => p.sector)).toEqual(['Technology', undefined]);
  });
  it('keeps a position without a rate out of the total and says so', async () => {
    answer = quotes;
    const out = await portfolioTool.execute({ holdings: [{ symbol: 'AAA', shares: 1 }, { symbol: 'BBB', shares: 1 }, { symbol: 'DDD.X', shares: 100 }] });
    const data = out.artifacts?.[0].data as PortfolioArtifact;
    expect(data.notInTotals).toEqual(['QQQ']);
    expect(data.totals?.value).toBeCloseTo(130);
    expect(data.positions).toHaveLength(3);
    expect(out.content).toContain('not in the total');
  });
});

describe('the converter', () => {
  it('never writes a small amount as nothing', async () => {
    answer = (url) => (url.hostname === 'api.frankfurter.dev' ? Response.json([{ date: '2026-12-29', base: 'VND', quote: 'USD', rate: 0.0000381234 }]) : undefined);
    const out = await currencyConverterTool.execute({ from: 'VND', to: 'USD', amount: 100 });
    expect(out.content).toContain('100 VND = 0.003812 USD (1 VND = 0.00003812 USD');
    expect((await exchangeRateTool.execute({ from: 'VND', to: 'USD', amount: 100 })).content).toContain('100 VND = 0.003812 USD');
  });

  it('reads a year of rates in one question, and takes the 30-day average from its last 30 days only', async () => {
    const rate = (date: string, value: number) => ({ date, base: 'EUR', quote: 'USD', rate: value });
    answer = (url) => (url.hostname !== 'api.frankfurter.dev' ? undefined
      : Response.json(url.searchParams.get('from')
        ? [rate('2026-02-02', 2), rate('2026-11-28', 2), rate('2026-11-29', 1), rate('2026-12-15', 1.1), rate('2026-12-29', 1.2)]
        : [rate('2026-12-29', 1.2)]));
    const data = (await currencyConverterTool.execute({ from: 'EUR', to: 'USD', amount: 1 })).artifacts?.[0].data as CurrencyConverterArtifact;
    expect(asked.map((u) => u.searchParams.get('from')).filter(Boolean)).toEqual(['2025-12-28']);
    // 29 November to 29 December: 1, 1.1 and 1.2. The 2 of the day before is outside.
    expect(data.avg30d).toBeCloseTo(1.1);
    expect(data.vsAvgPct).toBeCloseTo(9.09);
    expect(data.year?.map((p) => p.rate)).toContain(2);
  });

  it('states the day of the rate and where it is from', async () => {
    answer = rates;
    const out = await currencyConverterTool.execute({ from: 'USD', to: 'EUR', amount: 100 });
    expect(out.artifacts?.[0].data).toMatchObject({ rate: 0.8, converted: 80, date: '2026-12-29', stamp: { source: 'Frankfurter', timing: 'daily', note: 'Central bank reference rate' } });
  });
  it('names a pair nobody publishes and gives no rate', async () => {
    answer = (url) => (url.hostname === 'api.frankfurter.dev' ? Response.json([]) : undefined);
    const out = await currencyConverterTool.execute({ from: 'USD', to: 'QQQ' });
    expect(out.failure).toBe('empty');
    expect(out.notice?.message).toContain('USD to QQQ');
  });
});

describe('a comparison', () => {
  it('draws what it has and names what is left out', async () => {
    answer = quotes;
    const out = await compareStocksTool.execute({ symbols: ['AAA', 'BBB', 'nosuch'] });
    expect(out.artifacts?.[0].data).toMatchObject({ missing: ['nosuch'], stamp: { source: 'Yahoo Finance' } });
  });
  it('says when one of them has prices for a shorter time than the others', () => {
    const point = (date: string, close: number) => ({ date, close });
    const old = { symbol: 'OLD', ranges: { '6M': [point('2026-06-29', 100), point('2026-12-29', 110)] } };
    const fresh = { symbol: 'NEW', ranges: { '6M': [point('2026-10-01', 50), point('2026-12-29', 75)] } };
    const weekend = { symbol: 'GOLD', ranges: { '6M': [point('2026-07-01', 200), point('2026-12-29', 190)] } };
    expect(movesOver([old, fresh, weekend], '6M')).toBe('OLD +10.0%, NEW +50.0% (only since 2026-10-01, so not over the same time), GOLD -5.0%');
    expect(movesOver([old, { symbol: 'ONE', series: [point('2026-12-29', 5)] }], '6M')).toBe('OLD +10.0%, ONE not known');
  });
});

const entry = (date: string, y2: number, y10: number) =>
  `<m:properties><d:NEW_DATE m:type="Edm.DateTime">${date}T00:00:00</d:NEW_DATE><d:BC_1_5MONTH m:type="Edm.Double">4.4</d:BC_1_5MONTH><d:BC_2YEAR>${y2}</d:BC_2YEAR><d:BC_10YEAR>${y10}</d:BC_10YEAR></m:properties>`;
const MONTHS: Record<string, string> = { 202512: entry('2025-12-29', 3.5, 4.1), 202611: entry('2026-11-27', 3.6, 4.0), 202612: entry('2026-12-28', 3.7, 4.2) };
const treasury: Answer = (url) => {
  const month = url.searchParams.get('field_tdr_date_value_month') ?? '';
  return url.hostname === 'home.treasury.gov' && MONTHS[month] ? new Response(`<feed>${MONTHS[month]}</feed>`) : undefined;
};
const fred: Answer = (url) =>
  url.hostname === 'api.stlouisfed.org'
    ? Response.json({ observations: [{ date: '2026-12-28', value: '4' }, { date: '2026-11-27', value: '3.9' }, { date: '2025-12-29', value: '3.8' }] })
    : undefined;

describe('the yield curve', () => {
  it('reads the six-week bill too', () => {
    expect(parseTreasuryXml(entry('2026-12-28', 3.7, 4.2))[0].yields.BC_1_5MONTH).toBe(4.4);
  });
  it('compares today with a month and a year ago', async () => {
    answer = treasury;
    const out = await yieldCurveTool.execute({});
    expect(out.artifacts?.[0].data).toMatchObject({ latest: { date: '2026-12-28' }, monthAgo: { date: '2026-11-27' }, yearAgo: { date: '2025-12-29' }, spread10y2y: 0.5, inverted: false, stamp: { source: 'US Treasury', timing: 'daily' } });
    expect(out.artifacts?.[0].data).not.toHaveProperty('missing');
  });
  it('asks the Federal Reserve\'s copy when the Treasury fails', async () => {
    vi.stubEnv('FRED_API_KEY', 'k');
    answer = fred;
    const out = await yieldCurveTool.execute({});
    const data = out.artifacts?.[0].data as YieldCurveArtifact;
    expect(data).toMatchObject({ latest: { date: '2026-12-28' }, stamp: { source: 'FRED (Federal Reserve H.15)' } });
    expect(data.latest.points).toHaveLength(11);
    expect(out.citations?.[0].url).toContain('fred.stlouisfed.org');
  });
  it('adds a year of the gap between ten and two years, oldest first, and goes without it when it cannot be read', async () => {
    vi.stubEnv('FRED_API_KEY', 'k');
    const days = Array.from({ length: 200 }, (_, i) => ({ date: new Date(NOW - (i + 1) * 86_400_000).toISOString().slice(0, 10), value: String(0.6 - i * 0.005) }));
    answer = (url) => (url.searchParams.get('series_id') === 'T10Y2Y' ? Response.json({ observations: days }) : treasury(url));
    const data = (await yieldCurveTool.execute({})).artifacts?.[0].data as YieldCurveArtifact;
    expect(data.gapHistory?.at(-1)).toEqual({ date: '2026-12-28', value: 0.6 });
    expect(data.gapHistory![0].value).toBeLessThan(0);
    expect(data.gapHistory!.length).toBeLessThanOrEqual(60);
    __resetFred();
    __resetYieldCurve();
    answer = treasury;
    expect((await yieldCurveTool.execute({})).artifacts?.[0].data).not.toHaveProperty('gapHistory');
  });
  it('names a comparison line it could not read', async () => {
    answer = (url) => (url.searchParams.get('field_tdr_date_value_month') === '202512' ? undefined : treasury(url));
    const out = await yieldCurveTool.execute({});
    expect(out.artifacts?.[0].data).toMatchObject({ missing: ['1 year ago'], latest: { date: '2026-12-28' } });
    expect(out.content).toContain('No comparison with 1 year ago');
  });
  it('shows the last curve with its day when nobody answers, and none when none was read', async () => {
    expect(await yieldCurveTool.execute({})).toMatchObject({ failure: 'provider' });
    answer = (url) => (url.searchParams.get('field_tdr_date_value_month') === '202512' ? undefined : treasury(url));
    await yieldCurveTool.execute({});
    answer = () => undefined;
    vi.setSystemTime(NOW + 3 * 3_600_000);
    const out = await yieldCurveTool.execute({});
    expect(out.artifacts?.[0].data).toMatchObject({ latest: { date: '2026-12-28' }, stamp: { timing: 'kept', at: '2026-12-28' } });
  });
});

describe('get_market_sentiment', () => {
  const at = (days: number) => String(Date.UTC(2026, 11, 29 - days) / 1000);
  // Newest first, as the source sends it, with one day missing.
  const FNG = { data: [0, 1, 2, 4, 7, 30].map((d) => ({ value: String(40 + d), value_classification: 'Fear', timestamp: at(d) })) };

  it('shows the crypto index with the day it was set, and links the one for shares instead of reading it', async () => {
    answer = (url) => (url.hostname === 'api.alternative.me' ? Response.json(FNG) : undefined);
    const out = await marketSentimentTool.execute({});
    const data = out.artifacts?.[0].data as MarketSentimentArtifact;
    expect(data.gauges).toHaveLength(1);
    expect(data.gauges[0]).toMatchObject({ market: 'crypto', score: 40, previous: [{ label: '1 day before', score: 41 }, { label: '1 week before', score: 47 }, { label: '1 month before', score: 70 }] });
    expect(data).toMatchObject({ asOf: '2026-12-29T00:00:00.000Z', stamp: { source: 'alternative.me', at: '2026-12-29', timing: 'daily' } });
    // The days travel with the figures, so a point on the line can say when it was.
    expect(data.gauges[0].days?.at(-1)).toEqual({ date: '2026-12-29', score: 40 });
    expect(out.content).toMatch(/published once a day/);
    expect(out.content).not.toMatch(/\blive\b/i);
    expect(out.content).toContain('https://www.cnn.com/markets/fear-and-greed');
    expect(asked.filter((u) => /cnn/.test(u.hostname))).toEqual([]);
  });

  it('for shares alone it asks nobody, says where the index is and offers what it can show', async () => {
    const out = await marketSentimentTool.execute({ market: 'stocks' });
    expect(asked).toEqual([]);
    expect(out.artifacts).toBeUndefined();
    expect(out).toMatchObject({ failure: 'not_configured', citations: [{ url: 'https://www.cnn.com/markets/fear-and-greed' }], nextStep: { routes: [{ kind: 'send' }] } });
  });

  it('counts as a failure with a next step when the source is away', async () => {
    expect(await marketSentimentTool.execute({ market: 'crypto' })).toMatchObject({ failure: 'provider', nextStep: { routes: [{ kind: 'retry_tool' }, { kind: 'send' }] } });
  });
});
