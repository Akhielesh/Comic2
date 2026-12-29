import React, { useCallback, useMemo, useState } from 'react';
import type { ChartArtifact, DataChartSeries } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, TRANSITION } from '../studioDesign';
import { Surface, SurfaceTitle, SurfaceSubtitle, Sparkline, BarPlot, MultiLineChart, PiePlot, ScatterPlot, SeriesLegend, resolveTheme, compactNumber, spreadMarks, useCompact, useWidgetView } from './kit';
import type { PaletteName, PlotLine } from './kit';

// The universal, schema-driven data-viz card. One artifact shape renders line, area, bar (plain / grouped / stacked),
// pie, donut and scatter, all read the same way: with a mouse, a finger or the arrow keys. A line fills the height
// with its own range, because it shows change; bars stand on zero, because they show size.
//
// Two densities: compact reduces the chart to a glance card (headline values per series + one sparkline, or top slices
// for pie/donut); detailed is the full chart.

// Currency-like units read as a PREFIX ("$1.2K"), everything else as a suffix ("12%", "82.4 kg").
const CURRENCY_PREFIX = new Set(['$', '€', '£', '¥', '₹', '₩']);
export const formatDatum = (n: number, unit?: string): string => {
  if (!Number.isFinite(n)) return '—';
  // Compact large magnitudes so axis ticks/tooltips don't overflow (3.12e12 → "3.12T").
  const s =
    Math.abs(n) >= 100_000
      ? compactNumber(n)
      : Math.abs(n) >= 1000
        ? n.toLocaleString(undefined, { maximumFractionDigits: 1 })
        : Math.abs(n) >= 1 || n === 0
          ? `${Math.round(n * 100) / 100}`
          : `${Number(n.toPrecision(3))}`;
  if (!unit) return s;
  if (CURRENCY_PREFIX.has(unit)) return s.startsWith('-') ? `-${unit}${s.slice(1)}` : `${unit}${s}`;
  // "162M" is one word; "82.4 kg" is two.
  return /^[a-z]/i.test(unit) && !/^[KMBT]$/.test(unit) ? `${s} ${unit}` : `${s}${unit}`;
};

const nameOf = (x: number | string): string => String(x);

/**
 * The bottom axis of several series: every x any of them has, in order, and each series' value there (NaN where it has
 * none). Series that repeat a label ("T" for Tuesday and Thursday) can only be lined up by position.
 */
export const alignSeries = (series: DataChartSeries[]): { labels: string[]; values: number[][] } => {
  const repeats = series.some((s) => new Set(s.points.map((p) => p.x)).size !== s.points.length);
  const longest = series.reduce<DataChartSeries | null>((a, b) => (!a || b.points.length > a.points.length ? b : a), null);
  if (repeats || !longest) {
    const xs = longest?.points.map((p) => p.x) ?? [];
    return { labels: xs.map(nameOf), values: series.map((s) => xs.map((_, i) => s.points[i]?.y ?? NaN)) };
  }
  const seen = new Set<number | string>(longest.points.map((p) => p.x));
  const xs = longest.points.map((p) => p.x);
  for (const s of series) {
    for (const p of s.points) {
      if (seen.has(p.x)) continue;
      seen.add(p.x);
      xs.push(p.x);
    }
  }
  // Numbers and ISO dates have an order of their own; other labels keep the one they came in.
  if (xs.length > longest.points.length) {
    if (xs.every((x) => typeof x === 'number')) xs.sort((a, b) => Number(a) - Number(b));
    else if (xs.every((x) => /^\d{4}(-\d\d){0,2}(T|$)/.test(String(x)))) xs.sort((a, b) => String(a).localeCompare(String(b)));
  }
  const at = series.map((s) => new Map(s.points.map((p) => [p.x, p.y])));
  return { labels: xs.map(nameOf), values: at.map((m) => xs.map((x) => m.get(x) ?? NaN)) };
};

const PLOT = { height: 200, aspect: 0.42, maxHeight: 380 } as const;

export const ChartCard: React.FC<{ data: ChartArtifact }> = ({ data }) => {
  const compact = useCompact();
  const theme = resolveTheme({ palette: (data.palette as PaletteName) || 'brand' });
  const [hidden, setHidden] = useWidgetView<ReadonlySet<number>>('hidden', NONE);
  const [picked, setPicked] = useWidgetView<number | null>('slice', null);
  const [over, setOver] = useState<number | null>(null);

  const series = useMemo(() => (data.series ?? []).filter((s) => s && Array.isArray(s.points) && s.points.length > 0), [data.series]);
  const colorOf = (s: DataChartSeries, i: number) => s.color || theme.series[i % theme.series.length];
  const isRadial = data.variant === 'pie' || data.variant === 'donut';
  const isScatter = data.variant === 'scatter';
  const isBar = data.variant === 'bar' || data.variant === 'grouped-bar' || data.variant === 'stacked-bar';
  const seriesName = (s: DataChartSeries, i: number) => s.name || (series.length > 1 ? `Series ${i + 1}` : data.yLabel || data.title || 'Value');

  const { labels, values } = useMemo(() => alignSeries(series), [series]);
  const lines = useMemo<PlotLine[]>(
    () => series.map((s, i) => ({ name: seriesName(s, i), color: colorOf(s, i), values: values[i], hidden: hidden.has(i) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [series, values, hidden, data.palette]
  );
  const { unit } = data;
  const format = useCallback((n: number) => formatDatum(n, unit), [unit]);
  const plain = useCallback((n: number) => formatDatum(n), []);
  const axisTicks = useCallback(
    (_slots: number, width: number) => spreadMarks(labels, width).map((m) => ({ index: Math.round(m.at * (labels.length - 1)), label: m.label })),
    [labels]
  );

  const header = data.title || data.subtitle ? (
    <>
      {data.title && <SurfaceTitle>{data.title}</SurfaceTitle>}
      {data.subtitle && <SurfaceSubtitle>{data.subtitle}</SurfaceSubtitle>}
    </>
  ) : undefined;
  const title = data.title || 'Chart';

  if (!series.length) {
    return (
      <Surface header={header}>
        <p className="px-3 pb-3 pt-2 text-xs text-[var(--ds-muted)]">No data to chart.</p>
      </Surface>
    );
  }

  const slices = isRadial ? series[0].points.map((p, i) => ({ name: nameOf(p.x), value: p.y, color: theme.series[i % theme.series.length] })) : [];
  const total = slices.reduce((sum, s) => sum + Math.max(0, s.value), 0) || 1;
  const shareOf = (value: number) => `${Math.round((Math.max(0, value) / total) * 100)}%`;
  const mark = (color: string) => <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />;

  // ── Compact: a glance card — headline numbers + one sparkline, no toolbars. ──
  if (compact) {
    const row = (key: number, color: string, name: string, value: string, share?: string) => (
      <div key={key} className="flex items-center justify-between gap-2 text-xs">
        <span className="flex min-w-0 items-center gap-1.5 font-medium text-[var(--ds-ink)]">
          {mark(color)}
          <span className="truncate">{name}</span>
        </span>
        <span className="shrink-0 font-semibold tabular-nums text-[var(--ds-ink)]">
          {value}
          {share && <span className="ml-1.5 font-normal text-[var(--ds-muted)]">{share}</span>}
        </span>
      </div>
    );
    if (isRadial) {
      const top = [...slices].sort((a, b) => b.value - a.value).slice(0, 3);
      return (
        <Surface header={header}>
          <div className={cn('space-y-1 px-3 pb-3', !header && 'pt-3')}>
            {top.map((s, i) => row(i, s.color, s.name, format(s.value), shareOf(s.value)))}
            {slices.length > 3 && <div className="text-[11px] text-[var(--ds-muted)]">{slices.length - 3} more</div>}
          </div>
        </Surface>
      );
    }
    const first = values[0].filter(Number.isFinite);
    return (
      <Surface header={header}>
        <div className={cn('space-y-1 px-3 pb-3', !header && 'pt-3')}>
          {series.slice(0, 3).map((s, i) => row(i, colorOf(s, i), seriesName(s, i), format(s.points[s.points.length - 1].y)))}
          {series.length > 3 && <div className="text-[11px] text-[var(--ds-muted)]">{series.length - 3} more</div>}
          {!isScatter && first.length > 1 && (
            <div className="pt-1">
              <Sparkline values={first} color={colorOf(series[0], 0)} height={40} endDot />
            </div>
          )}
        </div>
      </Surface>
    );
  }

  const focus = over ?? (picked !== null && picked < slices.length ? picked : null);
  const pick = (i: number) => setPicked((p) => (p === i ? null : i));

  return (
    <Surface className="flex min-h-[calc(100%-1rem)] flex-col" header={header}>
      {isRadial ? (
        <div className={cn('flex flex-wrap items-center justify-center gap-x-5 gap-y-3 px-3 pb-4', !header && 'pt-3')}>
          <PiePlot slices={slices} donut={data.variant === 'donut'} focus={focus} onFocus={setOver} onPick={pick} formatValue={format} label={title} className="w-full max-w-[13.5rem] shrink-0" />
          <div role="group" aria-label="Slices" className="min-w-[10rem] flex-1 basis-[12rem]">
            {slices.map((s, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={picked === i}
                onClick={() => pick(i)}
                onPointerEnter={(e) => e.pointerType !== 'touch' && setOver(i)}
                onPointerLeave={() => setOver(null)}
                className={cn(
                  'flex min-h-7 w-full items-center gap-2 rounded-[var(--ds-radius-control)] px-2 py-0.5 text-left text-xs coarse:min-h-11',
                  focus === i ? 'bg-[var(--ds-well)]' : 'hover:bg-[var(--ds-hover)]',
                  TRANSITION,
                  FOCUS_RING
                )}
              >
                {mark(s.color)}
                <span className="min-w-0 flex-1 truncate font-medium text-[var(--ds-ink)]">{s.name}</span>
                <span className="shrink-0 font-semibold tabular-nums text-[var(--ds-ink)]">{format(s.value)}</span>
                <span className="w-9 shrink-0 text-right tabular-nums text-[var(--ds-muted)]">{shareOf(s.value)}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          {series.length > 1 && <SeriesLegend items={lines.map((l) => ({ name: l.name, color: l.color }))} hidden={hidden} onChange={setHidden} className={cn('px-3 pb-2', !header && 'pt-3')} />}
          {data.yLabel && data.yLabel !== data.title && <p className="px-3 text-[11px] text-[var(--ds-muted)]">{data.yLabel}</p>}
          <div className={cn('relative grow px-2', data.xLabel ? 'pb-1' : 'pb-2', !header && series.length === 1 && 'pt-2')}>
            {isBar ? (
              <BarPlot lines={lines} labels={labels} stacked={data.variant === 'stacked-bar'} label={title} formatValue={format} {...PLOT} />
            ) : isScatter ? (
              <ScatterPlot
                series={series.map((s, i) => ({ name: seriesName(s, i), color: colorOf(s, i), hidden: hidden.has(i), points: s.points.map((p) => ({ x: Number(p.x), y: p.y })) }))}
                label={title}
                includeZero={data.yFromZero}
                xLabel={data.xLabel}
                formatX={plain}
                formatValue={format}
                {...PLOT}
              />
            ) : (
              <MultiLineChart lines={lines} labels={labels} label={title} area={data.variant === 'area'} includeZero={data.yFromZero} formatValue={format} formatTick={format} axisTicks={axisTicks} {...PLOT} />
            )}
          </div>
          {data.xLabel && <p className="px-3 pb-2.5 text-center text-[11px] text-[var(--ds-muted)]">{data.xLabel}</p>}
        </>
      )}
    </Surface>
  );
};

const NONE: ReadonlySet<number> = new Set<number>();
