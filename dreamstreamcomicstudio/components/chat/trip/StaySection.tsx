// Where to stay: the reason a place suits this person first, then what it costs for their nights, what guests like
// beside what they complain about, and links that open on the dates of that stop. Two or more can be put side by side.
import React, { useMemo } from 'react';
import { Check } from 'lucide-react';
import type { TripBoardData, TripPoint, TripSource, TripStay, TripWhen } from '../../../shared/trip/types';
import { addDays, bedWhen, endOf, manyRooms, roomFits, type TripView } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { Button, FilterChips, FILTER_CHIP, FILTER_CHIP_ON, Segmented } from '../../ds';
import { NumberRoll, useMeasure, useWidgetView } from '../artifacts/kit';
import { CHIP_VARIANT, FOCUS_RING, WRAP_TEXT } from '../studioDesign';
import type { TripEdits, TripSectionProps } from './contract';
import { formatDay, formatLocal, formatMoney, formatMonth, formatRange, formatSpan, monthBasis, NOT_YOUR_DATES, PER_WORDS, seenFor } from './format';
import { awayFrom, byStop, datedLinks, daysAt, gapLinks, gapsInList, heard, inHomeMoney, MAYBE_LATER, itemSrc, nightsAt, placeName, sortItems, stopWhen, type SortKey } from './listModel';
import { AskMore, AwayLine, BODY, DoorLine, Fact, Facts, GapLines, HomeMoney, Item, ITEM_LIST, lackWords, Links, LIST, ListHead, mostHave, NotFound, Points, PriceFigure, priceNotes, PutAway, QUIET, quietNote, RatingLine, Section, SMALL_HEAD, SORT_WORDS, Sources, TextButton, useFew, useReorder } from './listParts';
import { NoNight } from './NoNight';
import { PlaceName } from './PlaceName';
import { PhotoSet } from './PlacePhoto';
import { nightsWords } from './railModel';

const HEADS = { pros: 'Guests like', cons: 'Guests dislike' };
const NONE = { pros: 'Nothing found', cons: 'No complaints found' };

/** The first night is booked for the day they land, not the day they leave. */
const FirstNight: React.FC<{ view: TripView; when: TripWhen }> = ({ view, when }) => {
  const words = view.landing?.days === null ? MAYBE_LATER
    : !view.when.lands ? null
      // Whoever lands at 1 AM goes to bed first, and that bed belongs to the night before.
      : view.landing?.early ? `You land at ${formatLocal(`${addDays(view.when.start, view.when.lands)}T${view.landing.early}`)} on ${formatDay(addDays(view.when.start, view.when.lands), 'weekday')}. To have a bed when you arrive, book from ${formatDay(addDays(view.when.start, view.when.lands - 1), 'weekday')}: that night is counted here.`
      : when.start > view.when.start ? `You land on ${formatDay(when.start, 'weekday')}, so the first night here is that one.`
        : `You land on ${formatDay(addDays(view.when.start, view.when.lands), 'weekday')}. The night before is spent on the way.`;
  return words ? <p className={cn(BODY, WRAP_TEXT, 'm-0 mt-0.5 max-w-[68ch] tabular-nums')}>{words}</p> : null;
};

/** The price was seen for other nights than the ones they have at that stop. */
const staleRoom = (stay: TripStay, placeKey: string, board: TripBoardData, trip: TripWhen): boolean => !!stay.price && roomFits(stay.price, board.brief, placeKey, trip) === false;

/**
 * What the nights at this stop come to for all of them, in the hotel's money and in the person's own. The sum rolls when the nights
 * change. A price of other nights is never multiplied into these: one night in May says nothing about four in August.
 */
const PriceForStay: React.FC<{ stay: TripStay; board: TripBoardData; when: TripWhen; stale?: boolean; className?: string }> = ({ stay, board, when, stale = false, className }) => {
  const { price } = stay;
  if (price?.per !== 'night' || !when.nights) return null;
  if (stale) return <HomeMoney price={price} board={board} className={cn(QUIET, 'block tabular-nums', className)} />;
  // As many rooms as the budget counts: the sum beside a hotel and the one in the budget are for the same people.
  const { rooms, words } = manyRooms(board.brief, price.covers);
  const times = when.nights * rooms;
  const total = { ...price, low: price.low * times, ...(price.high === undefined ? {} : { high: price.high * times }) };
  const home = inHomeMoney(total, board);
  const roll = (n: number) => <NumberRoll value={n} format={(v) => formatMoney(Math.round(v), price.currency)} />;
  return (
    <span className={cn(QUIET, 'block tabular-nums', className)}>
      {roll(total.low)}{total.high !== undefined && formatMoney(total.high, price.currency) !== formatMoney(total.low, price.currency) ? <> to {roll(total.high)}</> : null} for {nightsWords(when.nights)}{words ? ` in ${words}` : ''}
      {home ? <>, about {formatRange(home)}</> : null}
    </span>
  );
};

const Suits: React.FC<{ fits?: readonly TripPoint[]; sources: readonly TripSource[] }> = ({ fits, sources }) =>
  fits?.length ? (
    <ul className="m-0 list-none space-y-0.5 p-0" aria-label="Why it suits you">
      {fits.map((f, i) => (
        <li key={i} className={cn(BODY, WRAP_TEXT, 'flex gap-1.5 font-medium')}>
          <Check aria-hidden="true" className="mt-[3px] size-3.5 shrink-0" />
          <span className="min-w-0"><Fact src={f.src} sources={sources} fact={f.text}>{f.text}</Fact></span>
        </li>
      ))}
    </ul>
  ) : null;

const metaOf = (stay: TripStay): string => [stay.kind, stay.area].filter(Boolean).join(', ');

/** Sentences one after the other, or nothing. */
const spaced = (words: readonly React.ReactNode[]): React.ReactNode => {
  const said = words.filter(Boolean);
  return said.length ? said.map((w, i) => <React.Fragment key={i}>{i ? ' ' : null}{w}</React.Fragment>) : null;
};

export const StaySection: React.FC<TripSectionProps> = ({ board, view, edits, mode, focused, onFocusItem, onWhen }) => {
  const { brief, sources } = board;
  // Counted in beds, which is a night more for whoever lands before dawn.
  const beds = bedWhen(view.when);
  const [sort, setSort] = useWidgetView<SortKey>('trip-stay-sort', 'fit');
  const [stop, setStop] = useWidgetView<string>('trip-stay-stop', 'all');
  const [look, setLook] = useWidgetView<'list' | 'table'>('trip-stay-look', 'list');

  const kept = useMemo(() => board.stays.filter((s) => !edits.hidden.has(s.key)), [board.stays, edits.hidden]);
  const sorted = useMemo(() => sortItems(kept, sort, board), [kept, sort, board]);
  const stops = brief.stops.filter((p) => kept.some((s) => s.placeKey === p.key));
  const canFilter = stops.length > 1 && kept.length >= 5;
  const inStop = canFilter && stop !== 'all' ? sorted.filter((s) => s.placeKey === stop) : sorted;
  const { shown, more, showAll } = useFew('stays', inStop, mode === 'card' ? 3 : 6, (s) => s.placeKey);
  const list = useReorder<HTMLDivElement>(shown.map((s) => s.key).join('|'));
  const pictures = useMemo(() => board.stays.map((s) => ({ name: s.name, image: s.image })), [board.stays]);

  if (!board.stays.length) {
    const none = quietNote({ board }, 'stays', 'No places to stay were found.');
    return none ? <Section name="stays" title="Where to stay" said={none}><DatedGaps board={board} when={beds} /></Section> : null;
  }

  const sorts: SortKey[] = ['fit', ...(kept.filter((s) => s.price).length > 1 ? (['price'] as const) : []), ...(kept.filter((s) => s.rating).length > 1 ? (['rating'] as const) : [])];
  const month = view.stay;
  // A room price is one town's price: with several towns, say which.
  const town = brief.stops.length > 1 ? brief.stops.find((s) => s.key === month?.placeKey)?.name : undefined;
  const pricedMonths = board.monthPrices.some((p) => p.what === 'stay');
  const groups = byStop(shown, brief, beds);
  const unpicked = !kept.some((s) => edits.picked.has(s.key));
  const spoken = (s: TripStay): boolean => { const said = heard(s); return said.pros.length + said.cons.length > 0; };
  // A place may show how many reviews it has and none of their words: then it is the words that are missing.
  const unsaid = kept.some((s) => !spoken(s) && s.rating?.count) ? 'sentence from a guest' : 'guest review';
  const reviewed = kept.some(spoken);
  const placed = kept.some((s) => awayFrom(s, board, edits.picked));
  const priceColumn = mostHave(kept, (s) => s.price);
  const rateColumn = mostHave(kept, (s) => s.rating);
  const faulted = mostHave(kept, (s) => heard(s).cons.length);
  // Every price on the list is from other nights: said once over it, and the links do the rest.
  const old = kept.filter((s) => s.price);
  const allOld = old.length > 0 && old.every((s) => staleRoom(s, s.placeKey, board, beds));
  // The same room and the same taxes on every price are said once too.
  const covers = old.length > 1 && old.every((s) => s.price!.covers === old[0].price!.covers) ? old[0].price!.covers : undefined;
  const everyPrice = covers ? <span key="covers">{`Every price: ${covers}.`}</span> : null;

  return (
    <Section
      name="stays"
      title="Where to stay"
      said={spaced([
        month ? (
          <span key="month" className="tabular-nums"><Fact src={month.src} sources={sources}>Rooms in {town ? `${town} in ` : ''}{formatMonth(view.month)}: {formatRange(month)} a night</Fact>, {monthBasis(month, brief.nights)}.</span>
        ) : allOld ? <span key="old" className="tabular-nums text-[var(--ds-ink)]">{`These prices were ${seenFor(old[0].price!)}, ${NOT_YOUR_DATES}. The links open on your nights.`}</span>
          : pricedMonths ? `No source gives room prices for ${formatMonth(view.month)}.` : null,
        look === 'list' ? everyPrice : null
      ])}
      tools={
        kept.length > 1 ? (
          <>
            {look === 'list' && kept.length > 2 && sorts.length > 1 ? (
              <Segmented<SortKey> label="Sort places to stay" size="sm" value={sorts.includes(sort) ? sort : 'fit'} onChange={(v) => setSort(v)} options={sorts.map((value) => ({ value, label: SORT_WORDS[value] }))} />
            ) : null}
            <Button size="sm" variant="outline" onClick={() => setLook(look === 'table' ? 'list' : 'table')}>{look === 'table' ? 'Back to the list' : 'Compare'}</Button>
          </>
        ) : null
      }
    >
      {look === 'table' && kept.length > 1 ? (
        <SideBySide stays={sorted} board={board} when={beds} edits={edits} />
      ) : (
        <PhotoSet label="Pictures of the places to stay" photos={pictures}>
          {canFilter ? (
            <FilterChips
              className="mb-3" label="Show stays in" countNoun="stays" scroll value={stop} onChange={setStop}
              options={[{ value: 'all', label: 'All', count: kept.length }, ...stops.map((p) => ({ value: p.key, label: p.name, count: kept.filter((s) => s.placeKey === p.key).length }))]}
            />
          ) : null}
          <div ref={list} className="space-y-7">
            {groups.map((g) => (
              <div key={`${g.key}-${g.when.start}`}>
                {brief.stops.length > 1 && g.name ? <ListHead name={g.again ? `${g.name} again` : g.name}>{nightsAt(brief, g.key, beds)}</ListHead> : null}
                {g.when.nights < 1 ? <NoNight brief={brief} placeKey={g.key} view={view} onWhen={onWhen} /> : g.key === brief.stops[0]?.key && !g.again ? <FirstNight view={view} when={g.when} /> : null}
                {g.again ? <SameAgain stays={g.items} placeKey={g.key} board={board} when={g.when} trip={beds} /> : (
                  <ul className={ITEM_LIST}>
                    {g.items.map((stay) => {
                      const away = awayFrom(stay, board, edits.picked);
                      const stale = staleRoom(stay, g.key, board, beds);
                      const said = heard(stay);
                      const links = datedLinks(stay.links, g.name ? daysAt(brief, g.key, beds) : g.when, brief, beds);
                      return (
                        <Item
                          key={stay.key} itemKey={stay.key} name={stay.name} meta={metaOf(stay)} image={stay.image} note={stay.note} edits={edits} focused={focused} onFocusItem={onFocusItem}
                          links={stale ? links.slice(1) : links} src={itemSrc(stay)} sources={sources}
                          lead={<><Suits fits={stay.fits} sources={sources} /><DoorLine door={said.door} sources={sources} /></>}
                          points={spoken(stay) ? <Points pros={said.pros} cons={said.cons} heads={HEADS} none={faulted ? NONE : { pros: NONE.pros }} sources={sources} /> : reviewed && mostHave(kept, spoken) ? <p className={cn(QUIET, 'm-0')}>{stay.rating?.count ? 'No sentence from a guest was found.' : 'No guest reviews were found.'}</p> : null}
                          facts={<Facts rows={[
                            { label: 'Price', value: stay.price ? (
                              <PriceFigure price={stay.price} sources={sources} stale={stale} notes={allOld ? [NOT_YOUR_DATES, covers ? null : stay.price.covers].filter(Boolean).join(', ') : priceNotes(covers ? { ...stay.price, covers: undefined } : stay.price, stale)}>
                                <PriceForStay stay={stay} board={board} when={g.when} stale={stale} />
                                {/* The price on their own nights is one press away, so it comes before what is known of the old one. */}
                                {stale && links.length ? <Links links={links.slice(0, 1)} className="[&_a]:font-semibold" /> : null}
                              </PriceFigure>
                            ) : priceColumn ? <NotFound>Not found{links.length && g.when.nights ? '. The link opens on your dates' : ''}</NotFound> : null },
                            { label: 'Rating', value: stay.rating ? <RatingLine rating={stay.rating} sources={sources} /> : rateColumn ? <NotFound /> : null },
                            { label: 'Distance', value: away ? <AwayLine away={away} /> : placed ? <NotFound>Not known</NotFound> : null }
                          ]} />}
                        />
                      );
                    })}
                  </ul>
                )}
                {g.again ? null : <GapLines gaps={gapsInList(board, 'stays', [...new Set(g.items.map((i) => i.placeKey))])} brief={brief} when={beds} />}
              </div>
            ))}
          </div>
          {more ? <TextButton className="mt-1" onClick={showAll}>{`Show ${more} more`}</TextButton> : null}
        </PhotoSet>
      )}
      <PutAway items={board.stays} edits={edits}>
        <span className={cn(QUIET, WRAP_TEXT, 'leading-5')}>
          {[lackWords(kept, [{ what: 'price', has: (s) => s.price }, { what: 'rating', has: (s) => s.rating }, { what: unsaid, has: spoken }, { what: 'complaint', has: (s) => s.cons.length || !s.pros.length }]), placed ? 'Distances are in a straight line.' : null, placed && unpicked && edits.pick ? 'Pick a place, and what to see and eat is measured from there.' : null].filter(Boolean).join(' ')}
        </span>
        <AskMore words="Find more places to stay" text={`Find more places to stay for my trip "${brief.title}"${stop !== 'all' && canFilter ? ` in ${placeName(brief, stop) ?? 'the same towns'}` : ''}, ${formatSpan(view.when.start, view.end)}. Keep the ones I have.`} />
      </PutAway>
    </Section>
  );
};

/** The same town a second time: the places are listed above, so here are only their prices and links for these nights. */
const SameAgain: React.FC<{ stays: readonly TripStay[]; placeKey: string; board: TripBoardData; when: TripWhen; trip: TripWhen }> = ({ stays, placeKey, board, when, trip }) => (
  <ul className={LIST}>
    {stays.map((s) => (
      <li key={s.key} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 py-2">
        <span className={cn(BODY, WRAP_TEXT, 'min-w-0 font-medium')}><PlaceName>{s.name}</PlaceName></span>
        {when.nights < 1 ? null : staleRoom(s, placeKey, board, trip) ? <span className={QUIET}>No price for these nights yet</span> : <PriceForStay stay={s} board={board} when={when} />}
        <Links links={datedLinks(s.links, daysAt(board.brief, placeKey, trip), board.brief, trip)} />
      </li>
    ))}
  </ul>
);

/** Nothing was found: the links the search left behind, on the chosen dates. */
const DatedGaps: React.FC<{ board: TripBoardData; when: TripWhen }> = ({ board, when }) => (
  <Links links={board.gaps.filter((g) => g.section === 'stays').flatMap((g) => gapLinks(board.brief, g, when))} />
);

// -------------------------------------------------------- side by side ------

const MOST = 3;
/** Below this a third column leaves no line long enough to read. */
const THREE_FROM = 460;

const SideBySide: React.FC<{ stays: readonly TripStay[]; board: TripBoardData; when: TripWhen; edits: TripEdits }> = ({ stays, board, when: trip, edits }) => {
  const { brief, sources } = board;
  const [chosen, setChosen] = useWidgetView<readonly string[]>('trip-stay-chosen', []);
  const [measure, { width }] = useMeasure<HTMLDivElement>();
  const wide = width >= 620;
  const most = width && width < THREE_FROM ? 2 : MOST;
  // Before anyone chooses: what they picked, then the first of the list.
  const start = [...stays.filter((s) => edits.picked.has(s.key)), ...stays.filter((s) => !edits.picked.has(s.key))].slice(0, most).map((s) => s.key);
  const alive = chosen.filter((k) => stays.some((s) => s.key === k)).slice(-most);
  const keys = alive.length ? alive : start;
  const cols = keys.map((k) => stays.find((s) => s.key === k)!);

  const toggle = (key: string) => {
    if (keys.includes(key)) {
      if (keys.length > 1) setChosen(keys.filter((k) => k !== key));
      return;
    }
    // One too many takes the place of the one chosen longest ago.
    setChosen([...keys, key].slice(-most));
  };

  // "Lowest" and "highest" are said only when every column can be compared.
  const isOld = (s: TripStay) => staleRoom(s, s.placeKey, board, trip);
  const lows = cols.map((s) => {
    const p = s.price;
    // A price of other nights is no price to compare.
    if (p?.per !== 'night' || isOld(s)) return null;
    return p.currency === cols[0].price?.currency ? p.low : null;
  });
  const rates = cols.map((s) => (s.rating && s.rating.platform === cols[0].rating?.platform && s.rating.outOf === cols[0].rating.outOf ? s.rating.value : null));
  const only = (list: (number | null)[], pick: (...n: number[]) => number): number => {
    if (list.length < 2 || list.some((n) => n === null)) return -1;
    const best = pick(...(list as number[]));
    return list.filter((n) => n === best).length === 1 ? list.indexOf(best) : -1;
  };
  const cheapest = only(lows, Math.min);
  const favourite = only(rates, Math.max);

  const words = (points: readonly { text: string; src: string[] }[] | undefined, none: string) =>
    points?.length ? (
      <ul className="m-0 list-none space-y-1 p-0">{points.map((p, i) => <li key={i} className={WRAP_TEXT}><Fact src={p.src} sources={sources} fact={p.text}>{p.text}</Fact></li>)}</ul>
    ) : <span className="text-[var(--ds-muted)]">{none}</span>;

  const rows: { label: string; cell(s: TripStay, i: number): React.ReactNode }[] = [
    {
      label: 'Price',
      cell: (s, i) => (
        <>
          {s.price ? <span className={cn(isOld(s) && 'text-[var(--ds-muted)]')} data-stale={isOld(s) || undefined}><Fact src={s.price.src} sources={sources} fact={`${formatRange(s.price)} ${PER_WORDS[s.price.per]}`} className="text-[length:var(--ds-text-base)] font-semibold">{formatRange(s.price)}</Fact> {PER_WORDS[s.price.per]}<span className={cn(QUIET, 'block')}>{priceNotes(s.price, isOld(s)).replace(/^./, (c) => c.toUpperCase())}</span></span> : <span className="text-[var(--ds-muted)]">No price found</span>}
          {i === cheapest ? <p className={cn(QUIET, 'm-0 font-medium')}>The lowest of these</p> : null}
        </>
      )
    },
    ...(cols.some((s) => s.price?.per === 'night') ? [{ label: 'Your nights', cell: (s: TripStay) => (!stopWhen(brief, s.placeKey, trip).nights ? <span className="text-[var(--ds-muted)]">No night there</span> : s.price?.per === 'night' && !isOld(s) ? <PriceForStay stay={s} board={board} when={stopWhen(brief, s.placeKey, trip)} className="text-[13px] leading-5 text-[var(--ds-ink)]" /> : <span className="text-[var(--ds-muted)]">Not known</span>) }] : []),
    {
      label: 'Rating',
      cell: (s, i) => (
        <>
          {s.rating ? <RatingLine rating={s.rating} sources={sources} /> : <span className="text-[var(--ds-muted)]">No rating found</span>}
          {i === favourite ? <p className={cn(QUIET, 'm-0 font-medium')}>The highest of these</p> : null}
        </>
      )
    },
    ...(cols.some((s) => awayFrom(s, board, edits.picked)) ? [{ label: 'Distance', cell: (s: TripStay) => { const away = awayFrom(s, board, edits.picked); return away ? <AwayLine away={away} /> : <span className="text-[var(--ds-muted)]">Not known</span>; } }] : []),
    { label: 'Where', cell: (s) => [metaOf(s), brief.stops.length > 1 ? placeName(brief, s.placeKey) : null].filter(Boolean).join(', ') || <span className="text-[var(--ds-muted)]">Not stated</span> },
    ...(cols.some((s) => s.fits?.length) ? [{ label: 'Why it suits you', cell: (s: TripStay) => words(s.fits, 'Nothing found') }] : []),
    ...(cols.some((s) => heard(s).door.length) ? [{ label: 'Wheelchairs', cell: (s: TripStay) => words(heard(s).door, 'Not marked on the map') }] : []),
    { label: HEADS.pros, cell: (s) => words(heard(s).pros, NONE.pros) },
    { label: HEADS.cons, cell: (s) => words(heard(s).cons, NONE.cons) },
    { label: 'Open', cell: (s) => <div className="space-y-1"><Links links={datedLinks(s.links, daysAt(brief, s.placeKey, trip), brief, trip)} className="flex-col" /><Sources src={itemSrc(s)} sources={sources} fact={s.name} /></div> }
  ];
  const CELL = cn(BODY, WRAP_TEXT, 'py-2 pe-4 ps-0 align-top font-normal');

  return (
    <div ref={measure}>
      {stays.length > most ? (
        <div role="group" aria-label={`Choose up to ${most === 2 ? 'two' : 'three'} to compare`} className={cn('mb-3 flex gap-1.5', wide ? 'flex-wrap' : 'relative overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden')}>
          {stays.map((s) => {
            const on = keys.includes(s.key);
            return (
              <button
                key={s.key} type="button" aria-pressed={on} onClick={() => toggle(s.key)}
                className={`${cn(FILTER_CHIP, on ? FILTER_CHIP_ON : cn(CHIP_VARIANT.outline, 'hover:border-[var(--ds-control-border-hover)] hover:text-[var(--ds-ink)]'))} ${FOCUS_RING}`}
              >
                <span className="max-w-64 truncate"><PlaceName>{s.name}</PlaceName></span>
              </button>
            );
          })}
        </div>
      ) : null}
      <table className="w-full table-fixed border-collapse text-start">
        <caption className="sr-only">{cols.length} places to stay, side by side</caption>
        <thead>
          <tr className="border-b border-[var(--ds-hairline)]">
            {wide ? <td className="w-32" /> : null}
            {cols.map((s) => <th key={s.key} scope="col" className={cn(CELL, 'text-start text-[length:var(--ds-text-base)] font-semibold')}><PlaceName>{s.name}</PlaceName></th>)}
          </tr>
        </thead>
        {rows.map((row) => (
          <tbody key={row.label} className="border-b border-[var(--ds-hairline-soft)] last:border-b-0">
            {wide ? null : <tr><th scope="rowgroup" colSpan={cols.length} className={cn(SMALL_HEAD, 'px-0 pt-2 text-start')}>{row.label}</th></tr>}
            <tr>
              {wide ? <th scope="row" className={cn(SMALL_HEAD, 'py-2 pe-4 ps-0 text-start align-top leading-5')}>{row.label}</th> : null}
              {cols.map((s, i) => <td key={s.key} className={cn(CELL, !wide && 'pt-0.5')}>{row.cell(s, i)}</td>)}
            </tr>
          </tbody>
        ))}
      </table>
    </div>
  );
};
