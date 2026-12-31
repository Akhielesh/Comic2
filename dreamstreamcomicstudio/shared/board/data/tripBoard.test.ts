// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../trip/sample';
import { emptyTripBoard, type TripBoardData } from '../../trip/types';
import { mergeDatasets, stampRows } from './rows';
import { blankData, isEmptyDataset, safeDataset } from './shapes';
import { summarizeDataset } from './summarize';
import { tripMoney } from './trip';
import { endOf, stopWhen, tripView } from '../../trip/when';
import { datesOf, findMarks, fitTripBoard, isFinished, pickedNames, readTripBoard, researchOf, stopOnDay, takeResearch, toggleHidden, togglePick, tripFacts, tripItems, tripLine, tripPlaces, writeTripNote } from './tripBoard';
import { picksToTrip, savedWords } from './tripPicks';
import type { Dataset, DatasetOf, TripBoardSaved, TripData } from './types';

const board = (over: (b: TripBoardData) => void = () => undefined): TripBoardData => {
  const b = sampleTripBoard();
  over(b);
  return b;
};
const saved = (b = board()): TripBoardSaved => takeResearch(blankData('tripboard'), b);
const chose = (d: TripBoardSaved, start: string, nights: number): TripBoardSaved => ({ ...d, choices: [{ id: 'when', start, nights }] });
const set = (data: TripBoardSaved, updatedAt = '2027-01-01T00:00:00.000Z', more: Partial<Dataset> = {}): DatasetOf<'tripboard'> => ({ id: 'ds1', kind: 'tripboard', title: 'Lisbon and Porto', data, rev: 1, updatedAt, ...more }) as DatasetOf<'tripboard'>;
const pick = (d: TripBoardSaved, ...keys: string[]) => keys.reduce((x, k) => togglePick(x, researchOf(x)!, k).data, d);
const noon = (day: string) => new Date(`${day}T12:00:00`);

describe('a saved trip', () => {
  it('is empty until something was researched, and survives being stored', () => {
    expect(isEmptyDataset(set(blankData('tripboard')))).toBe(true);
    const d = set(pick(saved(), 'stay-1'));
    expect(isEmptyDataset(d)).toBe(false);
    const back = safeDataset(JSON.parse(JSON.stringify({ ...d, data: { ...d.data, picks: [...d.data.picks, { id: 'x' }, null], later: { kept: 1 } } })))!;
    expect(back.data).toEqual({ ...d.data, later: { kept: 1 } });
  });
  it('reads only research it can draw, and fills in the lists an older run did not have', () => {
    const { gaps: _gaps, ...old } = board();
    expect(readTripBoard(old)!.gaps).toEqual([]);
    expect([readTripBoard({ ...board(), v: 2 }), readTripBoard({ ...board(), brief: null }), readTripBoard('x')]).toEqual([null, null, null]);
    const d = saved();
    expect(researchOf({ research: [...d.research, { id: 'new', asOf: '2028-01-01', payload: { v: 2 } as unknown as TripBoardData }] })!.runId).toBe('sample-run');
    expect(isFinished(board())).toBe(true);
    expect(isFinished(emptyTripBoard(board().brief, { tripId: 't', runId: 'r', asOf: '' }))).toBe(false);
  });
});

describe('the dates', () => {
  it('are the person\'s once they moved them, their question\'s when it had them, and otherwise nobody\'s', () => {
    const open = saved();
    expect(datesOf(open, board().brief)).toEqual({ when: { start: '2027-06-28', nights: 6 }, from: 'open' });
    expect(datesOf(saved(), { ...board().brief, start: '2027-05-04' })).toEqual({ when: { start: '2027-05-04', nights: 6 }, from: 'asked' });
    expect(datesOf(chose(open, '2027-06-15', 5), board().brief)).toEqual({ when: { start: '2027-06-15', nights: 5 }, from: 'you' });
  });
  it('stay when the trip is planned again, unless the new window cannot hold them or other dates were asked for', () => {
    const d = chose(saved(), '2027-06-15', 5);
    const again = (over: Partial<TripBoardData['brief']>) => takeResearch(d, board((b) => { b.runId = 'run-2'; b.asOf = '2027-01-05T00:00:00.000Z'; Object.assign(b.brief, over); }));
    expect(again({}).choices).toHaveLength(1);
    expect(again({}).research.map((r) => r.id)).toEqual(['run-2']);
    expect(again({ windowFrom: '2027-09-01' }).choices).toEqual([]);
    expect(again({ nights: 9 }).choices).toEqual([]);
    expect(again({ start: '2027-06-20' }).choices).toEqual([]);
  });
});

describe('marks', () => {
  it('pick, put away and note, each taken back the same way', () => {
    let d = pick(saved(), 'sight-1');
    expect([...findMarks(d, board()).picked]).toEqual(['sight-1']);
    // Put away is not picked.
    const away = toggleHidden(d, board(), 'sight-1');
    expect(away.label).toBe('Put away Bel\u00e9m Tower');
    expect([findMarks(away.data, board()).picked.size, [...findMarks(away.data, board()).hidden]]).toEqual([0, ['sight-1']]);
    expect(togglePick(away.data, board(), 'sight-1').data.hidden).toEqual([]);
    d = writeTripNote(d, board(), 'd2', '  Lunch by the river  ').data;
    expect(findMarks(d, board()).notes).toEqual({ d2: 'Lunch by the river' });
    expect(writeTripNote(d, board(), 'd2', ' ').data.notes).toEqual([]);
    expect(pick(d, 'sight-1').picks).toEqual([]);
  });
  it('keeps one way for a journey and one bed for a stop, and as many places to see as they like', () => {
    const two = board((b) => { b.stays.push({ ...b.stays[0], key: 'stay-2', name: 'Another guesthouse' }); });
    const d = pick(saved(two), 'train', 'bus', 'stay-1', 'stay-2', 'sight-1', 'sight-2');
    expect([...findMarks(d, two).picked]).toEqual(['bus', 'stay-2', 'sight-1', 'sight-2']);
  });
  it('follow the thing, not its key, when the trip is planned again', () => {
    const d = writeTripNote(pick(saved(), 'sight-1', 'stay-1'), board(), 'food-1', 'Ask about nuts').data;
    const next = board((b) => {
      b.runId = 'run-2';
      // The keys were given out in another order, one name is spelled differently and one hotel is gone.
      [b.sights[0].key, b.sights[1].key] = ['sight-2', 'sight-1'];
      b.sights[0].name = 'Belem tower';
      b.stays[0].name = 'Somewhere else';
    });
    const now = findMarks(takeResearch(d, next), next);
    expect([...now.picked]).toEqual(['sight-2']);
    expect(now.notes).toEqual({ 'food-1': 'Ask about nuts' });
    expect(now.lost.picks.map((p) => p.title)).toEqual(['Sample guesthouse in Alfama']);
  });
  it('gives two things of the same name an identity each', () => {
    const twins = board((b) => { b.food.push({ ...b.food[0], key: 'food-9' }); });
    const what = [tripItems(twins).get('food-1')!.what, tripItems(twins).get('food-9')!.what];
    expect(new Set(what).size).toBe(2);
  });
});

describe('marks on flights of one airline', () => {
  const OUT = 'fly-stop';
  /** The way out with these flights in it, all of one airline: key, number, hour, price and the source its ticket stands on. */
  const flights = (list: [string, string, string, number, string?][], homes: [string, string, string][] = []) => board((b) => {
    const like = b.legs[0].options.find((o) => o.key === OUT)!;
    b.legs[0].options = list.map(([key, number, hour, low, src = `s-${key}`]) => ({ ...like, key, name: 'Sample Air', flights: [number], departs: `2027-06-28T${hour}`, arrives: '2027-06-29T09:00', src: [src], price: { ...like.price!, low, src: [src] } }));
    const home = b.legs.find((l) => l.to === b.brief.origin!.key)!;
    if (homes.length) home.options = homes.map(([key, number, src]) => ({ ...like, key, name: 'Sample Air', flights: [number], departs: '2027-07-04T10:00', arrives: '2027-07-04T18:00', withOut: true as const, price: undefined, src: [src] }));
  });
  const again = (b: TripBoardData) => ({ ...b, runId: 'run-2', asOf: '2027-01-05T00:00:00.000Z' });
  const before = flights([['a', 'SA1', '08:00', 500], ['b', 'SA2', '18:00', 700]]);
  const after = again(flights([['a', 'SA1', '08:00', 500], ['c', 'SA3', '12:00', 600], ['b', 'SA2', '18:00', 700]]));

  it('stay on their flight when another one comes in between, also hidden ones and notes', () => {
    const d = writeTripNote(toggleHidden(pick(saved(before), 'a'), before, 'b').data, before, 'b', 'Too late for us').data;
    const next = findMarks(takeResearch(d, after), after);
    expect([[...next.picked], [...next.hidden], next.notes]).toEqual([['a'], ['b'], { b: 'Too late for us' }]);
    expect([...findMarks(takeResearch(pick(saved(before), 'b'), after), after).picked]).toEqual(['b']);
  });
  it('find it by its number when the keys were given out anew', () => {
    const mixed = again(flights([['b', 'SA3', '12:00', 600], ['a', 'SA2', '18:00', 700], ['c', 'SA1', '08:00', 500]]));
    expect([...findMarks(takeResearch(pick(saved(before), 'b'), mixed), mixed).picked]).toEqual(['a']);
    // The flight is gone: said, and never moved to another one of that airline.
    const gone = again(flights([['a', 'SA1', '08:00', 500], ['c', 'SA3', '12:00', 600]]));
    const marks = findMarks(takeResearch(pick(saved(before), 'b'), gone), gone);
    expect([marks.picked.size, marks.lost.picks.map((p) => p.title)]).toEqual([0, ['Sample Air']]);
  });
  it('still reads the marks that were written with the name and a place in the list', () => {
    const about = tripItems(before).get('b')!.about;
    const old = { ...saved(before), picks: [{ id: `pick|${about}#2`, key: 'b', what: `${about}#2`, title: 'Sample Air' }] };
    expect([...findMarks(old, before).picked]).toEqual(['b']);
    expect([...findMarks(takeResearch(old, after), after).picked]).toEqual(['b']);
    // Taken back by the same button, and another pick takes its place.
    expect(pick(old, 'b').picks).toEqual([]);
    expect(pick(old, 'a').picks.map((m) => m.key)).toEqual(['a']);
  });
  it('know one flight out with two ways home as two tickets', () => {
    const two = flights([['a', 'SA1', '08:00', 500, 's-1'], ['a2', 'SA1', '08:00', 640, 's-2']], [['h1', 'SA8', 's-1'], ['h2', 'SA9', 's-2']]);
    const turned = again(flights([['x2', 'SA1', '08:00', 640, 's-2'], ['x1', 'SA1', '08:00', 500, 's-1']], [['h1', 'SA8', 's-1'], ['h2', 'SA9', 's-2']]));
    expect([...findMarks(takeResearch(pick(saved(two), 'a2'), turned), turned).picked]).toEqual(['x2']);
    // With one ticket left it is the same flight all the same.
    const one = again(flights([['y', 'SA1', '08:00', 500, 's-1']], [['h1', 'SA8', 's-1']]));
    expect([...findMarks(takeResearch(pick(saved(two), 'a2'), one), one).picked]).toEqual(['y']);
  });
});

describe('two devices', () => {
  const at = (n: number) => `2027-01-0${n}T00:00:00.000Z`;
  const edit = (d: DatasetOf<'tripboard'>, when: string, f: (x: TripBoardSaved) => TripBoardSaved) => set(stampRows(d.data, f(d.data), when), when, d.removed ? { removed: d.removed } : {});
  it('join picks, notes and dates without mixing two research runs', () => {
    const base = set(stampRows(blankData('tripboard'), saved(), at(1)), at(1));
    const phone = edit(base, at(2), (x) => chose(pick(x, 'stay-1'), '2027-05-01', 5));
    const newer = board((b) => { b.runId = 'run-2'; b.asOf = at(3); b.stays[0].name = 'Only in the second run'; });
    const laptop = edit(base, at(3), (x) => writeTripNote(takeResearch(x, newer), newer, 'sight-1', 'Go early').data);
    for (const both of [mergeDatasets(phone, laptop), mergeDatasets(laptop, phone)]) {
      const research = researchOf(both.data)!;
      expect(research.runId).toBe('run-2');
      expect(research.stays.map((s) => s.name)).toEqual(['Only in the second run']);
      expect(datesOf(both.data, research.brief)).toEqual({ when: { start: '2027-05-01', nights: 5 }, from: 'you' });
      expect(findMarks(both.data, research).notes).toEqual({ 'sight-1': 'Go early' });
      expect(findMarks(both.data, research).lost.picks).toHaveLength(1);
    }
  });
});

describe('size', () => {
  it('leaves out photos first, then pictures, then quoted words, and only as much as it has to', () => {
    const big = board((b) => {
      const image = { url: `https://example.com/${'i'.repeat(3000)}`, alt: 'A', credit: 'B', pageUrl: 'https://example.com' };
      b.photos = Array.from({ length: 20 }, () => image);
      b.stays[0].image = image;
      b.sources.forEach((s) => { s.snippet = 's'.repeat(400); });
    });
    const size = (b: TripBoardData) => new TextEncoder().encode(JSON.stringify(b)).length;
    expect(fitTripBoard(big, 1e6)).toMatchObject({ board: big, dropped: [] });
    const one = fitTripBoard(big, size(big) - 1000);
    expect([one.dropped, one.board.photos, one.board.stays[0].image?.alt]).toEqual([['photos'], [], 'A']);
    const all = fitTripBoard(big, 1000);
    expect(all.dropped).toEqual(['photos', 'pictures', 'snippets']);
    expect(all.board.stays[0]).not.toHaveProperty('image');
    expect(all.board.sources[0].url).toBe(big.sources[0].url);
    expect(all.bytes).toBe(size(all.board));
  });
});

describe('in words', () => {
  const said = (d: TripBoardSaved, day: string) => summarizeDataset(set(d), undefined, noon(day));
  it('says that nobody chose dates yet, and counts down to none', () => {
    const s = said(saved(), '2027-01-02');
    expect(s.headline).toBe('Lisbon and Porto, 6 nights between Mar 1 and Oct 31, dates not chosen yet. $2,482 to $3,080 for the parts with a price');
    expect([s.dates, s.urgency, s.private, s.subject]).toEqual([[], 0, true, 'Lisbon and Porto']);
  });
  it('says where, when, what it costs and what is picked, then the day of the trip, then that it is over', () => {
    const d = chose(pick(saved(), 'stay-1', 'train'), '2027-06-15', 6);
    const before = said(d, '2027-06-10');
    expect(before.headline).toBe('Lisbon and Porto, Jun 15 to Jun 21, in 5 days. $2,482 to $3,082 for the parts with a price, 2 picked');
    expect(before.dates!.slice(0, 3)).toEqual([
      { at: '2027-06-15', label: 'Lisbon and Porto starts', kind: 'start', subject: 'Lisbon' }, { at: '2027-06-21', label: 'Lisbon and Porto ends', kind: 'end' }, { at: '2027-06-15', label: 'Chicago to Lisbon', kind: 'departure' }
    ]);
    expect(said(d, '2027-06-14').headline).toContain('starts tomorrow');
    expect(said(d, '2027-06-16').headline).toBe('Day 2 of 7 in Lisbon. Today: Bel\u00e9m and the river');
    expect(said(d, '2027-06-20').headline).toBe('Day 6 of 7 in Porto. Today: A day in Porto');
    expect(said(d, '2027-07-01').headline).toBe('Lisbon and Porto ended Jun 21');
  });
  it('names many stops shortly and knows which one a day is at', () => {
    const stops = ['Lima', 'Cusco', 'Puno', 'Arequipa', 'Nazca'].map((name, i) => ({ key: `p${i}`, name, lat: 0, lng: 0, nights: 2 }));
    expect(tripPlaces({ title: 'Peru', stops })).toBe('Lima, Cusco and 3 more');
    expect([1, 2, 3, 10, 11].map((n) => stopOnDay({ stops, nights: 10 }, n, 10)!.name)).toEqual(['Lima', 'Lima', 'Cusco', 'Nazca', 'Nazca']);
    expect(tripLine(saved(), board(), '2027-01-01').phase).toBe('open');
  });
  it('puts nobody in a town while they are on the way there, and guesses no town when the nights are not known', () => {
    const { brief } = board();
    expect([1, 2, 5, 7].map((n) => stopOnDay(brief, n, 6, 1)?.name ?? null)).toEqual([null, 'Lisbon', 'Porto', 'Porto']);
    expect(tripLine(chose(pick(saved(), 'fly-stop'), '2027-06-15', 6), board(), '2027-06-15').headline).toMatch(/^Day 1 of 7, on the way to Lisbon\./);
    expect(stopOnDay({ ...brief, stops: brief.stops.map(({ nights: _n, ...s }) => s) }, 3, 6)).toBeNull();
  });
  it('says the nights of each town on the chosen dates, not the planned ones', () => {
    const nights = (n: number) => tripFacts(chose(saved(), '2027-06-15', n), board(), '2027-01-01').filter((f) => /Lisbon|Porto/.test(f.label)).map((f) => `${f.label} ${f.value}`);
    // The first of the nights is spent in the air.
    expect(nights(6)).toEqual(['Lisbon 3 nights', 'Porto 2 nights']);
    expect(nights(9)).toEqual(['Lisbon 6 nights', 'Porto 3 nights'].map((x, i) => x.replace(/\d/, String(stopWhen(board().brief, ['lisbon', 'porto'][i], tripView(board(), { start: '2027-06-15', nights: 9 }).when).nights))));
    expect(nights(1)).toEqual(['Lisbon No night there', 'Porto Too short for it']);
  });
});

describe('picks into the person\'s own trip', () => {
  const trip = (over: Partial<TripData> = {}): TripData => ({ ...blankData('trip'), ...over });
  const d = chose(pick(saved(), 'fly-stop', 'train', 'stay-1', 'sight-1', 'food-2'), '2027-06-15', 6);
  const first = picksToTrip(d, board(), trip());
  const line = (t: TripData) => t.stops.map((s) => `${s.date}${s.endDate ? `>${s.endDate}` : ''} ${s.kind} ${s.title}${s.toBook ? ' *' : ''}`);

  it('writes what is to book, the days and the costs, with no invented time or price', () => {
    expect(line(first.data)).toEqual([
      '2027-06-15 flight United Airlines, Chicago to Lisbon *',
      '2027-06-16>2027-06-19 stay Sample guesthouse in Alfama *',
      '2027-06-16 see Bel\u00e9m Tower *',
      '2027-06-16 food Sample vegetarian kitchen',
      '2027-06-17 see Sintra',
      '2027-06-19 train Alfa Pendular, Lisbon to Porto *',
      '2027-06-19 see Ribeira',
      '2027-06-20 food Sample tavern',
      '2027-06-21 flight Porto to Chicago *'
    ]);
    expect(first.data.stops.some((s) => s.time || s.cost)).toBe(false);
    expect(first.data).toMatchObject({ destination: 'Lisbon and Porto', country: 'Portugal', start: '2027-06-15', end: '2027-06-21', travellers: 2, localCurrency: 'EUR', budget: 3600 });
    expect(first.data.planned!.map((p) => [p.label, p.low, p.high, p.currency, p.basis])).toEqual([['Flights', 1780, 2060, 'USD', 'reported'], ['Rooms', 633, 918, 'USD', 'reported'], ['Lisbon to Porto', 69, 103, 'USD', 'published']]);
    expect(savedWords(first)).toBe('5 to book, 4 plans and 3 cost estimates');
    // An estimate is not money spent or booked.
    expect(tripMoney(first.data, '2027-06-01')).toMatchObject({ spent: 0, booked: 0, left: 3600 });
  });
  it('books the room for the nights the board shows, though the day plan says nothing about the night on the way', () => {
    for (const nights of [6, 8, 11]) {
      for (const plan of [true, false]) {
        const b = board((x) => { if (!plan) x.days = []; else x.days.forEach((y) => { y.placeKey ??= 'lisbon'; }); });
        const mine = chose(pick(saved(b), 'fly-stop', 'stay-1'), '2027-06-15', nights);
        const page = stopWhen(b.brief, 'lisbon', tripView(b, { start: '2027-06-15', nights }, new Set(['fly-stop', 'stay-1'])).when);
        const [room] = picksToTrip(mine, b, trip()).data.stops.filter((s) => s.kind === 'stay');
        expect([nights, plan, room.date, room.endDate]).toEqual([nights, plan, '2027-06-16', endOf(page)]);
      }
    }
  });
  it('writes no room, no seat and no plan for a town the dates have no night for, and names what it left out', () => {
    const b = board((x) => { x.stays.push({ ...x.stays[0], key: 'stay-p', name: 'Porto rooms', placeKey: 'porto' }); });
    const out = picksToTrip(chose(pick(saved(b), 'fly-stop', 'stay-1', 'stay-p', 'train'), '2027-06-15', 1), b, trip());
    expect(out.left).toEqual(['Alfa Pendular, Lisbon to Porto', 'Sample guesthouse in Alfama', 'Porto rooms']);
    expect(out.data.stops.filter((s) => s.kind === 'stay' || s.kind === 'train')).toEqual([]);
  });
  it('moves the room with the landing when another flight is picked', () => {
    const b = board((x) => {
      const late = x.legs[0].options.find((o) => o.key === 'fly-stop')!;
      x.legs[0].options.push({ ...late, key: 'fly-day', name: 'Day flight', departs: '2027-06-28T06:00', arrives: '2027-06-28T22:00' });
      x.legs[0].options.push({ ...late, key: 'fly-night', name: 'Night flight', departs: '2027-06-28T18:00', arrives: '2027-06-29T01:20' });
      x.days = [];
    });
    const by = (flight: string, was: TripData, start = '2027-06-15') => picksToTrip(chose(pick(saved(b), flight, 'stay-1'), start, 6), b, was).data;
    const day = by('fly-day', trip());
    const room = (t: TripData) => t.stops.find((s) => s.kind === 'stay')!.date;
    expect([room(day), room(by('fly-stop', day))]).toEqual(['2027-06-15', '2027-06-16']);
    // At 1:20 AM they go to bed, and that bed is the one of the night before. The hour is that of the ticket for this day only.
    expect(room(by('fly-night', trip(), '2027-06-28'))).toBe('2027-06-28');
    expect(room(by('fly-night', trip()))).toBe('2027-06-16');
  });
  it('moves a room again that it wrote for a landing before dawn, and leaves the one they moved', () => {
    const b = board((x) => {
      Object.assign(x.brief, { nights: 4, start: '2027-06-28' });
      [x.brief.stops[0].nights, x.brief.stops[1].nights] = [1, 3];
      x.legs = [{ ...x.legs[0], options: [{ ...x.legs[0].options[1], departs: '2027-06-28T18:05', arrives: '2027-06-29T01:20', minutes: 495 }] }];
      x.days = [];
    });
    const mine = pick(saved(b), 'stay-1');
    const room = (t: TripData) => t.stops.filter((s) => s.kind === 'stay').map((s) => [s.date, s.endDate]);
    const wrote = picksToTrip(chose(mine, '2027-06-28', 5), b, trip()).data;
    expect(room(wrote)).toEqual([['2027-06-28', '2027-06-30']]);
    const later = chose(mine, '2027-07-05', 5);
    // On other days nobody knows the hour, so the room is for the night after the flight.
    expect(room(picksToTrip(later, b, wrote).data)).toEqual([['2027-07-06', '2027-07-07']]);
    // A trip that was saved before its days were kept is read the same way.
    const { dates: _dates, ...plain } = wrote.fromBoard!;
    expect(room(picksToTrip(later, b, { ...wrote, fromBoard: plain }).data)).toEqual([['2027-07-06', '2027-07-07']]);
    const theirs = { ...wrote, stops: wrote.stops.map((s) => (s.kind === 'stay' ? { ...s, date: '2027-06-29' } : s)) };
    expect(room(picksToTrip(later, b, theirs).data)).toEqual([['2027-06-29', '2027-06-30']]);
  });
  it('knows the flight it wrote before flights went by their number', () => {
    const b = board((x) => { x.legs[0].options.forEach((o, i) => { o.flights = [`SA${i + 1}`]; }); });
    const mine = chose(pick(saved(b), 'fly-stop'), '2027-06-15', 6);
    const wrote = picksToTrip(mine, b, trip()).data;
    const item = tripItems(b).get('fly-stop')!;
    const long = { ...wrote, stops: wrote.stops.map((s) => ({ ...s, id: s.id.replace(item.what, item.old!), ...(s.kind === 'flight' && s.toBook && s.title.startsWith('United') ? { ref: 'ABC123', toBook: false } : {}) })) };
    expect(long.stops.some((s, i) => s.id !== wrote.stops[i].id)).toBe(true);
    const out = picksToTrip(mine, b, long).data.stops.filter((s) => s.title.startsWith('United'));
    expect(out.map((s) => s.ref)).toEqual(['ABC123']);
  });
  it('says a flight is still to book when none was picked, so it never looks booked', () => {
    const none = line(picksToTrip(chose(pick(saved(), 'stay-1'), '2027-06-15', 6), board(), trip()).data);
    expect(none.filter((x) => / flight /.test(x))).toEqual(['2027-06-15 flight Chicago to Lisbon *', '2027-06-21 flight Porto to Chicago *']);
    // A train or a car: which one is open, so it only says the trip.
    expect(none.filter((x) => /Porto/.test(x) && !/ see | food | flight /.test(x)).every((x) => !x.endsWith('*'))).toBe(true);
  });
  it('adds nothing the second time', () => {
    const again = picksToTrip(d, board(), JSON.parse(JSON.stringify(first.data)) as TripData);
    expect(again.same).toBe(true);
    expect(again.data.stops).toHaveLength(first.data.stops.length);
    expect(savedWords(again)).toBe('');
  });
  it('moves what is not booked when the dates move, and leaves what the person did', () => {
    const edited: TripData = {
      ...first.data,
      stops: first.data.stops.map((s) => (s.kind === 'flight' ? { ...s, ref: 'ABC123', toBook: undefined } : s.title === 'Sintra' ? { ...s, date: '2027-06-18' } : s.kind === 'train' ? { ...s, toBook: false } : s))
    };
    const moved = picksToTrip(chose(d, '2027-07-01', 6), board(), edited);
    expect(moved.data).toMatchObject({ start: '2027-07-01', end: '2027-07-07' });
    expect(line(moved.data)).toEqual([
      '2027-06-15 flight United Airlines, Chicago to Lisbon', '2027-06-18 see Sintra', '2027-06-19 train Alfa Pendular, Lisbon to Porto', '2027-06-21 flight Porto to Chicago',
      '2027-07-02>2027-07-05 stay Sample guesthouse in Alfama *', '2027-07-02 see Bel\u00e9m Tower *', '2027-07-02 food Sample vegetarian kitchen', '2027-07-05 see Ribeira', '2027-07-06 food Sample tavern'
    ]);
    expect([moved.moved, moved.added.toBook]).toEqual([5, 0]);
  });
  it('takes off what is no longer picked, but never something booked', () => {
    const bus = pick(d, 'bus');
    const out = picksToTrip(bus, board(), first.data);
    expect(line(out.data).filter((x) => /Lisbon to Porto/.test(x))).toEqual(['2027-06-19 other Express coach, Lisbon to Porto *']);
    const booked = { ...first.data, stops: first.data.stops.map((s) => (s.kind === 'train' ? { ...s, ref: 'QWE77' } : s)) };
    expect(line(picksToTrip(bus, board(), booked).data).filter((x) => /Lisbon to Porto/.test(x))).toHaveLength(2);
  });
  it('does not add what the person already has: their flight, their bed, the same plan', () => {
    const theirs = trip({
      destination: 'Lisbon', start: '2027-06-14', end: '2027-06-22', budget: 5000,
      stops: [
        { id: 'a', date: '2027-06-15', title: 'TP 214 to Lisbon', kind: 'flight', ref: 'ZZZ999' },
        { id: 'b', date: '2027-06-16', endDate: '2027-06-20', title: 'Casa do Rio', kind: 'stay' },
        { id: 'c', date: '2027-06-18', title: 'sintra', kind: 'see' }
      ]
    });
    const out = picksToTrip(d, board(), theirs);
    expect(line(out.data).filter((x) => /flight|stay|intra/.test(x))).toEqual(['2027-06-15 flight TP 214 to Lisbon', '2027-06-16>2027-06-20 stay Casa do Rio', '2027-06-18 see sintra', '2027-06-21 flight Porto to Chicago *']);
    // Their own dates, name and budget are theirs.
    expect(out.data).toMatchObject({ destination: 'Lisbon', start: '2027-06-14', end: '2027-06-22', budget: 5000 });
  });
  it('leaves out what was put away', () => {
    const away = toggleHidden(d, board(), 'sight-3').data;
    expect(line(picksToTrip(away, board(), trip()).data).some((x) => x.includes('Ribeira'))).toBe(false);
  });
});

describe('the names of what they picked', () => {
  it('are told apart when one airline flies them out and home, and stay short otherwise', () => {
    const b = board();
    expect(pickedNames(b, new Set(['fly-direct', 'home-tap', 'train', 'stay-1', 'gone']))).toEqual(['TAP Air Portugal out', 'TAP Air Portugal home', 'Alfa Pendular', 'Sample guesthouse in Alfama']);
    expect(pickedNames(b, new Set(['fly-direct', 'train']))).toEqual(['TAP Air Portugal', 'Alfa Pendular']);
    // Two flights out of one airline are one name, and two houses of one chain say their town.
    const more = board((x) => {
      x.legs[0].options.push({ ...x.legs[0].options[1], key: 'fly-late' });
      x.stays.push({ ...x.stays[0], key: 'stay-porto', placeKey: 'porto' });
    });
    expect(pickedNames(more, new Set(['fly-direct', 'fly-late', 'stay-1', 'stay-porto']))).toEqual(['TAP Air Portugal out', 'Sample guesthouse in Alfama in Lisbon', 'Sample guesthouse in Alfama in Porto']);
  });
});
