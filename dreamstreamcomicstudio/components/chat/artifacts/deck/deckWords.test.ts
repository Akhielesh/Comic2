import { describe, expect, it } from 'vitest';
import { layoutStory, type DeckStory, type StorySlide } from '../../../../packages/platform-core/src/models/deck';
import { addAsk, arguesWords, clock, countWords, deckSources, holdsWords, minutesToSay, pictureWords, redoAsk, redoWishes, unsourcedSlides, unsourcedWords } from './deckWords';

const deck = (slides: Omit<StorySlide, 'id'>[], over: Partial<DeckStory> = {}): DeckStory => ({ v: 1, title: 'Bikes', size: '16:9', look: 'studio', slides: slides.map((s, i) => ({ id: `s${i + 1}`, ...s })), ...over });
const chart = { type: 'bar' as const, labels: ['a', 'b'], series: [{ name: 'n', values: [1, 2] }] };

describe('what the card says about a deck', () => {
  it('counts the slides and names what is in them besides words', () => {
    const some = deck([{ title: 'Bikes' }, { title: 'x', chart }, { title: 'y', chart }, { title: 'z', quote: { text: 'Go' } }]);
    expect(holdsWords(some, layoutStory(some))).toBe('4 slides with 2 charts and a quote');
    const hidden = deck([{ title: 'Bikes' }, { title: 'x', chart, hidden: true }]);
    expect(holdsWords(hidden, layoutStory(hidden))).toBe('2 slides, 1 left out of the show. With a chart');
    const plain = deck([{ title: 'Bikes' }]);
    expect(holdsWords(plain, layoutStory(plain))).toBe('1 slide');
    expect(countWords(layoutStory(plain))).toBe('1 slide');
  });

  it('says what the deck argues, else the first thing it says, else nothing', () => {
    expect(arguesWords(deck([{ title: 'Bikes', say: 'A start.' }], { argues: ' Bikes win. ' }))).toBe('Bikes win.');
    expect(arguesWords(deck([{ title: 'Bikes', say: 'A start.' }, { title: 'x' }]))).toBe('A start.');
    expect(arguesWords(deck([{ title: 'Bikes' }, { title: 'Most trips are short' }]))).toBe('Most trips are short');
    expect(arguesWords(deck([{ title: 'Bikes' }]))).toBe('');
  });

  it('names each source once with every slide that rests on it, and the slides that have none', () => {
    const survey = { name: 'City survey', url: 'https://example.com/a' };
    const d = deck([{ title: 'Bikes' }, { title: 'x', chart, sources: [survey] }, { title: 'y', chart }, { title: 'z', quote: { text: 'Go' }, sources: [survey, { name: 'A book' }] }, { title: 'w', table: { head: ['a'], rows: [['b']] } }]);
    const drawn = layoutStory(d);
    expect(deckSources(d, drawn)).toEqual([{ ...survey, on: [2, 4] }, { name: 'A book', on: [4] }]);
    expect(unsourcedSlides(d, drawn)).toEqual([3, 5]);
    expect(unsourcedWords([3, 5])).toBe('Slides 3 and 5 show figures or a quote without saying where they come from.');
    expect(unsourcedWords([])).toBe('');
  });

  it('says which pictures are missing and why', () => {
    expect(pictureWords([], [])).toEqual([]);
    expect(pictureWords([3], [1, 2])).toEqual(['No picture that may be used freely was found for slide 3.', 'The pictures for slides 1 and 2 did not load, so they are laid out without them.']);
  });

  it('guesses how long the talk takes only when there are enough notes to guess from', () => {
    const note = (n: number): string => Array.from({ length: n }, () => 'word').join(' ');
    expect(minutesToSay(deck([{ title: 'a', notes: note(300) }, { title: 'b', notes: note(90) }]))).toBe(3);
    expect(minutesToSay(deck([{ title: 'a', notes: note(300) }, { title: 'b' }, { title: 'c' }]))).toBeNull();
    // A slide left out of the show is not said.
    expect(minutesToSay(deck([{ title: 'a', notes: note(130) }, { title: 'b', notes: note(900), hidden: true }]))).toBe(1);
    expect(minutesToSay(deck([{ title: 'a', hidden: true }]))).toBeNull();
  });

  it('writes the clock of the show', () => {
    expect([0, 9.7, 61, 3599, 3661].map(clock)).toEqual(['0:00', '0:09', '1:01', '59:59', '1:01:01']);
  });
});

describe('what is asked in the chat', () => {
  const d = deck([{ title: 'Bikes' }, { title: 'Most trips are short', chart }]);

  it('names the deck, the slide and what stands on it', () => {
    expect(redoAsk(d, d.slides[1], 2, 'Show it as a line')).toMatch(/^Redo slide 2 of the deck "Bikes": Show it as a line\.\n\nIt says now:\nMost trips are short/);
    expect(redoAsk(d, d.slides[1], 2, 'Is it right?')).toContain('Is it right?\n');
    expect(redoAsk(d, d.slides[1], 2, ' ')).toMatch(/^Redo slide 2 of the deck "Bikes"\.\n/);
    expect(addAsk(d, d.slides[1], 2, 'cost')).toBe('Add a slide to the deck "Bikes", after slide 2 ("Most trips are short"), about cost.');
  });

  it('sends no more of a long slide than is needed to know it', () => {
    const long = deck([{ title: 'Bikes', points: Array.from({ length: 12 }, () => ({ text: 'word '.repeat(60).trim() })) }]);
    expect(redoAsk(long, long.slides[0], 1, 'Shorter').length).toBeLessThan(1400);
  });

  it('offers wishes that suit the slide', () => {
    expect(redoWishes(d.slides[1])).toEqual(['Make it shorter', 'Find the source and put it on the slide', 'Add a picture', 'Write notes for it']);
    expect(redoWishes({ id: 'a', title: 'T', notes: 'x', figures: [{ value: '3', label: 'l' }], sources: [{ name: 's' }], picture: { alt: 'a', url: 'https://example.com/a.jpg' } })).toEqual(['Make it shorter', 'Show it as a chart']);
  });
});
