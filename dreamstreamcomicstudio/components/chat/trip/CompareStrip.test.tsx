// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData, TripWhen } from '../../../shared/trip/types';
import { tripView } from '../../../shared/trip/when';
import { CompareStrip } from './CompareStrip';
import { compareRows, compareSentence } from './compareWords';

vi.setConfig({ testTimeout: 20_000 });

const MAY: TripWhen = { start: '2027-05-10', nights: 6 };
const JUNE: TripWhen = { start: '2027-06-20', nights: 6 };
const views = (board: TripBoardData, a: TripWhen, b: TripWhen) => [tripView(board, a), tripView(board, b)] as const;
const sentence = (board: TripBoardData, a: TripWhen, b: TripWhen, unit: 'C' | 'F' = 'C') => compareSentence(board, ...views(board, a, b), unit);

afterEach(cleanup);

describe('what changes, in one sentence', () => {
  it('names the money, the warmth and the rain', () => {
    const board = sampleTripBoard();
    expect(sentence(board, MAY, JUNE)).toBe('June costs $420 more in all and is 3° warmer, with 1 fewer rainy day.');
    expect(sentence(board, JUNE, MAY, 'F')).toBe('May costs $420 less in all and is 6° cooler, with 1 more rainy day.');
  });

  it('uses the ticket when the trip has no total', () => {
    const board = sampleTripBoard();
    board.budget = null;
    expect(sentence(board, MAY, JUNE)).toBe('June costs $210 more for each flight ticket and is 3° warmer, with 1 fewer rainy day.');
  });

  it('says how much of it is a longer stay, and names two stays in one month by their days', () => {
    const board = sampleTripBoard();
    expect(sentence(board, MAY, { start: '2027-05-20', nights: 8 })).toBe('May 20 to 28 costs $254 more in all and is 1° warmer. It is 2 nights longer, which is part of the difference.');
  });

  it('does not invent a difference', () => {
    const board = sampleTripBoard();
    expect(sentence(board, MAY, MAY)).toMatch(/is much the same\.$/);
    board.climate = [];
    board.monthPrices = [];
    board.budget = null;
    expect(sentence(board, MAY, JUNE)).toBe('Nothing is known for both dates that could be compared.');
  });
});

describe('the figures', () => {
  it('adds up as it is written, in either unit', () => {
    const board = sampleTripBoard();
    for (const unit of ['C', 'F'] as const) {
      const high = compareRows(board, ...views(board, MAY, JUNE), unit).find((r) => r.key === 'high')!;
      const [a, b] = [parseInt(high.a, 10), parseInt(high.b, 10)];
      expect(high.change).toBe(`${b - a}° warmer`);
    }
  });

  it('warns when the two are known in different ways', () => {
    const board = sampleTripBoard();
    board.monthPrices = board.monthPrices.map((p) => (p.month === '2027-06' ? { ...p, basis: 'live' } : p));
    const [from, to] = views(board, MAY, JUNE);
    render(<CompareStrip board={board} from={from} to={to} onClear={() => undefined} />);
    expect(screen.getByText(/One is reported, the other a live price/)).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /^Flight per person, from/ })).getByText(', not quite like for like')).toBeInTheDocument();
  });

  it('says that a fare is missing and what is on only one of the dates', () => {
    const board = sampleTripBoard();
    board.monthPrices = board.monthPrices.filter((p) => p.month !== '2027-06');
    const [from, to] = views(board, MAY, JUNE);
    render(<CompareStrip board={board} from={from} to={to} onClear={() => undefined} />);
    expect(screen.getByText('No fare was found for June, so flights are not compared.')).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /^Flight/ })).toBeNull();
    expect(screen.queryByRole('row', { name: /^Whole trip/ })).toBeNull();
    expect(screen.getByText('Only on the new dates: Festas de Lisboa.')).toBeInTheDocument();
  });

  it('waits while nothing has moved, and closes', () => {
    const board = sampleTripBoard();
    const [from, to] = views(board, MAY, MAY);
    const onClear = vi.fn();
    render(<CompareStrip board={board} from={from} to={to} onClear={onClear} />);
    expect(screen.getByText('May 10 to 16 is kept. Move the slider to see what changes.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stop comparing' }));
    expect(onClear).toHaveBeenCalled();
  });
});
