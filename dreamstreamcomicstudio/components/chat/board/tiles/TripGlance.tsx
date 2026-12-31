// A saved trip in a tall tile: the dates, which still move here, what they mean for the weather and the price, and
// what is picked or planned. The whole board is one press away.
import React, { useMemo } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { addDays, tripView } from '../../../../shared/trip/when';
import { pickedNames, planDates, tripFacts } from '../../../../shared/board/data/tripBoard';
import type { TripBoardSaved } from '../../../../shared/board/data/types';
import { useLentFacts } from '../../../../services/board/lentFacts';
import type { TripBoardState } from '../../../../services/board/tripBoard';
import { cn } from '../../../../lib/utils';
import { IconButton } from '../../../ds';
import { WRAP_TEXT } from '../../studioDesign';
import { nextStep } from '../../trip/boardFacts';
import { PER_WORDS, formatDay, formatMoney, formatMonth, formatSpan, monthBasis } from '../../trip/format';
import { todayHere } from '../../trip/listModel';
import { BODY, Links, QUIET, SMALL_HEAD, TextButton } from '../../trip/listParts';
import { PlaceName } from '../../trip/PlaceName';
import { lastStart } from '../../trip/railModel';
import { agedBoard } from '../../trip/seek';
import { RailTrack } from '../../trip/SlimRail';
import { degreeRange, useTempUnit } from '../../trip/temperature';

const MOST = 4;

export const TripGlance: React.FC<{ trip: TripBoardState & { board: NonNullable<TripBoardState['board']>; when: NonNullable<TripBoardState['when']> }; saved: TripBoardSaved; onOpen: () => void }> = ({ trip, saved, onOpen }) => {
  const { when, setWhen, edits } = trip;
  // A tile asks for nothing itself. Fares its page has asked for are counted here as well, so both name one total.
  const aged = useMemo(() => agedBoard(trip.board), [trip.board]);
  const board = useLentFacts(aged, when, false);
  const { brief } = board;
  const [unit] = useTempUnit();
  const today = todayHere();
  const view = useMemo(() => tripView(board, when, edits.picked, edits.hidden), [board, when, edits.picked, edits.hidden]);
  // The fare of these very days, as on the slider and in the total: the month's lowest may be for another day.
  const { fare: flight, budget } = view;
  const total = (n: number) => formatMoney(Math.round(n), budget!.currency);
  const facts = [
    ...view.climate.slice(0, 2).map((c) => ({
      key: c.placeKey, label: brief.stops.find((s) => s.key === c.placeKey)?.name ?? '', value: degreeRange(c.highC.low, c.highC.high, unit), note: `by day, ${c.from === 'forecast' ? 'forecast' : 'usual'}`
    })),
    ...(flight ? [{ key: 'fare', label: 'Flights', value: `from ${formatMoney(flight.low, flight.currency)}`, note: `${PER_WORDS[flight.per]}, ${monthBasis(flight, brief.nights)}` }] : []),
    ...(budget ? [{ key: 'total', label: budget.missing.length ? 'So far' : 'In all', value: budget.low === budget.high ? total(budget.low) : `${total(budget.low)} to ${total(budget.high)}`, note: budget.missing.length ? 'the parts with a price' : 'for everyone' }] : [])
  ];
  // How soon, or which day of it: only once the dates are somebody's choice.
  const soon = tripFacts(saved, board, today).find((f) => f.label === 'Starts' || f.label === 'Today')?.value;
  const under = trip.dates === 'open' ? 'Not chosen yet' : soon;

  const during = trip.dates !== 'open' && today >= when.start && today <= view.end;
  const planned = during ? planDates(saved, board, today).filter((p) => p.at === today) : [];
  const picked = useMemo(() => pickedNames(board, edits.picked), [board, edits.picked]);
  const list = planned.length ? planned.map((p) => p.label) : picked;
  const shown = list.length > MOST ? list.slice(0, MOST - 1) : list;
  const more = list.length - shown.length;
  const head = planned.length ? `Today, ${formatDay(today, 'weekday')}` : 'Picked';
  const next = nextStep(board, view.when, edits.hidden, today);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 pb-2 [container-type:inline-size]">
      <div className="-mx-2 flex min-w-0 flex-wrap items-center gap-x-1">
        <div className="flex min-w-0 items-center">
          <IconButton label="A day earlier" size="sm" disabled={view.when.start <= brief.windowFrom} onClick={() => setWhen({ ...view.when, start: addDays(view.when.start, -1) })}><ChevronLeft className="size-4" /></IconButton>
          <span className="min-w-[6.5rem] text-center text-[length:var(--ds-text-base)] font-semibold leading-5 tabular-nums text-[var(--ds-ink)]">{formatSpan(view.when.start, view.end)}</span>
          <IconButton label="A day later" size="sm" disabled={view.when.start >= lastStart(brief, view.when.nights)} onClick={() => setWhen({ ...view.when, start: addDays(view.when.start, 1) })}><ChevronRight className="size-4" /></IconButton>
        </div>
        {under ? <span className={cn(QUIET, 'ms-auto tabular-nums [@container(min-width:30rem)]:pe-2')}>{under}</span> : null}
        <IconButton label="Open the whole trip" size="sm" onClick={onOpen} className={cn(!under && 'ms-auto', '[@container(min-width:30rem)]:hidden')}><ArrowUpRight className="size-4" /></IconButton>
      </div>
      <div className={cn(QUIET, 'flex items-center gap-x-3 tabular-nums')}>
        <span>{formatMonth(brief.windowFrom.slice(0, 7), 'short')}</span>
        <RailTrack board={board} view={view} onWhen={setWhen} className="flex-1" />
        <span>{formatMonth(brief.windowTo.slice(0, 7), 'short')}</span>
      </div>
      {facts.length ? (
        <dl className="m-0 mt-1 grid grid-cols-2 gap-x-5 gap-y-1.5 [@container(min-width:30rem)]:grid-cols-[repeat(auto-fit,minmax(7rem,1fr))]">
          {facts.map((f) => (
            <div key={f.key} className="min-w-0">
              <dt className={QUIET}><PlaceName>{f.label}</PlaceName></dt>
              <dd className={cn(BODY, WRAP_TEXT, 'm-0 tabular-nums')}><span className="font-semibold">{f.value}</span><span className="block text-[12px] leading-4 text-[var(--ds-muted)]">{f.note}</span></dd>
            </div>
          ))}
        </dl>
      ) : null}
      <div className="mt-1.5 min-w-0 flex-1 border-t border-[var(--ds-hairline)] pt-1.5 [@container(min-width:30rem)]:mt-2 [@container(min-width:30rem)]:pt-2">
        {list.length ? (
          <>
            {/* A narrow tile has the height for a sentence, not for a list. */}
            <p className={cn(BODY, WRAP_TEXT, 'm-0 [@container(min-width:30rem)]:hidden')}><span className="text-[var(--ds-muted)]">{`${head}: `}</span>{shown.map((t, i) => <React.Fragment key={`${i}-${t}`}>{i ? ', ' : null}<PlaceName>{t}</PlaceName></React.Fragment>)}{more ? ` and ${more} more` : null}</p>
            <h4 className={cn(SMALL_HEAD, 'hidden [@container(min-width:30rem)]:block')}>{head}</h4>
            <ul className={cn(BODY, 'm-0 hidden list-none grid-cols-2 gap-x-5 p-0 [@container(min-width:30rem)]:grid')}>
              {shown.map((t, i) => <li key={`${i}-${t}`} className={cn('min-w-0', WRAP_TEXT)}><PlaceName>{t}</PlaceName></li>)}
              {more ? <li className="text-[var(--ds-muted)]">{`and ${more} more`}</li> : null}
            </ul>
          </>
        ) : next ? null : (
          <p className={cn(QUIET, WRAP_TEXT, 'm-0')}>Nothing picked yet.</p>
        )}
        {next ? (
          <div className={cn(BODY, WRAP_TEXT, 'flex min-w-0 flex-wrap items-baseline gap-x-2', list.length > 0 && 'mt-1')}>
            <span>{next.words}</span>
            {next.link ? <Links links={[next.link]} /> : null}
          </div>
        ) : null}
      </div>
      <TextButton onClick={onOpen} className="mt-1 hidden self-start text-[var(--ds-ink)] [@container(min-width:30rem)]:inline-flex">
        Open the whole trip <ArrowUpRight aria-hidden="true" className="size-3.5" />
      </TextButton>
    </div>
  );
};
