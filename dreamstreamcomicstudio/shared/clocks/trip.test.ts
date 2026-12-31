import { describe, expect, it } from 'vitest';
import { addDays, awayWords, clockPart, dayPart, dueWords, openTodos, todosOf, tripDays, tripForecast, tripWords } from './trip';

const TODAY = '2026-10-15';
const say = { day: (d: string, today: string) => (d === addDays(today, 1) ? 'tomorrow' : d) };
const trip = (startDate: string, endDate?: string) => tripDays({ startDate, endDate }, TODAY)!;

describe('the days of a trip', () => {
  it('reads a date as a day on the calendar, whatever the time beside it', () => {
    expect(dayPart('2026-10-27T23:55:00-08:00')).toBe('2026-10-27');
    expect(dayPart('soon')).toBeNull();
    expect([clockPart('2026-10-27T09:15'), clockPart('2026-10-27'), clockPart('2026-10-27T00:00')]).toEqual(['09:15', null, null]);
  });
  it('knows before, during and after', () => {
    expect(trip('2026-10-27', '2026-11-03')).toMatchObject({ phase: 'before', away: 12, length: 8, day: 0 });
    expect(trip('2026-10-13', '2026-10-20')).toMatchObject({ phase: 'during', away: 0, day: 3 });
    expect(trip('2026-10-01', '2026-10-14')).toMatchObject({ phase: 'after' });
    // Without an end, or with one before the start, only the day itself is known.
    expect(trip('2026-10-15')).toMatchObject({ phase: 'during', length: 1, hasEnd: false });
    expect(trip('2026-10-27', '2026-10-20')).toMatchObject({ end: '2026-10-27', hasEnd: false });
    expect(tripDays({ startDate: 'next summer' }, TODAY)).toBeNull();
  });
  it('takes only the forecast days that fall into it', () => {
    const daily = [0, 1, 2, 3].map((n) => ({ date: addDays(TODAY, n) }));
    expect(tripForecast(daily, trip('2026-10-17', '2026-10-25'), TODAY).map((d) => d.date)).toEqual(['2026-10-17', '2026-10-18']);
    expect(tripForecast(daily, trip('2026-10-27'), TODAY)).toEqual([]);
  });
});

describe('what is left', () => {
  const list = [{ text: 'Finish packing', done: false }, { text: 'Book seats', done: true }, { text: 'Renew passport', by: '2026-10-12' }, { text: 'Buy a rail pass', by: '2026-10-20' }];
  it('puts the most pressing first and keeps what the person ticked', () => {
    expect(openTodos(todosOf(list)).map((t) => t.text)).toEqual(['Renew passport', 'Buy a rail pass', 'Finish packing']);
    expect(openTodos(todosOf(list, { 'Renew passport': true, 'Book seats': false })).map((t) => t.text)).toEqual(['Buy a rail pass', 'Finish packing', 'Book seats']);
    expect(todosOf([{ text: 'Call' }, { text: 'Call' }], {}, ['Water the plants']).map((t) => [t.key, Boolean(t.own)])).toEqual([['Call', false], ['Call#2', false], ['Water the plants', true]]);
    expect(todosOf(undefined)).toEqual([]);
  });
  it('says when and what, in every state', () => {
    const t = trip('2026-10-27', '2026-11-03');
    expect(tripWords('Kyoto', t, todosOf(list), TODAY, say)).toEqual({ lead: 'Kyoto is in 12 days.', rest: '3 of 4 things left, 1 late. First: renew passport, was due 2026-10-12.' });
    expect(tripWords('Kyoto', t, [], TODAY, say)).toEqual({ lead: 'Kyoto is in 12 days.', rest: '' });
    expect(tripWords('Kyoto', t, todosOf([{ text: 'Book seats', done: true }, { text: 'Pack', done: true }]), TODAY, say).rest).toBe('All 2 things on the list are done.');
    expect(tripWords('Kyoto', trip('2026-10-16'), [], TODAY, say).lead).toBe('Kyoto is tomorrow.');
    expect(tripWords('Kyoto', trip('2026-10-13', '2026-10-20'), [], TODAY, say)).toEqual({ lead: 'Day 3 of 8 in Kyoto.', rest: 'The last day is 2026-10-20.' });
    expect(tripWords('Kyoto', trip('2026-10-13', '2026-10-15'), [], TODAY, say).lead).toBe('Last day in Kyoto.');
    expect(tripWords('Kyoto', trip('2026-10-01', '2026-10-14'), todosOf(list), TODAY, say)).toEqual({ lead: 'Kyoto is over. It ended yesterday.', rest: '' });
  });
  it('writes far-off days as people do', () => {
    expect([0, 1, 59, 84, 213].map(awayWords)).toEqual(['today', 'tomorrow', 'in 59 days', 'in 12 weeks', 'in 7 months']);
    expect([dueWords(TODAY, TODAY, say), dueWords('2026-10-16', TODAY, say), dueWords('2026-10-14', TODAY, say)]).toEqual(['due today', 'due tomorrow', 'was due yesterday']);
  });
});
