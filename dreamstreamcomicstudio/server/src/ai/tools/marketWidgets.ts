// Live finance widget tools — the server half of the finance widget set (ticker
// tape, fear & greed, yield curve, live-priced portfolio, currency converter).
// Every figure comes from a named source at call time and says how old it is, so all of these are
// refresh-whitelisted (REFRESHABLE_TOOLS): the client can re-run the exact call to
// update the widget in place, and a live_monitor reads it again on Refresh or a return.
//
// Sources (all public, no key):
//  - quotes:      stocks.ts: Yahoo Finance, then a backup by kind of asset, then the last price read with its time
//  - sentiment:   alternative.me (crypto, once a day); the index for shares is CNN's and only linked
//  - yield curve: US Treasury daily par-yield XML feed; FRED (with a key) when that feed is slow or down
//  - FX:          fx.ts (central bank reference rates, with an open file as backup)

import type { ChatTool } from './types.js';
import type {
  DataStamp,
  TickerTapeArtifact,
  MarketSentimentArtifact,
  SentimentGauge,
  YieldCurveArtifact,
  YieldCurvePoint,
  YieldCurveSnapshot,
  PortfolioArtifact,
  PortfolioPosition,
  CurrencyConverterArtifact,
  StockComparisonArtifact,
  StockComparisonSeries,
  StockRange
} from '../../../../apiTypes.js';
import { getLightQuotes, getStockRanges, getYear, marketSymbol, staleLine } from './stocks.js';
import { yahooCompany } from './yahoo.js';
import { INDEX_IN, paidInYear, pastValue, rateMove, type HeldYear } from './portfolioPast.js';
import { evenRange } from '../../../../shared/priceHistory.js';
import { fredEnabled, fredSeries, fredSeriesUrl } from './fred.js';
import { notAnswered } from './sourceAnswers.js';
import { keptStamp, stampAt, stampText, stampTogether } from './stamp.js';
import { fetchJson, fetchText } from './http.js';
import { FX_OPEN_SOURCE, fxCitations, fxNumber, isCurrencyCode, latestRates, rateHistory, type FxPoint } from './fx.js';
import { TtlCache, orStopped } from '../../lib/cache.js';

const MAX_SYMBOLS = 12;

const strArg = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Accept symbols as an array OR a comma/space separated string (models do both). */
const symbolList = (v: unknown): string[] => {
  const raw = Array.isArray(v)
    ? v.map((s) => String(s))
    : typeof v === 'string'
      ? v.split(/[,\s]+/)
      : [];
  return [...new Set(raw.map((s) => s.trim()).filter(Boolean))].slice(0, MAX_SYMBOLS);
};

/** "+1.20%", or words when the change is not known: never a zero. */
const pct = (n: number | undefined, digits = 2): string => (n === undefined ? 'change not known' : `${n >= 0 ? '+' : ''}${n.toFixed(digits)}%`);

// ------------------------------------------------------------------ ticker tape ---

const DEFAULT_TAPE = ['^GSPC', '^IXIC', '^DJI', 'GC=F', 'CL=F', 'BTC-USD', 'EURUSD=X'];

export const tickerTapeTool: ChatTool = {
  name: 'get_ticker_tape',
  description:
    'Build a LIVE multi-asset ticker tape — a scrolling market strip of quotes (price, day change, sparkline) for a set of symbols. Use it when the user wants several prices at a glance ("how are markets doing", a watchlist strip, "my tickers"), as the moving-headline companion to a dashboard. Pass tickers or plain names ("gold", "S&P 500", "bitcoin"); omit symbols for a default market tape (indices, gold, oil, BTC, EURUSD). For ONE asset in depth use get_stock instead.',
  parameters: {
    type: 'object',
    properties: {
      symbols: {
        type: 'array',
        items: { type: 'string' },
        description: 'Tickers or asset names, e.g. ["AAPL", "gold", "BTC-USD"]. Omit for the default market tape.'
      },
      title: { type: 'string', description: 'Optional strip label, e.g. "My watchlist".' }
    }
  },
  execute: async (args, signal) => {
    const symbols = symbolList(args?.symbols);
    const want = symbols.length ? symbols : DEFAULT_TAPE;
    const { quotes: items, missing } = await getLightQuotes(want, signal);
    if (!items.length) {
      return {
        content: 'No source has prices for the ticker tape right now. No card was shown. Say that in one line and do NOT invent prices or give them from memory.',
        failure: 'provider' as const,
        notice: { level: 'warn' as const, message: 'No live prices right now.', fix: 'Try again in a minute.' }
      };
    }
    const stamp = stampTogether(items.map((i) => i.stamp));
    const data: TickerTapeArtifact = {
      title: strArg(args?.title),
      items,
      ...(missing.length ? { missing } : {}),
      asOf: new Date().toISOString()
    };
    const line = items.map((i) => `${i.symbol} ${i.price.toFixed(2)} (${pct(i.changePercent)})`).join(' · ');
    return {
      content: [
        `Ticker tape (${items.length} assets), change since the previous close: ${line}.`,
        stampText(stamp),
        staleLine(items),
        missing.length ? `No price for ${missing.join(', ')}: say so, and do not give one.` : '',
        'The strip is shown to the user: add one short read on the day, not a restatement.'
      ].filter(Boolean).join(' '),
      artifacts: [{ type: 'ticker_tape', data }],
      ...(missing.length ? { notice: { level: 'info' as const, message: `No price for ${missing.join(', ')} right now.` } } : {})
    };
  }
};

// ------------------------------------------------------------- market sentiment ---

// One index, for crypto, set once a day. The well-known one for shares is CNN's: it turns programs away and has no terms
// for showing it elsewhere, so it is linked and never read.
const ALT_FNG = 'https://api.alternative.me/fng/?limit=366';
const ALT_PAGE = 'https://alternative.me/crypto/fear-and-greed-index/';
const CNN_PAGE = 'https://www.cnn.com/markets/fear-and-greed';
const STOCKS_ELSEWHERE = `For shares there is no figure here: the index people know is CNN's and stands on its own page, ${CNN_PAGE}. Give that link, and do not give a number for it. What can be shown for shares is the VIX, how much movement traders expect (get_stock with ^VIX).`;
const showVix = { kind: 'send' as const, label: 'Show how nervous share traders are', hint: 'The VIX: how much movement they expect.', text: 'Show me the VIX volatility index' };

const cryptoSentiment = async (signal?: AbortSignal): Promise<{ gauge: SentimentGauge; day?: string }> => {
  const data = await fetchJson<{ data?: { value?: string; value_classification?: string; timestamp?: string }[] }>(ALT_FNG, { signal });
  // Newest first. The day comes from its own time, so a missing day never moves "1 week ago" to another one.
  const rows = (data.data ?? []).flatMap((r) => {
    const score = r.value?.trim() ? Number(r.value) : NaN;
    const at = Number(r.timestamp) * 1000;
    return Number.isFinite(score) ? [{ score, words: r.value_classification, at: Number.isFinite(at) && at > 0 ? at : undefined }] : [];
  });
  const latest = rows[0];
  if (!latest) throw new Error('no index in the answer');
  const before = (days: number, label: string) => {
    const hit = latest.at === undefined ? undefined : rows.find((r) => r.at !== undefined && Math.round((latest.at! - r.at) / DAY_MS) === days);
    return hit ? [{ label, score: hit.score }] : [];
  };
  const history = rows.slice(0, 31).map((r) => r.score).reverse();
  // Every day of the last three months, and one a week before that: a year stays small in a saved chat.
  const days = rows
    .flatMap((r) => (r.at === undefined ? [] : [{ date: new Date(r.at).toISOString().slice(0, 10), score: Math.round(r.score) }]))
    .filter((_, i) => i <= 92 || i % 7 === 0)
    .reverse();
  const previous = [...before(1, '1 day before'), ...before(7, '1 week before'), ...before(30, '1 month before')];
  return {
    gauge: {
      market: 'crypto',
      score: Math.round(latest.score),
      rating: latest.words || 'Neutral',
      ...(previous.length ? { previous } : {}),
      ...(history.length > 1 ? { history } : {}),
      ...(days.length > 1 ? { days } : {})
    },
    ...(latest.at !== undefined ? { day: new Date(latest.at).toISOString().slice(0, 10) } : {})
  };
};

export const marketSentimentTool: ChatTool = {
  name: 'get_market_sentiment',
  description:
    'Get the crypto Fear & Greed index (alternative.me; 0 is fear, 100 is greed): today\'s figure, the past weeks, and how it moved. It is set once a day. Use it when the user asks about market mood, fear and greed, or whether the crypto market is nervous. For SHARES this app has no such index: the answer gives the link to CNN\'s own page, and get_stock with ^VIX shows how much movement traders expect.',
  parameters: {
    type: 'object',
    properties: {
      market: {
        type: 'string',
        enum: ['stocks', 'crypto', 'both'],
        description: 'What was asked about. Default "both": the crypto index, and the link for shares.'
      }
    }
  },
  execute: async (args, signal) => {
    const market = strArg(args?.market) ?? 'both';
    if (market === 'stocks') {
      return {
        content: `No card was shown. ${STOCKS_ELSEWHERE}`,
        failure: 'not_configured' as const,
        notice: { level: 'info' as const, message: 'The fear and greed index for shares is on CNN\'s own page, and it cannot be shown here.' },
        citations: [{ url: CNN_PAGE, title: 'CNN Fear & Greed Index' }],
        nextStep: { title: 'See the mood of the share market', reason: 'The index is CNN\'s, on its own page.', routes: [showVix] }
      };
    }
    try {
      const { gauge, day } = await cryptoSentiment(signal);
      const stamp = stampAt({ source: 'alternative.me', url: ALT_PAGE, at: day });
      const data: MarketSentimentArtifact = {
        ...(day ? { asOf: `${day}T00:00:00.000Z` } : {}),
        stamp,
        gauges: [gauge],
        sources: [{ name: 'alternative.me', url: ALT_PAGE }]
      };
      const was = gauge.previous?.map((p) => `${p.label}: ${p.score}`).join(', ');
      return {
        content: [
          `Crypto fear and greed index: ${gauge.score} of 100 (${gauge.rating}).${was ? ` ${was}.` : ''}`,
          stampText(stamp),
          market === 'both' ? STOCKS_ELSEWHERE : '',
          'A gauge card is shown: add one short read on how it moved, not a restatement.'
        ].filter(Boolean).join(' '),
        artifacts: [{ type: 'market_sentiment', data }],
        citations: [{ url: ALT_PAGE, title: 'Crypto Fear & Greed Index, alternative.me' }]
      };
    } catch (err) {
      return notAnswered({ source: 'The fear and greed index', title: 'See the mood of the crypto market', search: 'crypto fear and greed index today', tool: 'get_market_sentiment', args: { market } }, err, signal);
    }
  }
};

// ----------------------------------------------------------------- yield curve ---

const TREASURY_XML = (yyyymm: string) =>
  `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value_month=${yyyymm}`;

const MATURITIES: { field: string; label: string; years: number }[] = [
  { field: 'BC_1MONTH', label: '1M', years: 1 / 12 },
  { field: 'BC_1_5MONTH', label: '1.5M', years: 1.5 / 12 },
  { field: 'BC_2MONTH', label: '2M', years: 2 / 12 },
  { field: 'BC_3MONTH', label: '3M', years: 0.25 },
  { field: 'BC_4MONTH', label: '4M', years: 4 / 12 },
  { field: 'BC_6MONTH', label: '6M', years: 0.5 },
  { field: 'BC_1YEAR', label: '1Y', years: 1 },
  { field: 'BC_2YEAR', label: '2Y', years: 2 },
  { field: 'BC_3YEAR', label: '3Y', years: 3 },
  { field: 'BC_5YEAR', label: '5Y', years: 5 },
  { field: 'BC_7YEAR', label: '7Y', years: 7 },
  { field: 'BC_10YEAR', label: '10Y', years: 10 },
  { field: 'BC_20YEAR', label: '20Y', years: 20 },
  { field: 'BC_30YEAR', label: '30Y', years: 30 }
];

interface CurveRow {
  date: string;
  yields: Record<string, number>;
}

/** Parse the Treasury par-yield XML feed (regex-based — the feed is flat OData). */
export const parseTreasuryXml = (xml: string): CurveRow[] => {
  const rows: CurveRow[] = [];
  const props = xml.match(/<m:properties[^>]*>[\s\S]*?<\/m:properties>/g) ?? [];
  for (const block of props) {
    const dateMatch = block.match(/<d:NEW_DATE[^>]*>([^<]+)</);
    if (!dateMatch) continue;
    const date = dateMatch[1].slice(0, 10);
    const yields: Record<string, number> = {};
    const re = /<d:(BC_[A-Z0-9_]+)[^>]*>([\d.]+)</g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(block)) !== null) {
      const v = Number(m[2]);
      if (Number.isFinite(v)) yields[m[1]] = v;
    }
    if (Object.keys(yields).length) rows.push({ date, yields });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
};

const toSnapshot = (row: CurveRow): YieldCurveSnapshot => ({
  date: row.date,
  points: MATURITIES.flatMap(({ field, label, years }): YieldCurvePoint[] =>
    typeof row.yields[field] === 'number' ? [{ label, years, yieldPct: row.yields[field] }] : []
  )
});

const yyyymmOf = (d: Date): string => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

const DAY_MS = 86_400_000;
const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

// The Treasury feed takes about six seconds a month and gains one row a working day. A month that is over never
// changes again, so it is kept for good; the running one is read again after an hour.
const finishedMonths = new Map<string, CurveRow[]>();
const runningMonths = new TtlCache<CurveRow[]>(60 * 60_000, 4);
/** Read again for a few days after a month ends: its last row is published late. */
const isFinished = (yyyymm: string, now: number): boolean => Date.UTC(Number(yyyymm.slice(0, 4)), Number(yyyymm.slice(4)), 4) < now;

const fetchCurveMonth = (yyyymm: string): Promise<CurveRow[]> => {
  const done = finishedMonths.get(yyyymm);
  if (done) return Promise.resolve(done);
  return runningMonths.getOrSet(yyyymm, async () => {
    const rows = parseTreasuryXml(await fetchText(TREASURY_XML(yyyymm), { timeoutMs: 15_000, accept: 'application/xml, text/xml' }));
    if (rows.length && isFinished(yyyymm, Date.now())) finishedMonths.set(yyyymm, rows);
    return rows;
  });
};

/** The row closest to a day, when one lies within ten days of it. */
const closestTo = (rows: CurveRow[], target: string): CurveRow | undefined => {
  const gap = (r: CurveRow) => Math.abs(Date.parse(r.date) - Date.parse(target));
  const best = rows.reduce<CurveRow | undefined>((near, r) => (!near || gap(r) < gap(near) ? r : near), undefined);
  return best && gap(best) <= 10 * DAY_MS ? best : undefined;
};

interface CurveRead {
  latest: CurveRow;
  monthAgo?: CurveRow;
  yearAgo?: CurveRow;
  /** Comparison lines that could not be read, for people. */
  missing: string[];
  source: { source: string; url: string };
}
const readFrom = (rows: CurveRow[], source: CurveRead['source']): CurveRead => {
  const latest = rows.at(-1);
  if (!latest) throw new Error(`${source.source} returned no yields`);
  const at = Date.parse(latest.date);
  const monthAgo = closestTo(rows.filter((r) => r.date < latest.date), isoDay(at - 30 * DAY_MS));
  const yearAgo = closestTo(rows, isoDay(at - 365 * DAY_MS));
  return { latest, monthAgo, yearAgo, missing: [...(monthAgo ? [] : ['1 month ago']), ...(yearAgo ? [] : ['1 year ago'])], source };
};

const curveFromTreasury = async (now: number): Promise<CurveRead> => {
  const today = new Date(now);
  // The running month can be empty in its first days, so the month before is read with it; all three in parallel.
  const months = [now - 365 * DAY_MS, Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 15), now].map((t) => yyyymmOf(new Date(t)));
  const [year, before, running] = await Promise.allSettled(months.map(fetchCurveMonth));
  // Without the running month the newest row would be last month's: another source may have today's.
  if (running.status === 'rejected') throw running.reason;
  return readFrom([year, before, running].flatMap((r) => (r.status === 'fulfilled' ? r.value : [])), {
    source: 'US Treasury',
    url: 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates'
  });
};

/** The same yields as the Federal Reserve republishes them (release H.15), one series per maturity. */
const FRED_YIELDS: [string, string][] = [
  ['DGS1MO', 'BC_1MONTH'], ['DGS3MO', 'BC_3MONTH'], ['DGS6MO', 'BC_6MONTH'], ['DGS1', 'BC_1YEAR'], ['DGS2', 'BC_2YEAR'], ['DGS3', 'BC_3YEAR'],
  ['DGS5', 'BC_5YEAR'], ['DGS7', 'BC_7YEAR'], ['DGS10', 'BC_10YEAR'], ['DGS20', 'BC_20YEAR'], ['DGS30', 'BC_30YEAR']
];
const curveFromFred = async (): Promise<CurveRead> => {
  if (!fredEnabled()) throw new Error('FRED is not set up');
  const series = await Promise.allSettled(FRED_YIELDS.map(([id]) => fredSeries(id, { limit: 270, timeoutMs: 7_000 })));
  const byDay = new Map<string, Record<string, number>>();
  series.forEach((r, i) => {
    if (r.status === 'fulfilled') for (const o of r.value) byDay.set(o.date, { ...byDay.get(o.date), [FRED_YIELDS[i][1]]: o.value });
  });
  // A day with only a few maturities is a day still being filled in.
  const rows = [...byDay].filter(([, y]) => Object.keys(y).length >= 8 && y.BC_2YEAR && y.BC_10YEAR).map(([date, yields]) => ({ date, yields }));
  return readFrom(rows.sort((a, b) => a.date.localeCompare(b.date)), { source: 'FRED (Federal Reserve H.15)', url: fredSeriesUrl('DGS10') });
};

/** The Treasury gets this long alone before the backup is asked as well. */
const BACKUP_AFTER_MS = 4_000;

/** The first complete curve. When neither source has a complete one: the newest of what they sent. */
const readCurve = async (): Promise<CurveRead> => {
  const treasury = curveFromTreasury(Date.now()).catch(() => null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alone = await Promise.race([
    treasury,
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), BACKUP_AFTER_MS);
    })
  ]);
  clearTimeout(timer);
  if (alone && !alone.missing.length) return alone;
  const both = [treasury, curveFromFred().catch(() => null)];
  try {
    return await Promise.any(
      both.map(async (read) => {
        const curve = await read;
        if (!curve || curve.missing.length) throw new Error('not complete');
        return curve;
      })
    );
  } catch {
    const partial = (await Promise.all(both)).filter((c): c is CurveRead => c !== null);
    const [best] = partial.sort((a, b) => b.latest.date.localeCompare(a.latest.date) || a.missing.length - b.missing.length);
    if (best) return best;
    throw new Error('neither the Treasury feed nor FRED answered');
  }
};

/** A year of the gap between ten and two years. FRED publishes it as a series of its own; without a key there is none. */
const readGap = async (): Promise<YieldCurveArtifact['gapHistory']> => {
  if (!fredEnabled()) return undefined;
  const days = (await fredSeries('T10Y2Y', { limit: 260, timeoutMs: 5_000 })).map((o) => ({ date: o.date, close: o.value })).reverse();
  return days.length > 10 ? evenRange(days, 60).map((p) => ({ date: p.date, value: Number(p.close.toFixed(2)) })) : undefined;
};

const curves = new TtlCache<CurveRead>(30 * 60_000, 1);
let lastCurve: CurveRead | undefined;
/** Test helper. */
export const __resetYieldCurve = (): void => {
  finishedMonths.clear();
  runningMonths.clear();
  curves.clear();
  lastCurve = undefined;
};

export const yieldCurveTool: ChatTool = {
  name: 'get_yield_curve',
  description:
    'Get the US Treasury yield curve (daily par yields, 1M–30Y) with comparison snapshots from ~1 month and ~1 year ago, the 10Y−2Y spread and an inversion flag. Use whenever the user asks about the yield curve, treasury yields, curve inversion, rates across maturities, or recession signals from rates. Renders a morphing curve chart; explain the shape and what changed, not the raw numbers.',
  parameters: { type: 'object', properties: {} },
  execute: async (_args, signal) => {
    let read: CurveRead;
    let kept = false;
    try {
      read = curves.get('us') ?? (await orStopped(readCurve(), signal));
      // An incomplete curve is shown, and asked for again next time.
      if (!read.missing.length) curves.set('us', read);
      lastCurve = read;
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn(`[yield-curve] ${(err as Error)?.message || 'failed'}`);
      if (!lastCurve) {
        return {
          content: 'No source has the Treasury yield curve right now. No card was shown. Say so in one line; do NOT recite remembered yields.',
          failure: 'provider' as const,
          notice: { level: 'warn' as const, message: 'The Treasury yields are not available right now.', fix: 'Try again in a few minutes.' }
        };
      }
      read = lastCurve;
      kept = true;
    }
    const latest = toSnapshot(read.latest);
    const gapHistory = kept ? undefined : await orStopped(readGap().catch(() => undefined), signal);
    const of = (label: string) => latest.points.find((p) => p.label === label)?.yieldPct;
    const y10 = of('10Y');
    const y2 = of('2Y');
    const spread = y10 !== undefined && y2 !== undefined ? Number((y10 - y2).toFixed(2)) : undefined;
    const published = stampAt({ ...read.source, at: latest.date });
    const stamp = kept ? keptStamp(published) : published;
    const data: YieldCurveArtifact = {
      latest,
      monthAgo: read.monthAgo && toSnapshot(read.monthAgo),
      yearAgo: read.yearAgo && toSnapshot(read.yearAgo),
      ...(read.missing.length ? { missing: read.missing } : {}),
      ...(gapHistory ? { gapHistory } : {}),
      stamp,
      spread10y2y: spread,
      inverted: spread !== undefined ? spread < 0 : undefined
    };
    const [short, long] = [latest.points[0], latest.points.at(-1)];
    const ends = `${short?.label} ${short?.yieldPct}% → 10Y ${y10 ?? '—'}% → ${long?.label} ${long?.yieldPct}%`;
    return {
      content: [
        `US Treasury par yield curve as of ${latest.date}: ${ends}. 10Y−2Y spread ${spread !== undefined ? `${spread > 0 ? '+' : ''}${spread} pp${spread < 0 ? ' (INVERTED)' : ''}` : 'n/a'}.`,
        stampText(stamp),
        read.missing.length ? `No comparison with ${read.missing.join(' or ')} this time: do not describe one.` : '',
        'A morphing curve card is shown to the user — read the SHAPE (steepening/flattening/inversion) and what changed, do not list every maturity.'
      ].filter(Boolean).join(' '),
      artifacts: [{ type: 'yield_curve', data }],
      citations: [{ url: read.source.url, title: `${read.source.source}: daily Treasury par yields` }]
    };
  }
};

// ------------------------------------------------------------------- portfolio ---

interface HoldingArg {
  symbol: string;
  shares?: number;
  costBasis?: number;
}

const coerceHoldings = (v: unknown): HoldingArg[] => {
  if (!Array.isArray(v)) return [];
  return v
    .flatMap((h) => {
      if (typeof h === 'string') return [{ symbol: h.trim() }];
      if (!h || typeof h !== 'object') return [];
      const r = h as Record<string, unknown>;
      const symbol = strArg(r.symbol);
      if (!symbol) return [];
      const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : undefined);
      return [{ symbol, shares: num(r.shares), costBasis: num(r.costBasis) }];
    })
    .slice(0, MAX_SYMBOLS);
};

export const portfolioTool: ChatTool = {
  name: 'build_portfolio',
  description:
    "Build a LIVE-priced portfolio card from the user's holdings. Pass each holding's symbol with optional shares and per-share costBasis; the SERVER fetches live quotes and computes value, day P&L, total P&L and allocation weights — never compute these yourself. Use whenever the user lists holdings/positions ('I own 10 AAPL and 5 NVDA…'), asks how their portfolio is doing, or wants an allocation view. Renders a portfolio hero with allocation donut and holdings table.",
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Optional card title, e.g. "Retirement portfolio".' },
      currency: { type: 'string', description: 'Currency to add everything up in, e.g. "EUR". Only when the user names one; otherwise the currency most positions trade in.' },
      holdings: {
        type: 'array',
        description: 'The positions. shares/costBasis optional (watch-only entries are fine).',
        items: {
          type: 'object',
          properties: {
            symbol: { type: 'string', description: 'Ticker or asset name, e.g. "AAPL", "gold", "BTC-USD".' },
            shares: { type: 'number', description: 'Quantity held.' },
            costBasis: { type: 'number', description: 'Average cost per share/unit, in the currency it trades in (pounds, not pence).' }
          },
          required: ['symbol']
        }
      }
    },
    required: ['holdings']
  },
  execute: async (args, signal) => {
    const holdings = coerceHoldings(args?.holdings);
    if (!holdings.length) return { content: 'No usable holdings were provided (each needs at least a symbol).' };
    // The year first: its days serve the small lines of the quotes too, which then need no window of their own.
    const heldSymbols = [...new Set(holdings.flatMap((h) => (h.shares !== undefined ? [marketSymbol(h.symbol)] : [])))];
    const years = new Map((await Promise.all(heldSymbols.map(async (s) => [s, await getYear(s, signal)] as const))).flatMap(([s, y]) => (y ? [[s, y] as const] : [])));
    const { quotes, missing } = await getLightQuotes(holdings.map((h) => h.symbol), signal);
    const priced = new Map(quotes.map((q) => [q.symbol, q]));
    const positions: PortfolioPosition[] = holdings.flatMap((h): PortfolioPosition[] => {
      const q = priced.get(marketSymbol(h.symbol));
      if (!q) return [];
      const held = h.shares !== undefined;
      return [
        {
          symbol: q.symbol,
          name: q.name,
          shares: h.shares,
          costBasis: h.costBasis,
          price: q.price,
          ...(q.change !== undefined ? { change: q.change, changePercent: q.changePercent } : {}),
          currency: q.currency,
          stamp: q.stamp,
          value: held ? h.shares! * q.price : undefined,
          dayPnl: held && q.change !== undefined ? h.shares! * q.change : undefined,
          totalPnl: held && h.costBasis !== undefined ? (q.price - h.costBasis) * h.shares! : undefined,
          totalPnlPercent: h.costBasis ? ((q.price - h.costBasis) / h.costBasis) * 100 : undefined,
          spark: q.spark
        }
      ];
    });
    if (!positions.length) {
      return {
        content: 'No source has a price for any of the holdings right now. No card was shown. Say that in one line and do NOT invent prices or give them from memory.',
        failure: 'provider' as const,
        notice: { level: 'warn' as const, message: 'No live prices for these holdings right now.', fix: 'Try again in a minute.' }
      };
    }

    // Money in different currencies is never added up as if it were one: each position is turned into the total's
    // currency at a published rate, and one without a rate stays out of the total and is named.
    const valued = positions.filter((p) => p.value !== undefined);
    const used = valued.map((p) => p.currency ?? 'USD');
    const wantedCurrency = strArg(args?.currency)?.toUpperCase();
    const totalIn =
      wantedCurrency && isCurrencyCode(wantedCurrency)
        ? wantedCurrency
        : ([...new Set(used)].sort((a, b) => used.filter((c) => c === b).length - used.filter((c) => c === a).length)[0] ?? positions[0].currency ?? 'USD');
    const others = [...new Set(used)].filter((c) => c !== totalIn);
    const fx = others.length ? await latestRates(totalIn, others, signal).catch(() => null) : null;
    /** What one unit of a currency is worth in the total's currency. */
    const worth = (currency: string | undefined): number | undefined => {
      const c = currency ?? 'USD';
      const rate = fx?.rates[c];
      return c === totalIn ? 1 : rate ? 1 / rate : undefined;
    };
    const counted = valued.filter((p) => worth(p.currency) !== undefined);
    const sum = (of: (p: PortfolioPosition) => number | undefined, over = counted) =>
      over.reduce((total, p) => total + (of(p) ?? 0) * (worth(p.currency) as number), 0);
    const totalValue = sum((p) => p.value);
    for (const p of counted) p.weightPct = totalValue > 0 ? (((p.value as number) * (worth(p.currency) as number)) / totalValue) * 100 : undefined;
    // One position without a day change would make the total for the day look complete when it is not.
    const totalDay = counted.length && counted.every((p) => p.dayPnl !== undefined) ? sum((p) => p.dayPnl) : undefined;
    const withBasis = counted.filter((p) => p.totalPnl !== undefined);
    const totalPnl = withBasis.length ? sum((p) => p.totalPnl, withBasis) : undefined;
    const basisValue = sum((p) => (p.costBasis as number) * (p.shares as number), withBasis);
    const notInTotals = others.filter((c) => worth(c) === undefined);

    // The past year: what these shares paid, what they were worth, and what the exchange rate did today.
    const today = isoDay(Date.now());
    let read = 0;
    for (const p of counted) {
      const year = years.get(p.symbol);
      if (!year) continue;
      read += 1;
      const paid = (p.shares as number) * paidInYear(year.events, today);
      if (paid > 0) p.paidYear = Number(paid.toFixed(2));
    }
    // What kind of company each one is, for the largest ones. Kept for a day by the source's own cache, and never waited for long.
    const kinds = await Promise.all(counted.slice(0, 12).map((p) => (/[=^]|-(USD|EUR|GBP)$/.test(p.symbol) ? undefined : yahooCompany(p.symbol, Date.now() + 2_500).catch(() => undefined))));
    kinds.forEach((k, i) => { if (k?.sector) counted[i].sector = k.sector; });
    const foreign = others.filter((c) => worth(c) !== undefined);
    const start = isoDay(Date.now() - 372 * DAY_MS);
    const rateDays = new Map(
      (await Promise.all(foreign.map(async (c) => [c, await rateHistory(totalIn, c, start, signal).catch(() => [])] as const))).map(([c, days]) => [c, days.map((d) => ({ date: d.date, rate: 1 / d.rate }))] as const)
    );
    for (const p of counted) {
      const days = rateDays.get(p.currency ?? 'USD');
      // Two published days, the newest of them this week: an older pair says nothing about today.
      if (!days || p.change === undefined || !days.length || Date.parse(today) - Date.parse(days[days.length - 1].date) > 5 * DAY_MS) continue;
      const fxPart = rateMove({ shares: p.shares as number, previousClose: p.price - p.change }, days);
      if (fxPart !== undefined) p.dayFx = Number(fxPart.toFixed(2));
    }
    const past = counted.length
      ? pastValue(counted.map((p): HeldYear => ({ shares: p.shares as number, points: years.get(p.symbol)?.points ?? [], ...((p.currency ?? 'USD') !== totalIn ? { worth: rateDays.get(p.currency ?? 'USD') ?? [] } : {}) })))
      : [];
    const beside = past.length > 20 ? INDEX_IN[totalIn] : undefined;
    const besideYear = beside && (await getYear(beside.symbol, signal))?.points.filter((d) => d.date >= past[0].date);
    const stamp = stampTogether(positions.map((p) => p.stamp));
    const data: PortfolioArtifact = {
      title: strArg(args?.title),
      currency: totalIn,
      positions: positions.sort((a, b) => (b.weightPct ?? 0) - (a.weightPct ?? 0)),
      ...(fx && others.some((c) => fx.rates[c])
        ? { rates: others.flatMap((c) => (fx.rates[c] ? [{ from: c, rate: 1 / fx.rates[c], date: fx.dates[c] }] : [])) }
        : {}),
      ...(notInTotals.length ? { notInTotals } : {}),
      ...(missing.length ? { missing } : {}),
      stamp,
      ...(past.length > 20 ? { past: { points: evenRange(past, 90), ...(beside && besideYear && besideYear.length > 20 ? { index: { ...beside, points: evenRange(besideYear, 90) } } : {}) } } : {}),
      ...(read ? { income: { year: Number(sum((p) => p.paidYear).toFixed(2)), of: read } } : {}),
      totals: counted.length
        ? {
            value: totalValue,
            ...(totalDay !== undefined
              ? { dayPnl: totalDay, dayPnlPercent: totalValue - totalDay !== 0 ? (totalDay / (totalValue - totalDay)) * 100 : undefined }
              : {}),
            totalPnl,
            totalPnlPercent: totalPnl !== undefined && basisValue > 0 ? (totalPnl / basisValue) * 100 : undefined
          }
        : undefined,
      asOf: new Date().toISOString()
    };
    const summary = counted.length
      ? `total ${totalValue.toFixed(2)} ${totalIn}, ${totalDay !== undefined ? `day P&L ${totalDay >= 0 ? '+' : ''}${totalDay.toFixed(2)}` : 'day change not known for every position'}${totalPnl !== undefined ? `, total P&L ${totalPnl >= 0 ? '+' : ''}${totalPnl.toFixed(2)}` : ''}`
      : positions.map((p) => `${p.symbol} ${pct(p.changePercent)}`).join(', ');
    return {
      content: [
        `Portfolio (${positions.length} positions): ${summary}.`,
        data.rates?.length ? `Added up in ${totalIn} at published rates: ${data.rates.map((r) => `1 ${r.from} = ${r.rate >= 0.1 ? r.rate.toFixed(4) : fxNumber(r.rate)} ${totalIn} (${r.date})`).join(', ')}.` : '',
        data.income?.year ? `These shares paid ${data.income.year.toFixed(2)} ${totalIn} in dividends over the last 12 months${data.income.of < counted.length ? ` (read for ${data.income.of} of ${counted.length} positions)` : ''}.` : '',
        past.length > 20 ? `The same shares were worth ${past[0].close.toFixed(2)} ${totalIn} on ${past[0].date}: that is their past, not the person's own return.` : '',
        notInTotals.length ? `No rate for ${notInTotals.join(', ')}: those positions are listed but not in the total. Say so.` : '',
        missing.length ? `No price for ${missing.join(', ')}: not on the card. Say so.` : '',
        stampText(stamp),
        staleLine(positions),
        'A portfolio card with allocation and holdings is shown — add a short read (concentration, biggest mover), not a restatement.'
      ].filter(Boolean).join(' '),
      artifacts: [{ type: 'portfolio', data }],
      ...(missing.length ? { notice: { level: 'warn' as const, message: `No price for ${missing.join(', ')} right now. The rest is shown.` } } : {})
    };
  }
};

// ---------------------------------------------------------------- FX converter ---

const DAY_MS_FX = 86_400_000;
/**
 * A year of published rates as the card's two lines: every day of the last month, and one point a week for the year with
 * its highest and its lowest day kept, so a year stays small in a saved chat and still says the true ends. Pure.
 */
export const rateLines = (days: readonly FxPoint[]): { month?: FxPoint[]; year?: FxPoint[] } => {
  const last = days[days.length - 1];
  if (!last) return {};
  const at = (p: FxPoint): number => Date.parse(`${p.date}T00:00:00Z`);
  const month = days.filter((p) => at(last) - at(p) <= 30 * DAY_MS_FX);
  // Less than a quarter is no year to speak of.
  if (at(last) - at(days[0]) < 90 * DAY_MS_FX) return { month };
  const week = (p: FxPoint): number => Math.floor((at(last) - at(p)) / (7 * DAY_MS_FX));
  const [low, high] = days.reduce<[FxPoint, FxPoint]>(([lo, hi], p) => [p.rate < lo.rate ? p : lo, p.rate > hi.rate ? p : hi], [last, last]);
  return { month, year: days.filter((p, i) => p === low || p === high || i === days.length - 1 || week(p) !== week(days[i + 1])) };
};

export const currencyConverterTool: ChatTool = {
  name: 'convert_currency',
  description:
    'Convert between fiat currencies with an interactive converter card — the latest daily central bank reference rate, how it moved over the past month and year, and where today stands in it (is now a good time to exchange?). Use whenever the user converts money or asks about an exchange rate before a trip/transfer. On the card the user types an amount on either side, adds what their own card or bank charges, and keeps a small table for a phone without network. (exchange_rate gives a plain-text answer; prefer THIS when a widget helps.)',
  parameters: {
    type: 'object',
    properties: {
      from: { type: 'string', description: '3-letter source currency code, e.g. "USD".' },
      to: { type: 'string', description: '3-letter target currency code, e.g. "INR".' },
      amount: { type: 'number', description: 'Amount to convert (default 1).' }
    },
    required: ['from', 'to']
  },
  execute: async (args, signal) => {
    const from = String(args?.from || '').trim().toUpperCase();
    const to = String(args?.to || '').trim().toUpperCase();
    const amount = typeof args?.amount === 'number' && Number.isFinite(args.amount) && args.amount > 0 ? args.amount : 1;
    if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to) || from === to) {
      return { content: 'Provide two different 3-letter currency codes, e.g. from "USD" to "EUR".' };
    }
    try {
      // One question for the whole year: its last month is the month's line.
      const start = new Date(Date.now() - 366 * 86_400_000).toISOString().slice(0, 10);
      const [latest, history] = await Promise.all([
        latestRates(from, [to], signal),
        rateHistory(from, to, start, signal).catch(() => [])
      ]);
      const rate = latest.rates[to];
      if (typeof rate !== 'number') {
        return {
          content: `No source publishes a rate between ${from} and ${to}. No card was shown. Say that, check the two codes with the user, and do NOT give a rate from memory.`,
          failure: 'empty' as const,
          notice: { level: 'warn' as const, message: `No published rate for ${from} to ${to}.`, fix: 'Check the two currency codes.' }
        };
      }
      const date = latest.dates[to];
      const published = stampAt({
        source: latest.sources[to].title.replace(/ \(.*\)$/, ''),
        url: latest.sources[to].url,
        at: date,
        note: latest.sources[to] === FX_OPEN_SOURCE ? 'Indicative rate' : 'Central bank reference rate'
      });
      const stamp = latest.kept.includes(to) ? keptStamp(published) : published;
      const { month: series, year } = rateLines(history);
      const avg30d = series?.length ? series.reduce((s, p) => s + p.rate, 0) / series.length : undefined;
      const vsAvgPct = avg30d ? ((rate - avg30d) / avg30d) * 100 : undefined;
      const data: CurrencyConverterArtifact = {
        from,
        to,
        rate,
        amount,
        converted: amount * rate,
        date,
        stamp,
        series,
        ...(year ? { year } : {}),
        avg30d,
        vsAvgPct: vsAvgPct !== undefined ? Number(vsAvgPct.toFixed(2)) : undefined
      };
      return {
        content:
          `${amount} ${from} = ${fxNumber(amount * rate, 2)} ${to} (1 ${from} = ${fxNumber(rate)} ${to}, published ${date}). ${stampText(stamp)}` +
          (vsAvgPct !== undefined ? ` The rate is ${vsAvgPct >= 0 ? '+' : ''}${vsAvgPct.toFixed(1)}% vs its 30-day average.` : '') +
          (year ? ` Over the past year it was between ${fxNumber(Math.min(...year.map((p) => p.rate)))} and ${fxNumber(Math.max(...year.map((p) => p.rate)))}.` : '') +
          ' It is a reference rate: a bank or card will charge a little more. A converter card is shown to the user — keep prose to one short line.',
        artifacts: [{ type: 'currency_converter', data }],
        citations: fxCitations(latest)
      };
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn(`[currency] ${from}/${to}: ${(err as Error)?.message || 'failed'}`);
      return {
        content: `No source has an exchange rate for ${from} to ${to} right now. No card was shown. Say that in one line and do NOT give a rate from memory.`,
        failure: 'provider' as const,
        notice: { level: 'warn' as const, message: 'Exchange rates are not available right now.', fix: 'Try again in a minute.' }
      };
    }
  }
};

// ----------------------------------------------------------- compare assets ---

const COMPARE_RANGES: StockRange[] = ['1D', '5D', '1M', '6M', '1Y', '5Y', 'MAX'];
// Window preference for the short text read (the model never restates the card).
const READ_PREF: StockRange[] = ['1Y', '6M', '5Y', '1M', 'MAX', '5D', '1D'];

/** Starts this far apart are not one stretch of time (a week-end and a holiday are). */
const SAME_START_MS = 10 * 86_400_000;

/**
 * How far each one moved over a range, in words. A share that is new to the market, or whose older prices did not come,
 * begins later than the others: its line says from when, or the figures would read as comparable. Pure.
 */
export const movesOver = (series: StockComparisonSeries[], range: StockRange): string => {
  const read = series.map((s) => ({ s, pts: s.ranges?.[range] ?? s.ranges?.MAX ?? s.series ?? [] })).map(({ s, pts }) => ({ s, pts: pts.length < 2 ? [] : pts, from: pts.length < 2 ? NaN : Date.parse(pts[0].date) }));
  const first = Math.min(...read.map((r) => r.from).filter((t) => !Number.isNaN(t)));
  return read
    .map(({ s, pts, from }) => {
      const p = pts[0]?.close ? (pts[pts.length - 1].close / pts[0].close - 1) * 100 : null;
      if (p === null) return `${s.symbol} not known`;
      return `${s.symbol} ${p >= 0 ? '+' : ''}${p.toFixed(1)}%${from - first > SAME_START_MS ? ` (only since ${pts[0].date.slice(0, 10)}, so not over the same time)` : ''}`;
    })
    .join(', ');
};

export const compareStocksTool: ChatTool = {
  name: 'compare_stocks',
  description:
    'Overlay 2–6 assets on ONE interactive chart to compare their TRENDS over time — stocks, ETFs, indices, commodities (gold, oil, metals), FX and crypto, even across very different price scales. Use it for ANY "compare X vs Y", "X vs Y vs Z", "how have gold, oil and the S&P moved", "AAPL against TSLA and NVDA", "metals vs the dollar". Returns one card with a %-change view (rebased to the start of the window — the right way to compare assets at different prices) AND an absolute-price view, plus 1D/5D/1M/6M/1Y/5Y/MAX range tabs and a legend that toggles each line. Prefer THIS over several separate get_stock cards whenever the user wants to compare/contrast trends; use get_stock for ONE asset in depth. Pass tickers or plain names.',
  parameters: {
    type: 'object',
    properties: {
      symbols: {
        type: 'array',
        items: { type: 'string' },
        description: '2–6 tickers or asset names to overlay, e.g. ["AAPL","TSLA","NVDA"] or ["gold","crude oil","S&P 500"].'
      },
      range: { type: 'string', enum: COMPARE_RANGES, description: 'Initial time window (default 1Y).' },
      mode: { type: 'string', enum: ['percent', 'price'], description: '"percent" (rebased % change, best for comparison; default) or "price" (absolute).' },
      title: { type: 'string', description: 'Optional chart title, e.g. "AI chipmakers".' }
    },
    required: ['symbols']
  },
  execute: async (args, signal) => {
    const symbols = symbolList(args?.symbols).slice(0, 6);
    if (symbols.length < 2) {
      return { content: 'A comparison needs at least two assets. Ask the user which assets to compare, or use get_stock for a single asset in depth.' };
    }
    const settled = await Promise.allSettled(symbols.map((s) => getStockRanges(s, signal)));
    const series: StockComparisonSeries[] = [];
    const failed: string[] = [];
    const stamps: (DataStamp | undefined)[] = [];
    settled.forEach((r, i) => {
      if (r.status === 'fulfilled') {
        const q = r.value;
        series.push({ symbol: q.symbol, name: q.name, last: q.last, currency: q.currency, ranges: q.ranges, series: q.series });
        stamps.push(q.stamp);
      } else {
        failed.push(symbols[i]);
      }
    });
    if (series.length < 2) {
      return {
        content: `No source has prices for ${failed.join(', ') || 'these assets'} right now, so there is nothing to compare. No card was shown. Say that in one line and do NOT invent prices or give them from memory.`,
        failure: 'provider' as const,
        notice: { level: 'warn' as const, message: `No prices for ${failed.join(', ') || 'these assets'} right now.`, fix: 'Try again in a minute.' }
      };
    }
    const requested = typeof args?.range === 'string' && (COMPARE_RANGES as string[]).includes(args.range) ? (args.range as StockRange) : undefined;
    const mode: 'percent' | 'price' = args?.mode === 'price' ? 'price' : 'percent';
    const stamp = stampTogether(stamps);
    const data: StockComparisonArtifact = {
      title: strArg(args?.title),
      series,
      defaultRange: requested,
      mode,
      stamp,
      ...(failed.length ? { missing: failed } : {}),
      asOf: new Date().toISOString()
    };
    const readRange = requested ?? READ_PREF.find((r) => series.every((s) => (s.ranges?.[r]?.length ?? 0) >= 2)) ?? 'MAX';
    const moves = movesOver(series, readRange);
    const content = `Comparison overlay for ${series.map((s) => s.symbol).join(', ')} over ${readRange} (${mode === 'percent' ? '% change, rebased to the window start' : 'price'}): ${moves}${failed.length ? `. No prices for ${failed.join(', ')}: say so` : ''}. ${stampText(stamp)} The user sees ONE interactive chart with range tabs (1D…MAX) and a %⇄price toggle — add a short read on RELATIVE performance and where they diverged, not a restatement of the numbers.`;
    return {
      content,
      artifacts: [{ type: 'stock_comparison', data }],
      ...(failed.length ? { notice: { level: 'info' as const, message: `No prices for ${failed.join(', ')} right now, so the chart leaves ${failed.length > 1 ? 'them' : 'it'} out.` } } : {})
    };
  }
};

export const MARKET_WIDGET_TOOLS: ChatTool[] = [
  tickerTapeTool,
  compareStocksTool,
  marketSentimentTool,
  yieldCurveTool,
  portfolioTool,
  currencyConverterTool
];
