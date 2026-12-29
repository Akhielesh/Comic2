import React, { useCallback, useMemo } from 'react';
import type { StockComparisonArtifact, StockComparisonSeries, StockRange, StockPoint } from '../../../apiTypes';
import { Segmented } from '../../ds/Segmented';
import { BEAR, BULL, NEUTRAL, Surface, SurfaceTitle, SurfaceSubtitle, MultiLineChart, RangeTabs, SeriesLegend, resolveTheme, formatPrice, formatPercent, shortDate, timeLabel, timeTicks, useCompact, useWidgetView, type PaletteName } from './kit';
import { RANGE_NAME, RANGE_ORDER } from './marketRanges';

// Multi-symbol "compare trends" card. Overlays 2–6 assets on one chart, with a range timeline (1D…MAX), a
// %-change ⇄ price switch, and a legend whose chips hide each line and show its move over the window. % mode rebases
// every series to 0 at the range start — the only honest way to compare assets at wildly different prices (gold vs
// oil vs the S&P). Two densities: a glance overlay (compact) and the full chart.

// Trailing sessions each range approximates when derived from a flat `series`.
const DERIVE: Record<StockRange, number> = { '1D': 2, '5D': 5, '1M': 22, '6M': 126, '1Y': 252, '5Y': 1260, MAX: Infinity };

/** Closing prices for a series in a given range — from pre-bucketed ranges if present,
 *  otherwise sliced off the flat `series`. */
export const pointsForRange = (s: StockComparisonSeries, range: StockRange): StockPoint[] => {
  const bucket = s.ranges?.[range];
  if (bucket && bucket.length >= 2) return bucket;
  const flat = s.series ?? [];
  if (flat.length < 2) return [];
  const n = DERIVE[range] === Infinity ? flat.length : Math.min(flat.length, DERIVE[range]);
  return flat.slice(-n);
};

/** Ranges that AT LEAST TWO series can draw — so a tab never shows an empty chart. */
export const sharedRanges = (series: StockComparisonSeries[]): StockRange[] =>
  RANGE_ORDER.filter((r) => series.filter((s) => pointsForRange(s, r).length >= 2).length >= 2);

/** Linear-resample an array to exactly `n` samples over its own index domain, so
 *  series of different lengths align start-to-end on a shared x-axis. */
export const resample = (arr: number[], n: number): number[] => {
  const m = arr.length;
  if (m === 0) return new Array(n).fill(NaN);
  if (m === n) return arr.slice();
  const out: number[] = new Array(n);
  for (let j = 0; j < n; j += 1) {
    const t = n <= 1 ? 0 : (j / (n - 1)) * (m - 1);
    const lo = Math.floor(t);
    const hi = Math.min(m - 1, lo + 1);
    out[j] = arr[lo] + (arr[hi] - arr[lo]) * (t - lo);
  }
  return out;
};

type Mode = 'percent' | 'price';

interface Prepared {
  symbols: { symbol: string; name?: string; color: string; currency?: string; changePct: number | null }[];
  /** [series][sample], as a change in percent or as a price. */
  values: number[][];
  /** The date at each sample. */
  labels: string[];
}

const prepare = (series: StockComparisonSeries[], range: StockRange, mode: Mode, colors: string[]): Prepared => {
  const raw = series.map((s) => pointsForRange(s, range));
  const n = Math.min(120, Math.max(2, ...raw.map((p) => p.length)));
  // The dates come from the series with the most points in this range.
  const dated = raw.reduce((a, b) => (b.length > a.length ? b : a), raw[0] ?? []);
  const labels = Array.from({ length: n }, (_, j) => dated[Math.round((j / Math.max(1, n - 1)) * (dated.length - 1))]?.date ?? '');
  const prices = raw.map((pts) => (pts.length < 2 ? new Array<number>(n).fill(NaN) : resample(pts.map((p) => p.close), n)));
  const values = prices.map((row) => {
    if (mode === 'price') return row;
    const base = row.find((v) => Number.isFinite(v) && v !== 0);
    return row.map((v) => (Number.isFinite(v) && base ? (v / base - 1) * 100 : NaN));
  });
  const symbols = series.map((s, i) => {
    const seen = prices[i].filter((v) => Number.isFinite(v));
    return {
      symbol: s.symbol,
      name: s.name,
      color: s.color ?? colors[i % colors.length],
      currency: s.currency,
      changePct: seen.length >= 2 && seen[0] ? (seen[seen.length - 1] / seen[0] - 1) * 100 : null
    };
  });
  return { symbols, values, labels };
};

const inkOf = (n: number): string => (n > 0 ? BULL : n < 0 ? BEAR : NEUTRAL);
const wholePercent = (n: number): string => `${n > 0 ? '+' : ''}${Math.abs(n) < 10 && n % 1 !== 0 ? n.toFixed(1) : Math.round(n)}%`;
const NONE: ReadonlySet<number> = new Set<number>();

export const ComparisonChart: React.FC<{ data: StockComparisonArtifact }> = ({ data }) => {
  const compact = useCompact();
  const series = useMemo(() => (data.series ?? []).filter((s) => s && s.symbol).slice(0, 6), [data.series]);
  const palette = useMemo(() => resolveTheme({ palette: data.palette as PaletteName }).series, [data.palette]);

  const available = useMemo(() => {
    const shared = sharedRanges(series);
    const asked = (data.ranges ?? []).filter((r) => shared.includes(r));
    return asked.length ? RANGE_ORDER.filter((r) => asked.includes(r)) : shared;
  }, [data.ranges, series]);

  const fallback: StockRange =
    (data.defaultRange && available.includes(data.defaultRange) && data.defaultRange) ||
    (available.includes('1Y') ? '1Y' : available.includes('1M') ? '1M' : available[available.length - 1]) ||
    'MAX';
  const [chosen, setRange] = useWidgetView<StockRange | null>('range', null);
  const range = chosen && available.includes(chosen) ? chosen : fallback;
  const [mode, setMode] = useWidgetView<Mode>('mode', data.mode === 'price' ? 'price' : 'percent');
  const [hidden, setHidden] = useWidgetView<ReadonlySet<number>>('hidden', NONE);

  const prepared = useMemo(() => prepare(series, range, mode, palette), [series, range, mode, palette]);
  const lines = useMemo(() => prepared.symbols.map((s, i) => ({ name: s.symbol, color: s.color, values: prepared.values[i], hidden: hidden.has(i) })), [prepared, hidden]);
  const formatValue = useCallback((n: number, i: number) => (mode === 'percent' ? formatPercent(n) : formatPrice(n, prepared.symbols[i]?.currency ?? 'USD')), [mode, prepared]);
  const currency = prepared.symbols.every((s) => (s.currency ?? 'USD') === (prepared.symbols[0]?.currency ?? 'USD')) ? prepared.symbols[0]?.currency ?? 'USD' : '';
  const formatTick = useCallback((n: number) => (mode === 'percent' ? wholePercent(n) : formatPrice(n, currency)), [mode, currency]);
  // Between two days a change is measured from the first of them, not from the start of the window.
  const changeText = useCallback(
    (from: number, to: number) => formatPercent(mode === 'percent' ? ((1 + to / 100) / (1 + from / 100) - 1) * 100 : from ? (to / from - 1) * 100 : 0),
    [mode]
  );
  const formatLabel = useCallback((date: string) => timeLabel(date, range), [range]);
  const axisTicks = useCallback((slots: number) => timeTicks(prepared.labels, range, slots), [prepared.labels, range]);
  const toneOf = useCallback((n: number) => (mode === 'percent' ? inkOf(n) : undefined), [mode]);

  const names = series.map((s) => s.symbol).join(' vs ');
  const title = data.title || names || 'Comparison';
  const empty = !lines.some((l) => l.values.some((v) => Number.isFinite(v)));

  const legend = (
    <SeriesLegend
      items={prepared.symbols.map((s) => ({ name: s.symbol, color: s.color, note: s.changePct === null ? undefined : formatPercent(s.changePct), noteTone: inkOf(s.changePct ?? 0) }))}
      hidden={hidden}
      onChange={setHidden}
      label="Compared"
    />
  );
  const chart = empty ? (
    <p className="py-8 text-center text-xs text-[var(--ds-muted)]">No shared price history to compare.</p>
  ) : (
    <MultiLineChart
      lines={lines}
      labels={prepared.labels}
      label={`${title}, ${RANGE_NAME[range]}`}
      baseline={mode === 'percent' ? 0 : undefined}
      formatValue={formatValue}
      formatTick={formatTick}
      formatLabel={formatLabel}
      axisTicks={axisTicks}
      changeText={changeText}
      toneOf={toneOf}
      ranked
      strokeWidth={compact ? 1.5 : 2}
      showAxis={!compact}
      {...(compact ? { height: 64 } : { height: 180, aspect: 0.42, maxHeight: 320 })}
    />
  );

  // ── Compact: glance overlay + a tight legend of moves over the window. ──
  if (compact) {
    return (
      <Surface
        header={
          <>
            <SurfaceTitle>{title}</SurfaceTitle>
            <SurfaceSubtitle>{data.subtitle || `${mode === 'percent' ? 'Change' : 'Price'}, ${RANGE_NAME[range]}`}</SurfaceSubtitle>
          </>
        }
      >
        <div className="px-3 pb-2.5">{chart}</div>
        <div className="px-3 pb-3">{legend}</div>
      </Surface>
    );
  }

  return (
    <Surface
      className="flex min-h-[calc(100%-1rem)] flex-col"
      header={
        <>
          <SurfaceTitle>{title}</SurfaceTitle>
          <SurfaceSubtitle>
            {mode === 'percent' ? `Change since the start, ${RANGE_NAME[range]}` : `Price, ${RANGE_NAME[range]}`}
            {data.asOf ? ` · ${shortDate(data.asOf)}` : ''}
          </SurfaceSubtitle>
        </>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2">
        {available.length > 1 ? (
          <div className="min-w-0 max-w-[26rem] grow" style={{ flexBasis: `${available.length * 2.4}rem` }}>
            <RangeTabs<StockRange> options={available} value={range} onChange={setRange} label="Time range" fullWidth />
          </div>
        ) : (
          <span />
        )}
        <Segmented<Mode>
          size="sm"
          label="Show"
          value={mode}
          onChange={setMode}
          className="[&>button]:flex-auto"
          options={[
            { value: 'percent', label: <span className="text-[11px] font-semibold">Change</span> },
            { value: 'price', label: <span className="text-[11px] font-semibold">Price</span> }
          ]}
        />
      </div>
      <div className="relative grow px-2">{chart}</div>
      <div className="px-3 pb-3 pt-2">{legend}</div>
    </Surface>
  );
};
