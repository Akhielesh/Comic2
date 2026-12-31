// How to get there: every way of doing a leg on the same two scales, time and price, so what the faster way costs is
// seen before it is read. Figures keep how they are known in words, a hollow mark is an estimate, and a time or a
// price nobody gives is said to be missing instead of being placed on the scale.
import React from 'react';
import { Bike, Bus, Car, CarTaxiFront, ChevronDown, Footprints, Minus, Plane, Plus, Ship, TrainFront, TramFront, type LucideIcon } from 'lucide-react';
import { landingHour, NO_LATE_WORDS } from '../../../shared/trip/landing';
import { isLentSource, type LentAsk } from '../../../shared/trip/lent';
import type { TripBoardData, TripLeg, TripMode, TripPoint, TripPrice, TripWhen } from '../../../shared/trip/types';
import { sameFlight, wayTaken } from '../../../shared/trip/way';
import { useLentAsk, useLentOnScreen } from '../../../services/board/lentFacts';
import { cn } from '../../../lib/utils';
import { Collapse, Segmented } from '../../ds';
import { NumberRoll, useWidgetView } from '../artifacts/kit';
import { CHART_PLOT_BG, WRAP_TEXT } from '../studioDesign';
import type { TripEdits, TripSectionProps } from './contract';
import { BASIS_WORDS, formatClock, formatDay, formatLocal, formatMinutes, formatMoney, formatMonth, formatRange, formatTimes, isQuoted, monthBasis, nameInLine, PER_WORDS, seenFor, timeBasis } from './format';
import { changesText, datedLinks, factsLine, gapsOnLeg, homeHalfWords, legLinks, legsInOrder, legView, legWhen, ONLY_HALVES, oneWayLinks, skippedOn, soldWithOut, tooSoon, wayNames, type DatedLink, type LegRow, type LegSort, type LegView, type Scale } from './listModel';
import { useOnScreen } from './pace';
import { PlaceName } from './PlaceName';
import { WhenYouLand } from './WhenYouLand';
import { BODY, BODY_QUIET, Fact, GapLines, HomeMoney, itemAnchor, ItemMarks, lackWords, Links, mostHave, PICKED_EDGE, PutAway, QUIET, quietNote, RateNote, Section, SMALL_HEAD, Sources, TextButton, useReorder } from './listParts';

const MODE: Record<TripMode, { word: string; icon: LucideIcon }> = {
  flight: { word: 'Flight', icon: Plane },
  train: { word: 'Train', icon: TrainFront },
  bus: { word: 'Bus', icon: Bus },
  shuttle: { word: 'Shuttle', icon: Bus },
  taxi: { word: 'Taxi', icon: CarTaxiFront },
  rideshare: { word: 'Ride app', icon: CarTaxiFront },
  car: { word: 'Car', icon: Car },
  ferry: { word: 'Ferry', icon: Ship },
  metro: { word: 'Metro', icon: TramFront },
  walk: { word: 'On foot', icon: Footprints },
  bike: { word: 'Bike', icon: Bike }
};
const BEST: Record<LegView['best'][number]['what'], string> = { fastest: 'Fastest', cheapest: 'Cheapest', fewest: 'Fewest changes' };
/** A figure a map service only lends: it is not written on a saved board, and it is asked for when the board is opened. */
const LENT_WORDS = {
  asking: { time: 'Checking the time again', price: 'Checking the price again' },
  away: { time: 'Not kept here', price: 'Not kept here' }
} as const;
const SORTS: Record<LegSort, string> = { fit: 'Best fit', time: 'Time', price: 'Price', leaves: 'Departure', changes: 'Changes' };

/**
 * A name, the two scales, and what speaks for and against. On a phone the name takes its own line over the scales; on a
 * wide board everything about one way of travelling is one line. A leg nobody timed (getting around a town) has no
 * time column at all.
 */
const COLS = 'grid min-w-0 grid-cols-2 gap-x-5 [@container(min-width:40rem)]:grid-rows-[auto_1fr] [@container(min-width:40rem)]:gap-x-8';
const TIMED = '[@container(min-width:40rem)]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.1fr)] [@container(min-width:66rem)]:grid-cols-[minmax(0,1.3fr)_minmax(0,0.85fr)_minmax(0,1fr)_minmax(0,1.35fr)]';
const UNTIMED = '[@container(min-width:40rem)]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.35fr)]';
/** Neither scale: most of the ways have no time and no price, and those that do say it in their line of facts. */
const BARE = '[@container(min-width:40rem)]:grid-cols-[minmax(0,1.3fr)_minmax(0,1.35fr)]';
/** Where the last column goes when there is no room for it on the line. */
const POINTS_TIMED = 'col-span-2 mt-2 [@container(min-width:40rem)]:col-start-2 [@container(min-width:66rem)]:col-span-1 [@container(min-width:66rem)]:col-start-4 [@container(min-width:66rem)]:mt-0';
const POINTS_UNTIMED = 'mt-1.5 [@container(min-width:40rem)]:mt-0';
const POINTS_BARE = 'col-span-2 mt-1.5 [@container(min-width:40rem)]:col-span-1 [@container(min-width:40rem)]:mt-0';
/** What a leg has columns for. */
interface Columns {
  time: boolean;
  price: boolean;
}
const colsOf = (c: Columns): string => (c.time && c.price ? TIMED : c.time || c.price ? UNTIMED : BARE);

// ---------------------------------------------------------------- scale ------

const at = (value: number, scale: Scale): string => `${Math.round(Math.min(1, value / scale.max) * 1000) / 10}%`;
const GLIDE = 'duration-[var(--ds-motion-slow)] ease-[var(--ds-ease)] motion-reduce:transition-none';

/** A dot for one figure, a bar for a range, on the marks every row of the leg shares. */
const Track: React.FC<{ scale: Scale; low: number; high?: number; best: boolean; rough: boolean }> = ({ scale, low, high, best, rough }) => {
  const ink = best ? 'var(--ds-chart-1)' : 'var(--ds-chart-3)';
  const range = high !== undefined && high > low;
  const from = at(low, scale);
  const width = at((high ?? low) - low, scale);
  return (
    <span aria-hidden="true" className={cn('mt-1 block h-4', CHART_PLOT_BG)}>
      <svg width="100%" height="100%" className="block overflow-visible">
        {scale.ticks.map((t) => <line key={t} x1={at(t, scale)} x2={at(t, scale)} y1="0" y2="100%" stroke="var(--ds-hairline)" strokeWidth={1} />)}
        <line x1="0" x2="100%" y1="50%" y2="50%" stroke="var(--ds-hairline-soft)" strokeWidth={1} />
        {range ? (
          <rect
            x={from} width={width} y={4.5} height={7} rx={3.5} className={cn('[transition-property:x,width]', GLIDE)} style={{ x: from, width } as React.CSSProperties}
            fill={rough ? 'var(--ds-surface)' : ink} stroke={ink} strokeWidth={rough ? 1.5 : 0}
          />
        ) : (
          <circle cx={from} cy="50%" r={rough ? 4 : 4.5} className={cn('[transition-property:cx]', GLIDE)} style={{ cx: from } as React.CSSProperties} fill={rough ? 'var(--ds-surface)' : ink} stroke={ink} strokeWidth={rough ? 1.75 : 0} />
        )}
      </svg>
    </span>
  );
};

/** The marks of a scale: the ends always, the middle ones when there is room. */
const Axis: React.FC<{ head: string; scale: Scale | null; format(n: number): string }> = ({ head, scale, format }) => (
  <div className="min-w-0 self-end">
    <span className={cn(SMALL_HEAD, 'block')}>{head}</span>
    {scale ? (
      <span aria-hidden="true" className="relative block h-4 text-[11px] leading-4 tabular-nums text-[var(--ds-muted)]">
        {scale.ticks.map((t, i) => {
          const last = i === scale.ticks.length - 1;
          return (
            <span
              key={t}
              className={cn('absolute top-0 w-max', i > 0 && !last && 'hidden -translate-x-1/2 [@container(min-width:48rem)]:block', last && '-translate-x-full')}
              style={{ left: at(t, scale) }}
            >
              {i === 0 ? '0' : format(t)}
            </span>
          );
        })}
      </span>
    ) : null}
  </div>
);

/** A fare that follows the slider rolls to the next month's. */
const PriceRoll: React.FC<{ price: TripPrice; roll: boolean }> = ({ price, roll }) => {
  if (!roll) return <>{formatRange(price)}</>;
  const whole = (n: number) => formatMoney(Math.round(n), price.currency);
  return (
    <>
      <NumberRoll value={price.low} format={whole} />
      {price.high !== undefined && price.high > price.low ? <> to <NumberRoll value={price.high} format={whole} /></> : null}
    </>
  );
};

// ------------------------------------------------------------------ row ------

const VALUE = 'block text-[length:var(--ds-text-base)] font-semibold leading-5 tabular-nums text-[var(--ds-ink)]';
/** A figure of other dates: still there, and plainly not the answer. */
/** The same for a figure of other dates. */
const OLD_VALUE = 'block text-[length:var(--ds-text-base)] leading-5 tabular-nums font-medium text-[var(--ds-muted)]';

/** For and against as signs, so ten ways do not repeat the same two headings ten times. */
const ForAgainst: React.FC<{ pros: readonly TripPoint[]; cons: readonly TripPoint[]; board: TripBoardData }> = ({ pros, cons, board }) => (
  <ul className="m-0 list-none space-y-0.5 p-0">
    {[...pros.map((p) => ({ p, good: true })), ...cons.map((p) => ({ p, good: false }))].map(({ p, good }, i) => (
      <li key={i} className={cn(BODY, WRAP_TEXT, 'flex gap-1.5')}>
        {good ? <Plus aria-hidden="true" className="mt-[3px] size-3.5 shrink-0" /> : <Minus aria-hidden="true" className="mt-[3px] size-3.5 shrink-0" />}
        <span className="min-w-0"><span className="sr-only">{good ? 'Good: ' : 'Bad: '}</span><Fact src={p.src} sources={board.sources} fact={p.text}>{p.text}</Fact></span>
      </li>
    ))}
  </ul>
);

/** What a line already says elsewhere: "Nonstop" beside "nonstop", "Lowest fare found" on the row marked cheapest or on a fare of other dates. */
const saidAgain = (text: string, row: LegRow, is: (what: LegView['best'][number]['what']) => boolean): boolean =>
  (/^(?:nonstop|\d+ stops)$/i.test(text) && row.option.stops !== undefined) ||
  (/^(?:lowest|quickest) (?:fare )?found\b/i.test(text) && (!!row.stale || (/^lowest/i.test(text) && is('cheapest')))) ||
  (/^fastest on the ground$/i.test(text) && is('fastest')) || (/^lowest fare on the ground$/i.test(text) && is('cheapest')) ||
  /^on one ticket with\b/i.test(text);

/** "Leaves at 05:15" as the reader writes the hour, like the times on the row above it. */
const inClock = (p: TripPoint): TripPoint => ({ ...p, text: p.text.replace(/^((?:Leaves|Lands) at )(\d\d):(\d\d)$/, (_, said: string, h: string, m: string) => said + formatClock(Number(h) * 60 + Number(m))) });

/** Said where the figure is, with the way to the real one on their own dates. */
const NotYours: React.FC<{ fresh?: DatedLink }> = ({ fresh }) => (
  <div className={cn(BODY, 'mt-0.5')}>
    <span className="font-medium">Not your dates</span>
    {fresh ? <Links links={[fresh]} className="[&_a]:font-semibold" /> : null}
  </div>
);

/** "1 stop, Lima, 5 h 20 min". */
const stopsWords = (row: LegRow): string | null => {
  const { option } = row;
  if (option.stops === undefined) return null;
  // Nobody changes taxis, so only ways that can have a change say that they have none.
  const count = option.mode === 'flight' ? (option.stops === 0 ? 'nonstop' : `${option.stops} ${option.stops === 1 ? 'stop' : 'stops'}`) : changesText(option.stops);
  return [count, ...(option.layovers ?? []).map((l) => `${nameInLine(l.name ?? l.at)}${l.next && l.next !== l.at ? ` (${l.at} to ${l.next})` : ''}, ${formatMinutes(l.minutes)}`)].join(', ');
};
const listed = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

const Row: React.FC<{ row: LegRow; view: LegView; board: TripBoardData; links: readonly DatedLink[]; /** The fare on the chosen dates, when the one shown is from others. */ fresh?: DatedLink; edits: TripEdits; columns: Columns; clocks: boolean; folds: boolean; /** The day plan goes by this one. */ planned: boolean; /** What this same flight costs with the way home they picked. */ ticket?: TripPrice; /** Its name on a button. */ called: string; open: boolean; onToggle(): void }> = ({ row, view, board, links, fresh, edits, columns, clocks, folds, planned, ticket, called, open, onToggle }) => {
  const { option, price, stale = false } = row;
  const { sources, brief } = board;
  const mode = MODE[option.mode] ?? MODE.car;
  const Icon = mode.icon;
  const is = (what: LegView['best'][number]['what']) => view.best.some((b) => b.what === what && b.key === option.key);
  const body = React.useId();
  const picked = edits.picked.has(option.key);
  const flight = option.mode === 'flight';
  // Some names say the way themselves: "By road: taxi, ride or hire car".
  const named = option.name.toLowerCase() === mode.word.toLowerCase() || /^by road\b/i.test(option.name);
  const manyTimes = view.rows.filter((r) => r.minutes !== null).length > 1;
  const manyCosts = view.rows.filter((r) => r.cost).length > 1;
  const inHead = !!view.money && manyCosts && view.money.per === PER_WORDS[price?.per ?? 'person'];
  const pros = option.pros.filter((p) => !saidAgain(p.text, row, is));
  const cons = option.cons.filter((p) => !saidAgain(p.text, row, is)).map(inClock);
  const [good, bad] = [pros.length, cons.length];
  const times = option.departs && option.arrives ? formatTimes(option.departs, option.arrives) : option.departs ? `Leaves at ${formatLocal(option.departs)}` : null;
  const runs = option.runs ? option.runs.charAt(0).toLowerCase() + option.runs.slice(1) : null;
  const km = option.km ? `${Math.round(option.km).toLocaleString()} km` : null;
  const within = soldWithOut(option);
  const withOut = within ? homeHalfWords(option, board, edits, view.rows.length < 2) : '';
  const seen = price ? seenFor(price, brief.nights) : null;
  const inPlan = planned ? 'in the day plan' : null;
  const together = ticket ? <span data-ticket="" className={cn(BODY, WRAP_TEXT, 'block font-medium tabular-nums')}>{`With your way home this ticket is ${formatRange(ticket)}.`}</span> : null;
  const inline = [!columns.time && row.minutes !== null ? formatMinutes(row.minutes) : null];

  return (
    <li id={itemAnchor(option.key)} data-flip={option.key} data-picked={picked || undefined} data-stale={stale || undefined} className={cn('-mx-2 scroll-mt-20 px-2 py-2.5', picked && PICKED_EDGE)}>
      <div className={cn(COLS, colsOf(columns))}>
        <div className="col-span-2 flex min-w-0 flex-wrap content-start items-start gap-x-3 gap-y-1 [@container(min-width:40rem)]:col-span-1 [@container(min-width:40rem)]:row-span-2">
          <div className="flex min-w-0 flex-1 basis-40 items-start gap-2">
            <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--ds-ink)]" />
            <div className="min-w-0 flex-1">
              {clocks ? (
                <>
                  <p className={cn('m-0 text-[length:var(--ds-text-base)] leading-5 tabular-nums', WRAP_TEXT, times && !stale ? 'font-semibold text-[var(--ds-ink)]' : 'font-medium text-[var(--ds-muted)]')}>{times ?? 'Times not given'}</p>
                  <p className={cn(BODY, WRAP_TEXT, 'm-0 tabular-nums')}>{factsLine([stopsWords(row), runs, ...inline, inPlan])}</p>
                  <h5 className={cn(BODY_QUIET, WRAP_TEXT, 'm-0 font-normal tabular-nums')}>
                    <PlaceName className="font-medium text-[var(--ds-ink)]">{option.name}</PlaceName>
                    {option.flights?.length ? `, ${listed(option.flights)}` : null}
                  </h5>
                </>
              ) : (
                <>
                  <h5 className={cn('m-0 text-[length:var(--ds-text-base)] font-semibold leading-5 text-[var(--ds-ink)]', WRAP_TEXT)}><PlaceName>{option.name}</PlaceName></h5>
                  <p className={cn(QUIET, WRAP_TEXT, 'm-0 tabular-nums')}>{factsLine([named ? null : mode.word, times, stopsWords(row), runs, km, ...inline, inPlan])}</p>
                </>
              )}
            </div>
          </div>
          <div className="flex min-w-0 basis-full flex-wrap items-center gap-x-4 gap-y-0.5 ps-6">
            <Links links={links} />
            <Sources src={[...new Set([...option.src, ...(price?.src ?? []), ...option.pros.flatMap((p) => p.src), ...option.cons.flatMap((p) => p.src)])]} sources={sources} fact={option.name} small="narrow" />
            {/* At the end of the column, so the buttons stand under each other from way to way. */}
            <ItemMarks itemKey={option.key} name={called} edits={edits} className="ms-auto" />
          </div>
        </div>
        {columns.time ? (
          <div className="mt-1.5 min-w-0 [@container(min-width:40rem)]:mt-0">
            {row.minutes === null ? <span className={BODY_QUIET}>{option.lent ? LENT_WORDS[option.lent].time : 'No time found'}</span> : (
              <>
                <span className={stale ? OLD_VALUE : VALUE}><Fact src={option.src} sources={sources} fact={`${option.name}: ${formatMinutes(row.minutes)}`}>{formatMinutes(row.minutes)}</Fact></span>
                {manyTimes ? <Track scale={view.time!} low={row.minutes} best={is('fastest')} rough={option.minutesBasis === 'estimate'} /> : null}
                <span className={cn(QUIET, 'block empty:hidden')}>
                  {factsLine([is('fastest') && 'fastest', flight && view.mixedAir && 'in the air', timeBasis(option.minutesBasis ?? 'reported', option.mode)])}
                </span>
              </>
            )}
          </div>
        ) : null}
        {columns.price ? (
          <div className="mt-1.5 min-w-0 [@container(min-width:40rem)]:mt-0">
            {price ? (
              <>
                <span className={stale ? OLD_VALUE : VALUE}><Fact src={price.src} sources={sources} fact={`${option.name}: ${formatRange(price)} ${PER_WORDS[price.per]}`}><PriceRoll price={row.party ?? price} roll={!!row.month} /></Fact></span>
                <HomeMoney alone price={row.party ?? price} board={board} className={cn('tabular-nums', stale ? `${BODY_QUIET} font-medium` : BODY)} />
                {row.cost && manyCosts ? <Track scale={view.money!} low={row.cost.low} high={row.cost.high} best={is('cheapest')} rough={stale || price.basis === 'estimate'} /> : null}
                <span className={cn(QUIET, 'block empty:hidden')}>
                  {factsLine([
                    is('cheapest') && 'cheapest', row.party ? `for ${view.money!.people}, ${formatRange(price)} each` : inHead ? null : PER_WORDS[price.per],
                    // Said once over the list when every price has it.
                    stale && isQuoted(price.basis) ? null : view.same.basis && !row.month ? null : `${BASIS_WORDS[price.basis]}${row.month && !stale ? ` for ${formatMonth(row.month)}` : ''}`,
                    (row.month && !stale) || view.same.when ? null : seen, view.same.covers ? null : price.covers, price.how ? `worked out from ${price.how}` : null, manyCosts && row.offScale
                  ])}
                </span>
                {together}
                {stale ? <NotYours fresh={fresh} /> : null}
              </>
            ) : (
              <>
                <span className={cn(BODY_QUIET, 'block')}>{within ? withOut : option.lent ? LENT_WORDS[option.lent].price : 'No price found'}</span>
                {stale ? <NotYours fresh={fresh} /> : null}
              </>
            )}
          </div>
        ) : null}
        {good + bad || (price && !columns.price) ? (
          <div className={cn('min-w-0 text-[12px] leading-5', columns.time && columns.price ? POINTS_TIMED : columns.time || columns.price ? POINTS_UNTIMED : POINTS_BARE)}>
            {price && !columns.price ? (
              <p className={cn(BODY, WRAP_TEXT, 'm-0 tabular-nums')}>
                <Fact src={price.src} sources={sources} fact={`${option.name}: ${formatRange(price)} ${PER_WORDS[price.per]}`} className="font-semibold">{formatRange(price)}</Fact> {PER_WORDS[price.per]}<HomeMoney price={price} board={board} />
                <span className={QUIET}>{`, ${[BASIS_WORDS[price.basis], price.covers, seen].filter(Boolean).join(', ')}`}</span>
                {together}
              </p>
            ) : null}
            {folds && good + bad ? (
              <TextButton aria-expanded={open} aria-controls={body} onClick={onToggle}>
                {[good ? `${good} good` : null, bad ? `${bad} bad` : null].filter(Boolean).join(', ')}
                <ChevronDown aria-hidden="true" className={cn('size-3.5 transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', open && 'rotate-180')} />
              </TextButton>
            ) : null}
            {!(good + bad) ? null : folds ? <Collapse open={open} id={body}><ForAgainst pros={pros} cons={cons} board={board} /></Collapse> : <ForAgainst pros={pros} cons={cons} board={board} />}
          </div>
        ) : null}
      </div>
    </li>
  );
};

// ------------------------------------------------------------------ leg ------

/** Why a time is not here, and one press that asks for it again. */
const NotKept: React.FC<{ board: TripBoardData; when: TripWhen; ask: LentAsk }> = ({ board, when, ask }) => {
  const again = useLentAsk(board, when, ask);
  return (
    <div className={cn(QUIET, 'mt-1.5 flex flex-wrap items-baseline gap-x-2')}>
      <p role="status" className={cn(WRAP_TEXT, 'm-0 min-w-0')}>
        {again?.failed ? 'The times could not be read again just now. The links show them as they are now.' : 'Some times and prices may not be kept in a saved trip. The links show them as they are now.'}
      </p>
      {again ? <TextButton onClick={again.ask}>{again.failed ? 'Try again' : 'Show them here'}</TextButton> : null}
    </div>
  );
};

const Leg: React.FC<TripSectionProps & { leg: TripLeg; sort: LegSort; open: readonly string[]; setOpen(keys: readonly string[]): void }> = ({ leg, sort, open, setOpen, board, view, edits, mode, focused, onFocusItem }) => {
  const { brief } = board;
  const v = legView(leg, board, view, sort, edits.hidden);
  const list = useReorder<HTMLUListElement>(v.rows.map((r) => r.option.key).join('|'));
  const local = leg.from === leg.to;
  const day = legWhen(brief, leg, view.when);
  const skipped = skippedOn(leg, view.when, brief);
  const head = React.useId();
  // Few ways are read at once; a long list in a chat card opens where the person asks.
  const folds = v.rows.length > (mode === 'page' ? 8 : 3);
  const toggle = (key: string) => setOpen(open.includes(key) ? open.filter((k) => k !== key) : [...open, key]);
  const timeKnown = (r: LegRow) => r.minutes !== null || r.option.lent;
  const priceKnown = (r: LegRow) => r.price || r.option.lent || soldWithOut(r.option);
  // A column most ways leave empty is a column of "not found": the few who have the figure say it in their own line.
  const columns: Columns = { time: mostHave(v.rows, timeKnown), price: mostHave(v.rows, priceKnown) };
  const plotted = v.rows.length > 1 && (columns.time || columns.price);
  // The rest of the board goes by one of these ways. Their own pick says so itself; else the row it is does.
  const called = wayNames(leg.options);
  const way = wayTaken(board, leg, edits.picked, edits.hidden);
  const taken = v.rows.length > 1 && board.days.some((d) => d.items.some((i) => i.ref === leg.key)) ? way?.key : undefined;
  // Their pick, on the ticket that has their way home with it: the same flight, and another price.
  const mine = way && !edits.picked.has(way.key) ? v.rows.find((r) => edits.picked.has(r.option.key) && sameFlight(r.option, way)) : undefined;
  const planned = taken && !edits.picked.has(taken) && !mine ? taken : undefined;
  // Only halves of return tickets they do not fly out on: nobody sells those alone.
  const homeOpen = !way && !skipped && v.rows.length > 0 && v.rows.every((r) => soldWithOut(r.option));
  const missed = local || skipped ? null : tooSoon(leg, board, view.when, edits);
  // A leg of flights is planned by the clock, so every row starts with it, also to say that it is not given.
  const clocks = v.rows.some((r) => r.option.mode === 'flight' && r.option.departs) && v.rows.every((r) => r.option.mode === 'flight');
  const stale = v.rows.filter((r) => r.stale);
  const allOld = stale.length > 0 && v.rows.every((r) => r.stale || !r.price);
  // The fare of the month is a flight's: it says nothing about the bus to the airport.
  const month = view.flight && leg.kind === 'main' && leg.from === brief.origin?.key && allOld && stale.some((r) => r.option.mode === 'flight') ? view.flight : null;
  const dated = v.rows.map((r) => ({ r, links: legLinks(r.option, leg, view.when, brief) }));
  // The same address on every row is one link, over the list.
  const shared = dated.length > 1 ? dated[0].links.filter((l) => dated.every((d) => d.links.some((x) => x.href === l.href))) : [];
  const own = (links: readonly DatedLink[]) => links.filter((l) => !shared.some((x) => x.href === l.href));
  // The way to the fare on their own dates stands beside an old one, unless the line over the list gives it for all of them.
  const freshOf = (row: LegRow, links: readonly DatedLink[]) => (row.stale ? own(links.slice(0, 1))[0] : undefined);
  const oldest = stale.find((r) => r.price)?.price;
  const oldDay = stale[0]?.option.departs?.slice(0, 10);
  const terms = [
    skipped ? <span key="skipped" className="font-medium text-[var(--ds-ink)]">{`The trip is too short for ${skipped.name}, so you do not go this way.`}</span> : null,
    skipped ? null : allOld && oldest ? <span key="old" className="font-medium text-[var(--ds-ink)]">{`These fares were ${seenFor(oldest, brief.nights)}, not for your dates.`}</span>
      : allOld && oldDay ? <span key="old" className="font-medium text-[var(--ds-ink)]">{`These times are for ${formatDay(oldDay)}, not for your dates.`}</span> : null,
    month ? <span key="month">Fares in {formatMonth(view.month)} start at <Fact src={month.src} sources={board.sources}>{formatMoney(month.low, month.currency)}</Fact> {PER_WORDS[month.per]}, {monthBasis(month, brief.nights)}.</span> : null,
    v.same.covers ? <span key="covers">{`Every price: ${v.same.covers}.`}</span> : null,
    !allOld && (v.same.basis || v.same.when) ? <span key="basis">{`${factsLine([v.same.basis && (v.same.basis === 'live' ? 'live prices' : v.same.basis === 'seen' ? 'prices when checked' : v.same.basis === 'estimate' ? 'estimates' : `${BASIS_WORDS[v.same.basis]} prices`), v.same.when && v.rows.find((r) => r.price) ? seenFor(v.rows.find((r) => r.price)!.price!, brief.nights) : null])}.`}</span> : null
  ].filter(Boolean);
  const lacks = lackWords(v.rows, [{ what: 'price', has: priceKnown }, { what: 'time', has: timeKnown }]);
  const landing = landingHour(board, leg, view.when, edits.picked, edits.hidden);
  // What was not found for this very town stands with the ways there. Where their own hour is looked at, the general
  // word about landing late is not said as well.
  const holes = gapsOnLeg(board, leg.key).flatMap((g) => {
    const text = landing && mode === 'page' ? g.text.replace(NO_LATE_WORDS, '').trim() : g.text;
    return text ? [{ ...g, text }] : [];
  });

  return (
    <div
      id={itemAnchor(leg.key)} data-leg={leg.key} role="group" aria-labelledby={head}
      onMouseEnter={() => onFocusItem?.(leg.key)} onMouseLeave={() => onFocusItem?.(null)}
      onFocus={() => onFocusItem?.(leg.key)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onFocusItem?.(null);
      }}
      className="scroll-mt-20"
    >
      <h4 id={head} className={cn('m-0 text-[length:var(--ds-text-md)] font-semibold leading-5 text-[var(--ds-ink)]', WRAP_TEXT, focused === leg.key && 'underline decoration-[var(--ds-control-border)] underline-offset-4')}>
        {local ? 'Getting around' : <PlaceName>{leg.fromName}</PlaceName>} {local ? null : 'to '}<PlaceName>{leg.toName}</PlaceName>
        {local || skipped ? null : <span className="font-normal tabular-nums text-[var(--ds-muted)]">, {formatDay(day.start, 'weekday')}</span>}
      </h4>
      {v.tradeOff ? <p className={cn(BODY, WRAP_TEXT, 'm-0 mt-0.5 max-w-[72ch] text-pretty')}>{v.tradeOff}</p> : null}
      {v.best.length ? (
        <dl className="m-0 mt-1 flex flex-wrap gap-x-5 gap-y-0.5">
          {v.best.map((b) => (
            <div key={b.what} className={cn(BODY, WRAP_TEXT, 'tabular-nums')}>
              <dt className="inline text-[var(--ds-muted)]">{BEST[b.what]}: </dt>
              <dd className="m-0 inline"><PlaceName>{b.name}</PlaceName>{b.value ? `, ${b.value}` : ''}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {terms.length ? <p className={cn(BODY_QUIET, WRAP_TEXT, 'm-0 mt-1 max-w-[78ch] text-pretty tabular-nums')}>{terms.map((t, i) => <React.Fragment key={i}>{i ? ' ' : null}{t}</React.Fragment>)}</p> : null}
      {shared.length && !homeOpen ? <Links links={shared} className="mt-0.5" /> : null}
      {plotted ? (
        <div className={cn(COLS, colsOf(columns), 'mt-2.5 border-b border-[var(--ds-hairline)] pb-0.5')}>
          <span aria-hidden="true" className="hidden [@container(min-width:40rem)]:block" />
          {columns.time ? <Axis head="Time" scale={v.rows.filter((r) => r.minutes !== null).length > 1 ? v.time : null} format={formatMinutes} /> : null}
          {columns.price ? <Axis head={v.money?.per ? `Price ${v.money.per}` : 'Price'} scale={v.rows.filter((r) => r.cost).length > 1 ? v.money : null} format={(n) => formatMoney(n, v.money!.currency)} /> : null}
        </div>
      ) : null}
      {v.rows.length ? (
        <ul ref={list} className="m-0 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">
          {dated.map(({ r: row, links }) => (
            <Row
              key={row.option.key} row={row} view={v} board={board} edits={edits} links={own(links).filter((l) => l !== freshOf(row, links))} fresh={freshOf(row, links)}
              columns={columns} clocks={clocks} folds={folds} planned={planned === row.option.key} ticket={mine === row ? way?.price : undefined} called={called.get(row.option.key) ?? row.option.name} open={open.includes(row.option.key)} onToggle={() => toggle(row.option.key)}
            />
          ))}
        </ul>
      ) : leg.options.length ? null : <p className={cn(BODY_QUIET, 'm-0 mt-1')}>No way was found for this leg.</p>}
      {lacks ? <p className={cn(QUIET, 'm-0 mt-1.5')}>{lacks}</p> : null}
      {missed ? <p data-too-soon="" className={cn(BODY, WRAP_TEXT, 'm-0 mt-1.5 max-w-[78ch] text-pretty tabular-nums')}>{missed}</p> : null}
      {homeOpen ? (
        <div data-home-open="" className={cn(BODY, WRAP_TEXT, 'mt-1.5 flex max-w-[78ch] flex-wrap items-baseline gap-x-2')}>
          <p className="m-0">{ONLY_HALVES}</p>
          <Links links={oneWayLinks(leg, view.when, brief)} />
        </div>
      ) : null}
      {landing && mode === 'page' && !skipped ? <WhenYouLand board={board} leg={leg} landing={landing} /> : null}
      {v.rows.some((r) => r.option.lent === 'away') ? <NotKept board={board} when={view.when} ask={{ key: leg.key, ...(landing ? { at: landing.at } : {}) }} /> : null}
      <GapLines gaps={holes} brief={brief} when={view.when} />
      <PutAway items={leg.options.map((o) => ({ key: o.key, name: called.get(o.key) ?? o.name }))} edits={edits} />
    </div>
  );
};

/** What the journeys on screen still have to be asked for: figures that are not kept, and the hour they land. */
const asksOf = (keys: readonly string[], { board, view, edits }: TripSectionProps): LentAsk[] => {
  const lends = board.sources.some(isLentSource);
  return keys.flatMap((key): LentAsk[] => {
    const leg = board.legs.find((l) => l.key === key);
    if (!leg || !lends || skippedOn(leg, view.when, board.brief)) return [];
    const at = landingHour(board, leg, view.when, edits.picked, edits.hidden)?.at;
    const figures = leg.options.some((o) => o.lent);
    return figures || at ? [{ key, ...(at ? { at } : {}), ...(figures ? {} : { figures: false as const }) }] : [];
  });
};

export const LegSection: React.FC<TripSectionProps> = (props) => {
  const { board, view } = props;
  const [sort, setSort] = useWidgetView<LegSort>('trip-leg-sort', 'fit');
  const [open, setOpen] = useWidgetView<readonly string[]>('trip-leg-open', []);
  const list = React.useRef<HTMLDivElement>(null);
  const onScreen = useOnScreen(list, 'data-leg', React.useMemo(() => board.legs.map((l) => l.key), [board.legs]));
  useLentOnScreen(board, view.when, asksOf(onScreen, props));

  if (!board.legs.length) {
    const none = quietNote({ board }, 'ground', 'No ways to travel were found.');
    const links = board.gaps.filter((g) => g.section === 'flights' || g.section === 'ground').flatMap((g) => datedLinks(g.links, view.when, board.brief));
    return none ? <Section name="legs" title="Getting there" said={none}><Links links={links} /></Section> : null;
  }
  const legs = legsInOrder(board.legs, board.brief);
  const long = legs.some((l) => l.options.length > 2);
  const sorts = (Object.keys(SORTS) as LegSort[]).filter((s) =>
    s === 'changes' ? legs.some((l) => new Set(l.options.map((o) => o.stops).filter((n) => n !== undefined)).size > 1) : s === 'leaves' ? legs.some((l) => new Set(l.options.flatMap((o) => (o.departs ? [o.departs.slice(11)] : []))).size > 1) : true);
  return (
    <Section
      name="legs"
      title="Getting there"
      tools={long ? <Segmented<LegSort> label="Sort ways to travel" size="sm" value={sorts.includes(sort) ? sort : 'fit'} onChange={(v) => setSort(v)} options={sorts.map((value) => ({ value, label: SORTS[value] }))} /> : null}
    >
      <div ref={list} className="space-y-7">
        {legs.map((leg) => <Leg key={leg.key} {...props} leg={leg} sort={sort} open={open} setOpen={setOpen} />)}
      </div>
      <RateNote prices={legs.flatMap((l) => l.options.map((o) => o.price))} board={board} className="mt-3 block" />
    </Section>
  );
};
