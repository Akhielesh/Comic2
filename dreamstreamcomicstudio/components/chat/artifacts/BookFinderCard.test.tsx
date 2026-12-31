// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookDetails, BookFinderArtifact, ChatArtifact } from '../../../apiTypes';
import { blankData } from '../../../shared/board/data/shapes';
import type { Dataset, ReadingData } from '../../../shared/board/data/types';
import { DatasetPreviewContext, type DatasetPreview } from '../board/data/parts';
import { BOOK_DEMOS, SAMPLE_BOOKS } from '../gallery/bookDemos';
import { BookFinderCard } from './BookFinderCard';
import { DensityProvider, LiveDataContext, type LiveDataApi } from './kit';
import { CardFrameProvider } from './kit/flow';
import { WidgetViewProvider } from './kit/viewState';

const refreshArtifact = vi.hoisted(() => vi.fn());
vi.mock('../../../services/chatApi', () => ({ refreshArtifact }));
const openBookInReader = vi.hoisted(() => vi.fn());
vi.mock('../../../services/reader/openFile', () => ({ openBookInReader }));

const demo = (i: number) => (BOOK_DEMOS[i].node as React.ReactElement<{ data: BookFinderArtifact }>).props.data;
const wall = demo(0);
const one = demo(1);
const line = demo(2);
const half = demo(3);

let shelf: ReadingData;
beforeEach(() => {
  shelf = blankData('reading') as ReadingData;
  refreshArtifact.mockReset();
  openBookInReader.mockReset();
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const Page: React.FC<{ data: BookFinderArtifact; compact?: boolean; live?: Partial<LiveDataApi>; showAll?: () => void }> = ({ data, compact, live, showAll }) => {
  const [rows, setRows] = React.useState(shelf);
  const preview = React.useMemo<DatasetPreview>(() => ({
    read: (kind) => (kind === 'reading' ? ({ id: 's', kind, title: 'Reading', rev: 1, updatedAt: '2027-01-01T00:00:00Z', data: shelf } as Dataset) : null),
    write: (_kind, next) => { shelf = next as ReadingData; setRows(shelf); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [rows]);
  return (
    <DatasetPreviewContext.Provider value={preview}>
      <LiveDataContext.Provider value={{ canRefresh: !!live, refreshing: false, refresh: async () => undefined, ...live }}>
        <WidgetViewProvider>
          <CardFrameProvider value={{ framed: true, inAnswer: true, edged: false, showAll }}>
            <DensityProvider value={compact ? 'compact' : 'detailed'}><BookFinderCard data={data} /></DensityProvider>
          </CardFrameProvider>
        </WidgetViewProvider>
      </LiveDataContext.Provider>
    </DatasetPreviewContext.Provider>
  );
};
const show = (props: React.ComponentProps<typeof Page>) => render(<Page {...props} />);
const covers = (el: HTMLElement) => [...el.querySelectorAll('.book-wall > button')].map((b) => b.textContent);
const answer = (details: BookDetails | undefined): { artifacts: ChatArtifact[] } => ({ artifacts: [{ type: 'book_finder', data: { ask: {}, books: [SAMPLE_BOOKS[1]], ...(details ? { details } : {}), source: wall.source } }] });

describe('the table of covers', () => {
  it('says how many of how many, and narrows by length, by free copies and by language', () => {
    const { container } = show({ data: wall });
    expect(container.textContent).toContain('The best 14 of 1,462 in the catalogue');
    expect(container.textContent).toContain('Start with The Clockmaker of Low Street by Ines Calloway, 214 pages.');
    fireEvent.change(screen.getByRole('slider', { name: 'Longest it may be' }), { target: { value: '200' } });
    // The one with no page count is left out, and that is said.
    expect(covers(container)).toHaveLength(3);
    expect(container.textContent).toContain('3 of 14 books fit.');
    expect(container.textContent).toContain('1 more has no page count listed, so it is left out of this length.');
    fireEvent.click(screen.getByRole('button', { name: 'Free in the USA, 3' }));
    expect(covers(container)).toHaveLength(1);
    expect(covers(container)[0]).toContain('The Man Who Missed 1908');
    fireEvent.change(screen.getByRole('combobox', { name: 'Exists in this language' }), { target: { value: 'de' } });
    expect(container.textContent).toContain('None of these books fits that.');
    fireEvent.click(screen.getByRole('button', { name: 'Show them all again' }));
    expect(covers(container).length).toBeGreaterThan(8);
  });

  it('puts them in another order, and a book with no length or rating last', () => {
    const { container } = show({ data: wall });
    fireEvent.change(screen.getByRole('combobox', { name: 'Order' }), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show all 14' }));
    expect(covers(container)[0]).toContain('158 pages');
    expect(covers(container)[13]).toContain('length not listed');
    fireEvent.change(screen.getByRole('combobox', { name: 'Order' }), { target: { value: 'rated' } });
    expect(covers(container)[0]).toContain('An Atlas of Lost Afternoons');
  });

  it('opens a book in its place and goes back to all of them', () => {
    const { container } = show({ data: wall });
    fireEvent.click(screen.getByRole('button', { name: /^Yesterday, Twice/ }));
    expect(screen.getByRole('heading', { name: 'Yesterday, Twice' })).toBeTruthy();
    expect(refreshArtifact).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Back to all 14 books' }));
    expect(covers(container)[0]).toContain('The Clockmaker of Low Street');
  });

  it('looks up only the number of the book that was opened, and says what did not come', async () => {
    refreshArtifact.mockResolvedValueOnce(answer({ ...half.details!, id: SAMPLE_BOOKS[1].id }));
    const { container } = show({ data: wall, live: {} });
    fireEvent.click(screen.getByRole('button', { name: /^Yesterday, Twice/ }));
    await waitFor(() => expect(container.textContent).toContain('Open Library did not answer just now, so the editions could not be checked.'));
    expect(refreshArtifact.mock.calls).toEqual([['search_books', { work: SAMPLE_BOOKS[1].id }]]);
  });

  it('keeps the ways to get a book when its details cannot be read, and asks again when told to', async () => {
    refreshArtifact.mockRejectedValueOnce(new Error('down'));
    const { container } = show({ data: wall, live: {} });
    fireEvent.click(screen.getByRole('button', { name: /^Seven Tuesdays/ }));
    await waitFor(() => expect(container.textContent).toContain('could not be looked up just now'));
    expect(screen.getByRole('link', { name: /Find it in a library/ })).toBeTruthy();
    refreshArtifact.mockResolvedValueOnce(answer({ ...one.details!, id: SAMPLE_BOOKS[4].id }));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('radiogroup', { name: 'Editions by year' })).toBeTruthy());
  });
});

describe('one book', () => {
  it('works out the last day from the pages a day', () => {
    show({ data: one });
    const said = () => screen.getByRole('heading', { name: /pages a day you finish on/ }).textContent;
    const before = said();
    fireEvent.change(screen.getByRole('slider', { name: 'Pages a day' }), { target: { value: '50' } });
    expect(said()).toMatch(/^At 50 pages a day/);
    expect(said()).not.toBe(before);
  });

  it('takes the length and the numbers of the edition that is picked', () => {
    const { container } = show({ data: one });
    expect(container.textContent).toContain('214 pages, about 5½ hours to read.');
    fireEvent.click(screen.getByRole('radio', { name: /Harbour Paperbacks, 1986/ }));
    expect(screen.getByRole('link', { name: /Find it in a library/ }).getAttribute('href')).toBe('https://search.worldcat.org/isbn/9780000000019');
    fireEvent.change(screen.getByRole('combobox', { name: 'Language of the edition' }), { target: { value: 'fr' } });
    const row = screen.getByRole('radiogroup', { name: 'Editions by year' });
    expect(within(row).getAllByRole('radio')).toHaveLength(1);
    expect(container.textContent).toContain('Odile Garance');
  });

  it('steps through editions with the arrow keys', () => {
    show({ data: one });
    const first = screen.getByRole('radio', { name: /Fenwick and Sons/ });
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: /Éditions du Quai/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(screen.getByRole('radio', { name: /Large print/i }), { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: /Éditions du Quai/ }).getAttribute('aria-checked')).toBe('true');
  });

  it('opens the free text in the reader with its licence and its source', () => {
    show({ data: one });
    fireEvent.click(screen.getByRole('button', { name: 'Read it free' }));
    expect(openBookInReader).toHaveBeenCalledWith(expect.objectContaining({ title: 'The Clockmaker of Low Street', author: 'Ines Calloway', format: 'epub', source: { name: 'Project Gutenberg', url: 'https://www.gutenberg.org/ebooks/1' } }));
    expect(openBookInReader.mock.calls[0][0].licence.words).toMatch(/public domain in the usa/i);
  });

  it('takes the text of the language that is picked, and names the country it is free in', () => {
    const { container } = show({ data: one });
    expect(container.textContent).toContain('Public domain in the USA. Elsewhere, check your own country\u2019s rules.');
    fireEvent.change(screen.getByRole('combobox', { name: 'Language of the edition' }), { target: { value: 'fr' } });
    fireEvent.click(screen.getByRole('button', { name: 'Read it free' }));
    expect(openBookInReader).toHaveBeenLastCalledWith(expect.objectContaining({ source: { name: 'Project Gutenberg', url: 'https://www.gutenberg.org/ebooks/11' } }));
  });

  it('sends the person to the page of a text whose language is not stated, and offers no copy of it', () => {
    const { container } = show({ data: half });
    expect(screen.getByRole('link', { name: 'Read it free' }).getAttribute('href')).toBe('https://www.gutenberg.org/ebooks/3');
    expect(container.textContent).toContain('Its language is not stated here: check it there.');
    expect(screen.queryByRole('button', { name: 'Keep in my library' })).toBeNull();
  });

  it('puts the book on the shelf, once', () => {
    show({ data: one });
    fireEvent.click(screen.getByRole('button', { name: 'Want to read' }));
    expect(shelf.books).toHaveLength(1);
    expect(shelf.books[0]).toMatchObject({ title: 'The Clockmaker of Low Street', list: 'want', pages: 214 });
    expect(screen.queryByRole('button', { name: 'Want to read' })).toBeNull();
    expect(screen.getByText('On your shelf: want to read')).toBeTruthy();
  });

  it('opens a neighbour and comes back to the book it was reached from', () => {
    show({ data: one });
    fireEvent.click(screen.getByRole('button', { name: /^The Third Noon/ }));
    expect(screen.getByRole('heading', { name: 'The Third Noon' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to The Clockmaker of Low Street' }));
    expect(screen.getByRole('heading', { name: 'The Clockmaker of Low Street' })).toBeTruthy();
  });

  it('never says there are none when a source did not answer', () => {
    const { container } = show({ data: half });
    expect(container.textContent).toContain('LibriVox did not answer just now, so a free recording could not be checked.');
    expect(container.textContent).not.toMatch(/no editions|no recording|0 editions/i);
  });

  it('says in words what a book has not listed', () => {
    const { container } = show({ data: { ...one, books: [{ id: 'OL1W', title: 'Untold', by: [] }], details: undefined } as unknown as BookFinderArtifact });
    expect(container.textContent).toContain('Author not listed');
    expect(container.textContent).toContain('Its length is not listed.');
    expect(screen.queryByRole('slider', { name: 'Pages a day' })).toBeNull();
    expect(container.textContent).not.toMatch(/undefined|NaN|\b0 pages/);
  });
});

describe('a remembered line', () => {
  it('shows each passage with the words that match, and how well', () => {
    const { container } = show({ data: line });
    expect([...container.querySelectorAll('mark')].map((m) => m.textContent)).toContain('Nobody on Low Street had ever been early');
    expect(container.textContent).toContain('word for word');
    expect(container.textContent).toContain('most of the words');
    fireEvent.click(screen.getByRole('button', { name: 'Open Stopwatch Sonata' }));
    expect(screen.getByRole('heading', { name: 'Stopwatch Sonata' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Where the line is' })).toBeTruthy();
  });
});

describe('the glance', () => {
  it('leads with one book and puts another one in front when it is pressed', () => {
    const showAll = vi.fn();
    const { container } = show({ data: wall, compact: true, showAll });
    expect(screen.getByRole('heading', { name: 'The Clockmaker of Low Street' })).toBeTruthy();
    const row = screen.getByRole('group', { name: 'More books' });
    expect(within(row).getAllByRole('button').some((b) => /Clockmaker/.test(b.getAttribute('aria-label') ?? ''))).toBe(false);
    const next = within(row).getByRole('button', { name: /^Yesterday, Twice/ });
    fireEvent.click(next);
    expect(screen.getByRole('heading', { name: 'Yesterday, Twice' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Borrow a scan' })).toBeTruthy();
    fireEvent.click(next);
    expect(screen.getByRole('heading', { name: 'The Clockmaker of Low Street' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All 14 books' }));
    expect(showAll).toHaveBeenCalled();
    expect(container.textContent).not.toMatch(/undefined|NaN/);
  });

  it('draws one book, a passage and half an answer without empty places', () => {
    for (const data of [one, line, half]) {
      const { container, unmount } = show({ data, compact: true });
      expect(container.querySelector('h3')?.textContent).toBe(data.books[0].title);
      expect(container.textContent).not.toMatch(/undefined|NaN|null/);
      unmount();
    }
  });

  it('draws nothing for an answer without books', () => {
    const { container } = show({ data: { ...wall, books: [] }, compact: true });
    expect(container.querySelector('h3')).toBeNull();
  });
});

describe('the recording', () => {
  it('asks for sound only once play is pressed, and says when a part does not play', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(new Error('blocked'));
    const { container } = show({ data: one });
    expect(container.querySelector('audio')?.getAttribute('preload')).toBe('none');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play An hour is sold' })); });
    expect(play).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('This part did not play here.');
  });
});
