import { describe, expect, it } from 'vitest';
import { longStorySource } from './storySource.js';

describe('longStorySource', () => {
  it('keeps a handmade book\'s scenes whole: each is excerpted on its own, the breaks stay', () => {
    const scene = (k: number) => Array.from({ length: 80 }, (_, i) => `Scene ${k} sentence ${i} goes on a little.`).join(' ');
    const script = [scene(1), scene(2), scene(3)].join('\n\n* * *\n\n');
    const out = longStorySource(script, 12, 4000);
    expect(out.length).toBeLessThanOrEqual(4000 + 200);
    expect(out.split('* * *')).toHaveLength(3);
    for (const k of [1, 2, 3]) {
      expect(out).toContain(`Scene ${k} sentence 0 `);
      expect(out).toContain(`Scene ${k} sentence 79 `);
    }
  });

  it('a source without scene breaks is excerpted as before', () => {
    const script = Array.from({ length: 400 }, (_, i) => `Line ${i} of the story.`).join(' ');
    expect(longStorySource(script, 10, 3000)).not.toContain('* * *');
  });
});
