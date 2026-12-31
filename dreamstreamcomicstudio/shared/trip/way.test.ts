import { describe, expect, it } from 'vitest';
import type { TripBoardData, TripLeg, TripOption } from './types';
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
  it('does not take a flight that saves a few minutes for three times the money', () => {
    const a = fly('fair', 860, 'a', { price: fare(600) });
    const b = fly('dear', 845, 'b', { price: fare(1900) });
    expect(bestOption({ options: [a, b] }, {})?.key).toBe('fair');
    // Fares in two currencies are not held against each other here.
    expect(bestOption({ options: [a, { ...b, price: { ...fare(1900), currency: 'JPY' } }] }, {})?.key).toBe('dear');
  });
});
