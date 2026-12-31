import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { ChartTooltip, type TooltipRow } from './ChartTooltip';
import { useMeasure } from './measure';
import { PLOT_FOCUS, seriesKey } from './plot';
import { domainOf, labelWidth, niceTicks, px } from './scale';
import { useChartMorph, type ChartLine, type ChartShape } from './useChartMorph';
import { useScrub } from './useScrub';

// A ribbon: the range a value usually stays inside, with its middle as a line. For anything that is known as a spread
// and not as one number (the weather of past years, a forecast with its error). It never draws the middle without the
// range around it, so nobody reads a likely day as a promised one.

export interface RangePoint {
  low: number;
  mid: number;
  high: number;
}

export interface RangeSeries {
  name: string;
  points: readonly RangePoint[];
  /** The paint of the ribbon and of its middle line: SVG fill and stroke classes (studioDesign chartHue, or an ink step). */
  fill: string;
  stroke: string;
}

/** The outline of a ribbon and the line through it, from points already in pixels. */
export const ribbon = (xs: readonly number[], low: readonly number[], mid: readonly number[], high: readonly number[]): { band: string; line: string } => {
  if (!xs.length) return { band: '', line: '' };
  const along = (ys: readonly number[], order: readonly number[]) => order.map((i) => `${px(xs[i])},${px(ys[i])}`).join('L');
  const there = xs.map((_, i) => i);
  return { band: `M${along(high, there)}L${along(low, [...there].reverse())}Z`, line: `M${along(mid, there)}` };
};

export interface RangeBandProps {
  series: readonly RangeSeries[];
  /** What the chart shows, for assistive tech. */
  label: string;
  /** A stretch that is marked (the chosen dates), 0 (left) to 1 (right). */
  span?: { from: number; to: number };
  /** Marks along the bottom, 0 to 1; they are left out where they would touch. */
  bottom: readonly { at: number; label: string }[];
  formatTick: (n: number) => string;
  /** What a point says, as rows and as one sentence. */
  heading: (index: number) => string;
  rows: (index: number) => TooltipRow[];
  height?: number;
  className?: string;
}

const PAD_TOP = 8;
const PAD_BOTTOM = 24;
/** Axis words are 12 px here; labelWidth measures 10 px ones. */
const wide = (text: string) => labelWidth(text) * 1.2;

export const RangeBand: React.FC<RangeBandProps> = ({ series: given, label, span, bottom, formatTick, heading, rows, height = 168, className = '' }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const W = size.width;
  const series = useMemo(() => given.filter((s) => s.points.length > 0), [given]);
  const n = series[0]?.points.length ?? 0;
  const [min, max] = useMemo(() => domainOf(series.flatMap((s) => s.points.flatMap((p) => [p.low, p.high])), { padRatio: 0.04 }), [series]);
  const ticks = useMemo(() => niceTicks(min, max, Math.max(2, Math.floor(height / 48))), [min, max, height]);
  const padR = ticks.length ? Math.max(...ticks.map((t) => wide(formatTick(t)))) + 10 : 0;
  const innerW = Math.max(1, W - padR);
  const innerH = height - PAD_TOP - PAD_BOTTOM;
  const y = useCallback((v: number) => PAD_TOP + innerH * (1 - (v - min) / (max - min || 1)), [innerH, min, max]);
  // Each point owns a slot (a week, a month); the first and the last ribbon points reach the edges of the plot.
  const at = useCallback((i: number) => (i + 0.5) / Math.max(1, n), [n]);

  const shape = useMemo<ChartShape>(() => {
    const unit = (v: number) => (v - min) / (max - min || 1);
    const line = (s: RangeSeries, pick: keyof RangePoint): ChartLine => ({
      xs: [0, ...s.points.map((_, i) => at(i)), 1],
      ys: [s.points[0], ...s.points, s.points[s.points.length - 1]].map((p) => unit(p[pick]))
    });
    return { lines: series.flatMap((s) => [line(s, 'low'), line(s, 'mid'), line(s, 'high')]) };
  }, [series, min, max, at]);
  const drawn = useCallback(
    (s: ChartShape) => {
      const out: { band: string; line: string }[] = [];
      for (let k = 0; k + 2 < s.lines.length; k += 3) {
        const [low, mid, high] = [s.lines[k], s.lines[k + 1], s.lines[k + 2]];
        const down = (l: ChartLine) => l.ys.map((v) => PAD_TOP + innerH * (1 - v));
        // While a ribbon moves its three lines pass through the same places, so one list of x serves them all.
        out.push(ribbon(low.xs.map((x) => x * innerW), down(low), down(mid), down(high)));
      }
      return out;
    },
    [innerW, innerH]
  );
  const paths = useMemo(() => drawn(shape), [drawn, shape]);
  const bands = useRef<(SVGPathElement | null)[]>([]);
  const lines = useRef<(SVGPathElement | null)[]>([]);
  const key = `${series.map((s) => seriesKey(s.points.flatMap((p) => [p.low, p.mid, p.high]))).join('|')}|${min}|${max}`;
  useChartMorph(
    shape,
    (s) =>
      drawn(s).forEach((p, i) => {
        bands.current[i]?.setAttribute('d', p.band);
        lines.current[i]?.setAttribute('d', p.line);
      }),
    key
  );

  const said = useCallback((i: number) => `${heading(i)}. ${rows(i).map((r) => `${r.label ? `${r.label} ` : ''}${r.value}`).join(', ')}`, [heading, rows]);
  const scrub = useScrub({ count: n, width: W, padL: 0, padR, mode: 'band', label, valueText: said });
  const { clear } = scrub;
  useEffect(() => clear(), [key, clear]);
  const read = scrub.index !== null && scrub.index < n ? scrub.index : null;

  const marks = useMemo(() => {
    const out: { x: number; label: string }[] = [];
    let edge = -Infinity;
    for (const m of bottom) {
      const half = wide(m.label) / 2;
      const x = Math.min(innerW - half, Math.max(half, m.at * innerW));
      if (x - half < edge + 6) continue;
      out.push({ x, label: m.label });
      edge = x + half;
    }
    // Every second mark, not whichever happened to fit.
    if (out.length < bottom.length) {
      const step = Math.ceil(bottom.length / Math.max(1, out.length));
      return bottom.filter((_, i) => i % step === 0).map((m) => ({ x: m.at * innerW, label: m.label }));
    }
    return out;
  }, [bottom, innerW]);

  return (
    <div className={`relative w-full ${className}`} style={{ height }}>
      <div {...scrub.bind} ref={attach} data-chart="" className={`absolute inset-0 ${PLOT_FOCUS}`}>
        {W > 10 && n > 0 && (
          <>
            <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} className="absolute inset-0 block" aria-hidden="true">
              {ticks.map((v) => (
                <g key={v}>
                  <line x1="0" x2={innerW} y1={Math.round(y(v)) + 0.5} y2={Math.round(y(v)) + 0.5} stroke="var(--ds-hairline-soft)" shapeRendering="crispEdges" />
                  <text x={innerW + 8} y={y(v) + 4} fontSize="12" fill="var(--ds-muted)" className="tabular-nums">
                    {formatTick(v)}
                  </text>
                </g>
              ))}
              {marks.map((m) => (
                <text key={`${m.x}${m.label}`} x={px(m.x)} y={height - 6} textAnchor="middle" fontSize="12" fill="var(--ds-muted)">
                  {m.label}
                </text>
              ))}
              {series.map((s, i) => (
                <g key={s.name}>
                  <path ref={(el) => { bands.current[i] = el; }} data-ribbon="" d={paths[i]?.band ?? ''} className={s.fill} fillOpacity="0.24" />
                  <path ref={(el) => { lines.current[i] = el; }} d={paths[i]?.line ?? ''} className={s.stroke} fill="none" strokeWidth="2" strokeLinejoin="round" />
                </g>
              ))}
            </svg>
            {span && (
              // In shares of the plot, so a new width moves it at once and only new dates make it glide.
              <div className="pointer-events-none absolute left-0" style={{ top: PAD_TOP, height: innerH, width: innerW }} aria-hidden="true">
                <div
                  data-ribbon-span=""
                  className="absolute inset-y-0 border-x border-[var(--ds-ink)] bg-ds-ink/[0.06] transition-[left,width] duration-[var(--ds-motion-panel)] ease-[var(--ds-ease)] motion-reduce:transition-none"
                  style={{ left: `${px(span.from * 100)}%`, width: `max(3px, ${px((span.to - span.from) * 100)}%)` }}
                />
              </div>
            )}
            {read !== null && (
              <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} className="pointer-events-none absolute inset-0 block" aria-hidden="true">
                <line x1={px(at(read) * innerW)} x2={px(at(read) * innerW)} y1={PAD_TOP} y2={PAD_TOP + innerH} stroke="var(--ds-muted)" />
                {series.map((s) => (
                  <circle key={s.name} cx={px(at(read) * innerW)} cy={px(y(s.points[read].mid))} r="4" className={s.fill} stroke="var(--ds-surface)" strokeWidth="2" />
                ))}
              </svg>
            )}
            {read !== null && <ChartTooltip x={at(read) * innerW} bounds={{ width: W, height }} heading={heading(read)} rows={rows(read)} beside className="text-[12px]" />}
          </>
        )}
      </div>
    </div>
  );
};
