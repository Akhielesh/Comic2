import { describe, expect, it } from 'vitest';
import { REFRESHABLE_TOOLS } from '../../apiTypes';
import { PERSONAL_TILE_KINDS, personalKindOf, personalTile, sendsContent, sendsReading, shareableArgs } from './tileKinds';

describe('what a planner may be told about a tile', () => {
  it('the arguments of every refreshable public tool, and of no other tile', () => {
    // Which medicines somebody looks up is their own, although the labels are public.
    const own = ['read_medicine_label'];
    for (const tool of REFRESHABLE_TOOLS.filter((t) => !own.includes(t))) expect(sendsContent(tool), tool).toBe(true);
    for (const tool of [...own, ...Object.keys(PERSONAL_TILE_KINDS), 'email_inbox', 'calendar_agenda', 'pinned_artifact', 'something_new']) {
      expect(sendsContent(tool), tool).toBe(false);
      expect(shareableArgs(tool, { secret: 'x' }), tool).toEqual({});
    }
  });
  it('a recall check goes without what the person owns, and without what was found', () => {
    expect(shareableArgs('check_recalls', { things: [{ product: 'insulin pump' }], product: 'crib', countries: ['US'] })).toEqual({ countries: ['US'] });
    expect(sendsReading('check_recalls')).toBe(false);
    expect(shareableArgs('find_game_deals', { max_price: 15 })).toEqual({ max_price: 15 });
  });
  it('a product search goes without the need in the person’s own words, and without their budget', () => {
    const args = { what: 'air purifier', models: ['Nimbo D40'], need: 'my son has asthma and we moved to Example Street', must: ['quiet at night'], budget_max: 200, country: 'US' };
    expect(shareableArgs('find_products', args)).toEqual({ what: 'air purifier', models: ['Nimbo D40'] });
    expect(shareableArgs('find_products', { need: 'something private' })).toEqual({});
  });
  it('a medicine leaflet sends neither the medicine nor what its label says', () => {
    expect(shareableArgs('read_medicine_label', { medicines: [{ medicine: 'Zolprin' }], look_for: ['alcohol'] })).toEqual({});
    expect(sendsReading('read_medicine_label')).toBe(false);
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
