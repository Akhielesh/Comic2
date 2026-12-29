import { describe, expect, it } from 'vitest';
import type { TileSummaries } from '../../shared/board/types';
import { parseLocal } from './commandGrammar';
import { board, says, tile } from './testBoards';

const NOW = new Date('2026-12-28T12:00:00');
const HOME = board([tile('my_trip', {}, { id: 't' }), tile('my_study', {}, { id: 's' }), tile('my_money', {}, { id: 'm', view: 'upcoming' }), tile('get_news', {}, { id: 'n' })]);
const SAYS: TileSummaries = {
  t: says('Day 2 of 5', { dates: [{ at: '2026-12-28T09:30', label: 'Tram 28', kind: 'stop' }, { at: '2026-12-28T16:00', label: 'Castle walls', kind: 'stop' }, { at: '2027-01-01', label: 'Lisbon', kind: 'end' }] }),
  s: says('Lab report', { dates: [{ at: '2026-12-29T17:00', label: 'Lab report', kind: 'deadline' }, { at: '2027-01-20', label: 'Final', kind: 'exam' }] }),
  m: says('1 bill', { dates: [{ at: '2027-01-01', label: 'Rent', kind: 'bill' }], private: true }),
  n: says('A story')
};
const ask = (text: string, s = SAYS) => parseLocal(text, HOME, { summaries: s, now: NOW });

describe('what is due', () => {
  it('reads the dates of every tile, day by day, and names the tiles', () => {
    for (const q of ['what is due this week', "what's coming up?", 'What’s next', 'anything planned this week?', 'what do I have this week']) {
      expect(ask(q), q).toEqual({ kind: 'answer', text: 'Today: Castle walls at 4:00 PM.\nTomorrow: Lab report at 5:00 PM.\nFriday: Rent.', tileIds: ['t', 's', 'm'] });
    }
  });

  it('keeps to the day that was asked about', () => {
    expect(ask("what's on today")).toMatchObject({ text: 'Today: Castle walls at 4:00 PM.', tileIds: ['t'] });
    expect(ask('anything due tomorrow')).toMatchObject({ text: 'Tomorrow: Lab report at 5:00 PM.', tileIds: ['s'] });
    expect(ask('what is due today', { m: SAYS.m })).toMatchObject({ text: 'Nothing on this board is due today.', tileIds: [] });
  });

  it('leaves the question to the AI when no tile here has a date', () => {
    expect(ask('what is due this week', { n: SAYS.n }).kind).toBe('miss');
    expect(ask('what is on this board')).toMatchObject({ text: expect.stringContaining('get_news') });
  });
});
