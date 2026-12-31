import { describe, expect, it } from 'vitest';
import { agesInWords, agesOf, childrenInWords, seatsFor } from './ages';

describe('the ages of the children', () => {
  it('count only with one for every child', () => {
    expect(agesOf({ children: 2, childAges: [4, 9] })).toEqual([4, 9]);
    for (const people of [{}, { children: 2 }, { children: 2, childAges: [] }, { children: 2, childAges: [4] }, { childAges: [4] }, { children: 1, childAges: [18] }, { children: 1, childAges: [2.5] }, { children: 1, childAges: [-1] }]) {
      expect(agesOf(people), JSON.stringify(people)).toBeNull();
    }
  });
  it('are said the way people say them', () => {
    expect(agesInWords([0, 4, 9])).toBe('under 1, 4 and 9');
    expect(childrenInWords({ children: 1, childAges: [4] })).toBe('1 child aged 4');
    expect(childrenInWords({ children: 3, childAges: [4] })).toBe('3 children');
  });
  it('say who pays for a seat: a baby flies on a lap, one for each grown-up, and from 12 on they pay as an adult', () => {
    expect(seatsFor(2, [4, 9])).toEqual({ adults: 2, children: 2, onLap: 0, inSeat: 0 });
    expect(seatsFor(2, [1, 2, 11, 12, 17])).toEqual({ adults: 4, children: 2, onLap: 1, inSeat: 0 });
    // The lap of a child of 13 is none.
    expect(seatsFor(1, [0, 1, 13])).toEqual({ adults: 2, children: 0, onLap: 1, inSeat: 1 });
  });
});
