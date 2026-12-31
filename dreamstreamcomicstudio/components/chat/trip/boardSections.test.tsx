import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData, TripWhen } from '../../../shared/trip/types';
import { tripView } from '../../../shared/trip/when';
import { ClockSection } from './ClockSection';
import { NO_EDITS, type TripEdits, type TripSectionProps } from './contract';
import { DatesSection } from './DatesSection';
import { DaySection } from './DaySection';
import { formatDay } from './format';
import { gapsAtEnd, gapsInList } from './listModel';
import { coverOf, photosOf, PhotoSection } from './PhotoSection';
import { PhraseSection } from './PhraseSection';

// A whole board is a lot of page for jsdom on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const MAY = { start: '2027-05-10', nights: 6 };
const make = (change?: (b: TripBoardData) => void): TripBoardData => {
  const b = sampleTripBoard();
  change?.(b);
  return b;
};
const props = (board = make(), when: TripWhen = MAY, over: Partial<TripSectionProps> = {}): TripSectionProps => ({ board, view: tripView(board, when), edits: NO_EDITS, mode: 'page', ...over });
const edits = (over: Partial<TripEdits> = {}): TripEdits => ({ ...NO_EDITS, pick: vi.fn(), hide: vi.fn(), note: vi.fn(), ...over });
const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ');

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('On your dates', () => {
  it('names a holiday, its day, what it does and where it was read', () => {
    render(<DatesSection {...props(make(), { start: '2027-04-23', nights: 6 })} />);
    const row = screen.getByRole('link', { name: 'Freedom Day' }).closest('li');
    expect(text(row)).toContain('Many shops and museums close.');
    expect(within(row!).getByRole('link')).toHaveAttribute('href', 'https://date.nager.at/');
  });

  it('says a quiet stretch in words, and how busy the month is', () => {
    render(<DatesSection {...props()} />);
    expect(screen.getByText(/No public holiday or event we know of falls on/)).toBeInTheDocument();
    expect(screen.getByText(/May is neither quiet nor busy/)).toBeInTheDocument();
  });

  it('writes the name of a short event beside its mark, where there is room for words', () => {
    const board = make((b) => { b.events = [{ ...b.events[0], key: 'eve', name: "New Year's Eve in the old town", from: '2027-05-12', to: '2027-05-12', yearly: false, placeKey: undefined }, { ...b.events[0], key: 'long', name: 'A long festival', from: '2027-05-10', to: '2027-05-20', yearly: false, placeKey: undefined }]; });
    const { container } = render(<DatesSection {...props(board, { start: '2027-05-10', nights: 14 })} />);
    const row = (key: string) => container.querySelector(`[data-event="${key}"]`)!;
    // Day 3 of 15: one narrow column for the mark, and the words in the twelve after it.
    expect((row('eve').children[0] as HTMLElement).style.gridColumn).toBe('3 / 4');
    expect(row('eve').children[0].textContent).toBe('');
    expect((row('eve').children[1] as HTMLElement).style.gridColumn).toBe('4 / 16');
    expect(row('eve').children[1].textContent).toBe("New Year's Eve in the old town");
    // A bar with room carries its own name.
    expect(row('long').children).toHaveLength(1);
    expect(row('long').children[0].textContent).toBe('A long festival');
  });

  it('shows no empty heading while only the crowds are known', () => {
    const { container } = render(<DatesSection {...props(make((b) => { b.events = []; b.sights.forEach((x) => delete x.hours); b.food.forEach((x) => delete x.hours); }), { start: '2027-04-23', nights: 6 })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('names what is closed on a day they are in its town, and only then', () => {
    const board = make((b) => {
      b.events = [];
      b.food.forEach((x) => delete x.hours);
      b.sights.forEach((x) => delete x.hours);
      b.sights[0].hours = 'Tu-Su 10:00-18:00';
    });
    // Friday 23 April to Tuesday 27 April are the four nights in the first town: the Monday is among them.
    const { rerender } = render(<DatesSection {...props(board, { start: '2027-04-23', nights: 6 })} />);
    const row = screen.getByText('Closed:').closest('li');
    expect(text(row)).toContain(formatDay('2027-04-26', 'weekday'));
    expect(text(row)).toContain(board.sights[0].name);
    // From Tuesday to Friday no Monday falls in it.
    rerender(<DatesSection {...props(board, { start: '2027-04-27', nights: 4 })} />);
    expect(screen.queryByText('Closed:')).toBeNull();
  });
});

describe('Time there', () => {
  const at = (iso: string) => vi.useFakeTimers({ now: Date.parse(iso), toFake: ['Date', 'setTimeout', 'clearTimeout'] });

  it('tells both clocks now, the difference on the dates of the trip, and the days to go', () => {
    at('2027-01-10T18:30:00Z');
    render(<ClockSection {...props()} />);
    expect(screen.getByText('12:30 PM')).toBeInTheDocument();
    expect(screen.getByText('6:30 PM')).toBeInTheDocument();
    expect(screen.getByText('6 hours ahead of Chicago on your dates')).toBeInTheDocument();
    expect(text(screen.getByText('Until you leave Chicago').parentElement)).toContain('120 days');
  });

  it('names the day the difference changes, because clocks do not move together', () => {
    at('2027-01-10T18:30:00Z');
    // The United States is on summer time from 14 March, Portugal from 28 March.
    render(<ClockSection {...props(make(), { start: '2027-03-25', nights: 6 })} />);
    expect(screen.getByText('5 hours ahead of Chicago, then 6 hours ahead from Mar 28, when the clocks change')).toBeInTheDocument();
  });

  it('stands aside when no stop has a time zone we know', () => {
    const { container } = render(<ClockSection {...props(make((b) => b.brief.stops.forEach((s) => { delete s.tz; })))} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says so when the dates have passed', () => {
    at('2027-06-01T12:00:00Z');
    render(<ClockSection {...props()} />);
    expect(screen.getByText('These dates have passed')).toBeInTheDocument();
  });
});

describe('What to say', () => {
  it('is in the language of the place for a screen reader, with what it means and who translated it', () => {
    render(<PhraseSection {...props()} />);
    expect(screen.getByText(/^Sou vegetariano/)).toHaveAttribute('lang', 'pt-PT');
    expect(screen.getByText('I am vegetarian and do not eat eggs. Dairy is fine.')).toBeInTheDocument();
    expect(screen.getByText(/Translated by a machine/)).toBeInTheDocument();
  });

  it('fills the screen to hold out to a waiter, and copies', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    render(<PhraseSection {...props()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith('Sou vegetariano e não como ovos. Posso comer laticínios.');
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    vi.unstubAllGlobals();
    fireEvent.click(screen.getByRole('button', { name: 'Show it full screen' }));
    const dialog = screen.getByRole('dialog', { name: 'Your diet in Portuguese' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('What to say, where copying is not allowed', () => {
  it('says so on the page and what to do instead', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('not allowed'));
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    render(<PhraseSection {...props()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText(/^This browser did not allow copying\. Select the words and copy them/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

describe('What it looks like', () => {
  const photo = (n: number, over: Partial<TripBoardData['photos'][number]> = {}) => ({ url: `https://upload.wikimedia.org/p${n}.jpg`, alt: `Picture ${n}`, credit: `Person ${n}, CC BY 4.0`, pageUrl: `https://commons.wikimedia.org/${n}`, ...over });

  it('shows no picture without the name of who took it, and none twice', () => {
    const b = make((x) => { x.photos = [photo(1), photo(2, { credit: ' ' }), photo(1), photo(3, { url: 'javascript:alert(1)' })]; });
    expect(photosOf(b).map((p) => p.alt)).toEqual(['Picture 1']);
    expect(coverOf(b)?.alt).toBe('Picture 1');
    expect(coverOf(make())).toBeNull();
  });

  it('opens a picture large with its credit, and one that does not load leaves the row', async () => {
    render(<PhotoSection {...props(make((x) => { x.photos = [photo(1), photo(2)]; }))} />);
    expect(screen.getByRole('link', { name: 'Person 1, CC BY 4.0' })).toHaveAttribute('rel', 'noopener noreferrer');
    fireEvent.error(screen.getByRole('button', { name: 'Open picture 2 of 2: Picture 2' }));
    expect(screen.queryByText('Picture 2')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open picture 1 of 1: Picture 1' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Person 1, CC BY 4.0');
  });
});

describe('what the card for the waiter leaves out', () => {
  const left = { key: 'phrase-left', section: 'food' as const, placeKey: 'lisbon', text: 'The card for the waiter does not say "no dragon fruit". Tell the kitchen yourself.', links: [] };
  it('stands under the card, where the person who holds it out reads it, and not a second time with the kitchens', () => {
    const board = make((b) => { b.gaps = [left]; });
    render(<PhraseSection {...props(board)} />);
    expect(screen.getByRole('region', { name: 'What to say in Portuguese' })).toHaveTextContent('does not say "no dragon fruit"');
    expect(gapsInList(board, 'food', ['lisbon'])).toEqual([]);
    expect(gapsAtEnd(board)).toEqual([]);
  });
  it('stands with the kitchens when there is no card', () => {
    const board = make((b) => { b.gaps = [left]; delete b.phrase; });
    expect(gapsInList(board, 'food', ['lisbon'])).toHaveLength(1);
  });
});

describe('the phrase full screen', () => {
  it('gives the keyboard back to the button that opened it', async () => {
    render(<PhraseSection {...props()} />);
    const opener = screen.getByRole('button', { name: 'Show it full screen' });
    opener.focus();
    fireEvent.click(opener);
    const big = await screen.findByRole('dialog', { name: 'Your diet in Portuguese' });
    fireEvent.keyDown(big, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(opener);
  });
});

describe('Day by day', () => {
  it('writes every day with its date, and says which stop is shut on it', () => {
    render(<DaySection {...props(make(), { start: '2027-05-09', nights: 6 })} />);
    expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Day 1, Sun, May 9', 'Day 2, Mon, May 10', 'Day 3, Tue, May 11', 'Day 4, Wed, May 12', 'Day 5, Thu, May 13', 'Day 6, Fri, May 14', 'Day 7, Sat, May 15']);
    expect(screen.getByText(/One stop is closed on the day it falls on/)).toBeInTheDocument();
    expect(text(screen.getByRole('article', { name: /Day 2/ }))).toContain('Closed on Mon, May 10');
  });

  it('says nothing of a diet to a person who has none', () => {
    const none = (b: TripBoardData) => { b.brief.diet = []; delete b.brief.dietNote; b.food.forEach((f) => { f.match = 'all'; delete f.matchWhy; }); };
    const { container, unmount } = render(<DaySection {...props(make(none))} />);
    expect(text(container)).not.toMatch(/diet/i);
    unmount();
    render(<DaySection {...props()} />);
    expect(text(document.body)).toMatch(/fits? your diet/);
  });

  it('does not say the way and its time twice', () => {
    const board = make((b) => { const leg = b.legs.find((l) => l.key === b.days[0].items[0].ref)!; b.days[0].items[0].note = `${leg.options[1].name}, 9 h 5 min. It leaves before the morning of this day.`; });
    const { container } = render(<DaySection {...props(board)} />);
    const first = container.querySelector('[data-trip-stop]')!;
    expect(text(first)).toContain('It leaves before the morning of this day.');
    expect(text(first).split(board.legs.find((l) => l.key === board.days[0].items[0].ref)!.options[1].name)).toHaveLength(2);
  });

  it('gives a flight the fare of the month on the slider, as the list of ways does', () => {
    const first = () => text(screen.getByRole('article', { name: /^Day 1,/ }));
    const byMonth = () => make((b) => {
      const { departs: _d, arrives: _a, flights: _f, ...one } = b.legs[0].options[0];
      b.legs[0].options = [{ ...one, price: { low: 680, high: 1100, currency: 'USD', per: 'person', basis: 'reported', covers: 'round trip, economy', src: ['s-fares'] } }];
    });
    const { rerender } = render(<DaySection {...props(byMonth())} />);
    expect(first()).toContain('In May $680 to $820 per person, reported');
    rerender(<DaySection {...props(byMonth(), { start: '2027-07-05', nights: 6 })} />);
    expect(first()).toContain('In July $960 to $1,100 per person, reported');
  });

  it('tells a festival once, on the first day it touches, with its last day', () => {
    render(<DaySection {...props(make(), { start: '2027-06-10', nights: 6 }, { mode: 'card' })} />);
    expect(screen.getAllByText(/Festas de Lisboa/)).toHaveLength(1);
    expect(screen.getByText(/Festas de Lisboa, until Jun 30/)).toBeInTheDocument();
  });

  it('opens one day at a time in an answer, and lights the item the map is on', () => {
    const { rerender } = render(<DaySection {...props(make(), MAY, { mode: 'card' })} />);
    const day = screen.getByRole('button', { name: /Belém and the river/ });
    expect(screen.queryByText('Lunch in Chiado')).not.toBeInTheDocument();
    fireEvent.click(day);
    expect(day).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('18 min by car, 7.4 km')).toBeInTheDocument();
    const onFocusItem = vi.fn();
    rerender(<DaySection {...props(make(), MAY, { mode: 'card', focused: 'food-1', onFocusItem })} />);
    fireEvent.mouseEnter(screen.getByText('Belém Tower').closest('li')!);
    expect(onFocusItem).toHaveBeenLastCalledWith('sight-1');
  });

  it('sends a whole sentence to the chat, and says what became of it', async () => {
    const heard = vi.fn((e: Event) => e.preventDefault());
    window.addEventListener('dreamstream:send', heard);
    render(<DaySection {...props(make((b) => { b.days = b.days.filter((d) => d.n !== 4 && d.n !== 5); }))} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change day 2' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Slow it down' }));
    expect((heard.mock.calls[0][0] as CustomEvent<{ text: string }>).detail.text).toMatch(/^Change day 2 of my trip "Lisbon and Porto", Tue, May 11 in Lisbon: slow it down/);
    fireEvent.click(screen.getAllByRole('button', { name: 'Ask for a plan' })[0]);
    expect((heard.mock.calls[1][0] as CustomEvent<{ text: string }>).detail.text).toMatch(/^Plan days 4 to 5/);
    window.removeEventListener('dreamstream:send', heard);
  });

  it('asks for nothing while the plan is still being written', () => {
    render(<DaySection {...props(make((b) => { b.status = b.status.map((s) => (s.key === 'days' ? { ...s, state: 'working' } : s)); }))} />);
    expect(screen.queryByRole('button', { name: /Ask for|Change day/ })).not.toBeInTheDocument();
  });

  it('brings back what was put away', () => {
    const e = edits({ hidden: new Set(['food-1']) });
    render(<DaySection {...props(make(), MAY, { edits: e })} />);
    expect(screen.queryByText('Lunch in Chiado')).not.toBeInTheDocument();
    // The kitchen is on two days of the plan, and each of them says so.
    const away = screen.getAllByRole('button', { name: /put away/i });
    expect(away).toHaveLength(2);
    fireEvent.click(away[0]);
    fireEvent.click(screen.getAllByRole('button', { name: /(Bring|Put) back/i })[0]);
    expect(e.hide).toHaveBeenCalledWith('food-1');
  });
});
