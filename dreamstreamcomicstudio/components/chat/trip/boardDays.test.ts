import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData } from '../../../shared/trip/types';
import { tripView } from '../../../shared/trip/when';
import { askForDay, askForFit, askForFree, dayPlan, daysDraft, hopWords, type DayRow, type DayView } from './boardDays';
import { NO_EDITS } from './contract';

/** The plan before anybody wrote days 4 and 5, 7. */
const some = () => make((x) => { x.days = x.days.filter((d) => [1, 2, 3, 6].includes(d.n)); });
const make = (change?: (b: TripBoardData) => void): TripBoardData => {
  const b = sampleTripBoard();
  change?.(b);
  return b;
};
const plan = (start: string, nights = 6, b = make(), edits: Partial<typeof NO_EDITS> = {}) => dayPlan(b, tripView(b, { start, nights }), { ...NO_EDITS, ...edits });
/** The flight the plan goes by lands at ten in the morning. */
const tenOClock = (b: TripBoardData) => { b.legs[0].options[1].arrives = '2027-06-29T10:00'; };
const days = (rows: DayRow[]): DayView[] => rows.flatMap((r) => (r.kind === 'day' ? [r.day] : []));

describe('the plan on real dates', () => {
  it('gives every planned day its date and joins the days nobody planned', () => {
    const { rows, over } = plan('2027-05-10', 6, some());
    expect(rows.map((r) => (r.kind === 'day' ? `${r.day.n} ${r.day.date}` : `free ${r.from}-${r.to} ${r.dates.join(' ')}${r.homeDay ? ' home' : ''}`))).toEqual([
      '1 2027-05-10', '2 2027-05-11', '3 2027-05-12', 'free 4-5 2027-05-13 2027-05-14', '6 2027-05-15', 'free 7-7 2027-05-16 2027-05-16 home'
    ]);
    expect(over).toEqual([]);
  });

  it('moves with the slider: a kitchen shut on Mondays is a problem only when its day is a Monday', () => {
    const lunch = (start: string) => days(plan(start).rows)[1].items[1];
    expect(plan('2027-05-10').closed).toBe(0);
    expect(lunch('2027-05-10').hours?.closed).toBeUndefined();
    // Day 2 is Monday 10 May.
    expect(plan('2027-05-09').closed).toBe(1);
    expect(lunch('2027-05-09').hours).toMatchObject({ closed: true, text: expect.stringContaining('Closed on') });
  });

  it('names what no longer fits when the trip gets shorter', () => {
    const { over, rows } = plan('2027-05-10', 3);
    // Two nights are left for Lisbon and one for Porto; the way there and the way home stay.
    expect(days(rows).map((d) => `${d.n} ${d.day.title}`)).toEqual(['1 Fly to Lisbon', '2 Belém and the river', '3 On to Porto', '4 Home to Chicago']);
    expect(over.map((d) => d.title)).toEqual(['Sintra', 'A slow day in Alfama', 'A day in Porto']);
    expect(plan('2027-05-10', 3, some()).rows.at(-1)).toMatchObject({ kind: 'free', from: 3, to: 4, homeDay: false });
  });

  it('moves a day with its town when the trip gets longer, and the way home to the last day', () => {
    const { over, rows } = plan('2027-05-10', 9);
    expect(over).toEqual([]);
    expect(rows.map((r) => (r.kind === 'day' ? `${r.day.date} ${r.day.day.title}` : `free ${r.dates.join(' ')}`))).toEqual([
      '2027-05-10 Fly to Lisbon', '2027-05-11 Belém and the river', '2027-05-12 Sintra', '2027-05-13 A slow day in Alfama', 'free 2027-05-14 2027-05-15',
      '2027-05-16 On to Porto', '2027-05-17 A day in Porto', 'free 2027-05-18 2027-05-18', '2027-05-19 Home to Chicago'
    ]);
  });

  it('keeps what was put away one press from coming back, and out of the count of closed stops', () => {
    const { rows, closed } = plan('2027-05-09', 6, make(), { hidden: new Set(['food-1']) });
    const day = days(rows)[1];
    expect(day.items.map((i) => i.key)).toEqual(['sight-1']);
    expect(day.away.map((i) => i.key)).toEqual(['food-1']);
    expect(closed).toBe(0);
  });

  it('reads the facts from the thing the plan points at, and the way they picked for a leg', () => {
    const first = days(plan('2027-05-10').rows);
    expect(first[1].items[0]).toMatchObject({ key: 'sight-1', minutes: 60, kind: 'Landmark' });
    expect(first[1].items[0].name).toBeUndefined();
    expect(first[1].items[1].name).toBe('Sample vegetarian kitchen');
    expect(first[4].items[0].option?.key).toBe('train');
    expect(days(plan('2027-05-10', 6, make(), { picked: new Set(['bus']) }).rows)[4].items[0].option?.key).toBe('bus');
  });

  it('names the place to stay they picked, and no way that was measured from another one', () => {
    const NOTE = 'One place to stay here. Pick another and the plan still holds.';
    // The flight of the plan lands on day 2, so its bed is for that night.
    const NIGHT = 'The night before is on the way, so you need the room from day 2.';
    const board = make((b) => {
      const [own] = b.stays.filter((s) => s.placeKey === 'lisbon');
      b.stays.push({ ...own, key: 'stay-other', name: 'Other sample hotel' });
      b.days[1].items = [
        { key: 'a', part: 'morning', kind: 'stay', ref: own.key, title: own.name, note: NOTE },
        { key: 'b', part: 'morning', kind: 'sight', ref: 'sight-1', title: 'Belém Tower', hop: { mode: 'car', minutes: 18, km: 7.4 } },
        { key: 'c', part: 'midday', kind: 'food', ref: 'food-1', title: 'Lunch', hop: { mode: 'walk', minutes: 6, km: 0.4 } }
      ];
    });
    const own = board.days[1].items[0].ref!;
    const of = (picked: string[]) => days(plan('2027-05-10', 6, board, { picked: new Set(picked) }).rows)[1].items.map((i) => ({ key: i.key, title: i.title, note: i.note, hop: i.item.hop?.minutes }));
    expect(of([])[0]).toMatchObject({ key: own, note: `${NOTE} ${NIGHT}` });
    expect(of([])[1].hop).toBe(18);
    const [bed, tower, lunch] = of(['stay-other']);
    expect(bed).toEqual({ key: 'stay-other', title: 'Other sample hotel', note: NIGHT, hop: undefined });
    expect([tower.hop, lunch.hop]).toEqual([undefined, 6]);
    // Their own choice of the plan's place keeps its measured ways, and is no longer one of many.
    expect(of([own])[0]).toMatchObject({ key: own, note: NIGHT });
    expect(of([own])[1].hop).toBe(18);
  });

  it('says from which day the room is needed by the flight they take, not by the one the plan was made with', () => {
    const HOLDS = 'One place to stay here. Pick another and the plan still holds.';
    const DAWN = 'You land before dawn, so you need the room from day 1.';
    const board = make((b) => {
      const own = b.stays.find((s) => s.placeKey === 'lisbon')!;
      const [first, second] = b.legs[0].options;
      Object.assign(first, { departs: '2027-06-28T18:00', arrives: '2027-06-29T01:20' });
      Object.assign(second, { departs: '2027-06-28T20:00', arrives: '2027-06-29T10:00' });
      b.legs[0].options.push({ ...second, key: 'same-day', departs: '2027-06-28T06:00', arrives: '2027-06-28T20:00' });
      b.days[1].items = [{ key: 'a', part: 'morning', kind: 'stay', ref: own.key, title: own.name, note: `${HOLDS} ${DAWN}` }];
    });
    const note = (picked: string[]) => {
      const edits = { ...NO_EDITS, picked: new Set(picked) };
      const beds = days(dayPlan(board, tripView(board, { start: '2027-06-28', nights: 6 }, edits.picked), edits).rows).flatMap((d) => d.items.flatMap((i) => (i.stay?.placeKey === 'lisbon' ? [{ day: d.day.n, note: i.note }] : [])));
      expect(beds).toHaveLength(1);
      return beds[0];
    };
    const [night, day] = board.legs[0].options.map((o) => o.key);
    expect(note([night])).toEqual({ day: 2, note: `${HOLDS} ${DAWN}` });
    expect(note([day])).toEqual({ day: 2, note: `${HOLDS} The night before is on the way, so you need the room from day 2.` });
    // A flight that is there the same evening: the bed is on that day too.
    expect(note(['same-day'])).toEqual({ day: 1, note: HOLDS });
    // With a room of their own only the words about the night are left.
    expect(note([night, board.days[1].items[0].ref!])).toEqual({ day: 2, note: DAWN });
    expect(note(['same-day', board.days[1].items[0].ref!])).toEqual({ day: 1, note: undefined });
  });

  it('keeps the note of the plan to the way it was written for', () => {
    const board = make((b) => { const leg = b.legs.find((l) => l.key === b.days[0].items[0].ref)!; b.days[0].items[0].note = `${leg.options[0].name}, 9 h 5 min. You land the next day, local time.`; });
    const leg = board.legs.find((l) => l.key === board.days[0].items[0].ref)!;
    expect(leg.options.length).toBeGreaterThan(1);
    expect(days(plan('2027-05-10', 6, board).rows)[0].items[0].note ?? '').not.toContain(leg.options[0].name);
    expect(days(plan('2027-05-10', 6, board, { picked: new Set([leg.options[1].key]) }).rows)[0].items[0].note).toBeUndefined();
  });

  it('says a holiday on its day, and only in the place it is held', () => {
    expect(days(plan('2027-04-23').rows).map((d) => d.events.map((e) => e.name))).toEqual([[], [], ['Freedom Day'], [], [], [], []]);
    // The festival is Lisbon's. Day 1 is in the air, and from day 5 they are in Porto.
    expect(days(plan('2027-06-10').rows).map((d) => d.events.length)).toEqual([0, 1, 1, 1, 0, 0, 0]);
  });

  it('shows hours it cannot read as they were published', () => {
    const b = make((x) => { x.sights[0].hours = 'most days, ask first'; });
    expect(days(plan('2027-05-10', 6, b).rows)[1].items[0].hours).toEqual({ text: 'Hours as published: most days, ask first' });
  });
});

describe('what each day says of itself', () => {
  const on = (start: string, change?: (b: TripBoardData) => void, edits: Partial<typeof NO_EDITS> = {}) => days(plan(start, 6, make(change), edits).rows);

  it('is in the air on the first day when they land on the next', () => {
    const [first, second] = on('2027-06-28');
    expect(first.air).toEqual({ until: '2027-06-29' });
    expect(first.items[0].clock).toMatch(/next day$/);
    expect(second.air).toBeUndefined();
    // Something planned for the hours in the air cannot be done.
    expect(on('2027-06-28', (b) => { b.days[0].items.push({ key: 'd1-9', part: 'evening', kind: 'sight', ref: 'sight-1', title: 'Belém Tower' }); })[0].air).toMatchObject({ stuck: true });
  });

  it('keeps the clocks of a ticket for the day it was read for', () => {
    expect(on('2027-05-10')[0].items[0].clock).toBeUndefined();
    expect(on('2027-05-10').at(-1)!.items[0].clock).toBeUndefined();
    const home = on('2027-06-28', (b) => { b.legs[2].options[1].departs = '2027-07-04T15:25'; }).at(-1)!.items[0];
    // The plan said morning; the ticket knows better.
    expect(home).toMatchObject({ part: 'afternoon', clock: expect.any(String) });
  });

  it('suggests a time that fits the hours, the visit and the way between', () => {
    const { rows, timed } = plan('2027-06-28', 6, make(tenOClock));
    expect(timed).toBe(true);
    // They land at 10 in the morning, so the first thing in town is not at nine.
    const [tower, lunch] = days(rows)[1].items;
    expect(tower.time).toMatch(/^11:30 AM/);
    // An hour there and 18 minutes by car, to the next quarter of an hour.
    expect(lunch.time).toBe('1 PM');
    // Nobody knows when they land on dates without a ticket, so nothing is said about that day. The next one is known.
    expect(days(plan('2027-05-10').rows)[1].items.map((i) => i.time)).toEqual([undefined, undefined]);
    expect(days(plan('2027-05-10').rows)[2].items[0].time).toMatch(/^9 AM/);
  });

  it('begins no dinner before they land, also with a journey without a clock in between', () => {
    const late = make((b) => {
      b.legs[0].options.forEach((o) => { if (o.arrives) Object.assign(o, { departs: '2027-06-28T14:00', arrives: '2027-06-29T21:20' }); });
      const [, lunch] = b.days[1].items;
      b.days[1].items = [{ key: 'd2-0', part: 'morning', kind: 'travel', ref: 'leg-lis-opo', title: 'Train to Porto' }, { ...lunch, ref: 'food-2', hop: undefined, part: 'evening', title: 'Dinner in Porto' }];
    });
    const dinner = days(plan('2027-06-28', 6, late).rows)[1].items.find((i) => i.food)!;
    expect(dinner.time).toBeUndefined();
  });

  it('puts lunch at noon also when they land before they left', () => {
    const over = make((b) => {
      b.brief.stops[0].lng = -170;
      b.legs[0].options.forEach((o) => { if (o.arrives) Object.assign(o, { departs: '2027-06-28T13:00', arrives: '2027-06-28T02:05', minutes: 600 }); });
      b.days[0].items = [{ ...b.days[0].items[0], part: 'midday', note: undefined }, { ...b.days[1].items[1], key: 'd1-2', hop: undefined }];
      b.food[0].hours = undefined;
    });
    const lunch = days(plan('2027-06-28', 6, over).rows)[0].items.find((i) => i.food)!;
    expect(lunch.time).toMatch(/^12/);
  });

  it('sends nobody to a door before it opens, and says no time where the hours cannot be read', () => {
    const at = (hours: string) => days(plan('2027-06-28', 6, make((b) => { tenOClock(b); b.sights[0].hours = hours; })).rows)[1].items;
    // They could be there at half past eleven.
    expect(at('Daily 1PM-5PM')[0].time).toMatch(/^1 PM/);
    const [tower, lunch] = at('Apr-Oct 13:00-17:00');
    expect(tower.hours?.text).toBe('Hours as published: Apr-Oct 13:00-17:00');
    expect(tower.time).toBeUndefined();
    // Lunch still leaves room for the visit before it.
    expect(lunch.time).toBe('1 PM');
  });

  it('names the part of the day by the suggested hour, and never goes back', () => {
    const parts = (change?: (b: TripBoardData) => void) => on('2027-06-28', (b) => { tenOClock(b); change?.(b); })[1].items.map((i) => i.part);
    expect(parts()).toEqual(['morning', 'midday']);
    // Half an hour later at the tower, lunch is at half past one and that is the afternoon.
    expect(parts((b) => { b.sights[0].minutes = 90; })).toEqual(['morning', 'afternoon']);
    // Three hours at the tower: lunch is at three, and what has no hour of its own after it is not "midday" again.
    expect(parts((b) => {
      b.sights[0].minutes = 180;
      b.food[0].hours = undefined;
      b.days[1].items.push({ key: 'd2-3', part: 'midday', kind: 'free', title: 'A walk by the river' });
    })).toEqual(['morning', 'afternoon', 'afternoon']);
  });

  it('suggests nothing at a closed door, nor while the plan is a first order', () => {
    // Day 2 is a Monday.
    const b = make();
    const shut = days(plan('2027-05-09').rows)[1].items[1];
    expect(shut.hours?.closed).toBe(true);
    expect(shut.time).toBeUndefined();
    b.status = b.status.map((s) => (s.key === 'days' ? { ...s, state: 'working' } : s));
    expect(daysDraft(b)).toBe(true);
    expect(daysDraft(make())).toBe(false);
    expect(plan('2027-06-28', 6, b).timed).toBe(false);
  });

  it('says a meal once, before the name of the kitchen', () => {
    const [, , , slow] = on('2027-06-28', (b) => { b.days[3].items[1].title = 'Dinner: Sample vegetarian kitchen'; });
    expect(slow.items[1]).toMatchObject({ title: 'Sample vegetarian kitchen', meal: 'Dinner' });
    expect(slow.items[1].name).toBeUndefined();
  });
});

describe('words for the chat', () => {
  const b = make();
  const { rows } = plan('2027-05-10', 6, some());
  const [day] = days(rows).slice(1);

  it('says which trip, which day, what is on it, and that the rest stays', () => {
    const text = askForDay(b, day, 'slow it down');
    expect(text).toContain('Change day 2 of my trip "Lisbon and Porto"');
    expect(text).toContain('in Lisbon: slow it down.');
    expect(text).toContain('It has Belém Tower, Lunch in Chiado now.');
    expect(text).toContain('Keep the other days as they are.');
    expect(askForDay(b, day, 'What about rain?')).toContain('What about rain? It has');
  });

  it('asks for the free days, and for a plan that fits', () => {
    const free = rows.find((r) => r.kind === 'free') as Extract<DayRow, { kind: 'free' }>;
    expect(askForFree(b, free)).toContain('Plan days 4 to 5 of my trip');
    expect(askForFit(b, tripView(b, { start: '2027-05-10', nights: 1 }))).toContain('into 1 night,');
  });

  it('writes a hop with a sensible number of digits', () => {
    expect(hopWords({ mode: 'car', minutes: 18, km: 7.44 })).toBe('18 min by car, 7.4 km');
    expect(hopWords({ mode: 'train', minutes: 95, km: 28.6 })).toBe('1 h 35 min by train, 29 km');
    expect(hopWords({ mode: 'walk', minutes: 4, km: 0 })).toBe('4 min on foot');
  });
});
