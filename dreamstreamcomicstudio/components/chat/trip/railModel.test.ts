import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import { tripView } from '../../../shared/trip/when';
import { sinceThen } from './compareWords';
import { addMonths, fareNote, longestFrom, monthLabels, railEvents, railMonths, railWeeks, rainWords, stayWords, stretchTo, wetWords } from './railModel';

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

describe('the fare of these very days beside that of the month', () => {
  const board = sampleTripBoard();
  board.monthPrices = board.monthPrices.map((p) => (p.what === 'flight' ? { ...p, low: 950, high: 1200 } : p));
  const on = (start: string, nights = 6) => tripView(board, { start, nights });
  it('leads whether the month costs more or less, and only on the days it was read for', () => {
    expect(fareNote(on('2027-06-28'), 6)).toBe('live price. All of June from $950, reported');
    // A cheaper day of the month is no fare of theirs: "from $700" over a total that counts $890 would be two stories.
    const cheap = tripView({ ...board, monthPrices: board.monthPrices.map((p) => ({ ...p, low: 700 })) }, { start: '2027-06-28', nights: 6 });
    expect(cheap.fare!.low).toBe(890);
    expect(fareNote(cheap, 6)).toBe('live price. All of June from $700, reported');
    for (const other of [on('2027-06-29'), on('2027-06-28', 8)]) {
      expect(other.fare).toBe(other.flight);
      expect(fareNote(other, 6)).toBe('reported');
    }
  });
  it('is what another date is measured against', () => {
    const [then, now] = [on('2027-06-28'), on('2027-07-05')];
    // The month costs the same in both; the fare of those days was $60 lower.
    expect(sinceThen(board, then, now, 'C').flight).toBe('about $60 more');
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

  it('writes every whole month in one form, and leaves only the narrow rest of a cut one bare', () => {
    const labels = (from: string, to: string, width: number) => {
      const { brief } = sampleTripBoard();
      const months = railMonths({ brief: { ...brief, windowFrom: from, windowTo: to }, monthPrices: [] });
      return monthLabels(months, width / months.at(-1)!.to).map((l) => l ?? '-').join(' ');
    };
    // Feb 5 to Dec 16 on a phone: a month of 30 days is as much a month as one of 31.
    expect(labels('2027-02-05', '2027-12-16', 311)).toBe('- Mar Apr May Jun Jul Aug Sep Oct Nov -');
    expect(labels('2027-02-05', '2027-12-16', 343)).toBe('- Mar Apr May Jun Jul Aug Sep Oct Nov -');
    // A whole February is the shortest: without room for its name all of them have a letter.
    expect(labels('2027-01-01', '2027-12-31', 343)).toBe('J F M A M J J A S O N D');
    expect(labels('2027-01-01', '2027-12-31', 400)).toBe('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec');
    expect(labels('2027-03-20', '2027-05-10', 600)).toBe('Mar Apr May');
    expect(labels('2027-03-28', '2027-04-06', 60)).toBe('M Apr');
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
    expect(wetWords(2, 4, 'Lisbon')).toBe('about 2 of 4 days in Lisbon');
  });
});
