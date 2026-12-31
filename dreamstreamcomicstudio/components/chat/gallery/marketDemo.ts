// Sample markets for the gallery: made up, and every card says so in the place of its source. One invented market moves
// them all, so a share, its index and its sector agree with each other the way real ones do, and the days are real
// weekdays that end on the last one.
import type {
  CentralBankWatchArtifact, CompanyFact, CompanyFilingsArtifact, DataStamp, DebtClockArtifact, EarningsCalendarArtifact, EconCalendarArtifact, FinanceTerminalArtifact, HeatmapArtifact, MacroTilesArtifact,
  MarketSentimentArtifact, PnlCalendarArtifact, PortfolioArtifact, QuoteAgainst, StockCandle, StockComparisonArtifact, StockPoint, StockQuoteArtifact, StockRange, TickerTapeArtifact, TickerTapeItem, YieldCurveArtifact
} from '../../../apiTypes';
import { candleSetsOf } from '../../../shared/priceHistory';
import { agoIso, relDay, relWorkday } from './demoDates';

const DAY = 86_400_000;
const SESSIONS = 1290;
const round = (n: number, digits = 2): number => Number(n.toFixed(digits));

/** The same numbers every time: a sample must not change while it is looked at. */
const dice = (seed: number) => {
  let s = seed * 7919 + 13;
  const flat = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  /** Around zero, mostly small, now and then large. */
  return (): number => (flat() + flat() + flat() + flat() - 2) * 1.2;
};

const lastDay = (): string => relWorkday(-1);
/** The last weekdays, oldest first. */
const weekdays = (count: number): string[] => {
  const out: string[] = [];
  for (let t = Date.parse(`${lastDay()}T00:00:00Z`); out.length < count; t -= DAY) {
    const d = new Date(t);
    if (d.getUTCDay() % 6 !== 0) out.push(d.toISOString().slice(0, 10));
  }
  return out.reverse();
};
const market = (() => {
  const roll = dice(4);
  return Array.from({ length: SESSIONS }, (_, i) => 0.00045 + roll() * 0.0085 - (i > 980 && i < 1040 ? 0.0032 : 0) + (i > 1040 && i < 1090 ? 0.0024 : 0));
})();

interface Sample {
  /** The price the line ends on, and the one before. */
  now: number;
  before: number;
  seed: number;
  /** How much of the market's day it takes, and how much it moves on its own. */
  beta: number;
  own: number;
  drift?: number;
}
/** Five years of daily closes that end where they should. */
const closesOf = ({ now, before, seed, beta, own, drift = 0 }: Sample): StockPoint[] => {
  const roll = dice(seed);
  const days = weekdays(SESSIONS);
  const back: number[] = [now, before];
  for (let i = SESSIONS - 2; i > 0; i -= 1) back.push(back[back.length - 1] / (1 + market[i] * beta + roll() * own + drift));
  const closes = back.slice(0, SESSIONS).reverse();
  const digits = now >= 10 ? 2 : now >= 1 ? 4 : 6;
  return days.map((date, i) => ({ date, close: round(closes[i], digits) }));
};
const barsOf = (days: readonly StockPoint[], seed: number): StockCandle[] => {
  const roll = dice(seed + 100);
  return days.map(({ date, close }, i) => {
    const open = round((i ? days[i - 1].close : close) * (1 + roll() * 0.002));
    const wick = () => 1 + Math.abs(roll()) * 0.006;
    return { date, open, high: round(Math.max(open, close) * wick()), low: round(Math.min(open, close) / wick()), close, volume: Math.round(5e7 * (1 + roll() * 0.25)) };
  });
};
/** Steps inside a session, from one price to another. */
const session = (day: string, from: number, to: number, seed: number, minutes: number): StockPoint[] => {
  const roll = dice(seed);
  const open = new Date(`${day}T09:30:00`).getTime();
  const n = 390 / minutes;
  let walk = 0;
  const steps = Array.from({ length: n + 1 }, () => (walk += roll() * 0.0012));
  return steps.map((s, i) => ({ date: new Date(open + i * minutes * 60_000).toISOString(), close: round(from + ((to - from) * i) / n + (s - (steps[n] * i) / n) * from) }));
};
const cut = (days: readonly StockPoint[], months: number): StockPoint[] => {
  const end = new Date(`${days[days.length - 1].date}T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() - months);
  const from = end.toISOString().slice(0, 10);
  return days.filter((p) => p.date >= from);
};
const every = (points: readonly StockPoint[], n: number): StockPoint[] => points.filter((_, i) => (points.length - 1 - i) % n === 0 || i === 0);
const rangesOf = (days: StockPoint[], seed: number): Partial<Record<StockRange, StockPoint[]>> => {
  const last = days.slice(-6);
  return {
    '1D': session(last[5].date, last[4].close * 1.0006, last[5].close, seed, 5),
    '5D': last.slice(1).flatMap((p, i) => session(p.date, last[i].close, p.close, seed + i, 30)),
    '1M': cut(days, 1),
    '6M': cut(days, 6),
    '1Y': every(cut(days, 12), 2),
    '5Y': every(days, 6)
  };
};
const against = (of: Omit<QuoteAgainst, 'moves' | 'ranges' | 'changePercent'>, sample: Sample, line: boolean): QuoteAgainst => {
  const ranges = rangesOf(closesOf(sample), sample.seed);
  const changePercent = round((sample.now / sample.before - 1) * 100);
  const moves = Object.fromEntries(Object.entries(ranges).map(([r, p]) => [r, r === '1D' ? changePercent : round((sample.now / p![0].close - 1) * 100)]));
  return { ...of, changePercent, moves, ...(line ? { ranges: Object.fromEntries(Object.entries(ranges).map(([r, p]) => [r, every(p!, Math.ceil(p!.length / 40))])) } : {}) };
};

const SHARE: Sample = { now: 204.2, before: 201.4, seed: 5, beta: 1.15, own: 0.0105, drift: 0.0001 };
const INDEX: Sample = { now: 6712.4, before: 6674.2, seed: 11, beta: 1, own: 0.0006 };
const SECTOR: Sample = { now: 288.4, before: 285.2, seed: 12, beta: 1.2, own: 0.004 };
const closedAt = (): string => new Date(`${lastDay()}T16:00:00`).toISOString();
const samplePrices = (): DataStamp => ({ source: 'Sample prices', at: agoIso(15), timing: 'delayed', delayMin: 15 });
const sampleDay = (days = -1): DataStamp => ({ source: 'Sample figures', at: relWorkday(days), timing: 'daily' });
const near = (days: readonly StockPoint[], back: number): string => days[days.length - 1 - back].date;

/** A share after the close, with everything a source can know about it. */
export const appleQuote = (): StockQuoteArtifact => {
  const days = closesOf(SHARE);
  const bars = barsOf(days, SHARE.seed);
  const year = bars.slice(-252);
  const ranges = rangesOf(days, SHARE.seed);
  const day = ranges['1D']!.map((p) => p.close);
  return {
    symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ', currency: 'USD', marketState: 'closed',
    price: 204.2, change: 2.8, changePercent: 1.39, open: day[0], high: Math.max(...day), low: Math.min(...day), volume: 71_000_000, previousClose: 201.4, asOf: lastDay(),
    stamp: { source: 'Sample prices', at: closedAt(), timing: 'close' },
    series: days.slice(-30), ranges, candles: bars.slice(-24), candleSets: candleSetsOf(bars),
    stats: { marketCap: 3.12e12, peRatio: 31.4, eps: 6.5, dividendYield: 0.52, avgVolume: 58_000_000, beta: 1.15, week52Low: Math.min(...year.map((b) => b.low)), week52High: Math.max(...year.map((b) => b.high)) },
    against: [against({ symbol: '^GSPC', name: 'S&P 500', kind: 'market' }, INDEX, true), against({ symbol: 'XLK', name: 'US technology shares', kind: 'sector' }, SECTOR, false)],
    events: [
      ...[1240, 1178, 1115, 1052, 990, 928, 865, 802, 740, 678, 615, 552, 490, 428, 365, 302, 240, 178, 115, 52].map((b, i) => ({ date: near(days, b), kind: 'dividend' as const, amount: round(0.22 + Math.floor(i / 4) * 0.01) })),
      { date: near(days, 1090), kind: 'split' as const, ratio: '4:1' },
      ...[1220, 1157, 1095, 1032, 970, 907, 845, 782, 720, 657, 595, 532, 470, 407, 345, 282, 220, 157, 95, 32].map((b) => ({ date: near(days, b), kind: 'results' as const, url: 'https://www.sec.gov/' }))
    ].sort((a, b) => a.date.localeCompare(b.date)),
    results: {
      quarters: [{ end: relDay(-375), actual: 1.46, expected: 1.39 }, { end: relDay(-284), actual: 1.53, expected: 1.5 }, { end: relDay(-193), actual: 1.38, expected: 1.42 }, { end: relDay(-92), actual: 1.64, expected: 1.6 }],
      next: { date: relWorkday(21), to: relWorkday(25), estimated: true },
      source: { source: 'Sample results' }
    },
    sector: 'Technology', industry: 'Consumer Electronics',
    headlines: [
      { title: 'New laptops go on sale in forty countries', url: 'https://example.com/a', source: 'Sample Wire', publishedAt: agoIso(90) },
      { title: 'Suppliers report a busy quarter before the holidays', url: 'https://example.com/b', source: 'Sample Times', publishedAt: agoIso(3 * 1440) }
    ],
    related: [
      { symbol: 'MSFT', name: 'Microsoft Corp', price: 429.46, changePercent: 0.5, currency: 'USD' },
      { symbol: 'NVDA', name: 'NVIDIA Corp', price: 214.12, changePercent: -0.09, currency: 'USD' },
      { symbol: 'AMZN', name: 'Amazon.com Inc', price: 253.92, changePercent: 1.56, currency: 'USD' },
      { symbol: 'GOOGL', name: 'Alphabet Inc', price: 182.4, changePercent: 0.83, currency: 'USD' }
    ]
  };
};
/** A coin worth a fraction of a cent, live, from a source that knows its price and little else. */
export const tinyCoin = (): StockQuoteArtifact => {
  // Worked out at a price of 12.84 and moved five places, so the small steps are not lost.
  const days = closesOf({ now: 12.84, before: 13.41, seed: 21, beta: 1.6, own: 0.04 }).map((p) => ({ ...p, close: Number((p.close / 1e6).toPrecision(4)) }));
  return {
    symbol: 'SHIB-USD', name: 'Shiba Inu', exchange: 'CoinGecko', currency: 'USD', price: 0.00001284, change: -0.00000057, changePercent: -4.25,
    stamp: { source: 'Sample prices', at: agoIso(0), timing: 'live' }, series: days.slice(-60)
  };
};

export const comparison = (): StockComparisonArtifact => {
  const of = (symbol: string, name: string, sample: Sample, currency = 'USD') => {
    const days = closesOf(sample);
    return { symbol, name, currency, last: sample.now, ranges: rangesOf(days, sample.seed) };
  };
  return {
    title: 'Apple, Tesla and gold', stamp: samplePrices(), mode: 'percent', defaultRange: '1Y',
    series: [
      of('AAPL', 'Apple Inc.', SHARE),
      of('TSLA', 'Tesla, Inc.', { now: 338.6, before: 346.2, seed: 8, beta: 1.7, own: 0.02 }),
      of('GC=F', 'Gold', { now: 3286.5, before: 3264.8, seed: 9, beta: -0.05, own: 0.0055, drift: 0.0003 })
    ]
  };
};
/** One of three has no price, and one trades in another currency and only began this spring. */
export const shortComparison = (): StockComparisonArtifact => {
  const young = closesOf({ now: 41.2, before: 40.6, seed: 31, beta: 0.9, own: 0.018 }).slice(-70);
  const old = closesOf({ now: 118.4, before: 119.9, seed: 32, beta: 0.8, own: 0.01 });
  return {
    title: 'Two carmakers', stamp: { ...samplePrices(), timing: 'close', at: closedAt() }, missing: ['NOPE'],
    series: [
      { symbol: 'NEWCAR', name: 'A company with quite a long name that began this autumn', currency: 'USD', last: 41.2, series: young },
      { symbol: 'OLD.DE', name: 'Old Motor Works', currency: 'EUR', last: 118.4, series: old.slice(-260) }
    ]
  };
};

const cell = (label: string, name: string, value: number, cap: number, price: number) => ({ label, name, value, weight: cap * 1e9, sub: price.toFixed(2) });
export const sectorMap = (): HeatmapArtifact => ({
  title: 'The largest US companies today', unit: '%', sizedBy: 'market value', stamp: { source: 'Sample prices', at: closedAt(), timing: 'close' },
  groups: [
    { name: 'Technology', cells: [cell('NVDA', 'NVIDIA', -1.92, 4380, 214.12), cell('MSFT', 'Microsoft', 0.51, 3190, 429.46), cell('AAPL', 'Apple', 1.39, 3120, 204.2), cell('AVGO', 'Broadcom', -2.84, 1610, 342.5)] },
    { name: 'Communication', cells: [cell('GOOGL', 'Alphabet', 0.83, 2210, 182.4), cell('META', 'Meta', 2.1, 1620, 641.8), cell('NFLX', 'Netflix', -0.42, 410, 96.4), cell('TMUS', 'T-Mobile', 0.2, 260, 231.1)] },
    { name: 'Shops and cars', cells: [cell('AMZN', 'Amazon', 1.56, 2690, 253.92), cell('TSLA', 'Tesla', -2.2, 1090, 338.6), cell('HD', 'Home Depot', 0.9, 380, 384.2), cell('MCD', 'McDonald’s', 0.05, 215, 301.4)] },
    { name: 'Finance', cells: [cell('BRK-B', 'Berkshire Hathaway', 0.34, 1040, 482.6), cell('JPM', 'JPMorgan', 1.12, 790, 284.9), cell('V', 'Visa', 0.4, 640, 331.7), cell('MA', 'Mastercard', 0.62, 510, 563.2)] },
    { name: 'Health care', cells: [cell('LLY', 'Eli Lilly', 3.4, 790, 884.1), cell('JNJ', 'Johnson & Johnson', 0.7, 455, 189.3), cell('UNH', 'UnitedHealth', -1.1, 310, 340.2), cell('ABBV', 'AbbVie', 0.3, 390, 221.7)] },
    { name: 'Energy', cells: [cell('XOM', 'Exxon Mobil', -0.6, 480, 111.9), cell('CVX', 'Chevron', -0.9, 300, 148.2), cell('COP', 'ConocoPhillips', -1.6, 118, 92.8)] },
    { name: 'Property', cells: [cell('PLD', 'Prologis', 0.8, 104, 112.3), cell('AMT', 'American Tower', 0.1, 98, 208.6), cell('WELL', 'Welltower', 1.9, 120, 184.6)] }
  ]
});
/** Nothing to size a tile by, one without a change and one that nobody has a price for. */
export const plainMap = (): HeatmapArtifact => ({
  title: 'My list', unit: '%', stamp: samplePrices(), missing: ['NOPE'],
  cells: [{ label: 'NVDA', value: -9.4, name: 'NVIDIA' }, { label: 'AAPL', value: 1.39, name: 'Apple' }, { label: 'MSFT', value: 0, name: 'Microsoft' }, { label: 'NEW', name: 'A share that began today' }]
});

const quiet = (item: TickerTapeItem, stamp: DataStamp): TickerTapeItem => ({ ...item, stamp });
const tape = (symbol: string, name: string, now: number, before: number, seed: number, own: number, beta: number, change = round(now - before, now < 10 ? 4 : 2)): TickerTapeItem => {
  const days = closesOf({ now, before, seed, beta, own }).slice(-22);
  return { symbol, name, price: now, change, changePercent: round((now / before - 1) * 100), currency: 'USD', spark: days.map((d) => d.close), sparkDates: days.map((d) => d.date), sparkRange: '1 month' };
};
const INDICES = (): TickerTapeItem[] => [
  tape('^GSPC', 'S&P 500', INDEX.now, INDEX.before, INDEX.seed, INDEX.own, 1),
  tape('^IXIC', 'Nasdaq Composite', 22418.9, 22473, 41, 0.004, 1.15),
  { ...tape('^TNX', '10-year Treasury yield', 4.19, 4.16, 42, 0.008, -0.2), change: 0.03 }
];
export const morningTape = (): TickerTapeArtifact => ({
  title: 'Markets this morning',
  items: [...INDICES(), tape('GC=F', 'Gold', 3286.5, 3264.8, 9, 0.0055, -0.05), tape('CL=F', 'Crude oil (WTI)', 71.84, 72.96, 43, 0.014, 0.4), tape('BTC-USD', 'Bitcoin', 118240, 116030, 44, 0.02, 1.2), tape('EURUSD=X', 'Euro in dollars', 1.1042, 1.1024, 45, 0.003, 0)].map((i) => quiet(i, samplePrices()))
});
/** Read on different days, one without a change and one that was not found. */
export const oddTape = (): TickerTapeArtifact => ({
  missing: ['NOPE', 'NADA'],
  items: [quiet(tape('AAPL', 'Apple Inc.', 204.2, 201.4, 5, 0.0105, 1.15), { source: 'Sample prices', at: closedAt(), timing: 'kept' }), { symbol: 'QQQQQ.TEST', name: 'An exchange fund with a name that goes on for longer than a phone is wide', price: 12.1, stamp: { source: 'Sample prices', at: relWorkday(-4), timing: 'kept' } }]
});

export const marketTerminal = (): FinanceTerminalArtifact => {
  const watch = [tape('NVDA', 'NVIDIA Corp', 214.12, 218.31, 51, 0.018, 1.6), tape('MSFT', 'Microsoft Corp', 429.46, 427.28, 52, 0.008, 1), tape('AMZN', 'Amazon.com Inc', 253.92, 250.02, 53, 0.011, 1.2), tape('TSLA', 'Tesla, Inc.', 338.6, 346.2, 8, 0.02, 1.7), tape('JPM', 'JPMorgan Chase', 284.9, 281.74, 54, 0.009, 0.9)];
  const quote = appleQuote();
  return {
    title: 'Markets today', stamp: { source: 'Sample prices', at: closedAt(), timing: 'close' }, focus: quote, indices: INDICES(), watch,
    heatmap: { title: 'Movers', unit: '%', sizedBy: 'market value', cells: watch.map((w, i) => ({ label: w.symbol, name: w.name, value: w.changePercent, sub: w.price.toFixed(2), weight: [4380, 3190, 2690, 1090, 790][i] * 1e9 })) },
    news: [...(quote.headlines ?? []).map(({ title, url, source, publishedAt }) => ({ title, url, source, publishedAt })), { title: 'Shares end the week a little higher as rates hold', url: 'https://example.com/c', source: 'Sample Wire', publishedAt: agoIso(200) }]
  };
};

/** Saved before the dashboard had quotes: figures with their names, one of them not found, and a headline. */
export const oldTerminal = (): FinanceTerminalArtifact => ({
  title: 'Markets', asOf: 'Prices as saved', missing: ['NOPE'],
  metrics: { tiles: [{ label: 'S&P 500', value: 6712.4, deltaPercent: 0.57, spark: [6590, 6620, 6605, 6674, 6712] }, { label: '10-year Treasury yield', value: 4.19, unit: '%', delta: 0.03 }, { label: 'Volatility index', value: 14.8, deltaPercent: -3.1 }] },
  news: [{ title: 'Shares end the week a little higher as rates hold', url: 'https://example.com/c', source: 'Sample Wire', publishedAt: agoIso(200) }]
});

export const coinMood = (): MarketSentimentArtifact => {
  const roll = dice(61);
  let score = 38;
  const days = Array.from({ length: 366 }, (_, i) => {
    score = Math.min(88, Math.max(12, score + roll() * 5 + (52 - score) * 0.03 + (i > 300 ? 0.5 : 0)));
    return { date: relDay(i - 366), score: Math.round(score) };
  });
  // It ends at 64, and climbs there over the last weeks and not in a day.
  const short = 64 - days[days.length - 1].score;
  days.forEach((d, i) => { if (i > 325) d.score = Math.round(Math.min(88, d.score + (short * (i - 325)) / 40)); });
  const back = (n: number) => days[days.length - 1 - n].score;
  return {
    title: 'How do people feel about crypto?', asOf: `${days[days.length - 1].date}T00:00:00.000Z`, stamp: { source: 'Sample index', at: days[days.length - 1].date, timing: 'daily' },
    gauges: [{
      market: 'crypto', score: 64, rating: 'Greed', previous: [{ label: '1 day before', score: back(1) }, { label: '1 week before', score: back(7) }, { label: '1 month before', score: back(30) }],
      history: days.slice(-31).map((d) => d.score), days: days.filter((_, i) => i >= 274 || i % 7 === 0)
    }]
  };
};
/** An older card: two gauges, no days, only the figures before. */
export const oldMood = (): MarketSentimentArtifact => ({
  asOf: relWorkday(-1), stamp: { source: 'Sample index', at: relWorkday(-1), timing: 'daily' },
  gauges: [{ market: 'crypto', score: 9, rating: 'Extreme Fear', history: [22, 20, 17, 18, 15, 12, 13, 11, 9] }, { market: 'stocks', score: 50, rating: 'Neutral', components: [{ label: 'Market momentum', score: 71 }, { label: 'Demand for safe bonds', score: 28 }] }]
});

const curve = (date: string, short: number, long: number, dip: number) => ({
  date,
  points: ([['1M', 1 / 12], ['3M', 0.25], ['6M', 0.5], ['1Y', 1], ['2Y', 2], ['3Y', 3], ['5Y', 5], ['7Y', 7], ['10Y', 10], ['20Y', 20], ['30Y', 30]] as [string, number][])
    .map(([label, years]) => ({ label, years, yieldPct: round(short + (long - short) * (Math.log(years * 12) / Math.log(360)) - dip * Math.exp(-((Math.log(years * 12) - 3.4) ** 2) / 1.2)) }))
});
export const treasuryCurve = (): YieldCurveArtifact => {
  const latest = curve(relWorkday(-1), 3.72, 4.86, 0.42);
  const at = (label: string) => latest.points.find((p) => p.label === label)!.yieldPct;
  const gap = round(at('10Y') - at('2Y'));
  const roll = dice(71);
  let value = gap;
  const back = Array.from({ length: 60 }, (_, i) => { const v = value; value = value - 0.014 + roll() * 0.03; return { date: relWorkday(-1 - Math.round(i * 4.3)), value: round(v) }; }).reverse();
  return {
    latest, monthAgo: curve(relWorkday(-22), 3.86, 4.74, 0.4), yearAgo: curve(relWorkday(-261), 4.42, 4.6, 0.52), stamp: sampleDay(), gapHistory: back,
    spread10y2y: gap, inverted: gap < 0
  };
};
/** The short end pays more than the long one, a year ago could not be read, and two maturities are not there. */
export const bentCurve = (): YieldCurveArtifact => {
  const latest = curve(relWorkday(-1), 5.42, 4.22, 0.25);
  latest.points = latest.points.filter((p) => !['3Y', '20Y'].includes(p.label));
  return { latest, missing: ['1 year ago'], stamp: { ...sampleDay(), timing: 'kept' }, spread10y2y: -0.42, inverted: true };
};

export const savings = (): PortfolioArtifact => {
  const [apple, fund, toyota, coin] = [closesOf(SHARE), closesOf({ now: 617.3, before: 613.8, seed: 81, beta: 1, own: 0.0008 }), closesOf({ now: 2841, before: 2868, seed: 82, beta: 0.7, own: 0.011 }), closesOf({ now: 118240, before: 116030, seed: 44, beta: 1.2, own: 0.02 })];
  const rate = 0.0068;
  const held = (i: number) => 40 * apple[i].close + 25 * fund[i].close + 900 * toyota[i].close * rate + 0.08 * coin[i].close;
  const from = SESSIONS - 252;
  const past = every(apple.slice(from).map((p, i) => ({ date: p.date, close: round(held(from + i)) })), 3);
  const value = held(SESSIONS - 1);
  const position = (symbol: string, name: string, shares: number, costBasis: number, price: number, before: number, currency: string, sector: string, more: object = {}) => {
    const by = currency === 'JPY' ? rate : 1;
    return { symbol, name, shares, costBasis, price, change: round(price - before), changePercent: round((price / before - 1) * 100), currency, sector, value: round(shares * price), weightPct: round(((shares * price * by) / value) * 100, 1), dayPnl: round(shares * (price - before)), totalPnl: round(shares * (price - costBasis)), totalPnlPercent: round((price / costBasis - 1) * 100, 1), ...more };
  };
  const cost = 40 * 142 + 25 * 498 + 900 * 2410 * rate + 0.08 * 131000;
  const dayPnl = value - held(SESSIONS - 2);
  return {
    title: 'What you hold', currency: 'USD', stamp: { source: 'Sample prices', at: closedAt(), timing: 'close' }, rates: [{ from: 'JPY', rate, date: relWorkday(-1) }],
    positions: [
      position('VOO', 'Vanguard S&P 500 ETF', 25, 498, 617.3, 613.8, 'USD', 'Funds', { paidYear: 178.5 }),
      position('7203.T', 'Toyota Motor', 900, 2410, 2841, 2868, 'JPY', 'Consumer', { dayFx: 41.2, paidYear: 76500 }),
      position('BTC-USD', 'Bitcoin', 0.08, 131000, 118240, 116030, 'USD', 'Crypto'),
      position('AAPL', 'Apple Inc.', 40, 142, 204.2, 201.4, 'USD', 'Technology', { paidYear: 42.4 })
    ],
    totals: { value: round(value), dayPnl: round(dayPnl), dayPnlPercent: round((dayPnl / (value - dayPnl)) * 100), totalPnl: round(value - cost), totalPnlPercent: round((value / cost - 1) * 100, 1) },
    past: { points: past, index: { symbol: '^GSPC', name: 'S&P 500', points: every(closesOf(INDEX).slice(from), 3) } },
    income: { year: 741.1, of: 4 }
  };
};
/** One holding with no price today, one in a currency without a rate, and no costs known. */
export const patchySavings = (): PortfolioArtifact => ({
  currency: 'EUR', stamp: { source: 'Sample prices', at: closedAt(), timing: 'close' }, missing: ['NOPE'], notInTotals: ['XYZ'],
  positions: [{ symbol: 'SAP.DE', name: 'SAP SE', shares: 12, price: 241.5, currency: 'EUR', value: 2898, weightPct: 100, change: -3.1, changePercent: -1.27, dayPnl: -37.2 }, { symbol: 'FOO.XY', name: 'A company in a small market', shares: 400, price: 18.2, currency: 'XYZ' }],
  totals: { value: 2898, dayPnl: -37.2, dayPnlPercent: -1.27 }
});

export const indicators = (): MacroTilesArtifact => {
  const run = (n: number, last: number, seed: number, size: number, digits = 1, quarterly = false) => {
    const roll = dice(seed);
    let v = last;
    const now = new Date();
    return Array.from({ length: n }, (_, i) => {
      const at = quarterly ? new Date(Date.UTC(now.getUTCFullYear(), Math.floor(now.getUTCMonth() / 3) * 3 - 3 * (i + 1), 1)) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1 - i, 1));
      const out = { date: at.toISOString().slice(0, 10), value: round(v, digits) };
      v -= roll() * size;
      return out;
    }).reverse();
  };
  const tile = (label: string, unit: string, seriesId: string, history: { date: string; value: number }[], nextRelease?: string) => {
    const [before, now] = history.slice(-2);
    return { label, value: now.value, unit, seriesId, live: true, delta: round(now.value - before.value, 2), asOf: now.date, spark: history.map((h) => h.value), history, sparkRange: `${history.length > 20 ? 23 : 33} months`, source: 'Sample figures', url: `https://fred.stlouisfed.org/series/${seriesId}`, ...(nextRelease ? { nextRelease } : {}) };
  };
  return {
    title: 'US economy', live: true, asOf: agoIso(20),
    tiles: [
      tile('Inflation', '% over a year', 'CPIAUCSL', run(24, 2.7, 91, 0.16), relWorkday(9)),
      tile('Unemployment', '%', 'UNRATE', run(24, 4.4, 92, 0.09), relWorkday(6)),
      tile('Growth', '% a year', 'A191RL1Q225SBEA', run(12, 2.3, 93, 1.1, 1, true), relWorkday(17)),
      tile('Fed funds rate', '%', 'FEDFUNDS', run(24, 3.63, 94, 0.09, 2))
    ]
  };
};
export const oneIndicator = (): MacroTilesArtifact => ({
  asOf: agoIso(20),
  tiles: [{ label: 'Jobs added', value: -12, unit: 'thousand', live: true, delta: -98, asOf: `${relDay(-40).slice(0, 7)}-01`, spark: [143, 158, 19, 73, 22, 119, 86, -12], sparkRange: '7 months', source: 'Sample figures' }, { label: 'House prices' }]
});

export const releases = (): EconCalendarArtifact => ({
  title: 'Economic releases', stamp: { source: 'Sample calendar', at: agoIso(20) }, live: true, asOf: agoIso(20),
  events: [
    { time: `${relWorkday(-1)}T13:30:00Z`, title: 'Jobs report', country: 'US', importance: 3, actual: '142K', forecast: '165K', previous: '151K' },
    { time: `${relWorkday(-1)}T15:00:00Z`, title: 'Factory orders', country: 'US', importance: 1, actual: '0.4%', forecast: '0.4%', previous: '-0.2%' },
    { time: `${relWorkday(1)}T13:30:00Z`, title: 'Inflation (CPI)', country: 'US', importance: 3, forecast: '2.6%', previous: '2.7%' },
    { time: `${relWorkday(1)}T09:00:00Z`, title: 'Industrial production', country: 'EU', importance: 2, forecast: '0.3%', previous: '-0.5%' },
    { time: `${relWorkday(2)}T13:30:00Z`, title: 'Producer prices (PPI)', country: 'US', importance: 2, previous: '0.3%' },
    { time: `${relWorkday(3)}T07:00:00Z`, title: 'Growth (GDP)', country: 'GB', importance: 3, forecast: '0.2%', previous: '0.1%' },
    { time: `${relWorkday(4)}T13:30:00Z`, title: 'Retail sales', country: 'US', importance: 2, forecast: '0.4%', previous: '0.6%' },
    { time: `${relWorkday(4)}T15:00:00Z`, title: 'Consumer confidence', country: 'US', importance: 2, previous: '98.3' },
    { time: `${relWorkday(6)}T04:00:00Z`, title: 'Wholesale prices', country: 'IN', importance: 1, previous: '2.1%' }
  ]
});
/** Days alone, as the public calendar has them. */
export const releaseDays = (): EconCalendarArtifact => ({
  stamp: { source: 'Sample calendar', at: relDay(0), note: 'US releases, by day' }, live: true,
  events: [{ time: relWorkday(3), title: 'Inflation (CPI)', country: 'US', importance: 3, url: 'https://fred.stlouisfed.org/releases/calendar' }, { time: relWorkday(5), title: 'Retail sales', country: 'US', importance: 2 }]
});

const quarters = (values: [number, number][]) => values.map(([actual, expected], i) => ({ end: relDay(-92 - (values.length - 1 - i) * 91), actual, expected }));
export const reportingSoon = (): EarningsCalendarArtifact => ({
  title: 'Who reports next', stamp: { source: 'Sample calendar', at: agoIso(20) }, live: true, asOf: agoIso(20),
  items: [
    { symbol: 'NKE', name: 'Nike, Inc.', date: relWorkday(-1), session: 'after', epsEstimate: 0.62, epsActual: 0.71, revenueEstimate: 12.1e9, revenueActual: 12.4e9, history: quarters([[0.99, 0.84], [0.54, 0.3], [0.14, 0.13], [0.49, 0.27]]) },
    { symbol: 'NVDA', name: 'NVIDIA Corporation', date: relWorkday(2), session: 'after', epsEstimate: 1.52, revenueEstimate: 65.7e9, preview: 'Listen for what it says about orders for next year.', history: quarters([[0.81, 0.75], [0.89, 0.84], [0.96, 0.75], [1.05, 1.01], [1.3, 1.25]]) },
    { symbol: 'COST', name: 'Costco Wholesale Corporation', date: relWorkday(3), session: 'after', epsEstimate: 4.58, revenueEstimate: 69.1e9, history: quarters([[4.04, 3.79], [4.02, 4.11], [4.28, 4.24], [5.87, 5.8]]) },
    { symbol: 'JPM', name: 'JPMorgan Chase & Co.', date: relWorkday(6), session: 'pre', epsEstimate: 4.86, revenueEstimate: 45.3e9, history: quarters([[4.81, 4.11], [5.07, 4.61], [4.96, 4.48], [5.07, 4.84]]) },
    { symbol: 'KO', name: 'The Coca-Cola Company', date: relWorkday(8), session: 'pre', epsEstimate: 0.56, revenueEstimate: 12.05e9 }
  ]
});
export const oneReport = (): EarningsCalendarArtifact => ({ live: true, stamp: { source: 'Sample calendar', at: agoIso(5) }, items: [{ symbol: 'LONGNAME.B', date: relWorkday(34), session: 'unknown' }] });

export const rateSetters = (): CentralBankWatchArtifact => {
  const y = new Date().getFullYear();
  const asOf = relWorkday(-2);
  const bank = (name: string, code: string, calendarUrl: string, moves: [string, number][], more: object = {}) => {
    const [before, last] = moves.slice(-2);
    return { name, code, ratePct: last[1], asOf, calendarUrl, changed: { date: last[0], by: round(last[1] - before[1], 3) }, history: [...moves.map(([date, ratePct]) => ({ date, ratePct })), { date: asOf, ratePct: last[1] }], ...more };
  };
  return {
    title: 'What the central banks charge', stamp: { source: 'Sample figures', at: asOf, timing: 'daily' }, asOf: agoIso(30),
    banks: [
      bank('Federal Reserve', 'Fed', 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', [[`${y - 2}-01-02`, 5.375], [`${y - 2}-09-19`, 4.875], [`${y - 2}-11-08`, 4.625], [`${y - 2}-12-19`, 4.375], [`${y}-09-18`, 4.125], [`${y}-10-29`, 3.625]], { summary: 'It said it will watch how jobs and prices develop.' }),
      bank('European Central Bank', 'ECB', 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html', [[`${y - 2}-01-02`, 4], [`${y - 2}-06-12`, 3.75], [`${y - 2}-10-23`, 3.25], [`${y - 1}-03-12`, 2.5], [`${y}-06-11`, 2]]),
      bank('Bank of England', 'BoE', 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates', [[`${y - 2}-01-02`, 5.25], [`${y - 2}-08-01`, 5], [`${y - 1}-02-06`, 4.5], [`${y}-08-07`, 4]]),
      bank('Bank of Japan', 'BoJ', 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm', [[`${y - 2}-01-02`, -0.1], [`${y - 2}-03-19`, 0.1], [`${y - 2}-08-01`, 0.25], [`${y}-01-24`, 0.5]])
    ]
  };
};
export const oneBank = (): CentralBankWatchArtifact => ({ stamp: { source: 'Sample figures', at: relWorkday(-2), timing: 'daily' }, asOf: agoIso(30), missing: ['Bank of Atlantis'], banks: [{ name: 'Swiss National Bank', code: 'SNB', ratePct: 0, asOf: relWorkday(-2) }] });

export const companyReports = (): CompanyFilingsArtifact => {
  const y = new Date().getFullYear();
  const doc = (n: number) => `https://www.sec.gov/Archives/edgar/data/1/sample-${n}.htm`;
  const ends = [`${y - 2}-12-28`, `${y - 1}-03-29`, `${y - 1}-06-28`, `${y - 1}-09-27`, `${y - 1}-12-27`, `${y}-03-28`, `${y}-06-27`, `${y}-09-26`];
  const month = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const quarterly = (values: number[]) => values.map((value, i) => ({ label: `Quarter to ${month(ends[i])}`, end: ends[i], value, form: i % 4 === 3 ? '10-K' : '10-Q', url: doc(i), ...(i % 4 === 3 ? { workedOut: true } : {}) }));
  const annual = (values: number[]) => values.map((value, i) => ({ label: `Year to Sep ${y - values.length + 1 + i}`, end: `${y - values.length + 1 + i}-09-27`, value, form: '10-K', url: doc(20 + i) }));
  const fact = (key: CompanyFact['key'], label: string, unit: string, quarters: number[], years: number[]): CompanyFact => ({ key, label, unit, quarterly: quarterly(quarters), annual: annual(years) });
  return {
    name: 'Example Devices Inc.', symbol: 'EXMP', cik: '0000000001', exchange: 'Nasdaq', industry: 'Electronic computers', pageUrl: 'https://www.sec.gov/edgar/browse/', stamp: { source: 'Sample filings', at: agoIso(20) },
    facts: [
      fact('revenue', 'Revenue', 'USD', [124.3e9, 95.4e9, 94e9, 102.5e9, 129.1e9, 99.8e9, 98.2e9, 109.4e9], [365.8e9, 394.3e9, 383.3e9, 391e9, 416.2e9, 436.5e9]),
      fact('net_income', 'Net income', 'USD', [36.3e9, 24.8e9, 23.4e9, 27.5e9, 38.9e9, 26.1e9, 25.2e9, 29.6e9], [94.7e9, 99.8e9, 97e9, 93.7e9, 112e9, 119.8e9]),
      fact('eps', 'Earnings per share', 'USD/shares', [2.4, 1.65, 1.57, 1.85, 2.62, 1.77, 1.71, 2.02], [5.61, 6.11, 6.13, 6.08, 7.46, 8.12]),
      fact('operating_cash_flow', 'Cash from operations', 'USD', [29.9e9, 24e9, 27.9e9, 29.7e9, 33.2e9, 25.1e9, 28.4e9, 31e9], [104e9, 122.2e9, 110.5e9, 118.3e9, 111.5e9, 117.7e9]),
      fact('cash', 'Cash', 'USD', [], [34.9e9, 23.6e9, 30e9, 29.9e9, 35.9e9, 38.2e9]),
      fact('debt', 'Debt', 'USD', [], [109.1e9, 99e9, 95.3e9, 85.8e9, 78.3e9, 74.1e9])
    ],
    filings: [
      { form: '8-K', what: 'News report', filed: relWorkday(-6), about: ['Directors or executives changed'], url: doc(91) },
      { form: '10-K', what: 'Annual report', filed: `${y}-10-30`, period: ends[7], url: doc(92) },
      { form: '8-K', what: 'News report', filed: `${y}-10-29`, about: ['Results', 'Statement for investors'], url: doc(93) },
      { form: '10-Q', what: 'Quarterly report', filed: `${y}-07-31`, period: ends[6], url: doc(94) },
      { form: 'DEF 14A', what: 'Shareholder meeting papers', filed: `${y}-01-08`, url: doc(95) }
    ]
  };
};
export const onlyFilings = (): CompanyFilingsArtifact => ({
  name: 'A New Listing Holdings Corporation of Greater Example', cik: '0000000002', pageUrl: 'https://www.sec.gov/edgar/browse/', stamp: { source: 'Sample filings', at: agoIso(20) }, facts: [],
  filings: [{ form: 'S-1', what: 'Plan to sell shares to the public', filed: relWorkday(-12), url: 'https://www.sec.gov/' }]
});

export const tradingDays = (): PnlCalendarArtifact => {
  const roll = dice(101);
  return { title: 'Your trading days', currency: 'USD', days: weekdays(118).filter((_, i) => i % 9 !== 4).map((date, i) => ({ date, value: round(roll() * 420 + 24 + (i === 60 ? -1180 : 0)), ...(i === 60 ? { note: 'Held on for too long' } : {}) })) };
};
export const fewDays = (): PnlCalendarArtifact => ({ currency: 'EUR', days: [{ date: relWorkday(-3), value: 0 }, { date: relWorkday(-2), value: -84.5, note: 'Sold too early' }, { date: relWorkday(-1), value: 212.25 }] });

export const nationalDebt = (): DebtClockArtifact => {
  const amount = 38_412_905_117_442;
  const year = new Date().getFullYear();
  const perSecond = 69_800;
  const history = Array.from({ length: 53 }, (_, i) => ({ date: relDay(-3 - (52 - i) * 7), amount: Math.round(amount - perSecond * 86_400 * 7 * (52 - i) + Math.sin(i / 3) * 9e10 * (i < 52 ? 1 : 0)) }));
  const ends = [10.02, 11.91, 13.56, 14.79, 16.07, 16.74, 17.82, 18.15, 19.57, 20.24, 21.52, 22.72, 26.95, 28.43, 30.93, 33.17, 35.46, 37.64];
  return {
    label: 'US national debt', amount, asOf: relDay(-3), perSecond, previous: { date: relDay(-4), amount: amount - 21_400_000_000 }, history,
    years: ends.map((t, i) => ({ date: `${year - ends.length + i}-09-30`, amount: Math.round(t * 1e12) })),
    heldByPublic: 30_811_203_554_120, heldByGovernment: 7_601_701_563_322, averageRate: { percent: 3.36, date: `${relDay(-35).slice(0, 7)}-28` },
    source: 'Sample figures. The pace per second is the average of the last 12 months', url: 'https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/'
  };
};
export const debtDay = (): DebtClockArtifact => ({ label: 'US national debt', amount: 38_412_905_117_442, asOf: relDay(-3), source: 'Sample figures' });
