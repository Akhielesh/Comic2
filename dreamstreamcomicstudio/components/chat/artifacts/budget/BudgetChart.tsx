// Money by day: what is spent so far as a stair that climbs, an even pace as a faint straight line, the budget as the
// top, and where it goes from here, dashed. When it is not known what was spent on which day, only today's total stands
// there: a line would be made up. Pointing at a day reads it out; pointing at a kind draws that kind alone.
import React, { useId } from 'react';
import { cn } from '../../../../lib/utils';
import { addDays, dayPart } from '../../../../shared/clocks/trip';
import { useLinked, useMeasure } from '../kit';
import { labelWidth, niceTicks, px } from '../kit/scale';
import { useScrub } from '../kit/useScrub';
import { FOCUS_RING, RADIUS_CONTROL } from '../../studioDesign';
import type { BudgetView, KindRow } from './model';
import './budget.css';

const QUIET = 'fill-[var(--ds-muted)] text-[12px] tabular-nums';
const LOUD = 'fill-[var(--ds-ink)] text-[12px] font-semibold tabular-nums';
const PLOT = 148;
const TOP = 20;

const stair = (points: readonly { x0: number; x1: number; y: number }[], from: number): string => points.reduce((path, p, i) => `${path}${i ? '' : `M${px(p.x0)} ${px(from)}`}V${px(p.y)}H${px(p.x1)}`, '');

const KindStair: React.FC<{ kind: KindRow; v: BudgetView; x(day: number): number; y(n: number): number }> = ({ kind, v, x, y }) => {
  const { on } = useLinked(`kind:${kind.label}`);
  if (!on || !v.byDay.length) return null;
  let total = 0;
  const steps = v.byDay.map((d) => {
    total += d.expenses.filter((e) => e.kind?.toLowerCase() === kind.label.toLowerCase()).reduce((n, e) => n + e.amount, 0);
    return { x0: x(d.index), x1: x(d.index + 1), y: y(total) };
  });
  return total ? <path d={stair(steps, y(0))} fill="none" stroke="var(--ds-ink)" strokeWidth="2" strokeDasharray="1 4" strokeLinecap="round" /> : null;
};

export const BudgetChart: React.FC<{ v: BudgetView; money(n: number): string; /** 1 of the budget's money in the money shown: the lines stand on round amounts of that one. */ rate?: number; day(iso: string): string; read: number | null; onRead(day: number | null): void; words(day: number): string }> = ({ v, money, rate = 1, day, read, onRead, words }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const id = useId();
  const width = size.width || 640;
  const most = Math.max(v.total, v.spent, v.ends ?? 0);
  const ticks = niceTicks(0, most * 1.02 * rate, 3).map((t) => t / rate).filter((t) => t > 0 && Math.abs(t - v.total) > most * 0.13);
  const gutter = Math.max(...[...ticks, v.total].map((t) => labelWidth(money(t)) * 1.2)) + 8;
  const x = (d: number): number => (d / v.days) * (width - gutter);
  const y = (n: number): number => TOP + PLOT - (Math.max(0, n) / (most * 1.02)) * PLOT;
  const today = v.phase === 'during' ? v.dayN : null;
  const { bind } = useScrub({
    count: v.days, width, padL: 0, padR: gutter, mode: 'band', label: 'Spending by day of the trip', valueText: words, onChange: (s) => onRead(s.index)
  });
  const steps = v.byDay.map((d) => ({ x0: x(d.index), x1: x(d.index + 1), y: y(d.total) }));
  const from = steps.length ? { x: steps[steps.length - 1].x1, y: steps[steps.length - 1].y } : { x: x(v.dayN), y: y(v.spent) };
  const base = v.byDay.length ? v.byDay[0].total - v.byDay[0].spent : 0;
  const slot = (width - gutter) / v.days;
  const each = Math.max(1, Math.ceil(58 / slot));
  const start = v.start!;
  const names = Array.from({ length: v.days }, (_, i) => i).filter((i) => i % each === 0 && (i === 0 || x(i) + 50 < width - gutter));
  return (
    <div ref={attach} dir="ltr" {...bind} className={cn('min-w-0 cursor-default select-none', RADIUS_CONTROL, FOCUS_RING, bind.className)}>
      <svg aria-hidden="true" width={width} height={TOP + PLOT + 22} viewBox={`0 0 ${width} ${TOP + PLOT + 22}`} className="block max-w-full overflow-visible">
        <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--ds-ink)" stopOpacity="0.13" /><stop offset="1" stopColor="var(--ds-ink)" stopOpacity="0.02" /></linearGradient></defs>
        {read !== null ? <rect x={px(x(read))} y={TOP - 4} width={px(slot)} height={PLOT + 4} className="fill-[var(--ds-well-strong)]" /> : null}
        {ticks.map((t) => (
          <g key={t}>
            <line x1="0" x2={px(width - gutter)} y1={px(y(t))} y2={px(y(t))} stroke="var(--ds-hairline-soft)" strokeWidth="1" />
            <text x={width} y={px(y(t)) + 4} textAnchor="end" className={QUIET}>{money(t)}</text>
          </g>
        ))}
        <line x1="0" x2={px(width - gutter)} y1={px(y(v.total))} y2={px(y(v.total))} stroke="var(--ds-ink)" strokeWidth="1.5" />
        <text x={width} y={px(y(v.total)) + 4} textAnchor="end" className={LOUD}>{money(v.total)}</text>
        <line x1="0" y1={px(y(v.onceSpent + v.onceToCome))} x2={px(width - gutter)} y2={px(y(v.total))} stroke="var(--ds-faint)" strokeWidth="1.5" />
        <line x1="0" x2={px(width - gutter)} y1={TOP + PLOT} y2={TOP + PLOT} stroke="var(--ds-hairline)" strokeWidth="1" />
        {steps.length ? (
          <g className="bg-climb">
            <path d={`${stair(steps, y(base))}V${px(y(0))}H0Z`} fill={`url(#${id})`} />
            <path d={stair(steps, y(base))} fill="none" stroke="var(--ds-ink)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          </g>
        ) : null}
        {v.ends !== null && v.dayN >= 2 && v.dayN < v.days ? <line x1={px(from.x)} y1={px(from.y)} x2={px(width - gutter)} y2={px(y(v.ends))} stroke="var(--ds-ink)" strokeWidth="2" strokeDasharray="2 5" strokeLinecap="round" /> : null}
        {v.kinds.map((k) => <KindStair key={k.label} kind={k} v={v} x={x} y={y} />)}
        {v.phase !== 'before' ? <circle cx={px(from.x)} cy={px(from.y)} r="5" fill="var(--ds-ink)" stroke="var(--ds-canvas)" strokeWidth="2" /> : null}
        {names.map((i) => <text key={i} x={px(x(i))} y={TOP + PLOT + 17} className={today === i + 1 ? LOUD : QUIET}>{today === i + 1 ? 'Today' : day(addDays(dayPart(start)!, i))}</text>)}
      </svg>
    </div>
  );
};
