import { describe, expect, it } from 'vitest';
import type { FoundBook } from '../../../apiTypes.js';
import { addToShelf, finishDay, listOf, logPages, moodFrom, moveTo, onShelf, pageOf, pagesByWeek, paceOf, pickNext, progressOf, reorder, saidBook, setGoal, shelfFields, shelfLine, takeOff, yearOf } from './reading.js';
import { blankData, isEmptyDataset, safeData } from './shapes.js';
import { summarizeDataset } from './summarize.js';
import type { Dataset, ReadingData } from './types.js';

const TODAY = '2027-03-10'; // A Wednesday.
const shelf = (): ReadingData => {
  let d = blankData('reading');
  d = addToShelf(d, { title: 'The Long Example', by: 'Ann Author', pages: 300, work: 'OL1W', mood: 'weighty' }, 'reading', 'a', '2027-03-01');
  d = addToShelf(d, { title: 'A Short One', pages: 120, mood: 'light' }, 'want', 'b', '2027-01-01');
  d = addToShelf(d, { title: 'No Pages Listed' }, 'want', 'c', '2027-02-01');
  return addToShelf(d, { title: 'Big Book', pages: 700, mood: 'gripping' }, 'want', 'd', '2027-03-09');
};

describe('the lists', () => {
  it('keeps a book once, by its number or by title and author, and moves it instead', () => {
    const d = shelf();
    expect(onShelf(d, { title: 'the long example: a novel' })?.id).toBe('a');
    expect(onShelf(d, { work: 'OL9W', title: 'The Long Example' })).toBeUndefined();
    expect(onShelf(d, { title: 'The Long Example', by: 'Someone Else' })).toBeUndefined();
    const again = addToShelf(d, { title: 'A Short One' }, 'reading', 'zz', TODAY);
    expect(again.books).toHaveLength(4);
    expect(again.books.find((b) => b.id === 'b')).toMatchObject({ list: 'reading', started: TODAY });
  });
  it('moves no other book of a series, and keeps the day that one was finished', () => {
    let d = addToShelf(blankData('reading'), { title: 'Example Saga: The First Stone', by: 'Ann Author' }, 'finished', 'one', '2027-01-05');
    d = addToShelf(d, { title: 'Example Saga: The Second Stone', by: 'Ann Author' }, 'want', 'two', TODAY);
    expect(d.books.map((b) => [b.id, b.list, b.finished])).toEqual([['one', 'finished', '2027-01-05'], ['two', 'want', undefined]]);
    expect(onShelf(d, { title: 'Example Saga' })).toBeUndefined();
    // Said in a chat, a title may be a short one, as long as it can be only one book.
    expect(saidBook(d, 'Example Saga: the second stone')?.id).toBe('two');
    expect(saidBook(d, 'Example Saga')).toBeUndefined();
    expect(saidBook(shelf(), 'long example')?.id).toBe('a');
  });
  it('reads a finished book again from the first page, with the old days kept', () => {
    let d = logPages(shelf(), 'a', { page: 100 }, 'l1', '2027-03-02');
    d = logPages(d, 'a', { page: 300 }, 'l2', '2027-03-04');
    d = moveTo(d, 'a', 'want', '2027-03-06');
    expect(d.books[0]).toMatchObject({ list: 'want', before: ['2027-03-04'] });
    expect([pageOf(d, 'a'), yearOf(d, TODAY).done]).toEqual([0, 1]);
    d = logPages(logPages(d, 'a', { page: 20 }, 'l3', '2027-03-07'), 'a', { page: 60 }, 'l4', '2027-03-09');
    expect(progressOf(d, d.books[0], TODAY)).toMatchObject({ page: 60, left: 240 });
    expect(paceOf(d, TODAY, 'a')).toEqual({ perDay: 13.3, readDays: 1, over: 3 });
    // What was read the first time still stands in the weeks.
    expect(pagesByWeek(d, TODAY, 2).map((w) => w.pages)).toEqual([200, 40]);
    const done = logPages(d, 'a', { page: 300 }, 'l5', TODAY);
    expect(yearOf(done, TODAY).done).toBe(2);
  });
  it('dates a finish and takes the date away when it goes back', () => {
    const done = moveTo(shelf(), 'a', 'finished', TODAY);
    expect(done.books[0]).toMatchObject({ started: '2027-03-01', finished: TODAY });
    expect(moveTo(done, 'a', 'reading', TODAY).books[0].finished).toBeUndefined();
  });
  it('reorders what is wanted and leaves the rest alone', () => {
    const d = reorder(shelf(), 'd', 0);
    expect(listOf(d, 'want').map((b) => b.id)).toEqual(['d', 'b', 'c']);
    expect(listOf(reorder(d, 'd', 99), 'want').map((b) => b.id)).toEqual(['b', 'c', 'd']);
    expect(reorder(d, 'nope', 0)).toBe(d);
  });
  it('takes a book off with its logs', () => {
    const d = takeOff(logPages(shelf(), 'a', { page: 20 }, 'l1', TODAY), 'a');
    expect([d.books.length, d.logs.length]).toEqual([3, 0]);
  });
});

describe('pages', () => {
  it('counts from the page before, one row a day, and corrects a slip without counting it', () => {
    let d = logPages(shelf(), 'a', { page: 40 }, 'l1', '2027-03-08');
    d = logPages(d, 'a', { pages: 30 }, 'l2', TODAY);
    expect(d.logs.map((l) => [l.date, l.page, l.pages])).toEqual([['2027-03-08', 40, 0], [TODAY, 70, 30]]);
    d = logPages(d, 'a', { page: 85 }, 'l3', TODAY);
    expect(d.logs.map((l) => [l.page, l.pages])).toEqual([[40, 0], [85, 45]]);
    d = logPages(d, 'a', { page: 35 }, 'l4', TODAY);
    expect([pageOf(d, 'a'), d.logs[1].pages]).toEqual([35, 0]);
  });
  it('takes the first page for a starting place, unless they say how many they read', () => {
    const d = logPages(shelf(), 'a', { page: 240 }, 'l1', TODAY);
    expect(d.logs).toMatchObject([{ page: 240, pages: 0 }]);
    expect(pagesByWeek(d, TODAY, 1)[0].pages).toBe(0);
    // Later the same day the pages after it count, and a slip is put right without counting.
    expect(logPages(d, 'a', { page: 255 }, 'l2', TODAY).logs).toMatchObject([{ page: 255, pages: 15 }]);
    expect(logPages(logPages(d, 'a', { page: 24 }, 'l2', TODAY), 'a', { page: 30 }, 'l3', TODAY).logs).toMatchObject([{ page: 30, pages: 6 }]);
    expect(logPages(shelf(), 'a', { pages: 30 }, 'l1', TODAY).logs).toMatchObject([{ page: 30, pages: 30 }]);
    expect(logPages(shelf(), 'a', { page: 130, pages: 30 }, 'l1', TODAY).logs).toMatchObject([{ page: 130, pages: 30 }]);
  });
  it('goes on counting after a page that was typed too high', () => {
    let d = logPages(shelf(), 'a', { page: 240 }, 'l1', '2027-03-07');
    d = logPages(d, 'a', { page: 50 }, 'l2', '2027-03-08');
    d = logPages(d, 'a', { page: 70 }, 'l3', '2027-03-09');
    expect(d.logs.map((l) => l.pages)).toEqual([0, 0, 20]);
  });
  it('finishes the book on its last page, and a longer copy only when its length is known', () => {
    expect(logPages(shelf(), 'a', { page: 300 }, 'l1', TODAY).books[0]).toMatchObject({ list: 'finished', finished: TODAY });
    const d = logPages(shelf(), 'a', { page: 340 }, 'l1', TODAY);
    expect(d.books[0]).toMatchObject({ list: 'reading' });
    expect([pageOf(d, 'a'), progressOf(d, d.books[0], TODAY)]).toEqual([340, { page: 340 }]);
  });
  it('starts a wanted book when pages are logged, and ignores nothing read', () => {
    const d = shelf();
    expect(logPages(d, 'b', { pages: 10 }, 'l1', TODAY).books.find((b) => b.id === 'b')?.list).toBe('reading');
    expect(logPages(d, 'a', { pages: 0 }, 'l1', TODAY)).toBe(d);
    expect(logPages(d, 'gone', { page: 3 }, 'l1', TODAY)).toBe(d);
  });
});

describe('pace', () => {
  const read = (): ReadingData => logPages(logPages(shelf(), 'a', { page: 40 }, 'l1', '2027-03-06'), 'a', { page: 120 }, 'l2', '2027-03-09');
  it('needs two days, and counts the days off', () => {
    expect(paceOf(logPages(shelf(), 'a', { page: 40 }, 'l1', TODAY), TODAY)).toBeNull();
    // The day of the first page counts for nothing: 80 pages in the four days since.
    expect(paceOf(read(), TODAY)).toEqual({ perDay: 20, readDays: 1, over: 4 });
    expect(paceOf(logPages(shelf(), 'a', { page: 240 }, 'l1', '2027-03-09'), TODAY)).toBeNull();
    // Old reading is not today's pace.
    expect(paceOf(read(), '2027-06-01')).toBeNull();
  });
  it('says the day of the last page, or nothing', () => {
    expect(progressOf(read(), shelf().books[0], TODAY)).toEqual({ page: 120, pages: 300, left: 180, part: 120 / 300, finish: '2027-03-19' });
    expect(progressOf(read(), { ...shelf().books[0], pages: undefined }, TODAY)).toEqual({ page: 120 });
    expect(finishDay(0, 0, TODAY)).toBe(TODAY);
    expect(finishDay(10, 0, TODAY)).toBeNull();
    expect(finishDay(20_000, 1, TODAY)).toBeNull();
  });
  it('gives each book its own pace, and says when it is the pace of all of them', () => {
    let d = addToShelf(read(), { title: 'Slow One', pages: 100 }, 'reading', 's', '2027-03-06');
    d = logPages(logPages(d, 's', { page: 10 }, 'l3', '2027-03-06'), 's', { page: 18 }, 'l4', '2027-03-09');
    expect([paceOf(d, TODAY, 'a')?.perDay, paceOf(d, TODAY, 's')?.perDay, paceOf(d, TODAY)?.perDay]).toEqual([20, 2, 22]);
    expect(progressOf(d, d.books.find((b) => b.id === 's')!, TODAY)).toMatchObject({ left: 82, finish: '2027-04-20' });
    const fresh = addToShelf(d, { title: 'New One', pages: 44 }, 'reading', 'n', TODAY);
    expect(progressOf(fresh, fresh.books.find((b) => b.id === 'n')!, TODAY)).toMatchObject({ finish: '2027-03-12', byAll: true });
  });
  it('adds pages up by week, Monday first', () => {
    const w = pagesByWeek(read(), TODAY, 2);
    expect(w).toEqual([{ start: '2027-03-01', pages: 0 }, { start: '2027-03-08', pages: 80 }]);
  });
  it('counts the year and says how far ahead of the goal it is', () => {
    const d = setGoal(moveTo(shelf(), 'a', 'finished', TODAY), 2027, 12);
    expect(yearOf(d, TODAY)).toEqual({ year: 2027, done: 1, goal: 12, onTrack: -1.3 });
    expect(yearOf(setGoal(d, 2027, 0), TODAY)).toEqual({ year: 2027, done: 1 });
    expect(yearOf(d, '2028-01-01').done).toBe(0);
  });
});

describe('what next', () => {
  it('fits length and mood, and says what it does not know', () => {
    const picks = pickNext(shelf(), { length: 'short', mood: 'light' }, TODAY);
    expect(picks[0]).toMatchObject({ book: { id: 'b' }, fits: true });
    expect(picks[0].why).toEqual(['120 pages', 'light', 'on the list for 2 months']);
    expect(picks.find((p) => p.book.id === 'c')).toMatchObject({ fits: false, why: ['page count not listed', 'no mood set yet'] });
    expect(picks[picks.length - 1].book.id).toBe('d');
    expect(pickNext(shelf(), {}, TODAY)[0].book.id).toBe('b');
    expect(pickNext(blankData('reading'), {}, TODAY)).toEqual([]);
  });
  it('guesses a mood from the subjects, or does not', () => {
    expect(moodFrom(['Science fiction', 'Humorous stories'])).toBe('light');
    expect(moodFrom(['Detective stories'])).toBe('gripping');
    expect(moodFrom(['Gardening'])).toBeUndefined();
    expect(moodFrom(undefined)).toBeUndefined();
  });
});

describe('as saved data', () => {
  const found: FoundBook = { id: 'OL2W', title: 'Example', by: ['A One', 'B Two', 'C Three'], access: 'none', pages: 90, cover: 7 };
  it('keeps what the shelf needs of a catalogue book', () => {
    expect(shelfFields(found, 'warm')).toEqual({ title: 'Example', by: 'A One, B Two', work: 'OL2W', pages: 90, cover: 7, mood: 'warm' });
  });
  it('is read safely and summed up in a line', () => {
    const broken = safeData('reading', { books: [{ id: 'x', title: 'Kept', list: 'want', place: 1, added: TODAY }, { id: 'y', title: 'Lost', list: 'elsewhere', place: 1 }], logs: [{ id: 'l', bookId: 'x', date: 'soon', page: 1, pages: 1 }] });
    expect([broken.books.length, broken.logs.length, broken.goals.length]).toEqual([1, 0, 0]);
    const set = (data: ReadingData): Dataset => ({ id: 'd', kind: 'reading', title: 'Reading', data, rev: 1, updatedAt: TODAY });
    expect(isEmptyDataset(set(blankData('reading')))).toBe(true);
    expect(summarizeDataset(set(broken), undefined, new Date(2027, 2, 10))).toMatchObject({ state: 'ok', private: true, headline: '1 to read, next Kept' });
    expect(shelfLine(logPages(shelf(), 'a', { page: 40 }, 'l1', TODAY), TODAY)).toEqual({ headline: 'The Long Example: page 40 of 300', value: 260, unit: 'pages left' });
  });
});
