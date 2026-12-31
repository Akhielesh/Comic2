// The way to the day: a line from today to the end of the trip on one scale of days. The things to do sit on it on the day
// they are due, the days the forecast reaches are marked above it, and the trip is the solid end of the line.
import React, { useMemo } from 'react';
import type { WeatherDaily } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { addDays, daysBetween, dueWords, type Todo, type TripDays } from '../../../../shared/clocks/trip';
import { listed } from '../../../../shared/clocks/zones';
import { Icon, iconForWeather } from '../../../icons';
import { useLinked, useLinkPointer, useMeasure } from '../kit';
import { px } from '../kit/scale';
import { useDescribed } from '../kit/link';
import { useScrub } from '../kit/useScrub';
import { FOCUS_RING, RADIUS_CONTROL, WIDGET_CAPTION } from '../../studioDesign';
import { textWidth } from '../weather/HoursPlot';
import type { Reader } from '../weather/model';
import './countdown.css';

export interface TripTrailProps {
  trip: TripDays;
  today: string;
  todos: readonly Todo[];
  /** The forecast days inside the trip. */
  sky: readonly (Partial<WeatherDaily> & { date: string })[];
  place: string;
  reader: Reader;
}

/** Where the line stands from the top: lower when the sky is drawn above it. */
const LINE = { sky: 34, bare: 12 } as const;
const UNDER = 30;
const monthDay = (day: string, withMonth = true): string => new Intl.DateTimeFormat(undefined, { day: 'numeric', ...(withMonth ? { month: 'short' } : {}), timeZone: 'UTC' }).format(Date.parse(`${day}T12:00:00Z`));

/** What one day of the way says. */
const wordsOf = (day: string, { trip, today, todos, sky, place, reader }: TripTrailProps): string => {
  const due = todos.filter((t) => t.by === day || (t.by && t.by < today && day === today && !t.done));
  const forecast = sky.find((d) => d.date === day);
  const name = reader.day(day, today);
  const at = day === today ? 'Today' : `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
  const facts = [
    due.length ? listed(due.map((t) => `${t.text.replace(/[.\s]+$/, '')}${t.done ? ', done' : t.by && t.by < today ? `, ${dueWords(t.by, today, reader)}` : ''}`)) : '',
    day >= trip.start && trip.hasEnd ? `day ${daysBetween(trip.start, day) + 1} of ${trip.length} in ${place}` : day === trip.start ? `${place} starts` : due.length ? '' : `${daysBetween(day, trip.start)} day${daysBetween(day, trip.start) === 1 ? '' : 's'} before ${place}`,
    forecast?.maxC !== undefined ? `${forecast.description ? `${forecast.description.toLowerCase()}, ` : ''}up to ${reader.temp(forecast.maxC)}` : ''
  ].filter(Boolean);
  return `${at}: ${facts.join('. ')}`;
};

const Dot: React.FC<{ t: Todo; x: number; y: number; late: boolean }> = ({ t, x, y, late }) => {
  const { on } = useLinked(t.key);
  return (
    <g className="tc-dot" style={{ transform: `translateX(${px(x)}px)` }} data-due={t.done ? 'done' : late ? 'late' : 'open'}>
      <circle cy={y} r={on ? 7.5 : 5.5} className={cn('tc-mark', t.done ? 'fill-[var(--ds-ink)]' : 'fill-[var(--ds-surface)]')} stroke={late && !t.done ? 'var(--ds-danger-mark)' : 'var(--ds-ink)'} strokeWidth="2" />
      {t.done ? <path d={`M-2.4 ${y + 0.2}l1.7 1.8 3.1-3.6`} fill="none" stroke="var(--ds-surface)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /> : null}
    </g>
  );
};

export const TripTrail: React.FC<TripTrailProps> = (props) => {
  const { trip, today, todos, sky, place, reader } = props;
  const [attach, size] = useMeasure<HTMLDivElement>();
  const width = size.width || 640;
  const point = useLinkPointer();
  const first = trip.phase === 'before' ? today : trip.start;
  const count = daysBetween(first, trip.end) + 1;
  // Every day is as wide as the next. A short trip far away still gets a visible end: then the days before it share the rest.
  const { x, tripX } = useMemo(() => {
    const before = daysBetween(first, trip.start);
    const least = Math.min(width * 0.4, 44);
    const even = width / count;
    const tripWidth = before === 0 ? width : Math.max(least, even * trip.length);
    const start = width - tripWidth;
    return { tripX: start, x: (day: string) => { const n = daysBetween(first, day); return n < before ? (n / before) * start : start + ((n - before) / trip.length) * tripWidth; } };
  }, [width, count, first, trip.start, trip.length]);
  const dayAt = (i: number) => addDays(first, i);
  const describe = useMemo(() => Array.from({ length: Math.min(count, 800) }, (_, i) => ({ id: `day:${i}`, words: wordsOf(dayAt(i), props) })), [count, first, today, todos, sky, place, reader]); // eslint-disable-line react-hooks/exhaustive-deps
  useDescribed(describe);
  const { index, bind } = useScrub({
    count,
    width,
    padL: 0,
    padR: 0,
    mode: 'band',
    label: `The days until ${place}`,
    // Snap to a day with something on it when one is near: a fingertip is wider than a day.
    indexAt: (at) => {
      let best = 0;
      let gap = Infinity;
      for (let i = 0; i < count; i += 1) {
        const day = dayAt(i);
        const d = Math.abs(x(day) - at) - (todos.some((t) => t.by === day) || day === trip.start ? 10 : 0);
        if (d < gap) [best, gap] = [i, d];
      }
      return best;
    },
    valueText: (i) => describe[i]?.words ?? '',
    onChange: (s) => point?.(s.index === null ? null : `day:${s.index}`)
  });

  // Dates under the line: the start and the end always, then as many weeks or months between as fit.
  const labels = useMemo(() => {
    const out: { x: number; w: number; text: string; strong?: boolean }[] = [];
    const put = (at: number, text: string, strong = false) => {
      const w = textWidth(text) * (strong ? 1.08 : 1);
      const left = Math.max(0, Math.min(width - w, at));
      if (out.some((o) => left < o.x + o.w + 12 && left + w + 12 > o.x)) return;
      out.push({ x: left, w, text, strong });
    };
    if (trip.phase === 'before') {
      put(tripX, monthDay(trip.start), true);
      put(0, 'Today');
      if (trip.hasEnd && trip.end !== trip.start) put(width - textWidth(monthDay(trip.end)), monthDay(trip.end));
      const weekly = trip.away <= 42;
      for (let i = 1; i < trip.away; i += 1) {
        const day = addDays(today, i);
        if (weekly ? new Date(`${day}T12:00:00Z`).getUTCDay() === 1 : day.endsWith('-01')) put(x(day), weekly ? monthDay(day) : new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' }).format(Date.parse(`${day}T12:00:00Z`)));
      }
    } else {
      put(x(today), 'Today', true);
      put(0, monthDay(trip.start));
      put(width - textWidth(monthDay(trip.end)), monthDay(trip.end));
    }
    return out;
  }, [trip, today, width, tripX, x]);
  const icons = sky.filter((d, i) => {
    const each = width / count;
    return i % Math.max(1, Math.ceil(24 / each)) === 0 && (d.code !== undefined || d.description);
  });
  const line = icons.length ? LINE.sky : LINE.bare;
  const height = line + UNDER;
  const dayWidth = (width - tripX) / trip.length;
  const mark = index === null ? null : dayAt(index);
  return (
    <div ref={attach} dir="ltr" {...bind} data-trip-trail="" className={cn('min-w-0 cursor-default', RADIUS_CONTROL, FOCUS_RING, bind.className)}>
      <svg aria-hidden="true" width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block max-w-full overflow-visible">
        {trip.phase === 'before' ? <line x1="0" x2={px(tripX)} y1={line} y2={line} stroke="var(--ds-ink)" strokeWidth="2" strokeDasharray="1 6" strokeLinecap="round" className="tc-way" /> : null}
        <rect x={px(tripX)} y={line - 5} width={px(width - tripX)} height="10" rx="5" fill="var(--ds-hue-7)" className="opacity-[0.45] dark:opacity-[0.6]" />
        {trip.phase === 'during' ? <rect x="0" y={line - 5} width={px(Math.max(10, x(today) + dayWidth / 2))} height="10" rx="5" className="fill-[var(--ds-ink)]" /> : null}
        {trip.phase === 'before' ? <circle cx="4" cy={line} r="4" className="fill-[var(--ds-ink)]" /> : null}
        {mark ? <line x1={px(x(mark))} x2={px(x(mark))} y1={line - 14} y2={line + 12} stroke="var(--ds-ink)" strokeWidth="1.5" className="tc-hand" /> : null}
        {todos.filter((t) => t.by && t.by <= trip.end).map((t) => <Dot key={t.key} t={t} y={line} late={t.by! < today} x={Math.max(6, Math.min(width - 7, x(t.by! < first ? first : t.by!)))} />)}
        {labels.map((l) => <text key={`${l.text}${l.x}`} x={px(l.x)} y={height - 4} className={cn('text-[12px] tabular-nums', l.strong ? 'fill-[var(--ds-ink)] font-semibold' : 'fill-[var(--ds-muted)]')}>{l.text}</text>)}
        {icons.map((d) => (
          <g key={d.date} transform={`translate(${px(Math.max(0, Math.min(width - 18, x(d.date) + dayWidth / 2 - 9)))} 3)`}>
            <Icon name={iconForWeather(d.code ?? d.description ?? '')} size={18} />
          </g>
        ))}
      </svg>
      <span className={cn('sr-only', WIDGET_CAPTION)}>{`From today to ${reader.day(trip.end, today)}`}</span>
    </div>
  );
};
