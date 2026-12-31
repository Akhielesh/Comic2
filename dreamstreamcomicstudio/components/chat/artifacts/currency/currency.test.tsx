// The currency card: what the glance says with a year, with a month and with only a rate, the arithmetic behind it, and
// typing on either side.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CurrencyConverterArtifact } from '../../../../apiTypes';
import { dollarsToYen } from '../../gallery/roadDemo';
import { CurrencyConverter, amountText, rateText } from '../CurrencyConverter';
import { DensityProvider } from '../kit';
import { decimalsOf, fieldText, headRule, headWords, readAmount, roundAmounts, standingOf, weekly, withFee, yearWords } from './model';
import { drawTable, pictureHeight } from './tablePicture';

const show = (data: CurrencyConverterArtifact, density: 'compact' | 'detailed') => render(<DensityProvider value={density}><CurrencyConverter data={data} /></DensityProvider>).container;
const field = (code: string) => screen.getByLabelText<HTMLInputElement>(`Amount in ${code}`);
const bare: CurrencyConverterArtifact = { from: 'USD', to: 'JPY', rate: 150, amount: 2, date: '2026-12-29' };

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe('the arithmetic', () => {
  it('reads an amount the way people write it', () => {
    expect(readAmount('1,234.50', '.')).toBe(1234.5);
    expect(readAmount('1.234,50', ',')).toBe(1234.5);
    expect(readAmount('1 234,5', ',')).toBe(1234.5);
    expect(readAmount("12'000", '.')).toBe(12000);
    expect(readAmount('1,234', '.')).toBe(1234);
    expect(readAmount('1,234', ',')).toBe(1.234);
    expect(readAmount('12,5', '.')).toBe(12.5);
    expect(readAmount('1,234,567', '.')).toBe(1234567);
    expect(readAmount('٢٥٠', '.')).toBe(250);
    for (const no of ['', 'ten', '-5', '.', '1e9']) expect(readAmount(no, '.')).toBeNaN();
  });
  it('writes each currency in its own decimals and never a small amount as nothing', () => {
    expect([decimalsOf('JPY'), decimalsOf('USD'), decimalsOf('KWD')]).toEqual([0, 2, 3]);
    expect(fieldText(15622.4, 'JPY')).toBe('15,622');
    expect(fieldText(0.0038, 'USD')).toBe('0.0038');
    expect(amountText(5, 'USD', true)).toBe('$5');
    expect(rateText(34098)).toBe('34,098');
  });
  it('counts weeks once, and says the side of the year that is easier to say', () => {
    const days = Array.from({ length: 200 }, (_, i) => ({ date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), rate: 100 + i / 10 }));
    expect(weekly(days)).toHaveLength(29);
    const rising = standingOf(weekly(days), 119.9)!;
    expect(yearWords('USD', 'JPY', rising)).toBe('1 USD buys more JPY now than in any of the past 28 weeks.');
    expect(yearWords('USD', 'JPY', { ...rising, above: 7, of: 51 })).toBe('1 USD buys less JPY now than in 44 of the past 51 weeks.');
    expect(yearWords('USD', 'JPY', standingOf(days.slice(0, 5), 100))).toBe('');
    expect(standingOf([days[0]], 100)).toBeNull();
  });
  it('adds a charge both ways, picks round amounts that are worth something, and finds a rule for the head', () => {
    expect(withFee(100, 150, 2)).toEqual({ pay: 102, extra: 2, get: 15000 / 1.02 });
    expect(roundAmounts(150)).toEqual([1, 5, 10, 20, 50, 100]);
    expect(roundAmounts(1 / 150)).toEqual([100, 500, 1000, 2000, 5000, 10000]);
    expect(headRule(1 / 150)).toEqual({ zeros: 3, times: 7, off: 5 });
    expect(headWords(1 / 150, 'JPY', 'USD')).toBe('To guess JPY prices in USD: take off three zeros, then times 7. That comes out 5% too high.');
    expect(headWords(0.0099, 'ISK', 'USD')).toBe('To guess ISK prices in USD: take off two zeros. That comes out 1% too high.');
    expect(headWords(1, 'BMD', 'USD')).toBe('BMD prices are about the same number in USD.');
    expect(headRule(0)).toBeNull();
  });
  it('draws every row of the table for the picture', () => {
    const said: string[] = [];
    const ctx = { fillRect() {}, fillText: (t: string) => said.push(t) } as unknown as CanvasRenderingContext2D;
    const table = { title: 'USD and JPY', columns: [{ title: 'USD you change', rows: [['$1', '¥150'], ['$5', '¥750']] as const }], notes: ['1 USD = 150 JPY'] };
    drawTable(ctx, table);
    expect(said).toEqual(['USD and JPY', 'USD you change', '$1', '¥150', '$5', '¥750', '1 USD = 150 JPY']);
    expect(pictureHeight(table)).toBeGreaterThan(300);
  });
});

describe('the card', () => {
  it('a glance says both amounts, where today stands in its year, and the day of the rate', () => {
    const data = dollarsToYen(new Date(2026, 9, 15, 12));
    const text = show(data, 'compact').textContent;
    expect(field('USD').value).toBe('100');
    expect(readAmount(field('JPY').value)).toBe(Math.round(data.rate * 100));
    expect(text).toMatch(/1 USD = [\d.]+ JPY\. 1 USD buys (more|less) JPY now than in \d+ of the past \d+ weeks\./);
    expect(text).toContain('Past year');
    expect(text).toContain('Sample figures');
  });
  it('a glance with only a rate says the rate and draws no line', () => {
    const root = show(bare, 'compact');
    expect(root.textContent).toContain('1 USD = 150.00 JPY.');
    expect(root.textContent).not.toMatch(/Past|weeks|average/);
    expect(root.querySelector('[data-part="line"]')).toBeNull();
  });
  it('converts whichever side is typed in, and says what to type when it is no amount', () => {
    show(bare, 'compact');
    fireEvent.change(field('JPY'), { target: { value: '3000' } });
    expect(field('USD').value).toBe('20');
    fireEvent.change(field('USD'), { target: { value: 'ten' } });
    expect(field('JPY').value).toBe('');
    expect(screen.getByRole('alert').textContent).toBe('Type an amount, for example 250.');
  });
  it('works out what the person\'s own card adds, guesses no charge, and remembers theirs', () => {
    const root = show(bare, 'detailed');
    expect(root.textContent).toContain('The amounts above are the published rate with nothing added.');
    fireEvent.change(screen.getByLabelText('What your card or bank adds'), { target: { value: '2' } });
    expect(root.textContent).toContain('Something for ¥300 then costs you $2.04, $0.04 more. $2.00 changed into cash gives you ¥294.');
    expect(root.textContent).toContain('Round amounts, with your 2%');
    cleanup();
    expect(show(bare, 'detailed').textContent).toContain('Round amounts, with your 2%');
  });
});
