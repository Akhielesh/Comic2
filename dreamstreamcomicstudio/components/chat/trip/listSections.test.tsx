import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData } from '../../../shared/trip/types';
import { addDays, tripView } from '../../../shared/trip/when';
import { NO_EDITS, type TripEdits, type TripSectionProps } from './contract';
import { FoodSection, matchWords } from './FoodSection';
import { formatDay, formatMoney, formatRange, formatSpan } from './format';
import { GapsSection } from './GapsSection';
import { LegSection } from './LegSection';
import { NewsSection } from './NewsSection';
import { NotesSection } from './NotesSection';
import { SightSection } from './SightSection';
import { StaySection } from './StaySection';
import { TripDigest } from './TripDigest';

const MAY = { start: '2027-05-10', nights: 6 };
const make = (change?: (b: TripBoardData) => void): TripBoardData => {
  const b = sampleTripBoard();
  change?.(b);
  return b;
};
const props = (board: TripBoardData, over: Partial<TripSectionProps> = {}): TripSectionProps => ({ board, view: tripView(board, MAY), edits: NO_EDITS, mode: 'page', ...over });
const edits = (over: Partial<TripEdits> = {}): TripEdits => ({ ...NO_EDITS, pick: vi.fn(), hide: vi.fn(), note: vi.fn(), ...over });
const item = (name: string | RegExp): HTMLElement => screen.getByRole('heading', { name }).closest('li')!;
const names = (): string[] => screen.getAllByRole('heading', { level: 4 }).filter((h) => h.closest('li')).map((h) => h.textContent!);
const words = (el: HTMLElement): string => el.textContent!.replace(/\s+/g, ' ');
const press = (name: string | RegExp): void => void fireEvent.click(screen.getByRole('button', { name }));
const openMenu = (name: string): void => {
  const more = screen.getByRole('button', { name: `More for ${name}` });
  more.focus();
  fireEvent.keyDown(more, { key: 'Enter' });
};

/** A second and third stay in Lisbon, one more in Porto. */
const moreStays = (b: TripBoardData): void => {
  const s = b.stays[0];
  b.stays.push(
    { ...s, key: 'stay-2', name: 'Cheap rooms', price: { ...s.price!, low: 60, high: 70 }, rating: { ...s.rating!, value: 7 }, fits: [] },
    { ...s, key: 'stay-3', name: 'Best rooms', price: undefined, rating: { ...s.rating!, value: 9.4 }, fits: [] },
    { ...s, key: 'stay-4', name: 'Porto rooms', placeKey: 'porto', price: { ...s.price!, low: 90, high: undefined }, rating: undefined, fits: undefined, pros: [], cons: [] },
    { ...s, key: 'stay-5', name: 'Porto flat', placeKey: 'porto', price: undefined, rating: undefined, fits: undefined, pros: [], cons: [] }
  );
};

afterEach(() => vi.restoreAllMocks());

describe('Where to stay', () => {
  it('says which town the room prices of a month are for', () => {
    render(<StaySection {...props(make((b) => {
      b.monthPrices.push({ month: '2027-05', what: 'stay', placeKey: 'lisbon', low: 90, high: 140, currency: 'EUR', per: 'night', basis: 'reported', src: ['s-fares'] });
    }))} />);
    expect(screen.getByText(/^Rooms in Lisbon in May: /)).toBeInTheDocument();
  });

  it('says from which day to book a bed when they land in the middle of the night', () => {
    const lands = addDays(MAY.start, 1);
    const board = make((b) => b.legs[0].options.forEach((o) => { if (o.arrives) Object.assign(o, { departs: `${MAY.start}T18:00`, arrives: `${lands}T01:20` }); }));
    render(<StaySection {...props(board)} />);
    expect(screen.getByText(`You land at 1:20 AM on ${formatDay(lands, 'weekday')}. To have a bed when you arrive, book from ${formatDay(MAY.start, 'weekday')}: that night is counted here.`)).toBeInTheDocument();
  });

  it('leads with why it suits the person, then the price with how it is known and what the nights come to', () => {
    render(<StaySection {...props(make())} />);
    const li = item('Sample guesthouse in Alfama');
    const text = words(li);
    expect(li.id).toBe('trip-item-stay-1');
    expect(text.indexOf('Breakfast can be made without eggs')).toBeLessThan(text.indexOf('a night'));
    expect(text).toContain(`${formatRange({ low: 110, high: 160, currency: 'EUR' })} a night`);
    expect(text).toContain('Reported, double room');
    // The first of the six nights is spent in the air, and three of the others are in Lisbon.
    expect(text).toContain(`${formatRange({ low: 330, high: 480, currency: 'EUR' })} for 3 nights`);
    expect(text).toContain('8.7 of 10412 reviews on Sample reviews');
    expect(within(li).getByText('Guests dislike').parentElement).toHaveTextContent('Steep walk up, no lift');
  });

  it('the sum beside a hotel is for all the rooms the budget counts', () => {
    const board = make((b) => { b.brief.adults = 2; b.brief.children = 3; });
    render(<StaySection {...props(board)} />);
    expect(words(item('Sample guesthouse in Alfama'))).toContain(`${formatRange({ low: 660, high: 960, currency: 'EUR' })} for 3 nights in 2 rooms`);
  });

  it('does not put the words of the map into the mouth of a guest', () => {
    const door = { text: 'The map marks it as open to wheelchairs', src: ['s-osm'] };
    const board = make((b) => { b.stays[0].pros = [door, ...b.stays[0].pros]; b.food[0].pros = [door]; b.food[0].cons = []; });
    const { unmount } = render(<StaySection {...props(board)} />);
    const said = within(item(board.stays[0].name)).getByRole('heading', { name: 'Guests like' }).parentElement!;
    expect(words(said)).not.toContain('The map marks it');
    expect(words(item(board.stays[0].name))).toContain('The map marks it as open to wheelchairs');
    unmount();
    render(<FoodSection {...props(board)} />);
    expect(words(item(board.food[0].name))).toContain('The map marks it as open to wheelchairs');
    expect(within(item(board.food[0].name)).queryByRole('heading', { name: 'People like' })).toBeNull();
  });

  it('opens each link on the nights of that stop', () => {
    render(<StaySection {...props(make(moreStays))} />);
    const link = within(item('Porto rooms')).getByRole('link', { name: /Prices for/ });
    expect(link).toHaveTextContent(`Prices for ${formatSpan('2027-05-14', '2027-05-16')}`);
    expect(link).toHaveAttribute('href', expect.stringContaining('checkin=2027-05-14&checkout=2027-05-16'));
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('says what is not known', () => {
    render(<StaySection {...props(make(moreStays))} />);
    expect(item('Porto flat')).toHaveTextContent('Not found. The link opens on your dates');
    expect(item('Porto flat')).toHaveTextContent('No guest reviews were found.');
  });

  it('does not say that no review was found beside the number of reviews', () => {
    const b = make(moreStays);
    for (const s of b.stays) {
      s.pros = [];
      s.cons = [];
      s.rating = { value: 8.4, outOf: 10, count: 640, platform: 'LiteAPI', src: s.src };
    }
    const { container } = render(<StaySection {...props(b)} />);
    expect(container.textContent).toContain('640 reviews on LiteAPI');
    expect(container.textContent).not.toMatch(/No (?:rating or )?guest reviews? w/);
    expect(container.textContent).toContain('No sentence from a guest was found');
  });

  it('sorts inside each stop and filters by stop', () => {
    render(<StaySection {...props(make(moreStays))} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Rating' }));
    expect(names().slice(0, 3)).toEqual(['Best rooms', 'Sample guesthouse in Alfama', 'Cheap rooms']);
    fireEvent.click(screen.getByRole('radio', { name: 'Price' }));
    expect(names().slice(0, 3)).toEqual(['Cheap rooms', 'Sample guesthouse in Alfama', 'Best rooms']);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: /Show stays in/ })).getByRole('radio', { name: /Porto/ }));
    expect(names()).toEqual(['Porto rooms', 'Porto flat']);
  });

  it('has no sort, filter or comparison for one place', () => {
    render(<StaySection {...props(make())} />);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Compare' })).toBeNull();
  });

  it('puts up to three side by side, a fourth taking the place of the first', () => {
    render(<StaySection {...props(make(moreStays), { edits: edits({ picked: new Set(['stay-2']) }) })} />);
    press('Compare');
    const heads = () => within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads()).toEqual(['Cheap rooms', 'Sample guesthouse in Alfama', 'Best rooms']);
    press('Porto rooms');
    expect(heads()).toEqual(['Sample guesthouse in Alfama', 'Best rooms', 'Porto rooms']);
    press('Best rooms');
    expect(heads()).toEqual(['Sample guesthouse in Alfama', 'Porto rooms']);
    expect(screen.getByText('The lowest of these').closest('td')).toHaveTextContent(formatMoney(90, 'EUR'));
    press('Back to the list');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('never says "lowest" when one of them has no price', () => {
    render(<StaySection {...props(make(moreStays))} />);
    press('Compare');
    expect(screen.queryByText('The lowest of these')).toBeNull();
    expect(screen.getByText('The highest of these').closest('td')).toHaveTextContent('9.4');
  });

  it('shows a few in a chat card and all on request', () => {
    render(<StaySection {...props(make(moreStays), { mode: 'card' })} />);
    expect(names()).toHaveLength(3);
    press('Show 2 more');
    expect(names()).toHaveLength(5);
  });

  it('shows the photo with its credit, and closes the space when it does not load', () => {
    const b = make((x) => (x.stays[0].image = { url: 'https://upload.wikimedia.org/a.jpg', alt: 'The terrace', credit: 'Photo: J. Costa, CC BY-SA 4.0', pageUrl: 'https://commons.wikimedia.org/' }));
    render(<StaySection {...props(b)} />);
    expect(screen.getByRole('link', { name: 'Photo: J. Costa, CC BY-SA 4.0' })).toHaveAttribute('href', 'https://commons.wikimedia.org/');
    fireEvent.error(document.querySelector('figure img')!);
    expect(document.querySelector('figure')).toBeNull();
  });

  it('gives the reason and the dated links when nothing was found', () => {
    const b = make((x) => {
      x.stays = [];
      x.gaps = [{ key: 'g', section: 'stays', text: 'None', links: [{ label: 'Rooms free', provider: 'Booking.com', template: 'https://www.booking.com/?checkin={depart}&checkout={return}' }] }];
    });
    render(<StaySection {...props(b)} />);
    expect(screen.getByRole('link', { name: /Rooms free for/ })).toBeInTheDocument();
  });
});

describe('the marks a person makes', () => {
  it('picks, and shows a pick by more than colour', () => {
    const e = edits();
    const { rerender } = render(<StaySection {...props(make(), { edits: e })} />);
    press('Pick: Sample guesthouse in Alfama');
    expect(e.pick).toHaveBeenCalledWith('stay-1');
    rerender(<StaySection {...props(make(), { edits: edits({ picked: new Set(['stay-1']) }) })} />);
    expect(screen.getByRole('button', { name: 'Picked: Sample guesthouse in Alfama' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('puts one away from the menu and brings it back', async () => {
    const e = edits();
    const { rerender } = render(<StaySection {...props(make(moreStays), { edits: e })} />);
    openMenu('Cheap rooms');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Put away' }));
    expect(e.hide).toHaveBeenCalledWith('stay-2');
    const away = edits({ hidden: new Set(['stay-2']) });
    rerender(<StaySection {...props(make(moreStays), { edits: away })} />);
    expect(names()).not.toContain('Cheap rooms');
    press('1 put away. Show');
    press('Bring back Cheap rooms');
    expect(away.hide).toHaveBeenCalledWith('stay-2');
  });

  it('writes a note from the menu', async () => {
    const e = edits();
    render(<StaySection {...props(make(), { edits: e })} />);
    openMenu('Sample guesthouse in Alfama');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add a note' }));
    const field = await screen.findByRole('textbox', { name: 'Your note on Sample guesthouse in Alfama' });
    fireEvent.change(field, { target: { value: ' Garden side ' } });
    press('Save');
    expect(e.note).toHaveBeenCalledWith('stay-1', 'Garden side');
  });

  it('shows notes but no buttons on a board that cannot be changed', () => {
    render(<StaySection {...props(make(), { edits: { ...NO_EDITS, notes: { 'stay-1': 'Ask for the garden side' } } })} />);
    expect(screen.getByText('Ask for the garden side')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Pick/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^More for/ })).toBeNull();
  });

  it('shares what is looked at with the map', () => {
    const onFocusItem = vi.fn();
    const { rerender } = render(<StaySection {...props(make(), { onFocusItem })} />);
    fireEvent.mouseEnter(item('Sample guesthouse in Alfama'));
    expect(onFocusItem).toHaveBeenLastCalledWith('stay-1');
    fireEvent.mouseLeave(item('Sample guesthouse in Alfama'));
    expect(onFocusItem).toHaveBeenLastCalledWith(null);
    rerender(<StaySection {...props(make(), { onFocusItem, focused: 'stay-1' })} />);
    expect(item('Sample guesthouse in Alfama')).toHaveAttribute('data-focused');
  });
});

describe('Where to eat', () => {
  it('is grouped by how sure the kitchen is, surest first, whatever the sort', () => {
    const b = make((x) => {
      const f = x.food[0];
      x.food.push({ ...f, key: 'food-3', name: 'Marked place', match: 'marked', matchWhy: 'The menu marks dishes', rating: { value: 5, outOf: 5, platform: 'P', src: [] } }, { ...f, key: 'food-4', name: 'Said place', match: 'said', matchWhy: 'A review says so', rating: { value: 4, outOf: 5, platform: 'P', src: [] } });
      x.food.reverse();
    });
    render(<FoodSection {...props(b)} />);
    const heads = () => screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    const order = ['The whole kitchen fits', 'Sample vegetarian kitchen', 'Marks the dishes that fit', 'Marked place', 'People say it can feed you', 'Said place', 'Ask first', 'Sample tavern'];
    expect(heads()).toEqual(order);
    fireEvent.click(screen.getByRole('radio', { name: 'Rating' }));
    expect(heads()).toEqual(order);
    expect(screen.getByText(/1 kitchen fits entirely, 1 marks the dishes that fit, reviews say 1 can, ask 1 first\./)).toBeInTheDocument();
  });

  it('starts the words about their diet as a sentence', () => {
    render(<FoodSection {...props(make((b) => { b.brief.diet = []; b.brief.dietNote = 'our son has a severe nut allergy'; }))} />);
    expect(screen.getByText('Our son has a severe nut allergy.')).toBeInTheDocument();
  });

  it('says only the diet when every kitchen is put away', () => {
    const { container } = render(<FoodSection {...props(make(), { edits: edits({ hidden: new Set(sampleTripBoard().food.map((f) => f.key)) }) })} />);
    expect(container.textContent).toMatch(/Vegetarian, no eggs\. Dairy is fine\.(?!\s*\.)/);
  });

  it('says why in plain words, not in the code of the map', () => {
    render(<FoodSection {...props(make())} />);
    expect(item('Sample vegetarian kitchen')).toHaveTextContent('OpenStreetMap lists it as vegetarian only');
    expect(matchWords('OpenStreetMap: diet:gluten_free=limited')).toBe('OpenStreetMap lists a few gluten free dishes');
    expect(matchWords('The menu says so')).toBe('The menu says so');
  });

  it('reads the hours for the days at that stop, and shows the words when it cannot', () => {
    const b = make((x) => (x.food[1].hours = 'by appointment'));
    render(<FoodSection {...props(b, { view: tripView(b, { start: '2027-05-09', nights: 6 }) })} />);
    expect(item('Sample vegetarian kitchen')).toHaveTextContent(`Closed ${formatDay('2027-05-10', 'weekday')}`);
    expect(item('Sample tavern')).toHaveTextContent('Hours as published: by appointment');
  });

  it('gives directions once', () => {
    render(<FoodSection {...props(make())} />);
    expect(within(item('Sample vegetarian kitchen')).getAllByRole('link', { name: /Directions/ })).toHaveLength(1);
    expect(within(item('Sample tavern')).getByRole('link', { name: /Directions/ })).toHaveAttribute('href', expect.stringContaining('41.142'));
  });
});

describe('What to see', () => {
  it('ties booking to the day of the visit, only when the source gives a time', () => {
    const b = make((x) => (x.sights[0].bookAhead = { text: 'Book at least 3 weeks in advance', src: ['s-guide'] }));
    render(<SightSection {...props(b)} />);
    expect(words(item('Belém Tower'))).toContain(`Book by ${formatDay('2027-04-20', 'long')}, for your visit on ${formatDay('2027-05-11')}.`);
  });

  it('calls a sight free where its page does, not one without a price', () => {
    render(<SightSection {...props(make((x) => { const s = x.sights.find((y) => y.name === 'Sintra')!; delete s.price; s.pros = [{ text: 'Free to enter', src: ['s-guide'] }]; }))} />);
    expect(words(item('Sintra'))).toContain('TicketFree');
    expect(words(item('Sintra'))).not.toContain('TicketNot found');
  });

  it('keeps the source words when they give no time', () => {
    render(<SightSection {...props(make())} />);
    expect(item('Belém Tower')).toHaveTextContent('Queues are long by late morning');
    expect(item('Belém Tower')).not.toHaveTextContent(/Book by/);
  });

  it('says when it was asked for, how long it takes and what it costs', () => {
    render(<SightSection {...props(make())} />);
    expect(names()[0]).toBe('Sintra');
    expect(item('Sintra')).toHaveTextContent(/Day trip, you asked for this.*Time needed6 h/);
    expect(words(item('Belém Tower'))).toContain(`${formatMoney(8, 'EUR')} a ticket`);
  });
});

describe('Getting there', () => {
  const row = (name: string) => screen.getByRole('heading', { level: 5, name }).closest('li')!;

  it('names the best way for speed and price and what the difference costs', () => {
    render(<LegSection {...props(make())} />);
    expect(screen.getByText(/Alfa Pendular saves about 30 min over Express coach/)).toBeInTheDocument();
    expect(row('Alfa Pendular')).toHaveTextContent('Fastest, published');
    expect(row('Express coach')).toHaveTextContent(/cheapest/i);
  });

  it('labels an estimate and says when there is no price', () => {
    render(<LegSection {...props(make())} />);
    expect(row('Drive')).toHaveTextContent('3 h 5 min');
    expect(row('Drive')).toHaveTextContent('Estimate');
    expect(row('Drive')).toHaveTextContent('No price found');
  });

  it('moves the fare and the link with the chosen dates', () => {
    const b = make((x) => {
      const { departs: _d, arrives: _a, flights: _f, ...one } = x.legs[0].options[0];
      x.legs[0].options = [{ ...one, name: 'One stop, several airlines', price: { low: 680, high: 1100, currency: 'USD', per: 'person', basis: 'reported', covers: 'round trip, economy', src: ['s-fares'] } }];
    });
    const { rerender } = render(<LegSection {...props(b)} />);
    const flight = () => row('One stop, several airlines');
    expect(flight()).toHaveTextContent(/reported for May, round trip, economy/);
    expect(within(flight()).getByRole('link', { name: /See fares/ })).toHaveTextContent(`See fares for ${formatSpan('2027-05-10', '2027-05-16')}`);
    rerender(<LegSection {...props(b, { view: tripView(b, { start: '2027-07-05', nights: 6 }) })} />);
    expect(flight()).toHaveTextContent(/reported for July/);
    expect(within(flight()).getByRole('link', { name: /See fares/ })).toHaveTextContent(`See fares for ${formatSpan('2027-07-05', '2027-07-11')}`);
  });

  it('says that a fare is not for their dates, with the way to the real one', () => {
    const b = make((x) => { x.legs[2].options[1].cons = [{ text: 'Leaves at 05:15', src: ['s-live'] }]; });
    const { rerender } = render(<LegSection {...props(b, { view: tripView(b, { start: '2027-06-28', nights: 6 }) })} />);
    const out = () => screen.getByRole('group', { name: /Chicago to Lisbon/ });
    expect(out()).not.toHaveTextContent('Not your dates');
    expect(out()).toHaveTextContent('Newark');
    expect(screen.getByRole('group', { name: /Porto to Chicago/ })).toHaveTextContent('Leaves at 5:15 AM');
    rerender(<LegSection {...props(b, { view: tripView(b, { start: '2027-07-05', nights: 6 }) })} />);
    expect(within(out()).getAllByText('Not your dates')).toHaveLength(3);
    expect(out().querySelectorAll('[data-stale]').length).toBeGreaterThan(0);
    expect(within(out()).getAllByRole('link', { name: /See fares/ })[0]).toHaveAttribute('href', expect.stringContaining('2027-07-05'));
    expect(screen.getByRole('group', { name: /Porto to Chicago/ })).toHaveTextContent('In the price of the way out');
  });

  it('says in the price of which ticket a way home is, when one way out is sold with two of them', () => {
    const b = make((x) => {
      const [out, home] = [x.legs[0], x.legs[2]];
      const ticket = (key: string, low: number, src: string) => ({ ...out.options[0], key, name: 'United Airlines', flights: ['UA881'], src: [src], price: { low, currency: 'USD', per: 'person' as const, basis: 'live' as const, covers: 'round trip', when: MAY.start, src: [src] } });
      out.options = [ticket('out', 1100, 's-fares'), ticket('out-late', 1650, 's-live')];
      home.options = [['Early', 's-fares'], ['Late', 's-live']].map(([name, src]) => ({ key: name, mode: 'flight' as const, name, withOut: true as const, pros: [], cons: [], links: [], src: [src] }));
    });
    render(<LegSection {...props(b)} />);
    expect(row('Early')).toHaveTextContent('In the price of United Airlines out, $1,100');
    expect(row('Late')).toHaveTextContent('In the price of United Airlines out, $1,650');
  });

  it('says what flights cost in the month over the flight only, not over the ride to the airport', () => {
    const b = make((x) => {
      x.legs.push({ key: 'ride', kind: 'local', from: 'home', to: 'home', fromName: 'Chicago', toName: "O'Hare", options: [{ key: 'bus', mode: 'bus', name: 'Airport bus', price: { low: 5, currency: 'USD', per: 'person', basis: 'published', when: '2027-06-01', src: ['s-live'] }, pros: [], cons: [], links: [], src: ['s-live'] }] } as TripBoardData['legs'][number]);
    });
    render(<LegSection {...props(b, { view: tripView(b, { start: '2027-07-05', nights: 6 }) })} />);
    expect(screen.getByRole('group', { name: /Chicago to Lisbon/ })).toHaveTextContent('Fares in July start at');
    expect(screen.getByRole('group', { name: /O'Hare/ })).not.toHaveTextContent('Fares in July start at');
  });

  it('marks the way the day plan goes by', () => {
    render(<LegSection {...props(make())} />);
    const plan = (name: RegExp) => within(screen.getByRole('group', { name })).getAllByRole('listitem').filter((li) => /in the day plan/.test(li.textContent!)).map((li) => within(li).getByRole('heading', { level: 5 }).textContent);
    expect(plan(/Chicago to Lisbon/)).toEqual(['TAP Air Portugal, TP218']);
    expect(plan(/Porto to Chicago/)).toEqual([expect.stringContaining('TAP Air Portugal')]);
  });

  it('opens what speaks for and against where a long list folds it away', () => {
    const b = make((x) => x.legs[1].options.push({ key: 'x', mode: 'rideshare', name: 'Shared car', pros: [], cons: [], links: [], src: [] }));
    render(<LegSection {...props(b, { mode: 'card' })} />);
    const more = within(row('Alfa Pendular')).getByRole('button', { name: '1 good, 1 bad' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(row('Alfa Pendular')).toHaveTextContent('Cheapest seats go early');
  });

  it('shares the leg in hand with the map, for the mouse and the keyboard', () => {
    const onFocusItem = vi.fn();
    render(<LegSection {...props(make(), { onFocusItem })} />);
    const leg = screen.getByRole('group', { name: /Lisbon to Porto/ });
    expect(leg.id).toBe('trip-item-leg-lis-opo');
    fireEvent.mouseEnter(leg);
    expect(onFocusItem).toHaveBeenLastCalledWith('leg-lis-opo');
    fireEvent.mouseLeave(leg);
    fireEvent.focus(within(leg).getByRole('link', { name: /Book/ }));
    expect(onFocusItem).toHaveBeenLastCalledWith('leg-lis-opo');
    fireEvent.blur(within(leg).getByRole('link', { name: /Book/ }));
    expect(onFocusItem).toHaveBeenLastCalledWith(null);
  });

  it('sorts every leg by time or price', () => {
    render(<LegSection {...props(make())} />);
    const ways = () => within(screen.getByRole('group', { name: /Lisbon to Porto/ })).getAllByRole('heading', { level: 5 }).map((h) => h.textContent);
    expect(ways()).toEqual(['Alfa Pendular', 'Express coach', 'Drive']);
    fireEvent.click(screen.getByRole('radio', { name: 'Price' }));
    expect(ways()).toEqual(['Express coach', 'Alfa Pendular', 'Drive']);
  });
});

describe('Before you go', () => {
  it('gives the level in the issuer words, with the day it was read and its page', () => {
    render(<NotesSection {...props(make())} />);
    const li = screen.getByText('Level 1: Exercise normal precautions').closest('li')!;
    expect(li).toHaveTextContent(`Read ${formatDay('2026-12-30', 'full')}`);
    expect(within(li).getByRole('link')).toHaveAttribute('href', 'https://travel.state.gov/');
    expect(screen.getByText(/No entry rules were found/)).toBeInTheDocument();
  });

  it('works out the passport date for the chosen dates', () => {
    const b = make((x) => x.notes.push({ key: 'p', topic: 'passport', text: 'Your passport must be valid for six months beyond your stay.', src: ['s-advice'] }));
    render(<NotesSection {...props(b)} />);
    expect(screen.getByText(new RegExp(`For your dates: valid until ${formatDay('2027-11-16', 'full')} or later`))).toBeInTheDocument();
  });
});

describe('a day that has passed', () => {
  // "At least ten days before you travel", read on 30 December for a trip on 5 January.
  const jab = (over: Partial<TripBoardData['notes'][number]> = {}) => make((x) => {
    x.brief.windowFrom = '2026-12-31';
    x.brief.windowTo = '2027-03-31';
    x.notes = [{ key: 'h', topic: 'health', text: 'Get the yellow fever jab at least ten days before you travel.', src: ['s-advice'], lead: { n: 10, unit: 'day' }, ...over }];
  });
  const at = (b: TripBoardData, start: string, onWhen?: TripSectionProps['onWhen']) => render(<NotesSection {...props(b)} view={tripView(b, { start, nights: 6 })} onWhen={onWhen} />);
  beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 11, 30, 12), toFake: ['Date'] }));
  afterEach(() => void vi.useRealTimers());

  it('says so, whom to ask, and moves the trip to the first dates that leave time', () => {
    const onWhen = vi.fn();
    at(jab(), '2027-01-05', onWhen);
    const li = screen.getByText(/yellow fever/).closest('li')!;
    expect(words(li)).toContain('For your dates that day has passed: it was Dec 26, 2026. Ask a doctor or a travel clinic now, or go later.');
    expect(words(li)).not.toContain('For your dates: by');
    fireEvent.click(within(li).getByRole('button', { name: `Move the trip to ${formatSpan('2027-01-09', '2027-01-15')}` }));
    expect(onWhen).toHaveBeenCalledWith({ start: '2027-01-09', nights: 6 });
  });

  it('is the plain date while there is time, today included', () => {
    at(jab(), '2027-01-09');
    expect(screen.getByText(/For your dates: by Dec 30, 2026\./)).toBeInTheDocument();
  });

  it('names no later dates when none fit, and nothing to press where the dates cannot move', () => {
    const late = jab({ topic: 'visa', lead: { n: 6, unit: 'month' } });
    const { unmount } = at(late, '2027-01-05', vi.fn());
    expect(screen.getByText(/that day has passed: it was Jul 9, 2026\. Ask the consulate now\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Move the trip/ })).toBeNull();
    unmount();
    at(jab(), '2027-01-05');
    expect(screen.queryByRole('button', { name: /Move the trip/ })).toBeNull();
  });
});

describe('News and gaps', () => {
  it('lists the news newest first, or says there is none', () => {
    const { rerender } = render(<NewsSection {...props(make())} />);
    expect(screen.getByText('No recent news that changes a trip')).toBeInTheDocument();
    const b = make((x) => (x.news = [
      { key: 'a', title: 'Older', url: 'https://a.example/', site: 'a.example', publishedAt: '2026-11-04' },
      { key: 'b', title: 'Newer', url: 'https://b.example/', site: 'b.example', publishedAt: '2026-12-21', snippet: 'What happened.' }
    ]));
    rerender(<NewsSection {...props(b)} />);
    expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['Newer', 'Older']);
    expect(screen.getByText('What happened.')).toBeInTheDocument();
  });

  it('says what is missing with a link on the right dates', () => {
    const b = make((x) => x.gaps.push({ key: 'g2', section: 'stays', text: 'No rooms were found free in Porto.', links: [{ label: 'Rooms free', provider: 'Booking.com', template: 'https://www.booking.com/?checkin={depart}&checkout={return}' }] }));
    render(<GapsSection {...props(b)} />);
    expect(screen.getByRole('link', { name: /Exact fares for/ })).toHaveTextContent(formatSpan('2027-05-10', '2027-05-16'));
    expect(screen.getByRole('link', { name: /Rooms free for/ })).toHaveTextContent(formatSpan('2027-05-14', '2027-05-16'));
  });

  it('draws nothing when nothing is missing', () => {
    const { container } = render(<GapsSection {...props(make((x) => (x.gaps = [])))} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('while a part is still being looked for', () => {
  it('leaves saying so to the board', () => {
    const b = make((x) => {
      x.stays = [];
      x.food = [];
      x.status = x.status.map((s) => ({ ...s, state: 'working', note: undefined }));
    });
    const { container } = render(<><StaySection {...props(b)} /><FoodSection {...props(b)} /></>);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('the card in the chat, for somebody in a wheelchair', () => {
  const door = (says: string) => ({ text: `The map marks it as ${says} to wheelchairs`, src: ['s-map'] });
  it('says beside each place it names what the map knows of its door', () => {
    const b = make((x) => {
      x.brief.interests = ['step-free access'];
      const [stay, food, sight] = [x.stays[0], x.food[0], x.sights[0]];
      x.stays = [{ ...stay, name: 'River House', image: undefined, cons: [door('only partly open'), ...stay.cons] }];
      x.food = [{ ...food, name: 'Corner Table', image: undefined, cons: [door('not open'), ...food.cons] }];
      x.sights = [{ ...sight, name: 'Old Tower', image: undefined, cons: [door('not open'), ...sight.cons] }];
    });
    const { container } = render(<TripDigest board={b} when={MAY} onWhen={() => {}} edits={NO_EDITS} />);
    const row = (name: string) => words(container.querySelector<HTMLElement>(`[data-trip-row="${name}"]`)!);
    expect(row('stays')).toMatch(/River House, only partly open to wheelchairs on the map/);
    expect(row('food')).toMatch(/Corner Table, not open to wheelchairs on the map/);
    expect(row('sights')).toMatch(/Old Tower, not open to wheelchairs on the map/);
  });
});
