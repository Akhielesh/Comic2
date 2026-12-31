// Macro and calendar tools. Every figure and date on these cards is read from a named source at call time; a model may
// choose what to show and may add a short note in words, never a number.
//
//  - show_macro_tiles       FRED (FRED_API_KEY)
//  - get_econ_calendar      Finnhub (FINNHUB_API_KEY, when the plan includes it), else FRED's release days
//  - get_earnings_calendar  Finnhub (FINNHUB_API_KEY)
//  - get_national_debt      US Treasury FiscalData (no key)
//  - render_central_banks   Bank for International Settlements (no key)
//  - render_pnl_calendar    the person's own daily values
//
// Without a source there is no card: the tool says so and offers a web search instead.

import type { ChatTool, ToolExecResult } from './types.js';
import type {
  MacroTilesArtifact,
  MacroTile,
  EconCalendarArtifact,
  EconEvent,
  EarningsCalendarArtifact,
  EarningsItem,
  EarningsSession,
  CentralBankWatchArtifact,
  DataStamp,
  PnlCalendarArtifact,
  PnlDay,
  DebtClockArtifact,
  QuoteQuarter
} from '../../../../apiTypes.js';
import { orStopped, TtlCache } from '../../lib/cache.js';
import { fredEnabled, fredReleaseDates, fredSeries, fredSeriesInfo, fredSeriesUrl, type FredObservation, type FredReleaseDate, type FredUnits } from './fred.js';
import { fetchJson, envKey, HttpStatusError } from './http.js';
import { BIS_SOURCE, policyRates } from './policyRates.js';
import { stampAt, stampText } from './stamp.js';
import { yahooQuotes } from './yahoo.js';

const str = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};

const DAY_MS = 86_400_000;
const isoDay = (d: Date): string => d.toISOString().slice(0, 10);
const dayFrom = (days: number): string => isoDay(new Date(Date.now() + days * DAY_MS));

/** A model's own line, when it is only words: one that carries a rate, a price or an estimate is dropped. */
export const noteInWords = (v: unknown, max: number): string | undefined => {
  const text = str(v, max);
  return text && !/[$€£¥₹]\s?\d|\d[\d.,]*\s?(%|percent|bps|basis points|pp\b|bn\b|billion|million|trillion)|\bEPS\b[^.]*\d/i.test(text) ? text : undefined;
};

/** No source answered: say so, never guess, and offer the search that can find it. */
const nothingToShow = (what: string, ask: string, failure: 'provider' | 'not_configured' | 'empty'): ToolExecResult => ({
  content: `${failure === 'empty' ? `The source has nothing for ${what}` : `No source here has ${what} right now`}. No card was shown. Say that in one line, then use web_search if the user needs it today and name the page you read. Do NOT give figures or dates from memory.`,
  failure,
  routes: [{ kind: 'send', label: 'Search the web for it', text: ask }],
  notice: { level: 'warn', message: `${what[0].toUpperCase()}${what.slice(1)}: nothing to show right now.`, fix: 'Try again later, or search the web for it.' }
});

// ------------------------------------------------------------------ macro tiles ---

interface KnownSeries {
  label: string;
  unit: string;
  units: FredUnits;
  /** Readings to draw. */
  take: number;
  /** What one unit of the source is in the unit shown. */
  scale?: number;
  release?: RegExp;
  /** What people call it. */
  asked?: RegExp;
}

const CPI = /^Consumer Price Index$/;
const JOBS = /^Employment Situation$/;
const GDP = /^Gross Domestic Product$/;
const PCE = /^Personal Income and Outlays$/;
const RETAIL = /^Advance Monthly Sales for Retail and Food Services$/;
const CLAIMS = /^Unemployment Insurance Weekly Claims Report$/;
const PPI = /^Producer Price Index$/;
const HOUSING = /^New Residential Construction$/;
const OUTPUT = /^G\.17 Industrial Production and Capacity Utilization$/;

/** How each series is shown. An index level says little, so price indexes are shown as the change over a year. */
const SERIES: Record<string, KnownSeries> = {
  CPIAUCSL: { label: 'Inflation, CPI (past year)', unit: '%', units: 'pc1', take: 24, release: CPI, asked: /\bcpi\b|inflation/i },
  CPILFESL: { label: 'Core CPI (past year)', unit: '%', units: 'pc1', take: 24, release: CPI, asked: /core cpi|core inflation/i },
  PCEPI: { label: 'PCE prices (past year)', unit: '%', units: 'pc1', take: 24, release: PCE, asked: /\bpce\b/i },
  PCEPILFE: { label: 'Core PCE prices (past year)', unit: '%', units: 'pc1', take: 24, release: PCE, asked: /core pce/i },
  PPIACO: { label: 'Producer prices (past year)', unit: '%', units: 'pc1', take: 24, release: PPI, asked: /\bppi\b|producer price/i },
  UNRATE: { label: 'Unemployment rate', unit: '%', units: 'lin', take: 24, release: JOBS, asked: /unemploy|jobless rate/i },
  PAYEMS: { label: 'Jobs added in the month', unit: 'K', units: 'chg', take: 24, release: JOBS, asked: /payroll|nfp|jobs/i },
  ICSA: { label: 'New jobless claims (week)', unit: 'K', units: 'lin', take: 52, scale: 0.001, release: CLAIMS, asked: /claims/i },
  FEDFUNDS: { label: 'Fed funds rate (month)', unit: '%', units: 'lin', take: 24, asked: /fed funds|policy rate/i },
  DFEDTARU: { label: 'Fed target, upper bound', unit: '%', units: 'lin', take: 365 },
  GDPC1: { label: 'Real GDP (past year)', unit: '%', units: 'pc1', take: 12, release: GDP, asked: /\bgdp\b|growth/i },
  A191RL1Q225SBEA: { label: 'Real GDP (quarter, yearly pace)', unit: '%', units: 'lin', take: 12, release: GDP },
  GDP: { label: 'GDP (yearly pace)', unit: 'T USD', units: 'lin', take: 12, scale: 0.001, release: GDP },
  RSAFS: { label: 'Retail sales (month)', unit: '%', units: 'pch', take: 24, release: RETAIL, asked: /retail/i },
  INDPRO: { label: 'Industrial output (past year)', unit: '%', units: 'pc1', take: 24, release: OUTPUT, asked: /industrial/i },
  HOUST: { label: 'Housing starts (yearly pace)', unit: 'K', units: 'lin', take: 24, release: HOUSING, asked: /housing/i },
  MORTGAGE30US: { label: '30-year mortgage', unit: '%', units: 'lin', take: 52, asked: /mortgage/i },
  M2SL: { label: 'M2 money (past year)', unit: '%', units: 'pc1', take: 24, asked: /\bm2\b|money supply/i },
  DGS2: { label: '2-year Treasury yield', unit: '%', units: 'lin', take: 65 },
  DGS10: { label: '10-year Treasury yield', unit: '%', units: 'lin', take: 65, asked: /10[- ]?y/i },
  DGS30: { label: '30-year Treasury yield', unit: '%', units: 'lin', take: 65 },
  T10Y2Y: { label: '10-year minus 2-year yield', unit: 'pp', units: 'lin', take: 65, asked: /spread|2s10s/i },
  T10YIE: { label: 'Expected inflation, 10 years', unit: '%', units: 'lin', take: 65 }
};
const DEFAULT_SERIES = ['CPIAUCSL', 'UNRATE', 'PAYEMS', 'FEDFUNDS', 'GDPC1', 'DGS10'];

/** "23 months", "12 weeks", "3 years": how far a line of readings reaches back. */
const spanWords = (from: string, to: string): string => {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
  const [n, word] = days < 60 ? [days, 'day'] : days < 180 ? [Math.round(days / 7), 'week'] : days < 1_100 ? [Math.round(days / 30.44), 'month'] : [Math.round(days / 365.25), 'year'];
  return `${n} ${word}${n === 1 ? '' : 's'}`;
};
const tidy = (n: number): number => Number(n.toFixed(Math.abs(n) >= 100 ? 1 : 2));

const filled = (tile: MacroTile, readings: FredObservation[], scale = 1): MacroTile => {
  const [latest, before] = readings;
  if (!latest) return tile;
  const line = [...readings].reverse();
  return {
    ...tile,
    value: tidy(latest.value * scale),
    ...(before ? { delta: tidy((latest.value - before.value) * scale) } : {}),
    ...(line.length > 1 ? { spark: line.map((o) => tidy(o.value * scale)), history: line.map((o) => ({ date: o.date, value: tidy(o.value * scale) })), sparkRange: spanWords(line[0].date, latest.date) } : {}),
    asOf: latest.date,
    source: 'FRED',
    live: true
  };
};

const readTile = async (asked: { label?: string; seriesId?: string }, releases: Promise<FredReleaseDate[]>): Promise<MacroTile> => {
  const id = asked.seriesId ?? Object.keys(SERIES).filter((k) => asked.label && SERIES[k].asked?.test(asked.label)).at(-1);
  if (!id) return { label: asked.label ?? 'Indicator' };
  const url = fredSeriesUrl(id);
  const spec = SERIES[id];
  if (spec) {
    const tile: MacroTile = { label: spec.label, seriesId: id, unit: spec.unit, url };
    const [readings, dates] = await Promise.all([fredSeries(id, { units: spec.units, limit: spec.take }).catch(() => []), releases]);
    const next = spec.release && dates.find((d) => spec.release!.test(d.name) && d.date >= dayFrom(0))?.date;
    return filled(next ? { ...tile, nextRelease: next } : tile, readings, spec.scale);
  }
  // A series this server has no words for: its own title and unit, not the model's.
  const info = await fredSeriesInfo(id).catch(() => null);
  const tile: MacroTile = { label: info?.title.slice(0, 60) ?? asked.label ?? id, seriesId: id, unit: info?.units.slice(0, 16) || undefined, url };
  if (!info || info.restricted) return tile;
  return filled(tile, await fredSeries(id, { limit: info.frequency === 'D' ? 65 : 24 }).catch(() => []));
};

export const macroTilesTool: ChatTool = {
  name: 'show_macro_tiles',
  description:
    'Show a wall of US MACRO INDICATOR tiles (inflation, unemployment, jobs, GDP, Fed funds, yields…): the latest published reading, the change from the reading before, a small chart and the next release day. Use for "how is the economy doing", inflation/jobs/rates questions, or a macro dashboard. Name the FRED series ids you want (CPIAUCSL, CPILFESL, PCEPILFE, UNRATE, PAYEMS, ICSA, FEDFUNDS, GDPC1, RSAFS, HOUST, MORTGAGE30US, DGS10, T10Y2Y…); the server reads every figure. Omit tiles for the core set. Never pass figures.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      tiles: {
        type: 'array',
        description: '3–9 indicators. Omit for the core US set.',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string', description: 'What it is, e.g. "Unemployment".' },
            seriesId: { type: 'string', description: 'FRED series id, e.g. "UNRATE".' }
          },
          required: ['label']
        }
      }
    }
  },
  execute: async (args) => {
    const asked = (Array.isArray(args?.tiles) ? args.tiles : [])
      .flatMap((t) => {
        const r = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
        const id = str(r.seriesId, 40)?.toUpperCase();
        const seriesId = id && /^[A-Z0-9_]+$/.test(id) ? id : undefined;
        const label = str(r.label, 60);
        return seriesId || label ? [{ label, seriesId }] : [];
      })
      .slice(0, 12);
    const wanted = asked.length ? asked : DEFAULT_SERIES.map((seriesId) => ({ label: undefined, seriesId }));
    const names = wanted.map((w) => w.label ?? SERIES[w.seriesId ?? '']?.label ?? w.seriesId).join(', ');
    const ask = `Search the web for the latest published US figures: ${names}`;
    if (!fredEnabled()) return nothingToShow('US economic figures', ask, 'not_configured');
    const releases = fredReleaseDates(dayFrom(0), dayFrom(45)).catch(() => [] as FredReleaseDate[]);
    const tiles = await Promise.all(wanted.map((w) => readTile(w, releases)));
    const read = tiles.filter((t) => t.live);
    if (!read.length) return nothingToShow('US economic figures', ask, 'provider');
    const blank = tiles.filter((t) => !t.live).map((t) => t.label);
    const data: MacroTilesArtifact = {
      title: str(args?.title, 80),
      tiles,
      live: !blank.length,
      asOf: new Date().toISOString()
    };
    return {
      content: [
        `Macro tiles, each the latest published reading from FRED: ${read
          .map((t) => `${t.label} ${t.value}${t.unit === '%' ? '%' : ` ${t.unit ?? ''}`} (period starting ${t.asOf}${t.delta !== undefined ? `, ${t.delta >= 0 ? '+' : ''}${t.delta} from the reading before` : ''})`)
          .join('; ')}.`,
        blank.length ? `No reading for ${blank.join(', ')}: the tile shows a dash. Say so and do NOT give a figure from memory.` : '',
        'The wall is shown to the user: add one short macro read, not a restatement.'
      ].filter(Boolean).join(' '),
      artifacts: [{ type: 'macro_tiles', data }],
      citations: read.slice(0, 6).map((t) => ({ url: t.url!, title: `FRED: ${t.label}` }))
    };
  }
};

// ------------------------------------------------------------- economic calendar ---

const FINNHUB = 'https://finnhub.io/api/v1';

const IMPACT_MAP: Record<string, 1 | 2 | 3> = { low: 1, medium: 2, high: 3 };

/** A plan that does not include the calendar answers 403 every time: asked again a day later, not on every card. */
const refusedToday = new TtlCache<true>(DAY_MS, 1);
/** Test helper. */
export const __resetMacro = (): void => {
  refusedToday.clear();
  pastQuarters.clear();
  debtPast.clear();
};

const eventsFromFinnhub = async (from: string, to: string, signal?: AbortSignal): Promise<EconEvent[]> => {
  const key = envKey('FINNHUB_API_KEY');
  if (!key || refusedToday.get('calendar')) return [];
  try {
    const data = await fetchJson<{ economicCalendar?: Record<string, unknown>[] }>(
      `${FINNHUB}/calendar/economic?from=${from}&to=${to}&token=${encodeURIComponent(key)}`,
      { signal, timeoutMs: 6_000 }
    );
    return (data.economicCalendar ?? []).flatMap((r): EconEvent[] => {
      const time = str(r.time, 32);
      const title = str(r.event, 140);
      if (!time || !title) return [];
      return [
        {
          // "YYYY-MM-DD HH:mm:ss" in UTC: said, or every reader's clock would take it for its own.
          time: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(time) ? `${time.replace(' ', 'T')}Z` : time,
          title,
          country: str(r.country, 8),
          importance: IMPACT_MAP[String(r.impact ?? '').toLowerCase()],
          actual: num(r.actual),
          forecast: num(r.estimate),
          previous: num(r.prev),
          unit: str(r.unit, 12)
        }
      ];
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    if (err instanceof HttpStatusError && [401, 402, 403].includes(err.status)) refusedToday.set('calendar', true);
    return [];
  }
};

/** The releases people plan around, by the name FRED gives them. */
const RELEASES: { match: RegExp; title: string; importance: 1 | 2 | 3 }[] = [
  { match: CPI, title: 'Consumer prices (CPI)', importance: 3 },
  { match: JOBS, title: 'Jobs report', importance: 3 },
  { match: GDP, title: 'Gross domestic product (GDP)', importance: 3 },
  { match: PCE, title: 'Personal income, spending and PCE prices', importance: 3 },
  { match: RETAIL, title: 'Retail sales', importance: 2 },
  { match: PPI, title: 'Producer prices (PPI)', importance: 2 },
  { match: /^Job Openings and Labor Turnover Survey$/, title: 'Job openings (JOLTS)', importance: 2 },
  { match: OUTPUT, title: 'Industrial production', importance: 2 },
  { match: HOUSING, title: 'Housing starts and permits', importance: 2 },
  { match: /^Employment Cost Index$/, title: 'Employment cost index', importance: 2 },
  { match: /^U\.S\. International Trade in Goods and Services$/, title: 'Trade balance', importance: 1 },
  { match: /^New Residential Sales$/, title: 'New home sales', importance: 1 },
  { match: CLAIMS, title: 'Weekly jobless claims', importance: 1 }
];
const eventsFromFred = async (from: string, to: string): Promise<EconEvent[]> => {
  if (!fredEnabled()) return [];
  const dates = await fredReleaseDates(from, to).catch(() => []);
  return dates.flatMap((d): EconEvent[] => {
    const known = RELEASES.find((r) => r.match.test(d.name));
    return known
      ? [
          {
            time: d.date,
            title: known.title,
            country: 'US',
            importance: known.importance,
            ...(d.releaseId ? { url: `https://fred.stlouisfed.org/release?rid=${d.releaseId}` } : {})
          }
        ]
      : [];
  });
};

/** The most important forty, in the order they happen. */
const forTheCard = (events: EconEvent[]): EconEvent[] =>
  [...events]
    .sort((a, b) => (b.importance ?? 0) - (a.importance ?? 0))
    .slice(0, 40)
    .sort((a, b) => a.time.localeCompare(b.time));

export const econCalendarTool: ChatTool = {
  name: 'get_econ_calendar',
  description:
    'Show the ECONOMIC CALENDAR as a timeline: published release dates (CPI, jobs report, GDP…) with importance and, when the source has them, times, forecasts and results. Use for "what economic data is out this week" or macro planning. The server reads every event; never pass events yourself.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      days: { type: 'number', description: 'Days ahead to cover (default 7, max 31). The past 2 days are included.' }
    }
  },
  execute: async (args, signal) => {
    const days = Math.max(1, Math.min(31, num(args?.days) ?? 7));
    const from = dayFrom(-2);
    const to = dayFrom(days);
    let events = forTheCard(await eventsFromFinnhub(from, to, signal));
    // A list and when it was read: it has no market and no delay.
    let stamp: DataStamp = { source: 'Finnhub', url: 'https://finnhub.io', at: new Date().toISOString() };
    if (!events.length) {
      events = forTheCard(await eventsFromFred(from, to));
      stamp = { source: 'FRED release calendar', url: 'https://fred.stlouisfed.org/releases/calendar', at: isoDay(new Date()), note: 'US releases, by day' };
    }
    if (!events.length) {
      const configured = Boolean(envKey('FINNHUB_API_KEY')) || fredEnabled();
      return nothingToShow('economic release dates', `Search the web for the US economic releases in the next ${days} days`, configured ? 'provider' : 'not_configured');
    }
    const daysOnly = events.every((e) => e.time.length === 10);
    const data: EconCalendarArtifact = { title: str(args?.title, 80), events, stamp, live: true, asOf: new Date().toISOString() };
    return {
      content: [
        `Economic calendar (${events.length} releases, ${from} to ${to}, source ${stamp.source}): ${events
          .filter((e) => e.importance === 3)
          .slice(0, 6)
          .map((e) => `${e.title} ${e.time.slice(0, 10)}`)
          .join('; ') || 'no release of the highest importance'}.`,
        daysOnly ? 'It has the days only: do NOT add times, forecasts or results from memory. Central bank meetings are not on it.' : '',
        'It is shown to the user: point out the release that matters most, do not list everything.'
      ].filter(Boolean).join(' '),
      artifacts: [{ type: 'econ_calendar', data }],
      citations: [{ url: stamp.url!, title: stamp.source }]
    };
  }
};

// ------------------------------------------------------------- earnings calendar ---

const SESSION_MAP: Record<string, EarningsSession> = { bmo: 'pre', amc: 'after', dmh: 'during' };

const pastQuarters = new TtlCache<QuoteQuarter[]>(12 * 3_600_000, 200);
/** What a company earned per share in its last quarters beside what was expected, oldest first. */
const readPastQuarters = (symbol: string, key: string, signal?: AbortSignal): Promise<QuoteQuarter[]> =>
  orStopped(
    pastQuarters.getOrSet(symbol, async () => {
      const rows = await fetchJson<{ period?: string; actual?: number | null; estimate?: number | null }[]>(`${FINNHUB}/stock/earnings?symbol=${encodeURIComponent(symbol)}&token=${encodeURIComponent(key)}`, { timeoutMs: 5_000 });
      return (Array.isArray(rows) ? rows : [])
        .flatMap((r): QuoteQuarter[] => {
          const [actual, expected] = [num(r.actual), num(r.estimate)];
          return /^\d{4}-\d{2}-\d{2}$/.test(r.period ?? '') && (actual !== undefined || expected !== undefined)
            ? [{ end: r.period!, ...(actual !== undefined ? { actual } : {}), ...(expected !== undefined ? { expected } : {}) }]
            : [];
        })
        .sort((a, b) => a.end.localeCompare(b.end))
        .slice(-8);
    }),
    signal
  );

export const earningsCalendarTool: ChatTool = {
  name: 'get_earnings_calendar',
  description:
    'Show UPCOMING EARNINGS as a countdown: report date, before or after the bell, and the EPS estimate per company. Use for "who reports this week", earnings-season planning, or "when does X report" (pass `symbols`). The server reads every date and estimate. You may add a `notes` line per company in words only (what to watch); never dates or figures.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      days: { type: 'number', description: 'Days ahead (default 7, or 100 when symbols are given; max 31 without symbols).' },
      symbols: { type: 'array', items: { type: 'string' }, description: 'Companies to look up, e.g. ["AAPL"]. Up to 8. Omit for everyone in the window.' },
      notes: {
        type: 'array',
        description: 'Optional: one short line per company on what to watch. Words only, no figures.',
        items: { type: 'object', properties: { symbol: { type: 'string' }, note: { type: 'string' } }, required: ['symbol', 'note'] }
      }
    }
  },
  execute: async (args, signal) => {
    const symbols = [
      ...new Set((Array.isArray(args?.symbols) ? (args.symbols as unknown[]) : []).map((s) => String(s).trim().toUpperCase()).filter((s) => /^[A-Z][A-Z.-]{0,9}$/.test(s)))
    ].slice(0, 8);
    const days = symbols.length ? Math.max(1, Math.min(120, num(args?.days) ?? 100)) : Math.max(1, Math.min(31, num(args?.days) ?? 7));
    const who = symbols.length ? symbols.join(', ') : 'the companies reporting soon';
    const ask = symbols.length ? `Search the web for the next earnings date of ${who}` : `Search the web for the biggest earnings reports in the next ${days} days`;
    const key = envKey('FINNHUB_API_KEY');
    if (!key) return nothingToShow('earnings dates', ask, 'not_configured');
    const notes = new Map(
      (Array.isArray(args?.notes) ? args.notes : []).flatMap((n) => {
        const r = (n && typeof n === 'object' ? n : {}) as Record<string, unknown>;
        const note = noteInWords(r.note, 160);
        const symbol = str(r.symbol, 12)?.toUpperCase();
        return note && symbol ? [[symbol, note] as const] : [];
      })
    );
    const read = async (symbol?: string) => {
      const data = await fetchJson<{ earningsCalendar?: Record<string, unknown>[] }>(
        `${FINNHUB}/calendar/earnings?from=${dayFrom(-1)}&to=${dayFrom(days)}${symbol ? `&symbol=${encodeURIComponent(symbol)}` : ''}&token=${encodeURIComponent(key)}`,
        { signal, timeoutMs: 7_000 }
      );
      return data.earningsCalendar ?? [];
    };
    const answers = await Promise.allSettled(symbols.length ? symbols.map((s) => read(s)) : [read()]);
    if (signal?.aborted) throw signal.reason;
    if (answers.every((a) => a.status === 'rejected')) return nothingToShow('earnings dates', ask, 'provider');
    const items = answers
      .flatMap((a) => (a.status === 'fulfilled' ? a.value : []))
      .flatMap((r): EarningsItem[] => {
        const symbol = str(r.symbol, 12)?.toUpperCase();
        const date = str(r.date, 10);
        if (!symbol || !date) return [];
        return [
          {
            symbol,
            date,
            session: SESSION_MAP[String(r.hour ?? '').toLowerCase()] ?? 'unknown',
            epsEstimate: num(r.epsEstimate),
            epsActual: num(r.epsActual),
            revenueEstimate: num(r.revenueEstimate),
            revenueActual: num(r.revenueActual),
            preview: notes.get(symbol)
          }
        ];
      })
      // The largest companies first when there are more than fit: the ones people ask about.
      .sort((a, b) => (b.revenueEstimate ?? 0) - (a.revenueEstimate ?? 0))
      .slice(0, 20)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (!items.length) return nothingToShow(`an earnings date for ${who}`, ask, 'empty');
    const none = symbols.filter((s) => !items.some((i) => i.symbol === s));
    // The past quarters of the companies that were asked for by name. A whole week of companies would be a call each.
    if (symbols.length) {
      const past = new Map((await Promise.all(symbols.map(async (s) => [s, await readPastQuarters(s, key, signal).catch(() => [])] as const))));
      for (const item of items) {
        const quarters = past.get(item.symbol);
        if (quarters?.length) item.history = quarters;
      }
    }
    // The calendar has symbols only. Their names come in one call, and a card without them still reads.
    const names = new Map((await yahooQuotes(items.map((i) => i.symbol), Date.now() + 2_500).catch(() => [])).map((q) => [q.symbol, q.name] as const));
    for (const item of items) item.name = names.get(item.symbol);
    const stamp: DataStamp = { source: 'Finnhub', url: 'https://finnhub.io', at: new Date().toISOString() };
    const data: EarningsCalendarArtifact = { title: str(args?.title, 80), items, stamp, live: true, asOf: new Date().toISOString() };
    return {
      content: [
        `Earnings dates from Finnhub: ${items.slice(0, 10).map((i) => `${i.symbol} ${i.date}${i.session === 'pre' ? ' before the open' : i.session === 'after' ? ' after the close' : ''}${i.epsEstimate !== undefined ? `, EPS estimate ${i.epsEstimate}` : ''}`).join('; ')}.`,
        'A date can still move until the company confirms it.',
        none.length ? `No date for ${none.join(', ')}: say so and do NOT give one from memory.` : '',
        'The countdown is shown to the user: call out the report that matters most to them.'
      ].filter(Boolean).join(' '),
      artifacts: [{ type: 'earnings_calendar', data }],
      citations: [{ url: 'https://finnhub.io', title: 'Finnhub earnings calendar' }]
    };
  }
};

// ---------------------------------------------------------------- national debt ---

const FISCAL_DATA = 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny';
const FISCAL_SERVICE = 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od';
const DEBT_PAGE = 'https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/';
const YEAR_DAYS = 365;

interface DebtDay {
  date: string;
  amount: number;
}
interface DebtPast {
  years?: DebtDay[];
  averageRate?: { percent: number; date: string };
}
const debtPast = new TtlCache<DebtPast>(12 * 3_600_000, 1);
/** The totals of past fiscal years and the average rate on the debt: extras, each may be missing. */
const readDebtPast = (): Promise<DebtPast> =>
  debtPast.getOrSet('us', async () => {
    const rows = async <T>(path: string, params: Record<string, string>): Promise<T[]> =>
      (await fetchJson<{ data?: T[] }>(`${FISCAL_SERVICE}/${path}?${new URLSearchParams(params)}`, { timeoutMs: 5_000 })).data ?? [];
    const [ends, rates] = await Promise.allSettled([
      rows<{ record_date?: string; debt_outstanding_amt?: string }>('debt_outstanding', { fields: 'record_date,debt_outstanding_amt', sort: '-record_date', 'page[size]': '40' }),
      rows<{ record_date?: string; avg_interest_rate_amt?: string }>('avg_interest_rates', { fields: 'record_date,avg_interest_rate_amt', filter: 'security_desc:eq:Total Interest-bearing Debt', sort: '-record_date', 'page[size]': '1' })
    ]);
    if (ends.status === 'rejected' && rates.status === 'rejected') throw ends.reason;
    const years = (ends.status === 'fulfilled' ? ends.value : [])
      .flatMap((r): DebtDay[] => {
        const amount = num(r.debt_outstanding_amt);
        return amount !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(r.record_date ?? '') ? [{ date: r.record_date!, amount }] : [];
      })
      .reverse();
    const rate = rates.status === 'fulfilled' ? rates.value[0] : undefined;
    const percent = num(rate?.avg_interest_rate_amt);
    return { ...(years.length > 1 ? { years } : {}), ...(percent !== undefined && rate?.record_date ? { averageRate: { percent, date: rate.record_date } } : {}) };
  });
/**
 * How fast the debt grew over the last twelve months, per second. One day says nothing: large sums fall due and are
 * borrowed again on single days, so the pace of one day can be tenfold or point the other way. `days` newest first. Pure.
 */
export const debtPace = (days: DebtDay[]): { perSecond: number; from: string } | undefined => {
  const latest = days[0];
  if (!latest) return undefined;
  const age = (d: DebtDay) => (Date.parse(latest.date) - Date.parse(d.date)) / DAY_MS;
  const before = days.find((d) => age(d) >= YEAR_DAYS);
  return before && age(before) < YEAR_DAYS + 15 ? { perSecond: (latest.amount - before.amount) / (age(before) * 86_400), from: before.date } : undefined;
};

export const nationalDebtTool: ChatTool = {
  name: 'get_national_debt',
  description:
    'Get the US national debt as the Treasury last published it ("Debt to the Penny", each working day), drawn as a running counter that moves on at the average pace of the last twelve months, which is an estimate. Use when the user asks about the national debt, deficits in dollar terms, or wants the debt-clock widget.',
  parameters: { type: 'object', properties: {} },
  execute: async (_args, signal) => {
    try {
      const q = new URLSearchParams({ fields: 'record_date,tot_pub_debt_out_amt,debt_held_public_amt,intragov_hold_amt', filter: `record_date:gte:${dayFrom(-YEAR_DAYS - 25)}`, sort: '-record_date', 'page[size]': '320' });
      const past = readDebtPast().catch(() => undefined);
      const data = await fetchJson<{ data?: { record_date?: string; tot_pub_debt_out_amt?: string; debt_held_public_amt?: string; intragov_hold_amt?: string }[] }>(`${FISCAL_DATA}?${q}`, { signal });
      const days = (data.data ?? []).flatMap((r): DebtDay[] => {
        const value = num(r.tot_pub_debt_out_amt);
        return value !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(r.record_date ?? '') ? [{ date: r.record_date!, amount: value }] : [];
      });
      const [latest, previous] = days;
      if (!latest) throw new Error('feed returned no usable rows');
      const { amount } = latest;
      const pace = debtPace(days);
      const newest = data.data?.find((r) => r.record_date === latest.date);
      const [heldByPublic, heldByGovernment] = [num(newest?.debt_held_public_amt), num(newest?.intragov_hold_amt)];
      // One day a week is enough for a line of a year.
      const history = days.filter((_, i) => i % 5 === 0).reverse();
      const more = await orStopped(past, signal);
      const artifact: DebtClockArtifact = {
        label: 'US national debt',
        amount,
        asOf: latest.date,
        ...(pace ? { perSecond: pace.perSecond } : {}),
        ...(previous ? { previous } : {}),
        ...(history.length > 5 ? { history } : {}),
        ...(more?.years ? { years: more.years } : {}),
        ...(more?.averageRate ? { averageRate: more.averageRate } : {}),
        ...(heldByPublic !== undefined && heldByGovernment !== undefined ? { heldByPublic, heldByGovernment } : {}),
        url: DEBT_PAGE,
        // The card prints this line, so the estimate is named where the counter moves.
        source: `US Treasury${pace ? '. The pace per second is the average of the last 12 months' : ', Debt to the Penny'}`
      };
      const trillions = (amount / 1e12).toFixed(2);
      return {
        content: `US national debt: $${trillions}T, published by the US Treasury for ${latest.date}.${pace ? ` Since ${pace.from} it ${pace.perSecond < 0 ? 'fell' : 'grew'} by about $${Math.round(Math.abs(pace.perSecond)).toLocaleString('en-US')} a second on average. The card counts on from the published figure at that pace: an estimate, so give the published figure with its day.` : ''} The card is shown: one line of context beats restating the number.`,
        artifacts: [{ type: 'debt_clock', data: artifact }],
        citations: [{ url: 'https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/', title: 'Treasury FiscalData — Debt to the Penny' }]
      };
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn(`[national-debt] ${(err as Error)?.message || 'failed'}`);
      return nothingToShow('the US national debt', 'Search the web for the US national debt today', 'provider');
    }
  }
};

// ------------------------------------------------------------- central bank watch ---

export const centralBanksTool: ChatTool = {
  name: 'render_central_banks',
  description:
    'Show a CENTRAL BANK WATCH board: per bank the current policy rate, its last change and three years of moves, with a link to the bank\'s own meeting dates. Use for "what is the Fed rate", rate decisions, or comparing monetary policy. Name the banks (Fed, ECB, BoE, BoJ, BoC, SNB, RBA, RBI…) or omit them for the main six; the server reads every rate. You may add a `summary` line per bank in words only (the tone of its latest statement, from a page you read this turn); never rates or dates.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      banks: {
        type: 'array',
        description: '1–8 banks. Omit for the main six.',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'e.g. "Fed", "ECB", "Bank of England".' },
            summary: { type: 'string', description: 'One line in words on its latest communication. No figures.' }
          },
          required: ['name']
        }
      }
    }
  },
  execute: async (args, signal) => {
    const asked = (Array.isArray(args?.banks) ? args.banks : [])
      .flatMap((b) => {
        const r = (typeof b === 'string' ? { name: b } : b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
        const name = str(r.name, 60) ?? str(r.code, 8);
        return name ? [{ name, summary: noteInWords(r.summary, 200) }] : [];
      })
      .slice(0, 8);
    const ask = `Search the web for the current policy rate of ${asked.length ? asked.map((b) => b.name).join(', ') : 'the main central banks'}`;
    let read: Awaited<ReturnType<typeof policyRates>>;
    try {
      read = await policyRates(asked.map((b) => b.name));
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn(`[central-banks] ${(err as Error)?.message || 'failed'}`);
      return nothingToShow('central bank rates', ask, 'provider');
    }
    const { banks, missing } = read;
    if (!banks.length) return nothingToShow(`a policy rate for ${asked.map((b) => b.name).join(', ')}`, ask, 'empty');
    // A line belongs to the bank it was written for: matched by asking for that name alone.
    for (const line of asked) {
      if (!line.summary) continue;
      const one = (await policyRates([line.name])).banks[0];
      const bank = one && banks.find((b) => b.name === one.name);
      if (bank) bank.summary = line.summary;
    }
    const oldest = banks.map((b) => b.asOf!).sort()[0];
    const stamp = stampAt({ source: 'Bank for International Settlements', url: BIS_SOURCE.url, at: oldest });
    const data: CentralBankWatchArtifact = { title: str(args?.title, 80), banks, stamp, ...(missing.length ? { missing } : {}), asOf: new Date().toISOString() };
    return {
      content: [
        `Policy rates: ${banks
          .map((b) => `${b.name} ${b.ratePct}%${b.rateName ? ` (${b.rateName.toLowerCase()})` : ''} as of ${b.asOf}${b.changed ? `, last changed ${b.changed.date} by ${b.changed.by > 0 ? '+' : ''}${b.changed.by} points` : ', no change in three years'}`)
          .join('; ')}.`,
        stampText(stamp),
        'The figures reach this source some days late: for a decision this week, check the news with web_search.',
        missing.length ? `No published rate for ${missing.join(', ')}: say so and do NOT give one from memory.` : '',
        'The board is shown to the user: add only what changed recently.'
      ].filter(Boolean).join(' '),
      artifacts: [{ type: 'central_bank_watch', data }],
      citations: [BIS_SOURCE]
    };
  }
};

// ---------------------------------------------------------------- P&L calendar ---

export const pnlCalendarTool: ChatTool = {
  name: 'render_pnl_calendar',
  description:
    'Render a GitHub-style CALENDAR HEATMAP of daily values — trading P&L, savings, workout minutes, words written: any signed daily series. Green/red intensity by value, with total, win-rate and best/worst footer. Use when the user shares or asks to visualize day-by-day performance.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      currency: { type: 'string', description: 'ISO code when values are money.' },
      unit: { type: 'string', description: 'Unit when not money, e.g. "%", "min".' },
      days: {
        type: 'array',
        description: 'Daily values (up to ~200; gaps are fine).',
        items: {
          type: 'object',
          properties: {
            date: { type: 'string', description: 'ISO date.' },
            value: { type: 'number' },
            note: { type: 'string' }
          },
          required: ['date', 'value']
        }
      }
    },
    required: ['days']
  },
  execute: async (args) => {
    const days: PnlDay[] = (Array.isArray(args?.days) ? args.days : [])
      .flatMap((d): PnlDay[] => {
        if (!d || typeof d !== 'object') return [];
        const r = d as Record<string, unknown>;
        const date = str(r.date, 24);
        const value = num(r.value);
        if (!date || value === undefined || Number.isNaN(new Date(date).getTime())) return [];
        return [{ date, value, note: str(r.note, 120) }];
      })
      .slice(0, 220);
    if (!days.length) return { content: 'No usable daily values were provided (each needs an ISO date and a numeric value).' };
    const data: PnlCalendarArtifact = {
      title: str(args?.title, 80),
      currency: str(args?.currency, 8),
      unit: str(args?.unit, 12),
      days
    };
    const total = days.reduce((s, d) => s + d.value, 0);
    const green = days.filter((d) => d.value > 0).length;
    return {
      content: `Rendered the calendar heatmap: ${days.length} days, total ${total >= 0 ? '+' : ''}${total.toFixed(2)}, ${green} positive. One insight (streaks, best week) beats restating the totals.`,
      artifacts: [{ type: 'pnl_calendar', data }]
    };
  }
};

export const MACRO_WIDGET_TOOLS: ChatTool[] = [
  macroTilesTool,
  econCalendarTool,
  earningsCalendarTool,
  nationalDebtTool,
  centralBanksTool,
  pnlCalendarTool
];
