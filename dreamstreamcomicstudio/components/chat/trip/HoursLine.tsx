// Opening hours for the days somebody is really there: one sentence, and a small strip that shows the open days at a
// glance. Hours in a form the card cannot read are shown exactly as they were published.
import React from 'react';
import type { TripBoardData, TripPlace, TripWhen } from '../../../shared/trip/types';
import { endOf } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { WRAP_TEXT } from '../studioDesign';
import { formatDay, formatSpan } from './format';
import { hoursOn } from './hours';
import { daysAt } from './listModel';
import { BODY, QUIET } from './listParts';

/** More days than this say nothing at a glance: the sentence carries it alone. */
const STRIP_DAYS = 10;

const letter = (day: string): string => formatDay(day, 'weekday').charAt(0);

const Published: React.FC<{ hours: string }> = ({ hours }) => <p className={cn(BODY, WRAP_TEXT, 'm-0')}><span className="text-[var(--ds-muted)]">Hours as published: </span>{hours}</p>;

export const HoursLine: React.FC<{ hours?: string; when: TripWhen; board: Pick<TripBoardData, 'events'>; placeKey?: string }> = ({ hours, when, board, placeKey }) => {
  if (!hours) return null;
  const view = hoursOn(hours, when, board, placeKey);
  if (!view) return <Published hours={hours} />;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
      <p className={cn(BODY, WRAP_TEXT, 'm-0 tabular-nums')}>{view.text}</p>
      {view.closed.length && view.days.length <= STRIP_DAYS ? (
        <span aria-hidden="true" className="inline-flex shrink-0 gap-0.5">
          {view.days.map((d) => (
            <span
              key={d.day}
              className={cn(
                'grid size-5 place-items-center rounded-[var(--ds-radius-sm)] text-[12px] font-medium leading-none transition-colors duration-[var(--ds-motion-medium)] motion-reduce:transition-none',
                d.spans.length ? 'bg-[var(--ds-well-strong)] text-[var(--ds-ink)]' : 'text-[var(--ds-muted)] line-through ring-1 ring-inset ring-[var(--ds-hairline)]'
              )}
            >
              {letter(d.day)}
            </span>
          ))}
        </span>
      ) : null}
    </div>
  );
};

/** The same for a town the trip goes to more than once: the hours of each visit, under its own dates. */
export const VisitHours: React.FC<{ hours?: string; visits: readonly TripPlace[]; board: Pick<TripBoardData, 'events' | 'brief'>; when: TripWhen; placeKey: string }> = ({ hours, visits, board, when, placeKey }) => {
  if (!hours) return null;
  const read = visits.flatMap((v) => { const there = daysAt(board.brief, v.key, when); return there ? [{ key: v.key, when: there }] : []; });
  // Nobody is there on any day, so the hours stand as they were published.
  if (visits.length && !read.length) return <Published hours={hours} />;
  if (read.length < 2 || !hoursOn(hours, when, board, placeKey)) return <HoursLine hours={hours} when={read[0]?.when ?? when} board={board} placeKey={placeKey} />;
  return (
    <div className="space-y-1">
      {read.map((v) => (
        <div key={v.key}>
          <p className={cn(QUIET, 'm-0 tabular-nums')}>{formatSpan(v.when.start, endOf(v.when))}</p>
          <HoursLine hours={hours} when={v.when} board={board} placeKey={placeKey} />
        </div>
      ))}
    </div>
  );
};
