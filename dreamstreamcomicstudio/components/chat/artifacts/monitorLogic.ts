import type { ChatArtifact, CurrencyConverterArtifact, MarketSentimentArtifact, NewsResultsArtifact, StockQuoteArtifact, WeatherArtifact } from '../../../apiTypes';
import { quoteText } from './marketWords';
import { unitsOf } from '../../../shared/weather/units';

// What a watched card is watched for: one figure, or a list that grows. Each time it is read the figure is kept on this
// device, so the card can say what changed since one asked and since one last looked.

export type Watched =
  | { kind: 'figure'; name: string; value: number; text: (n: number) => string; money: boolean }
  | { kind: 'list'; name: string; ids: string[]; one: string; many: string };

const fahrenheit = (): boolean => unitsOf(typeof navigator === 'undefined' ? undefined : navigator.language).temp === 'F';
export const watchedOf = (a: ChatArtifact | undefined): Watched | null => {
  if (!a?.data) return null;
  if (a.type === 'stock_quote') {
    const d = a.data as StockQuoteArtifact;
    return Number.isFinite(d.price) && d.symbol ? { kind: 'figure', name: d.name || d.symbol, value: d.price, text: (n) => quoteText(n, d.currency, d.symbol), money: true } : null;
  }
  if (a.type === 'currency_converter') {
    const d = a.data as CurrencyConverterArtifact;
    return Number.isFinite(d.rate) ? { kind: 'figure', name: `${d.from} in ${d.to}`, value: d.rate, text: (n) => n.toLocaleString(undefined, { maximumSignificantDigits: 5 }), money: true } : null;
  }
  if (a.type === 'weather') {
    const d = a.data as WeatherArtifact;
    if (!Number.isFinite(d.current?.tempC)) return null;
    const f = fahrenheit();
    return { kind: 'figure', name: d.location, value: f ? (d.current.tempC * 9) / 5 + 32 : d.current.tempC, text: (n) => `${Math.round(n)} °${f ? 'F' : 'C'}`, money: false };
  }
  if (a.type === 'market_sentiment') {
    const g = (a.data as MarketSentimentArtifact).gauges?.[0];
    return g && Number.isFinite(g.score) ? { kind: 'figure', name: 'the mood of the market', value: g.score, text: (n) => `${Math.round(n)} of 100`, money: false } : null;
  }
  if (a.type === 'news_results') {
    const ids = ((a.data as NewsResultsArtifact).items ?? []).map((i) => i.url).filter(Boolean);
    return ids.length ? { kind: 'list', name: 'headlines', ids, one: 'new headline', many: 'new headlines' } : null;
  }
  return null;
};

export interface Reading {
  at: number;
  v?: number;
  ids?: string[];
}
export interface MonitorEntry {
  log: Reading[];
  /** A figure one wants to hear about, and the side it was on when that was asked. */
  mark?: { at: number; from: 'below' | 'above' };
}
const KEY = 'ds.monitor.v1';
const MOST_READINGS = 60;
const MOST_CARDS = 24;

/** The same question is the same watch, whatever order its parts come in. */
export const monitorKey = (tool: string, args: Record<string, unknown>): string => `${tool}?${Object.keys(args ?? {}).sort().map((k) => `${k}=${JSON.stringify(args[k])}`).join('&')}`;
const readMap = (): Record<string, MonitorEntry> => {
  try {
    const map = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown;
    return map && typeof map === 'object' && !Array.isArray(map) ? (map as Record<string, MonitorEntry>) : {};
  } catch {
    return {};
  }
};
export const loadMonitor = (key: string): MonitorEntry => {
  const e = readMap()[key];
  const log = Array.isArray(e?.log) ? e.log.filter((r) => Number.isFinite(r?.at) && (Number.isFinite(r.v) || Array.isArray(r.ids))) : [];
  const mark = e?.mark && Number.isFinite(e.mark.at) && (e.mark.from === 'below' || e.mark.from === 'above') ? e.mark : undefined;
  return mark ? { log, mark } : { log };
};
export const saveMonitor = (key: string, entry: MonitorEntry): void => {
  try {
    const all = Object.entries({ ...readMap(), [key]: entry }).sort((a, b) => (b[1].log?.at(-1)?.at ?? 0) - (a[1].log?.at(-1)?.at ?? 0));
    window.localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(all.slice(0, MOST_CARDS))));
  } catch {
    // Private mode: it is kept only as long as the page.
  }
};
/** Adds one reading. The very first one is always kept: it is what "since you asked" counts from. */
export const withReading = (log: readonly Reading[], w: Watched, at: number): Reading[] => {
  if (!Number.isFinite(at) || log.some((r) => r.at === at)) return [...log];
  const next = [...log, w.kind === 'figure' ? { at, v: w.value } : { at, ids: w.ids.slice(0, 40) }].sort((a, b) => a.at - b.at);
  return next.length > MOST_READINGS ? [next[0], ...next.slice(next.length - MOST_READINGS + 1)] : next;
};

/** "2 h ago", "yesterday" and so on are the caller's: this says only what changed. */
export const changeSince = (w: Watched, before: Reading | undefined): { text: string; same: boolean } | null => {
  if (!before) return null;
  if (w.kind === 'list') {
    const known = new Set(before.ids ?? []);
    const fresh = w.ids.filter((id) => !known.has(id)).length;
    return { same: !fresh, text: fresh ? `${fresh} ${fresh === 1 ? w.one : w.many}` : `No ${w.many}` };
  }
  if (!Number.isFinite(before.v)) return null;
  const was = w.text(before.v!);
  if (was === w.text(w.value)) return { same: true, text: `Still ${was}` };
  const share = before.v && w.money ? Math.round(((w.value - before.v) / Math.abs(before.v)) * 1000) / 10 : 0;
  // A cent on a large price rounds to nothing: "Up … (+0%)" would contradict itself.
  const pct = share ? ` (${share.toLocaleString(undefined, { maximumFractionDigits: 1, signDisplay: 'always' })}%)` : '';
  return { same: false, text: `${w.value > before.v! ? 'Up' : 'Down'} from ${was}${pct}` };
};

/** Has the figure crossed the one somebody asked to hear about? */
export const markPassed = (w: Watched, mark: MonitorEntry['mark']): boolean => w.kind === 'figure' && !!mark && (mark.from === 'below' ? w.value >= mark.at : w.value <= mark.at);
