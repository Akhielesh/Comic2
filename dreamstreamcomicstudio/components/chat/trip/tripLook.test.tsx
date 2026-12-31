import React from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData, TripImage, TripSectionKey } from '../../../shared/trip/types';
import { tripView } from '../../../shared/trip/when';
import { chapterPhotos, otherPhotos, stopPhotos } from './boardPhotos';
import { closedDays } from './closedDays';
import { NO_EDITS, type TripSectionProps } from './contract';
import { FoodSection } from './FoodSection';
import { weekWords } from './hours';
import { LegSection } from './LegSection';
import { fairFew } from './listModel';
import { budgetLineOf } from './priceModel';
import { askAgain, cutParts, cutWords, mayBeLive, noFare, noWeather, seekOf, settleBoard } from './seek';
import { StaySection } from './StaySection';
import { TripBoardView } from './TripBoardView';
import { TripDigest } from './TripDigest';
import { trailOf } from './TripMap';

vi.setConfig({ testTimeout: 30_000 });
afterEach(() => vi.restoreAllMocks());

const MAY = { start: '2027-05-10', nights: 6 };
const make = (change?: (b: TripBoardData) => void): TripBoardData => {
  const b = sampleTripBoard();
  change?.(b);
  return b;
};
const props = (board: TripBoardData, over: Partial<TripSectionProps> = {}): TripSectionProps => ({ board, view: tripView(board, MAY), edits: NO_EDITS, mode: 'page', ...over });
const state = (b: TripBoardData, keys: TripSectionKey[], to: 'waiting' | 'working') => {
  b.status = b.status.map((s) => (keys.includes(s.key) ? { ...s, state: to } : s));
};
const words = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ');
const image = (name: string, alt: string): TripImage => ({ url: `https://pics.example.org/${name}.jpg`, alt, credit: 'Photo: A Person, CC BY 4.0', pageUrl: 'https://pics.example.org/' });

describe('what is not there yet, not finished, or not found', () => {
  it('are three different sentences', () => {
    const b = make((x) => state(x, ['flights'], 'waiting'));
    expect([seekOf(b, ['flights']), noFare(b)]).toEqual(['looking', 'checking fares']);
    const over = settleBoard(b, false);
    expect([seekOf(over, ['flights']), noFare(over)]).toEqual(['cut', 'not checked']);
    expect([seekOf(make(), ['flights']), noFare(make()), noWeather(make())]).toEqual(['done', 'no fare known', 'not known']);
  });

  it('leaves a board alone while its answer is running, and when all of it is done', () => {
    const b = make((x) => state(x, ['stays'], 'working'));
    expect(settleBoard(b, true)).toBe(b);
    const done = make();
    expect(settleBoard(done, false)).toBe(done);
  });

  it('only guesses from the clock where there is no answer to ask', () => {
    const asOf = '2027-01-01T12:00:00Z';
    expect(mayBeLive({ asOf }, Date.parse(asOf) + 60_000)).toBe(true);
    expect(mayBeLive({ asOf }, Date.parse(asOf) + 3_600_000)).toBe(false);
    expect(mayBeLive({ asOf: 'no date' })).toBe(false);
  });

  it('asks the chat for exactly the parts that are missing', () => {
    const over = settleBoard(make((x) => state(x, ['stays', 'days'], 'working')), false);
    expect(cutParts(over)).toEqual(['stays', 'days']);
    expect(cutWords(cutParts(over))).toBe('places to stay and the day plan');
    expect(askAgain(over.brief, cutParts(over))).toBe('Finish my trip "Lisbon and Porto". Look again for places to stay and the day plan. Keep the dates and everything else as they are.');
  });

  it('says on the page and in the answer what was not finished, with one press to look again', () => {
    const over = settleBoard(make((x) => { x.stays = []; state(x, ['stays'], 'working'); }), false);
    const page = render(<TripBoardView board={over} when={MAY} onWhen={() => {}} mode="page" edits={NO_EDITS} />);
    expect(words(page.container)).toContain('Not finished: places to stay.');
    expect(screen.getAllByRole('button', { name: 'Look again for places to stay' }).length).toBeGreaterThan(0);
    expect(page.container.querySelector('[aria-busy="true"]')).toBeNull();
    page.unmount();
    const card = render(<TripDigest board={over} when={MAY} onWhen={() => {}} edits={NO_EDITS} />);
    expect(card.container.querySelector('[aria-busy="true"]')).toBeNull();
  });
});

describe('flights are in and the trains are not', () => {
  const half = (open: TripSectionKey[]) => make((x) => { x.legs = x.legs.filter((l) => l.kind === 'main'); state(x, open, 'working'); });
  const both = (board: TripBoardData, says: (text: string) => void) => {
    const card = render(<TripDigest board={board} when={MAY} onWhen={() => {}} edits={NO_EDITS} />);
    says(words(card.container.querySelector('[data-trip-row="legs"]')!));
    card.unmount();
    const page = render(<TripBoardView board={board} when={MAY} onWhen={() => {}} mode="page" edits={NO_EDITS} />);
    says(words(page.container.querySelector('[data-trip-part="legs"]')!));
    page.unmount();
  };
  it('says so while they are looked for, and when the answer ended before', () => {
    both(half(['ground']), (text) => expect(text).toContain('Comparing trains, buses and cars.'));
    both(settleBoard(half(['ground']), false), (text) => {
      expect(text).toContain('Not finished: trains and roads.');
      expect(text).toContain('Look again');
    });
    both(half([]), (text) => expect(text).not.toMatch(/Comparing trains|Not finished/));
  });
});

describe('pictures', () => {
  const withPhotos = () => make((b) => {
    b.photos = [image('lisbon', 'Lisbon, Portugal'), image('lisbon-2', 'Lisbon'), image('porto', 'Porto'), image('tram', 'A tram on a hill')];
    b.sights[0].image = image('tower', 'Belém Tower');
  });

  it('opens each town with a picture of that town, and never with one of another', () => {
    const b = withPhotos();
    expect([...stopPhotos(b)].map(([k, p]) => [k, p.alt])).toEqual([['lisbon', 'Lisbon, Portugal'], ['porto', 'Porto']]);
    b.photos = [image('porto', 'Porto')];
    // A sight in the town stands in, under its own name. A town without either has none.
    expect(stopPhotos(b).get('lisbon')?.alt).toBe('Belém Tower');
    b.sights[0].image = undefined;
    expect(stopPhotos(b).has('lisbon')).toBe(false);
  });

  it('shows no picture twice on one page', () => {
    const b = withPhotos();
    expect(chapterPhotos(b).get('lisbon')?.alt).toBe('Lisbon');
    expect(chapterPhotos(b).has('porto')).toBe(false);
    expect(otherPhotos(b).map((p) => p.alt)).toEqual(['A tram on a hill']);
  });

  it('does not show one nobody is named for', () => {
    const b = make((x) => { x.photos = [{ ...image('lisbon', 'Lisbon'), credit: ' ' }]; });
    expect(stopPhotos(b).size).toBe(0);
  });
});

describe('a town they come back to', () => {
  const twice = () => make((b) => {
    b.brief.stops = [{ ...b.brief.stops[0], nights: 3 }, { ...b.brief.stops[1], nights: 2 }, { ...b.brief.stops[0], key: 'lisbon-2', nights: 1 }];
  });

  it('keeps its two stays apart, each on its own nights', () => {
    render(<StaySection {...props(twice())} />);
    expect(words(document.body)).toContain('2 nights, May 11 to 13');
    expect(words(document.body)).toContain('Lisbon again');
    expect(words(document.body)).toContain('1 night, May 15 to 16');
    // The place is described once.
    expect(screen.getAllByRole('heading', { name: 'Sample guesthouse in Alfama' })).toHaveLength(1);
  });

  it('is closed on the days of both visits', () => {
    const b = twice();
    b.sights = [{ ...b.sights[0], placeKey: 'lisbon', hours: 'Mo-Fr 09:00-17:00' }];
    b.food = [];
    // Saturday 15 and Sunday 16 May are the second visit.
    expect(closedDays(b, MAY).map((d) => d.day)).toEqual(['2027-05-15', '2027-05-16']);
  });
});

describe('what the research adds to a place', () => {
  it('is said with it', () => {
    const b = make((x) => {
      x.stays[0].note = 'Ask for a room at the back.';
      x.food[0].note = 'Book by phone.';
    });
    render(<><StaySection {...props(b)} /><FoodSection {...props(b)} /></>);
    expect(screen.getByText(/Ask for a room at the back\./)).toBeInTheDocument();
    expect(screen.getByText(/Book by phone\./)).toBeInTheDocument();
  });
});

describe('a time that is not kept', () => {
  const legs = (lent: 'away' | 'asking') => make((b) => {
    b.legs = b.legs.map((l) => ({ ...l, options: l.options.map((o) => ({ key: o.key, mode: o.mode, name: o.name, pros: [], cons: [], links: o.links, src: o.src, lent })) }));
  });

  it('is said to be checked, and is never called missing', () => {
    const { container, rerender } = render(<LegSection {...props(legs('asking'))} />);
    expect(words(container)).toContain('Checking the time again');
    rerender(<LegSection {...props(legs('away'))} />);
    expect(words(container)).toContain('Not kept here');
    expect(words(container)).toContain('The links show them as they are now.');
    expect(words(container)).not.toMatch(/No time found|No price found/);
  });
});

describe('small rules', () => {
  it('a short list still has every town in it', () => {
    const items = ['a1', 'a2', 'a3', 'b1', 'c1'];
    expect(fairFew(items, 3, (i) => i[0])).toEqual(['a1', 'b1', 'c1']);
    expect(fairFew(items, 9, (i) => i[0])).toEqual(items);
  });

  it('finds the line of the budget a place belongs to', () => {
    const b = make((x) => { x.budget!.lines = [{ ...x.budget!.lines[0], key: 'flights', label: 'Flights', scales: 'month-flight' }, { ...x.budget!.lines[0], key: 'stays', label: 'Places to stay', scales: 'nights' }, { ...x.budget!.lines[0], key: 'way-1', label: 'Lisbon to Porto', scales: 'fixed' }]; });
    expect(budgetLineOf(b, b.stays[0].key)).toBe('stays');
    expect(budgetLineOf(b, b.legs.find((l) => l.kind === 'main')!.options[0].key)).toBe('flights');
    expect(budgetLineOf(b, b.legs.find((l) => l.toName === 'Porto')!.key)).toBe('way-1');
    expect(budgetLineOf(make(), b.stays[0].key)).toBe('b-stay');
    // Nothing is counted for food yet, so nothing is lit.
    expect(budgetLineOf(b, b.food[0].key)).toBeNull();
    expect(budgetLineOf(b, 'nothing')).toBeNull();
    expect(budgetLineOf({ ...b, budget: undefined }, b.stays[0].key)).toBeNull();
  });

  it('reads the hours of a week in words', () => {
    expect(weekWords('Mo-Fr 08:00-18:00; Sa 10:00-14:00')).toBe('Mon to Fri 8 AM to 6 PM, Sat 10 AM to 2 PM. Closed Sun');
    expect(weekWords('Mo-Su 11:30-23:00')).toBe('Every day 11:30 AM to 11 PM');
    expect(weekWords('24/7')).toBe('Every day all day');
    expect(weekWords('Open until 11 PM')).toBeNull();
    expect(weekWords(undefined)).toBeNull();
  });

  it('walks the trail to the stop that is pointed at, else to the one that is being read', () => {
    const stop = (key: string, spot = true) => ({ item: { item: { key } }, ...(spot ? { spot: { key: `spot-${key}` } } : {}) });
    const day = { stops: [stop('a'), stop('b', false), stop('c')] } as unknown as Parameters<typeof trailOf>[0];
    expect(trailOf(day, null, null)).toBeNull();
    expect(trailOf(day, null, 'a')).toBe(0);
    // A stop without a place on the map leaves the trail where it was.
    expect(trailOf(day, null, 'b')).toBe(0);
    expect(trailOf(day, null, 'c')).toBe(1);
    expect(trailOf(day, 'spot-a', 'c')).toBe(0);
    expect(trailOf(undefined, 'spot-a', 'a')).toBeNull();
  });
});
