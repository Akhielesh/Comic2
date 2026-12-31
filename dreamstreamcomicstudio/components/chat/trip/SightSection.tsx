// What to see: why go, what a ticket costs, how long it takes, whether it is open on the days they are there, and when
// to book. A booking date is shown only when a source says how long before.
import React, { useMemo } from 'react';
import { CalendarClock } from 'lucide-react';
import { entersFree } from '../../../shared/trip/free';
import type { TripBoardData, TripSight, TripWhen } from '../../../shared/trip/types';
import { endOf } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { FilterChips, Segmented } from '../../ds';
import { useWidgetView } from '../artifacts/kit';
import { WRAP_TEXT } from '../studioDesign';
import type { TripSectionProps } from './contract';
import { formatDay, formatMinutes, formatSpan, keepDates } from './format';
import { VisitHours } from './HoursLine';
import { awayFrom, bookBy, byStop, datedLinks, daysAt, factsLine, gapsInList, isWish, itemSrc, placeName, sortItems, todayHere, visitsOf, withDirections, type SortKey } from './listModel';
import { AskMore, AwayLine, BODY, Fact, Facts, GapLines, Item, ITEM_LIST, lackWords, ListHead, mostHave, NotFound, Points, PriceFigure, PutAway, QUIET, quietNote, RateNote, Section, SORT_WORDS, TextButton, useFew, useReorder } from './listParts';
import { PhotoSet } from './PlacePhoto';

const HEADS = { pros: 'Worth it for', cons: 'Know before you go' };

/** "Book by 3 April": tied to the day of the visit, moving with the slider. */
const BookAhead: React.FC<{ sight: TripSight; board: TripBoardData; when: TripWhen }> = ({ sight, board, when }) => {
  if (!sight.bookAhead) return null;
  const by = bookBy(sight.bookAhead, sight, board, when, todayHere());
  const visit = by ? `${by.planned ? 'your visit on' : 'your first day there,'} ${keepDates(formatDay(by.visit))}` : '';
  return (
    <p className={cn(BODY, WRAP_TEXT, 'm-0 flex gap-1.5')}>
      <CalendarClock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0">
        {by ? (
          <><span className="font-semibold tabular-nums">{by.past ? `The time to book was ${formatDay(by.by, 'long')}` : `Book by ${keepDates(formatDay(by.by, 'long'))}`}</span>, for {visit}. </>
        ) : null}
        <Fact src={sight.bookAhead.src} sources={board.sources} fact={sight.bookAhead.text} className={by ? 'text-[var(--ds-muted)]' : undefined}>{sight.bookAhead.text}</Fact>
      </span>
    </p>
  );
};

export const SightSection: React.FC<TripSectionProps> = ({ board, view, edits, mode, focused, onFocusItem }) => {
  const { brief, sources } = board;
  const [sort, setSort] = useWidgetView<SortKey>('trip-sight-sort', 'fit');
  const [stop, setStop] = useWidgetView<string>('trip-sight-stop', 'all');

  const kept = useMemo(() => board.sights.filter((s) => !edits.hidden.has(s.key)), [board.sights, edits.hidden]);
  const sorted = useMemo(() => sortItems(kept, sort, board), [kept, sort, board]);
  const stops = brief.stops.filter((p) => kept.some((s) => s.placeKey === p.key));
  const canFilter = stops.length > 1 && kept.length >= 5;
  const inStop = canFilter && stop !== 'all' ? sorted.filter((s) => s.placeKey === stop) : sorted;
  const { shown, more, showAll } = useFew('sights', inStop, mode === 'card' ? 4 : 6, (s) => s.placeKey);
  const list = useReorder<HTMLDivElement>(shown.map((s) => s.key).join('|'));
  const pictures = useMemo(() => board.sights.map((s) => ({ name: s.name, image: s.image })), [board.sights]);

  if (!board.sights.length) {
    const none = quietNote({ board }, 'sights', 'No sights were found.');
    return none ? <Section name="sights" title="What to see" said={none} /> : null;
  }

  const today = todayHere();
  const priced = mostHave(kept, (s) => s.price);
  const open = mostHave(kept, (s) => s.hours);
  const timed = mostHave(kept, (s) => s.minutes);
  const placed = kept.some((s) => awayFrom(s, board, edits.picked));
  const soon = kept
    .map((s) => ({ s, by: bookBy(s.bookAhead, s, board, view.when, today) }))
    .filter((x): x is { s: TripSight; by: NonNullable<ReturnType<typeof bookBy>> } => !!x.by && !x.by.past)
    .sort((a, b) => a.by.by.localeCompare(b.by.by))[0];
  // A town visited twice has its sights once, with the hours of both visits.
  const groups = byStop(shown, brief, view.when).filter((g) => !g.again);

  return (
    <Section
      name="sights"
      title="What to see"
      said={soon ? <span className="tabular-nums">First to book: {soon.s.name}, by {formatDay(soon.by.by, 'long')}.</span> : null}
      tools={kept.length > 2 && kept.filter((s) => s.price).length > 1 ? <Segmented<SortKey> label="Sort sights" size="sm" value={sort === 'price' ? 'price' : 'fit'} onChange={(v) => setSort(v)} options={(['fit', 'price'] as const).map((value) => ({ value, label: SORT_WORDS[value] }))} /> : null}
    >
      {canFilter ? (
        <FilterChips
          className="mb-2" label="Show sights in" countNoun="sights" scroll value={stop} onChange={setStop}
          options={[{ value: 'all', label: 'All', count: kept.length }, ...stops.map((p) => ({ value: p.key, label: p.name, count: kept.filter((s) => s.placeKey === p.key).length }))]}
        />
      ) : null}
      <PhotoSet label="Pictures of the sights" photos={pictures}>
        <div ref={list} className="space-y-7">
          {groups.map((g) => {
            const visits = visitsOf(brief, g.key);
            return (
              <div key={g.key}>
                {brief.stops.length > 1 && g.name ? <ListHead name={g.name}>{(visits.length ? visits : [null]).map((v) => (v ? daysAt(brief, v.key, view.when) : g.when)).flatMap((w) => (w ? [formatSpan(w.start, endOf(w))] : [])).join(' and ') || 'no day there on this trip'}</ListHead> : null}
                <ul className={ITEM_LIST}>
                  {g.items.map((sight) => {
                    const away = awayFrom(sight, board, edits.picked);
                    return (
                      <Item
                        key={sight.key} itemKey={sight.key} name={sight.name} image={sight.image} edits={edits} focused={focused} onFocusItem={onFocusItem}
                        meta={factsLine([sight.kind, isWish(sight.name, brief) ? 'you asked for this' : null])}
                        links={withDirections(datedLinks(sight.links, visits.length ? daysAt(brief, g.key, view.when) : g.when, brief, view.when), sight)} src={itemSrc(sight)} sources={sources}
                        lead={<>
                          {sight.why ? <p className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[60ch]')}><Fact src={sight.src} sources={sources} fact={sight.why}>{sight.why}</Fact></p> : null}
                          {sight.hours ? <VisitHours hours={sight.hours} visits={visits} board={board} when={view.when} placeKey={sight.placeKey} /> : open ? <p className={cn(QUIET, 'm-0')}>No opening hours found</p> : null}
                          <BookAhead sight={sight} board={board} when={view.when} />
                        </>}
                        points={sight.pros.length || sight.cons.length ? <Points pros={sight.pros} cons={sight.cons} heads={HEADS} sources={sources} /> : null}
                        facts={<Facts rows={[
                          { label: 'Ticket', value: sight.price ? <PriceFigure price={sight.price} sources={sources} board={board} /> : entersFree(sight) ? <span className="text-[length:var(--ds-text-base)] font-semibold">Free</span> : priced ? <NotFound /> : null },
                          { label: 'Time needed', value: sight.minutes ? <span className="text-[length:var(--ds-text-base)] font-semibold tabular-nums">{formatMinutes(sight.minutes)}</span> : timed ? <NotFound>Not known</NotFound> : null },
                          { label: 'Distance', value: away ? <AwayLine away={away} /> : placed ? <NotFound>Not known</NotFound> : null }
                        ]} />}
                      />
                    );
                  })}
                </ul>
                <GapLines gaps={gapsInList(board, 'sights', visits.length ? visits.map((v) => v.key) : [g.key])} brief={brief} when={view.when} />
              </div>
            );
          })}
        </div>
      </PhotoSet>
      {more ? <TextButton className="mt-1" onClick={showAll}>{`Show ${more} more`}</TextButton> : null}
      <PutAway items={board.sights} edits={edits}>
        <span className={cn(QUIET, WRAP_TEXT, 'leading-5')}>{[lackWords(kept, [{ what: 'ticket price', has: (s) => s.price || entersFree(s) }, { what: 'opening time', has: (s) => s.hours }, { what: 'visiting time', has: (s) => s.minutes }]), placed ? 'Distances are in a straight line.' : null].filter(Boolean).join(' ')}</span>
        <RateNote prices={kept.map((s) => s.price)} board={board} />
        <AskMore words="Find more to see" text={`Find more to see for my trip "${brief.title}"${stop !== 'all' && canFilter ? ` in ${placeName(brief, stop) ?? 'the same towns'}` : ''}. Keep what I have.`} />
      </PutAway>
    </Section>
  );
};
