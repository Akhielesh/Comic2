// A trip in a chat answer: the dates, and the first choice of every part, on hairlines like the words around it. Each
// line opens the whole part in place, so nobody has to leave the conversation to see the other seven hotels.
import React, { useMemo, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { TripBoardData, TripFood, TripPrice, TripSectionKey, TripSight, TripStay, TripWhen } from '../../../shared/trip/types';
import { sameFlight, wayTaken } from '../../../shared/trip/way';
import { bedWhen, firstWhen, roomFits, tripView, type TripView } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { Button, Collapse, LiveDot } from '../../ds';
import { useWidgetView } from '../artifacts/kit';
import { DENSITY, FOCUS_RING, RADIUS_CONTROL, WRAP_TEXT } from '../studioDesign';
import { gapSentence, gapsOver, zonesOf } from './boardClock';
import { checkingWords, leftWords, partState, progressOf } from './boardFacts';
import { BudgetSection } from './BudgetSection';
import { ClimateSection } from './ClimateSection';
import { ClockSection } from './ClockSection';
import { CompareStrip } from './CompareStrip';
import type { TripEdits, TripSectionProps } from './contract';
import { DatesSection } from './DatesSection';
import { DaySection } from './DaySection';
import { FoodSection } from './FoodSection';
import { BASIS_WORDS, formatMinutes, formatMoney, formatMonth, formatRange, formatTimes, NOT_YOUR_DATES, PER_WORDS, seenFor } from './format';
import { GapsSection } from './GapsSection';
import { datedLinks, daysAt, doorWords, gapsAtEnd, heard, homeHalfWords, legLinks, legsInOrder, legView, matchWords, oneWayLinks, soldWithOut, sortItems, visitsOf, type DatedLink } from './listModel';
import { LegSection } from './LegSection';
import { LookAgain, StillOut } from './LookAgain';
import { BODY, Fact, HomeMoney, Links, QUIET, SMALL_HEAD, TextButton } from './listParts';
import { NewsSection } from './NewsSection';
import { TripTooShort } from './NoNight';
import { NotesSection } from './NotesSection';
import { cutParts, soughtIn, type Sought } from './seek';
import { photosOf, PhotoSection } from './PhotoSection';
import { readPhoto } from './photo';
import { PhraseSection } from './PhraseSection';
import { PlaceName } from './PlaceName';
import { PhotoSet, PlacePhoto } from './PlacePhoto';
import { inWords, partInLine } from './priceModel';
import { PriceSection } from './PriceSection';
import { SightSection } from './SightSection';
import { StaySection } from './StaySection';
import { degreeRange, useTempUnit } from './temperature';
import { TimeRail } from './TimeRail';
import { TripHero } from './TripHero';
import { TripMap } from './TripMap';

type Seen = Pick<TripSectionProps, 'board' | 'view' | 'edits'>;

// ---------------------------------------------------------------- lines ------

/** A price seen for other dates than theirs: when it was seen, and the way to the one they would pay. */
interface Old { fresh?: DatedLink }

/** The amount, what it pays for and how it is known, short enough for the end of a line. `old`: it was seen for other dates. */
const Price: React.FC<{ price: TripPrice; month?: string; old?: Old; board: TripBoardData; stacked?: boolean }> = ({ price, month, old, board, stacked = false }) => (
  <span className="tabular-nums" data-stale={old ? '' : undefined}>
    <Fact src={price.src} sources={board.sources} fact={`${formatRange(price)} ${PER_WORDS[price.per]}`} className={old ? 'text-[var(--ds-muted)]' : 'font-semibold'}>{formatRange(price)}</Fact>{' '}
    <span className={cn('text-[var(--ds-muted)]', stacked && 'block text-[12px] leading-4')}>
      {[PER_WORDS[price.per], old ? seenFor(price, board.brief.nights) : month ? `in ${formatMonth(month)}` : null, old ? NOT_YOUR_DATES : BASIS_WORDS[price.basis]].filter(Boolean).join(', ')}
    </span>
    {old ? null : <HomeMoney price={price} board={board} alone={stacked} className={cn('text-[var(--ds-muted)]', stacked && 'text-[12px] leading-4')} />}
  </span>
);

const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
/** An amount and its unit stay on one line. */
const tight = (words: string): string => words.replace(/ /g, '\u00a0');

interface ChoiceProps {
  lead?: string;
  name: string;
  facts?: readonly (string | null | undefined)[];
  price?: TripPrice;
  month?: string;
  old?: Old;
  picked?: boolean;
  src: readonly string[];
  board: TripBoardData;
}

/** One choice: its name, a few facts, a price at the end. The name and the amount lead to where they were read. */
const Choice: React.FC<ChoiceProps> = ({ lead, name, facts = [], price, month, old, picked, src, board }) => {
  const words = facts.filter((f): f is string => !!f);
  return (
    <div className={cn(BODY, WRAP_TEXT, 'tabular-nums')}>
      {lead ? <span className="text-[var(--ds-muted)]">{`${lead}: `}</span> : null}
      <Fact src={src} sources={board.sources} fact={name} className="font-medium"><PlaceName>{name}</PlaceName></Fact>
      {picked ? <span className="text-[var(--ds-muted)]">, your pick</span> : null}
      {words.length ? <span className="text-[var(--ds-muted)]">{`, ${words.join(', ')}`}</span> : null}
      {price ? <>. <Price price={price} month={month} old={old} board={board} /></> : null}
      {old?.fresh ? <Links links={[old.fresh]} className="[&_a]:font-semibold" /> : null}
    </div>
  );
};

/**
 * The same choice with a small picture of the place itself, the one reason it is here, and the price beside it. Without a
 * picture that may be shown it is the line of words. Pressing the picture opens it large, with who took it.
 */
const Pictured: React.FC<ChoiceProps & { image: TripStay['image']; why?: string | null }> = ({ image, why, ...choice }) => {
  const [gone, setGone] = useState(false);
  const photo = readPhoto(image);
  if (!photo || gone) return <Choice {...choice} />;
  const { lead, name, facts = [], price, month, old, picked, src, board } = choice;
  const said = why ?? facts.filter(Boolean).join(', ');
  return (
    <div data-pictured="" className="flex min-w-0 items-start gap-3 py-1">
      <div className="w-14 shrink-0"><PlacePhoto photo={photo} name={name} className="size-14" onGone={() => setGone(true)} /></div>
      <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-4">
        <div className="min-w-0 flex-1 basis-40">
          <p className={cn(BODY, WRAP_TEXT, 'm-0')}>
            <Fact src={src} sources={board.sources} fact={name} className="font-medium"><PlaceName>{name}</PlaceName></Fact>
            {picked || lead ? <span className="text-[var(--ds-muted)]">{`${lead ? `, ${lead}` : ''}${picked ? ', your pick' : ''}`}</span> : null}
          </p>
          {said ? <p className={cn(BODY, WRAP_TEXT, 'm-0 line-clamp-2 text-[var(--ds-muted)]')}>{said}</p> : null}
        </div>
        {price ? (
          <div className={cn(BODY, 'min-w-0 [@container(min-width:34rem)]:text-end')}>
            <Price price={price} month={month} old={old} board={board} stacked />
            {old?.fresh ? <Links links={[old.fresh]} className="[&_a]:font-semibold [@container(min-width:34rem)]:justify-end" /> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
};

/** The person's own pick for a place, else the one that suits them best. */
const topOf = <T extends TripStay | TripFood | TripSight>(items: readonly T[], { board, edits }: Seen): T | undefined => {
  const kept = items.filter((i) => !edits.hidden.has(i.key));
  return kept.find((i) => edits.picked.has(i.key)) ?? sortItems(kept, 'fit', board)[0];
};
/** So many lines a part of the digest has at the most. A trip with more towns than that names the ones left out. */
const MOST_LINES = 6;
/** A town that is cut off without a word looks forgotten. */
const Rest: React.FC<{ names: readonly string[] }> = ({ names }) =>
  names.length ? <p className={cn(BODY, WRAP_TEXT, 'm-0 text-[var(--ds-muted)]')}>{`In the full list: ${inWords(names)}.`}</p> : null;

/** The best of every stop, or the best few when there is only one. */
const topPerStop = <T extends TripStay | TripFood | TripSight>(items: readonly T[], seen: Seen, most: number): { item: T; place?: string }[] => {
  const stops = seen.board.brief.stops.filter((s) => visitsOf(seen.board.brief, s.key)[0]?.key === s.key);
  if (stops.length < 2) return sortItems(items.filter((i) => !seen.edits.hidden.has(i.key)), 'fit', seen.board).slice(0, most).map((item) => ({ item }));
  return stops.flatMap((s) => {
    // A town visited twice has one line here: its choices are the same both times.
    const visits = visitsOf(seen.board.brief, s.key).map((v) => v.key);
    const item = topOf(items.filter((i) => visits.includes(i.placeKey)), seen);
    return item ? [{ item, place: s.name }] : [];
  });
};

const WeatherLine: React.FC<Seen> = ({ board, view }) => {
  const [unit] = useTempUnit();
  return (
    <>
      {view.climate.map((c) => (
        <p key={c.placeKey} className={cn(BODY, WRAP_TEXT, 'm-0 tabular-nums')}>
          <PlaceName className="font-medium">{board.brief.stops.find((s) => s.key === c.placeKey)?.name}</PlaceName>
          {`, ${degreeRange(c.highC.low, c.highC.high, unit)} by day, ${degreeRange(c.lowC.low, c.lowC.high, unit)} at night. `}
          <Fact src={c.src} sources={board.sources} className="text-[var(--ds-muted)]">{c.from === 'forecast' ? 'Forecast' : `Usual${c.years ? `, from ${c.years}` : ''}`}</Fact>
        </p>
      ))}
    </>
  );
};

const LegLine: React.FC<Seen> = ({ board, view, edits }) => {
  const legs = legsInOrder(board.legs, board.brief).filter((l) => l.kind !== 'local' && l.options.length);
  return <>
    {legs.slice(0, MOST_LINES).map((leg) => {
      const rows = legView(leg, board, view, 'fit', edits.hidden).rows;
      const way = wayTaken(board, leg, edits.picked, edits.hidden);
      const row = rows.find((r) => r.option.key === way?.key) ?? rows[0];
      if (!row) return null;
      const lead = `${leg.fromName} to ${leg.toName}`;
      // Only halves of return tickets are left, and they fly out on none of them.
      if (!way && rows.every((r) => soldWithOut(r.option))) {
        return (
          <div key={leg.key} data-home-open="" className={cn(BODY, WRAP_TEXT)}>
            <span className="text-[var(--ds-muted)]">{`${lead}: `}</span>no fare for this way alone yet
            <Links links={oneWayLinks(leg, view.when, board.brief).slice(0, 1)} className="[&_a]:font-semibold" />
          </div>
        );
      }
      // Their flight, on the ticket that has the way home they picked with it.
      const mine = leg.options.find((o) => edits.picked.has(o.key) && (o === row.option || sameFlight(o, row.option)));
      const half = soldWithOut(row.option) && !row.price ? homeHalfWords(row.option, board, edits, true) : null;
      const { option, price, month, stale } = row;
      const times = option.departs && option.arrives ? formatTimes(option.departs, option.arrives) : null;
      // "Flights AUS to HND, any airline" is no answer: that nothing was found is, with the way to the fares of these days.
      const bare = !price && !option.minutes && !times && !option.withOut && !option.lent;
      return (
        <Choice
          key={leg.key} board={board} lead={lead} name={option.name} picked={!!mine}
          facts={[times, option.minutes ? tight(formatMinutes(option.minutes)) : null, half && `${half[0].toLowerCase()}${half.slice(1)}`, stale && !price ? NOT_YOUR_DATES : bare ? 'no price or time found' : null]} price={price} month={month}
          old={stale || bare ? { fresh: legLinks(option, leg, view.when, board.brief)[0] } : undefined} src={option.src}
        />
      );
    })}
    <Rest names={legs.slice(MOST_LINES).map((l) => `${l.fromName} to ${l.toName}`)} />
  </>;
};

const ratingWords = ({ rating }: Pick<TripStay | TripFood, 'rating'>): string | null => (rating ? `${rating.value} of ${rating.outOf} on ${rating.platform}` : null);

/** A town they sleep in that has nothing in this list would be missing from it without a word. */
const Without: React.FC<Seen & { list: 'stays' | 'food'; one: string; many: string }> = ({ board, list, one, many }) => {
  if (partState(board, [list]) !== 'done') return null;
  const visits = (key: string) => visitsOf(board.brief, key).map((v) => v.key);
  const bare = board.brief.stops.filter((s) => s.nights > 0 && !board[list].some((i) => visits(s.key).includes(i.placeKey)));
  const towns = (how: Sought) => [...new Set(bare.filter((s) => soughtIn(board, list, s.name, visits(s.key)) === how).map((s) => s.name))];
  const [searched, unanswered, skipped] = [towns('searched'), towns('unanswered'), towns('skipped')];
  // "Not found" is said only of a town that was searched.
  const words = [
    searched.length ? `No ${one} found in ${inWords(searched)}.` : null,
    unanswered.length ? `${many} in ${inWords(unanswered)} could not be checked just now.` : null,
    skipped.length ? `${many} in ${inWords(skipped)} were not looked up.` : null
  ].filter(Boolean).join(' ');
  return words ? <p className={cn(BODY, WRAP_TEXT, 'm-0 text-[var(--ds-muted)]')}>{words}</p> : null;
};

const StayLine: React.FC<Seen> = (seen) => {
  const { board, view, edits } = seen;
  const all = topPerStop(board.stays, seen, 2);
  const shown = all.slice(0, MOST_LINES);
  return (
    <PhotoSet label="Pictures of the places to stay" photos={shown.map(({ item }) => ({ name: item.name, image: item.image }))}>
      {shown.map(({ item, place }) => {
        const beds = bedWhen(view.when);
        const stale = !!item.price && roomFits(item.price, board.brief, item.placeKey, beds) === false;
        const facts = [doorWords(item), item.area, ratingWords(item)];
        return (
          <Pictured
            key={item.key} board={board} lead={place} name={item.name} picked={edits.picked.has(item.key)} facts={facts} why={capital([...facts, item.fits?.[0]?.text ?? heard(item).pros[0]?.text].filter(Boolean).join('. '))}
            image={item.image} price={item.price} old={stale ? { fresh: datedLinks(item.links, daysAt(board.brief, item.placeKey, beds), board.brief, beds)[0] } : undefined} src={item.src}
          />
        );
      })}
      <Rest names={all.slice(MOST_LINES).flatMap((x) => x.place ?? [])} />
      <Without {...seen} list="stays" one="place to stay" many="Places to stay" />
    </PhotoSet>
  );
};

const FITS = { all: 'the whole kitchen fits', marked: 'marks the dishes that fit', said: 'said to cook for your diet', ask: 'ask before you go' } as const;
const FoodLine: React.FC<Seen> = (seen) => {
  const diet = seen.board.brief.diet.length > 0 || !!seen.board.brief.dietNote;
  const all = topPerStop(seen.board.food, seen, 2);
  const shown = all.slice(0, MOST_LINES);
  return (
    <PhotoSet label="Pictures of the kitchens" photos={shown.map(({ item }) => ({ name: item.name, image: item.image }))}>
      {shown.map(({ item, place }) => {
        const facts = [doorWords(item), item.cuisine, diet ? FITS[item.match] : ratingWords(item)];
        return (
          <Pictured
            key={item.key} board={seen.board} lead={place} name={item.name} picked={seen.edits.picked.has(item.key)} facts={facts}
            why={diet && item.matchWhy && item.match !== 'ask' ? capital([doorWords(item), item.cuisine, matchWords(item.matchWhy)].filter(Boolean).join('. ')) : null} image={item.image} price={item.price} src={item.src}
          />
        );
      })}
      <Rest names={all.slice(MOST_LINES).flatMap((x) => x.place ?? [])} />
      <Without {...seen} list="food" one="kitchen" many="Places to eat" />
    </PhotoSet>
  );
};

const SightLine: React.FC<Seen> = ({ board, edits }) => {
  const list = sortItems(board.sights.filter((s) => !edits.hidden.has(s.key)), 'fit', board);
  const ranked = [...list].sort((a, b) => Number(edits.picked.has(b.key)) - Number(edits.picked.has(a.key)));
  const shown = ranked.slice(0, 4);
  const pictured = ranked.slice(0, 6).filter((s) => readPhoto(s.image)).slice(0, 3);
  if (pictured.length) {
    return (
      <PhotoSet label="Pictures of the sights" photos={pictured.map((s) => ({ name: s.name, image: s.image }))}>
        {pictured.map((s) => (
          <Pictured key={s.key} board={board} name={s.name} picked={edits.picked.has(s.key)} facts={[doorWords(s), s.minutes ? `about ${tight(formatMinutes(s.minutes))}` : null]} why={capital([doorWords(s), s.why?.replace(/[.\s]+$/, ''), s.minutes ? `About ${tight(formatMinutes(s.minutes))}` : null].filter(Boolean).join('. '))} image={s.image} price={s.price} src={s.src} />
        ))}
      </PhotoSet>
    );
  }
  return (
    <p className={cn(BODY, WRAP_TEXT, 'm-0 tabular-nums')}>
      {shown.map((s, i) => (
        <React.Fragment key={s.key}>
          {i ? '. ' : null}
          <Fact src={s.src} sources={board.sources} fact={s.name} className="font-medium"><PlaceName>{s.name}</PlaceName></Fact>
          <span className="text-[var(--ds-muted)]">{[doorWords(s), s.minutes ? `about ${tight(formatMinutes(s.minutes))}` : null].filter(Boolean).map((w) => `, ${w}`).join('')}</span>
        </React.Fragment>
      ))}.
    </p>
  );
};

const BudgetLine: React.FC<Seen> = ({ view: { budget } }) => {
  if (!budget) return <p className={cn(BODY, 'm-0 text-[var(--ds-muted)]')}>Not enough prices yet to add up</p>;
  const money = (n: number) => formatMoney(Math.round(n), budget.currency);
  return (
    <p className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[68ch] tabular-nums')}>
      <span className="font-semibold">{budget.low === budget.high ? money(budget.low) : `${money(budget.low)} to ${money(budget.high)}`}</span>
      {budget.missing.length ? ' so far. ' : ' in all. '}
      {budget.picked ? <span>{`${money(Math.abs(budget.picked))} ${budget.picked > 0 ? 'more' : 'less'} with your picks. `}</span> : null}
      <span className="text-[var(--ds-muted)]">{leftWords(budget) ?? (budget.missing.length ? `Not counted yet: ${inWords(budget.missing.map(partInLine))}.` : null)}</span>
    </p>
  );
};

// ----------------------------------------------------------------- rows ------

type Part = React.FC<TripSectionProps>;
interface Row {
  name: string;
  /** In front of the line. */
  label: string;
  from: readonly TripSectionKey[];
  has(board: TripBoardData): boolean;
  Line: React.FC<Seen>;
  Show: Part;
  /** On the button that opens it: "All 8 places". */
  open(board: TripBoardData): string;
}
const all = (n: number, one: string, many: string): string => (n === 1 ? `More on this ${one}` : n === 2 ? `Both ${many}` : `All ${n} ${many}`);

const ROWS: readonly Row[] = [
  { name: 'climate', label: 'Weather', from: ['climate'], has: (b) => b.climate.length + b.forecast.length > 0, Line: WeatherLine, Show: ClimateSection, open: () => 'The year' },
  { name: 'legs', label: 'Getting there', from: ['flights', 'ground'], has: (b) => b.legs.length > 0, Line: LegLine, Show: LegSection, open: (b) => all(b.legs.reduce((n, l) => n + l.options.length, 0), 'way', 'ways') },
  { name: 'stays', label: 'Stay', from: ['stays'], has: (b) => b.stays.length > 0, Line: StayLine, Show: StaySection, open: (b) => all(b.stays.length, 'place', 'places') },
  { name: 'food', label: 'Eat', from: ['food'], has: (b) => b.food.length > 0, Line: FoodLine, Show: FoodSection, open: (b) => all(b.food.length, 'kitchen', 'kitchens') },
  { name: 'sights', label: 'See', from: ['sights'], has: (b) => b.sights.length > 0, Line: SightLine, Show: SightSection, open: (b) => all(b.sights.length, 'sight', 'sights') },
  { name: 'budget', label: 'Cost', from: ['money'], has: (b) => !!b.budget?.lines.length, Line: BudgetLine, Show: BudgetSection, open: () => 'What is in it' }
];

const NotFinished: React.FC<{ board: TripBoardData; keys: readonly TripSectionKey[] }> = ({ board, keys }) => (
  <div data-cut="" className={cn(BODY, WRAP_TEXT, 'order-last col-span-full m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--ds-muted)] [@container(min-width:34rem)]:order-none [@container(min-width:34rem)]:col-[2/-1]')}>
    <span className="min-w-0">Not finished. The answer ended first.</span>
    <LookAgain board={board} keys={keys} quiet />
  </div>
);

/** One part, on one hairline: what it is, the first choice, and the rest behind a press. */
const DigestRow: React.FC<TripSectionProps & { row: Row; open: boolean; onToggle(): void }> = ({ row, open, onToggle, ...props }) => {
  const { board } = props;
  const body = useId();
  const state = partState(board, row.from);
  const has = row.has(board);
  const cut = !has && state === 'done' ? row.from.filter((k) => cutParts(board).includes(k)) : [];
  if (!has && state === 'done' && !cut.length) return null;
  const key = row.from.find((k) => board.status.some((s) => s.key === k && s.state === state)) ?? row.from[0];
  const { Line, Show } = row;
  return (
    <div data-trip-row={row.name} className="border-t border-[var(--ds-hairline-soft)] py-2">
      <Collapse open={!open}>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 [@container(min-width:34rem)]:grid-cols-[5.75rem_minmax(0,1fr)_auto]">
          <h4 className={cn(SMALL_HEAD, 'leading-5')}>{row.label}</h4>
          {has ? (
            <div className="ds-fade-in order-last col-span-2 min-w-0 space-y-0.5 [@container(min-width:34rem)]:order-none [@container(min-width:34rem)]:col-span-1"><Line {...props} /><StillOut board={board} from={row.from} /></div>
          ) : cut.length ? (
            <NotFinished board={board} keys={cut} />
          ) : (
            <p className={cn(BODY, WRAP_TEXT, 'order-last col-span-2 m-0 flex items-start gap-2 text-[var(--ds-muted)] [@container(min-width:34rem)]:order-none')}>
              {state === 'working' ? <LiveDot className="mt-1.5 shrink-0 text-[var(--ds-ink)]" /> : null}
              <span className="min-w-0">{`${checkingWords(key, board.brief)}.`}</span>
            </p>
          )}
          {has ? (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={body}
              onClick={onToggle}
              className={`${cn('-me-1.5 inline-flex shrink-0 items-center gap-0.5 px-1.5 text-[12px] font-medium leading-5 text-[var(--ds-muted)] transition-colors duration-[var(--ds-motion-medium)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] coarse:-my-3', RADIUS_CONTROL, DENSITY.coarse)} ${FOCUS_RING}`}
            >
              {row.open(board)}
              <ChevronDown aria-hidden="true" className="size-3.5" />
            </button>
          ) : null}
        </div>
      </Collapse>
      <Collapse open={open} id={body}>
        <div className="py-2">
          <Show {...props} />
          <LessButton onClick={onToggle} />
        </div>
      </Collapse>
    </div>
  );
};

const LessButton: React.FC<{ onClick(): void }> = ({ onClick }) => (
  <TextButton className="mt-2" onClick={onClick}>
    <ChevronDown aria-hidden="true" className="size-3.5 rotate-180" />
    Show less
  </TextButton>
);

/** The parts a person looks up rather than decides on. */
interface More { name: string; Show: Part; words(props: Seen): string | null }
const MORE: readonly More[] = [
  { name: 'map', Show: TripMap, words: ({ board }) => ([...board.stays, ...board.food, ...board.sights].some((p) => p.lat !== undefined && p.lng !== undefined) ? 'Map' : null) },
  { name: 'prices', Show: PriceSection, words: ({ board }) => (board.monthPrices.length ? 'Prices by month' : null) },
  { name: 'dates', Show: DatesSection, words: ({ board, view }) => (view.events.length ? inWords(view.events.map((e) => e.name)) : board.events.length || view.mood ? 'Holidays and crowds' : null) },
  {
    name: 'clock', Show: ClockSection, words: ({ board, view }) => {
      const zones = zonesOf(board.brief);
      const [home, there] = [zones.find((z) => z.home), zones.find((z) => !z.home)];
      if (!there) return null;
      return (home && gapSentence(gapsOver(home.tz, there.tz, view.when).slice(0, 1), home.name)) || 'Time there';
    }
  },
  { name: 'phrase', Show: PhraseSection, words: ({ board }) => (board.phrase?.text.trim() ? `What to say in ${board.phrase.language}` : null) },
  { name: 'photos', Show: PhotoSection, words: ({ board }) => { const n = photosOf(board).length; return n ? `${n} ${n === 1 ? 'picture' : 'pictures'}` : null; } },
  { name: 'notes', Show: NotesSection, words: ({ board }) => (board.notes.length ? 'Before you go' : null) },
  { name: 'news', Show: NewsSection, words: ({ board }) => (board.news.length ? 'News' : null) },
  { name: 'gaps', Show: GapsSection, words: ({ board }) => { const n = gapsAtEnd(board).length; return n ? `${n} not found` : null; } }
];

export interface TripDigestProps {
  board: TripBoardData;
  when: TripWhen;
  onWhen(when: TripWhen): void;
  edits: TripEdits;
  onOpenBoard?(): void;
  /** Under everything: opening, saving and undoing. */
  foot?: React.ReactNode;
}

export const TripDigest: React.FC<TripDigestProps> = ({ board, when, onWhen, edits, onOpenBoard, foot }) => {
  const [open, setOpen] = useWidgetView<string | null>('trip-open', null);
  const [compare, setCompare] = useWidgetView<TripWhen | null>('trip-compare', null);
  const { picked, hidden } = edits;
  const view = useMemo(() => tripView(board, when, picked, hidden), [board, when, picked, hidden]);
  const kept = useMemo(() => (compare ? tripView(board, compare, picked, hidden) : null), [board, compare, picked, hidden]);
  const opened = useMemo(() => tripView(board, firstWhen(board.brief), picked, hidden), [board, picked, hidden]);
  const last = useRef<TripView | null>(null);
  if (kept) last.current = kept;
  const strip = kept ?? last.current;
  const [focused, setFocused] = React.useState<string | null>(null);
  const props: TripSectionProps = { board, view, edits, mode: 'card', onWhen, focused, onFocusItem: setFocused };
  const toggle = (name: string) => setOpen((v) => (v === name ? null : name));
  const more = MORE.map((m) => ({ ...m, said: m.words(props) })).filter((m): m is typeof m & { said: string } => !!m.said);
  const shown = more.find((m) => m.name === open);
  // What the panel shows while it closes.
  const lastShown = useRef<typeof shown>(undefined);
  if (shown) lastShown.current = shown;
  const panel = useId();
  const Panel = (shown ?? lastShown.current)?.Show;
  const making = !!progressOf(board);
  const daysAt = partState(board, ['days']);

  return (
    <div data-trip-board="card" className="min-w-0 text-[var(--ds-ink)] [container-type:inline-size]">
      <TripHero board={board} when={view.when} mode="card" />
      <div className="mt-4">
        <TimeRail board={board} view={view} then={kept ?? opened} onWhen={onWhen} compare={compare} onCompare={setCompare} mode="card" />
        <TripTooShort brief={board.brief} view={view} onWhen={onWhen} className="mt-2" />
      </div>
      <Collapse open={!!kept}>
        <div className="mt-3 border-t border-[var(--ds-hairline)] pt-3 [container-type:inline-size]">{strip ? <CompareStrip board={board} from={strip} to={view} onClear={() => setCompare(null)} /> : null}</div>
      </Collapse>
      <div className="mt-4">
        {ROWS.map((row) => <DigestRow key={row.name} row={row} {...props} open={open === row.name} onToggle={() => toggle(row.name)} />)}
      </div>
      {board.days.length ? (
        <div className="ds-fade-in border-t border-[var(--ds-hairline-soft)] pt-3"><DaySection {...props} /></div>
      ) : daysAt !== 'done' || cutParts(board).includes('days') ? (
        <div className="grid min-w-0 gap-x-4 border-t border-[var(--ds-hairline-soft)] pt-2 [@container(min-width:34rem)]:grid-cols-[5.75rem_minmax(0,1fr)]">
          <h4 className={cn(SMALL_HEAD, 'leading-5')}>Days</h4>
          {daysAt === 'done' ? <NotFinished board={board} keys={['days']} /> : (
            <p className={cn(BODY, WRAP_TEXT, 'm-0 flex items-start gap-2 text-[var(--ds-muted)]')}>
              {daysAt === 'working' ? <LiveDot className="mt-1.5 shrink-0 text-[var(--ds-ink)]" /> : null}
              <span className="min-w-0">{`${checkingWords('days', board.brief)}.`}</span>
            </p>
          )}
        </div>
      ) : null}
      {more.length ? (
        <div className="mt-3 border-t border-[var(--ds-hairline-soft)] pt-2">
          <div role="group" aria-label="More about this trip" className="-mx-1.5 flex flex-wrap gap-x-1 gap-y-0.5">
            {more.map((m) => (
              <button
                key={m.name}
                type="button"
                aria-expanded={open === m.name}
                aria-controls={panel}
                onClick={() => toggle(m.name)}
                className={`${cn('inline-flex max-w-full items-center gap-1 px-1.5 py-0.5 text-start text-[13px] leading-5 transition-colors duration-[var(--ds-motion-medium)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]', RADIUS_CONTROL, DENSITY.coarse, open === m.name ? 'bg-[var(--ds-hover)] font-medium text-[var(--ds-ink)]' : 'text-[var(--ds-muted)]')} ${FOCUS_RING}`}
              >
                <span className={cn('min-w-0', WRAP_TEXT)}>{m.said}</span>
                <ChevronDown aria-hidden="true" className={cn('size-3.5 shrink-0 transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', open === m.name && 'rotate-180')} />
              </button>
            ))}
          </div>
          <Collapse open={!!shown} id={panel}>
            <div className="pb-1 pt-3">{Panel ? <Panel key={(shown ?? lastShown.current)?.name} {...props} /> : null}</div>
          </Collapse>
        </div>
      ) : null}
      {foot ?? (onOpenBoard && !making ? <div className="mt-3"><Button variant="outline" size="sm" onClick={onOpenBoard}>Open the board</Button></div> : null)}
      {making ? <p className={cn(QUIET, 'm-0 mt-3')}>You can move the dates while the rest is being checked.</p> : null}
    </div>
  );
};
