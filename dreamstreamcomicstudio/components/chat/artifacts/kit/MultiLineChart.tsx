import React, { useCallback, useEffect, useId, useMemo, useRef } from 'react';
import { withAlpha } from './theme';
import { ChartTooltip, type TooltipRow } from './ChartTooltip';
import { Grid, PLOT_FOCUS, gridSignature, linePath, seriesKey, usePlotBox, type BottomMark, type Box, type PlotSize } from './plot';
import { domainOf, lttb, px } from './scale';
import type { AxisTick } from './timeAxis';
import { useChartMorph, type ChartLine, type ChartShape } from './useChartMorph';
import { useScrub } from './useScrub';

// Several lines on one scale: the comparison card and the line and area charts. Hiding a line fades it out and the
// scale moves to fit the ones that are left; a new range or a new unit moves every line to its new shape.

export interface PlotLine {
  name: string;
  color: string;
  /** One value per label; NaN where this line has none (the line goes on to its next point). */
  values: number[];
  hidden?: boolean;
  /** Something to compare with, behind the line being read. */
  dashed?: boolean;
}

interface MultiLineChartProps extends PlotSize {
  lines: PlotLine[];
  labels: string[];
  label: string;
  /** Where each label sits, 0 (left) to 1 (right), when they are not evenly spaced. */
  places?: number[];
  /** Mark every point (a short series, where each one matters). */
  dots?: boolean;
  /** Fill under each line. */
  area?: boolean;
  /** A dotted line at this value, always on the scale (0 for a change). */
  baseline?: number;
  includeZero?: boolean;
  formatValue: (n: number, line: number) => string;
  formatTick: (n: number) => string;
  formatLabel?: (label: string) => string;
  axisTicks?: (slots: number, width: number) => AxisTick[];
  /** What happened to a line between two readings, while measuring. */
  changeText?: (from: number, to: number, line: number) => string;
  /** The ink of a value in the tooltip (a gain or a loss). */
  toneOf?: (n: number, line: number) => string | undefined;
  /** Highest first in the tooltip. */
  ranked?: boolean;
  strokeWidth?: number;
  className?: string;
}

const areaUnder = (line: string, shape: { xs: readonly number[] }, box: Box, floor: number): string =>
  line ? `${line}L${px(box.padL + shape.xs[shape.xs.length - 1] * box.innerW)},${floor}L${px(box.padL + shape.xs[0] * box.innerW)},${floor}Z` : '';

/** A dot at every point, as one path: strokes with no length and round ends. */
const dotsOf = (line: ChartLine, box: Box): string => line.xs.map((at, i) => `M${px(box.padL + at * box.innerW)},${px(box.padTop + (1 - line.ys[i]) * box.innerH)}h0`).join('');

const asIs = (label: string) => label;

export const MultiLineChart: React.FC<MultiLineChartProps> = ({
  lines,
  labels,
  label,
  places,
  dots = false,
  area = false,
  baseline,
  includeZero = false,
  formatValue,
  formatTick,
  formatLabel = asIs,
  axisTicks,
  changeText,
  toneOf,
  ranked = false,
  strokeWidth = 2,
  className = '',
  ...size
}) => {
  const gradId = useId().replace(/:/g, '');
  const lineRefs = useRef<(SVGPathElement | null)[]>([]);
  const areaRefs = useRef<(SVGPathElement | null)[]>([]);
  const dotRefs = useRef<(SVGPathElement | null)[]>([]);
  const baseRef = useRef<SVGLineElement>(null);
  const n = labels.length;
  const placeOf = useCallback((i: number) => places?.[i] ?? (n > 1 ? i / (n - 1) : 0.5), [places, n]);

  const [min, max] = useMemo(() => domainOf(lines.filter((l) => !l.hidden).flatMap((l) => l.values), { baseline, includeZero }), [lines, baseline, includeZero]);
  const { attach, box, minH, labelled, ticks, slots, ready } = usePlotBox(size, min, max, formatTick);
  const { W, H } = box;
  const floor = px(box.padTop + box.innerH);
  const bottom = useMemo<BottomMark[]>(() => (labelled && axisTicks ? axisTicks(slots, box.innerW).map((t) => ({ at: placeOf(t.index), label: t.label })) : []), [labelled, axisTicks, slots, box.innerW, placeOf]);

  const budget = Math.max(80, Math.round(box.innerW / 2));
  const shape = useMemo<ChartShape>(() => {
    const span = max - min || 1;
    return {
      lines: lines.map((l) => {
        const kept = l.values.every(Number.isFinite) ? lttb(l.values, budget) : l.values.map((_, i) => i).filter((i) => Number.isFinite(l.values[i]));
        return { xs: kept.map(placeOf), ys: kept.map((i) => (l.values[i] - min) / span), shown: !l.hidden };
      }),
      marks: typeof baseline === 'number' ? [(baseline - min) / span] : undefined
    };
  }, [lines, placeOf, min, max, budget, baseline]);
  const paths = useMemo(() => (ready ? shape.lines.map((l) => linePath(l, box)) : []), [shape, box, ready]);
  const y = (v: number) => px(box.padTop + box.innerH * (1 - (v - min) / (max - min || 1)));
  const x = (i: number) => px(box.padL + box.innerW * placeOf(i));

  const draw = (s: ChartShape) => {
    s.lines.forEach((l, i) => {
      const d = linePath(l, box);
      lineRefs.current[i]?.setAttribute('d', d);
      areaRefs.current[i]?.setAttribute('d', areaUnder(d, l, box, floor));
      dotRefs.current[i]?.setAttribute('d', dotsOf(l, box));
    });
    const mark = s.marks?.[0];
    if (baseRef.current && typeof mark === 'number') {
      const at = String(px(box.padTop + box.innerH * (1 - mark)));
      baseRef.current.setAttribute('y1', at);
      baseRef.current.setAttribute('y2', at);
    }
  };
  const dataKey = useMemo(() => `${lines.map((l) => seriesKey(l.values)).join('|')}|${min}|${max}`, [lines, min, max]);
  useChartMorph(shape, draw, dataKey);

  const valueText = useCallback(
    (i: number) => `${formatLabel(labels[i] ?? '')}. ${lines.map((l, k) => (l.hidden || !Number.isFinite(l.values[i]) ? '' : `${l.name} ${formatValue(l.values[i], k)}`)).filter(Boolean).join(', ')}`,
    [labels, lines, formatLabel, formatValue]
  );
  const nearest = useCallback(
    (at: number) => {
      const unit = (at - box.padL) / box.innerW;
      let best = 0;
      for (let i = 1; i < n; i += 1) if (Math.abs(placeOf(i) - unit) < Math.abs(placeOf(best) - unit)) best = i;
      return best;
    },
    [box, n, placeOf]
  );
  const scrub = useScrub({ count: n, width: W, padL: box.padL, padR: box.padR, indexAt: places ? nearest : undefined, label, valueText });
  const { clear } = scrub;
  const content = useMemo(() => `${lines.map((l) => seriesKey(l.values)).join('|')}`, [lines]);
  const last = useRef(content);
  useEffect(() => {
    if (last.current === content) return;
    last.current = content;
    clear();
  }, [content, clear]);

  const index = scrub.index !== null && scrub.index < n ? scrub.index : null;
  const measured = index !== null && scrub.range && scrub.range[1] < n ? scrub.range : null;
  const tip = useMemo<{ heading: string; rows: TooltipRow[] } | null>(() => {
    if (index === null) return null;
    const read = lines
      .map((l, k) => ({ l, k, v: l.values[measured ? measured[1] : index], from: measured ? l.values[measured[0]] : NaN }))
      .filter(({ l, v, from }) => !l.hidden && Number.isFinite(v) && (!measured || Number.isFinite(from)));
    if (ranked) read.sort((a, b) => (measured ? b.v - b.from - (a.v - a.from) : b.v - a.v));
    return {
      heading: measured ? `${formatLabel(labels[measured[0]])} to ${formatLabel(labels[measured[1]])}` : formatLabel(labels[index]),
      rows: read.map(({ l, k, v, from }) =>
        measured
          ? { label: l.name, color: l.color, value: changeText?.(from, v, k) ?? `${v >= from ? '+' : '-'}${formatValue(Math.abs(v - from), k)}`, tone: toneOf?.(v - from, k) }
          : { label: l.name, color: l.color, value: formatValue(v, k), tone: toneOf?.(v, k) }
      )
    };
  }, [index, measured, lines, labels, ranked, formatLabel, formatValue, changeText, toneOf]);

  return (
    <div className={`relative h-full w-full ${className}`} style={{ minHeight: minH }}>
      <div {...scrub.bind} ref={attach} data-chart="" className={`absolute inset-0 ${PLOT_FOCUS}`}>
        {ready && (
          <>
            <Grid box={box} min={min} max={max} ticks={ticks} bottom={bottom} formatTick={formatTick} signature={gridSignature(box, min, max, bottom)} />
            <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="kit-reveal absolute inset-0 block" aria-hidden="true">
              {typeof baseline === 'number' && <line ref={baseRef} x1={box.padL} x2={W - box.padR} y1={y(baseline)} y2={y(baseline)} stroke="var(--ds-faint)" strokeWidth="1" strokeDasharray="2 4" />}
              {lines.map((l, i) => {
                const lone = l.values.filter(Number.isFinite).length === 1 ? l.values.findIndex(Number.isFinite) : -1;
                return (
                  <g key={i} className="transition-opacity duration-[var(--ds-motion-medium)] motion-reduce:transition-none" style={{ opacity: l.hidden ? 0 : 1 }}>
                    {area && (
                      <>
                        <defs>
                          <linearGradient id={`${gradId}${i}`} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={withAlpha(l.color, lines.length > 1 ? 0.14 : 0.22)} />
                            <stop offset="100%" stopColor={withAlpha(l.color, 0)} />
                          </linearGradient>
                        </defs>
                        <path
                          ref={(el) => {
                            areaRefs.current[i] = el;
                          }}
                          d={areaUnder(paths[i], shape.lines[i], box, floor)}
                          fill={`url(#${gradId}${i})`}
                        />
                      </>
                    )}
                    <path
                      ref={(el) => {
                        lineRefs.current[i] = el;
                      }}
                      data-chart-line=""
                      d={paths[i]}
                      fill="none"
                      stroke={l.color}
                      strokeWidth={l.dashed ? 1.5 : strokeWidth}
                      strokeDasharray={l.dashed ? '4 4' : undefined}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    {dots && !l.dashed && (
                      <path
                        ref={(el) => {
                          dotRefs.current[i] = el;
                        }}
                        d={dotsOf(shape.lines[i], box)}
                        fill="none"
                        stroke={l.color}
                        strokeWidth="6"
                        strokeLinecap="round"
                      />
                    )}
                    {lone >= 0 && <circle cx={x(lone)} cy={y(l.values[lone])} r="3.5" fill={l.color} />}
                  </g>
                );
              })}
            </svg>
            {index !== null && (
              <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="pointer-events-none absolute inset-0 block" aria-hidden="true">
                {measured && <rect x={x(measured[0])} y={box.padTop} width={Math.max(0, x(measured[1]) - x(measured[0]))} height={box.innerH} fill="var(--ds-ink)" fillOpacity="0.05" />}
                {(measured ?? [index]).map((i, k) => (
                  <React.Fragment key={k}>
                    <line x1={x(i)} x2={x(i)} y1={box.padTop} y2={box.padTop + box.innerH} stroke="var(--ds-muted)" strokeOpacity="0.55" strokeWidth="1" />
                    {lines.map((l, j) => (l.hidden || !Number.isFinite(l.values[i]) ? null : <circle key={j} cx={x(i)} cy={y(l.values[i])} r="4" fill={l.color} stroke="var(--ds-surface)" strokeWidth="2" />))}
                  </React.Fragment>
                ))}
              </svg>
            )}
            {tip && index !== null && <ChartTooltip x={x(measured ? measured[1] : index)} bounds={{ width: W, height: H }} heading={tip.heading} rows={tip.rows} beside />}
          </>
        )}
      </div>
      <p className="sr-only">
        {`${label}. ${lines
          .map((l, k) => {
            const seen = l.hidden ? [] : l.values.filter(Number.isFinite);
            return seen.length ? `${l.name}: from ${formatValue(seen[0], k)} to ${formatValue(seen[seen.length - 1], k)}.` : '';
          })
          .filter(Boolean)
          .join(' ')}`}
      </p>
    </div>
  );
};
