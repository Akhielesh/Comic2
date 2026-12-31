import React from 'react';
import type { FlightLegTimes, FlightOffer, FlightResultsArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Segmented } from '../../ds/Segmented';
import { TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_VALUE } from '../studioDesign';
import { formatClock, formatDay, formatMinutes, formatMoney, formatSpan } from '../trip/format';
import { GlanceMeta, relativeTime, Surface, SurfaceBody, SurfaceTitle, useCompact, useWidgetView } from './kit';
import { QuietLink } from './MarketParts';

// Fares somebody can really look up (search_flights), side by side. What a price covers, who gave it and when stand with
// it. What nobody states (the bags, the times of the way back) is said to be missing, never filled in.
//  - compact: the three cheapest in a line each.
//  - detailed: both ways of every journey on one scale of time, the bags, and the way to the fare itself.

const FEW = 3;
/** Minutes: less than this nobody pays more for. */
const WORTH_SAYING = 30;

/** The time on the clock at the airport, as it is written. A date object would move it to the reader's own zone. */
const wall = (iso?: string): { day: string; minutes: number } | null => {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/.exec(iso ?? '');
  return m ? { day: m[1], minutes: Number(m[2]) * 60 + Number(m[3]) } : null;
};
/** "10:55 PM to 12:55 PM", or as much of it as is known. */
const timesText = (leg: FlightLegTimes): string | null => {
  const from = wall(leg.departTime);
  const to = wall(leg.arriveTime);
  if (from && to) return `${formatClock(from.minutes)} to ${formatClock(to.minutes)}`;
  return from ? `Leaves at ${formatClock(from.minutes)}` : to ? `Lands at ${formatClock(to.minutes)}` : null;
};
/** The day it lands on, when it is not the day it leaves. Both are the airports' own days. */
const landsText = (leg: FlightLegTimes): string | null => {
  const from = wall(leg.departTime);
  const to = wall(leg.arriveTime);
  const n = from && to ? Math.round((Date.parse(to.day) - Date.parse(from.day)) / 86_400_000) : 0;
  return n === 0 ? null : n === 1 ? 'lands the next day' : n > 1 ? `lands ${n} days later` : 'lands the day before';
};
const stopsText = (n: number): string => (n === 0 ? 'no stops' : n === 1 ? '1 stop' : `${n} stops`);
const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const bagsText = (bags: FlightOffer['bags']): string | null => {
  if (!bags) return null;
  const word = (n: number | undefined, kind: string) => (n === undefined ? null : `${n === 0 ? 'no' : n} ${kind} bag${n === 1 || n === 0 ? '' : 's'}`);
  const said = [word(bags.cabin, 'cabin'), word(bags.checked, 'checked')].filter((w): w is string => !!w);
  return said.length ? `Each person: ${said.join(', ')}` : null;
};

const oneMoney = (offers: readonly FlightOffer[]): boolean => new Set(offers.map((o) => o.currency)).size === 1;
/** Both ways count when both are known for every offer. Otherwise only the way there is compared. */
const lengthOf = (offers: readonly FlightOffer[]) => (offers.every((o) => o.returnLeg?.durationMinutes) ? (o: FlightOffer) => o.durationMinutes + o.returnLeg!.durationMinutes! : (o: FlightOffer) => o.durationMinutes);

/** What the choice is about, in one sentence. */
const sayOf = (offers: readonly FlightOffer[], cheapest: FlightOffer, quickest: FlightOffer, length: (o: FlightOffer) => number): string | null => {
  if (offers.length < 2 || !oneMoney(offers)) return null;
  const price = formatMoney(cheapest.price, cheapest.currency);
  if (cheapest === quickest) return `${cheapest.airline} is both the cheapest, ${price}, and the quickest.`;
  if (length(cheapest) - length(quickest) < WORTH_SAYING) return `${cheapest.airline} is the cheapest at ${price}, and none of the others is much quicker.`;
  return `${cheapest.airline} is the cheapest at ${price}. ${quickest.airline === cheapest.airline ? 'Its quickest flight' : quickest.airline} saves ${formatMinutes(length(cheapest) - length(quickest))} for ${formatMoney(quickest.price - cheapest.price, cheapest.currency)} more.`;
};

/** One direction: its times, how long it is beside the longest of the list, and where it stops. */
const Way: React.FC<{ leg: FlightLegTimes; longest: number; name?: string }> = ({ leg, longest, name }) => {
  const times = timesText(leg);
  const long = leg.durationMinutes ? formatMinutes(leg.durationMinutes) : null;
  const under = [times ? long : null, landsText(leg)].filter(Boolean).join(', ');
  const stops = leg.stops === undefined ? null : `${stopsText(leg.stops)}${leg.layovers?.length ? `: ${leg.layovers.join(', ')}` : ''}`;
  if (!times && !long && !stops) return null;
  return (
    <div className="min-w-0">
      {name ? <span className={cn('block', WIDGET_CAPTION)}>{name}</span> : null}
      {times ?? long ? <span className={cn('block tabular-nums', WIDGET_BODY)}>{times ?? long}</span> : null}
      {leg.durationMinutes ? (
        <span aria-hidden="true" className="my-1.5 block h-1 rounded-full bg-[var(--ds-well-strong)]">
          <span className={cn('block h-full rounded-full bg-[var(--ds-ink)]', TRANSITION)} style={{ width: `${Math.round((leg.durationMinutes / longest) * 100)}%` }} />
        </span>
      ) : null}
      {/* Two ways stand beside each other: the stops have their own line there. */}
      {(name ? [under, stops] : [[under, stops].filter(Boolean).join(', ')]).map((line) => (line ? <span key={line} className={cn('block tabular-nums', WIDGET_LABEL)}>{sentence(line)}</span> : null))}
    </div>
  );
};

export const FlightResults: React.FC<{ data: FlightResultsArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [sort, setSort] = useWidgetView<'price' | 'time'>('flight-sort', 'price');
  const offers = data?.offers ?? [];
  if (!offers.length && !data?.searchUrl) return null;

  const people = data.adults && data.adults > 1 ? `${data.adults} people` : null;
  const when = data.returnDate ? formatSpan(data.departureDate, data.returnDate) : `${formatDay(data.departureDate)}, one way`;
  const head = (
    <>
      <SurfaceTitle>{`Flights from ${data.origin} to ${data.destination}`}</SurfaceTitle>
      <p className={cn('m-0', WIDGET_LABEL)}>{[when, people].filter(Boolean).join(', ')}</p>
    </>
  );
  const search = data.searchUrl ? <QuietLink key="search" href={data.searchUrl}>{offers.length ? 'All flights on Google Flights' : 'Look on Google Flights'}</QuietLink> : null;

  // Nobody gave a fare: the search for these exact days is still useful, and nothing is made up.
  if (!offers.length) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          {head}
          <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, 'mt-2')}>No fares were found for these days. {search ? <>{search} for the same route and dates.</> : null}</p>
        </SurfaceBody>
      </Surface>
    );
  }

  const length = lengthOf(offers);
  const comparable = offers.length > 1 && oneMoney(offers);
  const cheapest = offers.reduce((a, b) => (b.price < a.price ? b : a));
  const quickest = offers.reduce((a, b) => (length(b) < length(a) ? b : a));
  const standing = (o: FlightOffer): string | null => (offers.length < 2 ? null : [comparable && o === cheapest ? 'Cheapest' : null, o === quickest ? 'Quickest' : null].filter(Boolean).join(', ') || null);

  const covers = [...new Set(offers.map((o) => o.covers).filter((c): c is string => !!c))];
  // "round trip per person" beside the price; what comes after the comma is said once, under the list.
  const short = (o: FlightOffer): string | null => o.covers?.split(',')[0] ?? (people ? `for all ${people}` : null);
  const checked = offers.map((o) => o.checkedAt).filter(Boolean).sort()[0] ?? data.asOf;
  const who = [...new Set(offers.map((o) => o.provider).filter(Boolean))].join(' and ');
  const foot = [
    data.live ? `Live fares${who ? ` from ${who}` : ''}` : `Fares seen lately${who ? ` on ${who}` : ''}`,
    checked ? `Checked ${relativeTime(checked)}` : null,
    search
  ];

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          {head}
          <ul className="m-0 mt-2 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">
            {[...offers].sort((a, b) => a.price - b.price).slice(0, FEW).map((o, i) => (
              <li key={i} className="flex items-baseline justify-between gap-4 py-1.5">
                <span className="min-w-0">
                  <span className={WIDGET_VALUE}>{o.airline}</span>{' '}
                  <span className={WIDGET_LABEL}>{[formatMinutes(o.durationMinutes), stopsText(o.stops)].join(', ')}{standing(o) ? `. ${standing(o)}` : ''}</span>
                </span>
                <span className={cn('shrink-0 text-end', WIDGET_VALUE)}>{formatMoney(o.price, o.currency || 'USD')}</span>
              </li>
            ))}
          </ul>
          <GlanceMeta className="mt-1.5" items={[covers.length === 1 ? `Price is ${covers[0].split(',')[0]}` : null, ...foot]} />
        </SurfaceBody>
      </Surface>
    );
  }

  const longest = Math.max(...offers.flatMap((o) => [o.durationMinutes, o.returnLeg?.durationMinutes ?? 0]));
  const rows = [...offers].sort((a, b) => (sort === 'time' ? length(a) - length(b) : a.price - b.price));
  const say = sayOf(offers, cheapest, quickest, length);
  const bagless = offers.filter((o) => !bagsText(o.bags)).length;
  const back = offers.some((o) => o.returnLeg);
  return (
    <Surface>
      <SurfaceBody className="pt-[var(--widget-pad)] [container-type:inline-size]">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">{head}</div>
          {offers.length > 2 ? <Segmented<'price' | 'time'> size="sm" label="Order" value={sort} onChange={setSort} options={[{ value: 'price', label: 'Price' }, { value: 'time', label: 'Time' }]} /> : null}
        </div>
        {say ? <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, 'mt-2')}>{say}</p> : null}
        <ul className="m-0 mt-3 list-none divide-y divide-[var(--ds-hairline-soft)] border-t border-[var(--ds-hairline-soft)] p-0">
          {rows.map((o, i) => {
            const bags = bagsText(o.bags);
            return (
              <li key={`${o.airline}-${o.price}-${o.departTime ?? ''}-${i}`} data-flight-offer="" className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-5 gap-y-2.5 py-3.5 [@container(min-width:38rem)]:grid-cols-[9.5rem_minmax(0,1fr)_8.5rem]">
                <div className="min-w-0">
                  <span className={cn('block', WIDGET_VALUE)}>{o.airline}</span>
                  {o.flightNumbers?.length ? <span className={cn('block', WIDGET_CAPTION)}>{o.flightNumbers.join(', ')}</span> : null}
                  {standing(o) ? <span className="block text-xs font-medium leading-4 text-[var(--ds-ink)]">{standing(o)}</span> : null}
                </div>
                <div className={cn('col-span-2 row-start-2 grid min-w-0 gap-x-5 gap-y-3 [@container(min-width:38rem)]:col-span-1 [@container(min-width:38rem)]:row-start-auto', o.returnLeg && 'grid-cols-2')}>
                  <Way leg={o} longest={longest} name={back ? 'There' : undefined} />
                  {o.returnLeg ? <Way leg={o.returnLeg} longest={longest} name="Back" /> : null}
                  {bags ? <span className={cn('col-span-full', WIDGET_LABEL)}>{bags}</span> : null}
                </div>
                <div className="min-w-0 text-end">
                  <span className="block text-[length:var(--ds-text-md)] font-semibold leading-5 tabular-nums text-[var(--ds-ink)]">{formatMoney(o.price, o.currency || 'USD')}</span>
                  {short(o) ? <span className={cn('block', WIDGET_CAPTION)}>{short(o)}</span> : null}
                  {o.url ? <span className={cn('mt-0.5 block', WIDGET_CAPTION)}><QuietLink href={o.url} label={`See the ${o.airline} fare${o.provider ? ` on ${o.provider}` : ''}`}>{o.provider ? `See it on ${o.provider}` : 'See this fare'}</QuietLink></span> : null}
                </div>
              </li>
            );
          })}
        </ul>
        {bagless || covers.some((c) => c.includes(',')) ? (
          <p className={cn('m-0', WIDGET_LABEL, WIDGET_MEASURE)}>
            {[covers.length === 1 && covers[0].includes(',') ? `Prices are ${covers[0]}.` : null, bagless === offers.length ? 'Bags are not stated, so check them before you pay.' : bagless ? 'Where no bags are shown, they are not stated.' : null].filter(Boolean).join(' ')}
          </p>
        ) : null}
        <GlanceMeta className="mt-2" items={foot} />
      </SurfaceBody>
    </Surface>
  );
};
