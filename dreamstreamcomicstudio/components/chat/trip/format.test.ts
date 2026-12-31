import { describe, expect, it } from 'vitest';
import { formatClock, formatDay, formatMinutes, formatMoney, formatMonth, formatRange, formatSpan, keepDates } from './format';

describe('money', () => {
  it('writes the currency, with cents only where they matter', () => {
    expect(formatMoney(612.4, 'USD')).toMatch(/612(?![.,]\d)/);
    expect(formatMoney(2.8, 'EUR')).toMatch(/2[.,]80/);
    expect(formatMoney(9, 'EUR')).toMatch(/9(?![.,]\d)/);
    expect(formatMoney(45, 'not a code')).toBe('45 not a code');
    expect(formatMoney(Number.NaN, 'USD')).toBe('unknown');
  });

  it('writes a range once when both ends are the same', () => {
    expect(formatRange({ low: 30, high: 45, currency: 'EUR' })).toMatch(/30.* to .*45/);
    expect(formatRange({ low: 8, currency: 'EUR' })).not.toMatch(/ to /);
    expect(formatRange({ low: 8, high: 8, currency: 'EUR' })).not.toMatch(/ to /);
  });
});

describe('days and times', () => {
  it('reads a date as that day wherever the reader is', () => {
    expect(formatDay('2027-05-10')).toMatch(/\b10\b/);
    expect(formatDay('2027-05-10', 'weekday')).toMatch(/Mon/);
    expect(formatDay('no date')).toBe('no date');
  });

  it('says the month once inside one month', () => {
    const inside = formatSpan('2027-05-10', '2027-05-16');
    expect(inside.match(/May/g)).toHaveLength(1);
    expect(inside).toMatch(/10 to .*16/);
    const across = formatSpan('2027-04-28', '2027-05-04');
    expect(across).toMatch(/Apr/);
    expect(across).toMatch(/May/);
    expect(formatSpan('2027-05-10', '2027-05-10')).toBe(formatDay('2027-05-10'));
  });

  it('keeps a day beside its month when a line breaks', () => {
    expect(keepDates('Prices for 28 Jun to 2 Jul')).toBe('Prices for 28\u00a0Jun to 2\u00a0Jul');
    expect(keepDates('Prices for Jun 28 to Jul 2')).toBe('Prices for Jun\u00a028 to Jul\u00a02');
  });

  it('writes months, lengths and clock times', () => {
    expect(formatMonth('2027-04')).toBe('April');
    expect(formatMonth('2027-04', 'long', true)).toBe('April 2027');
    expect(formatMonth('spring')).toBe('spring');
    expect([45, 60, 210, -1].map(formatMinutes)).toEqual(['45 min', '1 h', '3 h 30 min', 'unknown']);
    expect(formatClock(13 * 60 + 30)).toMatch(/^(1:30\sPM|13:30)$/);
    expect(formatClock(1560)).toBe(formatClock(120));
  });
});
