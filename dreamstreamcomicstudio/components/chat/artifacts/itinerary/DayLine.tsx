// A day out on one line of time. A visit is a bar as long as it lasts, faint where only the time to leave is known; the
// way to it is the dotted line before it; the hours a place is open stand under the bar of the stop that is pointed at,
// so a visit that sticks out of them is seen. Rain stands along the bottom when the forecast has the hours, and the
// line moves over the day as it goes.
import React, { useMemo } from 'react';
import type { ItineraryStop } from '../../../../apiTypes';
import type { Slot } from '../../../../shared/trip/dayLine';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL } from '../../studioDesign';
import { formatClock } from '../../trip/format';
import { placeNames } from '../departures/model';
import { useLinked, useLinkPointer, useMeasure } from '../kit';
import { useDescribed } from '../kit/link';
import { labelWidth, px } from '../kit/scale';
import { useScrub } from '../kit/useScrub';
import { rangeOf } from './model';
import './itinerary.css';

const LANE = 17;
const BAR = 14;
const QUIET = 'fill-[var(--ds-muted)] text-[12px] tabular-nums';
const short = (name: string): string => {
  const first = name.split(/[,(]/)[0].trim();
  return first.length > 26 ? `${first.slice(0, 25).trimEnd()}…` : first;
};
export const stopId = (i: number): string => `stop:${i}`;

const Stop: React.FC<{ s: ItineraryStop; slot: Slot; x(min: number): number; y: number; way: number; past: boolean; name: { x: number; lane: number | null }; lanes: number; end: number }> = ({ s, slot, x, y, way, past, name, lanes, end }) => {
  const { on, dim } = useLinked(stopId(slot.i));
  // Late for a fixed time: the bar starts when they get there, and the mark above it still starts at its time.
  const due = x(slot.at!);
  const from = x(slot.there ?? slot.at!);
  const known = slot.until !== null;
  const to = Math.max(from + 4, x(Math.min(slot.until ?? slot.leave ?? slot.at! + 20, end)));
  const wrong = slot.clashes.length > 0;
  return (
    <g className="it-stop" opacity={dim ? 0.45 : 1}>
      {name.lane !== null ? <text x={px(name.x)} y={(lanes - name.lane) * LANE - 5} textAnchor="middle" className={cn('text-[12px]', on || !past ? 'fill-[var(--ds-ink)]' : 'fill-[var(--ds-muted)]', on && 'font-semibold')}>{short(s.name)}</text> : null}
      <g opacity={past && !on ? 0.5 : 1}>
      {way ? <line x1={px(x((slot.there ?? slot.at!) - way))} x2={px(from - 1)} y1={y + BAR / 2} y2={y + BAR / 2} stroke="var(--ds-ink)" strokeWidth="2" strokeDasharray="0.5 4.5" strokeLinecap="round" /> : null}
      {on ? (slot.open?.spans ?? []).map((o) => <rect key={o.from} className="it-open" x={px(x(o.from))} y={y + BAR + 4} width={px(Math.max(0, x(o.to) - x(o.from)))} height="3" rx="1.5" fill="var(--ds-muted)" />) : null}
      <rect x={px(from)} y={y} width={px(to - from)} height={BAR} rx="4" fill={known ? 'var(--ds-ink)' : 'var(--ds-faint)'} fillOpacity={known ? 1 : 0.45} stroke="var(--ds-canvas)" strokeWidth="1.5" className="it-bar" />
      {known ? null : <rect x={px(from)} y={y} width="5" height={BAR} rx="2.5" fill="var(--ds-ink)" />}
      {wrong ? <path d={`M${px(due + 1)} ${y - 3.5}H${px(Math.max(due + 8, to - 1))}`} stroke="var(--ds-warning)" strokeWidth="3" strokeLinecap="round" /> : null}
      </g>
    </g>
  );
};

export const DayLine: React.FC<{
  stops: readonly ItineraryStop[];
  slots: readonly Slot[];
  /** The minute of the day it is there, on the day itself. */
  minute: number | null;
  rain?: readonly { from: number; chance: number }[];
  words(i: number): string;
  lanes?: 1 | 2;
  onRead?(i: number | null): void;
}> = ({ stops, slots, minute, rain = [], words, lanes = 1, onRead }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const width = size.width || 640;
  const point = useLinkPointer();
  const [from, to] = rangeOf(slots, minute);
  const x = (min: number): number => 2 + Math.max(0, Math.min(1, (min - from) / (to - from))) * (width - 4);
  const timed = slots.filter((s) => s.at !== null);
  const middle = (s: Slot): number => (x(s.at!) + Math.max(x(s.at!) + 4, x(Math.min(s.until ?? s.leave ?? s.at! + 20, to)))) / 2;
  const names = placeNames(timed.map((s) => ({ key: stopId(s.i), x: middle(s), w: labelWidth(short(stops[s.i].name)) * 1.14 + 2 })), width, lanes);
  const described = useMemo(() => timed.map((s) => ({ id: stopId(s.i), words: words(s.i) })), [slots, words]); // eslint-disable-line react-hooks/exhaustive-deps
  useDescribed(described);
  const { bind } = useScrub({
    count: timed.length, width, padL: 0, padR: 0, label: 'The day, stop by stop',
    indexAt: (at) => timed.reduce((best, s, i) => (Math.abs(middle(s) - at) < Math.abs(middle(timed[best]) - at) ? i : best), 0),
    valueText: (i) => described[i]?.words ?? '',
    onChange: (s) => {
      const stop = s.index === null ? null : timed[s.index]?.i ?? null;
      point?.(stop === null ? null : stopId(stop));
      onRead?.(stop);
    }
  });
  if (!timed.length) return null;
  const y = lanes * LANE + 6;
  const axis = y + BAR + 10;
  const wet = rain.filter((r) => r.from >= from && r.from < to);
  const rainTop = axis + 20;
  const height = wet.length ? rainTop + 20 : axis + 18;
  const hour = Math.ceil(46 / ((60 / (to - from)) * (width - 4)));
  const every = [1, 2, 3, 4, 6].find((n) => n >= hour) ?? 6;
  const ticks = Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60).filter((t) => (t / 60) % every === 0);
  return (
    <div ref={attach} dir="ltr" {...bind} className={cn('min-w-0 cursor-default select-none', RADIUS_CONTROL, FOCUS_RING, bind.className)}>
      <svg aria-hidden="true" width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block max-w-full overflow-visible">
        <line x1="0" x2={width} y1={y + BAR / 2} y2={y + BAR / 2} stroke="var(--ds-hairline)" strokeWidth="1" />
        {ticks.map((t) => {
          const words = formatClock(t);
          const w = labelWidth(words) * 1.14;
          return (
            <g key={t}>
              <line x1={px(x(t))} x2={px(x(t))} y1={axis - 3} y2={axis + 1} stroke="var(--ds-faint)" strokeWidth="1" />
              <text x={px(Math.max(w / 2, Math.min(width - w / 2, x(t))))} y={axis + 14} textAnchor="middle" className={QUIET}>{words}</text>
            </g>
          );
        })}
        {wet.map((r) => (
          <rect key={r.from} x={px(x(r.from) + 1)} width={px(Math.max(1, x(r.from + 60) - x(r.from) - 2))} y={px(rainTop + 18 - Math.max(1.5, (r.chance / 100) * 18))} height={px(Math.max(1.5, (r.chance / 100) * 18))} rx="1.5" fill="var(--ds-muted)" fillOpacity={r.chance >= 50 ? 0.85 : 0.35} />
        ))}
        {timed.map((s, i) => <Stop key={s.i} s={stops[s.i]} slot={s} x={x} y={y} way={stops[s.i].way?.minutes ?? 0} past={minute !== null && (s.until ?? s.leave ?? s.at!) < minute} name={{ x: names[i].x, lane: names[i].lane }} lanes={lanes} end={to} />)}
        {minute !== null && minute >= from && minute <= to ? (
          <g className="it-now" style={{ transform: `translateX(${px(x(minute))}px)` }}>
            <line x1="0" x2="0" y1={y - 5} y2={axis} stroke="var(--ds-canvas)" strokeWidth="5" />
            <line x1="0" x2="0" y1={y - 5} y2={axis} stroke="var(--ds-ink)" strokeWidth="2" strokeLinecap="round" />
            <circle cx="0" cy={y - 6} r="4" fill="var(--ds-ink)" stroke="var(--ds-canvas)" strokeWidth="1.5" />
          </g>
        ) : null}
      </svg>
    </div>
  );
};
