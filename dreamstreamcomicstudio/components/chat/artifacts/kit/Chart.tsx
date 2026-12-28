import React, { memo, useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react';
import { BEAR, BULL, withAlpha } from './theme';
import { ChartTooltip, type TooltipRow } from './ChartTooltip';
import { useMeasure } from './measure';
import { domainOf, labelWidth, lttb, niceTicks, px } from './scale';
import type { AxisTick } from './timeAxis';
import { useChartMorph, type ChartLine, type ChartShape } from './useChartMorph';
import { useScrub } from './useScrub';

export { prefersReducedMotion, useMeasure } from './measure';

// The line, area and candlestick chart every finance, weather and data card composes. Dependency-free SVG drawn at the
// measured pixel size, so it fills whatever space the card gives it (the expanded view, a dragged frame, a wide board).
//
// It draws at most one point per two pixels (the low, the high and both ends always) and reads every point under the
// finger. Values never sit on the line: they have a gutter of their own on the right.

export interface ChartPoint {
  /** Human label for the x position (date, time, category). */
  label: string;
  value: number;
}
export interface Candle {
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
}
export type ChartVariant = 'area' | 'line' | 'candlestick';

/** What the pointer is on. */
export interface ChartReading {
  index: number;
  label: string;
  value: number;
  /** Against the baseline, else against the first point; between the two points while measuring. */
  delta: number;
  deltaPercent: number;
  /** The first of the two points while measuring. */
  from?: { index: number; label: string; value: number };
}

interface ChartProps {
  points: ChartPoint[];
  candles?: Candle[];
  variant?: ChartVariant;
  color: string;
  up?: string;
  down?: string;
  /** Minimum / fallback height (px) when the container doesn't impose one. */
  height?: number;
  /**
   * Optional width-proportional fallback height: h ≈ measured-width × aspect,
   * clamped to [height, maxHeight]. Lets wide layouts (the expanded view, desktop
   * columns) get a proportionally tall chart without the consumer measuring anything.
   */
  aspect?: number;
  /** Cap for the aspect-derived fallback height. */
  maxHeight?: number;
  /** Optional horizontal reference line (e.g. previous close). */
  baseline?: number;
  formatValue?: (n: number) => string;
  /** Hairline gridlines + 10px axis labels (auto-hidden when the chart is tiny). */
  showAxis?: boolean;
  className?: string;
  /** The chart's name for assistive tech. */
  label?: string;
  /** Called with what the pointer is on, and with null when it leaves. */
  onScrub?: (reading: ChartReading | null) => void;
  /** How a point's label reads in the tooltip (labels can then stay raw dates and are only formatted when read). */
  formatLabel?: (label: string) => string;
  /** Where the bottom labels go. Evenly spaced point labels by default. */
  axisTicks?: (slots: number) => AxisTick[];
  /** The value changing at the end of the line right now: a dot that pings once per new `asOf`. Reads nothing itself. */
  live?: boolean;
  asOf?: string;
  /** Start the scale at zero. Off for lines: they show change, not size. */
  includeZero?: boolean;
  /** Hide the floating reading when the card shows it in its header. The time still follows the pointer. */
  quietTooltip?: boolean;
}

interface Box {
  W: number;
  H: number;
  padL: number;
  padR: number;
  padTop: number;
  innerW: number;
  innerH: number;
}

/** The path of a line of unit points, broken where there is no value. */
export const linePath = (line: ChartLine, box: Pick<Box, 'padL' | 'padTop' | 'innerW' | 'innerH'>): string => {
  let d = '';
  let pen = false;
  for (let i = 0; i < line.xs.length; i += 1) {
    const y = line.ys[i];
    if (!Number.isFinite(y)) {
      pen = false;
      continue;
    }
    d += `${pen ? 'L' : 'M'}${px(box.padL + line.xs[i] * box.innerW)},${px(box.padTop + (1 - y) * box.innerH)}`;
    pen = true;
  }
  return d;
};
const areaPath = (line: string, box: Box): string => (line ? `${line}L${px(box.padL + box.innerW)},${px(box.padTop + box.innerH)}L${px(box.padL)},${px(box.padTop + box.innerH)}Z` : '');

/** Says what the data is, so an equal copy of it does not move the chart. */
export const seriesKey = (values: readonly number[]): string => {
  let h = 7;
  for (const v of values) h = (Math.imul(h, 31) + (Number.isFinite(v) ? Math.round(v * 1e4) : 13)) | 0;
  return `${values.length}:${h}`;
};

const NUMERIC: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' };

/** Gridlines with their values in the gutter, and the marks along the bottom. Drawn again only when the scale changes. */
const Grid = memo<{ box: Box; min: number; max: number; ticks: number[]; bottom: AxisTick[]; count: number; band: boolean; formatValue: (n: number) => string; ticksKey: string }>(
  function Grid({ box, min, max, ticks, bottom, count, band, formatValue }) {
    const { W, H, padL, padR, padTop, innerW, innerH } = box;
    return (
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 block" aria-hidden="true">
        {ticks.map((v) => {
          const y = Math.round(padTop + innerH * (1 - (v - min) / (max - min))) + 0.5;
          if (y < padTop - 1 || y > padTop + innerH + 1) return null;
          return (
            <g key={v} className="ds-fade-in">
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="var(--ds-hairline-soft)" strokeWidth="1" shapeRendering="crispEdges" />
              <text x={W - padR + 7} y={y + 3.5} fontSize="10" fill="var(--ds-muted)" style={NUMERIC}>
                {formatValue(v)}
              </text>
            </g>
          );
        })}
        {bottom.map((t) => {
          const at = padL + innerW * (band ? (t.index + 0.5) / count : t.index / Math.max(1, count - 1));
          const half = labelWidth(t.label) / 2;
          return (
            <text key={`${t.index}:${t.label}`} className="ds-fade-in" x={Math.min(W - half - 1, Math.max(half + 1, at))} y={H - 4} textAnchor="middle" fontSize="10" fill="var(--ds-muted)" style={NUMERIC}>
              {t.label}
            </text>
          );
        })}
      </svg>
    );
  },
  (a, b) => a.ticksKey === b.ticksKey && a.formatValue === b.formatValue
);

const Candles = memo<{ box: Box; min: number; max: number; candles: Candle[]; up: string; down: string }>(function Candles({ box, min, max, candles, up, down }) {
  const { padL, padTop, innerW, innerH } = box;
  const y = (v: number) => px(padTop + innerH * (1 - (v - min) / (max - min)));
  const slot = innerW / candles.length;
  const bw = Math.max(1.5, Math.min(14, slot * 0.64));
  return (
    <>
      {candles.map((c, i) => {
        const x = padL + slot * (i + 0.5);
        const rising = c.close >= c.open;
        const ink = rising ? up : down;
        const top = y(Math.max(c.open, c.close));
        const bottom = y(Math.min(c.open, c.close));
        return (
          <g key={i} data-candle="">
            <line x1={px(x)} x2={px(x)} y1={y(c.high)} y2={y(c.low)} stroke={ink} strokeWidth="1" />
            <rect x={px(x - bw / 2)} y={top} width={px(bw)} height={Math.max(1, px(bottom - top))} fill={ink} rx={bw > 4 ? 1 : 0} />
          </g>
        );
      })}
    </>
  );
});

const plain = (n: number) => n.toFixed(2);
const asIs = (label: string) => label;

export const Chart: React.FC<ChartProps> = ({
  points,
  candles,
  variant = 'area',
  color,
  up = BULL,
  down = BEAR,
  height = 120,
  aspect,
  maxHeight = 460,
  baseline,
  formatValue = plain,
  showAxis = true,
  className = '',
  label = 'Chart',
  onScrub,
  formatLabel = asIs,
  axisTicks,
  live = false,
  asOf,
  includeZero = false,
  quietTooltip = false
}) => {
  const gradId = useId().replace(/:/g, '');
  const [attachWrap, size] = useMeasure<HTMLDivElement>();
  const lineRef = useRef<SVGPathElement>(null);
  const areaRef = useRef<SVGPathElement>(null);
  const baseRef = useRef<SVGLineElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const candleGroup = useRef<SVGGElement>(null);

  const isCandle = variant === 'candlestick' && !!candles && candles.length > 1;
  const count = isCandle ? candles.length : points.length;
  const values = useMemo(() => points.map((p) => p.value), [points]);

  // ---- scale ----------------------------------------------------------------
  const [min, max] = useMemo(
    () => domainOf(isCandle ? candles.flatMap((c) => [c.low, c.high]) : values, { baseline, includeZero }),
    [values, candles, isCandle, baseline, includeZero]
  );

  // ---- responsive box -------------------------------------------------------
  // The wrapper is h-full so a definite-height parent (flex-1 region, resized frame, expanded view) fills it;
  // otherwise the min-height applies: the `height` prop, or a width-proportional height when `aspect` is set.
  const minH = aspect && size.width > 0 ? Math.max(height, Math.min(Math.round(size.width * aspect), maxHeight)) : height;
  const W = size.width;
  const H = Math.max(size.height, minH);
  const labelled = showAxis && W >= 200 && H >= 80;
  const ticks = useMemo(() => (labelled ? niceTicks(min, max, Math.max(2, Math.min(5, Math.floor(H / 60)))) : []), [labelled, min, max, H]);
  const gutter = useMemo(() => (ticks.length ? Math.min(64, Math.max(34, Math.max(...ticks.map((t) => labelWidth(formatValue(t)))) + 11)) : 6), [ticks, formatValue]);
  const box = useMemo<Box>(() => {
    const padL = 4;
    const padTop = 8;
    const padBottom = labelled ? 20 : 8;
    return { W, H, padL, padR: gutter, padTop, innerW: Math.max(1, W - padL - gutter), innerH: Math.max(1, H - padTop - padBottom) };
  }, [W, H, gutter, labelled]);
  const slots = Math.max(2, Math.min(7, Math.floor(box.innerW / 64)));
  const bottom = useMemo<AxisTick[]>(() => {
    if (!labelled || count < 2) return [];
    if (axisTicks) return axisTicks(slots);
    const n = Math.min(slots, count);
    const at = [...new Set(Array.from({ length: n }, (_, k) => Math.round((k * (count - 1)) / Math.max(1, n - 1))))];
    return at.map((index) => ({ index, label: formatLabel((isCandle ? candles[index]?.label : points[index]?.label) ?? '') }));
  }, [labelled, count, axisTicks, slots, formatLabel, isCandle, candles, points]);

  // ---- the line -------------------------------------------------------------
  const budget = Math.max(80, Math.round(box.innerW / 2));
  const shape = useMemo<ChartShape>(() => {
    const n = values.length;
    const span = max - min || 1;
    const kept = lttb(values, budget);
    return {
      lines: [{ xs: kept.map((i) => (n > 1 ? i / (n - 1) : 0)), ys: kept.map((i) => (values[i] - min) / span) }],
      marks: typeof baseline === 'number' ? [(baseline - min) / span] : undefined
    };
  }, [values, budget, min, max, baseline]);
  const line = useMemo(() => (W > 10 ? linePath(shape.lines[0], box) : ''), [shape, box, W]);
  const area = useMemo(() => areaPath(line, box), [line, box]);
  const heightOf = (v: number) => px(box.padTop + box.innerH * (1 - (v - min) / (max - min || 1)));

  const draw = (s: ChartShape) => {
    const d = linePath(s.lines[0], box);
    lineRef.current?.setAttribute('d', d);
    areaRef.current?.setAttribute('d', areaPath(d, box));
    const mark = s.marks?.[0];
    if (baseRef.current && typeof mark === 'number') {
      const y = String(px(box.padTop + box.innerH * (1 - mark)));
      baseRef.current.setAttribute('y1', y);
      baseRef.current.setAttribute('y2', y);
    }
    const ys = s.lines[0].ys;
    if (dotRef.current) dotRef.current.style.top = `${px(box.padTop + box.innerH * (1 - ys[ys.length - 1]))}px`;
  };
  const dataKey = useMemo(() => `${seriesKey(values)}|${min}|${max}`, [values, min, max]);
  useChartMorph(shape, draw, dataKey);

  // Candles for another range settle in together: sixty separate entrances is what made this slow.
  const candleKey = useMemo(() => (isCandle ? seriesKey(candles.map((c) => c.close)) : ''), [candles, isCandle]);
  useLayoutEffect(() => {
    if (candleKey) candleGroup.current?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
  }, [candleKey]);

  // ---- reading it -----------------------------------------------------------
  const at = (i: number) => (isCandle ? { label: candles[i]?.label ?? '', value: candles[i]?.close ?? NaN } : { label: points[i]?.label ?? '', value: points[i]?.value ?? NaN });
  const readingOf = (index: number, range: [number, number] | null): ChartReading => {
    const p = at(index);
    if (range) {
      const a = at(range[0]);
      const b = at(range[1]);
      const delta = b.value - a.value;
      return { index: range[1], label: b.label, value: b.value, delta, deltaPercent: a.value ? (delta / a.value) * 100 : 0, from: { index: range[0], ...a } };
    }
    const base = typeof baseline === 'number' ? baseline : at(0).value;
    return { index, ...p, delta: p.value - base, deltaPercent: base ? ((p.value - base) / base) * 100 : 0 };
  };
  const scrub = useScrub({
    count,
    width: W,
    padL: box.padL,
    padR: box.padR,
    mode: isCandle ? 'band' : 'point',
    label,
    valueText: (i) => `${formatLabel(at(i).label)}, ${formatValue(at(i).value)}`,
    onChange: onScrub && ((s) => onScrub(s.index === null ? null : readingOf(s.index, s.range)))
  });
  // The reading belongs to the data it was taken from.
  const clearScrub = scrub.clear;
  const contentKey = isCandle ? candleKey : dataKey;
  const lastContent = useRef(contentKey);
  useEffect(() => {
    if (lastContent.current === contentKey) return;
    lastContent.current = contentKey;
    clearScrub();
  }, [contentKey, clearScrub]);

  if (count < 2) return null;

  const xOf = (i: number) => px(box.padL + box.innerW * (isCandle ? (i + 0.5) / count : i / (count - 1)));
  const index = scrub.index !== null && scrub.index < count ? scrub.index : null;
  const measured = index !== null && scrub.range && scrub.range[1] < count ? scrub.range : null;
  const reading = index !== null ? readingOf(index, measured) : null;
  const signed = (n: number) => `${n >= 0 ? '+' : '-'}${formatValue(Math.abs(n))}`;

  let rows: TooltipRow[] = [];
  let heading = '';
  if (reading) {
    if (reading.from) {
      heading = `${formatLabel(reading.from.label)} to ${formatLabel(reading.label)}`;
      rows = [{ value: `${signed(reading.delta)} (${reading.deltaPercent >= 0 ? '+' : ''}${reading.deltaPercent.toFixed(2)}%)`, tone: reading.delta > 0 ? up : reading.delta < 0 ? down : undefined }];
    } else {
      heading = formatLabel(reading.label);
      const c = isCandle ? candles[reading.index] : null;
      rows = c
        ? [
            { label: 'Open', value: formatValue(c.open) },
            { label: 'High', value: formatValue(c.high) },
            { label: 'Low', value: formatValue(c.low) },
            { label: 'Close', value: formatValue(c.close) }
          ]
        : quietTooltip
          ? []
          : [{ value: formatValue(reading.value) }];
    }
  }

  const finite = values.filter(Number.isFinite);
  const lastValue = values[values.length - 1];
  const low = finite.reduce((a, b) => Math.min(a, b), Infinity);
  const high = finite.reduce((a, b) => Math.max(a, b), -Infinity);

  return (
    <div className={`relative h-full w-full ${className}`} style={{ minHeight: minH }}>
      <div
        {...scrub.bind}
        ref={attachWrap}
        data-chart=""
        className="absolute inset-0 rounded-[var(--ds-radius-sm)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--ds-focus)]"
      >
        {W > 10 && (
          <>
            <Grid
              box={box}
              min={min}
              max={max}
              ticks={ticks}
              bottom={bottom}
              count={count}
              band={isCandle}
              formatValue={formatValue}
              ticksKey={`${W}x${H}:${gutter}:${min}:${max}:${bottom.map((b) => `${b.index}${b.label}`).join()}`}
            />
            <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="kit-reveal absolute inset-0 block" aria-hidden="true">
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={withAlpha(color, 0.22)} />
                  <stop offset="100%" stopColor={withAlpha(color, 0)} />
                </linearGradient>
              </defs>
              {typeof baseline === 'number' && (
                <line ref={baseRef} x1={box.padL} x2={W - box.padR} y1={heightOf(baseline)} y2={heightOf(baseline)} stroke="var(--ds-faint)" strokeWidth="1" strokeDasharray="2 4" />
              )}
              {!isCandle && variant === 'area' && <path ref={areaRef} d={area} fill={`url(#${gradId})`} />}
              {!isCandle && <path ref={lineRef} data-chart-line="" d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
              {isCandle && (
                <g ref={candleGroup}>
                  <Candles box={box} min={min} max={max} candles={candles} up={up} down={down} />
                </g>
              )}
            </svg>
            {live && !isCandle && (
              <span
                key={asOf ?? 'live'}
                ref={dotRef}
                aria-hidden="true"
                className="ds-live-dot ds-live-dot-settle pointer-events-none absolute -ml-[3px] -mt-[3px] size-1.5 rounded-full bg-current"
                style={{ left: xOf(count - 1), top: heightOf(lastValue), color }}
              />
            )}
            {reading && (
              <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="pointer-events-none absolute inset-0 block" aria-hidden="true">
                {measured && (
                  <rect x={xOf(measured[0])} y={box.padTop} width={Math.max(0, xOf(measured[1]) - xOf(measured[0]))} height={box.innerH} fill={reading.delta < 0 ? down : up} fillOpacity="0.08" />
                )}
                {(measured ?? [reading.index]).map((i, k) => (
                  <React.Fragment key={k}>
                    <line x1={xOf(i)} x2={xOf(i)} y1={box.padTop} y2={box.padTop + box.innerH} stroke="var(--ds-muted)" strokeOpacity="0.55" strokeWidth="1" />
                    {!isCandle && <circle cx={xOf(i)} cy={heightOf(at(i).value)} r="4.5" fill={color} stroke="var(--ds-surface)" strokeWidth="2" />}
                  </React.Fragment>
                ))}
              </svg>
            )}
          </>
        )}
        {reading && W > 10 && (
          <ChartTooltip
            x={xOf(reading.index)}
            y={heightOf(isCandle ? candles[reading.index].high : reading.value)}
            bounds={{ width: W, height: H }}
            heading={heading}
            rows={rows}
            placement={scrub.touching ? 'top' : 'point'}
          />
        )}
      </div>
      <p className="sr-only">
        {`${label}. From ${formatValue(values[0])} to ${formatValue(lastValue)}. Low ${formatValue(low)}, high ${formatValue(high)}.`}
      </p>
    </div>
  );
};
