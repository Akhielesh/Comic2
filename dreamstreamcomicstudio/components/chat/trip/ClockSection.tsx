// The time at home and at every stop, right now, and what that difference is on the dates of the trip: clocks change on
// different days in different countries, so "6 hours ahead" is worked out for the chosen days, not for today. Under it,
// both days laid over each other, so a person can see when it is light there and when a call home finds someone awake.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { Segmented, useInViewPause } from '../../ds';
import { NumberRoll, useMeasure, useScrub, useWidgetView } from '../artifacts/kit';
import { FONT_DISPLAY, WRAP_TEXT } from '../studioDesign';
import { AWAKE, callWindows, countdownTo, gapOn, gapSentence, gapsOver, homeTime, sunOn, zoneTime, zonesOf, type SunDay, type ZonePlaces, type ZoneTime } from './boardClock';
import type { TripSectionProps } from './contract';
import { formatClock, formatDay } from './format';
import { BODY, QUIET, Section } from './listParts';
import { todayHere } from './listModel';
import { PlaceName } from './PlaceName';
import { DAY_FILL } from './RailLanes';

/** Now, to the minute: it changes when a clock on the wall would, and stands still while nobody can see it. */
const useMinute = (root: React.RefObject<HTMLElement | null>): number => {
  const [now, setNow] = useState(() => Date.now());
  const [seen, setSeen] = useState(true);
  useInViewPause(root, setSeen);
  useEffect(() => {
    if (!seen) return;
    setNow(Date.now());
    let timer = 0;
    const next = () => {
      timer = window.setTimeout(() => {
        setNow(Date.now());
        next();
      }, 60_000 - (Date.now() % 60_000) + 20);
    };
    next();
    return () => window.clearTimeout(timer);
  }, [seen]);
  return now;
};

/** A plain face: light by day, dark by night, so it says "do not call" before anyone reads the time. */
const Face: React.FC<{ time: ZoneTime; night: boolean }> = ({ time, night }) => {
  const hand = (degrees: number, length: number, width: number) => (
    <line x1="20" y1="20" x2="20" y2={20 - length} stroke={night ? 'var(--ds-surface)' : 'var(--ds-ink)'} strokeWidth={width} strokeLinecap="round" transform={`rotate(${degrees} 20 20)`} className="transition-transform duration-[var(--ds-motion-slow)] motion-reduce:transition-none" />
  );
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" className="size-10 shrink-0">
      <circle cx="20" cy="20" r="19" fill={night ? 'var(--ds-ink)' : 'var(--ds-raised)'} stroke={night ? 'var(--ds-ink)' : 'var(--ds-control-border)'} />
      {[0, 90, 180, 270].map((d) => <line key={d} x1="20" y1="3.5" x2="20" y2="6" stroke={night ? 'var(--ds-surface)' : 'var(--ds-muted)'} strokeWidth="1" transform={`rotate(${d} 20 20)`} />)}
      {hand((time.minutes / 720) * 360, 9, 2.25)}
      {hand((time.minutes % 60) * 6, 13.5, 1.5)}
    </svg>
  );
};

const isNight = (sun: SunDay | null, minutes: number): boolean => {
  if (!sun) return minutes < 6 * 60 || minutes >= 20 * 60;
  if (sun.always) return sun.always === 'down';
  return ![minutes - 1440, minutes, minutes + 1440].some((m) => m >= sun.rise && m < sun.set);
};

const ClockNow: React.FC<{ zone: ZonePlaces; now: number; under?: string }> = ({ zone, now, under }) => {
  const time = zoneTime(zone.tz, now);
  if (!time) return null;
  return (
    <div className="flex min-w-0 items-start gap-3">
      <Face time={time} night={isNight(sunOn(zone.place, time.day), time.minutes)} />
      <div className="min-w-0">
        <p className={cn(BODY, WRAP_TEXT, 'm-0 font-medium')}><PlaceName>{zone.name}</PlaceName></p>
        <p className="m-0 flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <span className={cn(FONT_DISPLAY, 'text-[length:var(--ds-text-xl,1.25rem)] font-semibold leading-7 tracking-tight text-[var(--ds-ink)]')}>{formatClock(time.minutes)}</span>
          <span className={QUIET}>{formatDay(time.day, 'weekday')}</span>
        </p>
        {under ? <p className={cn(BODY, WRAP_TEXT, 'm-0 text-[var(--ds-muted)]')}>{under}</p> : null}
      </div>
    </div>
  );
};

/** Counted in whole days by the clock at home. */
const Countdown: React.FC<{ state: ReturnType<typeof countdownTo>; start: string; from: string | null }> = ({ state, start, from }) => (
  <div className="min-w-0">
    {state.state === 'before' ? (
      <>
        <p className={cn(BODY, WRAP_TEXT, 'm-0 font-medium')}>{`Until you leave${from ? ` ${from}` : ''}`}</p>
        <p className="m-0 flex items-baseline gap-1.5 tabular-nums">
          <span className={cn(FONT_DISPLAY, 'text-[length:var(--ds-text-xl,1.25rem)] font-semibold leading-7 tracking-tight text-[var(--ds-ink)]')}>
            <NumberRoll value={state.days} format={(n) => Math.round(n).toLocaleString()} />
          </span>{' '}
          <span className={QUIET}>{state.days === 1 ? 'day' : 'days'}</span>
        </p>
        <p className={cn(BODY, WRAP_TEXT, 'm-0 text-[var(--ds-muted)]')}>{formatDay(start, 'weekday')}</p>
      </>
    ) : (
      <>
        <p className={cn(BODY, 'm-0 font-medium')}>{state.state === 'during' ? `Day ${state.days} of the trip` : 'These dates have passed'}</p>
        <p className={cn(BODY, WRAP_TEXT, 'm-0 text-[var(--ds-muted)]')}>{state.state === 'during' ? `You left ${formatDay(start, 'weekday')}` : `They ended ${state.days} ${state.days === 1 ? 'day' : 'days'} ago. Move the slider to dates ahead.`}</p>
      </>
    )}
  </div>
);

// ------------------------------------------------------------ day and night ------

const TICKS = 18;
const ROW_H = 24;
const GAP = 10;
const HEIGHT = TICKS + ROW_H + GAP + ROW_H + TICKS;
const HALF_HOURS = 48;

/** The part of a day the sun is up, as pieces of 0 to 1440 on the stop's clock. */
const lightPieces = (sun: SunDay | null, shift: number): Array<[number, number]> => {
  if (!sun) return [];
  if (sun.always) return sun.always === 'up' ? [[0, 1440]] : [];
  return [-1440, 0, 1440]
    .map((d): [number, number] => [Math.max(0, sun.rise + shift + d), Math.min(1440, sun.set + shift + d)])
    .filter(([a, b]) => b > a);
};

const Strip: React.FC<{ away: ZonePlaces; home: ZonePlaces; gap: number; day: string }> = ({ away, home, gap, day }) => {
  const [measure, { width }] = useMeasure<HTMLDivElement>();
  const clip = React.useId().replace(/:/g, '');
  const awaySun = useMemo(() => sunOn(away.place, day), [away.place, day]);
  const homeSun = useMemo(() => sunOn(home.place, day), [home.place, day]);
  const windows = callWindows(gap);
  const awayName = away.name.split(' and ')[0].split(',')[0];
  const awake = (m: number) => m >= AWAKE.from && m < AWAKE.to;
  const say = (i: number) => {
    const m = i * 30;
    const there = awake(m);
    const here = awake(homeTime(m, gap));
    return `${formatClock(m)} in ${awayName} is ${formatClock(homeTime(m, gap))} in ${home.name}, ${there && here ? 'a good time to call' : there ? `night in ${home.name}` : here ? `night in ${awayName}` : 'night at both ends'}`;
  };
  const scrub = useScrub({ count: HALF_HOURS, width, padL: 0, padR: 0, mode: 'band', label: `Time in ${awayName} beside time in ${home.name}`, valueText: say });
  const x = (m: number) => (m / 1440) * width;
  const rows = [
    { y: TICKS, light: lightPieces(awaySun, 0) },
    { y: TICKS + ROW_H + GAP, light: lightPieces(homeSun, gap) }
  ];
  // The words sit in the middle of the light, or at one end of it where the frame of the hours to call would cross them.
  const sunLabelAt = (a: number, b: number): number | null => {
    const half = 24;
    if (x(b) - x(a) < half * 2 + 12) return null;
    const edges = windows.flatMap((w) => [x(w.from), x(w.to)]);
    return [(x(a) + x(b)) / 2, x(a) + half + 6, x(b) - half - 6].find((at) => edges.every((e) => Math.abs(e - at) > half)) ?? null;
  };
  const marks = width < 300 ? [0, 720] : [0, 360, 720, 1080];
  const at = scrub.index === null ? null : (scrub.index + 0.5) * (width / HALF_HOURS);
  const best = windows.map((w) => `${formatClock(w.from)} to ${formatClock(w.to)}`).join(' and ');
  const bestHome = windows.map((w) => `${formatClock(homeTime(w.from, gap))} to ${formatClock(homeTime(w.to, gap))}`).join(' and ');
  const sunWords = !awaySun ? '' : awaySun.always ? ` The sun ${awaySun.always === 'up' ? 'does not set' : 'does not rise'} in ${awayName} on ${formatDay(day)}.` : ` The sun is up in ${awayName} from about ${formatClock(awaySun.rise)} to ${formatClock(awaySun.set)} on ${formatDay(day)}.`;

  return (
    <div>
      <div className="grid grid-cols-[minmax(3.5rem,auto)_minmax(0,1fr)] gap-x-3">
        <div aria-hidden="true" className="relative" style={{ height: HEIGHT }}>
          {[awayName, home.name].map((n, i) => (
            <span key={i} className={cn(BODY, 'flex max-w-28 items-center leading-4')} style={{ height: ROW_H, marginTop: i ? GAP : TICKS }}>{n}</span>
          ))}
        </div>
        <div ref={measure} {...scrub.bind} className={cn('relative cursor-crosshair rounded-[var(--ds-radius-sm)] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--ds-focus)]')}>
          {width > 0 ? (
            <svg width={width} height={HEIGHT} aria-hidden="true" className="block">
              {rows.map((r, i) => (
                <g key={i}>
                  <clipPath id={`${clip}-${i}`}><rect x={0} y={r.y} width={width} height={ROW_H} rx={6} /></clipPath>
                  <g clipPath={`url(#${clip}-${i})`}>
                    <rect x={0} y={r.y} width={width} height={ROW_H} fill="var(--ds-ink)" fillOpacity={0.12} />
                    {/* The warm hue the board uses for daytime, so light reads as light in both themes. */}
                    {r.light.map(([a, b]) => {
                      const words = sunLabelAt(a, b);
                      return (
                      <g key={a}>
                        <rect x={x(a)} y={r.y} width={x(b) - x(a)} height={ROW_H} fill="var(--ds-surface)" />
                        <rect x={x(a)} y={r.y} width={x(b) - x(a)} height={ROW_H} className={DAY_FILL} fillOpacity={0.42} />
                        {words !== null ? <text x={words} y={r.y + ROW_H / 2 + 4} textAnchor="middle" fontSize={12} fill="var(--ds-ink)">Sun up</text> : null}
                      </g>
                      );
                    })}
                  </g>
                </g>
              ))}
              {windows.map((w) => (
                <rect key={w.from} x={x(w.from) + 0.75} y={TICKS - 2.25} width={Math.max(2, x(w.to - w.from) - 1.5)} height={ROW_H * 2 + GAP + 4.5} rx={8} fill="none" stroke="var(--ds-ink)" strokeWidth={1.5} />
              ))}
              {marks.map((m) => (
                <g key={m} fontSize={12} fill="var(--ds-muted)" textAnchor={m === 0 ? 'start' : 'middle'} className="tabular-nums">
                  <text x={x(m)} y={10}>{formatClock(m)}</text>
                  <text x={x(m)} y={HEIGHT - 2}>{formatClock(homeTime(m, gap))}</text>
                </g>
              ))}
              {at !== null ? <line x1={at} x2={at} y1={TICKS - 4} y2={HEIGHT - TICKS + 4} stroke="var(--ds-ink)" strokeWidth={1} /> : null}
            </svg>
          ) : <div style={{ height: HEIGHT }} />}
        </div>
      </div>
      <p aria-live="off" className={cn(BODY, WRAP_TEXT, 'm-0 mt-2 min-h-10 max-w-[68ch] tabular-nums')}>
        {scrub.index !== null ? `${say(scrub.index)}.` : (
          <>
            {`Call home from ${best} in ${awayName}, ${bestHome} in ${home.name}.`}
            <span className="text-[var(--ds-muted)]">{` Then it is between 8 in the morning and 10 at night at both ends.${sunWords}`}</span>
          </>
        )}
      </p>
    </div>
  );
};

// --------------------------------------------------------------- section ------

export const ClockSection: React.FC<TripSectionProps> = ({ board, view, mode }) => {
  const root = useRef<HTMLDivElement>(null);
  const now = useMinute(root);
  const zones = useMemo(() => zonesOf(board.brief), [board.brief]);
  const [pickedZone, setPickedZone] = useWidgetView<string | null>('trip-call-zone', null);
  const home = zones.find((z) => z.home);
  const stops = zones.filter((z) => !z.home);
  if (!stops.length) return null;

  const { when } = view;
  const today = zoneTime(home?.tz, now)?.day ?? todayHere(new Date(now));
  const apart = home ? stops.filter((z) => gapOn(home.tz, z.tz, when.start) !== 0) : [];
  const calling = apart.find((z) => z.tz === pickedZone) ?? apart[0];
  const gap = home && calling ? gapOn(home.tz, calling.tz, when.start) : null;

  return (
    <Section name="clock" title="Time there">
      <div ref={root}>
        <div className="flex flex-wrap gap-x-6 gap-y-4">
          {home ? <ClockNow zone={home} now={now} under={mode === 'page' ? 'Now, at home' : undefined} /> : null}
          {stops.map((z) => {
            const runs = home ? gapsOver(home.tz, z.tz, when) : [];
            // With a change of clocks in it, the sentence names its own days.
            return <ClockNow key={z.tz} zone={z} now={now} under={home && runs.length ? `${gapSentence(runs, home.name)}${mode === 'page' && runs.length === 1 ? ' on your dates' : ''}` : undefined} />;
          })}
          <Countdown state={countdownTo(when, today)} start={when.start} from={home?.name ?? null} />
        </div>
        {mode === 'page' && home && calling && gap !== null ? (
          <div className="mt-5 max-w-3xl">
            {apart.length > 1 ? (
              <Segmented size="sm" label="Call home from" className="mb-3" value={calling.tz} onChange={setPickedZone} options={apart.map((z) => ({ value: z.tz, label: z.name }))} />
            ) : null}
            <Strip away={calling} home={home} gap={gap} day={when.start} />
          </div>
        ) : null}
      </div>
    </Section>
  );
};
