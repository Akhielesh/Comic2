// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataTableArtifact } from '../../../../apiTypes.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetMarketIntel, cotPositioningTool, fundingRatesTool, predictionsTool } from './marketIntel.js';

const NOW = Date.UTC(2026, 11, 29, 12, 0);
const HOUR = 3_600_000;
let asked: URL[] = [];
let answer: (url: URL) => Response | undefined = () => undefined;

beforeEach(() => {
  asked = [];
  vi.stubEnv('DATA_EGRESS_SECRET', '');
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
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  __resetProviderUsage();
  __resetMarketIntel();
});

const okx = (hours: number) => (url: URL) =>
  url.hostname === 'www.okx.com'
    ? Response.json({ data: [{ fundingRate: '0.0001', fundingTime: String(NOW), nextFundingTime: String(NOW + hours * HOUR) }] })
    : undefined;

describe('funding rates', () => {
  it('names and cites the exchange that answered, with its own interval', async () => {
    answer = (url) => (url.hostname === 'fapi.binance.com' ? new Response('{}', { status: 451 }) : okx(4)(url));
    const out = await fundingRatesTool.execute({ symbols: ['BTC'] });
    const table = out.artifacts?.[0].data as DataTableArtifact;
    // 0.01% every four hours is six payments a day.
    expect(table.rows[0].slice(0, 4)).toEqual(['BTC', 0.01, '4 h', 21.9]);
    expect(JSON.stringify(out)).not.toMatch(/binance/i);
    expect(out.citations).toEqual([{ url: 'https://www.okx.com/trade-market/funding/swap', title: 'OKX funding rates' }]);
  });

  it('does not ask Binance again after it refused this region', async () => {
    answer = (url) => (url.hostname === 'fapi.binance.com' ? new Response('{}', { status: 451 }) : okx(8)(url));
    await fundingRatesTool.execute({ symbols: ['BTC'] });
    const before = asked.filter((u) => u.hostname === 'fapi.binance.com').length;
    await fundingRatesTool.execute({ symbols: ['ETH'] });
    expect(asked.filter((u) => u.hostname === 'fapi.binance.com')).toHaveLength(before);
  });

  it('uses the interval Binance lists for a contract', async () => {
    answer = (url) =>
      url.pathname.endsWith('/premiumIndex')
        ? Response.json([{ symbol: 'BTCUSDT', markPrice: '50000', lastFundingRate: '0.0001', nextFundingTime: NOW }, { symbol: 'ABCUSDT', lastFundingRate: '0.0001', nextFundingTime: NOW }])
        : url.pathname.endsWith('/fundingInfo')
          ? Response.json([{ symbol: 'ABCUSDT', fundingIntervalHours: 1 }])
          : undefined;
    const table = (await fundingRatesTool.execute({ symbols: ['BTC', 'ABC'] })).artifacts?.[0].data as DataTableArtifact;
    expect(table.rows.map((r) => [r[0], r[2], r[3]])).toEqual([['BTC', '8 h', 11], ['ABC', '1 h', 87.6]]);
  });

  it('says the source is down, not that the coin does not exist, when nobody answers', async () => {
    answer = () => undefined;
    const out = await fundingRatesTool.execute({ symbols: ['BTC'] });
    expect(out).toMatchObject({ failure: 'provider' });
    expect(out.artifacts).toBeUndefined();
  });
});

describe('prediction markets', () => {
  it('searches the site for a topic instead of filtering the busiest hundred', async () => {
    const market = (question: string, volume24hr: string, extra = {}) => ({ question, slug: 's', outcomes: '["Yes","No"]', outcomePrices: '["0.25","0.75"]', volume24hr, ...extra });
    answer = (url) => (url.pathname.endsWith('/public-search') && url.searchParams.get('q') === 'moon' ? Response.json({ events: [{ markets: [market('Moon by June?', '10'), market('Moon by May?', '99'), market('Moon by 2020?', '500', { closed: true })] }] }) : undefined);
    const table = (await predictionsTool.execute({ query: 'moon' })).artifacts?.[0].data as DataTableArtifact;
    expect(table.rows.map((r) => (r[0] as { value: string }).value)).toEqual(['Moon by May?', 'Moon by June?']);
    expect(table.rows[0][1]).toBe(25);
  });

  it('says whose chance it is when the two answers are names', async () => {
    answer = () => Response.json([
      { question: 'Lakers vs. Celtics', slug: 's', outcomes: '["Lakers","Celtics"]', outcomePrices: '["0.62","0.38"]', volume24hr: 9 },
      { question: 'Rain?', slug: 'r', outcomes: '["No","Yes"]', outcomePrices: '["0.9","0.1"]', volume24hr: 5 }
    ]);
    const out = await predictionsTool.execute({});
    const table = out.artifacts?.[0].data as DataTableArtifact;
    expect(table.columns[1].label).toBe('Chance');
    expect(table.rows.map((r) => [(r[0] as { sub?: string }).sub, r[1]])).toEqual([['Lakers 62%, Celtics 38%', 62], [undefined, 10]]);
    expect(out.content).toContain('Lakers 62%, Celtics 38%');
  });
});

describe('futures positioning', () => {
  const row = (code: string, name: string, open: number, extra = {}) => ({ cftc_contract_market_code: code, market_and_exchange_names: name, report_date_as_yyyy_mm_dd: '2026-12-22T00:00:00.000', noncomm_positions_long_all: '30', noncomm_positions_short_all: '10', change_in_noncomm_long_all: '5', change_in_noncomm_short_all: '8', open_interest_all: String(open), ...extra });
  const WEEK = [
    row('088695', 'MICRO GOLD - COMMODITY EXCHANGE INC.', 40), row('067411', 'CRUDE OIL, LIGHT SWEET-WTI - ICE FUTURES EUROPE', 600), row('067651', 'WTI-PHYSICAL - NEW YORK MERCANTILE EXCHANGE', 1900),
    row('088691', 'GOLD - COMMODITY EXCHANGE INC.', 450), row('085692', 'COPPER- #1 - COMMODITY EXCHANGE INC.', 200, { change_in_noncomm_long_all: undefined, noncomm_positions_short_all: undefined }),
    row('1', 'OATS SMALL - CHICAGO BOARD OF TRADE', 3), row('2', 'OATS - CHICAGO BOARD OF TRADE', 5)
  ];

  it('takes the main contract, not the first with the word in its name, and names what the report does not have', async () => {
    answer = (url) => (url.hostname === 'publicreporting.cftc.gov' ? Response.json(WEEK) : undefined);
    const out = await cotPositioningTool.execute({ markets: ['gold', 'crude oil', 'copper', 'oats', 'uranium'] });
    const table = out.artifacts?.[0].data as DataTableArtifact;
    expect(table.rows.map((r) => (r[0] as { value: string }).value)).toEqual(['GOLD', 'WTI-PHYSICAL', 'COPPER- #1', 'OATS']);
    // 30 bought, 10 sold: 20 net. Five more bought and eight more sold: 3 fewer than last week.
    expect(table.rows[0].slice(1)).toEqual([20, -3, 30, 10, 450]);
    // What the report leaves out is empty, never nought.
    expect(table.rows[2].slice(1)).toEqual([null, null, 30, null, 200]);
    expect(out.notice?.message).toContain('uranium');
    expect(out.content).toMatch(/no market for uranium/);
  });
});
