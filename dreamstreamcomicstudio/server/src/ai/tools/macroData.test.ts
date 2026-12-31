// @vitest-environment node
// Economic figures, release days, earnings dates and policy rates: read from a source, or not shown.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CentralBankWatchArtifact, DebtClockArtifact, EarningsCalendarArtifact, EconCalendarArtifact, MacroTilesArtifact } from '../../../../apiTypes.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetFred } from './fred.js';
import { __resetMacro, centralBanksTool, earningsCalendarTool, econCalendarTool, macroTilesTool, nationalDebtTool, noteInWords } from './macroData.js';
import { __resetPolicyRates, parsePolicyCsv, rateSteps } from './policyRates.js';
import { __resetYahoo } from './yahoo.js';

const NOW = Date.UTC(2026, 11, 29, 12, 0);
let asked: URL[] = [];
let answer: (url: URL) => Response | undefined = () => undefined;

beforeEach(() => {
  asked = [];
  answer = () => undefined;
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  for (const k of ['DATA_EGRESS_SECRET', 'FRED_API_KEY', 'FINNHUB_API_KEY']) vi.stubEnv(k, '');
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
  __resetFred();
  __resetMacro();
  __resetPolicyRates();
  __resetYahoo();
});

const readings = (...values: [string, string][]) => Response.json({ observations: values.map(([date, value]) => ({ date, value })) });

describe('indicator tiles', () => {
  it('never draws a figure the model passed, with or without a key', async () => {
    const tiles = [{ label: 'Inflation', seriesId: 'CPIAUCSL', value: '9.9', delta: 1, source: 'BLS' }];
    const none = await macroTilesTool.execute({ tiles });
    expect(none.artifacts).toBeUndefined();
    expect(none).toMatchObject({ failure: 'not_configured', routes: [{ kind: 'send' }] });
    expect(JSON.stringify(none)).not.toMatch(/9\.9|FRED_API_KEY/);
    vi.stubEnv('FRED_API_KEY', 'k');
    expect(await macroTilesTool.execute({ tiles })).toMatchObject({ failure: 'provider' });
  });

  it('reads a price index as its change over a year, and the reading before in the same unit', async () => {
    vi.stubEnv('FRED_API_KEY', 'k');
    answer = (url) =>
      url.pathname.endsWith('/observations')
        ? url.searchParams.get('units') === 'pc1'
          ? readings(['2026-11-01', '2.71'], ['2026-10-01', '2.95'], ['2026-09-01', '.'])
          : readings(['2026-11-01', '324.1'])
        : url.pathname.endsWith('/releases/dates')
          ? Response.json({ release_dates: [{ release_id: 10, release_name: 'Consumer Price Index', date: '2027-01-13' }] })
          : undefined;
    const out = await macroTilesTool.execute({ tiles: [{ label: 'Inflation' }] });
    const [tile] = (out.artifacts?.[0].data as MacroTilesArtifact).tiles;
    expect(tile).toMatchObject({ seriesId: 'CPIAUCSL', value: 2.71, delta: -0.24, unit: '%', nextRelease: '2027-01-13', live: true, asOf: '2026-11-01', url: 'https://fred.stlouisfed.org/series/CPIAUCSL' });
  });

  it('marks only the tiles that were read, and leaves the others blank', async () => {
    vi.stubEnv('FRED_API_KEY', 'k');
    answer = (url) => (url.searchParams.get('series_id') === 'UNRATE' ? readings(['2026-11-01', '4.4'], ['2026-10-01', '4.4']) : undefined);
    const out = await macroTilesTool.execute({ tiles: [{ label: 'Jobless', seriesId: 'UNRATE' }, { label: 'Growth', seriesId: 'GDPC1', value: '3.1' }] });
    const data = out.artifacts?.[0].data as MacroTilesArtifact;
    expect(data.live).toBe(false);
    expect(data.tiles[0]).toMatchObject({ value: 4.4, live: true });
    expect(data.tiles[1]).not.toHaveProperty('value');
    expect(data.tiles[1]).not.toHaveProperty('live');
    expect(out.content).toContain('No reading for Real GDP (past year)');
  });

  it('shows a series it has no words for under its own title, and not at all when its owner keeps the rights', async () => {
    vi.stubEnv('FRED_API_KEY', 'k');
    answer = (url) => {
      const id = url.searchParams.get('series_id');
      if (url.pathname.endsWith('/series')) return Response.json({ seriess: [{ title: id === 'OWNED' ? 'Sentiment' : 'Housing Units Completed', units_short: 'Thous.', frequency_short: 'M', notes: id === 'OWNED' ? 'Copyright, Example University.' : 'Census.' }] });
      return url.pathname.endsWith('/observations') ? readings(['2026-11-01', '1500'], ['2026-10-01', '1400']) : undefined;
    };
    const out = await macroTilesTool.execute({ tiles: [{ label: 'My best figure', seriesId: 'COMPUTSA' }, { label: 'Mood', seriesId: 'OWNED' }] });
    const { tiles } = out.artifacts?.[0].data as MacroTilesArtifact;
    expect(tiles[0]).toMatchObject({ label: 'Housing Units Completed', value: 1500, unit: 'Thous.' });
    expect(tiles[1]).not.toHaveProperty('value');
  });
});

describe('the economic calendar', () => {
  const model = [{ time: '2026-12-30T13:30:00Z', title: 'Remembered release', forecast: '250K' }];

  it('shows nothing from memory when the plan does not include the calendar, and does not ask again today', async () => {
    vi.stubEnv('FINNHUB_API_KEY', 'k');
    answer = () => new Response('{}', { status: 403 });
    const out = await econCalendarTool.execute({ events: model });
    expect(out.artifacts).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain('Remembered');
    await econCalendarTool.execute({ events: model });
    expect(asked.filter((u) => u.hostname === 'finnhub.io')).toHaveLength(1);
  });

  it('falls back to the published release days, without times or forecasts', async () => {
    vi.stubEnv('FINNHUB_API_KEY', 'k');
    vi.stubEnv('FRED_API_KEY', 'k');
    answer = (url) =>
      url.hostname === 'finnhub.io'
        ? new Response('{}', { status: 403 })
        : Response.json({ release_dates: [{ release_id: 50, release_name: 'Employment Situation', date: '2027-01-08' }, { release_id: 1, release_name: 'H.15 Selected Interest Rates', date: '2026-12-30' }] });
    const out = await econCalendarTool.execute({ days: 14, events: model });
    const data = out.artifacts?.[0].data as EconCalendarArtifact;
    expect(data.events).toEqual([{ time: '2027-01-08', title: 'Jobs report', country: 'US', importance: 3, url: 'https://fred.stlouisfed.org/release?rid=50' }]);
    expect(data.stamp?.source).toBe('FRED release calendar');
    expect(out.content).toContain('do NOT add times');
  });

  it('reads the times of the full calendar as UTC', async () => {
    vi.stubEnv('FINNHUB_API_KEY', 'k');
    answer = () => Response.json({ economicCalendar: [{ time: '2026-12-30 13:30:00', event: 'CPI', country: 'US', impact: 'high', estimate: 2.7, actual: null }] });
    const [event] = ((await econCalendarTool.execute({})).artifacts?.[0].data as EconCalendarArtifact).events;
    expect(event).toMatchObject({ time: '2026-12-30T13:30:00Z', importance: 3, forecast: 2.7 });
    expect(event.actual).toBeUndefined();
  });
});

describe('earnings dates', () => {
  it('uses the published date and drops every figure the model wrote', async () => {
    vi.stubEnv('FINNHUB_API_KEY', 'k');
    answer = (url) => (url.searchParams.get('symbol') === 'AAA' ? Response.json({ earningsCalendar: [{ symbol: 'AAA', date: '2027-01-28', hour: 'amc', epsEstimate: 1.5 }] }) : Response.json({ earningsCalendar: [] }));
    const out = await earningsCalendarTool.execute({
      symbols: ['AAA', 'BBB'],
      items: [{ symbol: 'BBB', date: '2027-02-02', impliedMovePct: 8 }],
      notes: [{ symbol: 'AAA', note: 'Listen for the plan on new stores.' }, { symbol: 'BBB', note: 'A move of 8% is priced in.' }]
    });
    const data = out.artifacts?.[0].data as EarningsCalendarArtifact;
    expect(data.items).toEqual([expect.objectContaining({ symbol: 'AAA', date: '2027-01-28', session: 'after', epsEstimate: 1.5, preview: 'Listen for the plan on new stores.' })]);
    expect(out.content).toContain('No date for BBB');
  });
  it('names the companies when the names can be read, in one call for all of them', async () => {
    vi.stubEnv('FINNHUB_API_KEY', 'k');
    answer = (url) => {
      if (url.hostname === 'fc.yahoo.com') return new Response('', { status: 404, headers: { 'set-cookie': 'A=1' } });
      if (url.pathname.endsWith('/getcrumb')) return new Response('crumb');
      if (url.pathname.endsWith('/v7/finance/quote')) return Response.json({ quoteResponse: { result: [{ symbol: 'AAA', longName: 'Example Stores Inc.', regularMarketPrice: 10 }] } });
      return url.pathname.endsWith('/calendar/earnings') ? Response.json({ earningsCalendar: ['AAA', 'BBB'].filter((s) => (url.searchParams.get('symbol') ?? s) === s).map((symbol) => ({ symbol, date: '2027-01-28' })) }) : undefined;
    };
    const data = (await earningsCalendarTool.execute({ symbols: ['AAA', 'BBB'] })).artifacts?.[0].data as EarningsCalendarArtifact;
    expect(data.items.map((i) => i.name)).toEqual(['Example Stores Inc.', undefined]);
    expect(asked.filter((u) => u.pathname.endsWith('/v7/finance/quote'))).toHaveLength(1);
  });
  it('adds the last quarters of a company that was asked for, and costs one call more', async () => {
    vi.stubEnv('FINNHUB_API_KEY', 'k');
    answer = (url) =>
      url.pathname.endsWith('/calendar/earnings') ? Response.json({ earningsCalendar: [{ symbol: 'TST', date: '2027-01-20', hour: 'amc', epsEstimate: 2 }] })
      : url.pathname.endsWith('/stock/earnings') ? Response.json([{ period: '2026-09-30', actual: 1.9, estimate: 1.8 }, { period: '2026-06-30', actual: null, estimate: 1.7 }, { period: 'soon', actual: 3 }])
      : undefined;
    const out = await earningsCalendarTool.execute({ symbols: ['TST'] });
    expect((out.artifacts?.[0].data as EarningsCalendarArtifact).items[0].history).toEqual([{ end: '2026-06-30', expected: 1.7 }, { end: '2026-09-30', actual: 1.9, expected: 1.8 }]);
    await earningsCalendarTool.execute({ symbols: ['TST'] });
    expect(asked.filter((u) => u.pathname.endsWith('/stock/earnings'))).toHaveLength(1);
    // A whole week is a list of dates: no call for each company on it.
    await earningsCalendarTool.execute({});
    expect(asked.filter((u) => u.pathname.endsWith('/stock/earnings'))).toHaveLength(1);
  });

  it('without a source shows no card and offers the search', async () => {
    const out = await earningsCalendarTool.execute({ symbols: ['AAA'], items: [{ symbol: 'AAA', date: '2027-01-28' }] });
    expect(out.artifacts).toBeUndefined();
    expect(out.routes).toEqual([{ kind: 'send', label: 'Search the web for it', text: 'Search the web for the next earnings date of AAA' }]);
  });
});

describe('the national debt', () => {
  it('counts on at the pace of the last twelve months, not of one day, and says that it is an estimate', async () => {
    // A day on which much was paid back: read alone it would count down by a million dollars a second.
    const rows = [['2026-12-28', 39.0e12], ['2026-12-25', 39.26e12], ['2026-06-30', 38e12], ['2025-12-29', 37.0e12], ['2025-12-26', 36.9e12]] as const;
    answer = () => Response.json({ data: rows.map(([record_date, n]) => ({ record_date, tot_pub_debt_out_amt: n.toFixed(2) })) });
    const out = await nationalDebtTool.execute({});
    // From 26 December 2025, the last day published at least a year before: 2.1 trillion in 367 days.
    expect((out.artifacts?.[0].data as { perSecond: number }).perSecond).toBeCloseTo(2.1e12 / (367 * 86_400), 0);
    expect(out.artifacts?.[0].data).toMatchObject({ amount: 39.0e12, asOf: '2026-12-28', previous: { date: '2026-12-25' }, source: expect.stringContaining('average of the last 12 months') });
    expect(out.content).toContain('$39.00T, published by the US Treasury for 2026-12-28');
    expect(out.content).toContain('an estimate');
    expect(asked[0].searchParams.get('filter')).toBe('record_date:gte:2025-12-04');
  });
  it('brings the two parts of the debt, past fiscal years and the average rate, each only when it was read', async () => {
    const day = (i: number) => ({ record_date: new Date(NOW - i * 86_400_000).toISOString().slice(0, 10), tot_pub_debt_out_amt: String(38e12 - i * 5e9), debt_held_public_amt: '30000000000000', intragov_hold_amt: '8000000000000' });
    answer = (url) =>
      url.pathname.endsWith('/debt_to_penny') ? Response.json({ data: Array.from({ length: 380 }, (_, i) => day(i)) })
      : url.pathname.endsWith('/debt_outstanding') ? Response.json({ data: [{ record_date: '2026-09-30', debt_outstanding_amt: '37500000000000' }, { record_date: '2025-09-30', debt_outstanding_amt: '36000000000000' }, { record_date: '', debt_outstanding_amt: 'null' }] })
      : undefined;
    const data = (await nationalDebtTool.execute({})).artifacts?.[0].data as DebtClockArtifact;
    expect(data).toMatchObject({ heldByPublic: 30e12, heldByGovernment: 8e12, years: [{ date: '2025-09-30', amount: 36e12 }, { date: '2026-09-30', amount: 37.5e12 }], url: expect.stringContaining('fiscaldata.treasury.gov') });
    // One day in five of the last year, oldest first; the rate did not answer, so there is none.
    expect(data.history).toHaveLength(76);
    expect(data.history![0].date < data.history![1].date).toBe(true);
    expect(data).not.toHaveProperty('averageRate');
  });

  it('does not count without a year of figures, and offers a search when the Treasury is away', async () => {
    answer = () => Response.json({ data: [{ record_date: '2026-12-28', tot_pub_debt_out_amt: '39000000000000' }, { record_date: '2026-12-24', tot_pub_debt_out_amt: '38900000000000' }] });
    expect((await nationalDebtTool.execute({})).artifacts?.[0].data).not.toHaveProperty('perSecond');
    answer = () => new Response('', { status: 500 });
    expect(await nationalDebtTool.execute({})).toMatchObject({ failure: 'provider', routes: [{ kind: 'send' }] });
  });
});

describe('a note in words', () => {
  it('passes words and drops figures', () => {
    expect(noteInWords('Watch the 2027 outlook.', 100)).toBe('Watch the 2027 outlook.');
    for (const said of ['Rate seen at 3.5%', 'A cut of 25 bps', 'Revenue near $12bn', 'EPS of 2.10 expected', 'About 40 billion in sales']) expect(noteInWords(said, 100), said).toBeUndefined();
  });
});

const CSV = [
  'FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE',
  'D,US,2026-12-17,3.875',
  'D,US,2026-12-16,3.875',
  'D,US,2026-12-18,3.625',
  'D,US,2026-12-19,3.625',
  'D,US,2026-12-20,NaN',
  'D,US,2026-12-21,',
  'D,XM,2026-12-19,2'
].join('\r\n');

describe('central bank rates', () => {
  it('reads the table by column name and keeps the days the rate moved', () => {
    const us = parsePolicyCsv(CSV).get('US')!;
    expect(us.map((p) => p.date)).toEqual(['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']);
    expect(rateSteps(us)).toEqual([{ date: '2026-12-16', ratePct: 3.875 }, { date: '2026-12-18', ratePct: 3.625 }, { date: '2026-12-19', ratePct: 3.625 }]);
    expect(() => parsePolicyCsv('<html>')).toThrow();
  });

  it('shows the published rate, never the one the model wrote, and names a bank without one', async () => {
    answer = (url) => (url.hostname === 'stats.bis.org' ? new Response(CSV, { headers: { 'content-type': 'text/csv' } }) : undefined);
    const out = await centralBanksTool.execute({
      banks: [{ name: 'Fed', ratePct: 9.99, nextMeeting: '2027-01-27', impliedPath: [{ label: 'Q1', ratePct: 1 }], summary: 'It sounded patient.' }, { name: 'ECB', ratePct: 8 }, { name: 'Bank of Atlantis', ratePct: 1 }]
    });
    const data = out.artifacts?.[0].data as CentralBankWatchArtifact;
    expect(data.banks[0]).toMatchObject({ name: 'Federal Reserve', ratePct: 3.625, asOf: '2026-12-19', changed: { date: '2026-12-18', by: -0.25 }, rateName: 'Middle of the target range', summary: 'It sounded patient.' });
    expect(data.banks[0]).not.toHaveProperty('nextMeeting');
    expect(data.banks[0]).not.toHaveProperty('impliedPath');
    expect(data.banks[1]).toMatchObject({ ratePct: 2 });
    expect(data.missing).toEqual(['Bank of Atlantis']);
    expect(data.stamp).toMatchObject({ source: 'Bank for International Settlements', at: '2026-12-19', timing: 'daily' });
    expect(JSON.stringify(out)).not.toContain('9.99');
  });

  it('shows no board when the source does not answer', async () => {
    const out = await centralBanksTool.execute({ banks: [{ name: 'Fed', ratePct: 9.99 }] });
    expect(out.artifacts).toBeUndefined();
    expect(out.failure).toBe('provider');
    expect(JSON.stringify(out)).not.toContain('9.99');
  });
});
