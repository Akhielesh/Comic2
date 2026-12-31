// What counts as "review my comic" and what counts as a complaint about it. Invented messages only.
import { describe, expect, it } from 'vitest';
import { asksForReview, bookComplaint, LOOK_AT_COVER, lookCloserText, REVIEW_MY_COMIC } from './reviewAsk';
import { isLookTurn } from './lookGate';

describe('asksForReview', () => {
  it('the chip sends exactly the words that get the free answer', () => {
    expect(REVIEW_MY_COMIC).toEqual({ label: 'Review my comic', say: 'Review my comic' });
    expect(asksForReview(REVIEW_MY_COMIC.say)).toBe(true);
  });

  it.each([
    'Review my comic',
    'review my comic please',
    'Hey, can you review my comic?',
    'Review the whole book.',
    'check my comic',
    'Please check my comic for mistakes',
    'go over my pages',
    'do a full review',
    'any problems with my comic?',
    'Any problems?',
    'are there any mistakes in my comic?',
    'Do you see any issues with the book?',
    "what's wrong with my comic?",
    'What’s wrong with my comic?',
    'whats wrong with my comic',
    'what is wrong with the book',
    'is anything wrong with my comic?',
    'is there anything to fix?',
    'what should I fix?',
    'what needs fixing in my comic?',
    'So what should I fix in my book?'
  ])('%s', (text) => {
    expect(asksForReview(text)).toBe(true);
  });

  it.each([
    '',
    '   ',
    'review',
    'review page 3',
    'any problems with page 3?',
    "what's wrong with the cover?",
    "what's wrong with Maya?",
    'what is my comic about?',
    'check the spelling',
    'check my comic and then draw page 4',
    'review my comic and fix everything',
    'nothing wrong',
    'my comic is wrong',
    'how much does my comic cost?',
    'share my comic',
    'make my comic better',
    'any ideas?',
    'is my comic private?'
  ])('not: %s', (text) => {
    expect(asksForReview(text)).toBe(false);
  });

  it('never throws on something that is not text', () => {
    for (const v of [undefined, null, 3, {}, []]) {
      expect(asksForReview(v)).toBe(false);
      expect(bookComplaint(v)).toBe(false);
    }
  });
});

describe('bookComplaint', () => {
  it.each([
    'the drawing style keeps changing from page to page',
    'make the book consistent, it looks random',
    'the faces look weird',
    'page 3 is all wrong',
    'Her hair is different on every page',
    'the dog changes colour from page to page',
    'there is nobody in the boat',
    'the boat is missing on page 2',
    'the cover is bad it doesnt look right',
    "the pictures don't match the story",
    "I don't like the drawings",
    "I don't like how he looks",
    "I don't like it",
    'something is off with the hands',
    "it's too dark",
    'the text is hard to read',
    'why does it keep changing? the colours are different on each page',
    'This is not right.',
    'the characters look like someone else'
  ])('%s', (text) => {
    expect(bookComplaint(text)).toBe(true);
  });

  it.each([
    '',
    'draw page 3',
    'make him look weird',
    'add a scene where the robot looks broken',
    'I want the ending to feel creepy',
    'the baby goes to a different planet on page 4',
    'the dragon should look strange',
    'does page 3 look wrong?',
    'write that she says "this is all wrong"',
    'the story is about a broken robot',
    'thanks, it looks great',
    'he is off to school',
    'he changes trains on page 4',
    'they are off to the lake',
    'what happens next?',
    'make it darker',
    // Praise in the words of a complaint.
    "they don't look weird any more",
    "it doesn't look bad at all",
    'nothing looks wrong to me',
    "I don't think it looks bad",
    'the faces are not weird any more, thanks'
  ])('not: %s', (text) => {
    expect(bookComplaint(text)).toBe(false);
  });
});

it('"Look closer at page 1" is a message the Director may look on', () => {
  expect(isLookTurn(lookCloserText(1))).toBe(true);
  expect(isLookTurn(LOOK_AT_COVER)).toBe(true);
  expect(asksForReview(lookCloserText(1))).toBe(false);
  expect(bookComplaint(lookCloserText(1))).toBe(false);
});
