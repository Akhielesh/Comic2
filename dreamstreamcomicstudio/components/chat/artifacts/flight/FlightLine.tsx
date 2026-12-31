// The way of a flight as one line, long as the flight is: a hollow mark is the plan, a full one what happened or is
// expected, and what a delay adds is drawn between the two. The plane stands where it is now. The dark stretch is the part
// with night outside.
import React, { useMemo } from 'react';
import { cn } from '../../../../lib/utils';
import { Icon } from '../../../icons';
import { useLinkPointer, useMeasure } from '../kit';
import { labelWidth, px } from '../kit/scale';
import { useDescribed } from '../kit/link';
import { useScrub } from '../kit/useScrub';
import { DOING } from '../clocks/ClockStrip';
import { clockText } from '../liveWords';
import { FOCUS_RING, RADIUS_CONTROL } from '../../studioDesign';
import { MINUTE, cityOf, daysOn, expectedClock, plannedClock, spanWords, type End } from './model';
import './flight.css';

const STOPS = 48;
const INK = 'fill-[var(--ds-ink)] text-[13px] font-semibold tabular-nums';
const QUIET = 'fill-[var(--ds-muted)] text-[12px] font-normal tabular-nums';
const NIGHT = DOING.asleep;

/** Where everything stands, in pixels. Without times, only the way itself. */
export const placeWay = (dep: End, arr: End, width: number): { start: number; end: number; planStart: number | null; planEnd: number | null } => {
  const L = 6;
  const R = width - 6;
  if (dep.expected === null || arr.expected === null || arr.expected <= dep.expected) return { start: L, end: R, planStart: null, planEnd: null };
  const from = Math.min(dep.expected, dep.planned ?? dep.expected);
  const to = Math.max(arr.expected, arr.planned ?? arr.expected);
  const x = (at: number) => L + ((at - from) / (to - from)) * (R - L);
  const plan = (e: End) => (e.planned === null || Math.abs(e.planned - e.expected!) < MINUTE ? null : x(e.planned));
  return { start: x(dep.expected), end: x(arr.expected), planStart: plan(dep), planEnd: plan(arr) };
};

const Tail: React.FC<{ from: number; to: number; y: number }> = ({ from, to, y }) => {
  const late = to > from;
  const colour = late ? 'var(--ds-warning)' : 'var(--ds-hairline)';
  const room = Math.abs(to - from) > 9;
  return (
    <g data-tail={late ? 'late' : 'early'}>
      <line x1={px(from + (room ? (late ? 3 : -3) : 0))} x2={px(to)} y1={y} y2={y} stroke={colour} strokeWidth="2.5" className="fl-tail" />
      {room ? <circle cx={px(from)} cy={y} r="3" fill="var(--ds-canvas)" stroke={late ? 'var(--ds-warning)' : 'var(--ds-muted)'} strokeWidth="2" /> : null}
    </g>
  );
};

export interface FlightLineProps {
  dep: End;
  arr: End;
  /** 0 to 1; null when nobody knows where it is. */
  share: number | null;
  cancelled?: boolean;
  dark?: readonly { from: number; to: number }[] | null;
  /** Words over the plane. */
  over?: string;
  /** Point along the way to read the clocks there. */
  read?: boolean;
}

export const FlightLine: React.FC<FlightLineProps> = ({ dep, arr, share, cancelled, dark, over, read }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const width = size.width || 640;
  const point = useLinkPointer();
  const at = placeWay(dep, arr, width);
  const way = at.end - at.start;
  const timed = dep.expected !== null && arr.expected !== null && arr.expected > dep.expected;
  const stops = useMemo(() => {
    if (!read || !timed) return [];
    const long = arr.expected! - dep.expected!;
    return Array.from({ length: STOPS + 1 }, (_, i) => {
      const ms = dep.expected! + (i / STOPS) * long;
      const iso = new Date(ms).toISOString();
      const night = dark?.some((s) => i / STOPS >= s.from - 0.001 && i / STOPS <= s.to + 0.001);
      const when = i === 0 ? 'Take-off' : i === STOPS ? 'Landing' : `${spanWords(ms - dep.expected!)} into the flight`;
      return { id: `way-${i}`, words: `${when}: ${clockText(iso, dep.p.tz)} in ${cityOf(dep.p)}, ${clockText(iso, arr.p.tz)} in ${cityOf(arr.p)}${dark ? `, ${night ? 'dark' : 'light'} outside` : ''}` };
    });
  }, [read, timed, dep.expected, arr.expected, dark]); // eslint-disable-line react-hooks/exhaustive-deps
  useDescribed(stops);
  const { index, bind } = useScrub({
    count: stops.length,
    width,
    padL: 0,
    padR: 0,
    label: `The way from ${cityOf(dep.p)} to ${cityOf(arr.p)}`,
    indexAt: (x) => Math.max(0, Math.min(STOPS, Math.round(((x - at.start) / Math.max(1, way)) * STOPS))),
    valueText: (i) => stops[i]?.words ?? '',
    onChange: (s) => point?.(s.index === null ? null : (stops[s.index]?.id ?? null))
  });

  const top = over ? 22 : 8;
  const y = top + 10;
  const height = y + 27;
  const plane = share === null || cancelled ? null : at.start + share * way;
  const next = daysOn(dep, arr);
  const ends = [`${dep.p.code} ${expectedClock(dep)}`.trim(), `${arr.p.code} ${expectedClock(arr)}`.trim()];
  const plans = [dep, arr].map((e) => (e.late ? `planned ${plannedClock(e)}` : ''));
  const wide = (s: string) => labelWidth(s) * 1.25;
  // The plan stands beside the time when there is room for both ends.
  const showPlans = width - wide(ends.join('')) - wide(plans.join('')) > 60;
  const overAt = plane === null ? null : Math.max(wide(over ?? '') / 2, Math.min(width - wide(over ?? '') / 2, plane));
  const said = `${ends[0]}${plans[0] ? `, ${plans[0]}` : ''}. ${ends[1]}${plans[1] ? `, ${plans[1]}` : ''}${next ? `, ${next === 1 ? 'the next day' : `${next} days later`}` : ''}. ${share === null ? '' : share === 0 ? 'Not on its way yet.' : share === 1 ? 'Landed.' : `${Math.round(share * 100)} percent of the way.`}`;
  return (
    <div ref={attach} dir="ltr" data-flight-line="" {...(stops.length ? bind : { role: 'img', 'aria-label': said })} className={cn('relative min-w-0 select-none', RADIUS_CONTROL, FOCUS_RING, stops.length ? cn('cursor-default', bind.className) : '')}>
      <svg aria-hidden="true" width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block max-w-full overflow-visible">
        {dark?.map((s) => <rect key={s.from} x={px(at.start + s.from * way)} y={y - 9} width={px((s.to - s.from) * way)} height="18" rx="3" fill={NIGHT.fill} className={NIGHT.opacity} />)}
        <line x1={px(at.start)} x2={px(at.end)} y1={y} y2={y} stroke={cancelled ? 'var(--ds-danger-mark)' : 'var(--ds-faint)'} strokeWidth="2" strokeDasharray="1 6" strokeLinecap="round" />
        {plane !== null && plane > at.start ? <line x1={px(at.start)} x2={px(plane)} y1={y} y2={y} stroke="var(--ds-ink)" strokeWidth="2.5" strokeLinecap="round" className="fl-way" /> : null}
        {at.planStart !== null ? <Tail from={at.planStart} to={at.start} y={y} /> : null}
        {at.planEnd !== null ? <Tail from={at.planEnd} to={at.end} y={y} /> : null}
        {[at.start, at.end].map((x, i) => <circle key={i} cx={px(x)} cy={y} r="5" fill={(i ? arr.done || share === 1 : dep.done || Boolean(share)) ? 'var(--ds-ink)' : 'var(--ds-canvas)'} stroke="var(--ds-ink)" strokeWidth="2" />)}
        {index !== null ? <line x1={px(at.start + (index / STOPS) * way)} x2={px(at.start + (index / STOPS) * way)} y1={y - 11} y2={y + 11} stroke="var(--ds-ink)" strokeWidth="1.5" /> : null}
        {over && overAt !== null ? <text x={px(overAt)} y="12" textAnchor="middle" className={QUIET}>{over}</text> : null}
        <text x="0" y={height - 3} className={cn(INK, cancelled && 'line-through')}>
          {ends[0]}
          {showPlans && plans[0] ? <tspan dx="6" className={QUIET}>{plans[0]}</tspan> : null}
        </text>
        <text x={width} y={height - 3} textAnchor="end" className={cn(INK, cancelled && 'line-through')}>
          {showPlans && plans[1] ? <tspan className={QUIET}>{plans[1]}</tspan> : null}
          <tspan dx={showPlans && plans[1] ? 6 : 0}>{ends[1]}</tspan>
          {next > 0 ? <tspan dx="3" className={QUIET}>{`+${next}`}</tspan> : null}
        </text>
      </svg>
      {plane !== null ? (
        <span aria-hidden="true" className="fl-plane" style={{ transform: `translate(${px(Math.max(11, Math.min(width - 11, plane)) - 11)}px, ${y - 11}px)` }}>
          <Icon name="plane" size={18} />
        </span>
      ) : null}
    </div>
  );
};
