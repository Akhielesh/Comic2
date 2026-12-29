import { beforeEach, describe, expect, it } from 'vitest';
import {
  acceptSuggestion, bringBackSuggestions, claimTidy, dismissSuggestion, hiddenSuggestions, isDismissed, lastVisitAt, recordOpen, recordRefresh, recordShown, recordSummaries, recordVisit, signalsFor, valueAtLastVisit
} from './signals';
import { board, says, tile } from './testBoards';

const at = (iso: string) => new Date(`2026-12-${iso}:00`);
beforeEach(() => window.localStorage.clear());

describe('what a board remembers', () => {
  it('counts a new visit only after half an hour away', () => {
    const b = board([tile('get_news', { query: 'x' }, { id: 'a' })]);
    recordVisit(b, at('01T09:00'));
    recordVisit(b, at('01T09:20'));
    recordVisit(b, at('01T09:45'));
    expect(signalsFor('b1').visits).toHaveLength(1);
    recordVisit(b, at('02T09:00'));
    expect(signalsFor('b1').visits).toHaveLength(2);
    expect(lastVisitAt(signalsFor('b1'))).toBe(at('01T09:00').toISOString());
  });

  it('knows the number a tile showed last time, and starts again when the tile shows something else', () => {
    const b = board([tile('convert_currency', { from: 'USD', to: 'JPY' }, { id: 'fx' })]);
    recordVisit(b, at('01T09:00'));
    recordSummaries(b, { fx: says('', { value: 146 }) }, at('01T09:01'));
    recordSummaries(b, { fx: says('', { value: 147 }) }, at('01T09:10'));
    recordVisit(b, at('04T09:00'));
    recordSummaries(b, { fx: says('', { value: 149 }) }, at('04T09:01'));
    expect(valueAtLastVisit(signalsFor('b1'), 'fx')).toEqual({ v: 147, at: at('01T09:10').toISOString() });
    recordVisit({ id: 'b1', tiles: [tile('convert_currency', { from: 'USD', to: 'EUR' }, { id: 'fx' })] }, at('04T09:02'));
    expect(valueAtLastVisit(signalsFor('b1'), 'fx')).toBeNull();
  });

  it('keeps nothing from mail or the calendar, not even a count', () => {
    const b = board([tile('email_inbox', {}, { id: 'm' }), tile('calendar_agenda', {}, { id: 'c' })]);
    recordVisit(b, at('01T09:00'));
    recordSummaries(b, { m: says('5 unread', { value: 5, private: true }), c: says('Salary review at 2 PM', { value: 1, private: true }) }, at('01T09:01'));
    const stored = window.localStorage.getItem('ds.board.signals.v1')!;
    expect(signalsFor('b1').tiles.m.values).toEqual([]);
    expect(stored).not.toMatch(/unread|Salary/);
  });

  it('counts failures in a row and forgets them after one good read', () => {
    const b = board([tile('get_stock', { symbol: 'ACME' }, { id: 's' })]);
    recordVisit(b, at('01T09:00'));
    recordSummaries(b, { s: says('Down', { state: 'error' }) }, at('01T09:01'));
    recordSummaries(b, { s: says('Down', { state: 'error' }) }, at('01T09:05'));
    expect(signalsFor('b1').tiles.s.failures).toHaveLength(2);
    recordSummaries(b, { s: says('$5', { value: 5 }) }, at('01T09:06'));
    expect(signalsFor('b1').tiles.s.failures).toHaveLength(0);
  });

  it('notices tiles that were resized or taken off, and forgets a removal that was undone', () => {
    const a = tile('get_news', { query: 'x' }, { id: 'a' });
    const c = tile('get_weather', { location: 'Oslo' }, { id: 'c' });
    recordVisit(board([a, c]), at('01T09:00'));
    recordVisit(board([{ ...a, size: 'l' }]), at('01T09:02'));
    expect(signalsFor('b1').tiles.a.resizes).toBe(1);
    expect(signalsFor('b1').removed.map((r) => r.identity)).toEqual([expect.stringContaining('get_weather')]);
    recordVisit(board([{ ...a, size: 'l' }, c]), at('01T09:03'));
    expect(signalsFor('b1').removed).toEqual([]);
  });

  it('records opens and refreshes of tiles it knows', () => {
    recordVisit(board([tile('get_news', {}, { id: 'a' })]), at('01T09:00'));
    recordOpen('b1', 'a', at('01T09:01'));
    recordRefresh('b1', 'a', at('01T09:02'));
    recordOpen('b1', 'nope', at('01T09:01'));
    expect(signalsFor('b1').tiles.a).toMatchObject({ opens: [at('01T09:01').toISOString()], lastTouchAt: at('01T09:02').toISOString() });
    expect(Object.keys(signalsFor('b1').tiles)).toEqual(['a']);
  });

  it('works when the browser refuses to store anything', () => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error('full');
    };
    try {
      expect(() => recordVisit(board([tile('get_news')]), at('01T09:00'))).not.toThrow();
    } finally {
      Storage.prototype.setItem = set;
    }
  });
});

describe('learning from Not now', () => {
  const key = 'big_move:NVDA';
  it('stays away 14 days, then 60, then until it is brought back', () => {
    const t0 = at('01T09:00');
    const later = (d: number) => new Date(t0.getTime() + d * 86_400_000);
    dismissSuggestion('b1', key, t0);
    expect([isDismissed(signalsFor('b1'), key, later(13)), isDismissed(signalsFor('b1'), key, later(15))]).toEqual([true, false]);
    dismissSuggestion('b1', key, later(15));
    expect([isDismissed(signalsFor('b1'), key, later(74)), isDismissed(signalsFor('b1'), key, later(76))]).toEqual([true, false]);
    dismissSuggestion('b1', key, later(76));
    expect(isDismissed(signalsFor('b1'), key, later(5000))).toBe(true);
    expect(hiddenSuggestions(signalsFor('b1'), later(80))).toBe(1);
    bringBackSuggestions('b1');
    expect(isDismissed(signalsFor('b1'), key, later(80))).toBe(false);
  });

  it('takes one tidy-up per visit', () => {
    const b = board([tile('get_news')]);
    recordVisit(b, at('01T09:00'));
    expect([claimTidy('b1'), claimTidy('b1')]).toEqual([true, false]);
    recordVisit(b, at('02T09:00'));
    expect(claimTidy('b1')).toBe(true);
  });

  it('remembers what was taken, and frees its place', () => {
    recordShown('b1', ['used_most:a']);
    acceptSuggestion('b1', 'used_most', 'used_most:a');
    expect(signalsFor('b1')).toMatchObject({ accepted: { used_most: 1 }, shown: {} });
  });
});
