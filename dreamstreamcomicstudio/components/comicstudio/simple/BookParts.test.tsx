// "In your book" (docs/features/comic-studio-v4.md § A book with all its parts): the row that is always on the Book card
// and the panel its Change opens. One key a change, nothing that spends, true before the pages are written, a child's
// words about a shared link. Invented comic only.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BOOK_AUTO_PARTS, createEmptyDoc, type BookSettings, type ComicDoc, type Page } from '../../../shared/comic/doc';
import { applyOps, type BookPatch } from '../../../shared/comic/ops';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { BookPartsPanel, BookPartsRow, type BookPartsPanelProps } from './BookParts';
import { PicturePicker } from './PicturePicker';

afterEach(cleanup);

const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });
const DESKTOP = formFactorFor({ w: 1440, h: 900 });

const page = (n: number): Page => ({
  id: `pg_${n}`,
  n,
  summary: `Pim bakes loaf ${n}.`,
  layout: '',
  panels: [{ id: `pn_${n}`, n: 1, size: 'large', shot: 'wide', action: `Loaf ${n} rises.`, castIds: [], lines: [{ id: `ln_${n}`, kind: 'caption', text: `Batch ${n}` }] }],
  render: { status: 'none', history: [] },
  balloons: []
});

/** A comic as a new one is made: every part on automatic. */
const newDoc = (pages = 0, planned = 12, book: Partial<BookSettings> = {}): ComicDoc => {
  const d = createEmptyDoc('p_parts', 'The Moonlight Bakery', Date.UTC(2027, 2, 9));
  return {
    ...d,
    format: { ...d.format, pageCount: planned },
    book: { titlePage: false, endPage: true, backCover: 'auto', firstPageRight: true, uniformTrim: true, pageNumbers: true, auto: [...BOOK_AUTO_PARTS], ...book },
    pages: Array.from({ length: pages }, (_, i) => page(i + 1))
  };
};

const Live: React.FC<{ start: ComicDoc; sent?: (patch: BookPatch, said: string) => void } & Partial<BookPartsPanelProps>> = ({ start, sent, ...rest }) => {
  const [doc, setDoc] = useState(start);
  return (
    <BookPartsPanel
      doc={doc}
      commit={(patch, said) => {
        sent?.(patch, said);
        setDoc((d) => applyOps(d, [{ op: 'book', patch }]));
      }}
      {...rest}
    />
  );
};

const line = () => within(screen.getByTestId('book-parts-panel')).getByRole('status').textContent;
const strip = () => screen.getByRole('list', { name: 'Pages in reading order' });

describe('BookPartsRow', () => {
  it('names every part in words before a page is written, with one button', () => {
    const open = vi.fn();
    render(<BookPartsRow doc={newDoc()} onClick={open} />);
    const row = screen.getByTestId('book-parts-row');
    expect(row).toHaveTextContent('Cover, 12 pages, The End, back cover. Page numbers on.');
    const button = within(row).getByRole('button', { name: 'Change what is in your book' });
    expect(within(row).getAllByRole('button')).toHaveLength(1);
    expect(button).toHaveTextContent('Change');
    expect(button).toHaveAccessibleDescription('Cover, 12 pages, The End, back cover. Page numbers on.');
    fireEvent.click(button);
    expect(open).toHaveBeenCalledTimes(1);
    // Never a price or a promise of one: the parts are free.
    expect(row.textContent).not.toMatch(/\$|free|%/i);
  });

  it.each([
    ['a phone: a sheet', PHONE, 'sheet'],
    ['a desktop: a popover', DESKTOP, 'popover']
  ] as const)('its button is the picker’s trigger on %s, and focus comes back to it', async (_name, ff, kind) => {
    const Harness = () => {
      const [open, setOpen] = useState(false);
      return (
        <PicturePicker title="In your book" wide open={open} onOpenChange={setOpen} trigger={(p) => <BookPartsRow doc={newDoc()} {...p} />}>
          <Live start={newDoc()} />
        </PicturePicker>
      );
    };
    render(
      <FormFactorProvider value={ff}>
        <Harness />
      </FormFactorProvider>
    );
    const button = screen.getByRole('button', { name: 'Change what is in your book' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    button.focus();
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'In your book' });
    expect(dialog.matches(`[data-picture-picker="${kind}"]`) || !!dialog.querySelector(`[data-picture-picker="${kind}"]`)).toBe(true);
    expect(within(dialog).getByTestId('book-parts-panel')).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'In your book' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(button));
  });
});

describe('BookPartsPanel', () => {
  it('each switch sends its one key, and the words follow', () => {
    const sent = vi.fn();
    render(<Live start={newDoc()} sent={sent} />);
    expect(line()).toBe('Cover, 12 pages, The End, back cover. Page numbers on.');
    const flip = (name: string) => fireEvent.click(screen.getByRole('switch', { name }));
    flip('Page numbers');
    expect(sent).toHaveBeenLastCalledWith({ pageNumbers: false }, 'Page numbers off');
    flip('Title page');
    expect(sent).toHaveBeenLastCalledWith({ titlePage: true }, 'Title page added');
    flip('Back cover');
    expect(sent).toHaveBeenLastCalledWith({ backCover: 'none' }, 'Back cover taken out');
    flip('No cover');
    expect(sent).toHaveBeenLastCalledWith({ cover: 'none' }, 'The book has no cover');
    expect(line()).toBe('Title page, 12 pages, The End. Page numbers off.');
    flip('No cover');
    expect(sent).toHaveBeenLastCalledWith({ cover: null }, 'The book has a cover again');
    fireEvent.click(screen.getByRole('radio', { name: 'To be continued' }));
    expect(sent).toHaveBeenLastCalledWith({ closing: 'to_be_continued' }, 'The last page says “To be continued”');
    expect(line()).toBe('Cover, title page, 12 pages, To be continued. Page numbers off.');
    fireEvent.click(screen.getByRole('radio', { name: 'The End' }));
    expect(sent).toHaveBeenLastCalledWith({ closing: null }, 'The last page says “The End”');
    flip('The End and credits');
    expect(sent).toHaveBeenLastCalledWith({ endPage: false }, '“The End” taken out');
    expect(sent.mock.calls.every(([patch]) => Object.keys(patch as object).length === 1)).toBe(true);
  });

  it('the name goes into the credits at once; Escape forgets the typing; empty takes it off', () => {
    const sent = vi.fn();
    render(<Live start={newDoc()} sent={sent} />);
    const field = screen.getByLabelText('Your name');
    expect(field).toHaveAccessibleDescription('Your name or a pen name. It prints in the credits.');
    fireEvent.change(field, { target: { value: 'Someone else' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(field).toHaveValue('');
    fireEvent.blur(field);
    expect(sent).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: ' Mina  Vale ' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(sent).toHaveBeenLastCalledWith({ author: 'Mina Vale' }, 'The book is by Mina Vale');
    expect(screen.getByRole('switch', { name: 'The End and credits' })).toHaveAccessibleDescription('Story by Mina Vale · March 2027');
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);
    expect(sent).toHaveBeenLastCalledWith({ author: null }, 'Your name is off the book');
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it('a name still in the field when the panel closes is kept, once', () => {
    const sent = vi.fn();
    const view = render(<Live start={newDoc()} sent={sent} />);
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Mina Vale' } });
    view.unmount();
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledWith({ author: 'Mina Vale' }, 'The book is by Mina Vale');
  });

  it('a child reads what a shared link does with a name; without a page for it, everyone else reads how to print it', () => {
    const child = render(<Live start={newDoc()} young />);
    expect(screen.getByLabelText('Your name')).toHaveAccessibleDescription('First name or a pen name. It prints in your book. A shared link does not show it.');
    child.unmount();
    render(<Live start={newDoc(0, 12, { endPage: false, auto: [] })} />);
    expect(screen.getByLabelText('Your name')).toHaveAccessibleDescription('It prints once the title page or “The End” is on.');
  });

  it('before the pages are written: the planned pages stand there, none opens, and the caller’s first offer shows', () => {
    render(<Live start={newDoc(0, 5)} firstSlot={<p>Show me the pages before you draw</p>} stepsSlot={<p>Steps</p>} audienceSlot={<p>Who it’s for</p>} />);
    const names = within(strip())
      .getAllByRole('listitem')
      .map((li) => li.querySelector('.sr-only')?.textContent ?? li.querySelector('button')?.getAttribute('aria-label'));
    expect(names).toEqual(['Cover', 'Page 1, not written yet', 'Page 2, not written yet', 'Page 3, not written yet', 'Page 4, not written yet', 'Page 5, not written yet', 'The End', 'Back cover']);
    expect(screen.getByText('Your pages are not written yet. Once they are, tap one to read it.')).toBeInTheDocument();
    for (const words of ['Show me the pages before you draw', 'Steps', 'Who it’s for']) expect(screen.getByText(words)).toBeInTheDocument();
  });

  it('written: a tap reads the page under the strip, a second tap closes it; the first offer is gone', () => {
    render(<Live start={newDoc(5)} firstSlot={<p>Show me the pages before you draw</p>} />);
    expect(screen.queryByText('Show me the pages before you draw')).toBeNull();
    const two = within(strip()).getByRole('button', { name: 'Page 2' });
    fireEvent.click(two);
    expect(two).toHaveAttribute('aria-expanded', 'true');
    const open = screen.getByRole('region', { name: 'Page 2' });
    expect(open).toHaveTextContent('Loaf 2 rises.');
    expect(open).toHaveTextContent('Batch 2');
    fireEvent.click(within(strip()).getByRole('button', { name: 'The End' }));
    expect(within(screen.getByRole('region', { name: 'The End' })).getByRole('img')).toHaveAccessibleName(/^The End\./);
    fireEvent.click(within(strip()).getByRole('button', { name: 'Cover' }));
    expect(screen.getByRole('region', { name: 'Cover' })).toHaveTextContent('The Moonlight BakeryNot drawn yet.');
    fireEvent.click(within(strip()).getByRole('button', { name: 'Cover' }));
    expect(screen.queryByRole('region', { name: 'Cover' })).toBeNull();
  });

  it('the strip is one tab stop and the arrows walk it', () => {
    render(<Live start={newDoc(5)} />);
    const buttons = within(strip()).getAllByRole('button');
    const stops = () => buttons.filter((b) => b.tabIndex === 0).map((b) => b.getAttribute('aria-label'));
    expect(stops()).toEqual(['Cover']);
    buttons[0].focus();
    fireEvent.keyDown(buttons[0], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(buttons[1]);
    expect(stops()).toEqual(['Page 1']);
    fireEvent.keyDown(buttons[1], { key: 'End' });
    expect(document.activeElement).toHaveAttribute('aria-label', 'Back cover');
  });

  it('an open page that leaves the book closes, never a stale one', () => {
    render(<Live start={newDoc(5)} />);
    fireEvent.click(within(strip()).getByRole('button', { name: 'Back cover' }));
    expect(screen.getByRole('region', { name: 'Back cover' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Back cover' }));
    expect(screen.queryByRole('region', { name: 'Back cover' })).toBeNull();
    expect(within(strip()).getAllByRole('button').some((b) => b.tabIndex === 0)).toBe(true);
  });

  it('read only: everything can be read and nothing changed', () => {
    const sent = vi.fn();
    render(<Live start={newDoc(5)} sent={sent} readOnly />);
    for (const s of screen.getAllByRole('switch')) expect(s).toBeDisabled();
    expect(screen.getByLabelText('Your name')).toBeDisabled();
    for (const r of screen.getAllByRole('radio')) expect(r).toBeDisabled();
    fireEvent.click(within(strip()).getByRole('button', { name: 'Page 1' }));
    expect(screen.getByRole('region', { name: 'Page 1' })).toBeInTheDocument();
    expect(sent).not.toHaveBeenCalled();
  });

  it('an older comic reads as it is, and a webtoon offers no page numbers', () => {
    const old = newDoc(5);
    old.book = { titlePage: false, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true };
    const view = render(<Live start={old} />);
    expect(line()).toBe('Cover, 5 pages. Page numbers off.');
    view.unmount();
    const scroll = newDoc(5);
    scroll.format = { ...scroll.format, kind: 'webtoon' };
    render(<Live start={scroll} />);
    expect(screen.queryByRole('switch', { name: 'Page numbers' })).toBeNull();
    expect(line()).toBe('Cover, 5 pages.');
  });
});
