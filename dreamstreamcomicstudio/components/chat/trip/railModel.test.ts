import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import { addMonths, longestFrom, railEvents, railMonths, railWeeks, rainWords, stayWords, stretchTo, wetWords } from './railModel';

describe('the days of the rail', () => {
  it('writes a stay inside a month, across two and across a new year', () => {
    expect(stayWords({ start: '2027-05-10', nights: 6 })).toBe('May 10 to 16, 2027');
    expect(stayWords({ start: '2027-05-28', nights: 6 }, 'short')).toBe('May 28 to Jun 3, 2027');
    expect(stayWords({ start: '2027-12-29', nights: 6 }, 'short')).toBe('Dec 29, 2027 to Jan 4, 2028');
  });

  it('moves by months over a year and into short months', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-03-10', -3)).toBe('2026-12-10');
    expect(addMonths('2027-11-10', 14)).toBe('2029-01-10');
  });

  it('stretches a stay up to the end of the window, never past it', () => {
    const { brief } = sampleTripBoard();
    expect(longestFrom(brief, '2027-10-25')).toBe(6);
    expect(stretchTo(brief, { start: '2027-10-25', nights: 3 }, 40)).toEqual({ start: '2027-10-25', nights: 6 });
    expect(stretchTo(brief, { start: '2027-05-10', nights: 3 }, 400).nights).toBe(60);
  });
});

describe('what each part of the window holds', () => {
  it('covers the window from its first day to its last, and gives up on a hole in the records', () => {
    const board = sampleTripBoard();
    const weeks = railWeeks(board, 'lisbon');
    expect(weeks[0].at).toBe(0);
    expect(weeks[weeks.length - 1].at).toBe(244);
    board.climate[0].weeks = board.climate[0].weeks.filter((w) => w.week !== 20);
    expect(railWeeks(board, 'lisbon')).toEqual([]);
    expect(railWeeks(board, 'nowhere')).toEqual([]);
  });

  it('starts and ends the months where the window does', () => {
    const board = sampleTripBoard();
    board.brief.windowFrom = '2027-03-20';
    board.brief.windowTo = '2027-05-10';
    expect(railMonths(board).map((m) => [m.month, m.from, m.to, m.price?.low])).toEqual([['2027-03', 0, 12, 520], ['2027-04', 12, 42, 610], ['2027-05', 42, 51, 680]]);
  });

  it('puts a yearly date in every year of a long window', () => {
    const board = sampleTripBoard();
    board.brief.windowTo = '2028-06-10';
    expect(railEvents(board).map((e) => e.on.from)).toEqual(['2027-04-25', '2027-06-01', '2028-04-25', '2028-06-01']);
  });
});

describe('rain in words', () => {
  it('is a chance a person can picture', () => {
    expect([0, 0.07, 0.2, 0.43, 0.98].map(rainWords)).toEqual(['almost no days', '1 day in 14', '1 day in 5', '4 days in 10', 'almost every day']);
  });
  it('says what it comes to on their days, and never a promise of none', () => {
    expect(wetWords(2, 7)).toBe('about 2 of your 7 days');
    expect(wetWords(0, 3)).toBe('likely dry');
  });
});
