// @vitest-environment node
// Books: the shapes the sources document, the match, and what is said when one of them does not answer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookFinderArtifact, FoundBook, ReadingShelfArtifact } from '../../../../apiTypes.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { AUDIO, EDITIONS, INSIDE, INSIDE_WORKS, LIKE, LINE, NO_AUDIO, SEARCH, WORK } from './__fixtures__/books.js';
import type { ToolContext } from './types.js';
import { __resetBooks, askWords, cleanText, isbn13, lineMatch, readAsk, readAudio, readBook, readEditions, readPassages, readSearch, readWork, makeSearchBooksTool, searchQuery, showReadingShelfTool, usefulSubjects } from './books.js';

const example = readBook(SEARCH.docs[1])!;

describe('the catalogue, read', () => {
  it('takes what is documented and leaves out what is not', () => {
    const { books, total } = readSearch(SEARCH);
    expect(total).toBe(812);
    expect(books.map((b) => b.id)).toEqual(['OL1W', 'OL2W', 'OL3W', 'OL4W']);
    expect(books[1]).toEqual({
      id: 'OL2W', title: 'The Example', subtitle: 'or, a sample', by: ['Ann Author', 'Bo Writer'], year: 1890, pages: 220, cover: 101, editions: 240, languages: ['en', 'fr', 'de'], rating: { value: 4.12, count: 300 },
      series: { name: 'Samples', place: '1' }, access: 'free', librivox: 77, gutenberg: 4242, standardEbooks: 'ann-author/the-example'
    });
    expect(books[2]).toEqual({ id: 'OL3W', title: 'Example Two', by: ['Ann Author'], year: 1901, pages: 640, access: 'borrow' });
    expect(books[3]).toEqual({ id: 'OL4W', title: 'Example With Little Known', by: ['Dee Writer'], access: 'print-disabled' });
  });
  it('is not "nothing found" when the answer is something else', () => {
    expect(readSearch({ numFound: 0, docs: [] })).toEqual({ books: [], total: 0 });
    for (const odd of [null, [], 'busy', { error: 'x' }]) expect(() => readSearch(odd)).toThrow();
  });
  it('strips markup and control characters, and cuts at a sentence', () => {
    expect(cleanText('<p>One &amp; two\u202e\u0000</p>', 50)).toBe('One & two');
    expect(cleanText('A first sentence is here. And then a second one follows it', 34)).toBe('A first sentence is here.');
    expect(cleanText({ type: '/type/text', value: ' x ' }, 5)).toBe('x');
    expect(cleanText({ other: 1 }, 5)).toBeUndefined();
  });
  it('reads a book without its list of other pages, and only useful subjects', () => {
    expect(readWork(WORK, 'The Example')).toEqual({ about: 'A person makes a sample and learns from it. See the first one.', opening: 'It was a sample of a day.', subjects: ['Humorous stories', 'Science fiction'] });
    expect(readWork({ key: '/works/OL2W', description: 'Plain words.' }, 'x')).toEqual({ about: 'Plain words.' });
    expect(() => readWork({ type: { key: '/type/redirect' } }, 'x')).toThrow();
    expect(usefulSubjects(['Time travel', 'Time Travel', 'time travels', 'Fiction', '\u6587\u5b66'], 'x')).toEqual(['Time travel']);
  });
  it('reads editions with their translator, number and language', () => {
    const { editions, count, contents } = readEditions(EDITIONS, 'The Example');
    expect(count).toBe(240);
    expect(contents).toEqual(['I. A beginning', 'A middle', 'An end']);
    expect(editions.map((e) => e.id)).toEqual(['OL21M', 'OL23M', 'OL22M', 'OL24M']);
    expect(editions[0]).toEqual({ id: 'OL21M', year: 1890, publisher: 'Old House', pages: 218, language: 'en', cover: 101 });
    expect(editions[1]).toMatchObject({ title: "L'Exemple", language: 'fr', translator: 'Remy Traducteur', year: 1961 });
    expect(editions[2]).toMatchObject({ isbn: '9780141439471', form: 'Paperback', year: 2004 });
    expect(() => readEditions({ docs: [] }, 'x')).toThrow();
  });
  it('checks the last digit of a book number', () => {
    expect([isbn13('0-14-143947-5'), isbn13('9780141439471'), isbn13('9780141439472'), isbn13('0141439476'), isbn13('080442957X'), isbn13(null)]).toEqual(['9780141439471', '9780141439471', undefined, undefined, '9780804429573', undefined]);
  });
});

describe('the recording', () => {
  it('is this book by this author, and plays only from the archive', () => {
    const audio = readAudio(AUDIO, example)!;
    expect(audio).toMatchObject({ url: 'https://librivox.org/the-example-by-ann-author/', minutes: 390 });
    expect(audio.parts).toEqual([
      { title: 'A beginning', url: 'https://www.archive.org/download/example_librivox/example_01_author_64kb.mp3', seconds: 1200 },
      { title: 'A middle', url: 'https://www.archive.org/download/example_librivox/example_02_author_64kb.mp3', seconds: 1210 }
    ]);
    expect(readAudio(AUDIO, { title: 'Example', by: ['Nobody Known'] })).toBeUndefined();
    // The recording in the wanted language comes before the number the catalogue has.
    const spoken = { books: [{ ...AUDIO.books[1], language: 'German' }, { ...AUDIO.books[1], id: '78', url_librivox: 'https://librivox.org/the-example-version-2/', language: 'English' }] };
    expect([readAudio(spoken, example)?.language, readAudio(spoken, example, 'de')?.language]).toEqual(['en', 'de']);
    expect(readAudio(NO_AUDIO, example)).toBeUndefined();
    expect(() => readAudio('oops', example)).toThrow();
  });
});

describe('a remembered line', () => {
  it('measures how much of it is there', () => {
    expect(lineMatch('to be or not to be', 'He said: To be, or NOT to be!')).toBe(1);
    expect(lineMatch('one two three four', 'one two and three four')).toBe(0.5);
    expect(lineMatch('one two', 'nothing here')).toBe(0);
    expect(lineMatch('', 'x')).toBe(0);
  });
  it('keeps the passage with the matching words marked', () => {
    const [quote, whole] = readPassages(INSIDE, LINE);
    expect(quote.match).toBeLessThan(0.6);
    expect(whole).toEqual({ scan: 'example00auth', title: 'The Example', by: ['Ann Author'], match: 1, words: 'Chapter one. **It was a sample of a day and nobody saw it**, except the baker who was up early.' });
    expect(() => readPassages({}, LINE)).toThrow();
  });
});

describe('the question', () => {
  it('is checked, and turned the right way round', () => {
    expect(readAsk({ title: '  The\nExample ', from_year: 1950, to_year: 1900, max_pages: '300', min_pages: 400, language: 'French', free_only: 'true', junk: 1 })).toEqual({ title: 'The Example', from: 1900, to: 1950, maxPages: 300, language: 'fr', free: true });
    expect(readAsk({ max_pages: -4, from_year: 99999, language: 'Elvish' })).toEqual({});
  });
  it('cannot carry search signs of its own', () => {
    expect(searchQuery({ title: 'A "quoted" title', author: 'O\u2019Neill' }).q).toBe('title:"A quoted title" author:"O\u2019Neill"');
    expect(searchQuery({ words: 'cats OR title:(x) -dogs' }).q).toBe('cats or title x dogs');
    expect(searchQuery({ subject: 'time travel', language: 'fr', from: 1990, free: true })).toEqual({ q: 'subject:"time travel" language:fre first_publish_year:[1990 TO *] ebook_access:public', sort: 'readinglog' });
    expect(searchQuery({ title: 'Example', author: 'Ann' }, true).q).toBe('Example Ann');
  });
  it('is said back in words', () => {
    expect(askWords({ subject: 'time travel', maxPages: 300, language: 'fr', from: 1990 })).toBe('books about time travel, in French, up to 300 pages, since 1990');
    expect(askWords({ like: 'Example by Ann Author', free: true })).toBe('books like Example by Ann Author, free to read');
    expect(askWords({ author: 'Ann Author' })).toBe('books by Ann Author');
  });
});

// The queue in front of the catalogue has its own tests (manners.test.ts); waiting for it here would only take time.
vi.mock('../../lib/hostPace.js', async (original) => ({ ...(await original<object>()), hostTurn: () => undefined }));

// ── The tools ────────────────────────────────────────────────────────────────

type Reply = unknown | ((url: URL) => unknown);
const serve = (routes: [RegExp, Reply][]): string[] => {
  const asked: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push(decodeURIComponent(url));
    expect(new Headers(init?.headers).get('user-agent')).toMatch(/\+https:/);
    const hit = routes.find(([re]) => re.test(decodeURIComponent(url)));
    if (!hit) return new Response('{}', { status: 404 });
    const body = typeof hit[1] === 'function' ? (hit[1] as (u: URL) => unknown)(new URL(url)) : hit[1];
    if (body instanceof Response) return body;
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  return asked;
};
const down = () => new Response('busy', { status: 503 });
const card = (r: { artifacts?: { type: string; data: unknown }[] }): BookFinderArtifact => r.artifacts![0].data as BookFinderArtifact;
const IN_USA: ToolContext = { location: { country: 'US' } };
const run = (args: Record<string, unknown>, ctx: ToolContext = IN_USA) => makeSearchBooksTool(ctx).execute(args, undefined as unknown as AbortSignal);

beforeEach(() => {
  __resetBooks();
  __resetProviderUsage();
});
afterEach(() => vi.unstubAllGlobals());

const ALL: [RegExp, Reply][] = [
  [/works\/OL2W\/editions/, EDITIONS],
  [/works\/OL2W\.json/, WORK],
  [/librivox\.org/, AUDIO],
  [/q=subject:/, LIKE],
  [/search\/inside/, INSIDE],
  [/q=ia:/, INSIDE_WORKS],
  [/search\.json/, SEARCH]
];

describe('search_books', () => {
  it('finds the named book, looks it up in full and offers its free text for the library', async () => {
    const asked = serve(ALL);
    const r = await run({ title: 'the example', author: 'Ann Author' });
    const d = card(r);
    expect(r.artifacts![0].type).toBe('book_finder');
    expect(d.books[0].id).toBe('OL2W');
    expect(d.details).toMatchObject({ id: 'OL2W', missing: [], editionCount: 240, audio: { minutes: 390 }, like: { subject: 'Humorous stories' } });
    expect(d.details!.like!.books.some((b) => b.id === 'OL2W')).toBe(false);
    expect(d.resources).toMatchObject([{ kind: 'epub', licence: { url: expect.stringMatching(/^https:/) } }]);
    expect(d.source).toMatchObject({ name: 'Open Library', url: 'https://openlibrary.org/works/OL2W' });
    expect(r.content).toContain('[1] The Example: or, a sample by Ann Author and Bo Writer (1890); 220 pages, 5\u00bd hours at 40 pages an hour; 4.1 of 5 from 300 ratings');
    expect(r.content).toContain('Remy Traducteur 1961');
    // Asked again: kept, nothing is fetched.
    const n = asked.length;
    await run({ title: 'the example', author: 'Ann Author' });
    expect(asked.length).toBe(n);
  });
  it('puts a free text in the library by itself only in the USA, and only one in the language that was asked for', async () => {
    for (const ctx of [{}, { location: { country: 'DE' } }]) {
      __resetBooks();
      serve(ALL);
      const r = await run({ title: 'the example', author: 'Ann Author' }, ctx);
      expect(card(r).resources).toBeUndefined();
      expect(r.content).toContain('Free in the USA');
      expect(r.content).not.toMatch(/Free to read/);
    }
    // The catalogue's first number is a translation, and no edition says which text is the English one.
    const translated = { numFound: 1, docs: [{ ...SEARCH.docs[1], id_standard_ebooks: undefined }] };
    const editions = (ids: Record<string, string>) => ({ ...EDITIONS, entries: EDITIONS.entries.map((e) => (e.key && ids[e.key] ? { ...e, identifiers: { project_gutenberg: [ids[e.key]] } } : e)) });
    const found = async (body: unknown, args: object = {}) => {
      __resetBooks();
      serve([[/works\/OL2W\/editions/, body as Reply], [/search\.json\?q=title/, translated], ...ALL]);
      return card(await run({ title: 'the example', author: 'Ann Author', ...args }));
    };
    expect((await found(editions({}))).resources).toBeUndefined();
    const french = await found(editions({ '/books/OL23M': '4242' }));
    expect(french.resources).toBeUndefined();
    expect(french.books[0]).toMatchObject({ gutenberg: 4242, textIn: 'fr' });
    const both = editions({ '/books/OL23M': '4242', '/books/OL21M': '5151' });
    expect((await found(both)).resources).toMatchObject([{ url: 'https://www.gutenberg.org/ebooks/5151.epub3.images' }]);
    expect((await found(both, { language: 'French' })).resources).toMatchObject([{ url: 'https://www.gutenberg.org/ebooks/4242.epub3.images' }]);
  });
  it('lists books for a topic, says how many have no length, and saves none of them by itself', async () => {
    const asked = serve([[/search\.json/, SEARCH]]);
    const r = await run({ subject: 'samples', max_pages: 300 });
    const d = card(r);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('sort=readinglog');
    expect(d.books.map((b) => b.id)).toEqual(['OL2W']);
    expect(d).toMatchObject({ unknown: 2, ask: { subject: 'samples', maxPages: 300 } });
    expect(d.details).toBeUndefined();
    expect(d.resources).toBeUndefined();
    expect(r.content).toContain('2 more have no page count or year listed');
  });
  it('asks once more in plain words when the fields found nothing', async () => {
    const asked = serve([[/q=title:/, { numFound: 0, docs: [] }], ...ALL]);
    expect(card(await run({ title: 'exampel', author: 'Author' })).books.length).toBeGreaterThan(0);
    expect(asked[1]).toContain('q=exampel Author');
  });
  it('finds the book a line is from, with the passage', async () => {
    serve(ALL);
    const r = await run({ line: LINE });
    expect(card(r).books).toMatchObject([{ id: 'OL2W', passageMatch: 1, passage: expect.stringContaining('**It was a sample') }]);
    expect(r.content).toContain('do not claim more');
  });
  it('names no book when no page has the line', async () => {
    serve([[/search\/inside/, { hits: { total: 0, hits: [] } }]]);
    const r = await run({ line: LINE });
    expect(r.artifacts?.some((a) => a.type === 'book_finder') ?? false).toBe(false);
    expect(r.content).toContain('Do NOT name a book from memory');
  });
  it('finds others like a book, by other authors, and names what they share', async () => {
    serve(ALL);
    const d = card(await run({ like: 'The Example by Ann Author', max_pages: 400 }));
    expect(d.shared).toBe('Humorous stories');
    expect(d.books.every((b) => b.by[0] === 'Eve Else' && b.pages! <= 400)).toBe(true);
  });
  it('loads one book again by its number, for the card', async () => {
    const asked = serve(ALL.map(([re, body]) => (re.source === 'search\\.json' ? [re, { numFound: 1, docs: [SEARCH.docs[1]] }] : [re, body]) as [RegExp, Reply]));
    const d = card(await run({ work: 'OL2W', subject: 'samples' }));
    expect(asked.some((u) => u.includes('q=key:/works/OL2W'))).toBe(true);
    expect(d.details?.id).toBe('OL2W');
    expect(d.resources).toBeUndefined();
  });
  it('says which part did not answer and keeps the rest', async () => {
    serve([[/librivox\.org/, down], [/editions/, down], ...ALL]);
    const r = await run({ title: 'The Example' });
    const d = card(r);
    expect(d.details!.missing).toEqual(expect.arrayContaining([{ part: 'audio', source: 'LibriVox' }, { part: 'editions', source: 'Open Library' }]));
    expect(d.details).toMatchObject({ editions: [], about: expect.any(String) });
    expect(r.content).toContain('Say it could not be checked, not that there is none');
    expect(r.notice?.level).toBe('info');
  });
  it('knows "no recording" from "no answer"', async () => {
    serve([[/librivox\.org/, () => new Response(JSON.stringify(NO_AUDIO), { status: 404 })], ...ALL]);
    const d = card(await run({ title: 'The Example' }));
    expect(d.details!.audio).toBeUndefined();
    expect(d.details!.missing).toEqual([]);
  });
  it('asks for no recording of a new book', async () => {
    const asked = serve([[/search\.json/, { numFound: 1, docs: [{ key: '/works/OL2W', title: 'New One', first_publish_year: 2015 }] }], ...ALL]);
    await run({ title: 'New One' });
    expect(asked.some((u) => u.includes('librivox.org'))).toBe(false);
  });
  it('when the catalogue is down or answers something else, shows no list and offers a way on', async () => {
    for (const reply of [down, { nothing: true }, () => new Response('<html>busy</html>', { status: 200 })]) {
      __resetBooks();
      __resetProviderUsage();
      serve([[/./, reply]]);
      const r = await run({ subject: 'samples' });
      expect(r.failure).toBeTruthy();
      expect(r.artifacts?.some((a) => a.type === 'book_finder') ?? false).toBe(false);
    }
  });
  it('says nothing was found, and that nothing fits, as two different things', async () => {
    serve([[/./, { numFound: 0, docs: [] }]]);
    expect((await run({ query: 'zzzz' })).artifacts?.some((a) => a.type === 'book_finder') ?? false).toBe(false);
    __resetBooks();
    serve(ALL);
    const r = await run({ subject: 'samples', min_pages: 5000 });
    expect(r.content).toContain('none of them is known to fit');
  });
  it('asks what to look for, and passes on a stop', async () => {
    expect((await run({})).failure).toBe('input');
    serve(ALL);
    const stop = new AbortController();
    stop.abort();
    await expect(makeSearchBooksTool().execute({ title: 'The Example' }, stop.signal)).rejects.toThrow();
  });
});

describe('show_reading_shelf', () => {
  const show = (args: Record<string, unknown>) => showReadingShelfTool.execute(args, undefined as unknown as AbortSignal);
  const shelf = (r: { artifacts?: { data: unknown }[] }) => r.artifacts![0].data as ReadingShelfArtifact;
  it('opens without asking anybody, and tells the model it cannot see it', async () => {
    const asked = serve([]);
    const r = await show({});
    expect([asked.length, shelf(r)]).toEqual([0, {}]);
    expect(r.content).toContain('You cannot see what is on it');
  });
  it('offers the books that were named, never adds them', async () => {
    serve([[/zzz/, { numFound: 0, docs: [] }], [/search\.json/, { ...SEARCH, docs: SEARCH.docs.map((d) => ({ ...d, subject: WORK.subjects })) }]]);
    const r = await show({ books: [{ title: 'The Example', author: 'Ann Author' }, { title: 'zzz' }], shelf: 'reading' });
    expect(shelf(r)).toMatchObject({ add: [{ id: 'OL2W', subjects: ['Humorous stories', 'Science fiction'] } as Partial<FoundBook>], to: 'reading', missing: ['zzz'] });
    expect(r.content).toContain('Say it is ready to add, not that it was added');
  });
  it('passes on pages as said, and only numbers', async () => {
    serve([]);
    expect(shelf(await show({ log: { title: 'The Example', pages: 30, page: 'lots' }, pick_next: true, shelf: 'attic' }))).toEqual({ log: { title: 'The Example', pages: 30 }, pick: true });
  });
  it('still shows the shelf when the catalogue is down', async () => {
    serve([[/./, down]]);
    const r = await show({ books: ['The Example'] });
    expect(shelf(r)).toEqual({ unchecked: ['The Example'] });
    expect(r.notice?.level).toBe('warn');
  });
});
