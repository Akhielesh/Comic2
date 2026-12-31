// Loyalty programs: what is said first, the way to the next tier and what it takes a week, and what a point is worth,
// from two prices only.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoyaltyCard, LoyaltyWalletArtifact } from '../../../../apiTypes';
import { sevenPrograms, threePrograms } from '../../gallery/roadDemo';
import { DensityProvider } from '../kit';
import { LoyaltyWallet } from '../LoyaltyWallet';
import { __forgetKept } from '../road/useKept';
import { awayText, centsPerPoint, centsText, expiries, leadOf, maskOf, paceWords, tierOf, tierWords } from './model';

const TODAY = '2026-10-15';
const air: LoyaltyCard = { program: 'Air', points: 84_200, pointsLabel: 'miles', tierProgress: { value: 8200, max: 12_000, nextTier: 'Platinum' } };
const show = (data: LoyaltyWalletArtifact, density: 'compact' | 'detailed') => render(<DensityProvider value={density}><LoyaltyWallet data={data} /></DensityProvider>).container;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 9, 15, 12), toFake: ['Date'] });
  __forgetKept();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the arithmetic', () => {
  it('puts what goes first in front, only what still lies ahead', () => {
    const cards = [{ program: 'A', points: 10, expiry: '2027-07-01' }, { program: 'B', points: 5, expiry: '2026-11-01', expiring: 3 }, { program: 'C', expiry: '2026-01-01' }, { program: 'D', expiry: 'end of year' }];
    expect(expiries(cards, TODAY).map((e) => [e.card.program, e.days, e.points])).toEqual([['B', 17, 3], ['A', 259, 10]]);
    expect(leadOf(cards, TODAY)).toBe('3 points with B expire in 17 days.');
    expect([awayText(0), awayText(1), awayText(59), awayText(120)]).toEqual(['today', 'tomorrow', 'in 59 days', 'in 4 months']);
  });
  it('then the nearest tier, then what is known about dates', () => {
    expect(leadOf([air], TODAY)).toBe('3,800 miles to Platinum with Air.');
    expect(leadOf([{ program: 'A' }], TODAY)).toBe('No expiry dates were given.');
    expect(leadOf([{ program: 'A', expiry: '2027-07-01' }], TODAY)).toBe('Nothing expires before July 2027.');
    expect(leadOf([{ program: 'Bookshop', expiry: 'at the end of the year' }], TODAY)).toBe('Bookshop, expiry: at the end of the year.');
  });
  it('counts a tier in its own unit, with what it takes a week', () => {
    const t = tierOf({ program: 'Hotel', points: 61_500, tierProgress: { value: 38, max: 75, nextTier: 'Gold', unit: 'nights', by: '2026-12-31' } }, TODAY)!;
    expect(tierWords(t)).toBe('37 nights to Gold');
    expect(paceWords(t, (d) => d)).toBe('about 3.4 nights a week until 2026-12-31');
    expect(paceWords(tierOf(air, TODAY)!, (d) => d)).toBeNull();
    expect(tierWords(tierOf({ ...air, tierProgress: { value: 13_000, max: 12_000, nextTier: 'Platinum' } }, TODAY)!)).toBe('Platinum is reached');
    expect(tierOf({ program: 'X', tierProgress: { value: 1, max: 0 } }, TODAY)).toBeNull();
  });
  it('works a point out from two prices, less what is still paid in money', () => {
    expect(centsPerPoint({ points: 24_000, cash: 412, fees: 38 })).toBeCloseTo(1.558, 3);
    expect(centsPerPoint({ points: 0, cash: 412 })).toBeNull();
    expect(centsPerPoint({ points: 100, cash: 10, fees: 12 })).toBeLessThan(0);
    expect([centsText(1.558, 'USD'), centsText(1.2, 'GBP'), centsText(150, 'JPY')]).toEqual(['1.56 cents', '1.20 pence', '1.5 JPY']);
    expect([maskOf('3081 417 892'), maskOf('1234'), maskOf('•••• 7892'), maskOf(undefined)]).toEqual(['ending in 7892', 'ending in 1234', 'ending in 7892', null]);
  });
});

describe('the card', () => {
  it('a glance has every balance with its way to the next tier', () => {
    const text = show(threePrograms(), 'compact').textContent!;
    expect(text).toMatch(/3,180 points with Coast Rail expire in 41 days\.Sample Air Miles84,200 milesGold, 3,800 miles to PlatinumHarbour Hotels61,500 pointsSilver, 37 nights to Gold/);
    expect(text).not.toMatch(/Traveler|1234/);
  });
  it('with many programs a glance shows four and says how many are left', () => {
    const text = show(sevenPrograms(), 'compact').textContent!;
    expect(text).toContain('And 3 more.');
    expect(text).not.toContain('No tier');
  });
  it('compares points with money, and keeps the booking to compare', () => {
    const el = show({ ...threePrograms(), offers: undefined }, 'detailed');
    fireEvent.change(screen.getByLabelText('In miles'), { target: { value: '100,000' } });
    fireEvent.change(screen.getByLabelText('In USD'), { target: { value: '900' } });
    expect(el.textContent).toContain('Each of the miles saves 0.90 cents. You are 15,800 short.');
    fireEvent.change(screen.getByLabelText('Name it'), { target: { value: 'Oslo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Keep to compare' }));
    expect(el.textContent).toMatch(/Oslo100,000 miles or \$9000\.90 cents a point/);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Oslo' }));
    expect(el.textContent).not.toContain('Oslo');
  });
});
