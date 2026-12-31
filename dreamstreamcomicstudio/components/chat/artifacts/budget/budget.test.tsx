// The trip budget: what a day may cost and where it ends, with the things paid once kept apart; what the glance says
// with everything, with little and over budget; and adding something on the card.
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TripBudgetArtifact } from '../../../../apiTypes';
import { japanBudget, overBudget } from '../../gallery/roadDemo';
import { DensityProvider } from '../kit';
import { __forgetKept } from '../road/useKept';
import { TripBudget } from '../TripBudget';
import { leadOf, lineOf, paidOnce, readBudget, runsOut } from './model';

const NOW = new Date(2026, 9, 15, 12);
const m = (n: number) => `$${Math.round(n)}`;
const plain: TripBudgetArtifact = { total: 1000, spent: 400, startDate: '2026-10-11', endDate: '2026-10-20' };
const show = (data: TripBudgetArtifact, density: 'compact' | 'detailed') => render(<DensityProvider value={density}><TripBudget data={data} /></DensityProvider>).container;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  __forgetKept();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the arithmetic', () => {
  it('counts both the first and the last day, and today as a day still to pay for', () => {
    const v = readBudget(plain, '2026-10-15')!;
    expect(v).toMatchObject({ days: 10, dayN: 5, daysLeft: 6, left: 600, perDay: 100, soFar: 80, ends: 800 });
    expect(leadOf(v, m)).toBe('$100 a day left');
    expect(lineOf(v, m)).toBe('For 6 days, today included. At the pace so far it ends $200 under.');
  });
  it('keeps what is paid once out of the daily pace, and what is still planned for it out of the days', () => {
    const d = { ...plain, spent: 700, categories: [{ label: 'Hotel', spent: 500, budget: 600 }, { label: 'Food', spent: 200 }] };
    const v = readBudget(d, '2026-10-15')!;
    expect(v).toMatchObject({ onceSpent: 500, onceToCome: 100, soFar: 40, ends: 1000 });
    expect(v.perDay).toBeCloseTo(200 / 6);
    expect(lineOf(v, m)).toBe('For 6 days, today included, with $100 kept for what is paid once. At the pace so far it ends about on budget.');
    // Turned around by hand: now the hotel is part of every day.
    expect(readBudget(d, '2026-10-15', [], { Hotel: false })!.soFar).toBe(140);
    expect([paidOnce('Flights'), paidOnce('Stay'), paidOnce('Food'), paidOnce('Restaurants'), paidOnce('Hôtel')]).toEqual([true, true, false, false, true]);
  });
  it('gives no forecast on the first day, before the trip or without dates', () => {
    expect(lineOf(readBudget(plain, '2026-10-11')!, m)).toBe('For 10 days, today included.');
    expect(leadOf(readBudget(plain, '2026-10-01')!, m)).toBe('$60 a day to spend');
    expect(lineOf(readBudget(plain, '2026-10-01')!, m)).toBe('For 10 days. $400 of $1000 is spent already.');
    const bare = readBudget({ total: 1000, spent: 400 }, '2026-10-15')!;
    expect([leadOf(bare, m), lineOf(bare, m), bare.ends, bare.ahead]).toEqual(['$600 left', '$400 of $1000 spent.', null, null]);
    expect(leadOf(readBudget({ ...plain, spent: 1200 }, '2026-11-01')!, m)).toBe('$200 over budget');
  });
  it('names the day the money is gone, only when that is before the end', () => {
    expect(runsOut(readBudget({ ...plain, spent: 800 }, '2026-10-15')!)).toBe(7);
    expect(runsOut(readBudget(plain, '2026-10-15')!)).toBeNull();
  });
  it('draws days only from what was written down, and says what has no day or no kind', () => {
    const v = readBudget({ ...plain, categories: [{ label: 'Food', spent: 300 }], expenses: [{ label: 'Visa', amount: 50, date: '2026-09-01' }, { label: 'Lunch', amount: 30, date: '2026-10-12' }] }, '2026-10-15')!;
    expect(v.byDay.map((d) => d.total)).toEqual([370, 400, 400, 400, 400]);
    expect(v).toMatchObject({ early: 50, undated: 320, unsorted: 100 });
    expect(readBudget(plain, '2026-10-15')!.byDay).toEqual([]);
  });
  it('is nothing without a budget', () => {
    expect(readBudget({ total: 0, spent: 10 }, '2026-10-15')).toBeNull();
    expect(readBudget({ total: NaN, spent: 10 }, '2026-10-15')).toBeNull();
  });
});

describe('the card', () => {
  it('a glance answers what a day may cost', () => {
    const text = show(japanBudget(), 'compact').textContent!;
    expect(text).toMatch(/Japan trip budget\$144 a day leftFor 7 days, today included, with \$680 kept for what is paid once\. At the pace so far it ends about on budget\./);
    expect(text).toMatch(/\$1,312 of \$3,000 spent.*Day 5 of 11.*without the flights/);
  });
  it('over budget it says by how much, and nothing twice', () => {
    const text = show(overBudget(), 'compact').textContent!;
    expect(text).toMatch(/3,350,000 over budget/);
    expect(text.match(/48,350,000/g)).toHaveLength(1);
  });
  it('shows everything in the other currency too, with the source of the rate', () => {
    const el = show(japanBudget(), 'detailed');
    fireEvent.click(screen.getByRole('radio', { name: 'JPY' }));
    expect(el.textContent).toMatch(/¥21,5\d\d a day left/);
    expect(screen.getByRole('link', { name: 'Sample central bank rates' })).toBeTruthy();
    expect(screen.getByLabelText('Amount in JPY')).toBeTruthy();
  });
  it('an expense typed in counts at once and can be taken out again', () => {
    const el = show({ ...plain, title: 'Trip', categories: [{ label: 'Food', spent: 400 }] }, 'detailed');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(el.textContent).toContain('Type an amount');
    fireEvent.change(screen.getByLabelText('What'), { target: { value: 'Museum' } });
    fireEvent.change(screen.getByLabelText('Amount in USD'), { target: { value: '60' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(el.textContent).toContain('$90 a day left');
    expect(within(screen.getByRole('region', { name: 'By kind' })).getByText('$460')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Museum' }));
    expect(el.textContent).toContain('$100 a day left');
  });
  it('a press on a kind takes it out of the daily pace', () => {
    const el = show({ ...plain, categories: [{ label: 'Food', spent: 150 }, { label: 'Ski pass', spent: 250 }] }, 'detailed');
    expect(el.textContent).toContain('$80 a day so far');
    fireEvent.click(screen.getByRole('button', { name: 'Ski pass is counted by day. Count it as paid once' }));
    expect(el.textContent).toContain('$30 a day so far, without what is paid once');
  });
});
