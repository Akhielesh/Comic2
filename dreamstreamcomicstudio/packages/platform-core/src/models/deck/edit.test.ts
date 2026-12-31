// @vitest-environment node
//
// What a person changes in a deck: each change answers a new story and leaves the old one as it was.
import { describe, expect, it } from 'vitest';
import { copySlide, editSlide, hideSlide, layoutStory, moveSlide, placeSlides, readField, removeSlide, writeField, type DeckStory, type StorySlide } from './index.js';

const story = (): DeckStory => ({
  v: 1, title: 'A deck', size: '16:9', look: 'studio',
  slides: [
    { id: 's1', title: 'Open' },
    { id: 's2', title: 'Points', points: [{ text: 'One', detail: 'More' }, { text: 'Two' }], notes: 'Say it.' },
    { id: 's3', title: 'Table', table: { head: ['A', 'B'], rows: [['1', '2']] } },
    { id: 's4', title: 'End', points: [{ text: 'Do this' }] },
  ],
});
const ids = (s: DeckStory) => s.slides.map((x) => x.id);

describe('the words of a field', () => {
  const slide = (): StorySlide => story().slides[1];

  it('change where they stand, and the slide from before is untouched', () => {
    const before = slide();
    const after = writeField(before, 'points.0.text', ' First\nof all ');
    expect(readField(after, 'points.0.text')).toBe('First of all');
    expect(before.points![0].text).toBe('One');
    expect(writeField(before, 'points.0.text', 'One')).toBe(before);
  });

  it('emptied, take their line with them; a title keeps its words', () => {
    expect(writeField(slide(), 'points.1.text', '').points).toEqual([{ text: 'One', detail: 'More' }]);
    expect(writeField(slide(), 'points.0.detail', '').points![0]).toEqual({ text: 'One' });
    expect(writeField(slide(), 'title', '  ').title).toBe('Points');
    expect(writeField(slide(), 'notes', '').notes).toBeUndefined();
    expect(writeField(story().slides[2], 'table.rows.0.1', '').table!.rows).toEqual([['1', '']]);
  });

  it('keep their lines in the notes', () => {
    expect(writeField(slide(), 'notes', 'One\nTwo').notes).toBe('One\nTwo');
  });

  it('are the only thing that can be written: no other key of a slide', () => {
    for (const field of ['id', 'hidden', 'picture.url', '__proto__.x', 'points.length', 'sources.0.url']) expect(writeField(slide(), field, 'x')).toEqual(slide());
  });
});

describe('the slides', () => {
  it('move, and one that was the opening keeps its layout', () => {
    const moved = moveSlide(story(), 's1', 2);
    expect(ids(moved)).toEqual(['s2', 's3', 's1', 's4']);
    expect(layoutStory(moved).scenes.filter((s) => s.of === 's1')[0].kind).toBe('opening');
    expect(moveSlide(story(), 's1', 0).slides).toEqual(story().slides);
    expect(ids(moveSlide(story(), 's2', 99))).toEqual(['s1', 's3', 's4', 's2']);
  });

  it('are copied under an id of their own, right after', () => {
    const { story: next, id } = copySlide(story(), 's2');
    expect(ids(next)).toEqual(['s1', 's2', id, 's3', 's4']);
    expect(ids(copySlide(next, id).story).filter((x, i, all) => all.indexOf(x) !== i)).toEqual([]);
  });

  it('are taken out, but never the last one', () => {
    expect(ids(removeSlide(story(), 's2'))).toEqual(['s1', 's3', 's4']);
    const one = { ...story(), slides: [story().slides[0]] };
    expect(removeSlide(one, 's1')).toBe(one);
  });

  it('are hidden and shown, and keep their number', () => {
    const hidden = hideSlide(story(), 's2', true);
    const scenes = layoutStory(hidden).scenes;
    expect(scenes.map((s) => [s.number, s.hidden])).toEqual([[1, false], [2, true], [3, false], [4, false]]);
    expect(hideSlide(hidden, 's2', false)).toEqual(story());
  });

  it('of an answer go in the place of one or after it, with ids nobody has', () => {
    const fresh: StorySlide[] = [{ id: 's1', title: 'New A' }, { id: 's2', title: 'New B' }];
    const after = placeSlides(story(), fresh, 1, 'after');
    expect(after.slides.map((s) => s.title)).toEqual(['Open', 'Points', 'New A', 'New B', 'Table', 'End']);
    expect(new Set(ids(after)).size).toBe(6);
    const instead = placeSlides(story(), fresh.slice(0, 1), 1, 'replace');
    expect(instead.slides.map((s) => s.title)).toEqual(['Open', 'New A', 'Table', 'End']);
  });

  it('that are not there change nothing', () => {
    const s = story();
    expect(editSlide(s, 'nope', (x) => ({ ...x, title: 'x' }))).toBe(s);
    expect(moveSlide(s, 'nope', 0)).toBe(s);
    expect(copySlide(s, 'nope').story).toBe(s);
  });
});
