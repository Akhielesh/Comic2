import { describe, expect, it } from 'vitest';
import type { BookEdition, FoundBook } from '../../apiTypes.js';
import { catalogueCode, languageName, languageTag, readLanguage } from './language.js';
import { bookFit, byAuthor, distinctEditions, editionLanguages, fitWords, hoursWords, isFree, isTheOne, narrowBooks, rankBooks, readingMinutes, sameTitle, sortBooks, startEdition, titleFit, titleKey } from './match.js';
import { accessWords, coverUrl, freeText, inLanguage, mainWay, waysToGet } from './ways.js';

const book = (id: string, more: Partial<FoundBook> = {}): FoundBook => ({ id, title: `Book ${id}`, by: ['Ann Author'], access: 'none', ...more });

describe('languages', () => {
  it('goes from a catalogue code to a tag and back', () => {
    expect([languageTag('/languages/ger'), languageTag('deu'), languageTag('xxx'), languageTag(3)]).toEqual(['de', 'de', undefined, undefined]);
    expect([readLanguage('French'), readLanguage('fr-CA'), readLanguage('fre'), readLanguage('Elvish'), readLanguage(undefined)]).toEqual(['fr', 'fr', 'fr', undefined, undefined]);
    expect([catalogueCode('fr'), catalogueCode('zz')]).toEqual(['fre', undefined]);
    expect(languageName('de')).toBe('German');
  });
});

describe('which book was meant', () => {
  it('reads titles without their article and subtitle', () => {
    expect(titleKey('The Left Hand: a novel')).toBe('left hand');
    expect(titleKey('L\u2019\u00c9t\u00e9 (roman)')).toBe('l ete');
    expect(titleFit('The Example', 'example')).toBe(1);
    expect(titleFit('Example of a Longer Title', 'example')).toBeLessThan(0.3);
    expect(titleFit('Something', '')).toBe(0);
  });
  it('keeps the books of a series apart', () => {
    const second = 'Example Saga: The Second Stone';
    for (const other of ['Example Saga: The First Stone', 'Example Saga (Volume 1)', 'Example Saga', 'The First Stone']) expect([other, titleFit(other, second) < 1, sameTitle(other, second)]).toEqual([other, true, false]);
    expect(titleFit('The Second Stone', second)).toBe(1);
    expect(titleFit('Example Saga: The First Stone', second)).toBeLessThan(0.4);
    expect(titleFit('Example Saga 1', 'Example Saga 2')).toBeLessThan(0.4);
    expect(titleFit('Example Saga', 'Example Saga (Volume 2)')).toBeLessThan(0.4);
    // What nobody asked about may stand in the title, and "a novel" or the name of a series tells no books apart.
    expect([titleFit('Example: A Short History of Samples', 'example'), titleFit('The Second Stone', 'The Second Stone (Example Saga, #2)')]).toEqual([1, 1]);
    expect(sameTitle('Example', 'The Example: a novel')).toBe(true);
    // The catalogue has the subtitle in a field of its own.
    expect(bookFit({ title: 'Example Saga', subtitle: 'The First Stone' }, second)).toBeLessThan(0.4);
    expect(bookFit({ title: 'Example Saga', subtitle: 'the second stone' }, second)).toBe(1);
  });
  it('opens the book that was named, not the first of its series', () => {
    const saga = (id: string, subtitle?: string) => book(id, { title: 'Example Saga', ...(subtitle ? { subtitle } : {}) });
    const ask = { title: 'Example Saga: The Second Stone' };
    const ranked = rankBooks([saga('1', 'The First Stone'), saga('2'), saga('3', 'The Second Stone')], ask);
    expect([ranked[0].id, isTheOne(ranked[0], ask)]).toEqual(['3', true]);
    expect(isTheOne(saga('2'), ask)).toBe(false);
    // The bare name of a series is any of its books.
    const both = [saga('1', 'The First Stone'), saga('3', 'The Second Stone')];
    expect([isTheOne(both[0], { title: 'Example Saga' }, both.slice(0, 1)), isTheOne(both[0], { title: 'Example Saga: The First Stone' }, both)]).toEqual([true, true]);
    expect(isTheOne({ ...both[0], title: 'Example Saga: The First Stone', subtitle: undefined }, { title: 'Example Saga' }, [both[1], { ...both[1], id: '4', title: 'Example Saga: The Second Stone', subtitle: undefined }])).toBe(false);
  });
  it('needs the whole last name and the first letter of the first', () => {
    expect(byAuthor(['Mary Shelley'], 'M. Shelley')).toBe(true);
    expect(byAuthor(['Mary Shelley'], 'Percy Shelley')).toBe(false);
    expect(byAuthor(['Mary Shelley'], 'Shelley')).toBe(true);
    expect(byAuthor([], 'Shelley')).toBe(false);
    expect(byAuthor(['Mary Shelley'], '')).toBe(false);
  });
  it('puts the named book first and only calls it the one when it is', () => {
    const books = [book('1', { title: 'Guide to Example', editions: 900 }), book('2', { title: 'Example', by: ['Bo Writer'] }), book('3', { title: 'Example', by: ['Ann Author'] })];
    const ranked = rankBooks(books, { title: 'Example', author: 'Ann Author' });
    expect(ranked[0].id).toBe('3');
    expect(isTheOne(ranked[0], { title: 'Example', author: 'Ann Author' })).toBe(true);
    expect(isTheOne(books[0], { title: 'Example' })).toBe(false);
    expect(isTheOne(ranked[0], { words: 'Example' })).toBe(false);
    expect(isTheOne(undefined, { title: 'Example' })).toBe(false);
  });
});

describe('narrowing and order', () => {
  const books = [book('a', { pages: 200, year: 1990, languages: ['en', 'fr'], rating: { value: 5, count: 1 } }), book('b', { pages: 500, year: 1890, gutenberg: 7, rating: { value: 4.2, count: 900 } }), book('c')];
  it('says how many it could not judge', () => {
    expect(narrowBooks(books, { maxPages: 300 })).toMatchObject({ fit: [{ id: 'a' }], unknown: 1 });
    expect(narrowBooks(books, { minPages: 300, to: 1900 })).toMatchObject({ fit: [{ id: 'b' }], unknown: 1 });
    // A page count that rules it out is enough: the missing one is not counted.
    expect(narrowBooks([book('d', { pages: 900 })], { maxPages: 300, from: 1900 })).toEqual({ fit: [], unknown: 0 });
    expect(narrowBooks(books, { free: true }).fit.map((b) => b.id)).toEqual(['b']);
    expect(narrowBooks(books, { language: 'fr' }).fit.map((b) => b.id)).toEqual(['a', 'b', 'c']);
    expect(narrowBooks(books, { language: 'de' }).fit.map((b) => b.id)).toEqual(['b', 'c']);
    expect(narrowBooks(books, {})).toEqual({ fit: books, unknown: 0 });
  });
  it('puts what has nothing to sort by last, and one rating does not win', () => {
    const ids = (o: Parameters<typeof sortBooks>[1]) => sortBooks([books[2], books[0], books[1]], o).map((b) => b.id).join('');
    expect([ids('fit'), ids('short'), ids('long'), ids('old'), ids('new'), ids('rated')]).toEqual(['cab', 'abc', 'bac', 'bac', 'abc', 'bac']);
  });
  it('gives a time without false care', () => {
    expect(readingMinutes(200)).toBe(300);
    expect([hoursWords(3), hoursWords(38), hoursWords(60), hoursWords(300), hoursWords(330), hoursWords(1234)]).toEqual(['5 min', '40 min', '1 hour', '5 hours', '5\u00bd hours', '21 hours']);
  });
  it('gives only reasons that are true', () => {
    expect(fitWords(books[1], { free: true, minPages: 300 })).toEqual(['Over 300 pages', 'Rated 4.2 of 5 by 900 readers', 'Free in the USA']);
    expect(fitWords(books[2], { maxPages: 300, free: true })).toEqual([]);
    expect(fitWords(book('s', { series: { name: 'Sample saga', place: '1' }, passageMatch: 0.7 }), { line: 'x' })).toEqual(['Has most of the words of the line', 'First of Sample saga']);
  });
});

describe('editions', () => {
  const e = (id: string, more: Partial<BookEdition> = {}): BookEdition => ({ id, language: 'en', ...more });
  const all = [e('1', { year: 1920, publisher: 'Old House' }), e('2', { year: 1920, publisher: 'Old House Ltd', cover: 5, pages: 200 }), e('3', { year: 2001, publisher: 'New House', isbn: '9780000000002', cover: 6 }), e('4', { language: 'fr', year: 1950 }), e('5', { language: 'fr', title: 'Autre' })];
  it('keeps one of each printing, the best described, by year', () => {
    expect(distinctEditions(all).map((x) => x.id)).toEqual(['2', '4', '3', '5']);
    expect(distinctEditions(all, 2).map((x) => x.id)).toEqual(['2', '3']);
  });
  it('starts on the best described one in the language asked for', () => {
    expect(startEdition(all)?.id).toBe('3');
    expect(startEdition(all, 'fr')?.id).toBe('4');
    expect(startEdition(all, 'de')?.id).toBe('3');
    expect(startEdition([])).toBeUndefined();
    expect(editionLanguages(all)).toEqual([{ tag: 'en', count: 3 }, { tag: 'fr', count: 2 }]);
  });
});

describe('ways to get it', () => {
  it('offers a free text only from a source whose licence is known', () => {
    const free = freeText(book('g', { gutenberg: 84, cover: 9 }));
    expect(free).toMatchObject({ at: 'Project Gutenberg', page: 'https://www.gutenberg.org/ebooks/84', file: { url: 'https://www.gutenberg.org/ebooks/84.epub3.images', kind: 'epub', author: 'Ann Author' } });
    expect(free?.file.licence?.url).toMatch(/^https:/);
    const set = freeText(book('s', { standardEbooks: 'ann-author/example', gutenberg: 84 }));
    expect(set).toMatchObject({ at: 'Standard Ebooks', page: 'https://standardebooks.org/ebooks/ann-author/example', file: { url: 'https://standardebooks.org/ebooks/ann-author/example/downloads/ann-author_example.epub' } });
    expect(freeText(book('x', { standardEbooks: '../../etc/passwd' }))).toBeNull();
    expect(freeText(book('n'))).toBeNull();
  });
  it('lists them best first, and always a library and a shop', () => {
    const kinds = (b: FoundBook, isbn?: string) => waysToGet(b, isbn ? { id: 'e', isbn } : undefined).map((w) => w.kind);
    expect(kinds(book('1', { gutenberg: 84, librivox: 3, access: 'free' }))).toEqual(['read', 'listen', 'library', 'buy']);
    expect(kinds(book('2', { access: 'borrow' }))).toEqual(['borrow', 'library', 'buy']);
    expect(kinds(book('3', { access: 'print-disabled' }))).toEqual(['borrow', 'library', 'buy']);
    expect(kinds(book('4'))).toEqual(['library', 'buy']);
    expect(waysToGet(book('5'), { id: 'e', isbn: '9780141439471' })[0].url).toBe('https://search.worldcat.org/isbn/9780141439471');
    expect(waysToGet(book('5', { title: 'A & B?' }))[1].url).toBe('https://bookshop.org/search?keywords=A%20%26%20B%3F%20Ann%20Author');
  });
  it('takes the free text of the language that was asked for, and says which one it is', () => {
    const work = book('w', { gutenberg: 7, languages: ['en', 'fr', 'de'] });
    const texts = [{ gutenberg: 7, language: 'fr' }, { gutenberg: 8, language: 'en' }, { gutenberg: 9 }];
    expect(inLanguage(work, texts)).toMatchObject({ gutenberg: 8, textIn: 'en' });
    expect(inLanguage(work, texts, 'fr')).toMatchObject({ gutenberg: 7, textIn: 'fr' });
    expect(waysToGet(inLanguage(work, texts))[0]).toMatchObject({ label: 'Read it free', file: { url: 'https://www.gutenberg.org/ebooks/8.epub3.images' } });
    // Only a French text: it says so, and it does not lead when English was asked for.
    const french = inLanguage(work, [{ gutenberg: 7, language: 'fr' }]);
    expect(waysToGet(french)[0]).toMatchObject({ label: 'Read it free in French' });
    expect(waysToGet(french, undefined, 'en').map((w) => w.kind)).toEqual(['read', 'library', 'buy']);
    expect(waysToGet({ ...french, access: 'borrow' }, undefined, 'en').map((w) => w.kind)).toEqual(['borrow', 'read', 'library', 'buy']);
    // Standard Ebooks has English texts only.
    const set = { ...work, standardEbooks: 'ann-author/example' };
    expect([freeText(inLanguage(set, texts))?.at, freeText(inLanguage(set, texts, 'fr'))?.at]).toEqual(['Standard Ebooks', 'Project Gutenberg']);
  });
  it('offers no file to keep when the language of a text is not stated', () => {
    const [way] = waysToGet(book('w', { gutenberg: 7, languages: ['en', 'fr'] }));
    expect(way.file).toBeUndefined();
    expect(way).toMatchObject({ url: 'https://www.gutenberg.org/ebooks/7', note: expect.stringContaining('Its language is not stated here') });
    expect(accessWords(book('w', { gutenberg: 7, languages: ['en', 'fr'] }), 'fr')).toBe('Free in the USA, language not stated');
    expect(waysToGet(book('w', { gutenberg: 7, languages: ['en'] }))[0].file).toBeTruthy();
  });
  it('names the country wherever it says free to read or to hear', () => {
    for (const more of [{ gutenberg: 1 }, { standardEbooks: 'a/b' }, { access: 'free' as const }, { librivox: 2 }]) {
      const b = book('f', { languages: ['en', 'fr'], ...more });
      expect(accessWords(b)).toContain('in the USA');
      const own = waysToGet(b).filter((w) => w.kind === 'read' || w.kind === 'listen');
      for (const w of own) expect(w.note).toMatch(/check your own country/);
    }
  });
  it('never says a price or what a place has', () => {
    const words = waysToGet(book('1', { gutenberg: 84, librivox: 3, access: 'borrow' })).map((w) => `${w.label} ${w.note}`).join(' ');
    expect(words).not.toMatch(/[$\u20ac\u00a3]|in stock|available now|affiliate/i);
  });
  it('sums it up for a glance', () => {
    expect(mainWay(book('1', { gutenberg: 84 })).word).toBe('Read');
    expect([accessWords(book('1', { gutenberg: 84 })), accessWords(book('2', { access: 'borrow' })), accessWords(book('3')), accessWords(book('4', { librivox: 2 }))]).toEqual(['Free in the USA', 'Free to borrow', 'In libraries and shops', 'Free to hear in the USA']);
    expect(isFree(book('2', { access: 'borrow' }))).toBe(false);
    expect(coverUrl(12, 'L')).toBe('https://covers.openlibrary.org/b/id/12-L.jpg?default=false');
    expect([coverUrl(undefined), coverUrl(-1)]).toEqual([undefined, undefined]);
  });
});
