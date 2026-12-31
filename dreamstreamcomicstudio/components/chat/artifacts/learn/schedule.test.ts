import { describe, expect, it } from 'vitest';
import { NEW_A_DAY, answered, asksOf, dayStart, deckFile, levelsOf, memoryOf, planOf, typedAnswer, whenBack } from './schedule';

const now = new Date(2027, 0, 5, 14, 30).getTime();
const min = 60_000;
const inDays = (d: number) => dayStart(now, d);

describe('when a card comes back', () => {
  it('a new card: ten minutes, an hour, tomorrow or in four days', () => {
    expect((['again', 'hard', 'good', 'easy'] as const).map((g) => whenBack(answered(undefined, g, now).due, now))).toEqual(['in 10 min', 'in 1 hour', 'tomorrow', 'in 4 days']);
  });
  it('grows after each right answer, and starts again after a wrong one', () => {
    let m = answered(undefined, 'good', now);
    const gaps = [m.every];
    for (let i = 0; i < 4; i += 1) {
      m = answered(m, 'good', m.due + 60 * min);
      gaps.push(m.every);
    }
    expect(gaps).toEqual([1, 3, 8, 20, 50]);
    const missed = answered(m, 'again', now);
    expect([missed.every, missed.ease, missed.missed]).toEqual([0, 2.3, 1]);
  });
  it('hard is always sooner than good, and good sooner than easy', () => {
    for (const every of [1, 2, 5, 12, 40, 200]) {
      const m = { due: now, every, ease: 1.3, seen: 4, missed: 0, first: 0, last: inDays(-every) };
      const [h, g, e] = (['hard', 'good', 'easy'] as const).map((x) => answered(m, x, now).every);
      expect(h).toBeGreaterThan(every);
      expect(g).toBeGreaterThanOrEqual(h);
      expect(e).toBeGreaterThan(g);
    }
  });
  it('is never put away for more than a year', () => {
    expect(answered({ due: now, every: 300, ease: 2.5, seen: 9, missed: 0, first: 0, last: 0 }, 'easy', now).every).toBe(365);
  });
  it('says the time the way one would', () => {
    expect([whenBack(now - 1, now), whenBack(inDays(1), now), whenBack(inDays(12), now)]).toEqual(['now', 'tomorrow', 'in 12 days']);
    // Ten minutes over midnight is still ten minutes.
    const late = new Date(2027, 0, 5, 23, 55).getTime();
    expect(whenBack(late + 10 * min, late)).toBe('in 10 min');
  });
});

describe('what is asked today', () => {
  it('the due ones first, the longest wait first, then a day’s worth of new ones', () => {
    const asks = asksOf(40, 'front');
    const m = (due: number) => ({ due, every: 1, ease: 2.5, seen: 1, missed: 0, first: 0, last: 0 });
    const plan = planOf(asks, { 3: m(now - 5), 7: m(now - 50), 9: m(inDays(2)) }, now);
    expect(plan.now.slice(0, 3).map((a) => a.key)).toEqual(['7', '3', '0']);
    expect([plan.due, plan.fresh, plan.later, plan.next]).toEqual([2, NEW_A_DAY, 37 - NEW_A_DAY, inDays(2)]);
  });
  it('both sides are two memories', () => {
    expect(asksOf(2, 'both').map((a) => a.key)).toEqual(['0', '1', '0b', '1b']);
    expect(levelsOf(asksOf(2, 'both'), { 0: { due: 0, every: 30, ease: 2.5, seen: 1, missed: 0, first: 0, last: 0 } })).toEqual({ fresh: 3, learning: 0, known: 0, well: 1 });
  });
  it('takes over progress from before cards had dates', () => {
    const m = memoryOf({ known: [0], review: [2], updatedAt: now });
    expect([m[0].due, m[2].due, m[1]]).toEqual([inDays(1), now, undefined]);
  });
});

describe('a typed answer', () => {
  it('counts any of the words on the card, without the small ones and what is in brackets', () => {
    expect(['to be', 'be', 'To be!'].map((x) => typedAnswer(x, 'to be (what something is)'))).toEqual(['right', 'right', 'right']);
    expect([typedAnswer('make', 'to do, to make'), typedAnswer('love', 'to want', ['to love'])]).toEqual(['right', 'right']);
  });
  it('tells accents and a slip from a wrong word', () => {
    expect([typedAnswer('manana', 'mañana'), typedAnswer('mornin', 'morning'), typedAnswer('night', 'morning'), typedAnswer('', 'morning'), typedAnswer('bi', 'be')]).toEqual(['accent', 'close', 'wrong', 'wrong', 'wrong']);
  });
});

it('the saved file quotes what needs it', () => {
  expect(deckFile([{ front: 'say "hi"', back: 'a, b', note: 'n' }, { front: 'x', back: 'y' }])).toBe('"say ""hi""","a, b","n"\n"x","y"\n');
});
