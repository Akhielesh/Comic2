import { describe, expect, it } from 'vitest';
import { openOn } from '../../../shared/trip/openingHours';
import { sampleTripBoard } from '../../../shared/trip/sample';
import { formatClock, formatDay } from './format';
import { formatSpans, hoursOn, parseHours } from './hours';

const nine = 540;
const five = 1020;
const events = sampleTripBoard().events;
// Monday 10 to Friday 14 May 2027.
const week = { start: '2027-05-10', nights: 4 };

describe('parseHours', () => {
  it('reads days, ranges, lists and "off"', () => {
    const w = parseHours('Mo-Fr 09:00-17:00; Sa,Su off')!;
    expect(w.days[0]).toEqual([{ from: nine, to: five }]);
    expect(w.days[5]).toEqual([]);
    expect(w.holiday).toBeUndefined();
    expect(parseHours('Tu-Su 12:00-22:00')!.days[0]).toEqual([]);
    expect(parseHours('Sa-Mo 10:00-12:00')!.days.map((d) => d.length)).toEqual([1, 0, 0, 0, 0, 1, 1]);
  });

  it('reads two openings a day, a later rule over an earlier one, and a comma before a day', () => {
    expect(parseHours('Mo-Sa 12:00-15:00, 19:00-23:00')!.days[2]).toEqual([{ from: 720, to: 900 }, { from: 1140, to: 1380 }]);
    expect(parseHours('Mo-Su 09:00-17:00; We 09:00-12:00')!.days[2]).toEqual([{ from: nine, to: 720 }]);
    expect(parseHours('Mo-Fr 09:00-17:00, Sa 10:00-14:00')!.days[5]).toEqual([{ from: 600, to: 840 }]);
    expect(parseHours('09:00-17:00')!.days.every((d) => d.length === 1)).toBe(true);
  });

  it('keeps a time past midnight on the evening it belongs to', () => {
    expect(parseHours('Fr 18:00-02:00')!.days[4]).toEqual([{ from: 1080, to: 1560 }]);
    expect(formatSpans([{ from: 1080, to: 1440 }])).toBe(`${formatClock(1080)} to midnight`);
    expect(formatSpans(parseHours('24/7')!.days[0])).toBe('all day');
  });

  it('gives up on anything it could read wrongly', () => {
    for (const raw of [undefined, '', 'by appointment', 'Apr-Oct 09:00-17:00', 'sunrise-sunset', 'Mo[1] 09:00-12:00', 'Mo-Fr 9am to 5pm', 'Mo-Fr 09:00-17:00 "ring first"', 'PH off', 'Mo-Fr 09:00+', '29:00-31:00']) {
      expect(parseHours(raw), String(raw)).toBeNull();
    }
  });
});

describe('hoursOn', () => {
  it('names the closed day by its date', () => {
    const v = hoursOn('Tu-Su 12:00-22:00', week, { events })!;
    expect(v.text).toBe(`Closed ${formatDay('2027-05-10', 'weekday')}. Other days ${formatClock(720)} to ${formatClock(1320)}`);
    expect(v.closed.map((d) => d.day)).toEqual(['2027-05-10']);
    expect(v.days).toHaveLength(5);
  });

  it('says it once when every day is the same', () => {
    expect(hoursOn('Mo-Su 10:00-18:00', week, { events })!.text).toMatch(/^Open every day you are here, /);
    expect(hoursOn('Sa,Su 10:00-18:00', week, { events })!.text).toBe('Closed on all your days here');
    expect(hoursOn('We 10:00-18:00', week, { events })!.text).toBe(`Open only ${formatDay('2027-05-12', 'weekday')}, ${formatClock(600)} to ${formatClock(1080)}`);
    expect(hoursOn('Tu 10:00-18:00', { start: '2027-05-10', nights: 0 }, { events })!.text).toBe('Closed on your day here');
  });

  it('warns when a public holiday falls on the days and the source says nothing about it', () => {
    const april = { start: '2027-04-24', nights: 2 };
    const silent = hoursOn('Mo-Su 10:00-18:00', april, { events })!;
    expect(silent.days[1]).toMatchObject({ day: '2027-04-25', holiday: 'Freedom Day', unsure: true });
    expect(silent.text).toMatch(/Freedom Day/);
    const closed = hoursOn('Mo-Su 10:00-18:00; PH off', april, { events })!;
    expect(closed.closed.map((d) => d.day)).toEqual(['2027-04-25']);
  });

  it('gives nothing for hours it cannot read', () => {
    expect(hoursOn('by appointment', week, { events })).toBeNull();
  });
});

it('reads a day the way the plan of the trip does', () => {
  // Saturday 24 April to Friday 30 April 2027, with a public holiday on the Sunday.
  const april = { start: '2027-04-24', nights: 6 };
  for (const text of ['Mo-Fr 09:00-17:00; Sa,Su off', 'Tu-Su 12:00-22:00; PH off', 'Fr 18:00-02:00', '24/7', 'Sa-Mo 10:00-12:00, We 10:00-20:00']) {
    const { days } = hoursOn(text, april, { events })!;
    expect(days.filter((d) => d.holiday).map((d) => d.day)).toEqual(['2027-04-25']);
    for (const { day, holiday, ...read } of days) expect(read).toEqual(openOn(text, day, !!holiday));
  }
  expect([hoursOn('by appointment', april, { events }), openOn('by appointment', april.start)]).toEqual([null, null]);
});
