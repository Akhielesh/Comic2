import { describe, expect, it } from 'vitest';
import { aroundOf, cleanWords, markedIn, nthOf, placeAll, wordsIn } from './slidesWords';

const slide = (html: string): HTMLElement => {
  const el = document.createElement('div');
  el.innerHTML = html;
  document.body.replaceChildren(el);
  return el;
};

describe('the letters of a drawn slide', () => {
  it('stand on lines of their own by box, cell and break, without what is not of the slide', () => {
    const words = wordsIn(slide('<div><span>Two </span><span>rivers</span></div><div>one<br>two</div><table><tr><td>A</td><td>B</td></tr></table><div data-out>button</div><svg><title>x</title></svg>'));
    expect(words.text).toBe('Two rivers\none\ntwo\nA\nB');
  });
  it('give each of the same words a place of its own, by what stands around it', () => {
    const words = wordsIn(slide('<div>the upper reach</div><div>the lower reach</div>'));
    const [lower, upper] = placeAll(words, [{ text: 'reach', before: 'the lower ' }, { text: 'reach', before: 'the upper ' }]);
    expect(words.text.slice(0, lower?.from)).toMatch(/lower $/);
    expect(words.text.slice(0, upper?.from)).toMatch(/upper $/);
  });
  it('tell the same words of one line apart by which of them it was', () => {
    const words = wordsIn(slide('<div>net of net pay</div>'));
    const at = { from: words.text.lastIndexOf('net'), to: words.text.lastIndexOf('net') + 3 };
    expect(nthOf(words, at, 'net')).toBe(2);
    expect(placeAll(words, [{ text: 'net', nth: 2 }])).toMatchObject([at]);
    expect(nthOf(words, { from: 0, to: 3 }, 'net')).toBeUndefined();
    expect(placeAll(words, [{ text: 'net' }])).toMatchObject([{ from: 0, to: 3 }]);
  });
  it('find words across the pieces they are drawn in, and none that are not there', () => {
    const words = wordsIn(slide('<div><b>Two</b> <i>riv</i><i>ers</i></div>'));
    const [hit, none] = placeAll(words, [{ text: 'two rivers' }, { text: 'lake' }]);
    expect(words.text.slice(hit?.from, hit?.to)).toBe('Two rivers');
    expect(none).toBeNull();
  });
  it('know what a selection marked, and what is around it', () => {
    const el = slide('<div>Two rivers meet</div><div>here</div>');
    const words = wordsIn(el);
    const range = document.createRange();
    range.setStart(el.querySelectorAll('div')[0].firstChild as Text, 4);
    range.setEnd(el.querySelectorAll('div')[1].firstChild as Text, 2);
    const at = markedIn(words, range);
    expect(at && words.text.slice(at.from, at.to)).toBe('rivers meet\nhe');
    expect(at && aroundOf(words, at).before.trim()).toBe('Two');
  });
});

it('copied words are clean', () => {
  expect(cleanWords(' Two\u00a0rivers\u200b \n \n\n\n meet ')).toBe('Two rivers\n\nmeet');
});
