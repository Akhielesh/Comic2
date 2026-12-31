// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReadingShelfArtifact } from '../../../apiTypes';
import { addDays, dayOf } from '../../../shared/board/data/dates';
import { listOf, pageOf } from '../../../shared/board/data/reading';
import { blankData } from '../../../shared/board/data/shapes';
import type { Dataset, ReadingData, ShelfBook } from '../../../shared/board/data/types';
import { DatasetPreviewContext, type DatasetPreview } from '../board/data/parts';
import { SAMPLE_BOOKS } from '../gallery/bookDemos';
import { DensityProvider } from './kit';
import { CardFrameProvider } from './kit/flow';
import { WidgetViewProvider } from './kit/viewState';
import { ReadingShelfCard } from './ReadingShelfCard';

const refreshArtifact = vi.hoisted(() => vi.fn());
vi.mock('../../../services/chatApi', () => ({ refreshArtifact }));

const today = dayOf(new Date());
const ago = (n: number) => addDays(today, -n);
const book = (id: string, title: string, more: Partial<ShelfBook> = {}): ShelfBook => ({ id, title, by: 'Ann Author', pages: 200, list: 'want', place: Number(id.slice(1)), added: ago(30), ...more });
const sample = (): ReadingData => ({
  books: [
    book('b1', 'The Open Example', { list: 'reading', started: ago(9) }),
    book('b2', 'A Short One', { pages: 90, mood: 'light' }),
    book('b3', 'A Long One', { pages: 700, mood: 'weighty' }),
    book('b4', 'No Length', { pages: undefined }),
    book('b5', 'The Closed Example', { list: 'finished', finished: ago(20), stars: 4 })
  ],
  logs: [
    { id: 'l1', bookId: 'b1', date: ago(6), page: 40, pages: 40 },
    { id: 'l2', bookId: 'b1', date: ago(2), page: 80, pages: 40 }
  ],
  goals: []
});

let shelf: ReadingData;
beforeEach(() => {
  shelf = sample();
  refreshArtifact.mockReset();
  window.localStorage.clear();
});
afterEach(cleanup);

const Page: React.FC<{ data?: ReadingShelfArtifact; compact?: boolean; showAll?: () => void }> = ({ data = {}, compact, showAll }) => {
  const [rows, setRows] = React.useState(shelf);
  const preview = React.useMemo<DatasetPreview>(() => ({
    read: (kind) => (kind === 'reading' ? ({ id: 's', kind, title: 'Reading', rev: 1, updatedAt: '2027-01-01T00:00:00Z', data: shelf } as Dataset) : null),
    write: (_kind, next) => { shelf = next as ReadingData; setRows(shelf); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [rows]);
  return (
    <DatasetPreviewContext.Provider value={preview}>
      <WidgetViewProvider>
        <CardFrameProvider value={{ framed: true, inAnswer: true, edged: false, showAll }}>
          <DensityProvider value={compact ? 'compact' : 'detailed'}><ReadingShelfCard data={data} /></DensityProvider>
        </CardFrameProvider>
      </WidgetViewProvider>
    </DatasetPreviewContext.Provider>
  );
};
const on = (list: 'want' | 'reading' | 'finished') => listOf(shelf, list).map((b) => b.title);
const spines = () => screen.getAllByRole('radio').filter((r) => r.hasAttribute('data-spine')).map((r) => r.getAttribute('aria-label')!.replace(/ by .*/, ''));

describe('where you are', () => {
  it('says the page and the day it ends, and logs a page from the slider or from typing', () => {
    const { container } = render(<Page compact />);
    expect(container.textContent).toMatch(/Page 80 of 200\. At your pace you finish (?:on )?\w/);
    fireEvent.change(screen.getByRole('slider', { name: 'Your page in The Open Example' }), { target: { value: '120' } });
    expect(pageOf(shelf, 'b1')).toBe(80);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(pageOf(shelf, 'b1')).toBe(120);
    fireEvent.change(screen.getByRole('textbox', { name: 'On page' }), { target: { value: '200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Finished' }));
    expect(on('finished')).toContain('The Open Example');
  });

  it('does not finish a longer copy at the last page of the listed one: it asks how long that copy is', () => {
    const { container } = render(<Page data={{ log: { title: 'The Open Example', page: 240 } }} />);
    expect((screen.getByRole('textbox', { name: 'On page' }) as HTMLInputElement).value).toBe('240');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(on('reading')).toEqual(['The Open Example']);
    expect(container.textContent).toContain('You are on page 240. The catalogue lists 200 pages, so your copy is longer.');
    const length = screen.getByRole('textbox', { name: 'How many pages your copy has' });
    fireEvent.change(length, { target: { value: '230' } });
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
    fireEvent.change(length, { target: { value: '320' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(container.textContent).toContain('Page 240 of 320.');
  });

  it('lets the length be changed, and a shorter copy be finished', () => {
    render(<Page />);
    // Read in the order it is said: "On page 80 of 200", then what saves it.
    expect(screen.getByRole('button', { name: 'Change its length, now 200 pages' }).compareDocumentPosition(screen.getAllByRole('button', { name: 'Save' })[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change its length, now 200 pages' }));
    fireEvent.click(screen.getByRole('button', { name: 'I finished it' }));
    expect(on('finished')).toContain('The Open Example');
  });

  it('says when a day to finish comes from the pace of all their books', () => {
    shelf = { ...sample(), books: [...sample().books, book('b6', 'Just Begun', { list: 'reading' })] };
    const { container } = render(<Page />);
    expect(container.textContent).toContain('200 pages ahead of you. At your usual pace, over all your books, you finish');
  });

  it('asks for a length that is not listed before it can say how far along a book is', () => {
    shelf = { ...sample(), books: [book('b1', 'No Length', { pages: undefined, list: 'reading' })], logs: [] };
    const { container } = render(<Page />);
    expect(container.textContent).toContain('How long the book is was not listed.');
    fireEvent.change(screen.getByRole('textbox', { name: 'How many pages it has' }), { target: { value: '310' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(shelf.books[0].pages).toBe(310);
    expect(container.textContent).toContain('310 pages ahead of you. Log pages on two days to see when you will finish.');
  });
});

describe('the glance', () => {
  it('starts a waiting book after it is picked, not by one stray press', () => {
    render(<Page compact />);
    fireEvent.click(screen.getByRole('button', { name: /A Long One, 700 pages/ }));
    expect(on('reading')).toEqual(['The Open Example']);
    fireEvent.click(screen.getByRole('button', { name: 'Start A Long One' }));
    expect(on('reading')).toContain('A Long One');
  });

  it('is useful with nothing on it', () => {
    shelf = blankData('reading') as ReadingData;
    const { container } = render(<Page compact />);
    expect(container.textContent).toContain('Your shelf is empty.');
    expect(screen.getByRole('textbox', { name: 'Add a book by its title' })).toBeTruthy();
    expect(container.textContent).not.toMatch(/undefined|NaN|0 of/);
  });
});

describe('the boards', () => {
  it('puts the list in another order with the arrows, and by Alt and an arrow key on a spine', () => {
    render(<Page />);
    expect(spines()).toEqual(['A Short One', 'A Long One', 'No Length']);
    fireEvent.click(screen.getByRole('button', { name: 'Read it later' }));
    expect(on('want')).toEqual(['A Long One', 'A Short One', 'No Length']);
    fireEvent.keyDown(screen.getByRole('radio', { name: /No Length/ }), { key: 'ArrowLeft', altKey: true });
    expect(on('want')).toEqual(['A Long One', 'No Length', 'A Short One']);
  });

  it('drops a spine where it is let go', () => {
    render(<Page />);
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' };
    fireEvent.dragStart(screen.getByRole('radio', { name: /No Length/ }), { dataTransfer });
    fireEvent.dragOver(screen.getByRole('radio', { name: /A Short One/ }), { dataTransfer });
    fireEvent.drop(screen.getByRole('radio', { name: /A Short One/ }), { dataTransfer });
    expect(on('want')).toEqual(['No Length', 'A Short One', 'A Long One']);
  });

  it('keeps stars and a note for a finished book', () => {
    render(<Page />);
    fireEvent.click(screen.getByRole('radio', { name: 'Finished, 1' }));
    fireEvent.click(screen.getByRole('button', { name: '5 stars' }));
    const note = screen.getByRole('textbox', { name: 'What you thought, in one line' });
    fireEvent.change(note, { target: { value: 'Worth it' } });
    fireEvent.blur(note);
    expect(shelf.books.find((b) => b.id === 'b5')).toMatchObject({ stars: 5, note: 'Worth it' });
  });
});

describe('what next', () => {
  it('picks from the list by length and mood, and says when nothing is known to fit', () => {
    const { container } = render(<Page />);
    const picks = () => container.textContent!;
    fireEvent.click(within(screen.getByRole('group', { name: 'Length' })).getByRole('button', { name: 'Long' }));
    expect(picks()).toContain('Read A Long One by Ann Author.');
    fireEvent.click(within(screen.getByRole('group', { name: 'Mood' })).getByRole('button', { name: 'Warm' }));
    expect(picks()).toContain('Nothing on your list is known to fit.');
  });
});

describe('from the chat', () => {
  it('puts nothing on the shelf until it is pressed, and drops the offer once it is there', () => {
    render(<Page data={{ add: [SAMPLE_BOOKS[1]], to: 'reading' }} />);
    expect(on('reading')).toEqual(['The Open Example']);
    fireEvent.click(screen.getByRole('button', { name: 'Reading it now' }));
    expect(on('reading')).toContain('Yesterday, Twice');
    expect(screen.queryByRole('button', { name: 'Reading it now' })).toBeNull();
  });

  it('sets the line to the page that was said, and leaves the saving to the person', () => {
    render(<Page compact data={{ log: { title: 'The Open Example', pages: 30 } }} />);
    expect((screen.getByRole('textbox', { name: 'On page' }) as HTMLInputElement).value).toBe('110');
    expect(pageOf(shelf, 'b1')).toBe(80);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(pageOf(shelf, 'b1')).toBe(110);
  });

  it('says when the book is not on the shelf, and adds by name what the catalogue does not have', () => {
    const { container } = render(<Page data={{ log: { title: 'Another Book', page: 10 }, missing: ['The Unlisted Pamphlet'] }} />);
    expect(container.textContent).toContain('Another Book is not on your shelf yet');
    fireEvent.click(screen.getByRole('button', { name: 'Add it by name' }));
    expect(on('want')).toContain('The Unlisted Pamphlet');
  });
});

describe('a catalogue that did not answer', () => {
  it('never says it has no match for a book it could not be asked about', () => {
    const { container } = render(<Page data={{ unchecked: ['The Example'] }} />);
    expect(container.textContent).toContain('\u201cThe Example\u201d could not be looked up just now.');
    expect(container.textContent).not.toContain('no match');
    fireEvent.click(screen.getByRole('button', { name: 'Add it by name' }));
    expect(on('want')).toContain('The Example');
  });
});

describe('adding a book', () => {
  const find = (words: string) => {
    fireEvent.change(screen.getByRole('textbox', { name: 'Add a book by its title' }), { target: { value: words } });
    fireEvent.click(screen.getByRole('button', { name: 'Find it' }));
  };
  it('sends only the words that were typed, and adds the one that is pressed', async () => {
    refreshArtifact.mockResolvedValueOnce({ artifacts: [{ type: 'book_finder', data: { ask: {}, books: [SAMPLE_BOOKS[4]], source: { name: 'Open Library', url: '', at: '' } } }] });
    render(<Page />);
    find('Seven Tuesdays by Lena Forsberg');
    fireEvent.click(await screen.findByRole('button', { name: /^Add Seven Tuesdays/ }));
    expect(refreshArtifact.mock.calls).toEqual([['search_books', { title: 'Seven Tuesdays', author: 'Lena Forsberg' }]]);
    expect(on('want')).toContain('Seven Tuesdays');
  });

  it('can still add a name when the catalogue does not answer', async () => {
    refreshArtifact.mockRejectedValueOnce(new Error('down'));
    const { container } = render(<Page />);
    find('A Name');
    await waitFor(() => expect(container.textContent).toContain('The book catalogue did not answer just now.'));
    fireEvent.click(screen.getByRole('button', { name: 'Add it by name' }));
    expect(on('want')).toContain('A Name');
  });
});
