import { describe, expect, it } from 'vitest';
import { busyIntervals, describeSlot, findFreeSlots, subtractBusy, zonedDate, zonedToUtc } from './freeTime';

const NY = 'America/New_York';

describe('time-zone helpers', () => {
  it('maps wall clock to UTC across DST', () => {
    // Summer (EDT, UTC-4) and winter (EST, UTC-5).
    expect(new Date(zonedToUtc(2026, 7, 1, 9, 0, NY)).toISOString()).toBe('2026-07-01T13:00:00.000Z');
    expect(new Date(zonedToUtc(2026, 12, 1, 9, 0, NY)).toISOString()).toBe('2026-12-01T14:00:00.000Z');
  });
  it('reads the local date of an instant', () => {
    expect(zonedDate(Date.parse('2026-12-03T03:00:00Z'), NY)).toMatchObject({ y: 2026, m: 12, d: 2, weekday: 3 });
  });
});

describe('busyIntervals', () => {
  it('ignores declined, cancelled and ordinary all-day events; keeps time off', () => {
    const busy = busyIntervals(
      [
        { start: '2026-12-03T14:00:00Z', end: '2026-12-03T15:00:00Z' },
        { start: '2026-12-03T14:30:00Z', end: '2026-12-03T16:00:00Z' },
        { start: '2026-12-03T18:00:00Z', end: '2026-12-03T19:00:00Z', responseStatus: 'declined' },
        { start: '2026-12-03T20:00:00Z', end: '2026-12-03T21:00:00Z', status: 'cancelled' },
        { start: '2026-12-07', end: '2026-12-08', allDay: true, title: 'Mom’s birthday' },
        { start: '2026-12-04', end: '2026-12-05', allDay: true, title: 'Out of office' }
      ],
      0,
      NY
    );
    expect(busy).toEqual([
      [Date.parse('2026-12-03T14:00:00Z'), Date.parse('2026-12-03T16:00:00Z')],
      [zonedToUtc(2026, 12, 4, 0, 0, NY), zonedToUtc(2026, 12, 5, 0, 0, NY)]
    ]);
  });
});

describe('findFreeSlots', () => {
  const from = Date.parse('2026-12-02T20:10:00Z'); // Wed 3:10 PM in New York
  const events = [
    { start: '2026-12-03T14:00:00Z', end: '2026-12-03T15:00:00Z', title: 'Standup' }, // Thu 9–10
    { start: '2026-12-03T18:00:00Z', end: '2026-12-03T19:30:00Z', title: 'Lunch' }, // Thu 1–2:30
    { start: '2026-12-04', end: '2026-12-05', allDay: true, title: 'Vacation' } // Fri off
  ];

  it('finds working-hours gaps in the calendar zone, skipping weekends and time off', () => {
    const slots = findFreeSlots(events, { timeZone: NY, from, to: from + 6 * 86_400_000 });
    expect(slots.map((s) => describeSlot(s, NY))).toEqual([
      'Wed, Dec 2 · 3:15 PM – 6:00 PM (2h 45m)',
      'Thu, Dec 3 · 10:00 AM – 1:00 PM (3h)',
      'Thu, Dec 3 · 2:30 PM – 6:00 PM (3h 30m)',
      'Mon, Dec 7 · 9:00 AM – 6:00 PM (9h)',
      'Tue, Dec 8 · 9:00 AM – 3:10 PM (6h 10m)'
    ]);
  });

  it('honours the minimum length, custom hours, weekends and buffers', () => {
    const slots = findFreeSlots(events, {
      timeZone: NY,
      from,
      to: from + 2 * 86_400_000,
      dayStart: '08:00',
      dayEnd: '12:00',
      minMinutes: 90,
      bufferMinutes: 15
    });
    // Thu 8:00–8:45 is too short (buffer before standup); 10:15–12:00 fits.
    expect(slots.map((s) => describeSlot(s, NY))).toEqual(['Thu, Dec 3 · 10:15 AM – 12:00 PM (1h 45m)']);
    const weekend = findFreeSlots([], { timeZone: NY, from: Date.parse('2026-12-05T14:00:00Z'), to: Date.parse('2026-12-06T23:00:00Z'), weekdaysOnly: false });
    expect(weekend.length).toBe(2);
  });
});

describe('subtractBusy', () => {
  it('takes a just-booked event out of a slot found earlier, keeping the remainder', () => {
    const slots = [{ start: '2026-12-03T15:00:00Z', end: '2026-12-03T18:00:00Z' }];
    const booked = [{ start: '2026-12-03T15:00:00Z', end: '2026-12-03T16:00:00Z', title: 'Gym' }];
    expect(subtractBusy(slots, booked)).toEqual([{ start: '2026-12-03T16:00:00.000Z', end: '2026-12-03T18:00:00.000Z', minutes: 120 }]);
    // Booked in the middle: two pieces. Fully booked: gone. Slivers under 15 min: dropped.
    expect(subtractBusy(slots, [{ start: '2026-12-03T16:00:00Z', end: '2026-12-03T17:00:00Z' }]).map((s) => s.minutes)).toEqual([60, 60]);
    expect(subtractBusy(slots, [{ start: '2026-12-03T14:00:00Z', end: '2026-12-03T19:00:00Z' }])).toEqual([]);
    expect(subtractBusy(slots, [{ start: '2026-12-03T15:10:00Z', end: '2026-12-03T18:00:00Z' }])).toEqual([]);
  });
});
