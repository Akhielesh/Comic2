import { describe, expect, it } from 'vitest';
import { blankData } from '../data/shapes';
import type { KitchenData, TripData } from '../data/types';
import { cleanAiRead, fromAiRead, mayRead } from './aiRead';

const ctx = { today: '2026-12-28', newId: (p: string) => `${p}1`, currency: 'USD' };

describe('the AI read', () => {
  it('is never offered for bank or broker files, whatever they are called', () => {
    const bank = 'Date,Description,Amount\n01/02/2026,COFFEE,-4.50\n01/03/2026,RENT,-1450.00\n01/04/2026,PAY,2900.00';
    expect(mayRead('ledger', bank)).toBe(false);
    expect(mayRead('trip', bank)).toBe(false);
    expect(mayRead('study', 'Symbol,Quantity,Average Cost\nAAPL,10,150\nVTI,4,210')).toBe(false);
    expect(mayRead('trip', 'We land in Lisbon late on the ninth of January, then two nights at the castle')).toBe(true);
  });

  it('keeps only values in the shape it asked for', () => {
    expect(cleanAiRead('trip', { stops: [{ date: '2027-02-31', title: 'No such day' }, { date: '2027-01-09', time: '25:00', title: ' Flight ', place: 4 }, 'x'] }))
      .toEqual({ kind: 'trip', stops: [{ date: '2027-01-09', title: 'Flight' }] });
    expect(cleanAiRead('study', { deadlines: [] })).toBeNull();
    expect(cleanAiRead('kitchen', 'sorry')).toBeNull();
  });

  it('leaves a row unticked and marked when a value is not in the text', () => {
    const source = 'Our flight is TP 202 to Lisbon, it leaves January 9 at 8:35 am, code K3J-H7Q. Dinner at Zé da Mouraria on the 10th of January.';
    const result = fromAiRead({ kind: 'trip', stops: [
      { date: '2027-01-09', time: '08:35', title: 'Flight TP 202 to Lisbon', code: 'K3JH7Q' },
      { date: '2027-01-10', time: '20:00', title: 'Dinner at Ze da Mouraria' }
    ] }, source, ctx);
    expect(result.rows.map((r) => [r.cells[1], !!r.check, !!r.off])).toEqual([['Flight TP 202 to Lisbon', false, false], ['Dinner at Ze da Mouraria', true, true]]);
    const added = result.apply(blankData('trip')).data as TripData;
    expect(added.stops[0]).toMatchObject({ kind: 'flight', ref: 'K3JH7Q' });
    expect(added.stops[1]).not.toHaveProperty('check');
  });

  it('never adds a recipe step the text does not say', () => {
    const result = fromAiRead({ kind: 'kitchen', recipe: { title: 'Dal', servings: 6, ingredients: ['2 cups red lentils', '1 tsp saffron'], steps: ['Simmer the red lentils until soft.', 'Garnish with toasted almonds and serve immediately.'] } },
      'gran used 2 cups red lentils, you simmer them until soft and that is it', ctx);
    expect(result.rows.map((r) => !!r.check)).toEqual([false, true]);
    expect(result.skipped).toHaveLength(1);
    const { recipes } = result.apply(blankData('kitchen')).data as KitchenData;
    expect(recipes[0].steps).toEqual(['Simmer the red lentils until soft.']);
    expect(recipes[0].servings).toBeUndefined();
  });
});
