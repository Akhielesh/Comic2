// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData, TripMonthPrice, TripWhen } from '../../../shared/trip/types';
import { tripView } from '../../../shared/trip/when';
import { BudgetSection } from './BudgetSection';
import { NO_EDITS } from './contract';
import { PriceSection } from './PriceSection';
import { againstCheapest, basisSentence, fareLinks, fareYear, limitWords, partInLine } from './priceModel';

vi.setConfig({ testTimeout: 20_000 });

const MAY: TripWhen = { start: '2027-05-10', nights: 6 };
const show = (Section: typeof PriceSection, change?: (b: TripBoardData) => void, when = MAY) => {
  const board = sampleTripBoard();
  change?.(board);
  return render(<Section board={board} view={tripView(board, when)} edits={NO_EDITS} mode="page" />);
};
const month = (m: string, over: Partial<TripMonthPrice> = {}): TripMonthPrice => ({ what: 'flight', month: m, low: 500, currency: 'USD', per: 'person', basis: 'reported', src: ['s-fares'], ...over });
const budgetOf = (change?: (b: TripBoardData) => void, when = MAY) => {
  const board = sampleTripBoard();
  change?.(board);
  return tripView(board, when).budget!;
};

afterEach(cleanup);

describe('prices by month', () => {
  it('sets the chosen month against the cheapest and says how it is known', () => {
    show(PriceSection);
    expect(screen.getByText('Flights in May cost $160 more than in March, the cheapest month.')).toBeInTheDocument();
    expect(screen.getByText('$680 to $820')).toBeInTheDocument();
    expect(screen.getByText(/per person, reported/)).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Flight prices by month' })).toBeInTheDocument();
  });

  it('opens the chosen dates at a seller, in a new tab that knows nothing of this page', () => {
    show(PriceSection);
    const link = screen.getByRole('link', { name: /^See fares for May\s10\sto\s16/ });
    expect(link).toHaveAttribute('href', 'https://www.google.com/travel/flights?q=Flights%20from%20ORD%20to%20LIS%20on%202027-05-10%20through%202027-05-16');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    // The leg and the gap open the same page: one link.
    expect(fareLinks(sampleTripBoard(), 'flight', MAY)).toHaveLength(1);
  });

  it('opens the rooms and what is missing about them on the same nights, also after a landing before dawn', () => {
    const board = sampleTripBoard();
    const room = (provider: string) => [{ label: 'Rooms', provider, template: 'https://rooms.example/?in={depart}&out={return}' }];
    board.stays = [{ ...board.stays[0], placeKey: 'lisbon', links: room('One') }];
    board.gaps = [{ key: 'g', section: 'stays', placeKey: 'lisbon', text: 'No page gave a room price that can be trusted.', links: room('Two') }];
    const when = { start: '2027-06-28', nights: 6, lands: 1, early: true as const };
    expect(fareLinks(board, 'stay', when).map((l) => l.href)).toEqual(['https://rooms.example/?in=2027-06-28&out=2027-07-02', 'https://rooms.example/?in=2027-06-28&out=2027-07-02']);
  });

  it('never hands out a link that is not https', () => {
    const board = sampleTripBoard();
    board.legs[0].options[0].links = [{ label: 'Fares', provider: 'Bad', template: 'javascript:alert(1)//{depart}' }];
    board.legs[0].options.length = 1;
    board.gaps = [];
    expect(fareLinks(board, 'flight', MAY)).toEqual([]);
  });

  it('says that a month has no fare', () => {
    show(PriceSection, (b) => {
      b.monthPrices = b.monthPrices.filter((p) => p.month !== '2027-05');
    });
    // Not every month of a long window is asked for, so "not found" would claim a search that nobody made.
    expect(screen.getByText('No fare is known for May.')).toBeInTheDocument();
    expect(screen.getByText('no fare known')).toBeInTheDocument();
  });

  it('calls no month the cheapest when others cost the same', () => {
    show(PriceSection, (b) => { b.monthPrices = ['2027-03', '2027-05', '2027-07'].map((m) => month(m)); });
    expect(screen.getByText('Every month with a fare costs the same.')).toBeInTheDocument();
    cleanup();
    show(PriceSection, (b) => { b.monthPrices = [month('2027-03'), month('2027-05'), month('2027-07', { low: 640 })]; });
    expect(screen.getByText('March and May are the cheapest months for flights.')).toBeInTheDocument();
    cleanup();
    show(PriceSection, (b) => { b.monthPrices = [month('2027-03'), month('2027-05', { low: 640 }), month('2027-07')]; });
    expect(screen.getByText('Flights in May cost $140 more than in March and July, the cheapest months.')).toBeInTheDocument();
  });

  it('still leads to the exact price when no month has one', () => {
    show(PriceSection, (b) => {
      b.monthPrices = [];
    });
    expect(screen.getByRole('link', { name: /^See fares for May\s10\sto\s16/ })).toBeInTheDocument();
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('draws rooms beside flights when a page gives them', () => {
    show(PriceSection, (b) => {
      b.monthPrices.push(month('2027-05', { what: 'stay', low: 100, high: 160, currency: 'EUR', per: 'night' }));
    });
    expect(screen.getByRole('slider', { name: 'Room prices by month' })).toBeInTheDocument();
    expect(screen.getByText('€100 to €160')).toBeInTheDocument();
  });

  it('is a figure and not a chart when the board covers one month', () => {
    show(PriceSection, (b) => {
      b.brief.windowFrom = '2027-05-01';
      b.brief.windowTo = '2027-05-31';
    });
    expect(screen.getByText('This board covers one month, so there is no other to compare May with.')).toBeInTheDocument();
    expect(screen.getByText('$680 to $820')).toBeInTheDocument();
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('puts two currencies on one scale only with a published rate', () => {
    const board = sampleTripBoard();
    board.brief.windowTo = '2027-05-31';
    board.monthPrices = [month('2027-03'), month('2027-04', { low: 600 }), month('2027-05', { low: 435, currency: 'EUR' })];
    expect(fareYear(board, 'flight')!.months.map((m) => m.low && Math.round(m.low))).toEqual([500, 600, 500]);
    board.rates = [];
    const year = fareYear(board, 'flight')!;
    expect(year.months[2].low).toBeUndefined();
    expect(year.apart.map((m) => m.month)).toEqual(['2027-05']);
  });

  it('compares only months that are known in the same way', () => {
    const board = sampleTripBoard();
    board.brief.windowTo = '2027-05-31';
    board.monthPrices = [month('2027-03', { low: 300, basis: 'live' }), month('2027-04', { low: 450 }), month('2027-05', { low: 500 })];
    const year = fareYear(board, 'flight')!;
    expect(againstCheapest(year, '2027-05')).toEqual({ month: '2027-04', more: 50, least: ['2027-04'], of: 2 });
    expect(againstCheapest(year, '2027-03')).toBeNull();
    expect(basisSentence(year)).toBe('Live prices: March. Reported: April and May.');
  });
});

describe('the budget', () => {
  it('keeps the capital of a town in the middle of what is not counted', () => {
    expect(['Travel insurance', 'Lisbon to Porto: the fare is not kept'].map(partInLine)).toEqual(['travel insurance', 'Lisbon to Porto: the fare is not kept']);
  });

  it('shows each line with how it was worked out, what moves it, and the total', () => {
    show(BudgetSection);
    const table = screen.getByRole('table', { name: 'What the trip comes to' });
    const flights = within(table).getByRole('row', { name: /^Flights/ });
    expect(flights.textContent).toContain('2 people, round trip. Reported.');
    expect(flights.textContent).toContain('Changes with the month.');
    expect(flights.textContent).toContain('$1,360 to $1,640');
    expect(within(table).getByRole('row', { name: /^Lisbon to Porto/ }).textContent).toContain('Same on any date.');
    const total = within(table).getByRole('row', { name: /^So far/ });
    expect(total.textContent).toContain('$2,062 to $2,660');
    expect(total.textContent).toContain('$1,031 to $1,330 each');
    expect(table.textContent).toContain('Not counted yet: Food and travel insurance.');
  });

  it('moves with the nights and says so', () => {
    show(BudgetSection, undefined, { start: '2027-05-10', nights: 9 });
    const rooms = screen.getByRole('row', { name: /^Rooms/ });
    expect(rooms.textContent).toContain('$1,013 to $1,467');
    expect(rooms.textContent).toContain('Worked out again for 9 nights.');
  });

  it('says when a figure could not be moved to the month', () => {
    show(BudgetSection, (b) => {
      b.monthPrices = b.monthPrices.filter((p) => p.month !== '2027-05');
    });
    expect(screen.getByRole('row', { name: /^Flights/ }).textContent).toContain('No price was found for May. This figure is from another month.');
  });

  it('sets the total against what they want to spend, in words and without colour', () => {
    expect(limitWords(budgetOf())).toBe('$2,062 to $2,660 is within the $3,600 you want to spend, with at least $940 left for what is not counted yet.');
    const at = (amount: number) => limitWords(budgetOf((b) => {
      b.brief.budget = { amount, currency: 'USD', per: 'group' };
      b.budget!.missing = [];
    }));
    expect(at(2500)).toBe('The low end of $2,062 to $2,660 fits the $2,500 you want to spend. The high end is $160 over it.');
    const short = budgetOf((b) => { b.budget!.missing = ['Flight home: no fare was found']; });
    expect(limitWords(short)).toBe('$2,062 to $2,660 is not the whole trip yet, so nobody can say if it fits the $3,600 you want to spend. Still to come: flight home.');
    expect(at(2000)).toBe('$2,062 to $2,660 is over the $2,000 you want to spend, by at least $62.');
    const { container } = show(BudgetSection, (b) => {
      b.brief.budget = { amount: 1000, currency: 'USD', per: 'group' };
    });
    expect(container.innerHTML).not.toMatch(/--ds-(hue|danger|success|warning|info|accent)/);
  });

  it('needs no limit, and says when there is nothing to add up', () => {
    show(BudgetSection, (b) => {
      b.brief.budget = undefined;
    });
    expect(screen.getByText('For 2 people, 6 nights.')).toBeInTheDocument();
    cleanup();
    show(BudgetSection, (b) => {
      b.budget = null;
      b.status = b.status.map((s) => (s.key === 'money' ? { ...s, note: undefined } : s));
    });
    expect(screen.getByText('There are not enough prices yet to add up a budget.')).toBeInTheDocument();
  });
});
