// The time slider: one instrument that holds the whole window, week by week, with the stay lying on it. The dates on it
// are the dates of the board, so moving it moves everything, and it sends every step of the way (all of it is local
// arithmetic, shared/trip/when.ts).
//
// By hand: press anywhere and the stay goes there, drag it to move it, drag its right end to make it longer or shorter.
// By key: on the stay, the arrows move a day, with shift a week, the page keys a month, Home and End to the ends of the
// window; on its right end, the arrows change the nights. By word: the exact dates, the month names, the suggestions.
// A finger that goes up or down still scrolls the page (touch-action pan-y); only a sideways one takes the slider.
import React, { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, GripVertical, Minus, Pin, PinOff, Plus } from 'lucide-react';
import type { TripBoardData, TripWhen } from '../../../shared/trip/types';
import { addDays, clampWhen, climateFor, daysBetween, daylightHours, endOf, monthOf, plainCovers, suggestWhen, weekOf, type EventView, type TripSuggestion, type TripView } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { Button, Field, IconButton, Input, Popover, PopoverContent, PopoverTrigger } from '../../ds';
import { ChartTooltip, NumberRoll, useCoarsePointer, useMeasure, type TooltipRow } from '../artifacts/kit';
import { labelWidth, px } from '../artifacts/kit/scale';
import { DENSITY, FOCUS_RING, RADIUS_CONTROL, WRAP_TEXT } from '../studioDesign';
import { SourceMarks } from '../SourceLink';
import { siteOf } from '../sourceText';
import { sinceThen } from './compareWords';
import { useRested } from './pace';
import { PlaceName } from './PlaceName';
import { BASIS_WORDS, PER_WORDS, formatDay, formatMinutes, formatMoney, formatMonth, formatSpan, monthBasis } from './format';
import {
  addMonths, fareNote, lastStart, longestFrom, moveTo, nightsWords, partOfMonth, railDays, railEvents, railMonths, railWeeks, rainWords, sameWhen, stayValueText, stayWords,
  stretchTo, weekdayOf, wetWords, type RailMonth
} from './railModel';
import { noFare, noFlights, noWeather, seekOf, type Seek } from './seek';
import { DAY_DOT, DaylightLane, LaneKey, LaneMonths, NIGHT_DOT, RAIN_DOT, RainLane, TemperatureLane, type LaneFrame } from './RailLanes';
import { degreeRange, inUnit, useTempUnit, type TempUnit } from './temperature';

export interface TimeRailProps {
  board: TripBoardData;
  view: TripView;
  /** The dates every change is measured against: the ones the board opened with, or the ones that were kept. */
  then?: TripView;
  /** Called while dragging too: everything on the board follows the finger. */
  onWhen(when: TripWhen): void;
  /** The dates the current ones are compared with. */
  compare?: TripWhen | null;
  onCompare?(when: TripWhen | null): void;
  mode: 'card' | 'page';
}

/** From this width on the lanes' names and figures stand in a column on their left; below it, above each lane. */
const WIDE = 620;
const LABELS = 216;
/** Room on the right for the scales' figures. */
const GUTTER = 36;
/** A finger that moved this far sideways has the slider. */
const INTENT_PX = 5;
/** Where a day is narrower than this, no finger can place one: a drag goes by weeks and the arrows by days. */
const FINE_PX = 4;
/** The same for the length: this much of a drag is one night. */
const NIGHT_PX = 12;
/** What a hand can take hold of, however short the stay is. */
const GRIP = { fine: 18, coarse: 44 } as const;
/** Places on the rail are shares of its width, so a new width moves them at once and only new dates make them glide. */
const GLIDE = 'transition-[left,width] duration-[var(--ds-motion-panel)] ease-[var(--ds-ease)] motion-reduce:transition-none';
const share = (days: number, of: number): string => `${px((days / of) * 100)}%`;

const placeOf = (day: string, board: TripBoardData): number => daysBetween(board.brief.windowFrom, day);

export const TimeRail: React.FC<TimeRailProps> = ({ board, view, then, onWhen, compare = null, onCompare, mode }) => {
  const { brief } = board;
  // What the trip's own days follow from (`lands`) is worked out again for every choice, so it is never part of one.
  const when = useMemo<TripWhen>(() => ({ start: view.when.start, nights: view.when.nights }), [view.when.start, view.when.nights]);
  const [unit] = useTempUnit();
  const since = useMemo(() => (then ? sinceThen(board, then, view, unit) : {}), [board, then, view, unit]);
  const coarse = useCoarsePointer();
  const [attach, size] = useMeasure<HTMLDivElement>();
  // Before it is measured (a server render, a test without layout) the rail is drawn at a common width.
  const W = size.width || 720;
  const wide = W >= WIDE;
  const width = Math.max(120, W - (wide ? LABELS : 0) - GUTTER);
  const days = railDays(brief);

  const months = useMemo(() => railMonths(board), [board]);
  const weeks = useMemo(() => railWeeks(board, brief.stops[0]?.key), [board, brief]);
  const events = useMemo(() => railEvents(board), [board]);
  const frame = useMemo<LaneFrame>(() => ({ width, gutter: GUTTER, days, months: months.map((m) => m.from) }), [width, days, months]);
  const xOf = (day: string) => (placeOf(day, board) / days) * width;

  // ---------------------------------------------------------- moving it ------

  const [dragging, setDragging] = useState<'move' | 'length' | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [ghost, setGhost] = useState<TripWhen | null>(null);
  const latest = useRef(when);
  const sending = useRef(onWhen);
  sending.current = onWhen;
  const raf = useRef(0);
  if (!dragging && !raf.current) latest.current = when;

  /** One call a frame while dragging: a fast finger makes many more moves than there are pictures to show. */
  const send = useCallback((next: TripWhen, now = false) => {
    if (sameWhen(next, latest.current) && !raf.current) return;
    latest.current = next;
    if (now) {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      sending.current(next);
      return;
    }
    raf.current ||= requestAnimationFrame(() => {
      raf.current = 0;
      sending.current(latest.current);
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const go = useCallback((next: TripWhen) => send(clampWhen(brief, next), true), [brief, send]);

  const plot = useRef<HTMLDivElement>(null);
  const mover = useRef<HTMLDivElement>(null);
  const stretcher = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ id: number; x: number; y: number; claimed: boolean; kind: 'move' | 'length'; grab: number; tap: boolean; from: TripWhen; at: number; weekly: boolean } | null>(null);

  /** Where a pointer is on the days, in px. Null on the lanes' names. */
  const spot = (e: React.PointerEvent): number | null => {
    const box = plot.current?.getBoundingClientRect();
    if (!box) return null;
    const x = e.clientX - box.left;
    return x < -8 || x > width + GUTTER ? null : x;
  };
  const dayAt = (x: number) => addDays(brief.windowFrom, Math.round((Math.min(width, Math.max(0, x)) / width) * days));

  const follow = (x: number) => {
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'length') {
      const to = g.weekly ? g.from.nights + Math.round((x - g.at) / NIGHT_PX) : daysBetween(latest.current.start, dayAt(x - g.grab));
      send(stretchTo(brief, latest.current, to));
      return;
    }
    const day = dayAt(x - g.grab);
    // By weeks the trip keeps its weekday: a fare and an opening hour hang on it.
    send(moveTo(brief, latest.current, g.weekly ? addDays(g.from.start, Math.round(daysBetween(g.from.start, day) / 7) * 7) : day));
  };
  const take = (el: Element, pointerId: number) => {
    const g = gesture.current;
    if (!g) return;
    g.claimed = true;
    el.setPointerCapture?.(pointerId);
    setHover(null);
    setDragging(g.kind);
    (g.kind === 'length' ? stretcher : mover).current?.focus({ preventScroll: true });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (gesture.current || (e.pointerType !== 'touch' && e.button !== 0)) return;
    const target = e.target as Element;
    if (target.closest('button, a')) return;
    const x = spot(e);
    if (x === null) return;
    const [from, to] = [xOf(when.start), xOf(endOf(when))];
    const reach = e.pointerType === 'touch' ? 22 : 5;
    const onEnd = !!target.closest('[data-rail="length"]') || (to - from > 4 * reach && Math.abs(x - to) <= reach);
    // The grip is wider than a short stay, so what was pressed counts before where it was pressed.
    const onStay = !onEnd && (!!target.closest('[data-rail="move"]') || (x >= from - reach && x <= to + reach));
    const kind = onEnd ? 'length' : 'move';
    gesture.current = {
      id: e.pointerId, x: e.clientX, y: e.clientY, claimed: false, kind, grab: onEnd ? x - to : onStay ? x - from : 0, tap: !onEnd && !onStay,
      from: when, at: x, weekly: e.pointerType === 'touch' && width / days < FINE_PX
    };
    if (e.pointerType === 'touch') return;
    e.preventDefault();
    take(e.currentTarget, e.pointerId);
    if (!onEnd && !onStay) follow(x);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    const x = spot(e);
    if (!g) {
      if (e.pointerType === 'touch') return;
      const day = x === null || x > width + 4 ? null : dayAt(x);
      if (day !== hover) setHover(day);
      return;
    }
    if (g.id !== e.pointerId) return;
    if (!g.claimed) {
      const dx = Math.abs(e.clientX - g.x);
      // Up and down belongs to the page.
      if (dx < INTENT_PX || dx < Math.abs(e.clientY - g.y)) return;
      take(e.currentTarget, e.pointerId);
    }
    const box = plot.current?.getBoundingClientRect();
    if (box) follow(e.clientX - box.left);
  };
  const drop = () => {
    gesture.current = null;
    setDragging(null);
    if (raf.current) {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      sending.current(latest.current);
    }
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const x = spot(e);
    // A tap that never became a drag goes to that day.
    if (!g.claimed && g.tap && x !== null) go(moveTo(brief, when, dayAt(x)));
    drop();
  };

  const onMoverKey = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const at = latest.current;
    const step = e.shiftKey ? 7 : 1;
    const to: Record<string, () => string> = {
      ArrowRight: () => addDays(at.start, step),
      ArrowUp: () => addDays(at.start, step),
      ArrowLeft: () => addDays(at.start, -step),
      ArrowDown: () => addDays(at.start, -step),
      PageUp: () => addMonths(at.start, 1),
      PageDown: () => addMonths(at.start, -1),
      Home: () => brief.windowFrom,
      End: () => lastStart(brief, at.nights)
    };
    if (!to[e.key]) return;
    e.preventDefault();
    e.stopPropagation();
    go(moveTo(brief, at, to[e.key]()));
  };
  const onStretchKey = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const at = latest.current;
    const step = e.shiftKey ? 7 : 1;
    const to: Record<string, number> = { ArrowRight: at.nights + step, ArrowUp: at.nights + step, ArrowLeft: at.nights - step, ArrowDown: at.nights - step, PageUp: at.nights + 7, PageDown: at.nights - 7, Home: 1, End: longestFrom(brief, at.start) };
    if (!(e.key in to)) return;
    e.preventDefault();
    e.stopPropagation();
    send(stretchTo(brief, at, to[e.key]), true);
  };

  // --------------------------------------------------------- what it says ------

  const roll = !dragging;
  const climate = view.climate.find((c) => c.placeKey === brief.stops[0]?.key) ?? null;
  const ahead = climate?.from === 'forecast';
  const range = (low: number, high: number) => (
    <span className="inline-flex items-baseline gap-x-1">
      <NumberRoll roll={roll} value={inUnit(low, unit)} format={whole} /> to <NumberRoll roll={roll} value={inUnit(high, unit)} format={withDegree} />
    </span>
  );
  const { fare, budget } = view;
  const grounded = noFlights(board);
  const sliceOf = (kind: Slice['kind'], w: TripWhen): Slice => ({ kind, from: placeOf(w.start, board), nights: w.nights });
  const slices: Slice[] = [
    ...(compare && !sameWhen(compare, when) ? [sliceOf('kept', compare)] : []),
    ...(ghost && !sameWhen(ghost, when) ? [sliceOf('ghost', ghost)] : []),
    sliceOf('stay', when),
    ...(hover && !dragging ? [sliceOf('hover', { start: hover, nights: 0 })] : [])
  ];
  const lane = { wide, slices, days, width, still: !!dragging };
  const inside = !!hover && hover >= when.start && hover <= view.end;
  const tall = mode === 'page' && wide;
  // Where the stay stands on the drawing, for the words that have to keep clear of its two edges.
  const edges = useMemo<[number, number]>(() => [xOf(when.start), xOf(view.end)], [when, view.end, width, days]); // eslint-disable-line react-hooks/exhaustive-deps
  const [monthsHigh, stayHigh] = coarse ? [44, 52] : [30, 44];
  const grip = coarse ? GRIP.coarse : GRIP.fine;
  // The grip lies on the middle of the stay and never leaves the rail.
  const gripWide = `max(${grip}px, ${share(when.nights, days)})`;
  const gripLeft = `clamp(0px, calc(${share(placeOf(when.start, board) + when.nights / 2, days)} - ${gripWide} / 2), calc(100% - ${gripWide}))`;

  return (
    <section aria-label="When to go" className="min-w-0 text-[var(--ds-ink)]">
      <RailHead board={board} view={view} wide={wide} onWhen={go} onStretch={(n) => send(stretchTo(brief, when, n), true)} compare={compare} onCompare={onCompare} then={then} />

      <div ref={attach} className="relative mt-3">
        <div
          data-rail=""
          className={cn('relative select-none', dragging === 'length' ? 'cursor-ew-resize' : dragging ? 'cursor-grabbing' : inside ? 'cursor-grab' : 'cursor-pointer')}
          style={{ touchAction: 'pan-y', overscrollBehaviorX: 'contain', WebkitTouchCallout: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={drop}
          onPointerLeave={() => setHover(null)}
        >
          <Lane {...lane} slices={[]} height={monthsHigh} name={wide ? 'Month' : null}>
            <MonthRow months={months} current={monthOf(when.start)} frame={frame} onPick={(month) => go(moveTo(brief, when, addMonths(when.start, monthsApart(when.start, month))))} />
          </Lane>

          <Lane {...lane} height={stayHigh} name={wide ? 'Your stay' : null} value={wide ? nightsWords(when.nights) : undefined} plotRef={plot} slices={lane.slices.filter((s) => s.kind === 'hover')}>
            <StayTrack
              slices={slices}
              nights={when.nights}
              days={days}
              width={width}
              still={!!dragging}
              label={!wide}
              grip={{ min: grip, left: gripLeft, wide: gripWide, end: coarse ? 20 : 12, lift: coarse ? 10 : 3 }}
              held={dragging ? [formatSpan(when.start, view.end), dragging === 'length' ? nightsWords(when.nights) : null, since.total ?? since.flight].filter((w): w is string => !!w).join(', ') : null}
              kept={compare}
              onKept={() => compare && go(compare)}
              mover={
                <div
                  ref={mover}
                  role="slider"
                  tabIndex={0}
                  aria-label="Dates of the trip"
                  aria-valuemin={0}
                  aria-valuemax={placeOf(lastStart(brief, when.nights), board)}
                  aria-valuenow={placeOf(when.start, board)}
                  aria-valuetext={stayValueText(view, unit, brief.nights, noFare(board))}
                  aria-orientation="horizontal"
                  data-rail="move"
                  onKeyDown={onMoverKey}
                  className={cn('absolute top-1/2 flex h-8 -translate-y-1/2 items-center justify-center rounded-[var(--ds-radius-sm)] bg-[var(--ds-ink)] text-[var(--ds-surface)] coarse:h-9', dragging === 'move' ? 'cursor-grabbing' : 'cursor-grab', !dragging && GLIDE, FOCUS_RING)}
                  style={{ left: gripLeft, width: gripWide }}
                >
                  <GripVertical aria-hidden="true" className="pointer-events-none size-4 shrink-0" />
                </div>
              }
              stretcher={
                <div
                  ref={stretcher}
                  role="slider"
                  tabIndex={0}
                  aria-label="Length of the stay"
                  aria-valuemin={1}
                  aria-valuemax={longestFrom(brief, when.start)}
                  aria-valuenow={when.nights}
                  aria-valuetext={`${nightsWords(when.nights)}, home on ${formatDay(view.end, 'full')}`}
                  aria-orientation="horizontal"
                  data-rail="length"
                  title="Drag to change the nights"
                  onKeyDown={onStretchKey}
                  className={cn('group/end absolute inset-y-0 flex w-5 cursor-ew-resize items-center rounded-[var(--ds-radius-sm)] coarse:w-11', !dragging && GLIDE, FOCUS_RING)}
                  // Never on top of the bar, however short the stay is.
                  style={{ left: `calc(${gripLeft} + ${gripWide})` }}
                >
                  {/* A tab on the end of the bar, with a line to pull at: it reads as a part that comes out. */}
                  <span aria-hidden="true" className={cn('flex h-6 w-3 items-center justify-center rounded-e-[var(--ds-radius-sm)] border border-s-0 border-[var(--ds-ink)] transition-colors duration-[var(--ds-motion-medium)] group-hover/end:bg-[var(--ds-hover)] coarse:h-7 coarse:w-5', dragging === 'length' ? 'bg-[var(--ds-hover)]' : 'bg-[var(--ds-surface)]')}>
                    <span className="h-3 w-0.5 rounded-full bg-[var(--ds-ink)]" />
                  </span>
                </div>
              }
            />
          </Lane>

          {weeks.length > 0 && climate ? (
            <>
              <Lane
                {...lane}
                height={tall ? 104 : 80}
                name={null}
                head={
                  <>
                    <Reading mark={<LaneKey line className={DAY_DOT} />} name={ahead ? 'Day high, forecast' : 'Day high'} value={range(climate.highC.low, climate.highC.high)} change={since.high} wide={wide} />
                    <Reading mark={<LaneKey line className={NIGHT_DOT} />} name={ahead ? 'Night low, forecast' : 'Night low'} value={range(climate.lowC.low, climate.lowC.high)} change={wide ? since.low : undefined} wide={wide} />
                  </>
                }
              >
                <TemperatureLane weeks={weeks} frame={frame} height={tall ? 104 : 80} unit={unit} />
              </Lane>
              <Lane
                {...lane}
                height={30}
                name={null}
                head={
                  <Reading
                    mark={<LaneKey className={RAIN_DOT} />}
                    name="Rain"
                    value={rainWords(climate.wetShare)}
                    note={wetWords(climate.wetDays, climate.days, brief.stops.length > 1 ? brief.stops.find((s) => s.key === climate.placeKey)?.name : undefined)}
                    wide={wide}
                  />
                }
              >
                <RainLane weeks={weeks} frame={frame} height={30} />
              </Lane>
            </>
          ) : (
            <Lane {...lane} height={wide ? 30 : 0} name="Weather" value={<Missing>{noWeather(board)}</Missing>} />
          )}

          {view.daylight !== null && brief.stops[0] && (
            <Lane {...lane} height={wide ? 40 : 26} name={null} head={<Reading mark={<LaneKey line className="h-px bg-[var(--ds-chart-2)]" />} name="Daylight" value={<NumberRoll roll={roll} value={view.daylight * 60} format={formatMinutes} />} change={since.daylight} wide={wide} />}>
              <DaylightLane place={brief.stops[0]} from={brief.windowFrom} frame={frame} height={wide ? 40 : 26} />
            </Lane>
          )}

          <Lane
            {...lane}
            height={grounded ? 30 : wide ? 92 : 56}
            name={null}
            head={
              <>
              <Reading
                name="Flights"
                value={
                  fare ? (
                    <>
                      from <NumberRoll roll={roll} value={fare.low} format={(n) => formatMoney(Math.round(n), fare.currency)} />
                    </>
                  ) : (
                    <Missing>{noFare(board)}</Missing>
                  )
                }
                note={fare ? `${PER_WORDS[fare.per]}, ${fareNote(view, brief.nights)}` : grounded ? undefined : `for ${formatMonth(view.month)}`}
                change={since.flight}
                wide={wide}
              />
              {budget ? (
                <Reading
                  name={budget.missing.length ? 'Trip so far' : 'Whole trip'}
                  value={<>from <NumberRoll roll={roll} value={Math.round(budget.low)} format={(n) => formatMoney(Math.round(n), budget.currency)} /></>}
                  change={since.total}
                  note={budget.lines.some((l) => l.notForMonth) ? 'fare from another month' : budget.lines.some((l) => l.seenFor) ? 'some prices are for other dates' : undefined}
                  wide={wide}
                />
              ) : null}
              </>
            }
          >
            {grounded ? null : <FareLane months={months} current={view.month} frame={frame} height={wide ? 92 : 56} seek={seekOf(board, ['flights'])} edges={edges} />}
          </Lane>

          {events.length > 0 && (
            <Lane {...lane} height={coarse ? 44 : 30} name={null} head={<Reading name="Calendar" value={view.events.length ? <EventWords events={view.events} /> : <Missing>nothing on these dates</Missing>} wide={wide} soft />}>
              <EventLane board={board} events={events} frame={frame} edges={edges} onPick={(e) => go(moveTo(brief, when, e.on.from))} onLook={setHover} />
            </Lane>
          )}

          {hover && !dragging && <RailTip board={board} day={hover} unit={unit} events={events} months={months} x={xOf(hover)} left={wide ? LABELS : 0} top={monthsHigh + stayHigh + 6} width={width + GUTTER} />}
        </div>
      </div>

      <Suggestions board={board} view={view} when={when} unit={unit} wide={wide} onPick={(s) => go(s.when)} onLook={setGhost} />
      <Basis board={board} dashed={!wide && months.some((m) => !m.price)} climate={climate ? { years: climate.years, src: climate.src, ahead, caution: climate.caution } : null} />
      <RailTable months={months} board={board} unit={unit} />
    </section>
  );
};

// ------------------------------------------------------------ figures ------

const whole = (n: number) => String(Math.round(n));
const withDegree = (n: number) => `${Math.round(n)}°`;
const monthsApart = (day: string, month: string): number => (Number(month.slice(0, 4)) - Number(day.slice(0, 4))) * 12 + Number(month.slice(5)) - Number(day.slice(5, 7));
const Missing: React.FC<{ children: React.ReactNode }> = ({ children }) => <span className="font-normal text-[var(--ds-muted)]">{children}</span>;

/** A lane's name and what it says for the chosen dates: the legend and the reading are one thing. */
const Reading: React.FC<{ mark?: React.ReactNode; name: string; value: React.ReactNode; note?: string; change?: string; wide: boolean; soft?: boolean }> = ({ mark, name, value, note, change, wide, soft = false }) => (
  <div className={wide ? 'pr-4' : 'min-w-0'}>
    <div className={cn('flex min-w-0 items-baseline', wide ? 'justify-between gap-3' : 'flex-wrap gap-x-2')}>
      <span className="shrink-0 text-[12px] leading-5 text-[var(--ds-muted)] [&>[data-key]]:mr-1.5 [&>[data-key]]:align-middle">
        {mark}
        {name}
      </span>
      <span className={cn('min-w-0 tabular-nums leading-5', soft ? 'text-[13px]' : 'text-[14px] font-semibold', wide && 'text-right')}>
        {value}
        {change && !wide ? <Change words={change} className="ml-1.5" /> : null}
      </span>
      {note && !wide && <span className="text-[12px] leading-5 text-[var(--ds-muted)]">{note}</span>}
    </div>
    {/* Under the figure, where the lane has room for the line, so no lane grows under a finger. */}
    {(note || change) && wide && (
      <div className="flex flex-wrap justify-end gap-x-2 text-right text-[12px] leading-4 text-[var(--ds-muted)]">
        {change ? <Change words={change} /> : null}
        {note ? <span>{note}</span> : null}
      </div>
    )}
  </div>
);

/** What the move did to this figure, against the dates it is measured from. */
const Change: React.FC<{ words: string; className?: string }> = ({ words, className }) => <span data-since="" className={cn('ds-fade-in inline-block max-w-full text-[12px] font-normal text-[var(--ds-muted)]', className)}>{words}</span>;

const EventWords: React.FC<{ events: readonly EventView[] }> = ({ events }) => (
  <>
    <PlaceName>{events[0].name}</PlaceName>
    {events.length > 1 && <span className="text-[var(--ds-muted)]">{` and ${events.length - 1} more`}</span>}
  </>
);

// -------------------------------------------------------------- lanes ------

interface Slice {
  kind: 'stay' | 'kept' | 'ghost' | 'hover';
  /** Days from the start of the window. */
  from: number;
  nights: number;
}
const SLICE: Record<Slice['kind'], string> = {
  stay: 'border-x border-[var(--ds-ink)] bg-ds-ink/[0.06]',
  kept: 'border-x border-dashed border-[var(--ds-muted)]',
  ghost: 'border-x border-dashed border-[var(--ds-ink)]',
  hover: 'border-l border-[var(--ds-muted)]'
};

/** One row of the instrument: its reading, its drawing, and the stay lying across it. */
const Lane: React.FC<{
  wide: boolean;
  slices: readonly Slice[];
  days: number;
  width: number;
  /** While a finger holds the stay it is under the finger, not gliding after it. */
  still: boolean;
  height: number;
  name: string | null;
  value?: React.ReactNode;
  head?: React.ReactNode;
  plotRef?: React.Ref<HTMLDivElement>;
  children?: React.ReactNode;
}> = ({ wide, slices, days, width, still, height, name, value, head, plotRef, children }) => (
  <div className={wide ? 'grid items-center' : undefined} style={wide ? { gridTemplateColumns: `${LABELS}px minmax(0, 1fr)` } : undefined}>
    {head || name ? (
      <div className={cn('cursor-default', wide ? 'py-0.5' : 'flex flex-wrap gap-x-4 pt-1.5')}>{head ?? <Reading name={name ?? ''} value={value} wide={wide} />}</div>
    ) : wide ? (
      <span />
    ) : null}
    {/* As tall as the reading beside it, so the edges of the stay run through from the first lane to the last. */}
    <div ref={plotRef} className={cn('relative', wide && 'self-stretch')} style={{ minHeight: height }}>
      {/* Under the drawing, so the edges of the stay never run through a figure or a name. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0" style={{ width }}>
        {slices.map((s) => (
          <span
            key={s.kind}
            data-slice={s.kind}
            className={cn('absolute inset-y-0', SLICE[s.kind], !still && s.kind !== 'hover' && GLIDE)}
            style={{ left: share(s.from, days), width: s.kind === 'hover' ? 0 : `max(3px, ${share(s.nights, days)})` }}
          />
        ))}
      </div>
      {children}
    </div>
  </div>
);

const MonthRow = memo<{ months: readonly RailMonth[]; current: string; frame: LaneFrame; onPick(month: string): void }>(function MonthRow({ months, current, frame, onPick }) {
  return (
    <div role="group" aria-label="Go to a month">
      {months.map((m, i) => {
        const w = ((m.to - m.from) / frame.days) * frame.width;
        const year = (i === 0 || m.month.endsWith('-01')) && w >= 72;
        // The rest of a month at the end of the window: a lone "J" among whole names could be three months.
        const cut = w < 30 && months.length > 2 && (months[1].to - months[1].from) / frame.days * frame.width >= 30;
        const text = cut ? null : w >= 30 ? formatMonth(m.month, 'short') : formatMonth(m.month, 'short').slice(0, 1);
        const on = m.month === current;
        return (
          <button
            key={m.month}
            type="button"
            aria-pressed={on}
            aria-label={formatMonth(m.month, 'long', true)}
            onClick={() => onPick(m.month)}
            className={cn('absolute inset-y-0 rounded-[var(--ds-radius-sm)] text-center text-[13px] leading-5 transition-colors duration-[var(--ds-motion-medium)] hover:bg-[var(--ds-hover)]', on ? 'font-semibold text-[var(--ds-ink)]' : 'text-[var(--ds-muted)]', FOCUS_RING)}
            style={{ left: px((m.from / frame.days) * frame.width) + 1, width: Math.max(8, px(w) - 2) }}
          >
            {text}
            {year && <span className="font-normal text-[var(--ds-muted)]">{` ${m.month.slice(0, 4)}`}</span>}
          </button>
        );
      })}
    </div>
  );
});

const OUTLINE = 'absolute top-[calc(50%-1rem)] h-8 rounded-[var(--ds-radius-sm)] border-2 border-dashed bg-[var(--ds-surface)]';

/** The row the stay is held by: the bar, the end that stretches, and the outlines of the kept and the suggested dates. */
const StayTrack: React.FC<{ slices: readonly Slice[]; nights: number; days: number; width: number; still: boolean; label: boolean; grip: { min: number; left: string; wide: string; end: number; lift: number }; held: string | null; kept: TripWhen | null; onKept(): void; mover: React.ReactNode; stretcher: React.ReactNode }> = ({ slices, nights, days, width, still, label, grip, held, kept, onKept, mover, stretcher }) => {
  const stay = slices.find((s) => s.kind === 'stay')!;
  const words = nightsWords(nights);
  const room = labelWidth(words) * 1.25 + 20 + grip.end;
  const wide = Math.max(grip.min, (stay.nights / days) * width);
  const from = Math.min(width - wide, Math.max(0, ((stay.from + stay.nights / 2) / days) * width - wide / 2));
  const to = from + wide;
  const half = held ? (labelWidth(held) * 1.3 + 20) / 2 : 0;
  const kepts = slices.find((s) => s.kind === 'kept');
  const covers = (a: number, b: number) => !!kepts && (kepts.from / days) * width < b && ((kepts.from + kepts.nights) / days) * width + 8 > a;
  const after = to;
  // On the right of the stay, unless the rail ends there or the kept dates lie there.
  const right = after + room <= width + GUTTER && !covers(after, after + room);
  const before = !right && from > room && !covers(from - room, from);
  return (
    <div className="absolute inset-y-0 left-0" style={{ width }}>
      <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-px bg-[var(--ds-hairline)]" />
      {slices.map((s) => {
        const box = { left: share(s.from, days), width: `max(8px, ${share(s.nights, days)})` };
        if (s.kind === 'ghost') return <span key={s.kind} aria-hidden="true" className={cn(OUTLINE, 'border-[var(--ds-ink)]', GLIDE)} style={box} />;
        if (s.kind !== 'kept' || !kept) return null;
        const words = `Go back to ${formatSpan(kept.start, endOf(kept))}`;
        // The way back to the kept dates, exactly.
        return <button key={s.kind} type="button" aria-label={words} title={words} onClick={onKept} className={cn(OUTLINE, 'cursor-pointer border-[var(--ds-muted)] p-0 hover:border-[var(--ds-ink)]', FOCUS_RING, GLIDE)} style={box} />;
      })}
      {mover}
      {stretcher}
      {/* The nights are written above as well, so on a crowded rail they are left out here. */}
      {label && (right || before) && (
        <span
          aria-hidden="true"
          className={cn('pointer-events-none absolute top-1/2 bg-[var(--ds-surface)] px-1 text-[12px] font-semibold tabular-nums leading-4', !still && 'transition-[left] duration-[var(--ds-motion-panel)] ease-[var(--ds-ease)] motion-reduce:transition-none')}
          style={{ left: before ? `calc(${grip.left} - 6px)` : `calc(${grip.left} + ${grip.wide} + ${grip.end + 6}px)`, transform: `translate(${before ? '-100%' : '0'}, -50%)` }}
        >
          {/* On one line, wherever the rail ends. */}
          {words.replace(/ /g, '\u00a0')}
        </span>
      )}
      {/* Over the finger, which hides what it holds, and on the line of the months, so it never cuts one of their names in two. */}
      {held && (
        <span
          aria-hidden="true"
          data-rail-held=""
          className="ds-fade-in pointer-events-none absolute -translate-x-1/2 truncate rounded-[var(--ds-radius-sm)] bg-[var(--ds-ink)] px-2 py-1 text-[13px] font-semibold leading-4 tabular-nums text-[var(--ds-surface)]"
          style={{ bottom: `calc(100% + ${grip.lift}px)`, left: Math.min(Math.max(half, (from + to) / 2), Math.max(half, width + GUTTER - half)) }}
        >
          {held}
        </span>
      )}
    </div>
  );
};

/** In the longest form that fits: why a month has no fare. */
const FARE_GAP: Record<Seek, readonly string[]> = {
  looking: ['checking fares, month by month', 'checking fares', 'checking'],
  cut: ['fares were not checked', 'not checked'],
  done: ['no fare known', 'no fare']
};
/** What a flight costs in each month, standing on zero. A month without a price is an open gap that says so. */
const FareLane = memo<{ months: readonly RailMonth[]; current: string; frame: LaneFrame; height: number; seek: Seek; edges: readonly [number, number] }>(function FareLane({ months, current, frame, height, seek, edges }) {
  const x = (at: number) => (at / frame.days) * frame.width;
  const known = months.filter((m) => m.price);
  const top = Math.max(1, ...known.map((m) => m.price!.low));
  // Prices in two currencies have no common height: the bars then only say that there is a fare.
  const oneMoney = new Set(known.map((m) => m.price!.currency)).size < 2;
  const gaps: { from: number; to: number }[] = [];
  for (const m of months) {
    if (m.price) continue;
    const last = gaps[gaps.length - 1];
    if (last && last.to === m.from) last.to = m.to;
    else gaps.push({ from: m.from, to: m.to });
  }
  const room = height - 18;
  return (
    <svg width={frame.width + frame.gutter} height={height} viewBox={`0 0 ${frame.width + frame.gutter} ${height}`} className="absolute left-0 top-0 block" aria-hidden="true">
      <LaneMonths frame={frame} height={height} />
      <line x1="0" x2={frame.width} y1={height - 0.5} y2={height - 0.5} stroke="var(--ds-hairline)" shapeRendering="crispEdges" />
      {known.map((m) => {
        const on = m.month === current;
        const h = Math.max(3, (oneMoney ? m.price!.low / top : 0.6) * room);
        const slot = x(m.to) - x(m.from);
        // As wide as its month, but one month alone is a bar and not a wall.
        const w = Math.min(slot, 140);
        const text = formatMoney(m.price!.low, m.price!.currency);
        const half = (labelWidth(text) * 1.2) / 2;
        const middle = (x(m.from) + x(m.to)) / 2;
        return (
          <g key={m.month} data-fare={m.month} data-current={on || undefined}>
            <rect x={px(middle - w / 2 + 2)} y={px(height - h)} width={px(Math.max(2, w - 4))} height={px(h)} fill={on ? 'var(--ds-chart-1)' : 'var(--ds-chart-5)'} className="transition-[fill] duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] motion-reduce:transition-none" />
            {/* An edge of the stay that runs through the figure stops at it. */}
            {half * 2 + 6 <= w && edges.some((e) => Math.abs(e - middle) < half + 3) && <rect x={px(middle - half - 3)} y={px(height - h - 17)} width={px(half * 2 + 6)} height="16" fill="var(--ds-surface)" />}
            {half * 2 + 6 <= w && (
              <text x={px(middle)} y={px(height - h - 5)} textAnchor="middle" fontSize="12" fontWeight={on ? 600 : 400} fill={on ? 'var(--ds-ink)' : 'var(--ds-muted)'} stroke="var(--ds-surface)" strokeWidth="4" paintOrder="stroke" className="tabular-nums">
                {text}
              </text>
            )}
          </g>
        );
      })}
      {gaps.map((g) => {
        const w = x(g.to) - x(g.from) - 6;
        // Beside the stay, on the side with more room, so neither of its edges runs through the words.
        const [start, end] = [x(g.from) + 3, x(g.from) + 3 + w];
        const [a, b] = edges[0] >= end || edges[1] <= start ? [start, end] : edges[0] - start >= end - edges[1] ? [start, Math.max(start, edges[0])] : [Math.min(end, edges[1]), end];
        const words = [...(seek === 'done' && !known.length ? ['no fare known for any month'] : []), ...FARE_GAP[seek]].find((t) => labelWidth(t) * 1.2 + 10 <= b - a);
        return (
          <g key={g.from} data-fare-gap="">
            <rect x={px(x(g.from) + 3)} y={height - 30} width={px(Math.max(4, w))} height="29" fill="none" stroke="var(--ds-faint)" strokeDasharray="3 3" />
            {words && (
              <text x={px((a + b) / 2)} y={height - 11} textAnchor="middle" fontSize="12" fill="var(--ds-muted)" stroke="var(--ds-surface)" strokeWidth="4" paintOrder="stroke">
                {words}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
});

/** Holidays, festivals and closures as marks on their own days; one with room beside it carries its name. */
const EventLane = memo<{ board: TripBoardData; events: readonly EventView[]; frame: LaneFrame; edges: readonly [number, number]; onPick(e: EventView): void; onLook(day: string | null): void }>(function EventLane({ board, events, frame, edges, onPick, onLook }) {
  const [stop, setStop] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const from = board.brief.windowFrom;
  const x = (day: string) => (Math.min(frame.days, Math.max(0, daysBetween(from, day))) / frame.days) * frame.width;
  const placed = events.map((e, i) => {
    const left = x(e.on.from);
    // A date that lasts one day still has a width a finger or an eye can find.
    const w = Math.max(5, x(addDays(e.on.to, 1)) - left);
    const next = events[i + 1] ? x(events[i + 1].on.from) : frame.width + frame.gutter;
    const [a, b] = [left + w + 4, left + w + 8 + labelWidth(e.name) * 1.25];
    // An edge of the stay through a name makes both hard to read. What is on during the stay is named in the reading.
    return { e, left, w, named: b < next - 4 && !edges.some((x) => x > a && x < b), hit: Math.max(w, Math.min(24, next - left)) };
  });
  return (
    <div role="group" aria-label="Holidays and festivals">
      <svg width={frame.width} height="100%" className="absolute inset-0 block" aria-hidden="true">
        <LaneMonths frame={frame} height={44} />
      </svg>
      {placed.map(({ e, left, w, named, hit }, i) => (
        <button
          key={`${e.key}${e.on.from}`}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          // One stop for Tab, the arrows walk along the calendar.
          tabIndex={i === Math.min(stop, placed.length - 1) ? 0 : -1}
          aria-label={`${e.name}, ${formatSpan(e.on.from, e.on.to)}${e.effect ? `. ${e.effect}` : ''}. Go to these dates`}
          onClick={() => onPick(e)}
          onFocus={() => {
            setStop(i);
            onLook(e.on.from);
          }}
          onBlur={() => onLook(null)}
          onKeyDown={(k) => {
            const to = k.key === 'ArrowRight' ? i + 1 : k.key === 'ArrowLeft' ? i - 1 : k.key === 'Home' ? 0 : k.key === 'End' ? placed.length - 1 : null;
            if (to === null || !placed[to]) return;
            k.preventDefault();
            refs.current[to]?.focus();
          }}
          className={cn('absolute inset-y-0 flex items-center gap-1.5 rounded-[var(--ds-radius-sm)] text-left', FOCUS_RING)}
          style={{ left: px(left), minWidth: px(hit) }}
        >
          <span aria-hidden="true" className={cn('h-2 shrink-0 rounded-[var(--ds-radius-sm)]', e.kind === 'holiday' || e.kind === 'closure' ? 'bg-[var(--ds-chart-1)]' : 'bg-[var(--ds-chart-3)]')} style={{ width: px(w) }} />
          {named && <span className="ds-fade-in min-w-0 truncate text-[12px] leading-4 text-[var(--ds-muted)]"><PlaceName>{e.name}</PlaceName></span>}
        </button>
      ))}
    </div>
  );
});

/** What the pointer is over: that day's usual weather, that month's fare, and what is on. */
const RailTip: React.FC<{ board: TripBoardData; day: string; unit: TempUnit; events: readonly EventView[]; months: readonly RailMonth[]; x: number; left: number; top: number; width: number }> = ({ board, day, unit, events, months, x, left, top, width }) => {
  const first = board.brief.stops[0];
  const c = first ? climateFor(board, first.key, { start: day, nights: 0 }) : null;
  const month = months.find((m) => m.month === monthOf(day));
  const on = events.filter((e) => e.on.from <= day && e.on.to >= day);
  const rows: TooltipRow[] = [
    ...(c
      ? [
          { label: 'Day high', value: degreeRange(c.highC.low, c.highC.high, unit) },
          { label: 'Night low', value: degreeRange(c.lowC.low, c.lowC.high, unit) },
          { label: 'Rain', value: rainWords(c.wetShare) }
        ]
      : []),
    ...(first ? [{ label: 'Daylight', value: formatMinutes(daylightHours(first.lat, day) * 60) }] : []),
    { label: month ? `Flights, ${formatMonth(month.month, 'short')}` : 'Flights', value: month?.price ? `from ${formatMoney(month.price.low, month.price.currency)}` : noFare(board) },
    ...on.map((e) => ({ value: e.name }))
  ];
  return (
    // Under the row the stay is held by, never over it.
    <div className="pointer-events-none absolute h-40" style={{ left, top, width }}>
      <ChartTooltip x={x} bounds={{ width, height: 160 }} heading={formatDay(day, 'weekday')} rows={rows} beside className="text-[12px] leading-5" />
    </div>
  );
};

// --------------------------------------------------------------- head ------

const RailHead: React.FC<{ board: TripBoardData; view: TripView; wide: boolean; onWhen(when: TripWhen): void; onStretch(nights: number): void; compare: TripWhen | null; onCompare?(when: TripWhen | null): void; then?: TripView }> = ({ board, view, wide, onWhen, onStretch, compare, onCompare, then }) => {
  const { brief } = board;
  const { end } = view;
  const when: TripWhen = { start: view.when.start, nights: view.when.nights };
  const moved = then && !sameWhen(then.when, when) ? then : null;
  const longest = longestFrom(brief, when.start);
  const kept = !!compare;
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-2', wide ? 'justify-between' : 'justify-start')}>
      <div className={cn('flex min-w-0 items-center gap-1', !wide && 'w-full justify-between')}>
        <div className="min-w-0 pr-2">
          <p data-rail-dates="" className="m-0 text-[length:var(--ds-text-xl)] font-semibold leading-7 tracking-tight tabular-nums sm:text-[length:var(--ds-text-2xl)] sm:leading-8">
            {stayWords(when, wide ? 'long' : 'short')}
          </p>
          <p className={cn('m-0 text-[13px] leading-5 tabular-nums text-[var(--ds-muted)]', WRAP_TEXT)}>
            {moved ? (
              <>
                {wide ? `${weekdayOf(when.start)} to ${weekdayOf(end)}. ` : null}Changes are against{' '}
                <button type="button" title="Go back to these dates" onClick={() => onWhen({ start: moved.when.start, nights: moved.when.nights })} className={cn('rounded-[var(--ds-radius-sm)] text-[var(--ds-ink)] underline decoration-[var(--ds-control-border)] underline-offset-4 transition-[text-decoration-color] duration-[var(--ds-motion-medium)] hover:decoration-[var(--ds-ink)]', FOCUS_RING)}>
                  {formatSpan(moved.when.start, moved.end)}
                </button>
              </>
            ) : `${weekdayOf(when.start)} to ${weekdayOf(end)}`}
          </p>
        </div>
        <div className="flex shrink-0">
          <IconButton label="A day earlier" disabled={when.start <= brief.windowFrom} onClick={() => onWhen({ ...when, start: addDays(when.start, -1) })}>
            <ChevronLeft className="size-4" />
          </IconButton>
          <IconButton label="A day later" disabled={when.start >= lastStart(brief, when.nights)} onClick={() => onWhen({ ...when, start: addDays(when.start, 1) })}>
            <ChevronRight className="size-4" />
          </IconButton>
        </div>
      </div>
      <div className={cn('flex flex-wrap items-center', wide ? 'gap-2' : 'gap-1.5')}>
        <Nights nights={when.nights} longest={longest} onChange={onStretch} />
        <ExactDates board={board} when={when} end={end} wide={wide} onWhen={onWhen} />
        {onCompare && (
          <Button
            variant="outline"
            size="sm"
            title={kept ? undefined : 'Keep these dates, move the slider, and see what changes'}
            onClick={() => onCompare(kept ? null : when)}
          >
            {kept ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
            {kept ? 'Stop comparing' : wide ? 'Keep to compare' : 'Compare'}
          </Button>
        )}
      </div>
    </div>
  );
};

/** The length of the stay, one night at a time. */
const Nights: React.FC<{ nights: number; longest: number; onChange(nights: number): void }> = ({ nights, longest, onChange }) => (
  <div role="group" aria-label="Nights away" className={cn('inline-flex items-center border border-[var(--ds-hairline)]', RADIUS_CONTROL)}>
    <IconButton label="One night less" size="sm" disabled={nights <= 1} onClick={() => onChange(nights - 1)}>
      <Minus className="size-4" />
    </IconButton>
    <span className="min-w-[3.5rem] text-center text-[13px] font-medium tabular-nums leading-5">{nightsWords(nights)}</span>
    <IconButton label="One night more" size="sm" disabled={nights >= longest} onClick={() => onChange(nights + 1)}>
      <Plus className="size-4" />
    </IconButton>
  </div>
);

/** The dates typed or picked in a calendar, for someone who already knows them. */
const ExactDates: React.FC<{ board: TripBoardData; when: TripWhen; end: string; wide: boolean; onWhen(when: TripWhen): void }> = ({ board, when, end, wide, onWhen }) => {
  const { windowFrom, windowTo } = board.brief;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <CalendarDays aria-hidden="true" />
          {wide ? 'Exact dates' : 'Dates'}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Exact dates" className="flex flex-col gap-4">
        <DayField label="First day away" value={when.start} min={windowFrom} max={lastStart(board.brief, 1)} onDay={(start) => onWhen({ start, nights: Math.min(when.nights, longestFrom(board.brief, start)) })} />
        <DayField label="Day you come home" value={end} min={addDays(when.start, 1)} max={endOf({ start: when.start, nights: longestFrom(board.brief, when.start) })} onDay={(day) => onWhen({ start: when.start, nights: daysBetween(when.start, day) })} />
        <p className="m-0 text-[12px] leading-5 text-[var(--ds-muted)]">{`This board covers ${formatDay(windowFrom, 'full')} to ${formatDay(windowTo, 'full')}.`}</p>
      </PopoverContent>
    </Popover>
  );
};

const DayField: React.FC<{ label: string; value: string; min: string; max: string; onDay(day: string): void }> = ({ label, value, min, max, onDay }) => {
  // What is being typed. A half typed year is not a date to move the board to.
  const [draft, setDraft] = useState<string | null>(null);
  const out = draft !== null && draft.length === 10 && !draft.startsWith('0') && (draft < min || draft > max);
  return (
    <Field label={label} error={out ? `Choose a day from ${formatDay(min, 'full')} to ${formatDay(max, 'full')}` : undefined}>
      <Input
        type="date"
        value={draft ?? value}
        min={min}
        max={max}
        onChange={(e) => {
          const day = e.target.value;
          const fits = day >= min && day <= max && day.length === 10;
          setDraft(fits ? null : day);
          if (fits && day !== value) onDay(day);
        }}
        onBlur={() => setDraft(null)}
      />
    </Field>
  );
};

// -------------------------------------------------------- suggestions ------

/** Dates worth looking at, each with what it is based on. Resting on one shows where it is on the rail. */
const Suggestions: React.FC<{ board: TripBoardData; view: TripView; when: TripWhen; unit: TempUnit; wide: boolean; onPick(s: TripSuggestion): void; onLook(when: TripWhen | null): void }> = ({ board, view: moving, when, unit, wide, onPick, onLook }) => {
  // Every week of the window is weighed for these, so not at every step of a drag.
  const view = useRested(moving, board);
  const now = view.when;
  const list = useMemo(() => suggestWhen(board, now.nights, now), [board, now]);
  const fares = useMemo(() => railMonths(board).filter((m) => m.price), [board]);
  if (!list.length) return null;
  const words = (s: TripSuggestion): [string, string] => {
    if (s.kind === 'cheapest' && s.price) {
      const alike = fares.filter((m) => m.price!.basis === s.price!.basis && m.price!.currency === s.price!.currency).length;
      const kind = s.price.basis === 'estimate' ? 'an estimated fare' : s.price.basis === 'seen' ? 'a fare found when checked' : `a ${s.price.basis === 'live' ? 'live' : BASIS_WORDS[s.price.basis]} fare`;
      if (s.own) return [`Your dates have the lowest fare, from ${formatMoney(s.own.low, s.own.currency)}`, `${s.month === monthOf(now.start) ? `${formatMonth(s.month)} is the lowest month too` : `The lowest month is ${formatMonth(s.month)}`}, from ${formatMoney(s.price.low, s.price.currency)}, ${BASIS_WORDS[s.price.basis]}`];
      return [`Cheapest month: ${formatMonth(s.month)}, from ${formatMoney(s.price.low, s.price.currency)}`, alike > 1 ? `The lowest of ${alike} months with ${kind}` : `The only month with ${kind}`];
    }
    if (s.kind === 'weather' && s.climate) {
      const { climate: best, than } = s;
      const mine = view.climate[0];
      // The weeks are weighed by past years. Beside a forecast of their own days that has to be said.
      const usual = mine?.from === 'forecast' ? 'In past years: ' : '';
      if (s.already) return ['No week of these months has clearly better weather', mine ? `Your dates: highs of ${degreeRange(mine.highC.low, mine.highC.high, unit)}, rain on ${rainWords(mine.wetShare)}` : 'Your dates are about as good as any'];
      const place = board.brief.stops.find((p) => p.key === s.placeKey)?.name;
      // Said against the dates they have, and only what really differs.
      const gains = than ? [
        Math.abs(best.wetShare - than.wetShare) >= 0.05 ? `rain on ${rainWords(best.wetShare)}, not ${rainWords(than.wetShare)}` : null,
        Math.abs(best.highC.mid - than.highC.mid) >= 2 ? `highs of ${degreeRange(best.highC.low, best.highC.high, unit)}, not ${degreeRange(than.highC.low, than.highC.high, unit)}` : null
      ].filter((w): w is string => !!w).join('. ') : `highs of ${degreeRange(best.highC.low, best.highC.high, unit)}, rain on ${rainWords(best.wetShare)}`;
      const say = usual ? gains.replace('. ', ', ') : gains.replace(/(^|\. )([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
      return [`Better weather${place ? ` in ${place}` : ''}: ${partOfMonth(s.when.start)} ${formatMonth(s.month)}`, `${usual}${say}`];
    }
    const mood = board.moods.find((m) => m.month === Number(s.month.slice(5)));
    const source = mood && board.sources.find((x) => mood.src.includes(x.key));
    return [`Quietest: ${formatMonth(s.month)}`, mood?.text ?? (source ? `Fewest visitors, says ${siteOf(source)}` : 'Fewest visitors')];
  };
  return (
    <ul aria-label="Dates worth looking at" className={cn('m-0 mt-3 list-none border-t border-[var(--ds-hairline-soft)] p-0', wide ? 'grid' : 'flex flex-col')} style={wide ? { gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))` } : undefined}>
      {list.map((s, i) => {
        const [title, basis] = words(s);
        const here = sameWhen(s.when, when);
        return (
          <li key={s.kind} className={cn('flex', i > 0 && (wide ? 'border-l border-[var(--ds-hairline-soft)]' : 'border-t border-[var(--ds-hairline-soft)]'))}>
            {s.already ? (
              <p className={cn('m-0 flex w-full flex-col justify-start py-2', wide && 'px-4', i === 0 && 'pl-0')}>
                <span className="text-[13px] font-medium leading-5">{title}</span>
                <span className="text-[12px] leading-4 tabular-nums text-[var(--ds-muted)]">{basis}</span>
              </p>
            ) : (
            <button
              type="button"
              aria-pressed={here}
              onClick={() => {
                onLook(null);
                onPick(s);
              }}
              onPointerEnter={(e) => e.pointerType !== 'touch' && onLook(s.when)}
              onPointerLeave={() => onLook(null)}
              onFocus={() => onLook(s.when)}
              onBlur={() => onLook(null)}
              className={cn('group/when flex w-full flex-col justify-start py-2 text-left', wide && 'px-4', i === 0 && 'pl-0', DENSITY.coarse, FOCUS_RING)}
            >
              <span className={cn('text-[13px] leading-5 tabular-nums underline decoration-[var(--ds-control-border)] underline-offset-4 transition-[text-decoration-color] duration-[var(--ds-motion-medium)] group-hover/when:decoration-[var(--ds-ink)]', here ? 'font-semibold no-underline' : 'font-medium')}>{title}</span>
              <span className="text-[12px] leading-4 tabular-nums text-[var(--ds-muted)]">{basis}</span>
            </button>
            )}
          </li>
        );
      })}
    </ul>
  );
};

/** Where the lanes come from, in one line of words with their sources. */
const Basis: React.FC<{ board: TripBoardData; /** The boxes of the months without a fare are too narrow to say so themselves. */ dashed: boolean; climate: { years?: string; src: readonly string[]; ahead: boolean; caution?: string } | null }> = ({ board, dashed, climate }) => {
  const place = board.brief.stops[0]?.name;
  const past = board.climate.find((c) => c.placeKey === board.brief.stops[0]?.key);
  const fares = board.monthPrices.filter((p) => p.what === 'flight');
  const covers = [...new Set(fares.map((p) => plainCovers(p.covers)).filter(Boolean))];
  return (
    <p className="m-0 mt-2 text-pretty text-[12px] leading-5 text-[var(--ds-muted)]">
      {past && (
        <>
          {climate?.ahead ? 'These dates have a real forecast. The bands are' : 'Weather is'} what is usual in {place}, from {past.years}: 8 days in 10 fell inside the bands. {past.caution ? `${past.caution} ` : ''}
          <SourceMarks src={climate?.ahead ? [...new Set([...climate.src, ...past.src])] : past.src} sources={board.sources} />{' '}
        </>
      )}
      {fares.length > 0 && (
        <>
          Fares are by month{covers.length === 1 ? `, ${covers[0]}` : ''}. <SourceMarks src={[...new Set(fares.flatMap((p) => p.src))]} sources={board.sources} />{' '}
          {dashed ? 'A dashed box is a month without a fare. ' : null}
        </>
      )}
      Daylight is worked out from the latitude.
    </p>
  );
};

/** The same window as a table, for someone who cannot see the drawing. */
const RailTable = memo<{ months: readonly RailMonth[]; board: TripBoardData; unit: TempUnit }>(function RailTable({ months, board, unit }) {
  const id = useId();
  const past = board.climate.find((c) => c.placeKey === board.brief.stops[0]?.key);
  return (
    // A table is as wide as its words whatever width it is given, so the box around it is what hides it.
    <div className="sr-only">
    <table aria-labelledby={id}>
      <caption id={id}>The window month by month</caption>
      <thead>
        <tr>
          <th scope="col">Month</th>
          <th scope="col">Usual day high</th>
          <th scope="col">Usual night low</th>
          <th scope="col">Days with rain</th>
          <th scope="col">Flights from</th>
        </tr>
      </thead>
      <tbody>
        {months.map((m) => {
          const w = past?.weeks.find((k) => k.week === weekOf(`${m.month}-15`));
          return (
            <tr key={m.month}>
              <th scope="row">{formatMonth(m.month, 'long', true)}</th>
              <td>{w ? degreeRange(w.highC.low, w.highC.high, unit) : noWeather(board)}</td>
              <td>{w ? degreeRange(w.lowC.low, w.lowC.high, unit) : noWeather(board)}</td>
              <td>{w ? rainWords(w.wet) : noWeather(board)}</td>
              <td>{m.price ? `${formatMoney(m.price.low, m.price.currency)}, ${monthBasis(m.price, board.brief.nights, true)}` : noFare(board)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
    </div>
  );
});
