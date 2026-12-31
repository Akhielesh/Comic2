import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import { firstWhen, tripView } from '../../../shared/trip/when';
import { dayPlan } from './boardDays';
import { NO_EDITS } from './contract';
import { dayRoute, dayTotals, homeBase, stopNumbers, tripMapModel, tripScene } from './tripMap.model';

const board = sampleTripBoard();
const view = tripView(board, firstWhen(board.brief));
const none = new Set<string>();
const model = (b = board, edits: { picked?: string[]; hidden?: string[] } = {}) => tripMapModel(b, tripView(b, firstWhen(b.brief)), { picked: new Set(edits.picked), hidden: new Set(edits.hidden) });

describe('the numbers of a day', () => {
  it('count the places in the order of the plan, and not the travelling', () => {
    const days = dayPlan(board, view, NO_EDITS).rows.flatMap((r) => (r.kind === 'day' ? [r.day] : []));
    expect([...stopNumbers(days[1])]).toEqual([['d2-1', 1], ['d2-2', 2]]);
    expect([...stopNumbers(days[3])]).toEqual([['d4-2', 1]]);
  });
  it('are the ones on the pins', () => {
    const scene = tripScene(model(), board.brief, 'days', 2, '', none);
    expect(scene.pins.filter((p) => p.n).map((p) => [p.key, p.n])).toEqual([['sight-1', '1'], ['food-1', '2']]);
  });
  it('move up when a stop is put away', () => {
    const scene = tripScene(model(board, { hidden: ['sight-1'] }), board.brief, 'days', 2, '', none);
    expect(scene.pins.filter((p) => p.n).map((p) => [p.key, p.n])).toEqual([['food-1', '1']]);
  });
});

describe('between two stops', () => {
  it('is what was measured, when it was measured between these two', () => {
    const [hop] = model().days.find((d) => d.day.n === 2)!.hops;
    expect(hop.measured).toEqual({ mode: 'car', minutes: 18, km: 7.4 });
    expect(dayTotals([hop])).toMatchObject({ minutes: 18, km: 7.4, measured: 1, straight: 0 });
  });
  it('is a straight distance, never a time, when a stop between them was put away', () => {
    const b = sampleTripBoard();
    b.days[1].items = [
      { key: 'x1', part: 'morning', kind: 'sight', ref: 'sight-1', title: 'A' },
      { key: 'x2', part: 'midday', kind: 'food', ref: 'food-1', title: 'B', hop: { mode: 'walk', minutes: 5, km: 0.3 } },
      { key: 'x3', part: 'evening', kind: 'sight', ref: 'sight-2', title: 'C', hop: { mode: 'train', minutes: 40, km: 28 } }
    ];
    const [hop] = model(b, { hidden: ['food-1'] }).days.find((d) => d.day.n === 2)!.hops;
    expect(hop.to.key).toBe('sight-2');
    expect(hop.measured).toBeUndefined();
    expect(hop.km).toBeGreaterThan(15);
    const line = tripScene(model(b, { hidden: ['food-1'] }), b.brief, 'days', 2, '', none).lines.find((l) => l.key.startsWith('day:'))!;
    expect(line.dashed).toBe(true);
    expect(line.note).toBeUndefined();
  });
  it('is drawn along the road when the board has the road', () => {
    const b = sampleTripBoard();
    b.days[1].items[1].hop!.path = [[38.6916, -9.216], [38.7, -9.18], [38.711, -9.142]];
    const line = tripScene(model(b), b.brief, 'days', 2, '', none).lines.find((l) => l.key.startsWith('day:'))!;
    expect(line.points).toHaveLength(3);
    expect(line.dashed).toBe(false);
  });
});

describe('journeys', () => {
  it('fly the great circle and go by land in a dashed line', () => {
    const scene = tripScene(model(), board.brief, 'all', 0, '', none);
    const [fly, train] = [scene.lines.find((l) => l.key === 'leg:leg-out')!, scene.lines.find((l) => l.key === 'leg:leg-lis-opo')!];
    expect(fly.points.length).toBeGreaterThan(30);
    expect(fly.dashed).toBe(false);
    expect(train.points).toHaveLength(2);
    expect(train.dashed).toBe(true);
  });
  it('follow the way that was picked', () => {
    expect(model(board, { picked: ['bus'] }).journeys.find((j) => j.key === 'leg-lis-opo')?.mode).toBe('bus');
  });
  it('are framed with both ends on the day they happen', () => {
    const scene = tripScene(model(), board.brief, 'days', 1, '', none);
    expect(scene.key).toBe('day:1');
    expect(Math.min(...scene.points.map((p) => p.lng))).toBeCloseTo(-87.9, 0);
  });
});

describe('the layers', () => {
  it('show one kind, with planned places of the other kinds as dots', () => {
    const scene = tripScene(model(), board.brief, 'stays', 0, '', none);
    expect(scene.pins.filter((p) => !p.town && !p.look).map((p) => p.key)).toEqual(['stay-1']);
    expect(scene.pins.filter((p) => p.look === 'dot').map((p) => p.key)).toContain('sight-1');
  });
  it('outline a kitchen that says nothing about the diet', () => {
    const scene = tripScene(model(), board.brief, 'food', 0, '', none);
    expect(scene.pins.find((p) => p.key === 'food-2')?.look).toBe('outline');
    expect(scene.pins.find((p) => p.key === 'food-1')?.look).toBeUndefined();
  });
  it('look at one town when asked, and still move when the layer changes', () => {
    const scene = tripScene(model(), board.brief, 'all', 0, 'porto', none);
    expect(scene.key).toBe('all:porto');
    expect(scene.points.every((p) => p.lat > 41)).toBe(true);
    // No stay in Porto: that layer shows the whole trip again.
    expect(tripScene(model(), board.brief, 'stays', 0, 'porto', none).key).toBe('stays');
  });
  it('draw the place somebody points at in a list, whatever the layer', () => {
    const pin = (b: typeof board, extra?: string[]) => tripScene(model(b), b.brief, 'stays', 0, '', none, extra).pins.find((p) => p.key === 'food-2');
    const free = sampleTripBoard();
    free.days = [];
    expect(pin(free)).toBeUndefined();
    expect(pin(free, ['food-2'])?.look).not.toBe('dot');
    // On a day of the plan it is on the map already, and keeps its place there.
    expect(pin(board)?.look).toBe('dot');
  });
  it('fall back to all days when the trip got too short for the chosen one', () => {
    const short = tripMapModel(board, tripView(board, { start: '2027-05-10', nights: 3 }), NO_EDITS);
    expect(short.days.some((d) => d.day.n === 6)).toBe(false);
    expect(tripScene(short, board.brief, 'days', 6, '', none).key).toBe('day:0');
  });
});

it('names what has no position instead of dropping it', () => {
  const b = sampleTripBoard();
  delete b.sights[0].lat;
  expect(model(b).lost).toEqual([{ key: 'sight-1', name: 'Belém Tower' }]);
  expect(model(b).days.find((d) => d.day.n === 2)!.stops.map((s) => [s.n, s.spot?.key])).toEqual([[1, undefined], [2, 'food-1']]);
});

it('measures from the hotel only when it is clear which one', () => {
  const b = sampleTripBoard();
  b.stays.push({ ...b.stays[0], key: 'stay-2', name: 'Another' });
  expect(homeBase(model(), 'lisbon', none)?.key).toBe('stay-1');
  expect(homeBase(model(b), 'lisbon', none)).toBeNull();
  expect(homeBase(model(b), 'lisbon', new Set(['stay-2']))?.key).toBe('stay-2');
});

it('opens the day in Google Maps, stop by stop', () => {
  const url = dayRoute(model().days.find((d) => d.day.n === 2)!)!;
  expect(url).toContain('https://www.google.com/maps/dir/?api=1&origin=38.6916%2C-9.216&destination=38.711%2C-9.142');
  expect(url).toContain('travelmode=driving');
  expect(dayRoute(model().days.find((d) => d.day.n === 3)!)).toBeNull();
});
