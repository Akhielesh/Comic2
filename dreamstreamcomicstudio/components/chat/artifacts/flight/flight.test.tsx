// The flight card: what the glance says before, during and after a flight, what a delay does to a next flight and to the
// hour of setting out, the dark part of the way, and cards of the old shape.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlightStatusArtifact } from '../../../../apiTypes';
import { cancelledFlight, eveningFlight, pacificFlight } from '../../gallery/roadDemo';
import { DensityProvider } from '../kit';
import { FlightStatus } from '../FlightStatus';
import { placeWay } from './FlightLine';
import { darkParts, darkWords, endOf, flightSentence, gapTo, gapWords, lateWords, setOut, shareOf, shareWords } from './model';

const NOW = new Date('2026-10-15T09:20:00Z');
const H = 3_600_000;
const show = (data: FlightStatusArtifact, density: 'compact' | 'detailed') => render(<DensityProvider value={density}><FlightStatus data={data} /></DensityProvider>).container;
const ends = (d: FlightStatusArtifact) => [endOf(d.departure!, d.delayMin), endOf(d.arrival!)] as const;

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the times', () => {
  it('takes a stated delay when the expected time still shows the plan, and nothing when only the plan is known', () => {
    const p = { code: 'CDG', tz: 'Europe/Paris', scheduled: '2026-10-15T14:00:00Z' };
    expect(endOf({ ...p, estimated: p.scheduled }, 20)).toMatchObject({ late: 20, expected: Date.parse('2026-10-15T14:20:00Z') });
    expect(endOf(p).late).toBeNull();
    expect(lateWords(endOf(p))).toBeNull();
    expect(lateWords(endOf({ ...p, actual: '2026-10-15T13:56:00Z' }))).toBe('4 min early');
    // Without a zone nothing is worked out from the clock.
    expect(endOf({ code: 'CDG', scheduled: '2026-10-15T14:00:00' })).toMatchObject({ planned: null, expected: null });
  });
  it('moves the plane with the minutes, unless it reported where it is, and never lands it by itself', () => {
    const d = { ...pacificFlight(NOW), progressFrom: 'times' as const };
    const [dep, arr] = ends(d);
    expect(shareOf(d, dep, arr, NOW.getTime())).toBeCloseTo(390 / 636, 2);
    expect(shareOf(d, dep, arr, NOW.getTime() + 20 * H)).toBe(0.985);
    expect(shareOf(pacificFlight(NOW), dep, arr, NOW.getTime() + H)).toBe(0.62);
    expect(shareOf({ ...d, status: 'landed' }, dep, arr, 0)).toBe(1);
    expect(shareOf({ ...d, status: 'cancelled' }, dep, arr, 0)).toBeNull();
  });
  it('draws the plan and what became of it on one scale', () => {
    const [dep, arr] = ends(eveningFlight(NOW));
    const w = placeWay(dep, arr, 212);
    expect(w.planStart).toBe(6);
    expect(w.end).toBe(206);
    // 55 of the 200 minutes from the planned departure to the expected landing.
    expect(w.start).toBeCloseTo(61, 5);
    expect(w.planEnd).toBeCloseTo(161, 5);
  });
  it('says how much of the way is dark, from the sun over the route at that hour', () => {
    const day = eveningFlight(new Date('2026-06-20T04:00:00Z'));
    expect(darkParts(...ends(day))).toEqual([]);
    expect(darkWords([], H)).toBe('Light outside the whole time');
    const night = eveningFlight(new Date('2026-12-20T18:00:00Z'));
    expect(darkWords(darkParts(...ends(night))!, 145 * 60_000)).toBe('Dark outside the whole time');
    expect(darkWords([{ from: 0, to: 0.5 }], 10 * H)).toBe('Dark outside for about 5 h');
  });
  it('a next flight: the first time that clock comes after the planned landing, and what the delay takes away', () => {
    const [, arr] = ends(eveningFlight(NOW)); // planned 17:50, expected 18:35 in Lisbon
    expect(gapTo('19:45', arr)).toMatchObject({ minutes: 70, planned: 115 });
    expect(gapWords(gapTo('19:45', arr)!)).toBe('1 h 10 min between landing and your next flight, 45 min less than planned.');
    expect(gapWords(gapTo('18:20', arr)!)).toBe('It leaves 15 min before you land. Ask the airline for a later one now.');
    expect(gapTo('07:00', arr)!.planned).toBe(13 * 60 + 10);
    expect(gapTo('', arr)).toBeNull();
    expect(setOut(10 * H, 45, 120)).toBe(10 * H - 165 * 60_000);
  });
  it('says so when the source has not reported what should have happened', () => {
    const d = eveningFlight(NOW);
    expect(flightSentence(d, ...ends(d), NOW.getTime() + 7 * H)).toMatch(/It should have left at .*\. The source has not reported that it did\./);
    const p = pacificFlight(NOW);
    expect(flightSentence(p, ...ends(p), NOW.getTime() + 7 * H)).toMatch(/It should have landed at/);
    expect(shareWords('SA320', cancelledFlight(NOW), ...ends(cancelledFlight(NOW)), NOW.getTime())).toBe('SA320 from Paris to Lisbon is cancelled.');
  });
});

describe('the card', () => {
  it('a glance leads with the landing for a flight in the air, on the airport’s clock', () => {
    const text = show(pacificFlight(NOW), 'compact').textContent!;
    expect(text).toMatch(/(22:26|10:26\sPM)UA2402 lands in Tokyo13 min late, in 4 h 6 min, terminal 3/);
    expect(screen.getByRole('img', { name: /SFO .*planned .* HND .*the next day.* 62 percent of the way/ })).toBeTruthy();
  });
  it('a glance leads with the departure before it, and with the words for a cancelled one', () => {
    expect(show(eveningFlight(NOW), 'compact').textContent).toMatch(/(17:10|5:10\sPM)SA318 leaves for Lisbon55 min late, in 5 h 50 min, terminal 2E/);
    cleanup();
    const asked = vi.fn();
    window.addEventListener('dreamstream:send', asked);
    const text = show(cancelledFlight(NOW), 'compact').textContent!;
    expect(text).toContain('SA320 is cancelled');
    expect(text).not.toMatch(/late|terminal/);
    fireEvent.click(screen.getByRole('button', { name: 'Find another flight' }));
    expect((asked.mock.calls[0][0] as CustomEvent).detail.text).toMatch(/SA320 from Paris \(CDG\) to Lisbon \(LIS\).* is cancelled/);
    window.removeEventListener('dreamstream:send', asked);
  });
  it('counts the way to the airport back from the planned time, and keeps what somebody set', () => {
    show(eveningFlight(NOW), 'detailed');
    // Planned 16:15 in Paris, two hours early and 45 minutes on the way.
    expect(document.body.textContent).toMatch(/Leave by (13:30|1:30\sPM)/);
    fireEvent.change(screen.getByLabelText('Time to the airport'), { target: { value: '90' } });
    fireEvent.click(screen.getByRole('radio', { name: '3 h' }));
    expect(document.body.textContent).toMatch(/(11:45|11:45\sAM).* to be at the airport 3 h before the planned time/);
    cleanup();
    show(eveningFlight(NOW), 'detailed');
    expect(document.body.textContent).toContain('1 h 30 min to the airport');
  });
  it('says what is not given, and whether a next flight fits', () => {
    show(pacificFlight(NOW), 'detailed');
    expect(document.body.textContent).toContain('Baggage beltnot given yet');
    fireEvent.change(screen.getByLabelText('Your next flight leaves at'), { target: { value: '23:40' } });
    expect(screen.getByText('1 h 14 min between landing and your next flight, 13 min less than planned.')).toBeTruthy();
    expect(screen.getByText(/You land in terminal 3\./)).toBeTruthy();
  });
  it('a card saved before, with clocks and no zones, shows those clocks and works nothing out from them', () => {
    const old: FlightStatusArtifact = {
      airline: 'United', flightNumber: 'UA2402', status: 'active', live: true, progressPct: 62, delayMin: 17,
      departure: { code: 'SFO', city: 'San Francisco', scheduled: '2026-06-10T09:15:00', actual: '2026-06-10T09:32:00', gate: 'G92' },
      arrival: { code: 'HND', city: 'Tokyo Haneda', scheduled: '2026-06-11T13:05:00' }
    };
    const text = show(old, 'detailed').textContent!;
    expect(text).toMatch(/9:32/);
    expect(text).toMatch(/13:05|1:05\sPM/);
    expect(text).not.toMatch(/When to set out|Flying on from|outside|clock in/);
  });
});
