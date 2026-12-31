// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
// The countdown: what is left before a trip, in every state of the trip and of the list, and a tick that stays.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TripCountdownArtifact } from '../../../../apiTypes';
import { kyotoFar, kyotoNow, kyotoSoon } from '../../gallery/timeDemo';
import { DensityProvider } from '../kit/density';
import { TripCountdown } from '../TripCountdown';
import { tripId } from './useTripList';

const NOW = new Date('2026-10-15T12:20:00Z');
const draw = (data: TripCountdownArtifact, density: 'compact' | 'detailed') => render(<DensityProvider value={density}><TripCountdown data={data} /></DensityProvider>);
const glance = (data: TripCountdownArtifact) => draw(data, 'compact').container;
const full = (data: TripCountdownArtifact) => draw(data, 'detailed').container;
/** Saved before the list had dates and the forecast more than five days. */
const OLD: TripCountdownArtifact = { destination: 'Lisbon', startDate: '2026-10-18', accent: '#0ea5e9', weather: { description: 'Sunny', tempC: 24, daily: [{ date: '2026-10-18', minC: 16, maxC: 23, description: 'Light rain', precipProb: 60 }] }, checklist: [{ text: 'Pack', done: false }] };

const KYOTO = tripId(kyotoSoon().destination, '2026-10-21');

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-GB');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the glance', () => {
  it('says when it is and what is left, the late thing first, with the first three to tick', () => {
    const el = glance(kyotoSoon());
    expect(el.textContent).toContain('Kyoto is in 6 days. 4 of 5 things left, 1 late. First: reserve the ryokan dinner, was due yesterday.');
    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
    expect(el.querySelectorAll('[data-due="late"]')).toHaveLength(1);
    expect(el.querySelectorAll('[data-due="open"]')).toHaveLength(2);
  });
  it('keeps a ticked row in place, counts again, and another card of the same trip knows', () => {
    const el = glance(kyotoSoon());
    fireEvent.click(screen.getByRole('checkbox', { name: /Reserve the ryokan dinner/ }));
    expect(el.textContent).toContain('3 of 5 things left. First: order yen from the bank');
    expect(screen.getAllByRole('checkbox')[0]).toBeChecked();
    const other = full(kyotoSoon());
    expect(other.textContent).toContain('2 of 5 done');
  });
  it('says what is usual while the forecast does not reach, and nothing it does not have', () => {
    const far = kyotoFar();
    expect(glance({ ...far, checklist: [] }).textContent).toContain('Usual there in that week: highs of 14° to 23°, nights of 4° to 12°, and rain on 3 days in 10.');
    const bare = glance({ destination: 'Kyoto', startDate: far.startDate });
    expect(bare.textContent).toContain('Kyoto is in 14 weeks.');
    expect(bare.textContent).not.toMatch(/°|undefined|NaN|things/);
  });
  it('knows during, the last day and after', () => {
    expect(glance(kyotoNow()).textContent).toContain('Day 3 of 8 in Kyoto. The last day is Tuesday. Still open: pay the ryokan.');
    expect(glance({ destination: 'Kyoto', startDate: '2026-10-10', endDate: '2026-10-14' }).textContent).toContain('Kyoto is over. It ended yesterday.');
    expect(glance({ destination: 'Kyoto', startDate: 'soon' }).innerHTML).toBe('');
  });
  it('still draws a card saved in the old shape', () => {
    expect(glance({ ...OLD, checklist: undefined }).textContent).toMatch(/Lisbon is in 3 days\..*Sunday there: 16° to 23°, light rain, 60% chance of rain\./);
    expect(full(OLD).textContent).toContain('Sunday there: 16° to 23°, light rain, 60% chance of rain');
  });
});

describe('the full card', () => {
  it('shows the days of the trip the forecast reaches, and says where it ends', () => {
    const el = full(kyotoSoon());
    expect(screen.getAllByRole('button', { expanded: false }).filter((b) => /°/.test(b.getAttribute('aria-label') ?? ''))).toHaveLength(4);
    expect(el.textContent).toMatch(/The forecast reaches to Sat,? (?:24 Oct|Oct 24)\./);
    expect(el.textContent).toMatch(/Kyoto will be \d+ hours ahead of you\./);
    expect(el.textContent).toMatch(/On the first day it is light from 06:\d\d to 17:\d\d\./);
    expect(el.textContent).toContain('Sample figures');
  });
  it('takes something else to do, and lets it go again', () => {
    const el = full(kyotoFar());
    const box = screen.getByRole('textbox', { name: 'Something else to do' });
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
    fireEvent.change(box, { target: { value: '  Buy a rail pass ' } });
    fireEvent.submit(box.closest('form')!);
    expect(screen.getByRole('checkbox', { name: /Buy a rail pass/ })).not.toBeChecked();
    expect(el.textContent).toContain('0 of 3 done');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Buy a rail pass' }));
    expect(el.textContent).toContain('0 of 2 done');
    // Only what the person wrote can be removed.
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
  });
  it('survives a storage nobody can read', () => {
    window.localStorage.setItem('ds.trip.v1', '{"kyoto, japan|2026-10-21": 7, broken');
    expect(full(kyotoSoon()).textContent).toContain('1 of 5 done');
  });
  it('a list from before lists had an owner is nobody\'s: it is not shown to whoever is here now', () => {
    window.localStorage.setItem('ds.trip.v1', JSON.stringify({ [KYOTO]: { ticked: {}, own: ['Collect my prescription'] } }));
    expect(full(kyotoSoon()).textContent).not.toContain('Collect my prescription');
  });
  it('a damaged row of this person still draws', () => {
    window.localStorage.setItem('ds.trip.v1', JSON.stringify({ [`|${KYOTO}`]: { at: 1, owner: 'device', value: { ticked: { 'a thing': 'yes' }, own: [7, 'Buy a rail pass'] } } }));
    expect(full(kyotoSoon()).textContent).toContain('Buy a rail pass');
  });
  it('is over quietly', () => {
    const el = full({ ...kyotoSoon(), startDate: '2026-10-01', endDate: '2026-10-10' });
    expect(el.textContent).toContain('Kyoto is over.');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /packing/ })).toBeNull();
  });
});
