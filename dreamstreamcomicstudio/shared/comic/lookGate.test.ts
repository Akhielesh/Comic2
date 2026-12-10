// The look gate (dr-eye): the Director may look only when asked about how a named (or open) page looks.
import { describe, expect, it } from 'vitest';
import { isLookTurn, namedPages, namesCover } from './lookGate';

describe('isLookTurn', () => {
  it.each([
    'Can you look at page 3?',
    'how does page 2 look',
    'the hands on page 4 look wrong',
    'Check pages 2 and 5 for mistakes',
    "something looks off with the cover",
    'is the cover art too dark?',
    'p3 balloons look cramped',
    'does this page look consistent with the last one?',
    'is Maya on-model on page 3?',
    'Look closer at page 3 and tell me what you see.',
    "how's the cover looking?",
    'what do you think of page 5?',
    'take a quick look at pages 2 and 4',
    'any problems with page 6?',
    'review page 2 for me'
  ])('looks on %s', (text) => {
    expect(isLookTurn(text)).toBe(true);
  });

  it.each([
    'Add a dragon on page 3',
    'make page 2 the climax',
    'draw the cover',
    'translate it into Hindi',
    'delete page 4 and fix the speech bubble',
    'restore the previous version of page 2, the faces were more consistent',
    'swap pages 2 and 3 and move the balloon up',
    'the hands look wrong', // no page named, nothing open
    'write a funnier line for Maya',
    // A change asked in look words, a check of the words, a text error: none is an ask to look.
    'make page 3 look scarier',
    'is there a way to make page 3 look darker?',
    "fix the error in page 2's caption",
    'check the spelling on page 4',
    'can you proofread page 2?',
    'change the look of page 3 to noir',
    'what do you think about adding a dragon to page 3?',
    ''
  ])('does not look on %s', (text) => {
    expect(isLookTurn(text)).toBe(false);
  });

  it('an open page counts as named', () => {
    expect(isLookTurn('the hands look wrong', { focusPage: true })).toBe(true);
    expect(isLookTurn('make it longer', { focusPage: true })).toBe(false);
    // "I see" is not an ask to look, even with a page open.
    expect(isLookTurn('I see, make it night', { focusPage: true })).toBe(false);
    expect(isLookTurn('see you tomorrow', { focusPage: true })).toBe(false);
  });

  it('never throws on odd input', () => {
    expect(isLookTurn(undefined)).toBe(false);
    expect(isLookTurn(42 as unknown)).toBe(false);
  });
});

describe('namedPages / namesCover', () => {
  it('reads lists and ranges', () => {
    expect(namedPages('look at page 3')).toEqual([3]);
    expect(namedPages('pages 2 and 4')).toEqual([2, 4]);
    expect(namedPages('pages 2-4')).toEqual([2, 3, 4]);
    expect(namedPages('p5 and p.7')).toEqual([5, 7]);
    expect(namedPages('nothing')).toEqual([]);
  });
  it('the cover', () => {
    expect(namesCover('how does the cover look')).toBe(true);
    expect(namesCover('page 2')).toBe(false);
  });
});
