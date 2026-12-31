import { describe, expect, it } from 'vitest';
import type { TripBoardData, TripLeg, TripOption } from './types';
import { withoutLent } from './lent';
import { bestOption, soldWith, wayTaken } from './way';

const fare = (low: number) => ({ low, currency: 'USD', per: 'person' as const, basis: 'live' as const, src: ['s'] });
const fly = (key: string, minutes: number, src: string, over: Partial<TripOption> = {}): TripOption => ({ key, mode: 'flight', name: key, minutes, pros: [], cons: [], links: [], src: [src], ...over });
const leg = (key: string, from: string, to: string, options: TripOption[]): TripLeg => ({ key, kind: 'main', from, to, fromName: from, toName: to, options });

/** Two return tickets: the cheap one takes two days longer there, and its way home is the quicker of the two. */
const slow = fly('slow', 2200, 'ticket-1', { price: fare(1245) });
const quick = fly('quick', 960, 'ticket-2', { price: fare(1430) });
const slowHome = fly('slow-home', 900, 'ticket-1', { withOut: true });
const quickHome = fly('quick-home', 1000, 'ticket-2', { withOut: true });
const out = leg('out', 'home', 'tokyo', [slow, quick]);
const home = leg('back', 'osaka', 'home', [slowHome, quickHome]);
const board = { brief: { origin: { key: 'home' }, stops: [{ key: 'tokyo' }, { key: 'osaka' }] }, legs: [out, home] } as unknown as TripBoardData;
const taken = (l: TripLeg, picks: string[] = [], hidden: string[] = []) => wayTaken(board, l, new Set(picks), new Set(hidden))?.key;

describe('the way a trip goes by', () => {
  it('is one ticket: the way home is the one sold with the way out', () => {
    expect(taken(out)).toBe('quick');
    // On its own the other way home would be the quicker one.
    expect(bestOption(home, {})?.key).toBe('slow-home');
    expect(taken(home)).toBe('quick-home');
  });
  it('follows a pick on either side, and what they put away', () => {
    expect([taken(out, ['slow']), taken(home, ['slow'])]).toEqual(['slow', 'slow-home']);
    expect([taken(out, ['slow-home']), taken(home, ['slow-home'])]).toEqual(['slow', 'slow-home']);
    expect([taken(out, [], ['quick']), taken(home, [], ['quick'])]).toEqual(['slow', 'slow-home']);
    expect(taken(out, [], ['quick', 'slow'])).toBeUndefined();
  });
  it('knows which way out a way home is sold with', () => {
    expect(soldWith(slowHome, board).map((o) => o.key)).toEqual(['slow']);
    expect(soldWith({ ...slowHome, withOut: undefined }, board)).toEqual([]);
  });
  it('stays the way the plan was made with while the times that were lent are gone', () => {
    const maps = { key: 'maps', title: 'Google Maps', credit: 'Google Maps' };
    const by = (key: string, mode: 'train' | 'bus', name: string, minutes: number, src: string): TripOption => ({ ...fly(key, minutes, src), mode, name });
    const between = { ...leg('lis-opo', 'tokyo', 'osaka', [by('train', 'train', 'Alfa Pendular', 180, 'maps'), by('coach', 'bus', 'Express coach', 210, 'page')]), kind: 'between' as const };
    const days = [{ key: 'd', n: 4, title: '', items: [{ key: 'i', part: 'morning', kind: 'travel', ref: 'lis-opo', title: 'Tokyo to Osaka', note: 'Alfa Pendular, 3 h' }] }];
    const full = { ...board, legs: [out, between, home], sources: [maps], stays: [], food: [], sights: [], photos: [], days } as unknown as TripBoardData;
    const way = (b: TripBoardData, picks: string[] = [], hidden: string[] = []) => wayTaken(b, b.legs[1], new Set(picks), new Set(hidden))?.key;
    const kept = withoutLent(full);
    expect(kept.legs[1].options[0]).toMatchObject({ lent: 'away' });
    expect([way(full), way(kept), way({ ...kept, days: [] })]).toEqual(['train', 'train', 'train']);
    // The coach is the way of this plan, though the train may be the quicker one.
    // A board kept before the order of the ways was written down has only its plan to go by.
    const old = { ...kept, legs: kept.legs.map(({ order: _order, ...l }) => l) };
    expect([way(old), way({ ...old, days: [] })]).toEqual(['train', 'train']);
    const coach = { ...old, days: [{ ...kept.days[0], items: [{ ...kept.days[0].items[0], note: 'Express coach, 3 h 30 min' }] }] };
    expect(way(coach)).toBe('coach');
    // What they pick or put away still comes first.
    expect([way(kept, ['coach']), way(kept, [], ['train'])]).toEqual(['coach', 'coach']);
  });
  it('weighs the flights of a kept board again once the cheapest of them is put away', () => {
    const maps = { key: 'maps', title: 'Google Maps', credit: 'Google Maps' };
    const between = {
      ...leg('lis-opo', 'tokyo', 'osaka', [
        fly('low', 84, 'a', { price: fare(93) }), fly('next', 84, 'b', { price: fare(130) }), { ...fly('rail', 440, 'maps'), mode: 'train' as const, name: 'Night train' }
      ]), kind: 'between' as const
    };
    const full = { ...board, legs: [out, between, home], sources: [maps], stays: [], food: [], sights: [], photos: [], days: [] } as unknown as TripBoardData;
    const kept = withoutLent(full);
    const way = (b: TripBoardData, hidden: string[] = []) => wayTaken(b, b.legs[1], new Set(), new Set(hidden))?.key;
    expect([way(full), way(full, ['low']), way(full, ['low', 'next'])]).toEqual(['low', 'next', 'rail']);
    expect([way(kept), way(kept, ['low']), way(kept, ['low', 'next'])]).toEqual(['low', 'next', 'rail']);
  });
  it('does not take a flight that saves a few minutes for three times the money', () => {
    const a = fly('fair', 860, 'a', { price: fare(600) });
    const b = fly('dear', 845, 'b', { price: fare(1900) });
    expect(bestOption({ options: [a, b] }, {})?.key).toBe('fair');
    // Fares in two currencies are not held against each other here.
    expect(bestOption({ options: [a, { ...b, price: { ...fare(1900), currency: 'JPY' } }] }, {})?.key).toBe('dear');
  });
});
