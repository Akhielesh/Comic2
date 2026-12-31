// The line under a phone's comic name: short enough to be read whole beside the header's buttons (360 px), and always the
// same step the stage strip names.
import { describe, expect, it } from 'vitest';
import { stageFacts, stageView, type StageFacts, type StageNextKey } from '../../../shared/comic/stage';
import { createEmptyDoc } from '../../../shared/comic/doc';
import { PAGES_BEING_WRITTEN, phoneStep, YES_WAITS } from './stageMarks';

const KEYS: StageNextKey[] = [
  'review_estimate', 'review_work_plan', 'resume_work_plan', 'answer_director', 'resume_draft', 'tell_story', 'choose_look', 'pick_look', 'follow_planning', 'plan_pages', 'plan_rest',
  'review_plan', 'watch_drawing', 'draw_pages', 'draw_rest', 'publish', 'update_published', 'see_paused', 'read',
  'add_photos', 'read_book', 'check_words', 'see_cast', 'make_storyboard', 'review_storyboard', 'draw_book'
];
const labelOf = (key: StageNextKey) => stageView({ ...stageFacts(createEmptyDoc('d', 'T', 1)), next: key }).next.label;

describe('phoneStep', () => {
  it('fits under the name for every step of a comic', () => {
    for (const key of KEYS) expect(phoneStep({ key, label: labelOf(key) }).length, key).toBeLessThanOrEqual(20);
    // Publish has three labels under its one key.
    const publish: StageFacts = { ...stageFacts(createEmptyDoc('d', 'T', 1)), next: 'publish' };
    for (const facts of [{ ...publish, outOfDate: 12 }, { ...publish, cover: 'todo' as const }]) expect(phoneStep(stageView(facts).next).length).toBeLessThanOrEqual(20);
  });

  it('a yes to give, pages being written, and a step with no shorter words', () => {
    expect(phoneStep({ key: 'review_work_plan', label: 'See your book' })).toBe(YES_WAITS);
    expect(phoneStep({ key: 'follow_planning', label: 'Follow the Director' }, true)).toBe(PAGES_BEING_WRITTEN);
    expect(phoneStep({ key: 'pick_look', label: 'Pick a look' })).toBe('Next: pick a look');
    // One key, two steps: the cover first, then publishing.
    expect(phoneStep({ key: 'publish', label: 'Make the cover' })).toBe('Next: make the cover');
    expect(phoneStep({ key: 'publish', label: 'Read and publish' })).toBe('Next: read it');
    // The same key again, when pages changed after they were drawn.
    expect(phoneStep({ key: 'publish', label: 'Redraw the changed pages' })).toBe('Next: redraw pages');
  });
});
