// @vitest-environment node
// What a company reported: the right company, the right period, and every figure with the filing it is from.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompanyFilingsArtifact } from '../../../../apiTypes.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetFilings, companyFilingsTool, pickFiler, readFacts, readFilings, splitNote, type CompanyFactsBody, type Filer } from './filings.js';

const FILERS: Filer[] = [
  { cik: '0000000001', ticker: 'EXA', title: 'EXAMPLE FOODS INC' },
  { cik: '0000000002', ticker: 'EXB-A', title: 'Example Foods International Ltd' },
  { cik: '0000000003', ticker: 'SMPL', title: 'Sample Motor Co /DE/' }
];

type XbrlRow = ReturnType<typeof point>;
const point = (start: string | undefined, end: string, val: number, form = '10-K', filed = end, accn = '0000000001-26-000001') => ({ ...(start ? { start } : {}), end, val, form, filed, accn });
const BODY: CompanyFactsBody = {
  facts: {
    'us-gaap': {
      // Left behind years ago: must not be mixed into the list in use.
      SalesRevenueNet: { units: { USD: [point('2016-10-01', '2017-09-30', 5)] } },
      RevenueFromContractWithCustomerExcludingAssessedTax: {
        units: {
          USD: [
            point('2024-10-01', '2025-09-30', 400, '10-K', '2025-11-01'),
            // The same year again in the next report, corrected.
            point('2024-10-01', '2025-09-30', 390, '10-K', '2026-11-01', '0000000001-26-000099'),
            point('2025-10-01', '2026-09-30', 500, '10-K', '2026-11-01', '0000000001-26-000099'),
            point('2025-10-01', '2025-12-31', 130, '10-Q', '2026-02-01'),
            point('2026-01-01', '2026-03-31', 110, '10-Q', '2026-05-01'),
            point('2025-10-01', '2026-03-31', 240, '10-Q', '2026-05-01'),
            point('2026-04-01', '2026-06-30', 120, '10-Q', '2026-08-01'),
            point('2025-10-01', '2026-06-30', 360, '10-Q', '2026-08-01')
          ]
        }
      },
      CashAndCashEquivalentsAtCarryingValue: { units: { USD: [point(undefined, '2025-09-30', 40), point(undefined, '2026-06-30', 45, '10-Q'), point(undefined, '2026-09-30', 50)] } },
      LongTermDebt: { units: { USD: [point(undefined, '2019-09-30', 9)] } }
    }
  }
};

describe('which company', () => {
  it('goes by ticker first, then by name, and never guesses', () => {
    expect(pickFiler('$exa', FILERS)?.cik).toBe('0000000001');
    expect(pickFiler('EXB.A', FILERS)?.ticker).toBe('EXB-A');
    expect(pickFiler('Sample Motor Company', FILERS)?.ticker).toBe('SMPL');
    expect(pickFiler('example', FILERS)?.ticker).toBe('EXA');
    expect(pickFiler('Unlisted Shop', FILERS)).toBeNull();
    expect(pickFiler('Sam', FILERS)).toBeNull();
  });
});

describe('the figures', () => {
  const facts = readFacts('0000000001', BODY);
  const revenue = facts.find((f) => f.key === 'revenue')!;

  it('takes the year as last corrected, with the filing it is from', () => {
    expect(revenue.annual.map((p) => [p.label, p.value])).toEqual([['Year to Sep 2025', 390], ['Year to Sep 2026', 500]]);
    expect(revenue.annual[0].url).toBe('https://www.sec.gov/Archives/edgar/data/1/000000000126000099/0000000001-26-000099-index.htm');
  });
  it('leaves half-years out of the quarters, and says when the fourth was worked out', () => {
    expect(revenue.quarterly.map((p) => [p.label, p.value, p.workedOut ?? false])).toEqual([
      ['Quarter to Dec 2025', 130, false],
      ['Quarter to Mar 2026', 110, false],
      ['Quarter to Jun 2026', 120, false],
      ['Quarter to Sep 2026', 140, true]
    ]);
  });
  it('a split does not look like a fall in earnings: the older years are put in today’s shares', () => {
    const usd = (rows: XbrlRow[]): CompanyFactsBody['facts'] => ({ 'us-gaap': { EarningsPerShareDiluted: { units: { 'USD/shares': rows } } } });
    const year = (y: number, val: number, filed: string) => point(`${y}-01-01`, `${y}-12-31`, val, '10-K', filed);
    const body: CompanyFactsBody = {
      facts: {
        ...usd([
          year(2020, 40, '2021-02-10'), year(2021, 44, '2022-02-10'), year(2022, 50, '2023-02-10'), year(2023, 55, '2024-02-10'),
          year(2022, 5, '2025-02-10'), year(2023, 5.5, '2025-02-10'), year(2024, 6.6, '2025-02-10')
        ]),
        dei: { EntityCommonStockSharesOutstanding: { units: { shares: [point(undefined, '2024-01-31', 100, '10-K', '2024-02-10'), point(undefined, '2025-01-31', 1_010, '10-K', '2025-02-10')] } } }
      }
    };
    const read = readFacts('0000000001', body);
    expect(read.find((f) => f.key === 'eps')!.annual.map((p) => p.value)).toEqual([4, 4.4, 5, 5.5, 6.6]);
    expect(read.find((f) => f.key === 'shares')!.quarterly.map((p) => p.value)).toEqual([1_000, 1_010]);
    expect(splitNote(body, read)).toBe('Figures per share and share counts from before a 10-for-1 share split (2025) are in today\'s shares');
    // One corrected figure is not a split.
    const once: CompanyFactsBody = { facts: usd([year(2022, 2, '2023-02-10'), year(2022, 1, '2024-02-10'), year(2023, 3, '2024-02-10')]) };
    expect(readFacts('0000000001', once)[0].annual.map((p) => p.value)).toEqual([1, 3]);
    expect(splitNote(once, readFacts('0000000001', once))).toBeUndefined();
  });
  it('a year of twelve and sixteen weeks keeps its long quarter', () => {
    const rows = [
      point('2025-09-01', '2025-11-23', 60, '10-Q', '2025-12-10'), point('2025-11-24', '2026-02-15', 65, '10-Q', '2026-03-10'), point('2026-02-16', '2026-05-10', 62, '10-Q', '2026-06-10'),
      point('2025-09-01', '2026-05-10', 187, '10-Q', '2026-06-10'), point('2025-09-01', '2026-08-30', 271, '10-K', '2026-10-10')
    ];
    const [fact] = readFacts('0000000001', { facts: { 'us-gaap': { Revenues: { units: { USD: rows } } } } });
    expect(fact.quarterly.map((p) => [p.value, p.workedOut ?? false])).toEqual([[60, false], [65, false], [62, false], [84, true]]);
  });
  it('drops a line the company stopped reporting', () => {
    expect(facts.map((f) => f.key)).toEqual(['revenue', 'cash']);
  });
});

const SUBMISSIONS = {
  name: 'Example Foods Inc',
  exchanges: ['Nasdaq'],
  sicDescription: 'Food',
  filings: {
    recent: {
      accessionNumber: ['0000000001-26-000120', '0000000001-26-000119', '0000000001-26-000099'],
      filingDate: ['2026-12-10', '2026-12-09', '2026-11-01'],
      reportDate: ['2026-12-09', '2026-12-08', '2026-09-30'],
      form: ['8-K', '4', '10-K/A'],
      items: ['2.02,9.01', '', ''],
      primaryDocument: ['news.htm', 'form4.xml', 'exa-20260930.htm']
    }
  }
};

describe('the filings', () => {
  it('says what each is in plain words and leaves insider trades out', () => {
    expect(readFilings('0000000001', SUBMISSIONS)).toEqual([
      { form: '8-K', what: 'News report', filed: '2026-12-10', period: '2026-12-09', about: ['Results'], url: 'https://www.sec.gov/Archives/edgar/data/1/000000000126000120/news.htm' },
      { form: '10-K/A', what: 'Annual report, corrected', filed: '2026-11-01', period: '2026-09-30', url: 'https://www.sec.gov/Archives/edgar/data/1/000000000126000099/exa-20260930.htm' }
    ]);
  });
});

describe('get_company_filings', () => {
  let sent: { url: URL; headers: Headers }[] = [];
  let down: RegExp | null = null;
  let figuresBody: CompanyFactsBody = BODY;
  beforeEach(() => {
    sent = [];
    down = null;
    figuresBody = BODY;
    vi.stubEnv('DATA_EGRESS_SECRET', '');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      sent.push({ url, headers: new Headers(init?.headers) });
      if (down?.test(url.href)) throw new TypeError('fetch failed');
      if (url.pathname.endsWith('/company_tickers.json')) return Response.json({ 0: { cik_str: 1, ticker: 'EXA', title: 'EXAMPLE FOODS INC' } });
      if (url.pathname.includes('/submissions/')) return Response.json(SUBMISSIONS);
      if (url.pathname.includes('/companyfacts/')) return Response.json(figuresBody);
      throw new Error(`unexpected ${url.href}`);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    __resetProviderUsage();
    __resetFilings();
  });

  it('gives a card, a text that compares with a year earlier, and the filings as sources', async () => {
    const out = await companyFilingsTool.execute({ company: 'Example Foods' });
    const data = out.artifacts?.[0].data as CompanyFilingsArtifact;
    expect(out.artifacts?.[0].type).toBe('company_filings');
    expect(data).toMatchObject({ name: 'Example Foods Inc', symbol: 'EXA', exchange: 'Nasdaq', stamp: { source: 'SEC EDGAR', at: '2026-12-10' } });
    expect(out.content).toContain('Revenue: Year to Sep 2026 500 USD (+28.2% from a year earlier)');
    expect(out.citations?.at(-1)?.url).toContain('sec.gov/edgar/browse');
    expect(sent.every((c) => /support@/.test(c.headers.get('user-agent') ?? ''))).toBe(true);
    // Asked again, everything is still here.
    const calls = sent.length;
    await companyFilingsTool.execute({ company: 'EXA' });
    expect(sent).toHaveLength(calls);
  });

  it('compares a quarter with the same quarter a year before, though earnings per share have no fourth one', async () => {
    const q = (start: string, end: string, val: number) => point(start, end, val, '10-Q', end);
    figuresBody = {
      facts: {
        'us-gaap': {
          EarningsPerShareDiluted: {
            units: {
              'USD/shares': [
                q('2025-01-01', '2025-03-31', 1), q('2025-04-01', '2025-06-30', 1.32), q('2025-07-01', '2025-09-30', 1.92),
                q('2026-01-01', '2026-03-31', 1.2), q('2026-04-01', '2026-06-30', 1.58), q('2026-07-01', '2026-09-30', 2.3)
              ]
            }
          }
        }
      }
    };
    expect((await companyFilingsTool.execute({ company: 'EXA' })).content).toContain('Quarter to Sep 2026 2.3 USD a share (+19.8% from a year earlier)');
    // No such quarter a year before: no comparison at all.
    __resetFilings();
    figuresBody = { facts: { 'us-gaap': { EarningsPerShareDiluted: { units: { 'USD/shares': [q('2025-10-01', '2025-12-31', 1), q('2026-01-01', '2026-03-31', 1), q('2026-04-01', '2026-06-30', 1), q('2026-07-01', '2026-09-30', 2)] } } } } };
    expect((await companyFilingsTool.execute({ company: 'EXA' })).content).toContain('Quarter to Sep 2026 2 USD a share.');
  });

  it('shows the filings when the figures do not come, and asks for them again next time', async () => {
    down = /companyfacts/;
    const out = await companyFilingsTool.execute({ company: 'EXA' });
    expect(out.artifacts?.[0].data).toMatchObject({ facts: [], filings: [{ form: '8-K' }, { form: '10-K/A' }] });
    expect(out.content).toContain('could not be read this time');
    down = null;
    __resetProviderUsage();
    expect(((await companyFilingsTool.execute({ company: 'EXA' })).artifacts?.[0].data as CompanyFilingsArtifact).facts).toHaveLength(2);
  });

  it('gives no figures for a company that does not file, or when the SEC is down', async () => {
    const none = await companyFilingsTool.execute({ company: 'Unlisted Shop' });
    expect(none).toMatchObject({ failure: 'empty', routes: [{ kind: 'compose' }, { kind: 'send' }] });
    expect(none.artifacts).toBeUndefined();
    __resetFilings();
    down = /./;
    const off = await companyFilingsTool.execute({ company: 'EXA' });
    expect(off).toMatchObject({ failure: 'provider', routes: [{ kind: 'retry_tool', tool: 'get_company_filings' }, { kind: 'send' }] });
    expect(off.content).not.toMatch(/fetch failed|\d/);
  });
});
