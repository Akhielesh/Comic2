import React, { useId, useMemo, useRef } from 'react';
import { withAlpha, BEAR } from './theme';
import { linePath, seriesKey } from './Chart';
import { useMeasure } from './measure';
import { lttb, px } from './scale';
import { useChartMorph, type ChartShape } from './useChartMorph';
import { useScrub } from './useScrub';

// The glance-size sibling of Chart: a line and its shade, no axes. It fills its own height with the data (a sparkline
// shows shape, not size). `interactive` lets a finger or the arrow keys read it; the card says the value, so there is
// no tooltip on something this small.

export interface SparkReading {
  index: number;
  value: number;
}

export const Sparkline: React.FC<{
  values: number[];
  color?: string;
  width?: number;
  height?: number;
  fill?: boolean;
  className?: string;
  /** Gradient tint hint: 'up' keeps the line's accent, 'down' goes rose. */
  direction?: 'up' | 'down';
  /** Read it with a pointer or the keyboard. Needs `onScrub` (the card shows the value) and a name. */
  interactive?: boolean;
  onScrub?: (reading: SparkReading | null) => void;
  label?: string;
  valueText?: (index: number) => string;
  /** Marks where the line ends now. */
  endDot?: boolean;
}> = ({ values, color = 'var(--ds-chart-1)', width = 280, height = 48, fill = true, className, direction, interactive = false, onScrub, label = 'Trend', valueText, endDot = false }) => {
  const gradId = useId().replace(/:/g, '');
  const [attachWrap, size] = useMeasure<HTMLDivElement>();
  const lineRef = useRef<SVGPathElement>(null);
  const areaRef = useRef<SVGPathElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);

  const list = values ?? [];
  const n = list.length;
  const W = size.width || width;
  const box = useMemo(() => {
    const pad = endDot || interactive ? 5 : 2;
    return { padL: 2, padR: pad, padTop: pad, innerW: Math.max(1, W - 2 - pad), innerH: Math.max(1, height - pad * 2) };
  }, [W, height, endDot, interactive]);

  const { shape, min, span } = useMemo(() => {
    const finite = list.filter(Number.isFinite);
    const lo = finite.reduce((a, b) => Math.min(a, b), Infinity);
    const hi = finite.reduce((a, b) => Math.max(a, b), -Infinity);
    const s = hi > lo ? hi - lo : 1;
    const from = hi > lo ? lo : lo - 0.5;
    const kept = lttb(list, Math.max(40, Math.round(W / 2)));
    const made: ChartShape = { lines: [{ xs: kept.map((i) => (n > 1 ? i / (n - 1) : 0)), ys: kept.map((i) => (list[i] - from) / s) }] };
    return { shape: made, min: from, span: s };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values, W]);
  const line = useMemo(() => linePath(shape.lines[0], box), [shape, box]);
  const shade = (d: string) => (d ? `${d}L${px(box.padL + box.innerW)},${height}L${box.padL},${height}Z` : '');
  const yOf = (v: number) => px(box.padTop + (1 - (v - min) / span) * box.innerH);
  const xOf = (i: number) => px(box.padL + (n > 1 ? i / (n - 1) : 0) * box.innerW);

  const key = useMemo(() => seriesKey(list), [values]); // eslint-disable-line react-hooks/exhaustive-deps
  useChartMorph(
    shape,
    (s) => {
      const d = linePath(s.lines[0], box);
      lineRef.current?.setAttribute('d', d);
      areaRef.current?.setAttribute('d', shade(d));
      const ys = s.lines[0].ys;
      dotRef.current?.setAttribute('cy', String(px(box.padTop + (1 - ys[ys.length - 1]) * box.innerH)));
    },
    key,
    320
  );

  const scrub = useScrub({
    count: n,
    width: W,
    padL: box.padL,
    padR: box.padR,
    disabled: !interactive,
    label,
    valueText: valueText ?? ((i) => String(list[i])),
    onChange: onScrub && ((s) => onScrub(s.index === null ? null : { index: s.index, value: list[s.index] }))
  });

  if (n < 2) return null;
  const tint = direction === 'down' ? BEAR : color;
  const read = interactive && scrub.index !== null && scrub.index < n ? scrub.index : null;

  return (
    <div ref={attachWrap} className={`relative w-full ${className ?? ''}`} style={{ height }}>
      <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} className="kit-reveal absolute inset-0 block" aria-hidden="true">
        {fill && (
          <>
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={withAlpha(tint, 0.22)} />
                <stop offset="100%" stopColor={withAlpha(tint, 0)} />
              </linearGradient>
            </defs>
            <path ref={areaRef} d={shade(line)} fill={`url(#${gradId})`} />
          </>
        )}
        <path ref={lineRef} d={line} fill="none" stroke={color} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
        {endDot && read === null && <circle ref={dotRef} cx={xOf(n - 1)} cy={yOf(list[n - 1])} r="2.5" fill={color} />}
        {read !== null && (
          <>
            <line x1={xOf(read)} x2={xOf(read)} y1={0} y2={height} stroke="var(--ds-muted)" strokeOpacity="0.55" strokeWidth="1" />
            <circle cx={xOf(read)} cy={yOf(list[read])} r="4" fill={color} stroke="var(--ds-surface)" strokeWidth="2" />
          </>
        )}
      </svg>
      {interactive && (
        // Taller than the line itself, so a finger finds it.
        <div {...scrub.bind} data-chart="" className="absolute inset-x-0 top-1/2 h-full min-h-11 -translate-y-1/2 rounded-[var(--ds-radius-sm)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--ds-focus)]" />
      )}
    </div>
  );
};
