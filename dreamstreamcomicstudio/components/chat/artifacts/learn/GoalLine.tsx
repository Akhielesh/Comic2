import React, { useMemo } from 'react';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL, WIDGET_CAPTION } from '../../studioDesign';
import { useMeasure, useScrub } from '../kit';
import { useDescribed, useLinked, useLinkPointer } from '../kit/link';
import { amount, dayIso, planAt, type GoalPlan, type PlanPoint } from './goalLogic';

// The plan as a dashed line from the start to the date, what really happened as a solid one over it, and the space
// between the two filled: how far ahead or behind is something one sees. Today is a thin upright.

export const dateText = (day: number, today: number): string => {
  const d = new Date(`${dayIso(day)}T12:00:00`);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(Math.abs(day - today) > 300 ? { year: 'numeric' } : {}) });
};
const valueText = (plan: GoalPlan, v: number, unit?: string): string => (plan.by === 'steps' ? `${Math.round(v)}` : amount(v, unit));

interface Stop {
  id: string;
  day: number;
  value: number;
  words: string;
}

export const GoalLine: React.FC<{ plan: GoalPlan; actual: readonly PlanPoint[]; today: number; unit?: string; title: string; color: string; height: number; doneIds: ReadonlySet<string>; marks?: boolean }> = ({ plan, actual, today, unit, title, color, height, doneIds, marks = true }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const point = useLinkPointer();
  const steps = plan.by === 'steps';
  const lastActual = actual[actual.length - 1];
  const from = plan.first;
  const to = Math.max(plan.last, lastActual.day, Math.min(today, plan.last + Math.round((plan.last - from) * 0.25)));
  const all = [plan.start, plan.target, ...actual.map((p) => p.value)];
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  const x = (day: number) => (100 * (Math.min(day, to) - from)) / (to - from);
  const y = (v: number) => 92 - (84 * (v - lo)) / (hi - lo || 1);
  const path = (pts: readonly PlanPoint[]) => pts.map((p, i) => (i && steps ? `H${x(p.day)}V${y(p.value)}` : `${i ? 'L' : 'M'}${x(p.day)} ${y(p.value)}`)).join('');
  // A step that was done stays done until today; a reading says nothing about the days after it.
  const real = steps && today > lastActual.day ? [...actual, { day: Math.min(today, to), value: lastActual.value }] : actual;
  const end = real[real.length - 1];
  const moved = real.length > 1;
  const along = steps ? [] : plan.points.filter((p) => p.day > from && p.day < end.day);
  const gap = moved && !steps ? `${path(real)}L${x(end.day)} ${y(planAt(plan, end.day))}${[...along].reverse().map((p) => `L${x(p.day)} ${y(p.value)}`).join('')}Z` : '';

  const stops = useMemo<Stop[]>(() => {
    const out: Stop[] = plan.points.flatMap((p) => (p.milestone ? [{ id: p.milestone.id, day: p.day, value: p.value, words: `${dateText(p.day, today)}: ${p.milestone.title}${steps ? '' : `, ${valueText(plan, p.value, unit)}`}` }] : []));
    if (!steps) for (const r of actual.slice(1)) out.push({ id: `r:${r.day}`, day: r.day, value: r.value, words: `${dateText(r.day, today)}: ${amount(r.value, unit)}, the plan had ${amount(Math.round(planAt(plan, r.day) * 10) / 10, unit)}` });
    return out.sort((a, b) => a.day - b.day || a.id.localeCompare(b.id));
  }, [plan, actual, today, unit, steps]);
  useDescribed(stops);
  const near = (px: number): number => stops.reduce((best, s, i) => (Math.abs((x(s.day) / 100) * size.width - px) < Math.abs((x(stops[best].day) / 100) * size.width - px) ? i : best), 0);
  const { index, bind } = useScrub({
    count: stops.length,
    width: size.width,
    padL: 0,
    padR: 0,
    indexAt: near,
    disabled: !stops.length,
    label: `${title}: the plan and where you are`,
    valueText: (i) => stops[i]?.words ?? '',
    onChange: (s) => point?.(s.index === null ? null : stops[s.index].id)
  });
  const read = index === null ? null : stops[index];
  const showToday = today > from && today <= to;
  const at = x(today);
  const room = at > 22 && at < 78;

  return (
    <div dir="ltr" className="min-w-0">
      <div {...bind} ref={attach} className={cn('relative cursor-default select-none', RADIUS_CONTROL, FOCUS_RING, 'focus-visible:outline-offset-4')} style={{ height }}>
        <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
          <line x1="0" x2="100" y1={y(lo)} y2={y(lo)} stroke="var(--ds-hairline)" vectorEffect="non-scaling-stroke" />
          {gap ? <path d={gap} fill={color} opacity="0.13" /> : null}
          <path d={path(plan.points)} fill="none" stroke="var(--ds-muted)" strokeWidth="1.5" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
          {showToday ? <line x1={at} x2={at} y1="0" y2="100" stroke="var(--ds-muted)" opacity="0.45" vectorEffect="non-scaling-stroke" /> : null}
          {moved ? <path key={real.length} d={path(real)} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /> : null}
          {read ? <line x1={x(read.day)} x2={x(read.day)} y1="0" y2="100" stroke="var(--ds-ink)" vectorEffect="non-scaling-stroke" /> : null}
        </svg>
        {marks ? plan.points.map((p) => (p.milestone ? <PlanDot key={p.milestone.id} id={p.milestone.id} left={x(p.day)} top={y(p.value)} done={doneIds.has(p.milestone.id)} /> : null)) : null}
        {moved ? <span key={`${end.day}:${end.value}`} aria-hidden="true" className="ds-pop absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--ds-surface)]" style={{ left: `${x(end.day)}%`, top: `${y(end.value)}%`, backgroundColor: color }} /> : null}
      </div>
      <div aria-hidden="true" className={cn('relative flex justify-between gap-3 pt-1 tabular-nums', WIDGET_CAPTION)}>
        <span>{dateText(from, today)}{steps ? '' : `, ${valueText(plan, plan.start, unit)}`}</span>
        {showToday && room ? <span className="absolute -translate-x-1/2" style={{ left: `${at}%` }}>today</span> : null}
        <span className="text-right">{dateText(plan.last, today)}, {steps ? `${plan.target} steps` : valueText(plan, plan.target, unit)}</span>
      </div>
    </div>
  );
};

const PlanDot: React.FC<{ id: string; left: number; top: number; done: boolean }> = ({ id, left, top, done }) => {
  const link = useLinked(id);
  return (
    <span
      aria-hidden="true"
      className={cn('absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-[var(--ds-ink)] transition-transform duration-[var(--ds-motion-fast)] motion-reduce:transition-none', done ? 'bg-[var(--ds-ink)]' : 'bg-[var(--ds-surface)]', link.on && 'scale-150')}
      style={{ left: `${left}%`, top: `${top}%` }}
    />
  );
};
