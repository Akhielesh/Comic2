// A day of the calendar on one line of time. A plan is a bar as long as it lasts: full for a yes, an outline while it
// waits for an answer, crossed out when it was turned down. Plans that lie on each other stand in rows of their own with
// an orange line over the part they share; the dotted line before a bar is the way there; free time is a dashed frame.
// A plan that takes no time out of the day is a pale bar. The line moves over the day as it goes. Read it with a mouse, a finger or the arrow keys.
import React, { useMemo } from 'react';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL } from '../../studioDesign';
import { formatClock } from '../../trip/format';
import { placeNames } from '../departures/model';
import { useLinked, useLinkPointer, useMeasure } from '../kit';
import { useDescribed } from '../kit/link';
import { labelWidth, px } from '../kit/scale';
import { useScrub } from '../kit/useScrub';
import { rowsOf, type Bar } from './model';
import './calendar.css';

const LANE = 17;
const short = (name: string, most: number): string => (name.length > most ? `${name.slice(0, most - 1).trimEnd()}…` : name);

const Plan: React.FC<{ b: Bar; x(min: number): number; y: number; h: number; past: boolean; name?: { x: number; y: number; text: string }; quiet?: boolean }> = ({ b, x, y, h, past, name, quiet }) => {
  const { on, dim } = useLinked(b.id);
  const from = x(b.from);
  const width = Math.max(4, x(b.to) - from);
  const inside = Math.max(0, h / 2 - 1);
  return (
    <g className="cal-plan" opacity={dim ? 0.4 : 1}>
      {name ? <text x={px(name.x)} y={name.y} textAnchor="middle" className={cn('text-[12px]', (past || quiet) && !on ? 'fill-[var(--ds-muted)]' : 'fill-[var(--ds-ink)]', (on || b.fresh) && 'font-semibold')}>{name.text}</text> : null}
      <g opacity={past && !on ? 0.45 : 1}>
        {b.way ? <line x1={px(x(b.from - b.way))} x2={px(from - 2)} y1={y + h / 2} y2={y + h / 2} stroke="var(--ds-ink)" strokeWidth="2" strokeDasharray="0.5 4.5" strokeLinecap="round" /> : null}
        {b.tone === 'sure' ? <rect className="cal-bar" x={px(from)} y={y} width={px(width)} height={h} rx={Math.min(4, inside)} fillOpacity={b.light && !on ? 0.45 : 1} fill={(b.light || quiet) && !on ? 'var(--ds-faint)' : 'var(--ds-ink)'} stroke="var(--ds-canvas)" strokeWidth="1.5" /> : null}
        {b.tone === 'open' ? <rect className="cal-bar" x={px(from + 1.5)} y={y + 1} width={px(Math.max(3, width - 3))} height={h - 2} rx={Math.min(4, inside)} fill="var(--ds-canvas)" stroke="var(--ds-ink)" strokeWidth="1.5" /> : null}
        {b.tone === 'no' ? (
          <>
            <rect className="cal-bar" x={px(from + 1)} y={y + 1} width={px(Math.max(3, width - 2))} height={h - 2} rx={Math.min(4, inside)} fill="none" stroke="var(--ds-faint)" strokeWidth="1" />
            <line x1={px(from + 3)} x2={px(from + width - 3)} y1={y + h / 2} y2={y + h / 2} stroke="var(--ds-faint)" strokeWidth="1" />
          </>
        ) : null}
      </g>
      {b.clash ? <line x1={px(x(b.clash[0]) + 1)} x2={px(Math.max(x(b.clash[0]) + 5, x(b.clash[1]) - 1))} y1={y - 1.5} y2={y - 1.5} stroke="var(--ds-warning)" strokeWidth="3" strokeLinecap="round" /> : null}
    </g>
  );
};

export const CalendarLine: React.FC<{
  bars: readonly Bar[];
  range: readonly [number, number];
  /** The minute it is, on the day itself. */
  minute?: number | null;
  free?: readonly { from: number; to: number }[];
  words(id: string): string;
  label: string;
  /** Rows of names over the bars. A week of lines has none. */
  names?: 0 | 1 | 2;
  /** The hours under it. */
  axis?: boolean;
  thin?: boolean;
  onPick?(id: string): void;
}> = ({ bars, range: [from, to], minute = null, free = [], words, label, names = 1, axis = true, thin, onPick }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const width = size.width || 640;
  const point = useLinkPointer();
  const x = (min: number): number => 2 + Math.max(0, Math.min(1, (min - from) / (to - from))) * (width - 4);
  const middle = (b: Bar): number => (x(b.from) + Math.max(x(b.from) + 4, x(b.to))) / 2;
  const rows = useMemo(() => rowsOf(bars, thin ? 2 : 3), [bars, thin]);
  const count = Math.max(1, ...[...rows.values()].map((r) => r + 1));
  const most = width < 420 ? 20 : 26;
  const labels = names ? bars.map((b) => ({ key: b.id, x: middle(b), w: labelWidth(short(b.title, most)) * 1.14 + 4, fresh: b.fresh })) : [];
  // The proposed plan keeps its name: a name that would push it out goes first.
  const crowds = (a: (typeof labels)[number]) => !a.fresh && labels.some((f) => f.fresh && Math.abs(a.x - f.x) < (a.w + f.w) / 2 + 8);
  const first = placeNames(labels, width, names || 1);
  const placed = new Map((labels.some((l, i) => l.fresh && first[i].lane === null) ? placeNames(labels.filter((l) => !crowds(l)), width, names || 1) : first).map((n) => [n.key, n]));
  const used = Math.max(0, ...[...placed.values()].map((n) => (n.lane === null ? 0 : n.lane + 1)));
  const described = useMemo(() => bars.map((b) => ({ id: b.id, words: words(b.id) })), [bars, words]);
  useDescribed(described);
  const at = (place: number): number => bars.reduce((best, b, i) => {
    const off = (c: Bar) => Math.max(0, x(c.from) - place, place - x(c.to));
    return off(b) < off(bars[best]) ? i : best;
  }, 0);
  const { bind, index } = useScrub({
    count: bars.length, width, padL: 0, padR: 0, label, indexAt: at, disabled: !bars.length,
    valueText: (i) => described[i]?.words ?? '',
    onChange: (s) => point?.(s.index === null ? null : bars[s.index]?.id ?? null)
  });
  // A plan that is only proposed stands in ink among the others, which step back.
  const fresh = bars.some((b) => b.fresh);
  const h = thin ? 10 : 14;
  const top = used * LANE + (names ? 6 : 4);
  const step = h + 4;
  const floor = top + count * step - 4;
  const height = floor + (axis ? 24 : 4);
  const hour = Math.ceil(46 / ((60 / (to - from)) * (width - 4)));
  const every = [1, 2, 3, 4, 6].find((n) => n >= hour) ?? 6;
  // The ends keep their place, and a label that would touch its neighbour is left out.
  const ticks = Array.from({ length: Math.floor((to - from) / 60) + 1 }, (_, i) => from + i * 60)
    .filter((t) => (t / 60) % every === 0)
    .map((t) => {
      const said = formatClock(t);
      const w = labelWidth(said) * 1.14;
      return { t, said, w, at: Math.max(w / 2, Math.min(width - w / 2, x(t))) };
    })
    .reduce<{ t: number; said: string; w: number; at: number }[]>((kept, tick) => {
      const last = kept[kept.length - 1];
      return last && tick.at - tick.w / 2 < last.at + last.w / 2 + 6 ? kept : [...kept, tick];
    }, []);
  const pick = onPick ? () => { if (index !== null && bars[index]) onPick(bars[index].id); } : undefined;
  return (
    <div
      ref={attach} dir="ltr" {...(bars.length ? bind : {})} onClick={pick}
      onKeyDown={(e) => { if (pick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(); } else bind.onKeyDown?.(e); }}
      className={cn('min-w-0 select-none', onPick && bars.length ? 'cursor-pointer' : 'cursor-default', RADIUS_CONTROL, FOCUS_RING, bars.length ? bind.className : null)}
    >
      <svg aria-hidden="true" width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block max-w-full overflow-visible">
        <line x1="0" x2={width} y1={top + h / 2} y2={top + h / 2} stroke="var(--ds-hairline)" strokeWidth="1" />
        {axis ? ticks.map((tick) => (
          <g key={tick.t}>
            <line x1={px(x(tick.t))} x2={px(x(tick.t))} y1={floor + 6} y2={floor + 9} stroke="var(--ds-faint)" strokeWidth="1" />
            <text x={px(tick.at)} y={floor + 21} textAnchor="middle" className="fill-[var(--ds-muted)] text-[12px] tabular-nums">{tick.said}</text>
          </g>
        )) : null}
        {free.map((f) => <rect key={f.from} className="cal-free" x={px(x(f.from) + 1)} y={top + 0.5} width={px(Math.max(2, x(f.to) - x(f.from) - 2))} height={h - 1} rx="4" fill="var(--ds-canvas)" stroke="var(--ds-muted)" strokeWidth="1" strokeDasharray="3 3" />)}
        {bars.map((b) => {
          const n = placed.get(b.id);
          return <Plan key={b.id} b={b} x={x} y={top + (rows.get(b.id) ?? 0) * step} h={h} past={minute !== null && b.to < minute && !b.fresh} quiet={fresh && !b.fresh} name={n && n.lane !== null ? { x: n.x, y: (used - n.lane) * LANE - 4, text: short(b.title, most) } : undefined} />;
        })}
        {minute !== null && minute >= from && minute <= to ? (
          <g className="cal-now" style={{ transform: `translateX(${px(x(minute))}px)` }}>
            <line x1="0" x2="0" y1={top - 4} y2={floor + 4} stroke="var(--ds-canvas)" strokeWidth="5" />
            <line x1="0" x2="0" y1={top - 4} y2={floor + 4} stroke="var(--ds-ink)" strokeWidth="2" strokeLinecap="round" />
            <circle cx="0" cy={top - 4} r={thin ? 3 : 4} fill="var(--ds-ink)" stroke="var(--ds-canvas)" strokeWidth="1.5" />
          </g>
        ) : null}
      </svg>
    </div>
  );
};
