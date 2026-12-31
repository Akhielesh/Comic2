import { describe, expect, it } from 'vitest';
import type { CalendarEventView } from '../../../../apiTypes';
import { aroundPlan, barsWith, changesOf, draftPlan, draftView, fitsAt } from './draft';
import { readPlans, startOfDay } from './model';

const at = (h: number, m = 0) => new Date(2027, 0, 14, h, m).toISOString();
const ev = (id: string, start: string, end: string, more: Partial<CalendarEventView> = {}): CalendarEventView => ({ id, title: id, start, end, responseStatus: 'accepted', ...more });
const day = startOfDay(Date.parse(at(12)));

describe('a proposed plan', () => {
  it('stands where the calendar will put it', () => {
    // Without an offset the time is one in the event's own zone; without an end it lasts an hour.
    expect(draftView({ title: 'Call', start: '2027-01-14T15:00', timeZone: 'America/New_York' }, 'd')).toMatchObject({ start: '2027-01-14T20:00:00.000Z', end: '2027-01-14T21:00:00.000Z' });
    expect(draftPlan({ title: 'Trip', start: '2027-01-14', allDay: true }, 'd')).toMatchObject({ allDay: true });
    expect(draftPlan({ title: 'Some day' }, 'd')).toBeNull();
  });

  it('knows what it lies on and what is around it', () => {
    const others = readPlans([ev('a', at(9), at(10)), ev('b', at(13), at(14)), ev('c', at(16), at(17)), ev('off', at(11), at(12), { responseStatus: 'declined' })]);
    const free = aroundPlan(draftPlan({ title: 'New', start: at(11), end: at(12) }, 'd')!, others);
    expect(free.clashes).toHaveLength(0);
    expect([free.before?.id, free.after?.id]).toEqual(['a', 'b']);
    const clash = aroundPlan(draftPlan({ title: 'New', start: at(13, 30), end: at(14, 30) }, 'd')!, others);
    expect(clash.clashes.map((c) => c.minutes)).toEqual([30]);
    expect(barsWith(others, [draftPlan({ title: 'New', start: at(11), end: at(12) }, 'd')!], day, {}).filter((b) => b.fresh).map((b) => b.id)).toEqual(['d']);
  });

  it('offers other times of that day that are free, nearest first and in order', () => {
    const others = readPlans([ev('a', at(9), at(12)), ev('b', at(13), at(14))]);
    const plan = draftPlan({ title: 'New', start: at(13), end: at(14) }, 'd')!;
    expect(fitsAt(plan, others, 0).map((t) => new Date(t).getHours())).toEqual([12, 14, 15]);
    // Nothing in the past.
    expect(fitsAt(plan, others, Date.parse(at(14, 20))).every((t) => t > Date.parse(at(14, 20)))).toBe(true);
    expect(fitsAt(draftPlan({ title: 'Long', start: at(8), end: at(20) }, 'd')!, others, 0)).toEqual([]);
  });

  it('says what a change does, and nothing about what stays', () => {
    const before = ev('a', at(9), at(10), { title: 'Review', location: 'Room 4', attendees: [{ email: 'me@example.org', self: true }, { email: 'dana@example.org' }, { email: 'lee@example.org' }] });
    expect(changesOf({ title: 'Review', location: 'Room 4' }, before)).toEqual([]);
    const said = changesOf({ start: at(11), end: at(12), location: 'Room 5', attendees: ['dana@example.org', 'ines@example.org'] }, before);
    expect(said.map((c) => c.what)).toEqual(['When', 'Where', 'Guests']);
    expect(said[1]).toEqual({ what: 'Where', was: 'Room 4', now: 'Room 5' });
    expect(said[2].now).toBe('ines@example.org is invited. lee@example.org is taken off');
    // Without the plan as it is now, only what is asked for can be said.
    expect(changesOf({ title: 'New name' })).toEqual([{ what: 'Name', now: 'New name' }]);
  });
});
