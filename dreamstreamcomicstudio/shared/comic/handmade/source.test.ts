import { describe, expect, it } from 'vitest';
import { buildSource, editDistance, readingsAgree, sourceHashOf, sourceScript, tagCount, tidyChanges, tidyList, tidyPasses, wordsToCheck, type SourceBook } from './source';
import { synthBook, synthLine } from './__fixtures__/synthBook';
import type { HandmadeBook } from './types';

const one = (lines: string[][], extra: Partial<HandmadeBook> = {}): HandmadeBook => ({ ...synthBook({ pages: lines, cover: false }), ...extra });
const speech = (src: SourceBook) => src.scenes.flatMap((s) => s.segments.filter((g) => g.kind === 'speech').map((g) => src.tokens.slice(g.from, g.to).join(' ')));
const narration = (src: SourceBook) => src.scenes.flatMap((s) => s.segments.filter((g) => g.kind === 'narration').map((g) => src.tokens.slice(g.from, g.to).join(' ')));

describe('buildSource: the quote machine', () => {
  it('reads straight, curly, doubled and low marks', () => {
    const src = buildSource(one([['"Hi," said Ana.', '“Hello,” said Ben.', "''Wait!'' cried Cy.", ',,Look!” said Dee.']]));
    expect(speech(src)).toEqual(['Hi,', 'Hello,', 'Wait!', 'Look!']);
  });

  it('keeps apostrophes as letters', () => {
    const src = buildSource(one([["Ana's cat didn't sleep. 'Shh,' said Ana."]]));
    expect(speech(src)).toEqual(['Shh,']);
    expect(src.tokens).toContain("Ana's");
    expect(src.tokens).toContain("didn't");
  });

  it('reads several quotes on one line', () => {
    const src = buildSource(one([['"Run!" said Ana. "Why?" asked Ben. "Bees!"']]));
    expect(speech(src)).toEqual(['Run!', 'Why?', 'Bees!']);
  });

  it('closes a quote left open at its first full stop when a new one starts', () => {
    const src = buildSource(one([['"I am hungry. said Ana. "Me too," said Ben.']]));
    expect(speech(src)).toEqual(['I am hungry.', 'Me too,']);
    expect(src.quotes[0].unclosed).toBe(true);
  });

  it('opens a quote that was only closed at the start of its sentence', () => {
    const src = buildSource(one([['They looked up. Wow, a star!" said Ana.']]));
    expect(speech(src)).toEqual(['Wow, a star!']);
  });

  it('follows a quote across a line and across a page', () => {
    const src = buildSource(one([['Ben said "we can go to the', 'park and then'], ['to the shop," and they did.']]));
    expect(speech(src)).toEqual(['we can go to the park and then to the shop,']);
    // The quote's span shows on every line it covers.
    expect(src.lines['page1:l1'].spans.length).toBe(1);
    expect(src.lines['page2:l1'].spans.length).toBe(1);
  });

  it('closes an open quote at a page turn', () => {
    const src = buildSource(one([['"Goodbye moon', '* * *', 'The next day was sunny.']]));
    expect(src.scenes.length).toBe(2);
    expect(speech(src)).toEqual(['Goodbye moon']);
  });
});

describe('buildSource: breaks, titles, The End and words', () => {
  it('turns ***, * * *, ✻ ✻ ✻ and x x x into page turns', () => {
    const src = buildSource(one([['One.', '***', 'Two.', '✻ ✻ ✻', 'Three.', 'x x x', 'Four.']]));
    expect(src.scenes.length).toBe(4);
    expect(src.words).toBe(4);
  });

  it('a page turn the family removed says nothing; one they added splits the scene', () => {
    const book = one([['One.', '***', 'Two.', 'Three.']]);
    const lines = book.photos[0].read!.lines;
    lines[1] = { ...lines[1], kind: 'text' };
    lines[2] = { ...lines[2], breakAfter: true };
    const src = buildSource(book);
    expect(src.scenes.length).toBe(2);
    expect(src.words).toBe(3);
    expect(src.tokens).not.toContain('***');
  });

  it('a gap the family chose to continue without is a page turn; a suspected one is not', () => {
    const base = one([['One and'], ['two.']]);
    const suspected = { ...base, order: [base.order[0], { gapId: 'g1', state: 'suspected' as const }, base.order[1]] };
    const cont = { ...base, order: [base.order[0], { gapId: 'g1', state: 'continue' as const }, base.order[1]] };
    expect(buildSource(suspected).scenes.length).toBe(1);
    expect(buildSource(cont).scenes.length).toBe(2);
  });

  it('the first page repeating the cover title goes to the title page', () => {
    const book = synthBook({ cover: 'The Moon Picnic' });
    const src = buildSource(book);
    expect(src.title).toBe('The Moon Picnic');
    expect(src.tokens.slice(0, 3)).toEqual(['Once', 'there', 'was']);
    expect(src.lines['page1:l1'].title).toBe(true);
  });

  it('checking the title line keeps it the title; only "It’s part of the story" moves it into the words', async () => {
    const { applyHandmadeOp } = await import('./ops');
    const { createEmptyDoc } = await import('../doc');
    const doc = { ...createEmptyDoc('c1'), handmade: synthBook({ cover: 'The Moon Picnic' }) };
    const checked = applyHandmadeOp(doc, { op: 'handmade_line', photoId: 'page1', lineId: 'l1', patch: { checked: true } }).handmade!;
    expect(buildSource(checked).title).toBe('The Moon Picnic');
    expect(buildSource(checked).tokens[0]).toBe('Once');
    const story = applyHandmadeOp(doc, { op: 'handmade_line', photoId: 'page1', lineId: 'l1', patch: { kind: 'text', story: true } }).handmade!;
    expect(buildSource(story).title).toBeUndefined();
    expect(buildSource(story).tokens.slice(0, 3)).toEqual(['The', 'Moon', 'Picnic']);
  });

  it('keeps "The End" (the child wrote it) and recognizes it', () => {
    const src = buildSource(synthBook({ cover: 'The Moon Picnic' }));
    expect(src.tokens.slice(-2)).toEqual(['The', 'End']);
    expect(src.lines['page7:l1'].theEnd).toBe(true);
  });

  it('keeps every word of the synthetic story in order', () => {
    const book = synthBook({ cover: 'The Moon Picnic' });
    const src = buildSource(book);
    const all = book.photos.slice(1).flatMap((p) => p.read!.lines.map((l) => l.text)).slice(1).join(' ');
    const expected = all.replace(/\* \* \*/g, ' ').replace(/["“”]/g, '').split(/\s+/).filter(Boolean);
    expect(src.tokens).toEqual(expected);
    expect(sourceScript(src)).toContain('\n\n* * *\n\n');
  });
});

describe('buildSource: speech tags and speakers', () => {
  it('finds speech tags beside quotes and suggests their speaker', () => {
    const book = one([['"Hi," said Ana. Ana ran to the big red door and knocked.', 'Ben asked, "Who is it?"']], { names: [{ id: 'n_ana', name: 'Ana' }, { id: 'n_ben', name: 'Ben' }] });
    const src = buildSource(book);
    const tagged = src.scenes[0].segments.filter((g) => g.tag).map((g) => src.tokens.slice(g.from, g.to).join(' '));
    expect(tagged).toEqual(['said Ana.', 'Ben asked,']);
    expect(src.quotes.map((q) => q.suggested)).toEqual(['n_ana', 'n_ben']);
    // A long sentence beside a quote is story, not a tag.
    expect(narration(src)).toContain('Ana ran to the big red door and knocked.');
    expect(tagCount(book)).toBe(2);
  });

  it('leaves tags out only when the family chooses', () => {
    const book = one([['"Hi," said Ana.']]);
    expect(buildSource(book).words).toBe(3);
    expect(buildSource(book, { tags: 'drop' }).words).toBe(1);
  });

  it('a speaker stored on the line wins over the suggestion', () => {
    const book = one([['"Hi," said Ana.']], { names: [{ id: 'n_ana', name: 'Ana' }, { id: 'n_ben', name: 'Ben' }] });
    book.photos[0].read!.lines[0] = { ...book.photos[0].read!.lines[0], quotes: [{ start: 1, end: 4, speakerId: 'n_ben' }] };
    const src = buildSource(book);
    expect(src.quotes[0].speakerId).toBe('n_ben');
    expect(src.scenes[0].segments[0].speakerId).toBe('n_ben');
    expect(src.scenes[0].segments[0].unsure).toBeUndefined();
  });

  it('"I said" is the narrator', () => {
    const src = buildSource(one([['"Stop!" I said.']]));
    expect(src.quotes[0].suggested).toBe('narrator');
  });
});

describe('spelling', () => {
  it('the tidy guard: two edits a word at most, the same number of words', () => {
    expect(tidyPasses('the dog was hapy', 'the dog was happy')).toBe(true);
    expect(tidyPasses('the dog was hapy', 'the dog was very happy')).toBe(false);
    expect(tidyPasses('the dog', 'the elephant')).toBe(false);
    expect(tidyChanges('teh dog was hapy', 'the dog was happy')).toEqual([
      { before: 'teh', after: 'the' },
      { before: 'hapy', after: 'happy' }
    ]);
  });

  it('as written by default; tidy only where the guard passes; never on an edited line', () => {
    const book = one([['Teh dog was hapy.', 'It ran.']]);
    const lines = book.photos[0].read!.lines;
    lines[0] = { ...lines[0], tidy: 'The dog was happy.' };
    lines[1] = { ...lines[1], tidy: 'It ran away quickly.' };
    expect(buildSource(book).tokens[0]).toBe('Teh');
    const tidy = buildSource(book, { spelling: 'tidy' });
    expect(tidy.tokens.slice(0, 4)).toEqual(['The', 'dog', 'was', 'happy.']);
    expect(tidy.tokens.slice(4)).toEqual(['It', 'ran.']);
    expect(tidyList(book).length).toBe(2);
    lines[0] = { ...lines[0], edited: true };
    expect(buildSource(book, { spelling: 'tidy' }).tokens[0]).toBe('Teh');
  });

  it('two readings agree within a normalized edit distance of 0.1', () => {
    expect(readingsAgree('they went to the park', 'they went to the parc')).toBe(true);
    expect(readingsAgree('they went home', 'then we hum')).toBe(false);
    expect(editDistance('kitten', 'sitting')).toBe(3);
  });
});

describe('words to check and the hash', () => {
  it('counts unclear and cut-off words on lines nobody checked', () => {
    const book = one([['The dragon was gren', 'and it flew over the hil']]);
    const lines = book.photos[0].read!.lines;
    lines[0] = synthLine('l1', 'The dragon was gren', 0, { unclear: [{ start: 15, end: 19, guess: 'green', why: 'faint' }] });
    lines[1] = synthLine('l2', 'and it flew over the hil', 1, { cut: 'end' });
    expect(wordsToCheck(book).length).toBe(2);
    lines[1] = { ...lines[1], checked: true };
    expect(wordsToCheck(book).length).toBe(1);
  });

  it('the hash changes with the words and the speakers, never with nothing', () => {
    const book = one([['"Hi," said Ana.']], { names: [{ id: 'n_ana', name: 'Ana' }] });
    const a = sourceHashOf(buildSource(book));
    expect(sourceHashOf(buildSource(book))).toBe(a);
    const edited = one([['"Hello," said Ana.']], { names: [{ id: 'n_ana', name: 'Ana' }] });
    expect(sourceHashOf(buildSource(edited))).not.toBe(a);
  });
});
