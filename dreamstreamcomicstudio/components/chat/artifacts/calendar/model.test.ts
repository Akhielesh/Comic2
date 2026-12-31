import { describe, expect, it } from 'vitest';
import type { CalendarEventView } from '../../../../apiTypes';
import { barsOn, busyMinutes, clashesIn, farPlace, guestWords, hoursFor, leavingFor, longestFree, nameList, named, papersOf, plansOn, readPlans, rowsOf, span, timesOf, upcoming, videoOf, wayKey, wordsOf } from './model';

const at = (h: number, m = 0, day = 14) => new Date(2027, 0, day, h, m).toISOString();
const ev = (id: string, from: string, to: string, more: Partial<CalendarEventView> = {}): CalendarEventView => ({ id, title: id, start: from, end: to, ...more });
const day = new Date(2027, 0, 14).getTime();

describe('a day of the calendar', () => {
  it('keeps a day without a clock on its own date, wherever the calendar is', () => {
    const [p] = readPlans([ev('launch', '2027-01-14T00:00:00.000Z', '2027-01-15T00:00:00.000Z', { allDay: true })]);
    expect(p.start).toBe(day);
    expect(plansOn([p], day).whole).toHaveLength(1);
    expect(timesOf(p)).toBe('All day');
  });

  it('finds what lies on top of what, and leaves out what takes no time', () => {
    const plans = readPlans([ev('a', at(9), at(10, 30)), ev('b', at(10), at(11)), ev('c', at(10), at(11), { responseStatus: 'declined' }), ev('d', at(9), at(17), { free: true })]);
    expect(clashesIn(plans).map((c) => [c.a.id, c.b.id, c.minutes])).toEqual([['a', 'b', 30]]);
    expect(barsOn(plans, day).find((b) => b.id === 'b')?.clash).toEqual([600, 630]);
    expect(busyMinutes(plans, day)).toBe(120);
    expect([...rowsOf(barsOn(readPlans([ev('a', at(9), at(10, 30)), ev('b', at(10), at(11)), ev('e', at(10, 30), at(12))]), day)).values()]).toEqual([0, 1, 0]);
  });

  it('holds a plan over midnight to each of its days', () => {
    const plans = readPlans([ev('night', at(23), at(1, 0, 15))]);
    expect(barsOn(plans, day)[0]).toMatchObject({ from: 1380, to: 1440 });
    expect(barsOn(plans, new Date(2027, 0, 15).getTime())[0]).toMatchObject({ from: 0, to: 60 });
  });

  it('says when to leave, and who is in the way', () => {
    const plans = readPlans([ev('talk', at(9), at(9, 50)), ev('dentist', at(10), at(11), { location: 'Harbour Street 5' }), ev('lunch', at(12), at(13), { location: 'harbour street, 5' })]);
    const ways = { [wayKey('Harbour Street 5')]: 25 };
    expect(leavingFor(plans[1], plans, ways)).toMatchObject({ minutes: 25, at: new Date(2027, 0, 14, 9, 35).getTime(), late: { short: 15 } });
    expect(leavingFor(plans[2], plans, ways)).toBeNull();
    expect(leavingFor(plans[1], plans, {})).toBeNull();
  });

  it('knows a room and a call from a place to travel to', () => {
    expect(farPlace(ev('x', '', '', { location: 'Room 4' }))).toBeNull();
    expect(farPlace(ev('x', '', '', { location: 'https://zoom.us/j/1' }))).toBeNull();
    expect(farPlace(ev('x', '', '', { location: 'Quayside Library' }))).toBe('Quayside Library');
    expect(videoOf(ev('x', '', '', { description: 'Join: <a href="https://zoom.us/j/12?pwd=a">here</a>' }))).toBe('https://zoom.us/j/12?pwd=a');
    expect(videoOf(ev('x', '', '', { hangoutLink: 'javascript:alert(1)' }))).toBeNull();
  });

  it('draws the working day, and what sticks out of it', () => {
    expect(hoursFor([])).toEqual([540, 1080]);
    expect(hoursFor([{ from: 480, to: 1210, way: 25 }])).toEqual([420, 1260]);
  });

  it('finds the longest free stretch that is left', () => {
    const plans = readPlans([ev('a', at(10), at(11)), ev('b', at(14), at(15)), ev('c', at(14, 30), at(16))]);
    expect(longestFree(plans, day, day)).toEqual([660, 840]);
    expect(longestFree(plans, day, new Date(2027, 0, 14, 13, 5).getTime())).toEqual([960, 1080]);
    expect(longestFree(plans, day, new Date(2027, 0, 14, 17, 30).getTime())).toBeNull();
    expect(named('Lunch')).toBe('Lunch');
    expect(named('اجتماع')).toBe('\u2068اجتماع\u2069');
  });

  it('knows what is on now, what is next and what comes then', () => {
    const plans = readPlans([ev('a', at(9), at(10)), ev('b', at(11), at(12)), ev('x', at(11), at(12), { responseStatus: 'declined' }), ev('c', at(14), at(15))]);
    const u = upcoming(plans, new Date(2027, 0, 14, 9, 30).getTime());
    expect([u.running?.id, u.next?.id, u.then?.id]).toEqual(['a', 'b', 'c']);
    expect(upcoming([], day)).toEqual({ running: null, next: null, then: null });
  });

  it('reads files, links and words out of an event', () => {
    const e = ev('x', '', '', { files: [{ title: 'Agenda', url: 'https://files.example.org/a' }], description: 'See <a href="https://plan.example.org/x?a=1&amp;b=2">the plan</a>.<br>Call: https://meet.google.com/abc and https://notes.example.org/1.' });
    expect(papersOf(e)).toEqual([
      { title: 'Agenda', url: 'https://files.example.org/a', file: true }, { title: 'the plan', url: 'https://plan.example.org/x?a=1&b=2', file: false }, { title: 'notes.example.org', url: 'https://notes.example.org/1', file: false }
    ]);
    expect(wordsOf({ ...e, description: '<p>One</p><ul><li>Two &amp; three</li></ul>' })).toBe('One\n- Two & three');
  });

  it('says people and lengths in words', () => {
    expect(nameList(['A', 'B', 'C'])).toBe('A, B and C');
    expect(nameList(['A', 'B', 'C', 'D', 'E'])).toBe('A, B and 3 more');
    expect(guestWords(ev('x', '', '', { attendees: [{ email: 'me@x.org', self: true }, { email: 'dana.petrov@example.org' }] }))).toBe('with Dana');
    expect([span(39), span(60), span(90), span(4320)]).toEqual(['39 min', '1 hour', '1 h 30 min', '3 days']);
  });
});
