import { describe, expect, it } from 'vitest';
import { REFRESHABLE_TOOLS } from '../../apiTypes';
import { PERSONAL_TILE_KINDS, personalKindOf, personalTile, sendsContent, shareableArgs } from './tileKinds';

describe('what a planner may be told about a tile', () => {
  it('the arguments of every refreshable public tool, and of no other tile', () => {
    for (const tool of REFRESHABLE_TOOLS) expect(sendsContent(tool), tool).toBe(true);
    for (const tool of [...Object.keys(PERSONAL_TILE_KINDS), 'email_inbox', 'calendar_agenda', 'pinned_artifact', 'something_new']) {
      expect(sendsContent(tool), tool).toBe(false);
      expect(shareableArgs(tool, { secret: 'x' }), tool).toEqual({});
    }
  });
  it('a portfolio goes without its share counts', () => {
    expect(JSON.stringify(shareableArgs('build_portfolio', { holdings: [{ symbol: 'NVDA', shares: 120, cost: 88 }] }))).not.toMatch(/120|88/);
  });
});

describe('phrases for the person’s own data', () => {
  it.each([
    ['my spending', 'my_money', 'month'], ['subscriptions', 'my_money', 'recurring'], ['spending by category', 'my_money', 'categories'], ['a packing list', 'my_trip', 'packing'],
    ['trip budget', 'my_trip', 'budget'], ['trip countdown', 'my_trip', 'countdown'], ['countdown to my exam', 'my_pad', 'countdown'], ['my deadlines', 'my_study', 'deadlines'], ['meal plan', 'my_kitchen', 'week'], ['streaks', 'my_habits', 'streaks'], ['to-do list', 'my_pad', 'checklist']
  ])('%s', (phrase, tool, view) => expect(personalKindOf(phrase)).toEqual({ tool, view }));
  it.each(['Bill Gates', 'shopping malls near me', 'the football', 'budget airlines news'])('%s is not one', (phrase) => expect(personalKindOf(phrase)).toBeNull());
  it('an unknown view falls back to the first one', () => expect(personalTile('my_money', 'nonsense').view).toBe('month'));
});
