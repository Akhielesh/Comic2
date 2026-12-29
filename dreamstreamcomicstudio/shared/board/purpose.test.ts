import { describe, expect, it } from 'vitest';
import type { Board, BoardTile, TileSummary } from './types';
import { inferPurpose, purposeOf } from './purpose';

const NOW = new Date('2026-12-28T12:00:00');
const tiles = (...list: [string, Record<string, unknown>?][]): BoardTile[] => list.map(([tool, args], i) => ({ id: `t${i}`, tool, args: args ?? {}, density: 'detailed' }));
const guess = (name: string, t: BoardTile[], s: Record<string, TileSummary> = {}) => inferPurpose({ name, tiles: t }, s, NOW);

describe('what a board is for', () => {
  it.each([
    ['Lisbon, 14 to 20 March', tiles(['get_weather', { location: 'Lisbon' }]), { kind: 'trip', subject: 'Lisbon', start: '2027-03-14', end: '2027-03-20' }],
    ['Watchlist', tiles(['get_stock'], ['get_stock'], ['get_news']), { kind: 'markets' }],
    ['Home', tiles(['my_money'], ['get_weather']), { kind: 'money' }],
    ['Week', tiles(['my_kitchen'], ['get_weather']), { kind: 'kitchen' }],
    ['Biology', tiles(['my_study'], ['my_study']), { kind: 'study' }],
    ['Mail', tiles(['email_inbox'], ['email_compose']), { kind: 'inbox' }],
    ['Morning', tiles(['get_weather'], ['calendar_agenda'], ['get_news']), { kind: 'day' }],
    ['Away', tiles(['get_flight_status'], ['find_places', { near: 'Porto, Portugal' }], ['get_weather', { location: 'Porto' }]), { kind: 'trip', subject: 'Porto' }]
  ] as const)('%s', (name, t, want) => {
    expect(guess(name, [...t])).toEqual({ ...want, source: 'inferred' });
  });

  it('gives no answer when nothing settles it', () => {
    expect(guess('Stuff', tiles(['get_news']))).toBeNull();
    expect(guess('Lisbon', tiles(['get_weather', { location: 'Lisbon' }]))?.kind).toBe('trip');
    expect(guess('My board', tiles(['my_money'], ['my_study']))).toBeNull();
    expect(guess('My board', [])).toBeNull();
  });

  it('takes a trip\'s dates from the plan on the board', () => {
    const plan: TileSummary = { headline: '', state: 'ok', urgency: 0, subject: 'Kyoto', dates: [{ at: '2027-04-02', label: 'Kyoto', kind: 'start' }, { at: '2027-04-06', label: 'Kyoto', kind: 'end' }] };
    expect(guess('Spring', tiles(['my_trip']), { t0: plan })).toEqual({ kind: 'trip', subject: 'Kyoto', start: '2027-04-02', end: '2027-04-06', source: 'inferred' });
  });

  it('keeps what was set, and only fills what is missing', () => {
    const b: Pick<Board, 'name' | 'tiles' | 'purpose'> = { name: 'Lisbon, 14 to 20 March', tiles: tiles(['get_stock'], ['get_stock']), purpose: { kind: 'trip', subject: 'Porto', source: 'you' } };
    expect(purposeOf(b, {}, NOW)).toEqual({ kind: 'trip', subject: 'Porto', start: '2027-03-14', end: '2027-03-20', source: 'you' });
    expect(purposeOf({ ...b, purpose: { kind: 'money', source: 'ai' } }, {}, NOW)).toEqual({ kind: 'money', source: 'ai' });
  });
});
