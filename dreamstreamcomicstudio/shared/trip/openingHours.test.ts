import { describe, expect, it } from 'vitest';
import { readOpenWeek } from './openingHours';

const day = (text: string) => readOpenWeek(text)?.days[0].map(({ from, to }) => [from / 60, to / 60]) ?? null;

describe('hours in the words of a travel guide', () => {
  it('reads what means one thing only', () => {
    expect(day('Daily 9AM-5PM')).toEqual([[9, 17]]);
    expect(day('Daily noon-5PM')).toEqual([[12, 17]]);
    expect(day('Daily 9AM-noon, 1PM-5PM')).toEqual([[9, 12], [13, 17]]);
    expect(day('Daily 5PM-midnight')).toEqual([[17, 24]]);
    expect(day('Daily 9:00-noon')).toEqual([[9, 12]]);
    expect(day('Daily 09:00-12:00, 13:00-17:00')).toEqual([[9, 12], [13, 17]]);
    expect(day('Daily 9:00-12:00, 14:00-17:00')).toEqual([[9, 12], [14, 17]]);
    expect(day('Mo-Fr 9:00-17:00; Sa 9:00-12:00')).toEqual([[9, 17]]);
    expect(day('Mo 11:00-15:00, 18:00-02:00')).toEqual([[11, 15], [18, 26]]);
  });

  it.each([
    'Daily 9AM-5:00', 'Daily noon-5:00', 'Daily 9:00-12:00, 1:00-5:00', 'Daily 09:00-12:00, 1:00-5:00', 'Daily 9:00-noon, 1:00-5:00', 'Daily 9AM-12PM, 1:00-5:00', 'Mo-Fr 9AM-5PM; Sa 1:00-5:00',
    'Daily 1:00-5:00PM', 'Daily 9:00-5:00', 'Daily 5:00-midnight'
  ])('does not guess which half of the day is meant: %s', (text) => {
    expect(day(text)).toBeNull();
  });
});
