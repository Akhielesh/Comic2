// What is on while they are there: public holidays, festivals, and how busy the month is. Only what a page says, and a
// quiet stretch is said too, because "nothing special" is an answer to a person choosing dates.
import React, { useMemo } from 'react';
import type { TripMonthMood } from '../../../shared/trip/types';
import { addDays, endOf } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { FONT_DISPLAY, WRAP_TEXT } from '../studioDesign';
import type { TripSectionProps } from './contract';
import { formatDay, formatMonth, formatSpan } from './format';
import { closedDays, type ClosedDay } from './closedDays';
import { daysAt, placeName } from './listModel';
import { PlaceName } from './PlaceName';
import { BODY, Fact, LIST, QUIET, quietNote, Section, SMALL_HEAD } from './listParts';

const CROWDS: Record<NonNullable<TripMonthMood['crowds']>, string> = { quiet: 'is a quiet month', normal: 'is neither quiet nor busy', busy: 'is a busy month' };

/** More days than this are too narrow to read. */
const MOST_DAYS = 15;
const NAMES = 3;
const ROW = 'grid gap-x-6 gap-y-0.5 py-2 [@container(min-width:30rem)]:grid-cols-[7rem_minmax(0,1fr)]';

/**
 * The days of the trip as a row of dates: the town under them, a bar for what is on, a mark where something is shut. The
 * words are in the list below it, so it says nothing to a screen reader.
 */
const TripDays: React.FC<Pick<TripSectionProps, 'board' | 'view'> & { closed: readonly ClosedDay[] }> = ({ board, view, closed }) => {
  const { start, nights } = view.when;
  const days = Array.from({ length: nights + 1 }, (_, i) => addDays(start, i));
  if (days.length > MOST_DAYS || days.length < 2) return null;
  const at = (day: string) => Math.min(days.length - 1, Math.max(0, days.indexOf(day < days[0] ? days[0] : day > days[days.length - 1] ? days[days.length - 1] : day)));
  const cols = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` };
  const stops = board.brief.stops.flatMap((s) => { const w = daysAt(board.brief, s.key, view.when); return w ? [{ s, w }] : []; });
  const air = Math.min(view.when.lands ?? 0, days.length - 1);
  const shut = new Set(closed.map((c) => c.day));
  return (
    <div aria-hidden="true" data-trip-days="" className="mb-2 space-y-1.5">
      <div className="grid gap-x-1" style={cols}>
        {days.map((d) => {
          const [weekday] = formatDay(d, 'weekday').split(/[ ,]+/);
          return (
            <span key={d} className="min-w-0 text-center">
              <span className="block text-[12px] leading-4 text-[var(--ds-muted)]">{days.length > 9 ? weekday.charAt(0) : weekday}</span>
              <span className={cn(FONT_DISPLAY, 'block text-[length:var(--ds-text-md)] font-semibold leading-6 tabular-nums text-[var(--ds-ink)]')}>{Number(d.slice(8))}</span>
              <span className={cn('mx-auto block size-1.5 rounded-full', shut.has(d) ? 'ring-1 ring-inset ring-[var(--ds-ink)]' : 'opacity-0')} />
            </span>
          );
        })}
      </div>
      {stops.length > 1 || air > 0 ? (
        <div className="grid gap-x-1" style={cols}>
          {air > 0 ? <span className={cn(QUIET, 'min-w-0 border-t-2 border-dashed border-[var(--ds-control-border)] pt-0.5 leading-4 [overflow-wrap:anywhere]')} style={{ gridColumn: `1 / ${air + 1}` }}>In the air</span> : null}
          {stops.map(({ s, w }, i) => {
            const from = at(w.start);
            // A travel day belongs to the town one wakes up in; the last town has the day of the way home as well.
            const to = i === stops.length - 1 ? days.length : Math.max(from + 1, at(endOf(w)));
            return <span key={s.key} className={cn(QUIET, 'min-w-0 border-t-2 border-[var(--ds-ink)] pt-0.5 leading-4 [overflow-wrap:anywhere]')} style={{ gridColumn: `${from + 1} / ${to + 1}` }}><PlaceName>{s.name}</PlaceName></span>;
          })}
        </div>
      ) : null}
      {view.events.slice(0, 3).map((e) => {
        const [from, to] = [at(e.on.from), at(e.on.to) + 1];
        // One day of fifteen is narrower than a word. The name stands in the bar, before it or after it: where most days are.
        const [before, inside, after] = [from, to - from, days.length - to];
        const words = inside >= Math.max(before, after) ? 'in' : after >= before ? 'after' : 'before';
        const name = <PlaceName>{e.name}</PlaceName>;
        return (
          <div key={e.key} data-event={e.key} className="grid gap-x-1" style={cols}>
            <span className={words === 'in' ? cn(QUIET, 'min-w-0 rounded-[var(--ds-radius-sm)] bg-[var(--ds-well-strong)] px-1.5 leading-5 text-[var(--ds-ink)]', WRAP_TEXT) : 'h-1.5 self-center rounded-full bg-[var(--ds-ink)]'} style={{ gridColumn: `${from + 1} / ${to + 1}`, gridRow: 1 }}>{words === 'in' ? name : null}</span>
            {words === 'in' ? null : <span className={cn(QUIET, 'min-w-0 px-0.5 leading-5 text-[var(--ds-ink)]', words === 'before' && 'text-end', WRAP_TEXT)} style={{ gridColumn: words === 'after' ? `${to + 1} / ${days.length + 1}` : `1 / ${from + 1}`, gridRow: 1 }}>{name}</span>}
          </div>
        );
      })}
    </div>
  );
};

export const DatesSection: React.FC<TripSectionProps> = ({ board, view, edits }) => {
  const { events, mood } = view;
  const closed = useMemo(() => closedDays(board, view.when, edits.hidden), [board, view.when, edits.hidden]);
  // Which month is busy may be known before the holidays are.
  if (!events.length && !mood && !closed.length && !board.events.length && board.moods.length) return null;
  if (!board.events.length && !board.moods.length && !closed.length) {
    const none = quietNote({ board }, 'calendar', 'No public holidays or events were found for these places.');
    return none ? <Section name="dates" title="On your dates" said={none} /> : null;
  }
  const said = events.length ? undefined : board.events.length ? `No public holiday or event we know of falls on ${formatSpan(view.when.start, view.end)}.` : undefined;
  return (
    <Section name="dates" title="On your dates" said={said}>
      <TripDays board={board} view={view} closed={closed} />
      {events.length || mood || closed.length ? (
        <ul className={LIST}>
          {events.map((e) => {
            const where = e.placeKey ? placeName(board.brief, e.placeKey) : undefined;
            return (
              <li key={e.key} className={ROW}>
                <span className={cn(SMALL_HEAD, 'leading-5 tabular-nums')}>{e.on.from === e.on.to ? formatDay(e.on.from, 'weekday') : formatSpan(e.on.from, e.on.to)}</span>
                <p className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[68ch]')}>
                  <Fact src={e.src} sources={board.sources} fact={e.name} className="font-medium"><PlaceName>{e.name}</PlaceName></Fact>
                  {where ? `, ${where}` : null}. {e.effect ? <span className="text-[var(--ds-muted)]">{e.effect.replace(/[.\s]+$/, '')}.</span> : null}
                </p>
              </li>
            );
          })}
          {closed.slice(0, 4).map((c) => (
            <li key={c.day} className={ROW}>
              <span className={cn(SMALL_HEAD, 'leading-5 tabular-nums')}>{formatDay(c.day, 'weekday')}</span>
              <p className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[68ch]')}>
                <span className="text-[var(--ds-muted)]">Closed: </span>
                {c.items.slice(0, NAMES).map((x, i) => <React.Fragment key={x.key}>{i ? ', ' : null}<Fact src={x.src} sources={board.sources} fact={`${x.name} is closed`}><PlaceName>{x.name}</PlaceName></Fact></React.Fragment>)}
                {c.items.length > NAMES ? ` and ${c.items.length - NAMES} more` : null}.
              </p>
            </li>
          ))}
          {mood ? (
            <li className={ROW}>
              <span className={cn(SMALL_HEAD, 'leading-5')}>How busy</span>
              <p className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[68ch]')}>
                {mood.crowds ? <><Fact src={mood.src} sources={board.sources} fact={`${formatMonth(view.month)} ${CROWDS[mood.crowds]}`}>{`${formatMonth(view.month)} ${CROWDS[mood.crowds]}`}</Fact>. </> : null}
                {mood.text ? <Fact src={mood.src} sources={board.sources} fact={mood.text} className="text-[var(--ds-muted)]">{`${mood.text.replace(/[.\s]+$/, '')}.`}</Fact> : null}
              </p>
            </li>
          ) : null}
        </ul>
      ) : null}
    </Section>
  );
};
