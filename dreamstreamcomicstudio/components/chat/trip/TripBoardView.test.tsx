import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import { emptyTripBoard, TRIP_SECTIONS, type TripBoardData, type TripWhen } from '../../../shared/trip/types';
import { takeChatSeeds } from '../../../services/chatStorage';
import { NO_EDITS } from './contract';
import { BOARD_PARTS, TripBoardView } from './TripBoardView';

// A whole board is a lot of page for jsdom on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const MAY = { start: '2027-05-10', nights: 6 };
const APRIL = { start: '2027-04-23', nights: 6 };

/** Observers that a test can fire: what is in sight decides the slim rail and the index. */
class FakeObserver {
  static all: FakeObserver[] = [];
  targets: Element[] = [];
  constructor(readonly fire: (e: unknown[]) => void, readonly opts?: { root?: Element | null }) { FakeObserver.all.push(this); }
  observe(el: Element) { this.targets.push(el); }
  unobserve() { /* not used */ }
  disconnect() { this.targets = []; }
}
beforeEach(() => {
  FakeObserver.all = [];
  vi.stubGlobal('IntersectionObserver', FakeObserver);
});
afterEach(() => vi.unstubAllGlobals());

const making = (over: Partial<TripBoardData> = {}, ready: readonly string[] = ['climate'], working: readonly string[] = ['flights', 'stays']): TripBoardData => {
  const full = sampleTripBoard();
  const start = emptyTripBoard(full.brief, { tripId: full.tripId, runId: full.runId, asOf: full.asOf });
  return { ...start, sources: full.sources, climate: full.climate, ...over, status: start.status.map((s) => ({ ...s, state: ready.includes(s.key) ? 'ready' : working.includes(s.key) ? 'working' : 'waiting' })) };
};

const Host: React.FC<{ board?: TripBoardData; at?: TripWhen; mode?: 'card' | 'page'; heard?: (w: TripWhen) => void }> = ({ board = sampleTripBoard(), at = MAY, mode = 'page', heard }) => {
  const [when, setWhen] = useState(at);
  return <TripBoardView board={board} when={when} onWhen={(w) => { heard?.(w); setWhen(w); }} edits={NO_EDITS} mode={mode} />;
};
const titles = (): string[] => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent ?? '');
const words = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ');

describe('the board as a page', () => {
  it('opens with the trip, the way, who goes, and how much was really read', () => {
    render(<Host />);
    expect(screen.getByRole('heading', { level: 2, name: 'Lisbon and Porto' })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'The way' })).getAllByRole('listitem').map(words)).toEqual(['Chicago', 'Lisbon 3 nights', 'Porto 2 nights']);
    expect(screen.getByText(/^\d+ facts from \d+ sources\. Checked /)).toBeInTheDocument();
    expect(screen.getByText(/Taken as given: Flying from Chicago\. One room for two\./)).toBeInTheDocument();
  });

  it('keeps the order a person decides in, and says nothing about parts with nothing to say', () => {
    render(<Host at={APRIL} />);
    const order = titles();
    const known = ['Getting there', 'Where to stay', 'Budget', 'Prices by month', 'Day by day', 'Map', 'Where to eat', 'What to say in Portuguese', 'What to see', 'Weather', 'On your dates', 'Time there', 'Before you go', 'In the news', 'What we could not find'];
    expect(order.filter((t) => known.includes(t))).toEqual(known);
    // There are no pictures in the sample, so there is no heading for them either.
    expect(order).not.toContain('More pictures');
    expect(document.querySelector('[data-trip-part="photos"] [data-trip-section]')).toBeNull();
  });

  it('moves everything with the dates', () => {
    render(<Host at={APRIL} />);
    const budget = () => words(document.querySelector('[data-trip-section="budget"]'));
    const before = budget();
    expect(screen.getAllByText('Freedom Day').length).toBeGreaterThan(0);
    fireEvent.change(document.querySelector('[data-trip-slim] input')!, { target: { value: '132' } });
    expect(screen.getAllByText(/July 11 to 17/).length).toBeGreaterThan(0);
    expect(budget()).not.toBe(before);
    expect(document.querySelector('[data-trip-section="dates"]')?.textContent).not.toContain('Freedom Day');
  });

  it('keeps the dates in reach once the slider has scrolled away, and out of the way before', () => {
    render(<Host />);
    const slim = document.querySelector('[data-trip-slim]')!;
    expect(slim).toHaveAttribute('inert');
    const rail = FakeObserver.all.find((o) => o.targets.length === 1 && o.targets[0].contains(document.querySelector('[role="slider"]')) && !o.targets[0].hasAttribute('data-trip-section'))!;
    act(() => rail.fire([{ isIntersecting: false, boundingClientRect: { bottom: -10 }, rootBounds: { top: 0 } }]));
    expect(slim).not.toHaveAttribute('inert');
    expect(words(slim)).toContain('Flights from$680');
    fireEvent.click(within(slim as HTMLElement).getByRole('button', { name: 'A day later' }));
    expect(words(slim)).toContain('May 11 to 17');
    // Below the fold is not "scrolled away".
    act(() => rail.fire([{ isIntersecting: false, boundingClientRect: { bottom: 3000 }, rootBounds: { top: 0 } }]));
    expect(slim).toHaveAttribute('inert');
  });

  it('watches the box the board scrolls in, not the window: on a board the slider is gone before it is at the window\'s edge', () => {
    render(<div data-testid="box" style={{ overflowY: 'auto' }}><div style={{ overflow: 'hidden' }}><Host /></div></div>);
    const rail = FakeObserver.all.find((o) => o.targets.length === 1 && o.targets[0].contains(document.querySelector('[role="slider"]')) && !o.targets[0].hasAttribute('data-trip-section'))!;
    const box = screen.getByTestId('box');
    expect(rail.opts?.root).toBe(box);
    // The list of parts beside the page, and the one in the bar for a narrow and a wide window.
    const parts = FakeObserver.all.filter((o) => o.targets.includes(document.querySelector('[data-trip-section="stays"]')!));
    expect(parts.map((o) => o.opts?.root === box)).toEqual([true, true, true]);
    // A bar above the board: its box starts at 56, and the slider has just left it.
    act(() => rail.fire([{ isIntersecting: false, boundingClientRect: { bottom: 56 }, rootBounds: { top: 56 } }]));
    expect(document.querySelector('[data-trip-slim]')).not.toHaveAttribute('inert');
  });

  it('moves what is in sight with the slider, and what is far away when it rests', () => {
    vi.useFakeTimers();
    try {
      render(<Host board={sampleTripBoard()} at={APRIL} />);
      const part = (name: string) => document.querySelector(`[data-trip-part="${name}"]`)!;
      const sight = (name: string, isIntersecting: boolean) => act(() => FakeObserver.all.filter((o) => o.targets.includes(part(name))).forEach((o) => o.fire([{ target: part(name), isIntersecting }])));
      const move = (value: string) => fireEvent.change(document.querySelector('[data-trip-slim] input')!, { target: { value } });
      sight('stays', false);
      const before = words(part('stays'));
      move('132');
      expect(words(part('legs'))).toContain('Jul 11');
      expect(words(part('stays'))).toBe(before);
      // Scrolled to while the finger is still on the slider: never old dates in sight.
      sight('stays', true);
      expect(words(part('stays'))).toContain('Jul 12 to 15');
      const rest = () => act(() => { vi.advanceTimersByTime(400); });
      rest();
      sight('stays', false);
      move('134');
      expect(words(part('stays'))).toContain('Jul 12 to 15');
      rest();
      expect(words(part('stays'))).toContain('Jul 14 to 17');
    } finally {
      vi.useRealTimers();
    }
  });

  it('lists only the sections that are there, marks the one being read, and takes the keyboard along', () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(<Host />);
    const index = screen.getByRole('navigation', { name: 'On this board', hidden: true });
    const entries = within(index).getAllByRole('button', { hidden: true });
    expect(entries.map((b) => b.querySelector('span')?.textContent)).toEqual(titles().filter((t) => entries.some((b) => b.querySelector('span')?.textContent === t)));
    expect(within(index).queryByText('What it looks like')).not.toBeInTheDocument();
    const stays = document.querySelector('[data-trip-section="stays"]')!;
    fireEvent.click(within(index).getByRole('button', { name: /Where to stay/, hidden: true }));
    expect(document.activeElement).toBe(stays);
    // The index beside the page and the bar at the top each watch the sections.
    const watch = FakeObserver.all.filter((o) => o.targets.includes(stays));
    act(() => watch.forEach((o) => o.fire([{ target: stays, isIntersecting: true }])));
    expect(within(index).getByRole('button', { name: /Where to stay/, hidden: true })).toHaveAttribute('aria-current', 'location');
  });

  it('has the same list of parts in the bar that stays, and goes there with the keyboard', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(<Host />);
    const slim = document.querySelector<HTMLElement>('[data-trip-slim]')!;
    const rail = FakeObserver.all.find((o) => o.targets.length === 1 && o.targets[0].contains(document.querySelector('[role="slider"]')) && !o.targets[0].hasAttribute('data-trip-section'))!;
    act(() => rail.fire([{ isIntersecting: false, boundingClientRect: { bottom: -10 }, rootBounds: { top: 0 } }]));
    // One for a narrow bar and one for a wide one: the page shows one of them.
    fireEvent.click(within(slim).getAllByRole('button', { name: 'Parts of the board' })[0]);
    const list = await screen.findByRole('dialog', { name: 'Parts of the board' });
    const parts = within(list).getAllByRole('button').map((b) => b.querySelector('span')?.textContent);
    expect(parts.slice(0, 3)).toEqual(['Getting there', 'Where to stay', 'Budget']);
    fireEvent.click(within(list).getByRole('button', { name: /^Where to eat/ }));
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector('[data-trip-section="food"]')));
  });

  it('gives a new chat the whole trip on the dates in view, when a part has to be looked at again', () => {
    const b = sampleTripBoard();
    b.status = b.status.map((s) => (s.key === 'food' ? { ...s, state: 'none', cut: true } : s));
    b.food = [];
    const heard: string[] = [];
    const on = (e: Event) => heard.push((e as CustomEvent<{ text: string }>).detail.text);
    window.addEventListener('dreamstream:send', on);
    sessionStorage.clear();
    render(<Host board={b} at={{ start: '2027-05-10', nights: 6 }} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Look again for places to eat' })[0]);
    window.removeEventListener('dreamstream:send', on);
    const [draft] = takeChatSeeds();
    expect(draft).toContain('Look again for places to eat.');
    expect(draft).toContain('from Chicago to Lisbon (4 nights) and Porto (2 nights), May 10, 2027 to May 16, 2027, 2 people, 6 nights. Food: Vegetarian, no eggs.');
    expect(heard).toEqual([draft.split('\n\n')[0]]);
  });

  it('counts what they pick, in the bar as in the budget', () => {
    const Picky: React.FC = () => <TripBoardView board={sampleTripBoard()} when={{ start: '2027-06-28', nights: 6 }} onWhen={() => undefined} edits={{ ...NO_EDITS, picked: new Set(['fly-direct']) }} mode="page" />;
    render(<Picky />);
    // $2,024 for two on the nonstop flight, where the month said $1,780 to $2,060.
    expect(words(document.querySelector('[data-trip-slim]'))).toContain('$2,726');
    expect(words(document.querySelector('[data-trip-section="budget"]'))).toContain('TAP Air Portugal');
  });

  it('compares the dates they keep with the dates they move to', () => {
    render(<Host at={APRIL} />);
    fireEvent.click(screen.getByRole('button', { name: 'Keep to compare' }));
    fireEvent.change(document.querySelector('[data-trip-slim] input')!, { target: { value: '132' } });
    expect(words(document.querySelector('[data-trip-board]'))).toMatch(/Apr(il)? 23 to 29/);
  });

  it('lights the same item in the list, the plan and the map', () => {
    render(<Host />);
    const stop = screen.getByText('Lunch in Chiado').closest('li')!;
    fireEvent.mouseEnter(stop);
    expect(document.querySelector('#trip-item-food-1')).toHaveAttribute('data-focused', 'true');
    fireEvent.mouseLeave(stop);
    expect(document.querySelector('#trip-item-food-1')).not.toHaveAttribute('data-focused', 'true');
  });
});

describe('while the helpers are at work', () => {
  it('says how far they are, and gives every waiting part its line', () => {
    render(<Host board={making()} />);
    expect(screen.getByText(`1 of ${TRIP_SECTIONS.length} parts checked.`).closest('[role="status"]')).toHaveTextContent('Now checking fares and places to stay.');
    const stays = document.querySelector('[data-trip-part="stays"]')!;
    expect(words(stays)).toBe('Where to stayReading what guests say about places to stay in Lisbon and Porto.');
    expect(titles()).toContain('Day by day');
    // What is in already is not a line but the thing itself.
    expect(document.querySelector('[data-trip-part="climate"] [data-trip-section]')).toHaveTextContent(/Usually/);
  });

  it('puts a part in its place when it lands, and leaves the others where they were', () => {
    const { rerender } = render(<Host board={making()} />);
    const order = titles();
    rerender(<Host board={making({ stays: sampleTripBoard().stays }, ['climate', 'stays'], ['flights'])} />);
    expect(screen.getByRole('heading', { name: 'Sample guesthouse in Alfama' })).toBeInTheDocument();
    expect(titles().filter((t) => order.includes(t))).toEqual(order);
  });

  it('names a helper for every part that has to be waited for', () => {
    const board = making({}, [], [...TRIP_SECTIONS]);
    render(<Host board={{ ...board, climate: [] }} />);
    for (const part of BOARD_PARTS.filter((p) => p.from.length)) {
      const block = document.querySelector(`[data-trip-part="${part.name}"]`);
      expect(words(block), part.name).toContain(part.title);
      expect(block?.querySelector('p')?.textContent, part.name).toMatch(/\.$/);
    }
  });
});

describe('the digest in an answer', () => {
  it('leads every part with the first choice, its price, how it is known and where it was read', () => {
    render(<Host mode="card" at={{ start: '2027-06-28', nights: 6 }} />);
    const row = (name: string) => words(document.querySelector(`[data-trip-row="${name}"]`));
    expect(row('legs')).toContain('Chicago to Lisbon: United Airlines, 4:30 PM to 10 AM next day, 11 h 30 min. $890 per person');
    expect(row('legs')).not.toContain('not for your dates');
    expect(row('stays')).toContain('Lisbon: Sample guesthouse in Alfama, Alfama, 8.7 of 10 on Sample reviews. €110 to €160 a night, reported');
    expect(row('food')).toContain('Porto: Sample tavern, Portuguese, ask before you go');
    expect(row('budget')).toContain('so far. At least');
    expect(within(document.querySelector<HTMLElement>('[data-trip-row="legs"]')!).getAllByRole('link')[0]).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });

  it('opens one part at a time in its place, and folds it again', async () => {
    render(<Host mode="card" />);
    fireEvent.click(screen.getByRole('button', { name: 'All 8 ways' }));
    expect(await screen.findByRole('heading', { name: 'Getting there', level: 3 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Both kitchens' }));
    expect(await screen.findByRole('heading', { name: 'Where to eat', level: 3 })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'All 8 ways' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Prices by month' }));
    expect(await screen.findByRole('heading', { name: 'Prices by month', level: 3 })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Both kitchens' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('offers only what is on the board', () => {
    render(<Host mode="card" />);
    const more = within(screen.getByRole('group', { name: 'More about this trip' })).getAllByRole('button').map((b) => b.textContent);
    expect(more).toEqual(['Map', 'Prices by month', 'Holidays and crowds', '6 hours ahead of Chicago', 'What to say in Portuguese', 'Before you go', '1 not found']);
  });

  it('shows what is being checked, and that the dates can move meanwhile', () => {
    render(<Host mode="card" board={making()} />);
    expect(words(document.querySelector('[data-trip-row="stays"]'))).toBe('StayReading what guests say about places to stay in Lisbon and Porto.');
    expect(screen.getByText('You can move the dates while the rest is being checked.')).toBeInTheDocument();
  });
});
