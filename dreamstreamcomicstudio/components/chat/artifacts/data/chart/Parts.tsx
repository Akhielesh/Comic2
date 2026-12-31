// One whole and its parts. In a glance a single bar cut in proportion, because lengths on one line are read more truly than
// angles; in full a ring beside the parts by name, where either one points at the other.
import React, { useMemo } from 'react';
import { cn } from '../../../../../lib/utils';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, TRANSITION, TWO_LINE_TEXT, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL_SIZE, WIDGET_VALUE } from '../../../studioDesign';
import { useLinked } from '../../kit/link';
import { px } from '../../kit/scale';
import { formatDatum, percentText } from '../figures';
import { fit, STRONG, TEXT } from './axis';
import type { ChartModel } from './model';

export interface Part {
  id: string;
  name: string;
  value: number;
  share: number;
  color: string;
}

/** So many parts keep a colour of their own; the smallest are drawn as one, and named. */
const MOST = 7;

export const partsOf = (chart: ChartModel, palette: readonly string[]): Part[] => {
  const serie = chart.series[0];
  const all = chart.labels.map((name, i) => ({ name, value: serie.values[i], i })).filter((p) => Number.isFinite(p.value) && p.value > 0).sort((a, b) => b.value - a.value || a.i - b.i);
  const whole = all.reduce((a, p) => a + p.value, 0) || 1;
  const kept = all.length > MOST ? all.slice(0, MOST - 1) : all;
  const rest = all.slice(kept.length);
  const parts = kept.map((p, k) => ({ id: `part:${p.i}`, name: p.name, value: p.value, share: p.value / whole, color: palette[k % palette.length] }));
  if (!rest.length) return parts;
  const value = rest.reduce((a, p) => a + p.value, 0);
  return [...parts, { id: 'part:rest', name: `${rest.length} smaller ones`, value: Number(value.toPrecision(12)), share: value / whole, color: 'var(--ds-chart-3)' }];
};

const Segment: React.FC<{ part: Part }> = ({ part }) => {
  const link = useLinked(part.id);
  return <span {...link.bind} data-part-bar="" className="data-bar block h-full min-w-[2px] first:rounded-s-[5px] last:rounded-e-[5px]" style={{ flex: `${part.share} 1 0`, background: part.color, opacity: link.dim ? 0.35 : 1 }} />;
};
const Name: React.FC<{ part: Part }> = ({ part }) => {
  const link = useLinked(part.id);
  return (
    <li {...link.bind} className={cn('flex min-w-0 max-w-full items-baseline gap-1.5', WIDGET_LABEL_SIZE)}>
      <span aria-hidden="true" className="size-2.5 shrink-0 translate-y-px rounded-[2px]" style={{ background: part.color }} />
      <span className="min-w-0 truncate text-[var(--ds-ink)]">{part.name}</span>
      <span className="font-semibold tabular-nums text-[var(--ds-ink)]">{percentText(part.share * 100)}</span>
    </li>
  );
};

export const PartsBar: React.FC<{ parts: readonly Part[]; label: string }> = ({ parts, label }) => (
  <div className="min-w-0">
    <div aria-hidden="true" className="flex h-6 gap-0.5">{parts.map((p) => <Segment key={p.id} part={p} />)}</div>
    <ul aria-label={label} className="m-0 mt-2 flex list-none flex-wrap gap-x-4 gap-y-1 p-0">{parts.map((p) => <Name key={p.id} part={p} />)}</ul>
  </div>
);

const TAU = Math.PI * 2;
const arc = (from: number, to: number, R: number, r: number, c: number): string => {
  const a = from * TAU - Math.PI / 2;
  const b = Math.min(to, from + 0.9999) * TAU - Math.PI / 2;
  const at = (angle: number, radius: number) => `${px(c + Math.cos(angle) * radius)},${px(c + Math.sin(angle) * radius)}`;
  const big = to - from > 0.5 ? 1 : 0;
  return `M${at(a, R)}A${R},${R} 0 ${big} 1 ${at(b, R)}L${at(b, r)}A${r},${r} 0 ${big} 0 ${at(a, r)}Z`;
};

const SIZE = 208;
const Slice: React.FC<{ part: Part; from: number }> = ({ part, from }) => {
  const link = useLinked(part.id);
  return <path {...link.bind} data-slice="" d={arc(from, from + part.share, link.on ? 102 : 98, 62, SIZE / 2)} fill={part.color} stroke="var(--ds-canvas)" strokeWidth={part.share > 0.999 ? 0 : 2} opacity={link.dim ? 0.3 : 1} style={{ transition: 'opacity 160ms ease-out' }} />;
};
const Middle: React.FC<{ part: Part; unit?: string }> = ({ part, unit }) => {
  const link = useLinked(part.id);
  if (!link.on) return null;
  return (
    <g data-middle="">
      <text x={SIZE / 2} y={SIZE / 2 - 2} textAnchor="middle" className="fill-[var(--ds-ink)] text-[24px] font-semibold tabular-nums">{percentText(part.share * 100)}</text>
      <text x={SIZE / 2} y={SIZE / 2 + 17} textAnchor="middle" className={TEXT}>{fit(part.name, 104)}</text>
      {unit !== '%' ? <text x={SIZE / 2} y={SIZE / 2 + 33} textAnchor="middle" className={STRONG}>{formatDatum(part.value, unit)}</text> : null}
    </g>
  );
};
const Whole: React.FC<{ parts: readonly Part[]; unit?: string }> = ({ parts, unit }) => {
  const idle = useLinked('part:none');
  const whole = parts.reduce((a, p) => a + p.value, 0);
  if (idle.dim) return null;
  return (
    <g>
      <text x={SIZE / 2} y={SIZE / 2 + 2} textAnchor="middle" className="fill-[var(--ds-ink)] text-[24px] font-semibold tabular-nums">{unit === '%' ? parts.length : formatDatum(Number(whole.toPrecision(12)), unit)}</text>
      <text x={SIZE / 2} y={SIZE / 2 + 20} textAnchor="middle" className={TEXT}>{unit === '%' ? 'parts' : 'in all'}</text>
    </g>
  );
};

const PartRow: React.FC<{ part: Part; unit?: string; press: (id: string) => void; held: boolean }> = ({ part, unit, press, held }) => {
  const link = useLinked(part.id);
  return (
    <li>
      <button type="button" {...link.bind} aria-pressed={held} onClick={() => press(part.id)} className={cn('-mx-2 flex w-[calc(100%+1rem)] items-baseline gap-2 px-2 py-1.5 text-start coarse:min-h-11 coarse:items-center', link.on && 'bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}>
        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[2px]" style={{ background: part.color }} />
        <span className={cn('min-w-0 flex-1', WIDGET_BODY, TWO_LINE_TEXT)}>{part.name}</span>
        {unit !== '%' ? <span className={cn('shrink-0', WIDGET_CAPTION)}>{formatDatum(part.value, unit)}</span> : null}
        <span className={cn('min-w-11 shrink-0 text-end', WIDGET_VALUE)}>{percentText(part.share * 100)}</span>
      </button>
    </li>
  );
};

export const PartsRing: React.FC<{ parts: readonly Part[]; unit?: string; label: string; press: (id: string) => void; held: string | null; svgRef?: React.Ref<SVGSVGElement> }> = ({ parts, unit: given, label, press, held, svgRef }) => {
  // Parts that add up to 100 are shares already: the same figure is not said twice.
  const unit = given || Math.abs(parts.reduce((a, p) => a + p.value, 0) - 100) >= 0.5 ? given : '%';
  const starts = useMemo(() => parts.map((_, i) => parts.slice(0, i).reduce((a, p) => a + p.share, 0)), [parts]);
  return (
    <div className="data-box">
      <div className="parts-ring">
        <svg ref={svgRef} role="img" aria-label={label} width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="mx-auto block max-w-full shrink-0 overflow-visible">
          {parts.map((p, i) => <Slice key={p.id} part={p} from={starts[i]} />)}
          <Whole parts={parts} unit={unit} />
          {parts.map((p) => <Middle key={p.id} part={p} unit={unit} />)}
        </svg>
        <ul className={cn('m-0 min-w-0 list-none self-center p-0', MUTED)}>{parts.map((p) => <PartRow key={p.id} part={p} unit={unit} press={press} held={held === p.id} />)}</ul>
      </div>
    </div>
  );
};
