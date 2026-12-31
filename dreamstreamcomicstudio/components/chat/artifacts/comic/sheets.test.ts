import { describe, expect, it } from 'vitest';
import type { StageFacts } from '../../../../shared/comic/stage';
import { sheetsOf, sheetWidth } from './sheets';

const facts = (over: Partial<StageFacts>): StageFacts => ({ v: 1, stage: 'draw', done: ['story', 'style', 'plan'], pages: 8, planned: 8, drawn: 0, current: 0, outOfDate: 0, drawing: 0, withheld: 0, failed: 0, looks: 0, paused: false, next: 'draw_rest', ...over });
const said = (over: Partial<StageFacts>) => sheetsOf(facts(over)).map((g) => `${g.count} ${g.state}`);

describe('a comic’s pages', () => {
  it('stand in groups that add up to the book', () => {
    expect(said({ drawn: 5, current: 3, outOfDate: 1, redrawing: 1, drawing: 1, failed: 1 })).toEqual(['3 drawn', '1 old', '2 now', '1 trouble', '1 planned']);
    expect(said({ planned: 3 })).toEqual(['3 planned', '5 open']);
    expect(said({ pages: 0, planned: 0 })).toEqual([]);
    expect(said({ drawn: 8, current: 8 })).toEqual(['8 drawn']);
    // Counts that do not add up never draw more sheets than there are pages.
    expect(sheetsOf(facts({ drawn: 30, current: 30, drawing: 9 })).reduce((n, g) => n + g.count, 0)).toBe(8);
  });
  it('are smaller the more there are', () => {
    expect([4, 20, 100].map((n) => sheetWidth(n, false))).toEqual([28, 20, 12]);
    expect(sheetWidth(100, true)).toBeLessThan(sheetWidth(4, true));
  });
});
