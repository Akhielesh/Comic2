// What a small tile says: one number (or the first lines of a list) taken straight from the card's own data.
// Pure. A type it does not know gives null, and the tile shows the card's compact layout instead.
import type {
  ChatArtifact, CurrencyConverterArtifact, DebtClockArtifact, FlightPhase, FlightStatusArtifact, MarketSentimentArtifact, MetricBoardArtifact,
  NewsResultsArtifact, PlacesResultsArtifact, StockQuoteArtifact, TickerTapeArtifact, WeatherArtifact, YieldCurveArtifact
} from '../../../apiTypes';
import { formatPrice } from '../artifacts/kit/format';

export type Direction = 'up' | 'down' | 'flat';

export interface FaceRow {
  label: string;
  value?: string;
  /** Market moves only: inked with the up and down tones, and always worded with a sign. */
  move?: { text: string; direction: Direction };
  meta?: string;
  /** Open-Meteo weather code, drawn as an icon. */
  weather?: number;
}

export interface TileFace {
  /** The number people came for, ready to read. */
  value?: string;
  /** The same number, for telling whether it moved. */
  raw?: number;
  /** How to word a move between two reads: a percentage, or a plain difference with this unit. */
  moveBy?: 'percent' | { one: string; many: string; digits: number };
  caption?: string;
  move?: { text: string; direction: Direction };
  weather?: { code: number; isDay: boolean };
  /** 0 to 100, drawn as a bar with its two ends named. */
  gauge?: { score: number; low: string; high: string };
  spark?: number[];
  rows?: FaceRow[];
  /** Something is happening right now: a market is open, a flight is in the air. */
  live?: string;
}

const dir = (n: number): Direction => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');
const signed = (n: number, digits: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(digits)}`;
const num = (n: number, min: number, max: number) => new Intl.NumberFormat(undefined, { minimumFractionDigits: min, maximumFractionDigits: max }).format(n);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The card's own price format, with more digits below one so a small coin never reads as zero. */
const price = (n: number, currency = 'USD'): string => {
  if (n === 0 || Math.abs(n) >= 1) return formatPrice(n, currency);
  const digits = Math.abs(n) >= 0.01 ? 4 : 8;
  return formatPrice(1, currency).replace(/1(\.0+)?/, num(n, 2, digits));
};

/** The same rule the weather card uses, so the small tile and the full card never disagree. */
const usesFahrenheit = () => ['US', 'LR', 'MM'].includes((typeof navigator === 'undefined' ? '' : navigator.language).split('-')[1]?.toUpperCase() ?? '');
const inUnit = (c: number, f: boolean) => Math.round(f ? (c * 9) / 5 + 32 : c);
const degrees = (c: number, f: boolean) => `${inUnit(c, f)}°`;

const weekday = (iso: string) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { weekday: 'short' });
};

const clock = (iso?: string) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : undefined;
};

const FLIGHT_WORDS: Record<FlightPhase, string> = {
  scheduled: 'On schedule',
  active: 'In the air',
  landed: 'Landed',
  cancelled: 'Cancelled',
  diverted: 'Diverted',
  unknown: 'Status not known'
};

const faces: Partial<Record<ChatArtifact['type'], (data: never) => TileFace | null>> = {
  stock_quote: (d: StockQuoteArtifact) => {
    if (!isNum(d.price)) return null;
    const caption = d.marketState === 'pre' ? 'Before the open' : d.marketState === 'after' ? 'After hours' : d.marketState === 'closed' ? 'Market closed' : 'Today';
    return {
      value: price(d.price, d.currency || 'USD'),
      raw: d.price,
      moveBy: 'percent',
      ...(isNum(d.changePercent) ? { move: { text: `${signed(d.changePercent, 2)}%`, direction: dir(d.changePercent) } } : {}),
      caption,
      spark: d.series?.map((p) => p.close).filter(isNum),
      ...(d.marketState === 'open' ? { live: 'Market open' } : {})
    };
  },
  currency_converter: (d: CurrencyConverterArtifact) => {
    if (!isNum(d.rate)) return null;
    return {
      value: num(d.rate, 2, d.rate < 10 ? 4 : 2),
      raw: d.rate,
      moveBy: 'percent',
      caption: `${d.to} for 1 ${d.from}`,
      ...(isNum(d.vsAvgPct) ? { move: { text: `${signed(d.vsAvgPct, 1)}% vs 30 days`, direction: dir(d.vsAvgPct) } } : {}),
      spark: d.series?.map((p) => p.rate).filter(isNum)
    };
  },
  weather: (d: WeatherArtifact) => {
    if (!isNum(d.current?.tempC)) return null;
    const today = d.daily?.[0];
    const f = usesFahrenheit();
    return {
      value: degrees(d.current.tempC, f),
      raw: inUnit(d.current.tempC, f),
      moveBy: { one: 'degree', many: 'degrees', digits: 0 },
      caption: [d.current.description, today ? `${degrees(today.minC, f)} to ${degrees(today.maxC, f)}` : ''].filter(Boolean).join(', '),
      weather: { code: d.current.code, isDay: d.current.isDay },
      rows: (d.daily ?? []).slice(1, 6).map((day) => ({ label: weekday(day.date), value: degrees(day.maxC, f), meta: degrees(day.minC, f), weather: day.code }))
    };
  },
  market_sentiment: (d: MarketSentimentArtifact) => {
    const [first, second] = d.gauges ?? [];
    if (!first || !isNum(first.score)) return null;
    const name = (m: string) => (m === 'crypto' ? 'Crypto' : 'Stocks');
    return {
      value: String(Math.round(first.score)),
      raw: Math.round(first.score),
      moveBy: { one: 'point', many: 'points', digits: 0 },
      caption: `${name(first.market)}: ${first.rating.toLowerCase()}`,
      gauge: { score: first.score, low: 'Fear', high: 'Greed' },
      ...(second && isNum(second.score) ? { rows: [{ label: name(second.market), value: String(Math.round(second.score)), meta: second.rating.toLowerCase() }] } : {})
    };
  },
  debt_clock: (d: DebtClockArtifact) =>
    isNum(d.amount)
      ? {
          value: `$${(d.amount / 1e12).toFixed(2)}T`,
          raw: d.amount,
          moveBy: 'percent',
          caption: d.previous && isNum(d.previous.amount) ? `${signed((d.amount - d.previous.amount) / 1e9, 0)}B since ${new Date(`${d.previous.date.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : 'US national debt'
        }
      : null,
  flight_status: (d: FlightStatusArtifact) => {
    if (d.unavailable || !d.status) return null;
    const route = d.departure && d.arrival ? `${d.departure.code} to ${d.arrival.code}` : d.flightNumber;
    const lands = clock(d.arrival?.actual ?? d.arrival?.estimated ?? d.arrival?.scheduled);
    const leaves = clock(d.departure?.actual ?? d.departure?.estimated ?? d.departure?.scheduled);
    const inAir = d.status === 'active';
    const status = FLIGHT_WORDS[d.status];
    const late = isNum(d.delayMin) && d.delayMin > 0 ? `${d.delayMin} min late` : '';
    return {
      value: route,
      caption: [d.statusNote || status, late, inAir ? lands && `lands ${lands}` : leaves && `leaves ${leaves}`].filter(Boolean).join(', '),
      ...(inAir ? { live: 'In the air' } : {}),
      rows: [
        { label: 'Leaves', value: leaves ?? 'No time yet', meta: d.departure?.gate ? `Gate ${d.departure.gate}` : undefined },
        { label: 'Lands', value: lands ?? 'No time yet', meta: d.arrival?.gate ? `Gate ${d.arrival.gate}` : undefined }
      ]
    };
  },
  yield_curve: (d: YieldCurveArtifact) => {
    const points = d.latest?.points ?? [];
    const of = (years: number) => points.find((p) => p.years === years)?.yieldPct;
    const ten = of(10);
    const two = of(2);
    if (!isNum(ten)) return null;
    return {
      value: `${ten.toFixed(2)}%`,
      raw: ten,
      moveBy: { one: 'percentage point', many: 'percentage points', digits: 2 },
      caption: isNum(two) ? `10-year. ${ten >= two ? 'Above' : 'Below'} the 2-year by ${Math.abs(ten - two).toFixed(2)}` : '10-year Treasury',
      spark: points.map((p) => p.yieldPct).filter(isNum)
    };
  },
  ticker_tape: (d: TickerTapeArtifact) => {
    const rows = (d.items ?? []).filter((i) => isNum(i.price)).slice(0, 8).map((i): FaceRow => ({
      label: i.name || i.symbol,
      value: price(i.price, i.currency),
      ...(isNum(i.changePercent) ? { move: { text: `${signed(i.changePercent, 2)}%`, direction: dir(i.changePercent) } } : {})
    }));
    return rows.length ? { rows } : null;
  },
  metric_board: (d: MetricBoardArtifact) => {
    const rows = (d.tiles ?? []).slice(0, 6).map((t): FaceRow => ({ label: t.label, value: `${typeof t.value === 'number' ? num(t.value, 0, 2) : t.value}${t.unit ? ` ${t.unit}` : ''}` }));
    return rows.length ? { rows } : null;
  },
  news_results: (d: NewsResultsArtifact) => {
    const rows = (d.items ?? []).slice(0, 4).map((i): FaceRow => ({ label: i.title, meta: i.source }));
    return rows.length ? { rows } : null;
  },
  places_results: (d: PlacesResultsArtifact) => {
    const rows = (d.results ?? []).slice(0, 4).map((p): FaceRow => ({ label: p.name, meta: isNum(p.distanceKm) ? (p.distanceKm < 1 ? `${Math.round(p.distanceKm * 1000)} m away` : `${p.distanceKm.toFixed(1)} km away`) : p.category }));
    return rows.length ? { rows } : null;
  }
};

export const faceOf = (artifact: { type: string; data: unknown } | null | undefined): TileFace | null => {
  if (!artifact) return null;
  const build = faces[artifact.type as ChatArtifact['type']];
  if (!build) return null;
  try {
    return build(artifact.data as never);
  } catch {
    // A card saved by an older version may lack a field; the compact card copes with that better.
    return null;
  }
};

export interface TileChange {
  text: string;
  direction: Direction;
}

const newsUrls = (a: { type: string; data: unknown }) => (a.type === 'news_results' ? ((a.data as NewsResultsArtifact).items ?? []).map((i) => i.url) : null);

/** When the earlier data was read, as people say it: "9:12", or the day when it was not today. */
export const sinceWords = (iso: string, now: Date): string => {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return 'last time';
  if (then.toDateString() === now.toDateString()) return then.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const days = (now.getTime() - then.getTime()) / 86_400_000;
  return days < 6 ? then.toLocaleDateString(undefined, { weekday: 'long' }) : then.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

/** What moved between two reads of the same thing. Null when nothing a person would notice did. */
export const changeBetween = (
  before: { artifact: { type: string; data: unknown }; asOf: string },
  after: { type: string; data: unknown },
  now: Date
): TileChange | null => {
  if (before.artifact.type !== after.type) return null;
  const since = sinceWords(before.asOf, now);
  const old = newsUrls(before.artifact);
  const fresh = newsUrls(after);
  if (old && fresh) {
    const added = fresh.filter((u) => !old.includes(u)).length;
    return added ? { text: `${added} new ${added === 1 ? 'story' : 'stories'} since ${since}`, direction: 'flat' } : null;
  }
  const a = faceOf(before.artifact);
  const b = faceOf(after);
  if (!isNum(a?.raw) || !isNum(b?.raw) || a.raw === b.raw || !b.moveBy) return null;
  const up = b.raw > a.raw;
  const word = up ? 'Up' : 'Down';
  if (b.moveBy === 'percent') {
    if (a.raw === 0) return null;
    const pct = Math.abs((b.raw - a.raw) / a.raw) * 100;
    if (pct < 0.005) return null;
    return { text: `${word} ${pct < 0.1 ? pct.toFixed(2) : pct.toFixed(1)}% since ${since}`, direction: up ? 'up' : 'down' };
  }
  const by = Math.abs(b.raw - a.raw).toFixed(b.moveBy.digits);
  if (Number(by) === 0) return null;
  return { text: `${word} ${by} ${Number(by) === 1 ? b.moveBy.one : b.moveBy.many} since ${since}`, direction: up ? 'up' : 'down' };
};
