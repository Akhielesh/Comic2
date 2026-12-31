// The dates, always in reach: once the time slider has scrolled away, one line stays at the top of the board with the
// chosen dates, what they mean, and a small track to move them from anywhere.
import React, { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { TripBoardData, TripWhen } from '../../../shared/trip/types';
import { addDays, daysBetween, type TripView } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { IconButton } from '../../ds';
import { SHADOW_SOFT, WRAP_TEXT, Z } from '../studioDesign';
import { sinceThen } from './compareWords';
import { formatMoney, formatSpan } from './format';
import { QUIET } from './listParts';
import { lastStart, moveTo, railDays, stayValueText } from './railModel';
import { noFare } from './seek';
import { degreeRange, useTempUnit } from './temperature';

/** The whole window as a line with the stay on it. The finger works on the browser's own slider laid over it. */
export const RailTrack: React.FC<{ board: TripBoardData; view: TripView; onWhen(when: TripWhen): void; className?: string }> = ({ board, view, onWhen, className }) => {
  const [unit] = useTempUnit();
  const { brief } = board;
  const { when } = view;
  const days = railDays(brief);
  const at = daysBetween(brief.windowFrom, when.start);
  const most = daysBetween(brief.windowFrom, lastStart(brief, when.nights));
  const left = (at / days) * 100;
  const wide = (when.nights / days) * 100;
  return (
    <span className={cn('relative block h-6 min-w-0 rounded-[var(--ds-radius-sm)] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[color:var(--ds-focus)] coarse:h-11', className)}>
      <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-ds-ink/[0.14]" />
      <span aria-hidden="true" className="absolute top-1/2 h-3 min-w-3 -translate-y-1/2 rounded-full bg-[var(--ds-ink)]" style={{ left: `min(${left}%, calc(100% - 0.75rem))`, width: `${wide}%` }} />
      <input
        type="range"
        min={0}
        max={Math.max(1, most)}
        value={at}
        aria-label="Dates of the trip"
        aria-valuetext={stayValueText(view, unit, brief.nights, noFare(board))}
        onChange={(e) => onWhen(moveTo(brief, when, addDays(brief.windowFrom, Number(e.target.value))))}
        className="absolute inset-0 m-0 h-full w-full cursor-ew-resize touch-pan-y opacity-0"
      />
    </span>
  );
};

/** `then`: the dates every change is measured against. `parts`: the way to the parts of the board, while no list of them stands beside it. */
export const SlimRail: React.FC<{ board: TripBoardData; view: TripView; then?: TripView; shown: boolean; onWhen(when: TripWhen): void; parts?: React.ReactNode }> = ({ board, view, then, shown, onWhen, parts }) => {
  const [unit] = useTempUnit();
  const since = useMemo(() => (then ? sinceThen(board, then, view, unit) : {}), [board, then, view, unit]);
  const { brief } = board;
  const { when, budget, fare: flight } = view;
  const climate = view.climate[0];
  const place = climate ? brief.stops.find((s) => s.key === climate.placeKey)?.name : undefined;
  // The last one is what the trip costs, or else the fare, and it is there at every width.
  const facts = [
    climate ? { key: 'weather', name: `${climate.from === 'forecast' ? 'Forecast' : 'Usual'} high${place ? ` in ${place}` : ''}`, value: degreeRange(climate.highC.low, climate.highC.high, unit), change: since.high } : null,
    flight ? { key: 'fare', name: flight.stale ? 'Flights, other dates' : 'Flights from', value: formatMoney(flight.low, flight.currency), change: since.flight } : null,
    budget ? { key: 'total', name: budget.missing.length ? 'So far from' : 'Trip from', value: formatMoney(Math.round(budget.low), budget.currency), change: since.total } : null
  ].filter((f) => !!f);

  return (
    <div className={cn('pointer-events-none sticky top-[var(--trip-top,0px)] h-0', Z.chrome)}>
      <div
        data-trip-slim=""
        data-shown={shown || undefined}
        inert={!shown}
        className={cn(
          // Rows light up a little wider than the text, so the bar is wider too: nothing shows at its sides.
          'absolute -inset-x-3 top-0 border-b border-[var(--ds-hairline)] bg-[var(--ds-surface)] px-3 py-1 transition-[opacity,translate,visibility] duration-[var(--ds-motion-panel)] ease-[var(--ds-ease)] motion-reduce:transition-none',
          SHADOW_SOFT,
          shown ? 'pointer-events-auto visible translate-y-0 opacity-100' : 'invisible -translate-y-2 opacity-0'
        )}
      >
        <div className="flex min-w-0 items-center gap-x-4">
          <div className="flex min-w-0 shrink-0 items-center">
            <IconButton label="A day earlier" size="sm" disabled={when.start <= brief.windowFrom} onClick={() => onWhen(moveTo(brief, when, addDays(when.start, -1)))}><ChevronLeft className="size-4" /></IconButton>
            <span className={cn('min-w-[7.5rem] text-center text-[length:var(--ds-text-base)] font-semibold leading-5 tabular-nums text-[var(--ds-ink)]', WRAP_TEXT)}>{formatSpan(when.start, view.end)}</span>
            <IconButton label="A day later" size="sm" disabled={when.start >= lastStart(brief, when.nights)} onClick={() => onWhen(moveTo(brief, when, addDays(when.start, 1)))}><ChevronRight className="size-4" /></IconButton>
          </div>
          <RailTrack board={board} view={view} onWhen={onWhen} className="hidden flex-1 [@container(min-width:40rem)]:block" />
          <dl className="m-0 ms-auto flex shrink-0 items-center gap-x-5">
            {facts.map((f, i) => (
              <div key={f.key} className={cn('min-w-0 text-end', i === facts.length - 2 && 'hidden [@container(min-width:58rem)]:block', i < facts.length - 2 && 'hidden [@container(min-width:72rem)]:block')}>
                <dt className={cn(QUIET, 'leading-4')}>{f.name}</dt>
                <dd data-slim={f.key} className="m-0 truncate text-[13px] font-semibold leading-4 tabular-nums text-[var(--ds-ink)]">
                  {f.value}
                  {f.change ? <span className="font-normal text-[var(--ds-muted)]">{`, ${f.change}`}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
          {parts ? <div className="hidden min-w-0 shrink-0 [@container(min-width:40rem)]:block [@container(min-width:80rem)]:hidden">{parts}</div> : null}
        </div>
        <div className="flex min-w-0 items-center gap-x-3 coarse:-mb-1 [@container(min-width:40rem)]:hidden">
          <RailTrack board={board} view={view} onWhen={onWhen} className="flex-1" />
          {parts ? <div className="min-w-0 max-w-[60%] shrink-0">{parts}</div> : null}
        </div>
      </div>
    </div>
  );
};
