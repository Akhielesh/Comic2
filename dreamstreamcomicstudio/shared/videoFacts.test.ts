import { describe, expect, it } from 'vitest';
import { aboutIn, chaptersIn, lengthWords, momentFor, playClock, secondsOf, stateWords, subjectWords } from './videoFacts';

const LISTED = `A slow walk through sharpening a kitchen knife on two stones.
Links: https://example.com/stones

Chapters:
0:00 Intro
1:20 - Picking a stone
(4:12) Finding the angle
9:05 Polishing and testing
Subscribe for more!`;

describe('lengths', () => {
  it('reads a clock and the long form, and nothing else', () => {
    expect(secondsOf('4:05')).toBe(245);
    expect(secondsOf('1:02:03')).toBe(3723);
    expect(secondsOf('PT1H2M3S')).toBe(3723);
    expect(secondsOf('P1DT1S')).toBe(86_401);
    for (const bad of ['', '0:00', 'PT0S', 'LIVE', '4:75', null, -3]) expect(secondsOf(bad)).toBeUndefined();
  });
  it('says them on a clock and in words', () => {
    expect(playClock(245.9)).toBe('4:05');
    expect(playClock(3723)).toBe('1:02:03');
    expect([20, 60, 734, 3600, 3900].map(lengthWords)).toEqual(['20 sec', '1 min', '12 min', '1 h', '1 h 5 min']);
  });
});

describe('chapters', () => {
  it('reads a list with one to a line, however it is punctuated', () => {
    expect(chaptersIn(LISTED)).toEqual([
      { at: 0, title: 'Intro' },
      { at: 80, title: 'Picking a stone' },
      { at: 252, title: 'Finding the angle' },
      { at: 545, title: 'Polishing and testing' }
    ]);
    expect(chaptersIn('Opening 0:00\nThe turn 2:30\nEnding 5:00').map((c) => c.title)).toEqual(['Opening', 'The turn', 'Ending']);
  });
  it('reads a list whose lines were dropped', () => {
    expect(chaptersIn('All about tides. 0:00 Hello 1:10 The moon 3:45 Spring tides').map((c) => [c.at, c.title])).toEqual([[0, 'Hello'], [70, 'The moon'], [225, 'Spring tides']]);
  });
  it('is no list without a start at 0:00, three marks, a forward order, or time left in the video', () => {
    expect(chaptersIn('1:00 One\n2:00 Two\n3:00 Three')).toEqual([]);
    expect(chaptersIn('0:00 One\n2:00 Two')).toEqual([]);
    expect(chaptersIn('We meet at 7:30 and leave at 9:15, back by 10:45.')).toEqual([]);
    expect(chaptersIn('0:00 One\n2:00 Two\n3:00 Three\n1:00 Another list')).toHaveLength(3);
    expect(chaptersIn('0:00 One\n2:00 Two\n3:00 Three', 150)).toEqual([]);
    expect(chaptersIn(undefined)).toEqual([]);
  });
});

describe('what it is about', () => {
  it('keeps the maker’s words and drops links, asides and the chapter list', () => {
    expect(aboutIn(LISTED)).toBe('A slow walk through sharpening a kitchen knife on two stones.');
    expect(aboutIn('Follow me on Instagram\nhttps://example.com')).toBeUndefined();
    expect(aboutIn(undefined)).toBeUndefined();
  });
  it('ends on a sentence when it is long', () => {
    const text = aboutIn(`${'The sea rises twice a day. '.repeat(40)}`, 200)!;
    expect(text.length).toBeLessThanOrEqual(200);
    expect(text.endsWith('day.')).toBe(true);
    expect(aboutIn('word '.repeat(100), 60)!.endsWith('…')).toBe(true);
  });
});

describe('the moment that answers', () => {
  const chapters = chaptersIn(LISTED);
  it('is the one chapter whose title holds what was asked', () => {
    expect(momentFor('what angle to sharpen a kitchen knife', chapters, 'How to sharpen a kitchen knife')).toMatchObject({ at: 252, title: 'Finding the angle', words: 1 });
    expect(momentFor('picking stones', chapters, 'Knife care')).toMatchObject({ at: 80, words: 2 });
  });
  it('is not named when only the subject of the whole video matches, when two match alike, or when nothing does', () => {
    expect(momentFor('sharpen a knife', chaptersIn('0:00 Hello\n1:00 Sharpening\n2:00 Bye'), 'Sharpen a knife')).toBeNull();
    expect(momentFor('tides', chaptersIn('0:00 High tides\n1:00 Low tides\n2:00 Bye'), 'The sea')).toBeNull();
    expect(momentFor('bread', chapters)).toBeNull();
    expect(momentFor('how to', chapters)).toBeNull();
  });
  it('reads other scripts and accents', () => {
    expect(subjectWords('Résumé tips')).toEqual(['resume']);
    expect(momentFor('打ち方', [{ at: 0, title: 'はじめに' }, { at: 60, title: '打ち方' }, { at: 90, title: 'まとめ' }])).toMatchObject({ at: 60 });
  });
});

it('says why a video does not play, and nothing when it does', () => {
  expect(stateWords('elsewhere', 'Vimeo')).toBe('Its maker lets it play only on Vimeo');
  expect(stateWords('gone')).toMatch(/taken it down/);
  expect(stateWords('plays')).toBeNull();
  expect(stateWords(undefined)).toBeNull();
});
