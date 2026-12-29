import { describe, expect, it } from 'vitest';
import { PLAN_PROGRESS_LIMITS, planProgressLabel, planProgressOf } from './events.js';

const panel = { n: 1, box: { x: 0, y: 0, w: 1, h: 0.5 }, shot: 'wide', speech: 1, captions: 0, sfx: 0 };

describe('plan_progress', () => {
  it('says what is being written in one line', () => {
    expect(planProgressLabel({ phase: 'outline', done: 0, total: 12 })).toBe('Pacing the story over 12 pages');
    expect(planProgressLabel({ phase: 'pages', done: 3, total: 12 })).toBe('Writing page 4 of 12');
    expect(planProgressLabel({ phase: 'pages', done: 0, total: 1 })).toBe('Writing the page');
    expect(planProgressLabel({ phase: 'pages', done: 12, total: 12 })).toBe('Checking that every page fits its words');
    expect(planProgressLabel({ phase: 'checking', done: 12, total: 12 })).toBe('Checking that every page fits its words');
  });

  it('reads a well-formed payload and drops only the parts that do not read', () => {
    const read = planProgressOf({
      id: 'plan_1', phase: 'pages', total: 3, done: 9,
      outline: [{ n: 1, summary: ' Maya   finds the map. ' }, { n: 7, summary: 'past the end' }, 'junk'],
      pages: [
        { n: 1, summary: 'x', panels: [panel, { ...panel, box: { x: 0, y: 0, w: 'wide', h: 1 } }, { ...panel, n: 2, shot: 'drone', speech: -4 }] },
        { n: 2, summary: 'no panels', panels: [] }
      ]
    });
    expect(read).toEqual({
      id: 'plan_1', phase: 'pages', total: 3, done: 3,
      outline: [{ n: 1, summary: 'Maya finds the map.' }],
      pages: [{ n: 1, summary: 'x', panels: [panel, { ...panel, n: 2, shot: 'medium', speech: 0 }] }]
    });
  });

  it('refuses a payload with no id, phase or size, and caps what one event may carry', () => {
    for (const bad of [null, 'x', [], { phase: 'pages', total: 2 }, { id: 'p', phase: 'dreaming', total: 2 }, { id: 'p', phase: 'pages', total: 0 }]) expect(planProgressOf(bad)).toBeUndefined();
    const rows = Array.from({ length: 90 }, (_, i) => ({ n: i + 1, summary: 'y'.repeat(900) }));
    const read = planProgressOf({ id: 'p', phase: 'pages', total: 90, done: 0, outline: rows })!;
    expect(read.outline).toHaveLength(PLAN_PROGRESS_LIMITS.pages);
    expect(read.outline![0].summary).toHaveLength(PLAN_PROGRESS_LIMITS.summaryChars);
  });
});
