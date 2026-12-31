// What a US-listed company told its regulator: the figures it reported and the reports it filed, from SEC EDGAR.
//
// The SEC publishes these as open data for anyone to use, commercially too. It asks each program to name itself with a
// contact and to stay under ten requests a second (sec.gov/os/accessing-edgar-data); no key.
//
// Every figure keeps the filing it came from. Nothing is estimated; the one thing worked out here is a fourth quarter,
// which companies do not report on its own: the year less its first nine months, and it says so. After a share split the
// older figures per share are put in today's shares, so a split never looks like a fall in earnings; the card says so.

import type { CompanyFact, CompanyFactPoint, CompanyFiling, CompanyFilingsArtifact } from '../../../../apiTypes.js';
import { sharesSince, splitWords, splitsIn, yearChange, type ShareSplit } from '../../../../shared/companyFigures.js';
import { TtlCache, orStopped } from '../../lib/cache.js';
import { fetchJson, fetchTextCapped, HttpStatusError } from './http.js';
import type { ChatTool, ToolExecResult } from './types.js';

const HOUR = 3_600_000;
/** The SEC refuses a program that does not say who runs it. */
const AGENT = 'DreamStreamComicStudio/1.0 (+https://dreamstreamstudio.ai; support@dreamstreamstudio.ai)';
const headers = { 'User-Agent': AGENT };

// ------------------------------------------------------------------- which company ---

export interface Filer {
  cik: string;
  ticker: string;
  title: string;
}

const plain = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[.,'’&/\\]+/g, ' ')
    .replace(/\b(?:inc|incorporated|corp|corporation|co|company|companies|ltd|limited|plc|llc|lp|sa|ag|nv|se|holdings?|group|the|com|de|new)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The company meant: its ticker, or its name. The list runs from the largest company down, so the first match wins. */
export const pickFiler = (asked: string, filers: Filer[]): Filer | null => {
  const ticker = asked.trim().replace(/^\$/, '').toUpperCase().replace(/[./]/g, '-');
  const byTicker = filers.find((f) => f.ticker === ticker);
  if (byTicker) return byTicker;
  const name = plain(asked);
  if (name.length < 2) return null;
  return filers.find((f) => plain(f.title) === name) ?? filers.find((f) => `${plain(f.title)} `.startsWith(`${name} `)) ?? null;
};

const lists = new TtlCache<Filer[]>(24 * HOUR, 1);
const filers = (): Promise<Filer[]> =>
  lists.getOrSet('all', async () => {
    const body = await fetchJson<Record<string, { cik_str?: number; ticker?: string; title?: string }>>('https://www.sec.gov/files/company_tickers.json', { headers, timeoutMs: 8_000 });
    const all = Object.values(body ?? {}).flatMap((r) => (r?.cik_str && r.ticker && r.title ? [{ cik: String(r.cik_str).padStart(10, '0'), ticker: r.ticker.toUpperCase(), title: r.title }] : []));
    if (!all.length) throw new Error('sec.gov sent no company list');
    return all;
  });

// ------------------------------------------------------------------------ filings ---

/** What a form is, for people who never read one. The rest are left out: insider trades and fund notices drown the news. */
const FORMS: Record<string, string> = {
  '10-K': 'Annual report',
  '10-Q': 'Quarterly report',
  '8-K': 'News report',
  '20-F': 'Annual report (foreign company)',
  '40-F': 'Annual report (Canadian company)',
  '6-K': 'News report (foreign company)',
  'DEF 14A': 'Shareholder meeting papers',
  'S-1': 'Plan to sell shares to the public',
  'F-1': 'Plan to sell shares to the public',
  'S-4': 'Merger papers',
  'NT 10-K': 'Notice of a late annual report',
  'NT 10-Q': 'Notice of a late quarterly report',
  '25': 'Leaving the exchange',
  '15-12B': 'End of reporting'
};
/** The subjects of a news report, by the SEC's item numbers. */
const SUBJECTS: Record<string, string> = {
  '1.01': 'Major agreement signed',
  '1.02': 'Major agreement ended',
  '1.03': 'Bankruptcy',
  '1.05': 'Cyber incident',
  '2.01': 'Purchase or sale completed',
  '2.02': 'Results',
  '2.03': 'New borrowing',
  '2.04': 'Debt called early',
  '2.05': 'Restructuring',
  '2.06': 'Write-down',
  '3.01': 'Listing notice',
  '3.02': 'Shares sold privately',
  '4.01': 'Auditor changed',
  '4.02': 'Earlier accounts withdrawn',
  '5.01': 'Change of control',
  '5.02': 'Directors or executives changed',
  '5.03': 'Company rules changed',
  '5.07': 'Shareholder vote results',
  '7.01': 'Statement for investors',
  '8.01': 'Other news'
};

const folderOf = (cik: string, accession: string): string => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, '')}`;
const pageOf = (cik: string, accession: string): string => `${folderOf(cik, accession)}/${accession}-index.htm`;

interface Submissions {
  name?: string;
  tickers?: string[];
  exchanges?: (string | null)[];
  sicDescription?: string;
  filings?: {
    recent?: Partial<Record<'accessionNumber' | 'filingDate' | 'reportDate' | 'form' | 'items' | 'primaryDocument', string[]>>;
  };
}

/** The filings people look for, newest first. */
export const readFilings = (cik: string, body: Submissions, max = 60): CompanyFiling[] => {
  const recent = body.filings?.recent ?? {};
  const out: CompanyFiling[] = [];
  for (let i = 0; i < (recent.accessionNumber?.length ?? 0) && out.length < max; i++) {
    const form = recent.form?.[i] ?? '';
    const base = form.replace(/\/A$/, '');
    const accession = recent.accessionNumber![i];
    const filed = recent.filingDate?.[i];
    if (!FORMS[base] || !filed) continue;
    const about = (recent.items?.[i] ?? '').split(',').flatMap((n) => SUBJECTS[n.trim()] ?? []);
    const doc = recent.primaryDocument?.[i];
    out.push({
      form,
      what: form === base ? FORMS[base] : `${FORMS[base]}, corrected`,
      filed,
      ...(recent.reportDate?.[i] ? { period: recent.reportDate[i] } : {}),
      ...(about.length ? { about } : {}),
      url: doc ? `${folderOf(cik, accession)}/${doc.split('/').map(encodeURIComponent).join('/')}` : pageOf(cik, accession)
    });
  }
  return out;
};

// -------------------------------------------------------------------------- figures ---

interface XbrlPoint {
  start?: string;
  end?: string;
  val?: number;
  accn?: string;
  form?: string;
  filed?: string;
}
type Taxonomy = Record<string, { units?: Record<string, XbrlPoint[]> }>;
export interface CompanyFactsBody {
  facts?: Record<string, Taxonomy>;
}

interface FactSpec {
  key: CompanyFact['key'];
  label: string;
  /** A total over a period, or a level on a day. */
  over: 'period' | 'day';
  /** Its quarters add up to the year, so the fourth can be worked out. */
  adds?: true;
  /** Names companies file it under, the widest total first. */
  names: string[];
}
const FACTS: FactSpec[] = [
  { key: 'revenue', label: 'Revenue', over: 'period', adds: true, names: ['us-gaap:Revenues', 'us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax', 'us-gaap:RevenueFromContractWithCustomerIncludingAssessedTax', 'us-gaap:RevenuesNetOfInterestExpense', 'us-gaap:SalesRevenueNet', 'ifrs-full:Revenue'] },
  { key: 'net_income', label: 'Net income', over: 'period', adds: true, names: ['us-gaap:NetIncomeLoss', 'us-gaap:ProfitLoss', 'ifrs-full:ProfitLossAttributableToOwnersOfParent', 'ifrs-full:ProfitLoss'] },
  { key: 'operating_income', label: 'Operating income', over: 'period', adds: true, names: ['us-gaap:OperatingIncomeLoss', 'ifrs-full:ProfitLossFromOperatingActivities'] },
  { key: 'eps', label: 'Earnings per share', over: 'period', names: ['us-gaap:EarningsPerShareDiluted', 'us-gaap:EarningsPerShareBasic', 'ifrs-full:DilutedEarningsLossPerShare'] },
  { key: 'operating_cash_flow', label: 'Operating cash', over: 'period', names: ['us-gaap:NetCashProvidedByUsedInOperatingActivities', 'ifrs-full:CashFlowsFromUsedInOperatingActivities'] },
  { key: 'cash', label: 'Cash', over: 'day', names: ['us-gaap:CashAndCashEquivalentsAtCarryingValue', 'us-gaap:CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents', 'ifrs-full:CashAndCashEquivalents'] },
  { key: 'debt', label: 'Long-term debt', over: 'day', names: ['us-gaap:LongTermDebt', 'us-gaap:LongTermDebtNoncurrent', 'ifrs-full:NoncurrentBorrowings'] },
  { key: 'equity', label: 'Equity', over: 'day', names: ['us-gaap:StockholdersEquity', 'us-gaap:StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest', 'ifrs-full:Equity'] },
  { key: 'shares', label: 'Shares outstanding', over: 'day', names: ['dei:EntityCommonStockSharesOutstanding', 'us-gaap:CommonStockSharesOutstanding'] }
];

const YEARS = 6;
const QUARTERS = 9;
const daysIn = (p: XbrlPoint): number => (p.start && p.end ? Math.round((Date.parse(p.end) - Date.parse(p.start)) / 86_400_000) + 1 : 0);
const isYear = (p: XbrlPoint): boolean => daysIn(p) >= 350 && daysIn(p) <= 380;
// Retailers cut the year into twelve, twelve, twelve and sixteen or seventeen weeks (or the long one first).
const isQuarter = (p: XbrlPoint): boolean => daysIn(p) >= 80 && daysIn(p) <= 120;
const isNineMonths = (p: XbrlPoint): boolean => daysIn(p) >= 245 && daysIn(p) <= 290;
const monthOf = (day: string): string => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** One reading per period end: the one filed last, which is the corrected one when a company restated it. */
const latestByEnd = (points: XbrlPoint[]): XbrlPoint[] => {
  const byEnd = new Map<string, XbrlPoint>();
  for (const p of points) {
    const before = byEnd.get(p.end!);
    if (!before || (p.filed ?? '') >= (before.filed ?? '')) byEnd.set(p.end!, p);
  }
  return [...byEnd.values()].sort((a, b) => a.end!.localeCompare(b.end!));
};

const PER_SHARE = 'USD/shares';
/** Splits, read off the earnings per share: later reports give the same periods again in the new shares. */
const splitsOf = (body: CompanyFactsBody): ShareSplit[] => {
  for (const name of ['EarningsPerShareDiluted', 'EarningsPerShareBasic']) {
    const units = body.facts?.['us-gaap']?.[name]?.units ?? {};
    const found = splitsIn(units[PER_SHARE] ?? Object.values(units)[0] ?? []);
    if (found.length) return found;
  }
  return [];
};

const factOf = (cik: string, body: CompanyFactsBody, spec: FactSpec, splits: ShareSplit[]): CompanyFact | null => {
  // A company that changed the name it files a figure under has old readings in one list and new ones in another. The
  // list with the newest reading is the one in use; mixing them would join two different totals.
  let best: { unit: string; points: XbrlPoint[]; newest: string } | null = null;
  for (const name of spec.names) {
    const [taxonomy, concept] = name.split(':');
    for (const [unit, raw] of Object.entries(body.facts?.[taxonomy]?.[concept]?.units ?? {})) {
      const points = raw.filter((p) => typeof p.val === 'number' && Number.isFinite(p.val) && p.end && p.accn && (spec.over === 'day' || p.start));
      const newest = points.reduce((day, p) => (p.end! > day ? p.end! : day), '');
      if (newest && (!best || newest > best.newest)) best = { unit, points, newest };
    }
  }
  if (!best) return null;
  const { unit, points } = best;
  // In today's shares: a figure per share shrinks by the split, a number of shares grows by it.
  const inTodaysShares = (p: XbrlPoint): number => {
    const n = spec.key === 'eps' || spec.key === 'shares' ? sharesSince(splits, p.filed) : 1;
    return n === 1 ? p.val! : spec.key === 'eps' ? Number((p.val! / n).toFixed(4)) : p.val! * n;
  };
  const at = (p: XbrlPoint, label: string): CompanyFactPoint => ({ label, end: p.end!, value: inTodaysShares(p), form: p.form, url: pageOf(cik, p.accn!) });

  if (spec.over === 'day') {
    const days = latestByEnd(points);
    // The level at each year end: the days that closed an annual report's period.
    const yearEnds = latestByEnd(points.filter((p) => /^(10-K|20-F|40-F)/.test(p.form ?? '')));
    const lastDays = new Map<string, XbrlPoint>();
    for (const p of yearEnds) lastDays.set(p.end!.slice(0, 4), p);
    return {
      key: spec.key,
      label: spec.label,
      unit,
      annual: [...lastDays.values()].slice(-YEARS).map((p) => at(p, monthOf(p.end!))),
      quarterly: days.slice(-QUARTERS).map((p) => at(p, monthOf(p.end!)))
    };
  }

  const years = latestByEnd(points.filter(isYear));
  const quarters = latestByEnd(points.filter(isQuarter)).map((p) => at(p, `Quarter to ${monthOf(p.end!)}`));
  if (spec.adds) {
    for (const year of years) {
      if (quarters.some((q) => q.end === year.end)) continue;
      const nine = latestByEnd(points.filter((p) => isNineMonths(p) && p.start === year.start)).at(-1);
      if (nine) quarters.push({ ...at(year, `Quarter to ${monthOf(year.end!)}`), value: year.val! - nine.val!, workedOut: true });
    }
    quarters.sort((a, b) => a.end.localeCompare(b.end));
  }
  return {
    key: spec.key,
    label: spec.label,
    unit,
    annual: years.slice(-YEARS).map((p) => at(p, `Year to ${monthOf(p.end!)}`)),
    // Cash flows are reported from the start of the year only: a lone first quarter is not a line.
    quarterly: quarters.length > 2 ? quarters.slice(-QUARTERS) : []
  };
};

/** The figures worth a card, from the whole file. Old lines are dropped: a figure the company stopped reporting is history. */
export const readFacts = (cik: string, body: CompanyFactsBody): CompanyFact[] => {
  const splits = splitsOf(body);
  const all = FACTS.flatMap((spec) => factOf(cik, body, spec, splits) ?? []).filter((f) => f.annual.length || f.quarterly.length);
  const newest = (f: CompanyFact) => [f.annual.at(-1)?.end ?? '', f.quarterly.at(-1)?.end ?? ''].sort().at(-1)!;
  const latest = all.map(newest).sort().at(-1);
  if (!latest) return [];
  const limit = new Date(Date.parse(latest) - 500 * 86_400_000).toISOString().slice(0, 10);
  return all.filter((f) => newest(f) >= limit);
};

// ------------------------------------------------------------------------- one company ---

/** What was done to the figures per share, for the card's source line. Only splits inside the years shown. */
export const splitNote = (body: CompanyFactsBody, facts: CompanyFact[]): string | undefined => {
  const first = facts.filter((f) => f.key === 'eps' || f.key === 'shares').flatMap((f) => [f.annual[0]?.end ?? [], f.quarterly[0]?.end ?? []].flat()).sort()[0];
  const splits = first ? splitsOf(body).filter((s) => s.from > first) : [];
  return splits.length ? `Figures per share and share counts from before ${splits.map((s) => `${splitWords(s)} (${s.from.slice(0, 4)})`).join(' and ')} are in today's shares` : undefined;
};

type Profile = Omit<CompanyFilingsArtifact, 'stamp' | 'density' | 'facts'>;
const profiles = new TtlCache<Profile>(2 * HOUR, 200);
interface Figures {
  facts: CompanyFact[];
  splitNote?: string;
}
/** The figures file runs to several megabytes: only what a card needs is kept, and it changes four times a year. */
const figures = new TtlCache<Figures>(12 * HOUR, 120);
/** A few of these files at once would fill the server's memory: they are read one after the other. */
let reading: Promise<unknown> = Promise.resolve();

const readFigures = (cik: string): Promise<Figures> =>
  figures.getOrSet(cik, () => {
    const mine = reading.catch(() => undefined).then(async () => {
      try {
        const { text, truncated } = await fetchTextCapped(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, { headers, accept: 'application/json', maxBytes: 24_000_000, timeoutMs: 9_000 });
        if (truncated) throw new Error('the figures file was too large');
        const body = JSON.parse(text) as CompanyFactsBody;
        const facts = readFacts(cik, body);
        return { facts, splitNote: splitNote(body, facts) };
      } catch (err) {
        // 404 is an answer: funds and some new filers have no figures file.
        if (err instanceof HttpStatusError && err.status === 404) return { facts: [] };
        throw err;
      }
    });
    reading = mine;
    return mine;
  });

const readProfile = (filer: Filer): Promise<Profile> =>
  profiles.getOrSet(filer.cik, async () => {
    const body = await fetchJson<Submissions>(`https://data.sec.gov/submissions/CIK${filer.cik}.json`, { headers, timeoutMs: 8_000 });
    return {
      name: body.name || filer.title,
      symbol: filer.ticker,
      cik: filer.cik,
      ...(body.exchanges?.[0] ? { exchange: body.exchanges[0] } : {}),
      ...(body.sicDescription ? { industry: body.sicDescription } : {}),
      filings: readFilings(filer.cik, body),
      pageUrl: `https://www.sec.gov/edgar/browse/?CIK=${filer.cik}&owner=exclude`
    };
  });

/** `figures` is null when they could not be read this time; the filings still stand. */
const readCompany = async (filer: Filer): Promise<{ profile: Profile; figures: Figures | null }> => {
  const [profile, facts] = await Promise.allSettled([readProfile(filer), readFigures(filer.cik)]);
  if (profile.status === 'rejected') throw profile.reason;
  if (facts.status === 'rejected') console.warn(`[filings] no figures for ${filer.ticker}: ${(facts.reason as Error)?.message || 'failed'}`);
  return { profile: profile.value, figures: facts.status === 'fulfilled' ? facts.value : null };
};

/**
 * The days a US company told its results, newest first: its own news reports to the SEC with that subject. Empty for a
 * symbol that does not file there.
 */
export const resultsDays = async (ticker: string): Promise<{ date: string; url: string }[]> => {
  const filer = (await filers()).find((f) => f.ticker === ticker.toUpperCase().replace(/[./]/g, '-'));
  if (!filer) return [];
  const { filings } = await readProfile(filer);
  return filings.flatMap((f) => (f.form === '8-K' && f.about?.includes('Results') ? [{ date: f.filed, url: f.url }] : []));
};

/** Test helper. */
export const __resetFilings = (): void => {
  lists.clear();
  profiles.clear();
  figures.clear();
  reading = Promise.resolve();
};

// --------------------------------------------------------------------------- the tool ---

const big = (n: number, unit: string): string => {
  const a = Math.abs(n);
  const short = a >= 1e12 ? `${(n / 1e12).toFixed(2)}T` : a >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Number(n.toFixed(2)));
  return `${short} ${unit.replace('USD/shares', 'USD a share')}`;
};
const against = (points: CompanyFactPoint[]): string => {
  const pct = yearChange(points);
  return pct === undefined ? '' : ` (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% from a year earlier)`;
};

export const companyFilingsTool: ChatTool = {
  name: 'get_company_filings',
  description:
    'Get what a US-listed company officially reported to the SEC: revenue, net income, operating income, EPS, cash flow, cash, debt, equity and shares over the last years and quarters, plus its latest filings (10-K, 10-Q, 8-K…) with links. Use for "how much did X earn/sell", "X\'s revenue over the years", fundamentals, "latest 10-K/8-K of X", or to check a figure at its source. Every figure links to the filing it is from. US filers only (including foreign companies listed there). For the share price use get_stock.',
  parameters: {
    type: 'object',
    properties: {
      company: { type: 'string', description: 'Ticker or company name, e.g. "AAPL" or "Ford Motor".' },
      forms: { type: 'array', items: { type: 'string' }, description: 'Only these forms in the filings list, e.g. ["8-K"]. Omit for the ones that matter.' }
    },
    required: ['company']
  },
  execute: async (args, signal): Promise<ToolExecResult> => {
    const asked = String(args?.company ?? args?.symbol ?? '').trim().slice(0, 80);
    if (!asked) return { content: 'Name the company or its ticker.', failure: 'input' };
    const search = `Search the web for the latest financial results of ${asked}`;
    let company: Omit<CompanyFilingsArtifact, 'stamp' | 'density'>;
    let unread = false;
    let inShares: string | undefined;
    try {
      const filer = pickFiler(asked, await orStopped(filers(), signal));
      if (!filer) {
        return {
          content: `No company that files with the SEC goes by "${asked}". No card was shown. It may be private or listed only outside the US. Say so, and use web_search for its own reports. Do NOT give figures from memory.`,
          failure: 'empty',
          routes: [
            { kind: 'compose', label: 'Try another name', hint: 'Its ticker works best.', text: 'Show the SEC filings of ' },
            { kind: 'send', label: 'Search the web for it', text: search }
          ],
          notice: { level: 'warn', message: `No SEC filings for "${asked}".`, fix: 'Try its ticker, or search the web.' }
        };
      }
      const { profile, figures: read } = await orStopped(readCompany(filer), signal);
      company = { ...profile, facts: read?.facts ?? [] };
      unread = read === null;
      inShares = read?.splitNote;
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn(`[filings] ${asked}: ${(err as Error)?.message || 'failed'}`);
      return {
        content: `The SEC did not answer for "${asked}" right now. No card was shown. Say so in one line. Do NOT give figures from memory.`,
        failure: 'provider',
        routes: [
          { kind: 'retry_tool', label: 'Try again now', hint: 'Reads the filings again, here.', tool: 'get_company_filings', args: { company: asked } },
          { kind: 'send', label: 'Search the web for it', text: search }
        ],
        notice: { level: 'warn', message: 'The SEC filings are not available right now.', fix: 'Try again in a minute.' }
      };
    }
    const wanted = (Array.isArray(args?.forms) ? args.forms : []).map((f) => String(f).trim().toUpperCase()).filter(Boolean);
    const matching = wanted.length ? company.filings.filter((f) => wanted.includes(f.form.replace(/\/A$/, ''))) : company.filings;
    const shown = (matching.length ? matching : company.filings).slice(0, 12);
    const data: CompanyFilingsArtifact = {
      ...company,
      filings: shown,
      stamp: { source: 'SEC EDGAR', url: company.pageUrl, ...(shown[0] ? { at: shown[0].filed } : {}), note: ['As reported by the company', inShares].filter(Boolean).join('. ') }
    };
    const figureLines = company.facts.map((f) => {
      const [year, quarter] = [f.annual.at(-1), f.quarterly.at(-1)];
      return `${f.label}: ${[
        year && `${year.label} ${big(year.value, f.unit)}${against(f.annual)}`,
        quarter && quarter.end !== year?.end && `${quarter.label} ${big(quarter.value, f.unit)}${against(f.quarterly)}`
      ].filter(Boolean).join('; ')}`;
    });
    return {
      content: [
        `${company.name} (${company.symbol}), from its own SEC filings.`,
        figureLines.length ? `${figureLines.join('. ')}.` : unread ? 'Its figures could not be read this time: say so and do NOT give figures from memory.' : 'The SEC has no figures file for it: do NOT give figures.',
        inShares ? `${inShares}: the older reports themselves print other numbers.` : '',
        wanted.length && !matching.length ? `No recent ${wanted.join(' or ')}; the latest filings are shown instead.` : '',
        shown.length ? `Latest filings: ${shown.slice(0, 6).map((f) => `${f.form} ${f.filed}${f.about?.length ? ` (${f.about.join(', ')})` : ''}`).join('; ')}.` : 'No recent filings.',
        'The card shows the figures over time and links every filing: add what changed and why it matters, not the list again.'
      ].filter(Boolean).join(' '),
      artifacts: [{ type: 'company_filings', data }],
      ...(unread ? { notice: { level: 'info' as const, message: 'The reported figures could not be read this time. The filings are shown.', fix: 'Refresh the card in a minute.' } } : {}),
      citations: [
        ...shown.filter((f) => /^(10-[KQ]|20-F|40-F)/.test(f.form)).slice(0, 2).map((f) => ({ url: f.url, title: `${company.name}: ${f.what.toLowerCase()}, filed ${f.filed}`, publishedAt: f.filed })),
        { url: company.pageUrl, title: `${company.name} at the SEC` }
      ]
    };
  }
};

export const FILING_TOOLS: ChatTool[] = [companyFilingsTool];
