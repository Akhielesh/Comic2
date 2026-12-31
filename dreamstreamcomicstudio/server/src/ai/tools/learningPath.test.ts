// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { coerceLearningPath } from './learningPath.js';

describe('coerceLearningPath', () => {
  it('keeps why, drops links that are not https, and never gives two steps one id', () => {
    const p = coerceLearningPath({ title: 'T', modules: [
      { title: 'A', steps: [{ id: 's1', title: 'One', why: 'First.', estMinutes: 10 }] },
      { title: 'B', steps: [{ id: 's1', title: 'Two', url: 'http://example.com' }, { title: '' }] }
    ] })!;
    expect(p.modules.flatMap((m) => m.steps.map((s) => s.id))).toEqual(['s1', 'm2-s1-s1']);
    expect(p.modules[0].steps[0].why).toBe('First.');
    expect(p.modules[1].steps[0].url).toBeUndefined();
    expect(p.estMinutes).toBe(10);
  });
  it('is nothing without a title or steps', () => {
    expect(coerceLearningPath({ title: 'T', modules: [{ title: 'A', steps: [] }] })).toBeNull();
  });
});
