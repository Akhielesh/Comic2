import { describe, expect, it } from 'vitest';
import { dayLine, momentAt, readClock, type LineStop } from './dayLine';
import { openOn, readOpenWeek } from './openingHours';

// 22 October 2026 is a Thursday.
const DAY = '2026-10-22';
const kinds = (stops: LineStop[], opts: Parameters<typeof dayLine>[1] = {}) => dayLine(stops, { date: DAY, ...opts }).map((s) => s.clashes);

describe('the clock', () => {
  it('reads what people write and nothing else', () => {
    expect(['14:05', '2:05 PM', '9 am', '12 am', '12:30 pm', '7', 'noon', '25:00', undefined].map(readClock)).toEqual([845, 845, 540, 0, 750, null, null, null, null]);
  });
});

describe('a day as a line', () => {
  it('fills in a missing time from the stop before and the way, and says that it did', () => {
    const [a, b] = dayLine([{ name: 'A', time: '09:00', durationMin: 60 }, { name: 'B', way: { minutes: 20 } }]);
    expect(a).toMatchObject({ at: 540, until: 600, leave: 600, given: true });
    expect(b).toMatchObject({ at: 620, given: false, until: null });
  });
  it('never makes up a length: with none given, a stop has no end', () => {
    const [a, b] = dayLine([{ name: 'A', time: '09:00' }, { name: 'B' }]);
    expect(a.until).toBeNull();
    expect(b.at).toBeNull();
  });
  it('knows that half past midnight belongs to the evening before', () => {
    expect(dayLine([{ name: 'Bar', time: '22:00' }, { name: 'Night bus', transport: { depart: '00:30', arrive: '01:10' } }])[1]).toMatchObject({ at: 1470, until: 1510 });
  });
  it('says when the way takes longer than the time there is', () => {
    expect(kinds([{ name: 'A', time: '09:00', durationMin: 60 }, { name: 'B', time: '10:10', way: { minutes: 25 } }])[1]).toEqual([{ kind: 'tight', minutes: 15, way: 25 }]);
  });
  it('holds each visit against the hours of that day', () => {
    expect(kinds([{ name: 'A', time: '09:00', hours: 'Th off; Mo-We 10:00-17:00' }])[0]).toEqual([{ kind: 'closed' }]);
    expect(kinds([{ name: 'A', time: '09:00', hours: 'Mo-Su 10:00-17:00' }])[0]).toEqual([{ kind: 'opens', at: 600 }]);
    expect(kinds([{ name: 'A', time: '16:30', durationMin: 60, hours: 'Mo-Su 10:00-17:00' }])[0]).toEqual([{ kind: 'shuts', at: 1020, minutes: 30 }]);
    expect(kinds([{ name: 'A', time: '18:00', hours: 'Mo-Su 10:00-17:00' }])[0]).toEqual([{ kind: 'shut', at: 1020 }]);
    expect(kinds([{ name: 'A', time: '14:00', hours: 'Mo-Su 11:30-14:30,18:00-22:00' }])[0]).toEqual([]);
    // A form that cannot be read, or no date: nothing is claimed.
    expect(kinds([{ name: 'A', time: '18:00', hours: 'Apr-Sep Mo-Su 10:00-17:00' }])[0]).toEqual([]);
    expect(kinds([{ name: 'A', time: '18:00', hours: 'Mo-Su 10:00-17:00' }], { date: undefined })[0]).toEqual([]);
  });
});

describe('running late', () => {
  const stops: LineStop[] = [
    { name: 'Museum', time: '09:00', durationMin: 90 },
    { name: 'Market', time: '11:00', durationMin: 60, way: { minutes: 15 } },
    { name: 'Lunch', time: '12:30', durationMin: 60, booked: true, way: { minutes: 15 } },
    { name: 'Garden', time: '14:00', way: { minutes: 10 }, hours: 'Mo-Su 09:00-14:10' }
  ];
  it('uses up the free minutes first, so ten minutes move nothing', () => {
    expect(dayLine(stops, { late: { from: 0, minutes: 10 } }).map((s) => s.at)).toEqual([540, 660, 750, 840]);
  });
  it('moves what can wait and says what cannot', () => {
    const late = dayLine(stops, { date: DAY, late: { from: 0, minutes: 60 } });
    // Out at 11:30, at the market 11:45 instead of 11:00, and at the table half an hour after its time.
    expect(late.map((s) => s.at)).toEqual([540, 705, 750, 850]);
    expect(late[2].clashes).toEqual([{ kind: 'late', minutes: 30 }]);
    expect(late[3].clashes).toEqual([{ kind: 'shut', at: 850 }]);
    expect(late[1].planned).toBe(660);
  });
  it('can start with the first stop', () => {
    expect(dayLine(stops, { late: { from: -1, minutes: 30 } }).slice(0, 2).map((s) => s.at)).toEqual([570, 675]);
  });
  it('moves a day with no lengths as a whole', () => {
    expect(dayLine([{ name: 'A', time: '09:00' }, { name: 'B', time: '11:00' }, { name: 'C', time: '13:00' }], { late: { from: 0, minutes: 20 } }).map((s) => s.at)).toEqual([540, 680, 800]);
  });
});

describe('where in the day it is', () => {
  const slots = dayLine([{ name: 'A', time: '09:00' }, { name: 'B', time: '11:00', durationMin: 30 }]);
  it('knows before, during and over', () => {
    expect(momentAt(slots, 500)).toEqual({ state: 'before', here: null, next: 0 });
    expect(momentAt(slots, 600)).toEqual({ state: 'during', here: 0, next: 1 });
    expect(momentAt(slots, 680)).toEqual({ state: 'during', here: 1, next: null });
    expect(momentAt(slots, 691)).toEqual({ state: 'over', here: null, next: null });
    expect(momentAt(dayLine([{ name: 'A' }]), 600).state).toBe('unknown');
  });
});

describe('published hours', () => {
  it('reads the simple forms only', () => {
    expect(readOpenWeek('Mo-Fr 09:00-17:00, Sa 10:00-14:00')!.days.map((d) => d.length)).toEqual([1, 1, 1, 1, 1, 1, 0]);
    expect(readOpenWeek('24/7')!.days[6]).toEqual([{ from: 0, to: 1440 }]);
    expect(readOpenWeek('Fr-Mo 18:00-02:00')!.days[0]).toEqual([{ from: 1080, to: 1560 }]);
    for (const raw of ['sunrise-sunset', 'Mo-Fr by appointment', 'Dec 25 off', '', undefined]) expect(readOpenWeek(raw)).toBeNull();
  });
  it('reads the same hours in the words of a travel guide', () => {
    const same = (guide: string, map: string) => expect(readOpenWeek(guide), guide).toEqual(readOpenWeek(map));
    same('Daily 10:00-16:00', 'Mo-Su 10:00-16:00');
    same('daily 9AM-5:30PM', 'Mo-Su 09:00-17:30');
    same('10:00–18:00 daily.', 'Mo-Su 10:00-18:00');
    same('M-F 9AM-5PM, Sa Su closed', 'Mo-Fr 09:00-17:00; Sa Su off');
    same('M-F 9AM-5PM', 'Mo-Fr 09:00-17:00');
    same('Tu-Su 10 a.m.-noon, W closed', 'Tu-Su 10:00-12:00; We off');
    same('Monday-Friday: 08:30-16:00; Sat 10:00-14:00', 'Mo-Fr 08:30-16:00; Sa 10:00-14:00');
    same('6PM-midnight', '18:00-24:00');
    same('Daily 24 hours', '24/7');
    expect(readOpenWeek('Daily 10:00-16:00')).not.toBeNull();
    expect(readOpenWeek('M-F 9AM-5PM')!.days.map((d) => d.length)).toEqual([1, 1, 1, 1, 1, 0, 0]);
    // More than days and times is still nobody's to guess.
    for (const raw of ['Daily 9AM-5PM, last entry 4PM', 'Daily dawn-dusk', 'Apr-Oct daily 10:00-16:00', 'M-F by appointment', '9-5', 'Daily from 10:00']) expect(readOpenWeek(raw), raw).toBeNull();
  });
  it('does not guess the half of the day the other time belongs to', () => {
    for (const raw of ['Tu-Su 1:00-5:00PM', 'Daily 8:30-11:30AM, 1:00-4:30PM', 'Daily 6:00–10:30PM', 'Daily 9AM-5', 'Daily 9:00-5:00', 'Daily 10:00-5:00']) expect(readOpenWeek(raw), raw).toBeNull();
    // A clock of 24 hours says it: nine to noon, and a bar that closes at two at night.
    expect(readOpenWeek('Daily 9:00-12:00')!.days[0]).toEqual([{ from: 540, to: 720 }]);
    expect(readOpenWeek('Daily 18:00-2:00')!.days[0]).toEqual([{ from: 1080, to: 1560 }]);
    expect(readOpenWeek('Mo-Su 10:00-02:00')!.days[0]).toEqual([{ from: 600, to: 1560 }]);
  });
  it('takes the holiday rule on a holiday, and is not sure without one', () => {
    expect(openOn('Mo-Su 09:00-17:00; PH off', DAY, true)).toEqual({ spans: [] });
    expect(openOn('Mo-Su 09:00-17:00', DAY, true)).toEqual({ spans: [{ from: 540, to: 1020 }], unsure: true });
  });
});
