// What the trip tends to cost in each month of the window, the chosen month in full ink, and the way to the exact price
// for the chosen dates. Ink only: nothing coloured sits beside a price.
import React, { useMemo } from 'react';
import type { TripBoardData } from '../../../shared/trip/types';
import { plainCovers, type TripView } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { RangeBars, useMeasure, type RangeBarItem } from '../artifacts/kit';
import { SourceMarks } from '../SourceLink';
import { WRAP_TEXT } from '../studioDesign';
import type { TripSectionProps } from './contract';
import { formatMoney, formatMonth, formatRange, monthBasis, PER_WORDS } from './format';
import { BODY, Fact, Links, QUIET, quietNote, Section } from './listParts';
import { againstCheapest, basisSentence, fareLinks, fareYear, inWords, placesOf, type FareYear } from './priceModel';
import { noFare } from './seek';

const WIDE = 720;
const cheapest = (months: readonly string[]): string => inWords(months.map((m) => formatMonth(m)));

export const PriceSection: React.FC<TripSectionProps> = ({ board, view }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const years = useMemo(() => [fareYear(board, 'flight'), fareYear(board, 'stay')].filter((y): y is FareYear => !!y), [board]);
  const flights = years.find((y) => y.what === 'flight');

  if (!years.length) {
    const note = quietNote({ board }, 'flights', 'No page gave a price by month for this trip.');
    if (!note) return null;
    return (
      <Section name="prices" title="Prices by month" said={note}>
        <Links links={fareLinks(board, 'flight', view.when)} />
      </Section>
    );
  }
  const month = formatMonth(view.month);
  const main = flights ?? years[0];
  const least = againstCheapest(main, view.month);
  const what = flights ? 'Flights' : 'Rooms';
  // The chosen month against the cheapest one; the figure itself stands on the chart.
  const said = !main.months.some((m) => m.month === view.month && m.price)
    ? `No ${flights ? 'fare' : 'price'} is known for ${month}.`
    : !least
      ? main.months.length === 1
        ? `This board covers one month, so there is no other to compare ${month} with.`
        : `No other month has a price known in the same way, so ${month} stands alone.`
      : least.least.length === least.of
        ? `Every month with a ${flights ? 'fare' : 'price'} costs the same.`
        : Math.round(least.more) > 0
          ? `${what} in ${month} cost ${formatMoney(Math.round(least.more), main.currency)} more than in ${cheapest(least.least)}, the cheapest ${least.least.length > 1 ? 'months' : 'month'}.`
          : `${cheapest(least.least)} ${least.least.length > 1 ? 'are the cheapest months' : 'is the cheapest month'} for ${what.toLowerCase()}.`;
  return (
    <Section name="prices" title="Prices by month" said={said}>
      <div ref={attach} data-beside="" className={cn('grid gap-x-10 gap-y-6', size.width >= WIDE && years.length > 1 && 'grid-cols-2')}>
        {years.map((y) => (
          <Year key={y.what} year={y} board={board} view={view} beside={size.width >= WIDE && years.length === 1} />
        ))}
      </div>
    </Section>
  );
};

const Year: React.FC<{ year: FareYear; board: TripBoardData; view: TripView; beside: boolean }> = ({ year, board, view, beside: asked }) => {
  const { currency } = year;
  // One month alone is a figure and not a chart.
  const many = year.months.length > 1;
  const beside = asked && many;
  const here = year.months.find((m) => m.month === view.month);
  const items = useMemo(
    () =>
      year.months.map((m): RangeBarItem => ({
        key: m.month,
        label: formatMonth(m.month, 'short'),
        title: formatMonth(m.month, 'long', true),
        ...(m.low !== undefined ? { low: m.low, high: m.high } : {}),
        ...(m.price ? { note: [PER_WORDS[m.price.per], monthBasis(m.price, board.brief.nights, true)].join(', ') } : {})
      })),
    [year, board.brief.nights]
  );
  const flight = year.what === 'flight';
  const route = flight ? placesOf(board) : null;
  const gap = flight ? noFare(board) : 'no price found';
  // With whether it is for the chosen dates.
  const price = here?.price ? (flight ? view.flight : view.stay) ?? here.price : null;
  const covers = [...new Set(year.months.map((m) => plainCovers(m.price?.covers)).filter(Boolean))];
  const src = [...new Set(year.months.flatMap((m) => m.price?.src ?? []))];
  const ranged = year.months.some((m) => m.high !== undefined && m.low !== undefined && m.high > m.low);
  return (
    <figure className={cn('m-0 min-w-0', beside && 'grid grid-cols-[minmax(13rem,1fr)_minmax(0,2.6fr)] gap-x-10')}>
      <figcaption className={cn(BODY, WRAP_TEXT, 'min-w-0')}>
        <span className="block font-medium">{flight ? `Flights${route ? `, ${route}` : ''}` : 'Rooms'}</span>
        <span className={cn('tabular-nums', beside ? 'mt-1 block' : 'mr-1')}>
          <span className={cn(beside && 'block text-[var(--ds-muted)]')}>{`${formatMonth(view.month, 'long', true)}${beside ? '' : ': '}`}</span>
          {price ? <Fact src={price.src} sources={board.sources} fact={`${formatRange(price)} ${PER_WORDS[price.per]}`} className="text-[length:var(--ds-text-lg)] font-semibold leading-7">{formatRange(price)}</Fact> : <span className="text-[var(--ds-muted)]">{gap}</span>}
        </span>
        {price && (
          <span className={cn(beside && 'block')}>
            {`${PER_WORDS[price.per]}, ${monthBasis(price, board.brief.nights)}`}
          </span>
        )}
        <Links links={fareLinks(board, year.what, view.when)} className={beside ? 'mt-3 flex-col' : 'mt-1'} />
      </figcaption>
      <div className={cn('min-w-0', !beside && 'mt-2')}>
        {many && (
          <RangeBars
            items={items}
            current={view.month}
            gap={gap}
            label={`${flight ? 'Flight' : 'Room'} prices by month`}
            formatValue={(n) => formatMoney(Math.round(n), currency)}
            formatSpan={(low, high) => formatRange({ low: Math.round(low), high: high === undefined ? undefined : Math.round(high), currency })}
          />
        )}
        {year.apart.length > 0 && (
          <p className={cn(QUIET, WRAP_TEXT, 'm-0 mt-1 tabular-nums')}>{`Quoted in another currency: ${year.apart.map((m) => `${formatMonth(m.month)} ${formatRange(m.price!)}`).join(', ')}.`}</p>
        )}
        <p className={cn(QUIET, WRAP_TEXT, 'm-0 mt-1')}>
          {`${many && ranged ? 'The lower part of a bar is the low price, the part on top goes up to the high one. ' : ''}${basisSentence(year)} ${covers.length === 1 ? `Each price: ${covers[0]}. ` : ''}`}
          <SourceMarks src={src} sources={board.sources} />
        </p>
      </div>
    </figure>
  );
};
