// The departure board: what the glance says for a full, a late, a cancelled and an empty board, the arithmetic of the line
// of minutes, and what somebody can still catch.
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DepartureBoardArtifact, TransitDeparture } from '../../../../apiTypes';
import { harbourBoard } from '../../gallery/roadDemo';
import { DepartureBoardCard } from '../DepartureBoardCard';
import { DensityProvider } from '../kit';
import { canCatch, insteadOf, placeNames, placesOf, spanFor, stepFor, stopFor } from './model';

const NOW = new Date('2026-10-15T12:20:00Z');
const at = (n: number): string => new Date(NOW.getTime() + n * 60_000).toISOString();
const go = (n: number, line: string, o: Partial<TransitDeparture> = {}): TransitDeparture => ({ line, mode: 'train', to: 'Old Mill', planned: at(n), ...o });
const board = (departures: TransitDeparture[], o: Partial<DepartureBoardArtifact> = {}): DepartureBoardArtifact => ({ station: 'Harbour Central', tz: 'Europe/Zurich', departures, source: { name: 'Sample timetable', url: 'https://example.com/', at: at(-1) }, ...o });
const show = (data: DepartureBoardArtifact, density: 'compact' | 'detailed') => render(<DensityProvider value={density}><DepartureBoardCard data={data} /></DensityProvider>).container;

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the arithmetic', () => {
  const list = [go(4, 'S1'), go(9, 'S2', { cancelled: true, to: 'Bangor' }), go(12, 'S3', { to: 'Holyhead', stops: [{ name: 'Bangor', at: at(40) }] })];
  it('knows what still goes to a place, also on the way there', () => {
    expect(stopFor(list[2], 'bangor')).toEqual({ name: 'Bangor', at: at(40) });
    expect(stopFor(go(1, 'x', { to: 'Zürich HB' }), 'Zurich')).toEqual({ name: 'Zürich HB' });
    expect(stopFor(list[0], 'Bangor')).toBeNull();
    expect(insteadOf(list[1], list, NOW.getTime())).toBe(list[2]);
    expect(insteadOf(list[1], list.slice(0, 2), NOW.getTime())).toBeNull();
    expect(placesOf(list)).toEqual(['Bangor', 'Holyhead', 'Old Mill']);
  });
  it('shows no more minutes than the next six need, with marks that fit', () => {
    expect(spanFor([go(4, 'a'), go(16, 'b')], NOW.getTime())).toBe(20);
    expect(spanFor([go(4, 'a')], NOW.getTime(), 25)).toBe(30);
    expect(spanFor([go(400, 'a')], NOW.getTime())).toBe(720);
    expect(stepFor(30, 340)).toBe(5);
    expect(stepFor(20, 1000)).toBe(5);
    expect(canCatch(go(8, 'a'), NOW.getTime(), 8)).toBe(true);
    expect(canCatch(go(8, 'a'), NOW.getTime(), 9)).toBe(false);
  });
  it('gives a name a second row when it would touch the one before, and none when there is no room', () => {
    const placed = placeNames([{ key: 'a', x: 50, w: 40 }, { key: 'b', x: 70, w: 40 }, { key: 'c', x: 80, w: 40 }, { key: 'd', x: 2, w: 40 }], 200, 2);
    expect(placed.map((p) => p.lane)).toEqual([0, 1, null, null]);
    expect(placeNames([{ key: 'a', x: 2, w: 40 }], 200, 2)[0].x).toBe(20);
  });
});

describe('the card', () => {
  it('a glance leads with the minutes to the next one, where it goes, its platform and how it runs', () => {
    const text = show(harbourBoard(NOW), 'compact').textContent!;
    expect(text).toContain('4 min');
    expect(text).toContain('S12 to Old Mill');
    expect(text).toMatch(/(14:24|2:24\sPM), platform 7, on time/);
    expect(text).toContain('Read 1 min ago');
  });
  it('a glance skips a cancelled one, gives a clock for one far off, and says when nothing runs', () => {
    expect(show(board([go(2, 'S1', { cancelled: true }), go(300, 'S2')]), 'compact').textContent).toMatch(/(19:20|7:20\sPM)TrainsS2 to Old Millin 5 h/);
    cleanup();
    expect(show(board([go(2, 'S1', { cancelled: true })]), 'compact').textContent).toContain('Everything on this board is cancelled.');
    cleanup();
    expect(show(board([go(-9, 'S1')]), 'compact').textContent).toContain('Everything on this board has left.');
  });
  it('says what somebody can still catch, marks what they miss, and remembers the walk for this station', () => {
    show(harbourBoard(NOW), 'detailed');
    fireEvent.change(screen.getByLabelText('Minutes you need to the platform'), { target: { value: '13' } });
    expect(screen.getByText(/With 13 min to the platform you catch the IC 5 to North Cape at (14:35|2:35\sPM) from platform 4, 6 min late\./)).toBeTruthy();
    expect(screen.getAllByRole('listitem').filter((li) => li.hasAttribute('data-missed'))).toHaveLength(3);
    cleanup();
    expect(show(harbourBoard(NOW), 'compact').textContent).toContain('13 min to the platform counted');
  });
  it('orders by when they will leave, and says what goes there instead of a cancelled one', () => {
    const rows = () => screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    show(harbourBoard(NOW), 'detailed');
    expect(rows().findIndex((t) => t.includes('31 to Hospital'))).toBeLessThan(rows().findIndex((t) => t.includes('IC 5')));
    expect(rows().find((t) => t.includes('Cancelled'))).toMatch(/Next there: S3 at (14:52|2:52\sPM), platform 2\./);
    cleanup();
    const asked = vi.fn();
    window.addEventListener('dreamstream:send', asked);
    show(board([go(5, 'Coastal', { cancelled: true, to: 'Bangor' })]), 'detailed');
    fireEvent.click(screen.getByRole('button', { name: 'Another way to Bangor' }));
    expect((asked.mock.calls[0][0] as CustomEvent).detail.text).toMatch(/How do I get from Harbour Central to Bangor now\? The Coastal at .* is cancelled\./);
    window.removeEventListener('dreamstream:send', asked);
    act(() => void vi.advanceTimersByTime(5000));
  });
  it('narrows to where somebody is going, and says when it gets there', () => {
    show(harbourBoard(NOW), 'detailed');
    fireEvent.change(screen.getByLabelText('Where to'), { target: { value: 'Riverside' } });
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toHaveLength(2);
    // Behind time, a planned arrival is only that.
    expect(rows[0]).toMatch(/Riverside planned for (14:47|2:47\sPM)/);
  });
});
