import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fillStorage } from '../../tests/fullStorage';
import { clearLocalOwner, getLocalOwner, setLocalOwner } from '../localOwner';
import { handOver, holder } from './personal';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const DECKS = 'ds.decks.v1';
const PACKING = 'ds.packing.v1';
const kept = (key: string) => window.localStorage.getItem(key);
const keep = (key: string, value: string) => window.localStorage.setItem(key, value);

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('a browser that changes hands', () => {
  it('puts one account’s things away and brings the next one’s back', () => {
    handOver(A);
    keep(DECKS, 'a decks');
    keep('ds_quiz_rivers', 'a quiz');
    keep('ds.theme.v1', 'dark');
    handOver(B);
    expect([kept(DECKS), kept('ds_quiz_rivers')]).toEqual([null, null]);
    keep(DECKS, 'b decks');
    handOver(null);
    expect(kept(DECKS)).toBeNull();
    handOver(A);
    expect([kept(DECKS), kept('ds_quiz_rivers')]).toEqual(['a decks', 'a quiz']);
    handOver(B);
    expect(kept(DECKS)).toBe('b decks');
    // The device's own settings never move.
    expect(kept('ds.theme.v1')).toBe('dark');
  });

  it('what is here on the day this arrives belongs to the account that is signed in', () => {
    setLocalOwner(A);
    keep(PACKING, 'socks');
    expect(holder()).toBe(A);
    handOver(null);
    expect(kept(PACKING)).toBeNull();
    handOver(A);
    expect(kept(PACKING)).toBe('socks');
  });

  it('what was made signed out goes along with whoever signs in, but never over their own', () => {
    handOver(A);
    keep(DECKS, 'a decks');
    handOver(null);
    keep(DECKS, 'guest decks');
    keep(PACKING, 'guest list');
    handOver(A);
    expect([kept(DECKS), kept(PACKING)]).toEqual(['a decks', 'guest list']);
    handOver(null);
    expect([kept(DECKS), kept(PACKING)]).toEqual(['guest decks', null]);
  });

  it('does nothing twice, and tells the page only when something moved', () => {
    const heard = vi.fn();
    window.addEventListener('storage', heard);
    handOver(A);
    keep(DECKS, 'a decks');
    handOver(A);
    expect(kept(DECKS)).toBe('a decks');
    expect(heard).not.toHaveBeenCalled();
    handOver(null);
    handOver(null);
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener('storage', heard);
  });
});

describe('a browser with no room left', () => {
  /** What AuthContext does at a sign-out and at a sign-in. */
  const signOut = () => {
    handOver(null);
    clearLocalOwner();
  };
  const signIn = (id: string) => {
    handOver(id);
    setLocalOwner(id);
  };
  const LONG = 'x'.repeat(500);

  it('still shows nobody another person’s things, and loses the small ones before the big ones', () => {
    signIn(A);
    window.localStorage.removeItem('ds.own.holder.v1'); // a browser from before this was kept
    keep(DECKS, `a decks ${LONG}`);
    keep('ds.game.snake.best', '12');
    keep('ds.game.2048.best', '2048');
    keep('ds.board.walk', '80');
    fillStorage(0);
    signOut();
    expect(kept(DECKS)).toBeNull();
    signIn(B);
    expect(getLocalOwner()).toBe(B);
    expect([kept(DECKS), kept('ds.game.snake.best'), kept('ds.game.2048.best')]).toEqual([null, null, null]);
    signOut();
    signIn(A);
    expect(kept(DECKS)).toBe(`a decks ${LONG}`);
  });

  it('does not take the next person’s things for the last one’s', () => {
    signIn(A);
    signOut();
    keep('something else', LONG);
    fillStorage(0);
    signIn(B);
    window.localStorage.removeItem('something else');
    keep(DECKS, 'b decks');
    signOut();
    expect(kept(DECKS)).toBeNull();
    signIn(A);
    expect(kept(DECKS)).toBeNull();
    signIn(B);
    expect(kept(DECKS)).toBe('b decks');
  });
});
