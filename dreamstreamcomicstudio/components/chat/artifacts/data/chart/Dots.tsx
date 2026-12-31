// Points with a number each way. The pointer reads the nearest one; the arrow keys walk them from left to right.
import React, { useMemo } from 'react';
import { cn } from '../../../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL, WIDGET_CAPTION } from '../../../studioDesign';
import { useMeasure } from '../../kit';
import { px } from '../../kit/scale';
import { useScrub } from '../../kit/useScrub';
import { correlation, formatDatum } from '../figures';
import { bottomMarks, HALO, inside, scaleOf, STRONG, TEXT, textWidth } from './axis';
import { placeName, type ChartModel } from './model';

export const Dots: React.FC<{ chart: ChartModel; hidden: ReadonlySet<number>; label: string; small?: boolean; xLabel?: string; yLabel?: string; svgRef?: React.Ref<SVGSVGElement> }> = ({ chart, hidden, label, small = false, xLabel, yLabel, svgRef }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const W = size.width || 640;
  const H = small ? 128 : Math.round(Math.min(340, Math.max(220, W * 0.46)));
  const numbers = chart.axis === 'numbers';
  const points = useMemo(
    () => chart.series.filter((s) => !hidden.has(s.index)).flatMap((s) => s.values.map((y, i) => ({ s, i, x: numbers ? Number(chart.labels[i]) : chart.at[i], y }))).filter((p) => Number.isFinite(p.y)).sort((a, b) => a.x - b.x || a.y - b.y),
    [chart, hidden, numbers]
  );
  const base = H - 22;
  const y = useMemo(() => scaleOf(points.map((p) => p.y), false, small ? 2 : 4, { tight: small, free: true }), [points, small]);
  const x = useMemo(() => scaleOf(points.map((p) => p.x), false, Math.max(2, Math.floor(W / 110)), { free: true }), [points, W]);
  const say = (v: number) => formatDatum(v, chart.unit);
  const left = small ? 4 : Math.max(...y.ticks.map((t) => textWidth(say(t))), 0) + 10;
  const wide = W - left - 8;
  const X = (v: number) => px(left + ((v - x.min) / (x.max - x.min || 1)) * wide);
  const Y = (v: number) => px(10 + (base - 10) * (1 - (v - y.min) / (y.max - y.min || 1)));
  const r = correlation(points.map((p) => [p.x, p.y] as const));
  const line = useMemo(() => {
    if (r === null || Math.abs(r) < 0.5) return null;
    const mx = points.reduce((a, p) => a + p.x, 0) / points.length;
    const my = points.reduce((a, p) => a + p.y, 0) / points.length;
    const slope = points.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / points.reduce((a, p) => a + (p.x - mx) ** 2, 0);
    return [points[0].x, points[points.length - 1].x].map((v) => [v, my + slope * (v - mx)] as const);
  }, [points, r]);
  const words = (k: number) => {
    const p = points[k];
    return p ? `${chart.series.length > 1 ? `${p.s.name}: ` : ''}${numbers ? `${xLabel ? `${xLabel}: ` : ''}${chart.labels[p.i]}` : placeName(chart, p.i)}, ${yLabel ? `${yLabel}: ` : ''}${say(p.y)}` : '';
  };
  const { index, bind } = useScrub({
    count: points.length, width: W, padL: left, padR: 8, label, valueText: words,
    indexAt: (px0, py0) => points.reduce((best, p, k) => ((X(p.x) - px0) ** 2 + (Y(p.y) - py0) ** 2 < (X(points[best].x) - px0) ** 2 + (Y(points[best].y) - py0) ** 2 ? k : best), 0)
  });
  const marks = numbers ? x.ticks.map((t, i) => ({ i, x: X(t) - left, text: formatDatum(t) })) : bottomMarks(points.map((p) => X(p.x) - left), points.map((p) => placeName(chart, p.i, true)), wide);
  const at = index === null ? null : points[index];
  return (
    <div className="min-w-0">
      {!small && yLabel ? <p className={cn('m-0 mb-1', WIDGET_CAPTION)}>{yLabel}</p> : null}
      <div ref={attach} dir="ltr" className="relative" style={{ height: H }}>
        <svg ref={svgRef} aria-hidden="true" width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block max-w-full overflow-visible">
          {y.ticks.map((t, i) => (
            <g key={t}>
              <line x1={left} x2={left + wide} y1={Math.round(Y(t)) + 0.5} y2={Math.round(Y(t)) + 0.5} stroke={i ? 'var(--ds-hairline-soft)' : 'var(--ds-hairline)'} shapeRendering="crispEdges" />
              {small ? null : <text x="0" y={Y(t) + 4} className={TEXT}>{say(t)}</text>}
            </g>
          ))}
          {line ? <line x1={X(line[0][0])} y1={Y(line[0][1])} x2={X(line[1][0])} y2={Y(line[1][1])} stroke="var(--ds-muted)" strokeWidth="1.5" strokeDasharray="5 4" /> : null}
          {points.map((p, k) => <circle key={k} cx={X(p.x)} cy={Y(p.y)} r={index === k ? 6 : points.length > 200 ? 3 : 4.5} fill={p.s.color} fillOpacity={index === null || index === k ? 0.8 : 0.3} stroke="var(--ds-canvas)" />)}
          {marks.map((m) => <text key={m.i} {...(() => { const a = inside(m.x, m.text, wide); return { ...a, x: a.x + left }; })()} y={H - 4} className={TEXT}>{m.text}</text>)}
          {at ? <text {...inside(X(at.x), words(index!), W)} y={Y(at.y) > 30 ? Y(at.y) - 12 : Y(at.y) + 22} className={STRONG} {...HALO} data-chart-reading="">{words(index!)}</text> : null}
        </svg>
        <div {...bind} data-plot="" className={cn('absolute inset-0 cursor-crosshair', RADIUS_CONTROL, FOCUS_RING)} />
      </div>
      {!small && xLabel ? <p className={cn('m-0 mt-0.5 text-end', WIDGET_CAPTION)}>{xLabel}</p> : null}
    </div>
  );
};
