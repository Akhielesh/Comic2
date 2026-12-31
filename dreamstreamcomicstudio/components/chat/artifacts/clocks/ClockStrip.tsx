// The same hours in every place, one ruler under the other: a straight line down is one moment, and each ruler has its own
// clock on it. Night, waking and working hours are three tones, and the stretch that suits everyone runs through all rows.
import React, { useMemo } from 'react';
import type { WorldClockZone } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { bandsOf, doingAt, HOUR, inPlace, shortLabel, STEP, thereAt, type Doing, type Span } from '../../../../shared/clocks/zones';
import { sunTimes } from '../../../../shared/weather/sky';
import { formatClock } from '../../../../shared/weather/units';
import { Icon, type IconName } from '../../../icons';
import { useMeasure } from '../kit';
import { px } from '../kit/scale';
import { SHADOW_SOFT, WIDGET_CAPTION, WIDGET_VALUE } from '../../studioDesign';
import { textWidth } from '../weather/HoursPlot';
import './clocks.css';

/** The three tones, from the same sky as the weather: night, day, and the working part of the day. */
export const DOING: Record<Doing, { fill: string; opacity: string; icon: IconName; words: string }> = {
  asleep: { fill: 'color-mix(in srgb, var(--ds-hue-1) 62%, #10142c)', opacity: 'opacity-[0.3] dark:opacity-[0.5]', icon: 'bed', words: 'asleep' },
  awake: { fill: 'var(--ds-hue-7)', opacity: 'opacity-[0.17] dark:opacity-[0.24]', icon: 'home', words: 'awake' },
  work: { fill: 'var(--ds-hue-7)', opacity: 'opacity-[0.5] dark:opacity-[0.62]', icon: 'briefcase', words: 'at work' }
};

/** From this width on the names stand beside the rulers. The same 35rem as in clocks.css. */
const BESIDE = 560;
export const STRIP_HEIGHT = 30;

export interface ClockStripProps {
  zones: readonly WorldClockZone[];
  /** The moment the rulers start, and how many hours they run. */
  from: number;
  hours: number;
  now: number;
  /** The moment being read. The clocks beside the rulers show it. */
  at: number | null;
  /** How long the meeting at that moment takes (ms). */
  length?: number;
  /** The stretches that suit everyone, drawn through all rows. */
  good: readonly Span[];
  hour12: boolean;
  /** What stands under a name: the difference, the day. */
  note?(z: WorldClockZone, i: number): string;
  /** The gestures of whoever owns the moment. */
  bind?: React.HTMLAttributes<HTMLElement>;
  dragging?: boolean;
  /** Show that the hand can be taken: a rail under the rulers with a knob on the hand. */
  handle?: boolean;
  onWidth?(plot: { left: number; width: number }): void;
}

const weekday = (day: string): string => new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' }).format(Date.parse(`${day}T12:00:00Z`));
/** The clock of a row, with the day where it is not the day of the first place. */
const clockWords = (stampDay: string, minutes: number, home: string, hour12: boolean): [string, string] => [stampDay === home ? '' : weekday(stampDay), formatClock(Math.floor(minutes / 60), minutes % 60, hour12)];

const Ruler: React.FC<{ z: WorldClockZone; from: number; hours: number; width: number; hour12: boolean; hand: number | null; own: boolean; good: readonly Span[] }> = ({ z, from, hours, width, hour12, hand, own, good }) => {
  const to = from + hours * HOUR;
  const X = (ms: number) => px(((ms - from) / (to - from)) * width);
  const bands = useMemo(() => bandsOf(z, from, to), [z, from, to]);
  const sun = useMemo(() => (z.coords ? sunTimes(from, to, z.coords.lat, z.coords.lng) : []), [z, from, to]);
  // The hours of this clock: every one, every third or every sixth, by the room there is, and the day at midnight.
  const marks = useMemo(() => {
    const each = width / hours;
    const every = [1, 2, 3, 6, 12].find((n) => n * each >= (hour12 ? 40 : 26)) ?? 12;
    const out: { x: number; w: number; text: string; day: boolean }[] = [];
    let after = -Infinity;
    for (let ms = from; ms < to; ms += STEP) {
      const { minutes, day } = thereAt(ms, z.tz);
      if (minutes % 60) continue;
      const h = minutes / 60;
      if (h % every) continue;
      const text = h === 0 ? weekday(day) : hour12 ? formatClock(h, 0, true) : String(h);
      const w = textWidth(text);
      const x = X(ms) + 4;
      if (x < after || x + w > width - 2) continue;
      after = x + w + 6;
      out.push({ x, w, text, day: h === 0 });
    }
    return out;
  }, [z, from, to, width, hours, hour12]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <svg aria-hidden="true" width={width} height={STRIP_HEIGHT} viewBox={`0 0 ${width} ${STRIP_HEIGHT}`} className="block max-w-full">
      <g>
        {bands.map((b) => (
          <rect key={b.from} data-doing={b.doing} x={X(b.from) + 0.5} width={Math.max(0.5, X(b.to) - X(b.from) - 1)} height={STRIP_HEIGHT} rx="4" fill={DOING[b.doing].fill} className={DOING[b.doing].opacity} />
        ))}
      </g>
      {sun.map((s) => <path key={s.at} d={`M${X(s.at) - 3.5} ${STRIP_HEIGHT}a3.5 3.5 0 0 1 7 0Z`} className="fill-[var(--ds-hue-3)]" opacity={s.up ? 1 : 0.6} />)}
      {marks.map((m) => (
        <g key={m.x}>
          <line x1={m.x - 4} x2={m.x - 4} y1={m.day ? 0 : STRIP_HEIGHT - 6} y2={STRIP_HEIGHT} stroke="var(--ds-ink)" strokeOpacity={m.day ? 0.5 : 0.28} shapeRendering="crispEdges" />
          <text x={m.x} y={19} className={cn('fill-[var(--ds-ink)] text-[12px] tabular-nums', m.day ? 'font-semibold' : 'opacity-80', hand !== null && hand > m.x - 3 && hand < m.x + m.w + 1 && 'opacity-0')}>{m.text}</text>
        </g>
      ))}
      {own && good.map((g) => {
        const [a, b] = [X(Math.max(from, g.from)), X(Math.min(to, g.to))];
        return b > a ? <path key={g.from} data-good="" d={`M${a} 1.25H${b}M${a} ${STRIP_HEIGHT - 1.25}H${b}`} stroke="var(--ds-ink)" strokeWidth="2.5" /> : null;
      })}
      {own && hand !== null ? <rect className="wc-hand" x="-1" width="2" height={STRIP_HEIGHT} fill="var(--ds-ink)" style={{ transform: `translateX(${Math.max(1, hand)}px)` }} /> : null}
    </svg>
  );
};

/** The name in a row: the place without its country, the full name on hover. */
const labelOf = (text: string): number => textWidth(shortLabel(text));

export const ClockStrip: React.FC<ClockStripProps> = ({ zones, from, hours, now, at, length = 0, good, hour12, note, bind, dragging = false, handle = false, onWidth }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const full = size.width || 640;
  const beside = full >= BESIDE;
  const home = zones[0] ? thereAt(at ?? now, zones[0].tz).day : '';
  // The names take the room the longest one needs, clock and all, and no more; in a narrow card they stand above the rulers.
  const names = useMemo(() => {
    const clock = textWidth(hour12 ? 'Wed 12:45 pm' : 'Wed 22:45') * 1.2;
    return Math.min(full * 0.36, Math.max(...zones.map((z, i) => 24 + Math.max(labelOf(z.label) * 1.24, note ? labelOf(note(z, i)) * 1.02 : 0) + 10 + clock)));
  }, [zones, full, hour12]); // eslint-disable-line react-hooks/exhaustive-deps
  const left = beside ? Math.round(names) + 16 : 0;
  const width = Math.max(120, full - left);
  const to = from + hours * HOUR;
  const X = (ms: number) => px(((ms - from) / (to - from)) * width);
  const moment = at ?? now;
  React.useLayoutEffect(() => onWidth?.({ left, width }), [left, width, onWidth]);
  const over = (ms: number) => ms >= from && ms <= to;
  return (
    <div ref={attach} dir="ltr" {...bind} data-clock-strip="" data-dragging={dragging || undefined} className={cn('relative min-w-0 select-none pt-1', handle ? 'pb-7' : 'pb-1', bind?.className)} style={{ ...bind?.style, ['--wc-names' as string]: `${left - 16}px` }}>
      <div aria-hidden="true" className={cn('pointer-events-none absolute top-0', handle ? 'bottom-6' : 'bottom-0')} style={{ left, width }}>
        {/* With the names above the rulers, the lines stay inside each ruler and off the words. */}
        {beside && good.map((g) => {
          const [a, b] = [Math.max(from, g.from), Math.min(to, g.to)];
          return b > a ? <div key={g.from} data-good="" className="absolute inset-y-0 rounded-[var(--ds-radius-sm)] border-y-[3px] border-[var(--ds-ink)] bg-ds-ink/[0.05]" style={{ left: X(a), width: X(b) - X(a) }} /> : null;
        })}
      </div>
      <ul className="m-0 grid list-none gap-2.5 p-0">
        {zones.map((z, i) => {
          const there = thereAt(moment, z.tz);
          const doing = DOING[doingAt(z, moment)];
          const [otherDay, clock] = clockWords(there.day, there.minutes, home, hour12);
          return (
            <li key={`${z.tz}-${i}`} className="wc-row relative m-0 min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <Icon name={doing.icon} size={16} title={doing.words} className="text-[var(--ds-muted)]" />
                <span className="min-w-0 flex-1">
                  <span title={z.label} className={cn('block truncate', WIDGET_VALUE)}>{shortLabel(z.label)}</span>
                  {note ? <span className={cn('block truncate', WIDGET_CAPTION)}>{note(z, i)}</span> : null}
                </span>
                <span className="flex shrink-0 items-baseline gap-1.5 self-start">
                  {otherDay ? <span className={WIDGET_CAPTION}>{otherDay}</span> : null}
                  <span className={WIDGET_VALUE}>{clock}</span>
                </span>
              </div>
              <Ruler z={z} from={from} hours={hours} width={width} hour12={hour12} hand={over(moment) ? X(moment) : null} own={!beside} good={good} />
            </li>
          );
        })}
      </ul>
      <div aria-hidden="true" className={cn('pointer-events-none absolute top-0', handle ? 'bottom-2.5' : 'bottom-0')} style={{ left, width }}>
        {handle ? <span className="absolute inset-x-0 -bottom-0.5 block h-1 rounded-full bg-[var(--ds-segment-track)]" /> : null}
        {beside && at !== null && over(now) ? <div className="absolute inset-y-0 w-px bg-ds-ink/40" style={{ left: X(now) }} /> : null}
        {beside && at !== null && length > 0 && over(at) ? <div data-meeting="" className="wc-hand absolute bottom-3.5 left-0 top-0 rounded-[var(--ds-radius-sm)] bg-ds-ink/15" style={{ transform: `translateX(${X(at)}px)`, width: X(Math.min(to, at + length)) - X(at) }} /> : null}
        {over(moment) ? (
          <div data-hand="" className={cn('wc-hand absolute inset-y-0 left-0 w-0.5 rounded-full', beside && 'bg-[var(--ds-ink)]')} style={{ transform: `translateX(${X(moment) - 1}px)` }}>
            {handle ? <span className={cn('absolute -bottom-2.5 -left-[9px] block size-5 rounded-full border-2 border-[var(--ds-ink)] bg-[var(--ds-surface)]', SHADOW_SOFT)} /> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
};

/** Everybody's clock at a moment, in one line: for a screen reader, a message, a calendar. */
export const everyClock = (zones: readonly WorldClockZone[], ms: number, hour12: boolean): string =>
  zones
    .map((z, i) => {
      const there = thereAt(ms, z.tz);
      const [h, m] = [Math.floor(there.minutes / 60), there.minutes % 60];
      const same = i === 0 || there.day === thereAt(ms, zones[0].tz).day;
      return `${formatClock(h, m, hour12)}${same ? '' : ` ${new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' }).format(Date.parse(`${there.day}T12:00:00Z`))}`} ${inPlace(z.label)}`;
    })
    .join(', ');
