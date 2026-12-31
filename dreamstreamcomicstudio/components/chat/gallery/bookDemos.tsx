// Made-up books for the gallery: no real title, author, rating or page count. They have no cover pictures, so their
// titles are set in type, as any book without one is. The shelf's rows stay in this page.
import React, { useMemo, useRef, useState } from 'react';
import type { BookDetails, BookFinderArtifact, FoundBook, ReadingShelfArtifact } from '../../../apiTypes';
import { addDays, dayOf } from '../../../shared/board/data/dates';
import type { Dataset, DatasetKind, ReadingData, ShelfBook } from '../../../shared/board/data/types';
import { BookFinderCard } from '../artifacts/BookFinderCard';
import { ReadingShelfCard } from '../artifacts/ReadingShelfCard';
import { DatasetPreviewContext, type DatasetPreview } from '../board/data/parts';

const at = new Date(Date.now() - 2 * 3_600_000).toISOString();
const source = { name: 'Open Library', url: 'https://example.com/', at };

const book = (n: number, title: string, by: string, year: number, pages: number | undefined, more: Partial<FoundBook> = {}): FoundBook => ({
  id: `OL${900_000 + n}W`, title, by: [by], year, ...(pages ? { pages } : {}), languages: ['en'], access: 'borrow', ...more
});

export const SAMPLE_BOOKS: FoundBook[] = [
  book(1, 'The Clockmaker of Low Street', 'Ines Calloway', 1911, 214, { subtitle: 'A comedy of lost hours', editions: 38, languages: ['en', 'fr', 'es', 'de'], rating: { value: 4.2, count: 1284 }, access: 'free', gutenberg: 1, textIn: 'en', librivox: 1, subjects: ['Time travel', 'Humorous stories'] }),
  book(2, 'Yesterday, Twice', 'Tobias Wren', 1987, 176, { editions: 12, languages: ['en', 'fr', 'it'], rating: { value: 3.9, count: 412 } }),
  book(3, 'A Short History of Next Week', 'Maren Oduya', 2014, 248, { editions: 7, languages: ['en', 'es', 'pt'], rating: { value: 4.4, count: 2310 }, access: 'none' }),
  book(4, 'The Lighthouse Runs Late', 'P. J. Harrow', 1954, 192, { editions: 19, languages: ['en', 'de'], rating: { value: 3.7, count: 186 } }),
  book(5, 'Seven Tuesdays', 'Lena Forsberg', 2003, 312, { editions: 9, languages: ['en', 'sv', 'fr'], rating: { value: 4.1, count: 903 } }),
  book(6, 'The Man Who Missed 1908', 'Edwin Pell', 1908, 158, { editions: 24, languages: ['en', 'fr'], access: 'free', gutenberg: 2, textIn: 'en', rating: { value: 3.6, count: 97 } }),
  book(7, 'Orbit of the Paper Moon', 'Sachiko Lind', 1979, 402, { editions: 15, languages: ['en', 'ja', 'es'], rating: { value: 4.3, count: 1571 } }),
  book(8, 'Notes from the Hour Museum', 'Caspar Dunmore', 1996, 268, { editions: 5, rating: { value: 3.8, count: 61 }, access: 'none' }),
  book(9, 'The Borrowed Century', 'Adaeze Marlow', 2019, 536, { editions: 6, languages: ['en', 'fr', 'es', 'it'], rating: { value: 4.5, count: 3208 }, access: 'none' }),
  book(10, 'Tea Before the Flood', 'Winifred Ashe', 1923, 236, { editions: 21, languages: ['en', 'nl'], access: 'free', gutenberg: 3, librivox: 3 }),
  book(11, 'Return Ticket, Undated', 'Ruben Castellanos', 1968, undefined, { editions: 4, languages: ['es', 'en'] }),
  book(12, 'The Third Noon', 'Halina Brandt', 1991, 344, { editions: 8, languages: ['en', 'pl', 'de'], rating: { value: 3.9, count: 254 } }),
  book(13, 'Stopwatch Sonata', 'Olu Fairweather', 2008, 288, { editions: 3, access: 'none' }),
  book(14, 'An Atlas of Lost Afternoons', 'Beatrix Quill', 2021, 452, { editions: 4, rating: { value: 4.6, count: 780 }, access: 'none' })
];

const FIRST: BookDetails = {
  id: SAMPLE_BOOKS[0].id,
  about: 'A careful clockmaker sells an hour to the wrong customer and spends the rest of the week trying to buy it back, one awkward evening at a time.',
  opening: 'Nobody on Low Street had ever been early, and Mr. Pim meant to be the first.',
  contents: ['An hour is sold', 'The customer comes back', 'Tuesday, again', 'What the bell said', 'A visit from last year', 'The wrong afternoon', 'Low Street at noon', 'The price of a minute', 'Two Mr. Pims', 'On time'],
  editions: [
    { id: 'OL900101M', year: 1911, publisher: 'Fenwick and Sons', pages: 230, language: 'en', form: 'Hardcover' },
    { id: 'OL900102M', title: 'L’horloger de la rue Basse', year: 1934, publisher: 'Éditions du Quai', pages: 248, language: 'fr', translator: 'Odile Garance' },
    { id: 'OL900103M', year: 1958, publisher: 'Harbour Paperbacks', pages: 208, language: 'en', form: 'Paperback' },
    { id: 'OL900104M', title: 'El relojero de la calle Baja', year: 1972, publisher: 'Editorial Mirador', pages: 256, language: 'es', translator: 'Julián Ferrer' },
    { id: 'OL900105M', year: 1986, publisher: 'Harbour Paperbacks', pages: 214, language: 'en', form: 'Paperback', isbn: '9780000000019' },
    { id: 'OL900106M', title: 'Der Uhrmacher aus der Unteren Straße', year: 1999, publisher: 'Verlag am Markt', pages: 272, language: 'de', translator: 'Greta Lohmann' },
    { id: 'OL900107M', year: 2011, publisher: 'Centenary Classics', pages: 240, language: 'en', form: 'Paperback', isbn: '9780000000026' },
    { id: 'OL900108M', year: 2020, publisher: 'Large Print Library', pages: 364, language: 'en', form: 'Large print' }
  ],
  editionCount: 38,
  texts: [{ gutenberg: 1, language: 'en' }, { gutenberg: 11, language: 'fr' }],
  audio: {
    title: SAMPLE_BOOKS[0].title, url: 'https://example.com/', minutes: 342, language: 'en',
    parts: ['An hour is sold', 'The customer comes back', 'Tuesday, again', 'What the bell said'].map((title, i) => ({ title, url: `https://example.com/part-${i + 1}.mp3`, seconds: 1260 + i * 95 }))
  },
  like: { subject: 'Humorous stories', books: SAMPLE_BOOKS.slice(5, 12) },
  subjects: ['Time travel', 'Humorous stories', 'Clocks and watches', 'City life'],
  missing: [],
  at
};

const wall: BookFinderArtifact = { ask: { subject: 'time travel' }, books: SAMPLE_BOOKS, total: 1462, source };
const opened: BookFinderArtifact = { ask: { title: SAMPLE_BOOKS[0].title }, books: [SAMPLE_BOOKS[0]], details: FIRST, source };
const half: BookFinderArtifact = {
  ask: { title: SAMPLE_BOOKS[9].title }, books: [SAMPLE_BOOKS[9]], source,
  details: { id: SAMPLE_BOOKS[9].id, about: 'Four sisters pour tea in the last dry house of the valley and disagree about when to leave.', editions: [], missing: [{ part: 'editions', source: 'Open Library' }, { part: 'audio', source: 'LibriVox' }], at }
};
const line: BookFinderArtifact = {
  ask: { line: 'nobody on low street had ever been early' },
  books: [
    { ...SAMPLE_BOOKS[0], passage: '…the shutters went up one by one. **Nobody on Low Street had ever been early**, and Mr. Pim meant to be the first…', passageMatch: 1 },
    { ...SAMPLE_BOOKS[7], passage: '…she liked to quote the old comedy: “**nobody on Low Street had ever been early**”, which was true of the museum too…', passageMatch: 1 },
    { ...SAMPLE_BOOKS[12], passage: '…it was said that **nobody on** our **street had ever been early** for anything, least of all a wedding…', passageMatch: 0.75 }
  ],
  source
};

const shelfRows = (today: string): ReadingData => {
  const ago = (n: number) => addDays(today, -n);
  const from = (b: FoundBook, i: number, more: Partial<ShelfBook>): ShelfBook => ({ id: `b${i}`, title: b.title, by: b.by[0], year: b.year, work: b.id, ...(b.pages ? { pages: b.pages } : {}), ...(b.cover ? { cover: b.cover } : {}), ...(b.gutenberg ? { gutenberg: b.gutenberg } : {}), ...(b.textIn ? { textIn: b.textIn } : {}), list: 'want', place: i, added: ago(60 - i), ...more });
  const books: ShelfBook[] = [
    from(SAMPLE_BOOKS[6], 1, { list: 'reading', started: ago(16) }),
    from(SAMPLE_BOOKS[8], 2, { list: 'reading', started: ago(5) }),
    from(SAMPLE_BOOKS[1], 3, { mood: 'light' }),
    from(SAMPLE_BOOKS[13], 4, { mood: 'weighty' }),
    from(SAMPLE_BOOKS[3], 5, { mood: 'gripping' }),
    from(SAMPLE_BOOKS[11], 6, { mood: 'gripping' }),
    from(SAMPLE_BOOKS[9], 7, { mood: 'light' }),
    from(SAMPLE_BOOKS[4], 8, { mood: 'warm' }),
    from(SAMPLE_BOOKS[10], 9, {}),
    from(SAMPLE_BOOKS[0], 10, { list: 'finished', started: ago(40), finished: ago(20), stars: 5, note: 'Laughed out loud on the train.', mood: 'light' }),
    from(SAMPLE_BOOKS[2], 11, { list: 'finished', started: ago(70), finished: ago(44), stars: 4 }),
    from(SAMPLE_BOOKS[5], 12, { list: 'finished', started: ago(82), finished: ago(74), stars: 3 }),
    from(SAMPLE_BOOKS[7], 13, { list: 'finished', started: ago(120), finished: ago(96), stars: 4 }),
    from(SAMPLE_BOOKS[12], 14, { list: 'finished', started: ago(150), finished: ago(130) })
  ];
  const read: [string, number, number][] = [['b1', 16, 28], ['b1', 14, 34], ['b1', 13, 22], ['b1', 10, 41], ['b1', 8, 30], ['b1', 5, 26], ['b1', 3, 32], ['b1', 1, 25], ['b2', 5, 18], ['b2', 2, 24], ['b10', 38, 60], ['b10', 31, 74], ['b10', 24, 50], ['b10', 20, 30], ['b11', 66, 90], ['b11', 58, 64], ['b11', 50, 60], ['b11', 44, 34], ['b12', 80, 88], ['b12', 74, 70]];
  const reached = new Map<string, number>();
  const logs = read.sort((a, b) => b[1] - a[1]).map(([bookId, days, pages], i) => {
    const page = (reached.get(bookId) ?? 0) + pages;
    reached.set(bookId, page);
    return { id: `l${i}`, bookId, date: ago(days), page, pages };
  });
  const year = Number(today.slice(0, 4));
  return { books, logs, goals: [{ id: String(year), year, books: 12 }] };
};

const Shelf: React.FC<{ data: ReadingShelfArtifact; empty?: boolean }> = ({ data, empty }) => {
  const [rows, setRows] = useState<unknown>(() => (empty ? null : shelfRows(dayOf(new Date()))));
  const latest = useRef(rows);
  latest.current = rows;
  const preview = useMemo<DatasetPreview>(
    () => ({
      read: (kind: DatasetKind) => (kind === 'reading' && latest.current ? ({ id: 'sample', kind, title: 'Reading', rev: 1, updatedAt: at, data: latest.current } as Dataset) : null),
      write: (_kind, next) => { latest.current = next; setRows(next); }
    }),
    // A new object for new rows, so every reader of the context sees them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows]
  );
  return <DatasetPreviewContext.Provider value={preview}><ReadingShelfCard data={data} /></DatasetPreviewContext.Provider>;
};

export const BOOK_DEMOS: { title: string; type: string; category: 'World & media'; state?: true; node: React.ReactNode }[] = [
  { title: 'Book finder (covers on a table · length, language and free copies narrow it · open one)', type: 'book_finder', category: 'World & media', node: <BookFinderCard data={wall} /> },
  { title: 'Book finder · one book (editions · days to read · a free recording · every way to get it)', type: 'book_finder', category: 'World & media', state: true, node: <BookFinderCard data={opened} /> },
  { title: 'Book finder · from a line somebody remembers', type: 'book_finder', category: 'World & media', state: true, node: <BookFinderCard data={line} /> },
  { title: 'Book finder · part of the answer did not come', type: 'book_finder', category: 'World & media', state: true, node: <BookFinderCard data={half} /> },
  { title: 'Reading shelf (where you are · when you finish · what to read next · the year)', type: 'reading_shelf', category: 'World & media', node: <Shelf data={{}} /> },
  { title: 'Reading shelf · a book and pages offered from the chat', type: 'reading_shelf', category: 'World & media', state: true, node: <Shelf data={{ add: [SAMPLE_BOOKS[13], SAMPLE_BOOKS[2]], to: 'reading', log: { title: SAMPLE_BOOKS[6].title, page: 262 }, source }} /> },
  { title: 'Reading shelf · nothing on it yet', type: 'reading_shelf', category: 'World & media', state: true, node: <Shelf empty data={{ missing: ['The Unlisted Pamphlet'] }} /> }
];
