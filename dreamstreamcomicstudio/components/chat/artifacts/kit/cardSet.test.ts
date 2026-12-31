import { describe, expect, it } from 'vitest';
import { evenCards, layoutCards, type CardSize } from './cardSet';

const rows = (sizes: CardSize[], width: number) => {
  const l = layoutCards(sizes, width);
  return l.kind === 'rows' ? l.rows : 'swipe';
};
const glances = (n: number) => Array<CardSize>(n).fill('glance');

describe('layoutCards', () => {
  it('stands small cards side by side when each has its width, and stacks them when it does not', () => {
    expect(rows(glances(2), 720)).toEqual([[0, 1]]);
    expect(rows(glances(2), 340)).toEqual([[0], [1]]);
    expect(rows(['card', 'card'], 720)).toEqual([[0, 1]]);
    expect(rows(['card', 'card'], 600)).toEqual([[0], [1]]);
  });

  it('shares a run out evenly instead of leaving one alone', () => {
    expect(rows(glances(4), 850)).toEqual([[0, 1], [2, 3]]);
    expect(rows(glances(3), 850)).toEqual([[0, 1, 2]]);
  });

  it('gives a wide card the whole row and keeps the reading order', () => {
    expect(rows(['glance', 'wide', 'glance'], 720)).toEqual([[0], [1], [2]]);
  });

  it('becomes a row to swipe only when the set would push the answer too far down', () => {
    expect(rows(['wide', 'wide'], 720)).toEqual([[0], [1]]);
    expect(rows(['wide', 'wide', 'wide'], 720)).toBe('swipe');
    expect(rows(glances(8), 720)).toHaveLength(4);
    expect(rows(glances(9), 720)).toBe('swipe');
    expect(rows(glances(4), 340)).toHaveLength(4);
    expect(rows(glances(5), 340)).toBe('swipe');
  });

  it('is a column before it has been measured', () => {
    expect(rows(glances(2), 0)).toEqual([[0], [1]]);
  });
});

describe('evenCards', () => {
  it('draws near heights to one line and leaves a much shorter card at its own height', () => {
    expect(evenCards([[0, 1], [2, 3]], [200, 230, 120, 300])).toEqual([0, 1]);
  });
});
