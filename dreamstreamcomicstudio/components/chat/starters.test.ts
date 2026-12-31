// The starters' sentences: every one has something to fill in, and only their own brackets count as parts.
import { describe, expect, it } from 'vitest';
import { blanksIn, nextBlank, STARTERS } from './starters';

describe('starters', () => {
  it('covers the seven needs, each with a part to fill in and a line on what comes back', () => {
    expect(STARTERS.map((s) => s.label)).toEqual(['Plan a trip', 'Look at my spending', 'Cook tonight', 'Study something', 'Catch up on email', 'Build an app on GitHub', 'Make a comic']);
    for (const s of STARTERS) {
      expect(blanksIn(s.template).length).toBeGreaterThan(0);
      expect(s.hint).not.toMatch(/!|\u2014/);
    }
  });

  it('finds the parts in order and moves on from the caret, then back to the first', () => {
    const text = STARTERS[0].template;
    expect(blanksIn(text).map((b) => b.name)).toEqual(['place', 'number', 'what you enjoy']);
    const first = nextBlank(text)!;
    expect(text.slice(first.start, first.end)).toBe('[place]');
    const second = nextBlank(text, first.end)!;
    expect(second.name).toBe('number');
    expect(nextBlank(text, text.length)!.name).toBe('place');
  });

  it("leaves a person's own brackets alone", () => {
    expect(blanksIn('See [this link](https://x.y) and [draft 2]')).toEqual([]);
    expect(nextBlank('Plan a trip to Rome for 4 days.')).toBeNull();
  });
});
