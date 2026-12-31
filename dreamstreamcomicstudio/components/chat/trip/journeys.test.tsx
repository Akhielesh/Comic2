// @vitest-environment jsdom
// The page of a trip follows the way they go: the days, the words over them, the links to a room, the names on the
// buttons and the prices beside them all mean the journey they make, and no other one.
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData, TripBudgetLine, TripOption, TripPrice } from '../../../shared/trip/types';
import { tripView } from '../../../shared/trip/when';
import { dayPlan, type DayView } from './boardDays';
import { BudgetSection } from './BudgetSection';
import { NO_EDITS, type TripEdits } from './contract';
import { DaySection } from './DaySection';
import { GapsSection } from './GapsSection';
import { LegSection } from './LegSection';
import { legView, wayNames } from './listModel';
import { TemperatureLane } from './RailLanes';
import { TripDigest } from './TripDigest';

vi.setConfig({ testTimeout: 20_000 });
afterEach(cleanup);

const ON = '2027-06-28';
const WHEN = { start: ON, nights: 6 };
const board = (change?: (b: TripBoardData) => void): TripBoardData => {
  const b = sampleTripBoard();
  change?.(b);
  return b;
};
const editsOf = (picked: string[] = [], hidden: string[] = []): TripEdits => ({ ...NO_EDITS, picked: new Set(picked), hidden: new Set(hidden) });
const props = (b: TripBoardData, edits: TripEdits, when = WHEN) => ({ board: b, view: tripView(b, when, edits.picked, edits.hidden), edits, mode: 'page' as const });
const daysOf = (b: TripBoardData, edits = NO_EDITS, when = WHEN): DayView[] => dayPlan(b, tripView(b, when, edits.picked, edits.hidden), edits).rows.flatMap((r) => (r.kind === 'day' ? [r.day] : []));
const titles = (d: DayView): string[] => d.items.map((i) => i.title);
const words = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ');
const way = (key: string, mode: TripOption['mode'], more: Partial<TripOption> = {}): TripOption => ({ key, mode, name: key, pros: [], cons: [], links: [], src: ['s-guide'], ...more });
const fare = (low: number, src = 's-live'): TripPrice => ({ low, currency: 'USD', per: 'person', basis: 'live', covers: 'round trip', when: ON, src: [src] });

describe('the days follow the way they go', () => {
  it('names the journey and its day by the way they picked, or by the one that is left', () => {
    const b = board((x) => (x.days[4].title = 'Train to Porto'));
    const day = (edits: TripEdits) => daysOf(b, edits).find((d) => d.day.n === 5)!;
    expect([day(NO_EDITS).day.title, titles(day(NO_EDITS))[0]]).toEqual(['Train to Porto', 'Train to Porto']);
    for (const edits of [editsOf(['bus']), editsOf([], ['train'])]) expect([day(edits).day.title, titles(day(edits))[0]]).toEqual(['Bus to Porto', 'Bus to Porto']);
    render(<DaySection {...props(b, editsOf(['bus']))} />);
    expect(screen.queryByText(/Train to Porto/)).toBeNull();
  });

  it('puts nothing on the ground while they are in the air on the flight they picked', () => {
    const b = board((x) => {
      const early = x.legs[0].options[1];
      Object.assign(early, { departs: `${ON}T06:00`, arrives: `${ON}T10:30`, minutes: 270 });
      x.legs[0].options = [early, { ...early, key: 'night', name: 'Night Air', departs: `${ON}T21:00`, arrives: '2027-06-29T09:15', minutes: 500, src: ['s-fares'], price: { ...early.price!, src: ['s-fares'] } }];
      x.days[0].items = [x.days[0].items[0], { key: 'bed', part: 'afternoon', kind: 'stay', ref: 'stay-1', title: 'Guesthouse', note: 'One place to stay here. Pick another and the plan still holds.' }];
    });
    const beds = (d: DayView[]) => d.flatMap((x) => x.items.filter((i) => i.stay).map((i) => [x.day.n, i.note]));
    const [plan, night] = [daysOf(b), daysOf(b, editsOf(['night']))];
    expect(plan[0].air).toBeUndefined();
    expect(beds(plan)).toEqual([[1, 'One place to stay here. Pick another and the plan still holds.']]);
    expect(night[0].air).toEqual({ until: '2027-06-29' });
    expect(titles(night[0])).toEqual(['Chicago to Lisbon']);
    expect(beds(night)).toEqual([[2, expect.stringContaining('The night before is on the way, so you need the room from day 2.')]]);
  });

  it('has no bed, and no word about one, in a town without a night', () => {
    const note = 'One place to stay here. Pick another and the plan still holds. You land before dawn, so you need the room from day 1.';
    const b = board((x) => {
      x.brief.stops = x.brief.stops.map((s, i) => ({ ...s, nights: i ? 5 : 1 }));
      x.legs[0].options = [{ ...x.legs[0].options[1], arrives: '2027-06-29T01:20' }, { ...x.legs[0].options[0], arrives: '2027-06-29T10:00' }];
      x.days = [x.days[0], { key: 'd2', n: 2, placeKey: 'lisbon', title: 'On to Porto', items: [{ key: 'bed', part: 'morning', kind: 'stay', ref: 'stay-1', title: 'Guesthouse', note }, { key: 'go', part: 'midday', kind: 'travel', ref: 'leg-lis-opo', title: 'Train to Porto' }] }];
    });
    const beds = (picked: string[]) => daysOf(b, editsOf(picked)).flatMap((d) => d.items.filter((i) => i.stay?.placeKey === 'lisbon').map((i) => i.note));
    expect(beds(['fly-direct'])).toEqual([expect.stringContaining('from day 1.')]);
    // Down at ten and on the same day: that night was in the air.
    expect(beds(['fly-stop'])).toEqual([]);
  });

  it('counts the first night of a later town by the way into that town', () => {
    const b = board((x) => {
      x.stays.push({ ...x.stays[0], key: 'inn-porto', name: 'Inn Porto', placeKey: 'porto' });
      x.legs[1].options = [way('Night coach', 'bus', { minutes: 420, departs: '2027-07-02T22:00', arrives: '2027-07-03T05:30' }), way('Day coach', 'bus', { minutes: 300, departs: '2027-07-02T09:00', arrives: '2027-07-02T14:00' })];
      x.days[4].items.push({ key: 'bed', part: 'evening', kind: 'stay', ref: 'inn-porto', title: 'Inn Porto', note: 'One place to stay here. Pick another and the plan still holds.' });
    });
    const beds = (picked: string) => daysOf(b, editsOf([picked])).flatMap((d) => d.items.filter((i) => i.stay?.placeKey === 'porto').map((i) => [d.day.n, i.note]));
    expect(beds('Day coach')).toEqual([[5, 'One place to stay here. Pick another and the plan still holds.']]);
    expect(beds('Night coach')).toEqual([[6, 'One place to stay here. Pick another and the plan still holds. The night before is on the way, so you need the room from day 6.']]);
  });
});

describe('links to a room', () => {
  it('ask for the night they need it, also under what is missing', () => {
    const b = board((x) => {
      for (const o of x.legs[0].options) o.arrives = '2027-06-29T01:20';
      x.stays = [{ ...x.stays[0], key: 'stay-p', placeKey: 'porto' }];
      x.gaps = [{ key: 'gap', section: 'stays', placeKey: 'lisbon', text: 'No page names a place to stay in Lisbon.', links: [{ label: 'Rooms for these dates', provider: 'Booking.com', template: 'https://www.booking.com/searchresults.html?ss=Lisbon&checkin={depart}&checkout={return}' }] }];
    });
    const { container } = render(<GapsSection {...props(b, NO_EDITS)} />);
    expect(container.querySelector('a[href*="booking.com"]')!.getAttribute('href')).toContain('checkin=2027-06-28&checkout=2027-07-02');
  });
});

describe('one flight on two tickets', () => {
  const twin = (key: string, low: number, src: string) => way(key, 'flight', { name: 'United Airlines', flights: ['UA881'], departs: `${ON}T16:30`, arrives: '2027-06-29T07:00', minutes: 510, price: fare(low, src), src: [src] });
  const b = () => board((x) => {
    x.legs[0].options = [twin('dear', 1650, 'b'), twin('cheap', 1100, 'a'), way('slow', 'flight', { name: 'Slow Air', departs: `${ON}T09:00`, arrives: '2027-06-29T08:00', minutes: 1100, price: fare(900, 'c'), src: ['c'] })];
    x.legs[2].options = ['a', 'b'].map((src) => way(`home-${src}`, 'flight', { name: `Home ${src.toUpperCase()}`, withOut: true, minutes: 600, src: [src] }));
  });
  it('is still the fastest, and is named at its lower price', () => {
    const x = b();
    const v = legView(x.legs[0], x, tripView(x, WHEN));
    expect(v.best.find((y) => /fast/i.test(JSON.stringify(y)))).toBeDefined();
    expect(JSON.stringify(v.best)).toContain('cheap');
    expect(JSON.stringify(v.best)).not.toContain('dear');
  });
  const edits = editsOf(['cheap', 'home-b']);
  it('says on its row what it costs with the way home they picked', () => {
    const x = b();
    const page = render(<LegSection {...props(x, edits)} onWhen={() => undefined} />);
    expect(words(page.container.querySelector('[data-ticket]'))).toBe('With your way home this ticket is $1,650.');
  });
  it('has that price at the top of the page as well', () => {
    const x = b();
    const top = render(<TripDigest board={x} when={WHEN} onWhen={() => undefined} edits={edits} />);
    expect(words(top.container)).toMatch(/Chicago to Lisbon: United Airlines.*\$1,650/);
    expect(words(top.container)).not.toContain('$1,100');
  });
  it('and two flights of one airline have a button each that says which', () => {
    const names = [...wayNames([...b().legs[0].options, way('late', 'flight', { name: 'Slow Air', departs: `${ON}T18:20` })]).values()];
    expect(names).toEqual(['United Airlines, 4:30 PM, $1,650', 'United Airlines, 4:30 PM, $1,100', 'Slow Air, 9 AM', 'Slow Air, 6:20 PM']);
    render(<LegSection {...props(b(), { ...NO_EDITS, pick: () => undefined })} onWhen={() => undefined} />);
    const buttons = screen.getAllByRole('button', { name: /^Pick: / }).map((x) => x.getAttribute('aria-label'));
    expect(new Set(buttons).size).toBe(buttons.length);
    // A name that is there once stays as it is.
    expect(buttons).toContain('Pick: Slow Air');
  });
});

describe('a way home that nobody sells alone', () => {
  it('is said, with a link to a fare for that way, and is no choice of theirs', () => {
    const b = board((x) => {
      x.legs[0].options.push(way('coach', 'bus', { name: 'Long coach', minutes: 900 }));
      x.legs[2].options[0].links = [{ label: 'One way', provider: 'Google Flights', template: 'https://www.google.com/travel/flights?q=OPO%20to%20ORD%20on%20{return}' }];
    });
    const edits = editsOf(['coach']);
    const page = render(<LegSection {...props(b, edits)} onWhen={() => undefined} />);
    const open = page.container.querySelector('[data-home-open]')!;
    expect(words(open)).toContain('half of a return ticket you do not fly out on');
    expect(open.querySelector('a')!.getAttribute('href')).toContain('2027-07-04');
    page.unmount();
    const top = render(<TripDigest board={b} when={WHEN} onWhen={() => undefined} edits={edits} />);
    expect(words(top.container.querySelector('[data-home-open]'))).toContain('Porto to Chicago: no fare for this way alone yet');
  });
});

describe('two journeys that do not fit together', () => {
  /** One night in Lisbon, spent on the way there, and a flight on to Porto at nine the next morning. */
  const tight = (change?: (b: TripBoardData) => void) => board((b) => {
    Object.assign(b.brief.stops[0], { nights: 1 });
    Object.assign(b.brief.stops[1], { nights: 5 });
    b.legs[0].options = [
      way('early', 'flight', { name: 'Early Air', minutes: 500, departs: `${ON}T17:00`, arrives: '2027-06-29T07:05' }),
      way('late', 'flight', { name: 'Late Air', minutes: 900, departs: `${ON}T21:00`, arrives: '2027-06-29T19:15' })
    ];
    b.legs[1].options = [way('on', 'flight', { name: 'Porto Air', minutes: 60, departs: '2027-06-29T09:00', arrives: '2027-06-29T10:00' })];
    change?.(b);
  });
  const said = (b: TripBoardData, edits: TripEdits, when = WHEN) => {
    cleanup();
    render(<LegSection {...props(b, edits, when)} />);
    return [...document.querySelectorAll('[data-too-soon]')].map(words);
  };
  it('say so where the way on is chosen, and only then', () => {
    expect(said(tight(), editsOf(['late']))).toEqual([expect.stringMatching(/^Porto Air leaves Lisbon at 9 AM on Tue, Jun 29, and with Late Air you get there at 7:15 PM on Tue, Jun 29\. Take a later one/)]);
    expect(said(tight(), NO_EDITS)).toEqual([]);
    // On other dates the clocks of these tickets are only the usual hours.
    expect(said(tight(), editsOf(['late']), { start: '2027-05-10', nights: 6 })).toEqual([]);
    // The plan was made with these two and has said it already.
    const plan = tight((b) => b.gaps.push({ key: 'gap-night-before-way-2', section: 'days', placeKey: 'lisbon', text: 'The way on from Lisbon with Porto Air leaves too early.', links: [] }));
    expect(said(plan, editsOf(['late']))).toEqual([]);
  });
});

describe('a budget without a sum', () => {
  it('says why, and not what the work on exchange rates had to say', () => {
    const said = (state: 'ready' | 'none', note: string) => {
      const b = board((x) => {
        delete x.budget;
        x.status = x.status.map((s) => (s.key === 'money' ? { ...s, state, note } : s));
      });
      const { container } = render(<BudgetSection {...props(b, NO_EDITS)} />);
      const t = words(container);
      cleanup();
      return t;
    };
    expect(said('ready', 'Rates for EUR, 2026-12-29')).toContain('There are not enough prices yet to add up a budget.');
    expect(said('ready', 'Rates for EUR, 2026-12-29')).not.toContain('2026-12-29');
    expect(said('none', 'No exchange rate answered')).toContain('No exchange rate answered');
  });
});

describe('a journey nobody has a price for', () => {
  it('is no journey that costs nothing', () => {
    const b = board();
    b.budget = { currency: 'USD', missing: [], lines: [{ ...b.budget!.lines[0], key: 'flights' }, { ...b.budget!.lines[2], key: 'way-1' }] };
    render(<BudgetSection {...props(b, editsOf([], ['train', 'bus']))} />);
    expect(words(document.querySelector('[data-budget-line="way-1"]'))).toMatch(/Drive, no price was found.*Not counted$/);
  });
});

describe('the scale of the temperatures', () => {
  it('has two figures at least, in every year', () => {
    const lane = (low: number, high: number, height: number) => {
      const weeks = [0, 7, 14].map((at) => ({ at, climate: { highC: { low: high - 3, mid: high - 1, high }, lowC: { low, mid: low + 1, high: low + 2 }, wet: 0.1, rainMm: 1 } }));
      const { container } = render(<TemperatureLane weeks={weeks as never} frame={{ width: 400, gutter: 36, days: 21, months: [0] }} height={height} unit="C" />);
      const n = container.querySelectorAll('text').length;
      cleanup();
      return n;
    };
    for (const height of [48, 64, 96]) for (const [low, high] of [[4, 38], [9, 31], [11, 29], [-12, 24], [18, 33], [22, 31]]) expect(lane(low, high, height), `${low} to ${high} on ${height}`).toBeGreaterThan(1);
  });
});

const line = (key: string, label: string, low: number): TripBudgetLine => ({ key, label, how: 'Alfa Pendular', low, high: low, basis: 'live', scales: 'fixed', src: ['s-live'] });
it('the page and its sum go by the same way when one is put away', () => {
  const b = board((x) => (x.budget = { currency: 'USD', lines: [line('way-1', 'Lisbon to Porto', 69)], missing: [] }));
  const { container } = render(<BudgetSection {...props(b, editsOf([], ['train']))} />);
  expect(words(container)).toContain('Express coach');
  expect(words(container)).not.toContain('Alfa Pendular');
});
