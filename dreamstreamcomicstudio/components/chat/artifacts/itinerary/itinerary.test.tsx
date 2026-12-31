// A day out: what the glance says before, during and after it, what does not fit, and what running late does.
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ItineraryArtifact, ItineraryStop } from '../../../../apiTypes';
import { dayLine, momentAt } from '../../../../shared/trip/dayLine';
import { savedTrip } from '../../gallery/roadDemo';
import { ItineraryCard } from '../ItineraryCard';
import { DensityProvider } from '../kit';
import { __forgetKept } from '../road/useKept';
import { dayToShow, labelOf, lateWords, leadOf, nowThere, outside, rainWords, stopIcon, weatherOf, wetStops } from './model';

const DATE = '2026-10-22'; // a Thursday
const stops: ItineraryStop[] = [
  { name: 'Tile museum', time: '09:00', durationMin: 90, hours: 'Tu-Su 10:00-18:00', kind: 'sight', lat: 38.7247, lng: -9.1137 },
  { name: 'Market', time: '11:00', durationMin: 60, way: { mode: 'walk', minutes: 15, km: 1.1 }, kind: 'shopping', lat: 38.7139, lng: -9.1225 },
  { name: 'Harbour kitchen', time: '12:30', durationMin: 60, booked: true, cost: 34, way: { mode: 'walk', minutes: 20, km: 1.5 }, kind: 'food', lat: 38.7078, lng: -9.1366 },
  { name: 'Castle garden', time: '14:00', durationMin: 60, booked: false, way: { mode: 'walk', minutes: 10, km: 0.7 }, kind: 'sight', lat: 38.7139, lng: -9.1335 }
];
const day = (over: Partial<ItineraryArtifact> = {}): ItineraryArtifact => ({ title: 'By the river', destination: 'Lisbon, Portugal', currency: 'EUR', tz: 'UTC', days: [{ date: DATE, stops }], ...over });
const show = (data: ItineraryArtifact, density: 'compact' | 'detailed') => render(<DensityProvider value={density}><ItineraryCard data={data} /></DensityProvider>).container;
const at = (iso: string) => vi.useFakeTimers({ now: new Date(iso), toFake: ['Date'] });

beforeEach(() => __forgetKept());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the words', () => {
  const slots = dayLine(stops, { date: DATE });
  const lead = (minute: number) => leadOf(stops, slots, minute, momentAt(slots, minute));
  it('says when to leave while the day goes on', () => {
    expect(lead(500)).toBe('Next: Tile museum at 9 AM, in 40 min.');
    expect(lead(600)).toBe('Leave by 10:45 AM, in 45 min, for Market: 15 min on foot.');
    expect(lead(650)).toBe('Time to go to Market: 15 min on foot, planned for 11 AM.');
    expect(lead(850)).toBe('The last stop: Castle garden, until 3 PM.');
    expect(lead(905)).toBe('This day is over.');
    expect(leadOf(stops, slots, null, momentAt(slots, 0))).toBe('Starts at 9 AM at Tile museum and ends at 3 PM at Castle garden.');
    const bare = [{ name: 'A' }, { name: 'B' }];
    expect(leadOf(bare, dayLine(bare), null, momentAt([], 0))).toBe('2 stops, from A to B. No times were given.');
  });
  it('says what running late does', () => {
    const late = (minutes: number) => lateWords(slots, dayLine(stops, { date: DATE, late: { from: 0, minutes } }), stops);
    expect(late(10)).toBe('The free time in between takes it up. Nothing moves.');
    expect(late(20)).toBe('One stop moves: Market to 11:05 AM.');
    expect(late(60)).toBe('2 stops move: the last one, Castle garden, to 2:15 PM. Harbour kitchen will not wait.');
  });
  it('reads the clock and the day of the place, not of the reader', () => {
    expect(nowThere(Date.parse('2026-10-22T20:30:00Z'), 'Asia/Tokyo')).toEqual({ date: '2026-10-23', minute: 330 });
    const trip = day({ startDate: '2026-10-22', days: [{ stops }, { stops }, { stops }] });
    expect(['2026-10-01', '2026-10-23', '2026-12-01'].map((d) => dayToShow(trip, d))).toEqual([0, 1, 0]);
    expect(labelOf({ label: 'Day 2 — Harbour', stops })).toBe('Harbour');
  });
  it('knows a temple from a sight, and what stands in the open', () => {
    expect(stopIcon({ name: 'Old temple', kind: 'sight' })).toBe('temple');
    expect(stopIcon({ name: 'Somewhere', kind: 'food' })).toBe('restaurant');
    expect(outside({ name: 'Castle garden', kind: 'sight' })).toBe(true);
    expect(outside({ name: 'Garden museum', kind: 'sight' })).toBe(false);
  });
  it('puts rain hours together and finds the stops in them', () => {
    const weather = { daily: [{ date: DATE, minC: 14, maxC: 21, description: 'Cloudy', precipProb: 80 }], hourly: [12, 13, 14, 15].map((h) => ({ time: `${DATE}T${h}:00`, tempC: 18, precipProb: h < 13 ? 10 : 70 })) };
    const w = weatherOf(day({ weather }), DATE, 'C')!;
    expect(rainWords(w)).toBe('rain likely 1 PM to 4 PM');
    expect(wetStops(stops, slots, w)).toEqual([3]);
    expect(rainWords(weatherOf(day({ weather: { daily: weather.daily } }), DATE, 'C')!)).toBe('rain likely (80%)');
    expect(weatherOf(day({ weather }), '2026-10-30', 'C')).toBeNull();
  });
});

describe('the glance', () => {
  it('says when to leave and the first thing that does not fit', () => {
    at(`${DATE}T10:00:00Z`);
    const el = show(day(), 'compact');
    expect(el.textContent).toContain('Leave by 10:45 AM, in 45 min, for Market: 15 min on foot.');
    expect(el.textContent).toContain('Tile museum opens at 10 AM, after you get there.');
    expect(el.textContent).toContain('1 still to book');
    expect(within(el).queryAllByRole('button')).toEqual([]);
  });
  it('makes nothing up for a day with only names in it', () => {
    at('2026-10-01T10:00:00Z');
    const text = show({ title: 'Someday', days: [{ stops: [{ name: 'Alfama' }] }] }, 'compact').textContent!;
    expect(text).toContain('One stop: Alfama. No time was given.');
    expect(text).not.toMatch(/\b[AP]M\b|open|rain/);
  });
  it('says so when there is no stop at all', () => {
    expect(show({ title: 'Lisbon', days: [] }, 'compact').textContent).toBe('LisbonNo stops were given yet.');
  });
});

describe('the full card', () => {
  it('moves what can wait when somebody runs late, and keeps the plan beside it', () => {
    at(`${DATE}T10:00:00Z`);
    show(day(), 'detailed');
    fireEvent.click(screen.getByRole('radio', { name: '1 h' }));
    expect(screen.getByText(/2 stops move/).textContent).toContain('Harbour kitchen will not wait.');
    const market = screen.getByText('Market', { selector: 'p' }).closest('li')!;
    expect(market.textContent).toContain('11:45 AM');
    expect(market.textContent).toContain('was 11 AM');
  });
  it('keeps what they booked, and asks the chat for an order that fits', () => {
    at('2026-10-20T10:00:00Z');
    const heard = vi.fn();
    const hear = (e: Event) => heard((e as CustomEvent).detail.text);
    window.addEventListener('dreamstream:send', hear);
    const el = show(day(), 'detailed');
    fireEvent.click(screen.getByRole('button', { name: 'Castle garden is booked' }));
    expect(el.textContent).toContain('Booked, you said');
    expect(el.textContent).not.toContain('Still to book');
    fireEvent.click(screen.getByRole('button', { name: 'Find an order that fits' }));
    expect(heard).toHaveBeenLastCalledWith(expect.stringContaining('Tile museum opens at 10 AM, after you get there. Keep what is booked'));
    fireEvent.click(screen.getByRole('button', { name: 'Plan this fully' }));
    expect(heard).toHaveBeenLastCalledWith(expect.stringMatching(/^Plan a full trip to Lisbon, Portugal around Thursday, October 22, .*Keep these stops: Tile museum, Market, Harbour kitchen, Castle garden\.$/));
    window.removeEventListener('dreamstream:send', hear);
  });
  it('shows a trip saved earlier one day at a time, with what was never looked up said', () => {
    at('2026-10-01T10:00:00Z');
    const el = show(savedTrip(), 'detailed');
    expect(el.textContent).toContain('Sensō-ji Temple');
    expect(el.textContent).not.toContain('Meiji Jingu');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Day' })).getAllByRole('radio')[1]);
    expect(el.textContent).toContain('Meiji Jingu');
    expect(el.textContent).toMatch(/No opening hours/);
    expect(el.textContent).toContain('$1,400');
  });
});
