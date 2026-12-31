import React, { useMemo } from 'react';
import type { RocketLaunch } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL, STATUS_DOT, WIDGET_CAPTION } from '../studioDesign';
import { useMeasure, useScrub } from './kit';
import { useDescribed, useLinked, useLinkPointer } from './kit/link';

// Every launch of the card on one line of time, drawn as wide as its time is unsure: a dot where the minute is known, a
// day's width where only the day is, a month's where only the month is. Near things have more room than far ones, so
// this week and next spring fit on one line; the words under it say where one is.

const DAY = 86_400_000;
const MARKS: readonly [number, string][] = [[1, 'a day'], [7, 'a week'], [30, 'a month'], [90, '3 months'], [365, 'a year']];

/** From when to when a launch can be, as far as it is known. */
export const launchReach = (l: RocketLaunch): [number, number] => {
  const at = Date.parse(l.at);
  if (l.known === 'minute' || l.known === 'hour') return [at, l.windowEnd ? Math.max(at, Date.parse(l.windowEnd)) : at];
  const d = new Date(at);
  if (l.known === 'day') return [Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()), Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)];
  if (l.known === 'month') return [Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)];
  if (l.span?.startsWith('in the week')) return [at, at + 7 * DAY];
  if (!l.span && !l.until) return [Date.UTC(d.getUTCFullYear(), 0, 1), Date.UTC(d.getUTCFullYear() + 1, 0, 1)];
  return [at, l.until ? Date.parse(l.until) + DAY : Math.max(at + 30 * DAY, Date.UTC(d.getUTCFullYear() + 1, 0, 1))];
};
const squeeze = (days: number): number => Math.log1p(Math.max(0, days) / 0.75);

export interface RailMark {
  launch: RocketLaunch;
  /** 0 to 1 along the line. */
  from: number;
  to: number;
  lane: number;
}
/** Where each one goes, and the words of the scale. `past` counts days back instead of ahead. */
export const railOf = (launches: readonly RocketLaunch[], now: number, past: boolean, width: number): { marks: RailMark[]; ticks: { at: number; word: string }[]; lanes: number } => {
  const reach = launches.map((l) => launchReach(l).map((t) => ((past ? now - t : t - now) / DAY)).sort((a, b) => a - b) as [number, number]);
  const most = Math.max(1.5, ...reach.map(([, b]) => b));
  const at = (days: number) => squeeze(days) / squeeze(most);
  const ends: number[] = [];
  const marks = reach
    .map(([a, b], i) => ({ launch: launches[i], from: at(a), to: at(b) }))
    .sort((a, b) => a.from - b.from)
    .map((m) => {
      const [l, r] = [m.from * width - 6, m.to * width + 6];
      let lane = ends.findIndex((e) => e <= l);
      if (lane < 0) lane = Math.min(ends.length, 3);
      ends[lane] = Math.max(ends[lane] ?? 0, r);
      return { ...m, lane };
    });
  const ticks: { at: number; word: string }[] = [];
  for (const [d, word] of MARKS) {
    const x = at(d);
    if (d < most && x * width > 44 && x * width < width - 26 && (!ticks.length || (x - ticks[ticks.length - 1].at) * width > 62)) ticks.push({ at: x, word });
  }
  return { marks, ticks, lanes: Math.max(1, ends.length) };
};

const FILL: Partial<Record<RocketLaunch['state'], string>> = { success: STATUS_DOT.healthy, partial: STATUS_DOT.attention, failure: STATUS_DOT.error, hold: STATUS_DOT.attention, flying: STATUS_DOT.active, go: 'bg-[var(--ds-ink)]' };
const LANE = 14;

const Mark: React.FC<{ mark: RailMark; past: boolean; on: boolean }> = ({ mark, past, on }) => {
  const link = useLinked(mark.launch.id);
  const { known, state } = mark.launch;
  const exact = known === 'minute' || known === 'hour';
  const lit = on || link.on;
  return (
    <span
      aria-hidden="true"
      data-launch-mark={exact ? 'dot' : 'stretch'}
      className={cn(
        'absolute h-2 rounded-full transition-[opacity,transform] duration-[var(--ds-motion-fast)] motion-reduce:transition-none',
        FILL[state] ?? 'border-[1.5px] border-[var(--ds-ink)] bg-[var(--ds-surface)]',
        !exact && 'opacity-45',
        exact && 'min-w-2',
        lit && (exact ? 'scale-150' : 'scale-y-150 opacity-100')
      )}
      style={{ [past ? 'right' : 'left']: exact ? `calc(${mark.from * 100}% - 4px)` : `${mark.from * 100}%`, width: `${Math.max(0, mark.to - mark.from) * 100}%`, minWidth: 8, top: mark.lane * LANE + 3 }}
    />
  );
};

export const LaunchRail: React.FC<{ launches: readonly RocketLaunch[]; now: number; past: boolean; picked?: string; onPick?: (id: string) => void; words: (l: RocketLaunch) => string }> = ({ launches, now, past, picked, onPick, words }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const point = useLinkPointer();
  const minute = Math.floor(now / 60_000) * 60_000;
  const { marks, ticks, lanes } = useMemo(() => railOf(launches, minute, past, size.width || 320), [launches, minute, past, size.width]);
  const said = useMemo(() => marks.map((m) => ({ id: m.launch.id, words: words(m.launch) })), [marks, words]);
  useDescribed(said);
  const away = (m: RailMark, x: number, y: number): number => {
    const at = (past ? 1 - x / Math.max(1, size.width) : x / Math.max(1, size.width));
    return (at < m.from ? m.from - at : at > m.to ? at - m.to : 0) * size.width + Math.abs(m.lane * LANE + 7 - y) * 0.6;
  };
  const { index, bind } = useScrub({
    count: marks.length,
    width: size.width,
    padL: 0,
    padR: 0,
    indexAt: (x, y) => marks.reduce((best, m, i) => (away(m, x, y) < away(marks[best], x, y) ? i : best), 0),
    label: past ? 'Launches flown, on a line of time' : 'Launches ahead, on a line of time',
    valueText: (i) => said[i]?.words ?? '',
    onChange: (s) => point?.(s.index === null ? null : marks[s.index].launch.id)
  });
  return (
    <div dir="ltr" className="min-w-0">
      <div {...bind} ref={attach} onClick={() => index !== null && onPick?.(marks[index].launch.id)} className={cn('relative select-none', onPick ? 'cursor-pointer' : 'cursor-default', RADIUS_CONTROL, FOCUS_RING, 'focus-visible:outline-offset-4')} style={{ height: lanes * LANE + 6 }}>
        {[{ at: 0, word: '' }, ...ticks].map((t) => <span key={t.at} aria-hidden="true" className="absolute bottom-0 top-0 w-px bg-[var(--ds-hairline)]" style={{ [past ? 'right' : 'left']: `${t.at * 100}%` }} />)}
        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-px bg-[var(--ds-hairline)]" />
        {marks.map((m) => <Mark key={m.launch.id} mark={m} past={past} on={m.launch.id === picked} />)}
      </div>
      <div aria-hidden="true" className={cn('relative h-5 pt-0.5', WIDGET_CAPTION)}>
        <span className="absolute" style={{ [past ? 'right' : 'left']: 0 }}>now</span>
        {ticks.map((t) => <span key={t.at} className={cn('absolute', past ? 'translate-x-1/2' : '-translate-x-1/2')} style={{ [past ? 'right' : 'left']: `${t.at * 100}%` }}>{`${t.word}${past ? ' ago' : ''}`.replace(/ /g, '\u00a0')}</span>)}
      </div>
    </div>
  );
};
