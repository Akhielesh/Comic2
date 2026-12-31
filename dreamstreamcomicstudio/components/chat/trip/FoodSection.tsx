// Where to eat, led by the question that matters most to somebody with a diet: how sure are we that this kitchen can
// feed them. The answer is a sentence with its reason, never a coloured badge, and "ask first" is an answer too.
import React, { useMemo } from 'react';
import type { DietMatch, TripFood } from '../../../shared/trip/types';
import { cn } from '../../../lib/utils';
import { FilterChips, Segmented } from '../../ds';
import { useWidgetView } from '../artifacts/kit';
import { WRAP_TEXT } from '../studioDesign';
import { dietSentence, dietWords } from './boardFacts';
import type { TripSectionProps } from './contract';
import { VisitHours } from './HoursLine';
import { awayFrom, datedLinks, daysAt, gapsInList, heard, itemSrc, matchWords, placeName, sortItems, visitsOf, withDirections, type SortKey } from './listModel';
import { AskMore, AwayLine, BODY, DoorLine, Fact, Facts, GapLines, Item, ITEM_LIST, lackWords, ListHead, mostHave, NotFound, Points, PriceFigure, PutAway, QUIET, quietNote, RateNote, RatingLine, Section, SORT_WORDS, TextButton, useFew, useReorder } from './listParts';
import { PhotoSet } from './PlacePhoto';

const MATCHES: DietMatch[] = ['all', 'marked', 'said', 'ask'];
const HEAD: Record<DietMatch, string> = {
  all: 'The whole kitchen fits',
  marked: 'Marks the dishes that fit',
  said: 'People say it can feed you',
  ask: 'Ask first'
};
const COUNT: Record<DietMatch, (n: number) => string> = {
  all: (n) => `${n} ${n === 1 ? 'kitchen fits' : 'kitchens fit'} entirely`,
  marked: (n) => `${n} ${n === 1 ? 'marks' : 'mark'} the dishes that fit`,
  said: (n) => `reviews say ${n} can`,
  ask: (n) => `ask ${n} first`
};
const HEADS = { pros: 'People like', cons: 'People dislike' };
const NONE = { pros: 'Nothing found', cons: 'No complaints found' };

export { matchWords } from './listModel';

export const FoodSection: React.FC<TripSectionProps> = ({ board, view, edits, mode, focused, onFocusItem }) => {
  const { brief, sources } = board;
  const [sort, setSort] = useWidgetView<SortKey>('trip-food-sort', 'fit');
  const [stop, setStop] = useWidgetView<string>('trip-food-stop', 'all');
  const diet = dietWords(brief);

  const kept = useMemo(() => board.food.filter((f) => !edits.hidden.has(f.key)), [board.food, edits.hidden]);
  const sorted = useMemo(() => sortItems(kept, sort, board), [kept, sort, board]);
  const stops = brief.stops.filter((p) => kept.some((f) => f.placeKey === p.key));
  const canFilter = stops.length > 1 && kept.length >= 5;
  const inStop = canFilter && stop !== 'all' ? sorted.filter((f) => f.placeKey === stop) : sorted;
  const { shown, more, showAll } = useFew('food', inStop, mode === 'card' ? 4 : 6, (f) => f.placeKey);
  const list = useReorder<HTMLDivElement>(shown.map((f) => f.key).join('|'));
  const pictures = useMemo(() => board.food.map((f) => ({ name: f.name, image: f.image })), [board.food]);

  if (!board.food.length) {
    const none = quietNote({ board }, 'food', diet ? `No kitchen was found for: ${diet}.` : 'No places to eat were found.');
    return none ? <Section name="food" title="Where to eat" said={none} /> : null;
  }

  const sorts: SortKey[] = ['fit', ...(kept.filter((f) => f.price).length > 1 ? (['price'] as const) : []), ...(kept.filter((f) => f.rating).length > 1 ? (['rating'] as const) : [])];
  const count = (m: DietMatch) => kept.filter((f) => f.match === m).length;
  const tally = MATCHES.filter(count).map((m) => COUNT[m](count(m)));
  // Grouped by how sure we are, whatever the sort: a better rating never makes a kitchen safer.
  const groups: { key: string; head?: DietMatch; items: TripFood[] }[] = diet
    ? MATCHES.map((m) => ({ key: m, head: m, items: shown.filter((f) => f.match === m) })).filter((g) => g.items.length)
    : [{ key: 'every', items: [...shown] }];

  const priced = mostHave(kept, (f) => f.price);
  const rated = mostHave(kept, (f) => f.rating);
  const timed = mostHave(kept, (f) => f.hours);
  const faulted = mostHave(kept, (f) => heard(f).cons.length);
  const placed = kept.some((f) => awayFrom(f, board, edits.picked));

  /** The same reason for a whole group is said once, under its heading. */
  const sameWhy = (items: readonly TripFood[]): string | null => (diet && items.length > 1 && items[0].matchWhy && items.every((f) => f.matchWhy === items[0].matchWhy) ? matchWords(items[0].matchWhy) : null);

  const item = (food: TripFood, whySaid: boolean) => {
    // A town visited twice is open on other days the second time.
    const visits = visitsOf(brief, food.placeKey);
    const when = daysAt(brief, food.placeKey, view.when);
    const town = brief.stops.length > 1 ? placeName(brief, food.placeKey) : undefined;
    const away = awayFrom(food, board, edits.picked);
    const said = heard(food);
    return (
      <Item
        key={food.key} itemKey={food.key} name={food.name} meta={[food.cuisine, food.area, town].filter(Boolean).join(', ')} image={food.image} note={food.note}
        edits={edits} focused={focused} onFocusItem={onFocusItem}
        links={withDirections(datedLinks(food.links, when, brief, view.when), food)} src={itemSrc(food)} sources={sources}
        lead={<>
          {food.matchWhy && diet && !whySaid ? <p className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[60ch] font-medium')}><Fact src={food.src} sources={sources} fact={matchWords(food.matchWhy)}>{matchWords(food.matchWhy)}</Fact></p> : null}
          <DoorLine door={said.door} sources={sources} />
          {food.hours ? <VisitHours hours={food.hours} visits={visits} board={board} when={view.when} placeKey={food.placeKey} /> : timed ? <p className={cn(QUIET, 'm-0')}>No opening hours found</p> : null}
        </>}
        points={said.pros.length || said.cons.length ? <Points pros={said.pros} cons={said.cons} heads={HEADS} none={faulted ? NONE : { pros: NONE.pros }} sources={sources} /> : null}
        facts={<Facts rows={[
          { label: 'Price', value: food.price ? <PriceFigure price={food.price} sources={sources} board={board} /> : priced ? <NotFound /> : null },
          { label: 'Rating', value: food.rating ? <RatingLine rating={food.rating} sources={sources} /> : rated ? <NotFound /> : null },
          { label: 'Distance', value: away ? <AwayLine away={away} /> : placed ? <NotFound>Not known</NotFound> : null }
        ]} />}
      />
    );
  };

  return (
    <Section
      name="food"
      title="Where to eat"
      said={diet ? <><span className="text-[var(--ds-ink)]">{dietSentence(brief)}.</span>{tally.length ? ` ${tally.join(', ').replace(/^./, (c) => c.toUpperCase())}.` : null}</> : null}
      tools={kept.length > 2 && sorts.length > 1 ? <Segmented<SortKey> label="Sort places to eat" size="sm" value={sorts.includes(sort) ? sort : 'fit'} onChange={(v) => setSort(v)} options={sorts.map((value) => ({ value, label: SORT_WORDS[value] }))} /> : null}
    >
      {canFilter ? (
        <FilterChips
          className="mb-2" label="Show kitchens in" countNoun="kitchens" scroll value={stop} onChange={setStop}
          options={[{ value: 'all', label: 'All', count: kept.length }, ...stops.map((p) => ({ value: p.key, label: p.name, count: kept.filter((f) => f.placeKey === p.key).length }))]}
        />
      ) : null}
      <PhotoSet label="Pictures of the places to eat" photos={pictures}>
      <div ref={list} className="space-y-7">
        {groups.map((g) => {
          const why = sameWhy(g.items);
          return (
            <div key={g.key}>
              {g.head ? <ListHead name={HEAD[g.head]} /> : null}
              {why ? <p className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[68ch]')}><Fact src={g.items[0].src} sources={sources} fact={why}>{why}</Fact></p> : null}
              <ul className={ITEM_LIST}>{g.items.map((f) => item(f, !!why))}</ul>
            </div>
          );
        })}
      </div>
      </PhotoSet>
      {more ? <TextButton className="mt-1" onClick={showAll}>{`Show ${more} more`}</TextButton> : null}
      <GapLines gaps={gapsInList(board, 'food', [...new Set(kept.map((f) => f.placeKey))])} brief={brief} when={view.when} />
      <PutAway items={board.food} edits={edits}>
        <span className={cn(QUIET, WRAP_TEXT, 'leading-5')}>{[lackWords(kept, [{ what: 'price', has: (f) => f.price }, { what: 'rating', has: (f) => f.rating }, { what: 'opening time', has: (f) => f.hours }, { what: 'complaint', has: (f) => f.cons.length || !f.pros.length }]), placed ? 'Distances are in a straight line.' : null].filter(Boolean).join(' ')}</span>
        <RateNote prices={kept.map((f) => f.price)} board={board} />
        <AskMore words="Find more places to eat" text={`Find more places to eat for my trip "${brief.title}"${stop !== 'all' && canFilter ? ` in ${placeName(brief, stop) ?? 'the same towns'}` : ''}${diet ? ` that fit: ${diet}` : ''}. Keep the ones I have.`} />
      </PutAway>
    </Section>
  );
};
