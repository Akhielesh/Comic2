// The trip day by day, on the dates the slider stands on. Every stop carries what is true of that date: whether it is
// open, what it costs, how far it is from the stop before. A day can be marked, noted on, and sent to the chat to be
// changed; there is no dragging, because the hops between stops are measured and a drag would make them wrong.
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Bike, Bus, CalendarDays, Car, Check, ChevronDown, Footprints, MessageSquare, Plane, Ship, TrainFront } from 'lucide-react';
import type { TripBoardData, TripMode, TripPlace } from '../../../shared/trip/types';
import { legView, matchWords, MAYBE_LATER, nightsAt, visitsOf } from './listModel';
import { addDays, bedWhen, roomFits } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { Button, Collapse, LiveDot, Popover, PopoverContent, PopoverTrigger, Textarea } from '../../ds';
import { useWidgetView } from '../artifacts/kit';
import { DENSITY, FOCUS_RING, FONT_DISPLAY, HEADING, RADIUS_CONTROL, RADIUS_PANEL, WRAP_TEXT } from '../studioDesign';
import { useAskChat } from './askChat';
import { askForDay, askForFit, askForFree, DAY_ASKS, dayPlan, daysDraft, hopWords, PART_WORDS, type DayItemView, type DayRow, type DayView } from './boardDays';
import { chapterPhotos, readPhoto, type Photo } from './boardPhotos';
import { dietWords } from './boardFacts';
import type { Reading, TripSectionProps } from './contract';
import { formatDay, formatMinutes, formatMonth, formatSpan, nameInLine } from './format';
import { BODY, BODY_QUIET, Fact, ItemMarks, Links, PriceLine, PutAway, QUIET, Section, Sources, TextButton } from './listParts';
import { PlaceName } from './PlaceName';
import { CreditOnPhoto, PhotoCredit, PhotoSet, PlacePhoto } from './PlacePhoto';
import { nightsWords } from './railModel';
import { dayAnchor } from './StopStrip';
import { degreeRange, useTempUnit } from './temperature';
import { stopNumbers } from './tripMap.model';

const MODE_ICON: Record<TripMode, typeof Car> = {
  flight: Plane, train: TrainFront, metro: TrainFront, bus: Bus, shuttle: Bus, taxi: Car, rideshare: Car, car: Car, ferry: Ship, walk: Footprints, bike: Bike
};

/** What the plan says about a kitchen, in the words of the food list's own scale. */
const MATCH_WORDS = { all: 'The whole kitchen fits your diet', marked: 'Marks the dishes that fit your diet', said: 'Said to cook for your diet', ask: 'Ask about your diet before you go' } as const;

// On a phone the part of the day stands over the stop, so the words get the width.
const ROW = 'grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2.5 [@container(min-width:26rem)]:grid-cols-[4.25rem_1.25rem_minmax(0,1fr)]';
const ASIDE = 'hidden [@container(min-width:26rem)]:block';

// ---------------------------------------------------------------- pieces ------

/** The line down a day, with a mark for every stop on it. `past`: the reader has come this far, so the line is ink to here. */
const Rail: React.FC<{ stop?: boolean; first?: boolean; last?: boolean; on?: boolean; focused?: boolean; n?: number; past?: boolean; onward?: boolean }> = ({ stop, first, last, on, focused, n, past = false, onward = false }) => {
  const ends = cn(first ? 'top-3' : 'top-0', last ? 'h-3' : 'bottom-0', first && last && 'hidden');
  // At the stop the reader is at, the ink ends in its mark.
  const inked = cn('absolute w-0.5 origin-top bg-[var(--ds-ink)] transition-transform duration-[var(--ds-motion-panel)] ease-[var(--ds-ease)] motion-reduce:transition-none', first ? 'top-3' : 'top-0', !onward && stop ? 'h-3' : last ? 'h-3' : 'bottom-0', first && (last || !onward) && 'hidden', past ? 'scale-y-100' : 'scale-y-0');
  return (
    <span aria-hidden="true" className="relative flex justify-center">
      <span className={cn('absolute w-px bg-[var(--ds-hairline)]', ends)} />
      <span data-trail={past || undefined} className={inked} />
      {stop ? (
        <span
          className={cn(
            'relative rounded-full border transition-[background-color,border-color,color,box-shadow] duration-[var(--ds-motion-medium)] motion-reduce:transition-none',
            // The number is the one on the map.
            n ? 'mt-px grid size-5 place-items-center text-[12px] font-semibold leading-none tabular-nums' : 'mt-1.5 size-2.5',
            on || focused || past ? 'border-[var(--ds-ink)] bg-[var(--ds-ink)] text-[var(--ds-canvas)]' : 'border-[var(--ds-control-border)] bg-[var(--ds-surface)] text-[var(--ds-ink)]',
            focused && 'shadow-[0_0_0_3px_var(--ds-active)]'
          )}
        >
          {n}
        </span>
      ) : null}
    </span>
  );
};

type Shared = Pick<TripSectionProps, 'board' | 'view' | 'edits' | 'mode' | 'focused' | 'onFocusItem'>;

const Stop: React.FC<Shared & { stop: DayItemView; part: string | null; n?: number; first: boolean; last: boolean; /** The reader is at this stop or past it; `onward`: past it. */ past: boolean; onward: boolean }> = ({ stop, part, n, first, last, past, onward, board, view, edits, focused, onFocusItem }) => {
  const { item, leg, option, food } = stop;
  const [open, setOpen] = useState(false);
  const body = useId();
  const picky = !!dietWords(board.brief);
  const ref = item.ref ?? item.key;
  const lit = focused === ref;
  const picked = edits.picked.has(stop.key) || (!!option && edits.picked.has(option.key));
  const note = edits.notes[stop.key];
  // A fare to the first stop follows the month on the slider, as it does in the list of ways to get there.
  const fare = leg && option ? legView(leg, board, view).rows.find((r) => r.option.key === option.key) : undefined;
  const price = fare?.price ?? stop.price;
  const kind = leg ? undefined : stop.kind;
  const facts = [
    // "Sintra, day trip": a kind after a name is in the middle of a sentence. A cuisine keeps its capital.
    stop.name && nameInLine(stop.name), kind && stop.name && !food ? kind.charAt(0).toLowerCase() + kind.slice(1) : kind,
    stop.minutes ? `${leg ? '' : 'about '}${formatMinutes(stop.minutes)}` : null,
    leg && leg.options.length > 1 ? `${leg.options.length - 1} other ${leg.options.length === 2 ? 'way' : 'ways'}` : null
  ].filter((f): f is string => !!f);
  const more = !!(stop.why || stop.book || stop.links.length || food?.matchWhy || (leg && leg.options.length > 1) || edits.pick || edits.hide || edits.note || note);
  const title = (
    <span className={cn('min-w-0 text-[length:var(--ds-text-base)] font-medium leading-5 text-[var(--ds-ink)]', WRAP_TEXT)}>
      {stop.time ? <span data-suggested="" className="font-normal tabular-nums text-[var(--ds-muted)]">{`${stop.time}, `}</span> : null}
      {stop.meal ? <span className="font-normal text-[var(--ds-muted)]">{`${stop.time ? stop.meal.toLowerCase() : stop.meal}: `}</span> : null}
      {stop.title}
    </span>
  );

  return (
    <li
      data-trip-stop={ref}
      data-stop-key={item.key}
      onMouseEnter={() => onFocusItem?.(ref)}
      onMouseLeave={() => onFocusItem?.(null)}
      onFocus={() => onFocusItem?.(ref)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onFocusItem?.(null);
      }}
    >
      {item.hop ? (
        <div className={ROW}>
          <span className={ASIDE} />
          <Rail past={past} onward />
          <p className={cn(QUIET, 'm-0 flex items-center gap-1.5 py-1.5 tabular-nums')}>
            {React.createElement(MODE_ICON[item.hop.mode], { 'aria-hidden': true, className: 'size-3.5 shrink-0' })}
            {hopWords(item.hop)}
          </p>
        </div>
      ) : null}
      <div className={ROW}>
        <span className={cn(QUIET, ASIDE, 'pt-[0.1875rem] text-end')}>{part}</span>
        <Rail stop first={first && !item.hop} last={last && !open} on={picked} focused={lit} n={n} past={past} onward={onward} />
        <div className={cn('min-w-0', last ? 'pb-1' : 'pb-4')}>
          <div className="flex min-w-0 items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              {part ? <p className={cn(QUIET, 'm-0 [@container(min-width:26rem)]:hidden')}>{part}</p> : null}
              {more ? (
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={body}
                  onClick={() => setOpen((v) => !v)}
                  className={`${cn('group/stop -mx-1.5 -my-0.5 inline-flex max-w-full items-start gap-1 px-1.5 py-0.5 text-start coarse:-my-3 coarse:py-3', RADIUS_CONTROL, DENSITY.coarse, 'hover:bg-[var(--ds-hover)]')} ${FOCUS_RING}`}
                >
                  {title}
                  <ChevronDown aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0 text-[var(--ds-muted)] transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', open && 'rotate-180')} />
                </button>
              ) : title}
              {/* What is known about the stop, on as few lines as it takes. A closed door keeps its own line. */}
              <div className={cn(BODY, WRAP_TEXT, 'flex min-w-0 flex-wrap items-baseline gap-x-4 tabular-nums text-[var(--ds-muted)] empty:hidden')}>
                {stop.clock ? <span className="min-w-0 font-medium text-[var(--ds-ink)]">{stop.clock}</span> : null}
                {facts.length ? <span className="min-w-0">{facts.join(', ')}</span> : null}
                {stop.hours ? (
                  <span className={cn('min-w-0', stop.hours.closed && 'flex basis-full items-start gap-1.5 font-medium text-[var(--ds-ink)]')}>
                    {stop.hours.closed ? <AlertTriangle aria-hidden="true" className="mt-[0.1875rem] size-3.5 shrink-0" /> : null}
                    <span className="min-w-0"><Fact src={stop.src} sources={board.sources} fact={stop.hours.text}>{stop.hours.text}</Fact></span>
                  </span>
                ) : null}
                {food && picky ? <span className="min-w-0">{MATCH_WORDS[food.match]}</span> : null}
                {price ? <PriceLine price={price} sources={board.sources} board={board} prefix={fare?.month ? `In ${formatMonth(fare.month)}` : undefined} stale={fare ? fare.stale : !!stop.stay && roomFits(price, board.brief, stop.stay.placeKey, bedWhen(view.when)) === false} /> : null}
              </div>
              {stop.note ? <p className={cn(BODY, WRAP_TEXT, 'm-0')}>{stop.note}</p> : null}
              {note && !open ? <p className={cn(BODY, WRAP_TEXT, 'm-0')}><span className="text-[var(--ds-muted)]">Your note: </span>{note}</p> : null}
            </div>
          </div>
          {more ? (
            <Collapse open={open} id={body}>
              <div className="space-y-2 pt-2">
                {stop.why ? <p className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[60ch]')}><Fact src={stop.src} sources={board.sources} fact={stop.why}>{stop.why}</Fact></p> : null}
                {stop.book ? <p className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[60ch]')}><Fact src={stop.book.src} sources={board.sources} fact={stop.book.text}>{stop.book.text}</Fact></p> : null}
                {food?.matchWhy ? <p className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[60ch] text-[var(--ds-muted)]')}><Fact src={food.src} sources={board.sources} fact={matchWords(food.matchWhy)}>{matchWords(food.matchWhy)}</Fact></p> : null}
                {leg && leg.options.length > 1 ? (
                  <ul className={cn(BODY, 'm-0 list-none space-y-0.5 p-0 text-[var(--ds-muted)]')}>
                    {leg.options.filter((o) => o.key !== option?.key).map((o) => (
                      <li key={o.key} className={cn(WRAP_TEXT, 'tabular-nums')}>
                        <Fact src={o.src} sources={board.sources}><PlaceName>{o.name}</PlaceName>{o.minutes ? `, ${formatMinutes(o.minutes)}` : null}</Fact>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <div className="flex min-w-0 flex-1 basis-48 flex-wrap items-center gap-x-4 gap-y-0.5">
                    <Links links={stop.links} />
                    <Sources src={[...stop.src, ...(price?.src ?? []), ...(stop.book?.src ?? [])]} sources={board.sources} fact={stop.name ?? item.title} />
                  </div>
                  <ItemMarks itemKey={option ? option.key : stop.key} name={option ? option.name : item.title} edits={option ? { ...edits, hide: undefined, note: undefined } : edits} />
                </div>
              </div>
            </Collapse>
          ) : null}
        </div>
      </div>
    </li>
  );
};

/** One question to the chat about one day: a common one in a press, or the person's own words. */
const AskDay: React.FC<{ board: Shared['board']; day: DayView }> = ({ board, day }) => {
  const { ask: askChat, said } = useAskChat();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const box = useId();
  const send = (ask: string) => {
    askChat(askForDay(board, day, ask));
    setOpen(false);
    setText('');
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={`Change day ${day.n}`} className="-me-2 px-2 text-[13px] text-[var(--ds-muted)] hover:text-[var(--ds-ink)]">
          {said ? <Check aria-hidden="true" /> : <MessageSquare aria-hidden="true" />}
          {said ?? 'Change'}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label={`Ask for a change to day ${day.n}`} className="w-80 p-3">
        <p className={cn(BODY, 'm-0 font-medium')}>Ask the chat to change {formatDay(day.date, 'weekday')}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {DAY_ASKS.map((a) => <Button key={a.label} variant="outline" size="sm" onClick={() => send(a.ask)}>{a.label}</Button>)}
        </div>
        <form
          className="mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) send(text);
          }}
        >
          <label htmlFor={box} className={cn(QUIET, 'block')}>Or say it in your own words</label>
          <Textarea
            id={box}
            value={text}
            rows={2}
            maxLength={400}
            className="mt-1"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (text.trim()) send(text);
              }
            }}
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className={QUIET}>The other days stay as they are.</span>
            <Button type="submit" size="sm" disabled={!text.trim()}>Send to chat</Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
};

/** The day of the week and the date: what a person looks for first when they read a plan. */
const DateMark: React.FC<{ date: string; n: number; wide: boolean }> = ({ date, n, wide }) => {
  const [weekday, ...rest] = formatDay(date, 'weekday').split(/[ ,]+/);
  return (
    <div className={cn('min-w-0', wide ? '[@container(min-width:40rem)]:sticky [@container(min-width:40rem)]:top-[calc(var(--trip-top,0px)+4.5rem)]' : undefined)}>
      <p className={cn(QUIET, 'm-0')}>{`Day ${n}`}</p>
      <p className={cn(FONT_DISPLAY, 'm-0 text-[length:var(--ds-text-lg)] font-semibold leading-6 tracking-tight tabular-nums text-[var(--ds-ink)]')}>{`${weekday} ${rest.join(' ')}`}</p>
    </div>
  );
};

/** What begins on this day of the plan. A festival that goes on is told once, with its last day, not again every day. */
const newOn = (day: DayView, before: DayView | undefined): { key: string; name: string; effect?: string; src: string[] }[] =>
  day.events
    .filter((e) => !before?.events.some((b) => b.key === e.key))
    .map((e) => ({ key: e.key, name: e.on.to > day.date ? `${e.name}, until ${formatDay(e.on.to)}` : e.name, effect: e.effect, src: e.src }));

const airWords = (air: NonNullable<DayView['air']>): string => `${air.ground ? 'On the way. You arrive on' : 'In the air. You land on'} ${formatDay(air.until, 'weekday')}.${air.stuck ? ' What is planned here needs another day.' : ''}`;

/** `town` is said where no heading over the days says it already. `maybeLater`: nothing says for certain which day they land. */
const DayHead: React.FC<{ day: DayView; before?: DayView; board: Shared['board']; town: boolean; maybeLater: boolean }> = ({ day, before, board, town, maybeLater }) => {
  const [unit] = useTempUnit();
  const { forecast } = day;
  const events = newOn(day, before);
  return (
    <>
      <h4 className={cn('m-0 text-[length:var(--ds-text-base)] font-semibold leading-6 text-[var(--ds-ink)]', WRAP_TEXT)}>{day.day.title}</h4>
      {(town && day.place) || forecast ? (
        <p className={cn(BODY, WRAP_TEXT, 'm-0 tabular-nums text-[var(--ds-muted)]')}>
          {town ? day.place?.name : null}
          {forecast ? (
            <>
              {town && day.place ? ', ' : null}
              <Fact src={forecast.src} sources={board.sources}>{`${town && day.place ? 'forecast' : 'Forecast'} ${degreeRange(forecast.lowC, forecast.highC, unit)}${forecast.rainChance === undefined ? '' : `, ${Math.round(forecast.rainChance)}% chance of rain`}`}</Fact>
            </>
          ) : null}
        </p>
      ) : null}
      {day.air || maybeLater ? (
        <p className={cn(BODY, WRAP_TEXT, 'm-0 flex items-start gap-1.5')}>
          <Plane aria-hidden="true" className="mt-[0.1875rem] size-3.5 shrink-0 text-[var(--ds-muted)]" />
          <span className="min-w-0">{day.air ? airWords(day.air) : MAYBE_LATER}</span>
        </p>
      ) : null}
      {events.map((e) => (
        <p key={e.key} className={cn(BODY, WRAP_TEXT, 'm-0 flex items-start gap-1.5')}>
          <CalendarDays aria-hidden="true" className="mt-[0.1875rem] size-3.5 shrink-0 text-[var(--ds-muted)]" />
          <span className="min-w-0">
            <Fact src={e.src} sources={board.sources} className="font-medium"><PlaceName>{e.name}</PlaceName></Fact>
            {e.effect ? <span className="text-[var(--ds-muted)]">{`. ${e.effect}`}</span> : null}
          </span>
        </p>
      ))}
    </>
  );
};

/**
 * The pictures of the places of one day, in its order, with the numbers they have in the plan and on the map: a row over
 * the list of stops, or, when there is only one, beside it.
 */
const DayPhotos: React.FC<{ day: DayView; numbers: ReadonlyMap<string, number>; focused?: string | null; onFocusItem?(key: string | null): void; children: React.ReactNode }> = ({ day, numbers, focused, onFocusItem, children }) => {
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const seen = new Set<string>();
  const shown = day.items.flatMap((i) => {
    const photo = readPhoto(i.image);
    if (!photo || seen.has(photo.src) || gone.has(photo.src)) return [];
    seen.add(photo.src);
    return [{ view: i, photo, ref: i.item.ref ?? i.item.key }];
  });
  const alone = shown.length === 1;
  if (!shown.length) return <>{children}</>;
  return (
    <div className={cn(alone && 'grid min-w-0 gap-x-6 [@container(min-width:50rem)]:grid-cols-[minmax(0,1fr)_minmax(0,15rem)]')}>
    <PhotoSet label={`Pictures of day ${day.n}`} photos={shown.map((s) => ({ name: s.view.name ?? s.view.title, image: s.photo }))}>
      <ul aria-label={`Pictures of day ${day.n}`} className={cn('relative -mx-1 mb-4 mt-3 flex list-none snap-x scroll-px-1 gap-3 overflow-x-auto overscroll-x-contain px-1 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', alone && '[@container(min-width:50rem)]:order-last [@container(min-width:50rem)]:mt-0')}>
        {shown.map(({ view, photo, ref }) => {
          const n = numbers.get(view.item.key);
          const name = view.name ?? view.title;
          return (
            <li key={photo.src} onMouseEnter={() => onFocusItem?.(ref)} onMouseLeave={() => onFocusItem?.(null)} className="w-[min(15rem,72vw)] shrink-0 snap-start">
              <figure className="m-0">
                <PlacePhoto photo={photo} name={name} className={cn('aspect-[3/2] transition-shadow duration-[var(--ds-motion-medium)] motion-reduce:transition-none', focused === ref && 'shadow-[0_0_0_2px_var(--ds-ink)]')} onGone={() => setGone((was) => new Set(was).add(photo.src))} />
                <figcaption className={cn(QUIET, WRAP_TEXT, 'mt-1')}>
                  <span className="block text-[13px] font-medium leading-5 text-[var(--ds-ink)]">{n ? <span className="tabular-nums">{`${n}. `}</span> : null}<PlaceName>{name}</PlaceName></span>
                  <PhotoCredit photo={photo} />
                </figcaption>
              </figure>
            </li>
          );
        })}
      </ul>
    </PhotoSet>
    <div className="min-w-0">{children}</div>
    </div>
  );
};

const Stops: React.FC<Shared & { day: DayView; /** The stop the reader has come to by scrolling. */ here?: string | null }> = ({ day, here, ...rest }) => {
  const numbers = stopNumbers(day);
  // The pointer or the keyboard says it first, then the scroll. The trail runs from the first stop to there.
  const lit = day.items.findIndex((i) => rest.focused && (i.item.ref ?? i.item.key) === rest.focused);
  const at = lit >= 0 ? lit : here ? day.items.findIndex((i) => i.item.key === here) : -1;
  return (
    <>
      <DayPhotos day={day} numbers={numbers} focused={rest.focused} onFocusItem={rest.onFocusItem}>
      {day.items.length ? (
        <ol className="m-0 list-none p-0">
          {day.items.map((stop, i) => (
            <Stop
              key={stop.item.key}
              {...rest}
              stop={stop}
              n={numbers.get(stop.item.key)}
              part={day.items[i - 1]?.part === stop.part ? null : PART_WORDS[stop.part]}
              first={i === 0}
              last={i === day.items.length - 1}
              past={i <= at}
              onward={i < at}
            />
          ))}
        </ol>
      ) : <p className={cn(QUIET, 'm-0')}>Everything on this day is put away.</p>}
      </DayPhotos>
      <PutAway items={day.away.map((i) => ({ key: i.key, name: i.item.title }))} edits={rest.edits} />
    </>
  );
};

const DAY_GRID = 'grid min-w-0 gap-x-6 gap-y-2 [@container(min-width:40rem)]:grid-cols-[7.5rem_minmax(0,1fr)]';

const DayBlock: React.FC<Shared & { day: DayView; before?: DayView; ask: boolean; here?: string | null; town: boolean }> = ({ day, before, ask, here, town, ...rest }) => (
  <article data-day-n={day.n} aria-label={`Day ${day.n}, ${formatDay(day.date, 'weekday')}`} className={cn(DAY_GRID, 'py-4 first:pt-1')}>
    <DateMark date={day.date} n={day.n} wide />
    <div className="min-w-0">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0 flex-1"><DayHead day={day} before={before} board={rest.board} town={town} maybeLater={day.n === 1 && rest.view.landing?.days === null} /></div>
        {ask ? <AskDay board={rest.board} day={day} /> : null}
      </div>
      <div className="mt-3"><Stops day={day} here={here} {...rest} /></div>
    </div>
  </article>
);

/** One line a day in a chat answer; a press opens that day in place. */
const FoldedDay: React.FC<Shared & { day: DayView; before?: DayView; ask: boolean; open: boolean; onToggle(): void }> = ({ day, before, ask, open, onToggle, ...rest }) => {
  const body = useId();
  const closed = day.items.filter((i) => i.hours?.closed).length;
  const extra = [day.air ? airWords(day.air).replace(/\.$/, '') : null, ...newOn(day, before).map((e) => e.name), closed ? `${closed} closed that day` : null].filter(Boolean).join(', ');
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={body}
        onClick={onToggle}
        className={`${cn('-mx-2 grid w-[calc(100%+1rem)] min-w-0 grid-cols-[5.75rem_minmax(0,1fr)_auto] items-baseline gap-x-4 px-2 py-2 text-start hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, DENSITY.coarse)} ${FOCUS_RING}`}
      >
        <span className={cn(BODY, 'tabular-nums text-[var(--ds-muted)]')}>{formatDay(day.date, 'weekday')}</span>
        <span className={cn(BODY, WRAP_TEXT)}>
          <span className="font-medium">{day.day.title}</span>
          {extra ? <span className="text-[var(--ds-muted)]">{`. ${extra}`}</span> : null}
        </span>
        <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 self-center text-[var(--ds-muted)] transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
      <Collapse open={open} id={body}>
        <div className="pb-3 pt-1">
          <Stops day={day} {...rest} />
          {ask ? <div className="mt-1 ps-[1.375rem] [@container(min-width:26rem)]:ps-[6.25rem]"><AskDay board={rest.board} day={day} /></div> : null}
        </div>
      </Collapse>
    </div>
  );
};

/** A request in one press, at the end of a line of words. */
const AskLine: React.FC<{ words: string; text: string; className?: string }> = ({ words, text, className }) => {
  const { ask, said } = useAskChat();
  return said ? <span className={cn(QUIET, 'inline-flex items-center gap-1 text-[var(--ds-ink)]', className)}><Check aria-hidden="true" className="size-3.5" />{said}</span> : <TextButton className={className} onClick={() => ask(text)}>{words}</TextButton>;
};

const FreeDays: React.FC<{ row: Extract<DayRow, { kind: 'free' }>; board: Shared['board']; view: Shared['view']; mode: Shared['mode']; ask: boolean }> = ({ row, board, view, mode, ask }) => {
  const lands = view.when.lands ?? 0;
  const air = lands >= row.to;
  const dates = row.from === row.to ? formatDay(row.dates[0], 'weekday') : formatSpan(...row.dates);
  return (
    <div className={cn(mode === 'page' ? cn(DAY_GRID, 'items-baseline py-4') : 'grid min-w-0 grid-cols-[5.75rem_minmax(0,1fr)] items-baseline gap-x-4 py-2')}>
      <p className={cn(mode === 'page' ? QUIET : cn(BODY, 'text-[var(--ds-muted)]'), 'm-0 tabular-nums')}>{mode !== 'page' ? dates : row.from === row.to ? `Day ${row.from}` : `Days ${row.from} to ${row.to}`}</p>
      <div className={cn(BODY, WRAP_TEXT, 'flex min-w-0 flex-wrap items-baseline gap-x-3 text-[var(--ds-muted)]')}>
        <span>{`${mode === 'page' ? `${dates}: ` : ''}${air ? `in the air, you land on ${formatDay(addDays(view.when.start, lands), 'weekday')}` : row.homeDay ? 'the day you come home, nothing planned' : 'nothing planned yet'}`}</span>
        {ask && !air ? <AskLine words="Ask for a plan" text={askForFree(board, row)} /> : null}
      </div>
    </div>
  );
};

/** The first day of a stop opens with the town: its name, the nights there, and a wide picture when there is another one. */
const Chapter: React.FC<{ board: TripBoardData; place: TripPlace; view: TripSectionProps['view']; photo?: Photo; again: boolean }> = ({ board, place, view, photo, again }) => {
  const [gone, setGone] = useState(false);
  return (
    <div id={dayAnchor(place.key)} tabIndex={-1} className="scroll-mt-[calc(var(--trip-top,0px)+5rem)] pb-1 pt-5 outline-none">
      {photo && !gone ? (
        <PhotoSet label={`Pictures of ${place.name}`} photos={[{ name: place.name, image: photo }]}>
          <figure className="relative m-0 mb-3"><PlacePhoto photo={photo} name={place.name} large className={cn('aspect-[16/9] [@container(min-width:40rem)]:aspect-[5/2]', RADIUS_PANEL)} onGone={() => setGone(true)}><CreditOnPhoto photo={photo} /></PlacePhoto></figure>
        </PhotoSet>
      ) : null}
      <h4 className={cn(HEADING, 'm-0 text-[length:var(--ds-text-xl)] leading-7', WRAP_TEXT)}><PlaceName>{place.name}</PlaceName>{again ? ' again' : ''}</h4>
      <p className={cn(BODY_QUIET, WRAP_TEXT, 'm-0 tabular-nums')}>{nightsAt(board.brief, place.key, view.when).replace(/^./, (c) => c.toUpperCase())}</p>
    </div>
  );
};

/** The town of the last planned day before this one: a day back in an earlier town says where it is. */
const townBefore = (rows: readonly DayRow[], i: number): string | undefined => rows.slice(0, i).flatMap((r) => (r.kind === 'day' && r.day.place ? [r.day.place.key] : [])).pop();

/** The reader's eye rests a little above the middle of the window. */
const EYE = 0.42;

/**
 * Which stop of which day the reader has come to. Read once a frame while the page scrolls, and only while the plan is on
 * screen; no timer. Null before the first stop and after the last day.
 */
const useReading = (root: React.RefObject<HTMLElement | null>, on: boolean): Reading | null => {
  const [at, setAt] = useState<Reading | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!on || !el || typeof IntersectionObserver === 'undefined') return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const line = window.innerHeight * EYE;
      const day = [...el.querySelectorAll<HTMLElement>('[data-day-n]')].find((d) => { const box = d.getBoundingClientRect(); return box.top <= line && box.bottom > line; });
      const stop = day && [...day.querySelectorAll<HTMLElement>('[data-stop-key]')].filter((s) => s.getBoundingClientRect().top <= line).pop();
      const next = day ? { day: Number(day.dataset.dayN), key: stop?.dataset.stopKey ?? null } : null;
      setAt((was) => (was?.day === next?.day && was?.key === next?.key ? was : next));
    };
    const ask = () => {
      frame ||= requestAnimationFrame(read);
    };
    const watch = new IntersectionObserver(([e]) => {
      window.removeEventListener('scroll', ask, true);
      if (e?.isIntersecting) window.addEventListener('scroll', ask, { capture: true, passive: true });
      ask();
    });
    watch.observe(el);
    return () => {
      watch.disconnect();
      window.removeEventListener('scroll', ask, true);
      cancelAnimationFrame(frame);
    };
  }, [root, on]);
  return at;
};

const DRAFT = 'A first order from what is in. It settles when the journeys are known.';
const TIMES = 'Suggested times, from the opening hours of each date, the length of a visit and the way between. They follow the slider.';

export const DaySection: React.FC<TripSectionProps> = ({ board, view, edits, mode, focused, onFocusItem, onRead }) => {
  const [openDay, setOpenDay] = useWidgetView<string | null>('trip-day', null);
  const list = useRef<HTMLDivElement>(null);
  const reading = useReading(list, mode === 'page' && board.days.length > 0);
  useEffect(() => onRead?.(reading), [reading, onRead]);
  const chapters = useMemo(() => (mode === 'page' ? chapterPhotos(board) : null), [board, mode]);
  if (!board.days.length) return null;
  const plan = dayPlan(board, view, edits);
  const state = board.status.find((s) => s.key === 'days')?.state;
  const ask = state !== 'waiting' && state !== 'working';
  const shared = { board, view, edits, mode, focused, onFocusItem };
  const draft = daysDraft(board);
  const said = draft ? (
    <span className="flex items-start gap-2"><LiveDot className="mt-1.5 shrink-0 text-[var(--ds-ink)]" /><span className="min-w-0">{board.status.find((s) => s.key === 'days')?.note ?? DRAFT}</span></span>
  ) : plan.closed
    ? `${plan.closed === 1 ? 'One stop is closed on the day it falls on.' : `${plan.closed} stops are closed on the day they fall on.`} Move the dates, or ask for a change.`
    : mode !== 'page' ? undefined : plan.timed ? TIMES : 'The dates follow the slider. Opening hours are the ones for each date.';
  return (
    <Section name="days" title="Day by day" said={said}>
      {plan.timed && (plan.closed || mode !== 'page') ? <p className={cn(QUIET, WRAP_TEXT, 'm-0 mb-1')}>{mode === 'page' ? TIMES : 'The times are suggestions.'}</p> : null}
      <div ref={list} className={cn('divide-y', mode === 'page' ? 'divide-[var(--ds-hairline)]' : 'divide-[var(--ds-hairline-soft)]')}>
        {plan.rows.map((row, i) => {
          const last = plan.rows[i - 1];
          const before = last?.kind === 'day' ? last.day : undefined;
          const place = row.kind === 'day' ? row.day.place : undefined;
          const opens = mode === 'page' && place && board.brief.stops.length > 1 && !plan.rows.slice(0, i).some((r) => r.kind === 'day' && r.day.place?.key === place.key);
          return row.kind === 'free' ? <FreeDays key={`free-${row.from}`} row={row} board={board} view={view} mode={mode} ask={ask} />
          : mode === 'page' ? (
            <div key={row.day.day.key}>
              {opens && place ? <Chapter board={board} place={place} view={view} photo={chapters?.get(place.key)} again={visitsOf(board.brief, place.key)[0]?.key !== place.key} /> : null}
              <DayBlock {...shared} day={row.day} before={before} ask={ask} here={reading?.day === row.day.n ? reading.key : null} town={!!place && !opens && townBefore(plan.rows, i) !== place.key} />
            </div>
          )
          : <FoldedDay key={row.day.day.key} {...shared} day={row.day} before={before} ask={ask} open={openDay === row.day.day.key} onToggle={() => setOpenDay((v) => (v === row.day.day.key ? null : row.day.day.key))} />;
        })}
      </div>
      {plan.over.length ? (
        <p className={cn(BODY, WRAP_TEXT, 'm-0 mt-3')}>
          {`${plan.over.length === 1 ? 'One planned day does' : `${plan.over.length} planned days do`} not fit ${view.when.nights} ${view.when.nights === 1 ? 'night' : 'nights'}: ${plan.over.map((d) => d.title).join(', ')}.`}
          {ask ? <AskLine className="ms-3" words="Ask for a plan that fits" text={askForFit(board, view)} /> : null}
        </p>
      ) : null}
    </Section>
  );
};
