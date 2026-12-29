import React, { useCallback, useMemo } from 'react';
import { ChartTooltip } from './ChartTooltip';
import { withAlpha } from './theme';
import { Grid, PLOT_FOCUS, gridSignature, usePlotBox, type PlotSize } from './plot';
import { domainOf, niceTicks, px } from './scale';
import { useScrub } from './useScrub';

// Points with a number on both axes. The pointer picks the nearest one by distance, the arrow keys go left to right.

export interface ScatterSeries {
  name: string;
  color: string;
  points: { x: number; y: number; label?: string }[];
  hidden?: boolean;
}

export const ScatterPlot: React.FC<
  { series: ScatterSeries[]; label: string; includeZero?: boolean; xLabel?: string; formatX: (n: number) => string; formatValue: (n: number) => string; className?: string } & PlotSize
> = ({ series, label, includeZero = false, xLabel, formatX, formatValue, className = '', ...size }) => {
  const dots = useMemo(
    () =>
      series
        .flatMap((s) => (s.hidden ? [] : s.points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).map((p) => ({ ...p, s }))))
        .sort((a, b) => a.x - b.x),
    [series]
  );
  const [min, max] = useMemo(() => domainOf(dots.map((d) => d.y), { includeZero }), [dots, includeZero]);
  const [left, right] = useMemo(() => domainOf(dots.map((d) => d.x), { padRatio: 0.04 }), [dots]);
  const { attach, box, minH, labelled, ticks, slots, ready } = usePlotBox(size, min, max, formatValue);
  const { W, H } = box;
  const bottom = useMemo(() => (labelled ? niceTicks(left, right, slots).map((v) => ({ at: (v - left) / (right - left), label: formatX(v) })) : []), [labelled, left, right, slots, formatX]);
  const x = useCallback((v: number) => px(box.padL + (box.innerW * (v - left)) / (right - left || 1)), [box, left, right]);
  const y = useCallback((v: number) => px(box.padTop + box.innerH * (1 - (v - min) / (max - min || 1))), [box, min, max]);

  const indexAt = useCallback(
    (px0: number, py0: number) => {
      let best = 0;
      let near = Infinity;
      dots.forEach((d, i) => {
        const far = (x(d.x) - px0) ** 2 + (y(d.y) - py0) ** 2;
        if (far < near) {
          near = far;
          best = i;
        }
      });
      return best;
    },
    [dots, x, y]
  );
  const nameOf = (d: (typeof dots)[number]) => d.label ?? (series.length > 1 ? d.s.name : undefined);
  const scrub = useScrub({ count: dots.length, width: W, padL: box.padL, padR: box.padR, indexAt, label, valueText: (i) => (dots[i] ? `${nameOf(dots[i]) ?? ''} ${formatX(dots[i].x)}, ${formatValue(dots[i].y)}`.trim() : '') });
  const read = scrub.index !== null ? dots[scrub.index] : undefined;

  return (
    <div className={`relative h-full w-full ${className}`} style={{ minHeight: minH }}>
      <div {...scrub.bind} ref={attach} data-chart="" className={`absolute inset-0 ${PLOT_FOCUS}`}>
        {ready && (
          <>
            <Grid box={box} min={min} max={max} ticks={ticks} bottom={bottom} formatTick={formatValue} signature={gridSignature(box, min, max, bottom)} />
            <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 block" aria-hidden="true">
              {dots.map((d, i) => (
                <circle key={i} className="ds-fade-in" cx={x(d.x)} cy={y(d.y)} r={d === read ? 6 : 4.5} fill={withAlpha(d.s.color, d === read ? 1 : 0.7)} stroke="var(--ds-surface)" strokeWidth={d === read ? 2 : 1} />
              ))}
            </svg>
            {read && (
              <ChartTooltip
                x={x(read.x)}
                y={y(read.y)}
                bounds={{ width: W, height: H }}
                heading={nameOf(read)}
                rows={[
                  { label: xLabel || 'Across', value: formatX(read.x) },
                  { label: 'Value', value: formatValue(read.y) }
                ]}
                placement={scrub.touching ? 'top' : 'point'}
              />
            )}
          </>
        )}
      </div>
      <p className="sr-only">{`${label}. ${dots.length} points.`}</p>
    </div>
  );
};
