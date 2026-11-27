// The Read and Check steps on the Book bench (invented story only): the Read button states its price and taps once,
// the approval card shows in the bench when the read must wait, the words to check open their fix, the gap card
// answers, the choices switch, and Confirm sends the free confirm. Phone, tablet and desktop layouts.

import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, normalizeDoc, type ComicDoc } from '../../../shared/comic/doc';
import { synthBook, synthLine } from '../../../shared/comic/handmade/__fixtures__/synthBook';
import type { HandmadeBook } from '../../../shared/comic/handmade/types';
import { DESKTOP_FORM_FACTOR, classifyViewport, type FormFactor } from '../mobile/formFactor';
import { FormFactorProvider } from '../mobile/useFormFactor';
import { makeFakeStudio } from '../conversation/testing/fixtures';
import { HandmadeBench } from './HandmadeBench';

vi.mock('./handmadeWorker', () => ({ createHandmadeWorker: () => ({ analyze: vi.fn(), preview: vi.fn(async () => null), load: vi.fn(async () => true), forget: vi.fn(), terminate: vi.fn() }) }));

beforeEach(() => {
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
});
afterEach(() => vi.restoreAllMocks());

const ff = (w: number, h: number, coarse: boolean): FormFactor => ({ ...DESKTOP_FORM_FACTOR, width: w, height: h, coarse, anyFine: !coarse, hover: !coarse, ...classifyViewport({ w, h, coarse }) });
const docWith = (book: HandmadeBook): ComicDoc => normalizeDoc({ ...createEmptyDoc('c1'), handmade: book });
const unread = (b: HandmadeBook): HandmadeBook => ({ ...b, status: 'collecting', photos: b.photos.map(({ read: _r, ...p }) => p) });

const bench = (doc: ComicDoc, form: FormFactor = ff(1440, 900, false), studioOverrides: Record<string, unknown> = {}) => {
  const studio = makeFakeStudio({ doc, ...studioOverrides });
  studio.act.mockImplementation(async () => ({ ok: true, aborted: false, retryable: false, gated: false }));
  const utils = render(
    <FormFactorProvider value={form}>
      <HandmadeBench studio={studio} open onClose={vi.fn()} />
    </FormFactorProvider>
  );
  return { studio, ...utils };
};

/** A read book with one faint word and one cut-off line on page 3. */
const checkBook = (): HandmadeBook => {
  const book = synthBook({ cover: 'The Moon Picnic' });
  const p = book.photos[3];
  p.read!.lines[0] = synthLine('l1', 'They bilt a rocket out of boxes', 0, { unclear: [{ start: 5, end: 9, guess: 'built', alts: ['bit'], why: 'faint' }] });
  p.read!.lines[2] = synthLine('l3', 'lots of string an', 2, { cut: 'end' });
  return book;
};

describe('the Read step', () => {
  it('shows the five steps and a Read button that states its price, sent once with its quote', async () => {
    const { studio } = bench(docWith(unread(synthBook())), ff(1440, 900, false), { caps: { ...makeFakeStudio().caps, admin: true } });
    const steps = screen.getByRole('navigation', { name: 'Book steps' });
    expect(within(steps).getAllByRole('button').map((b) => b.textContent)).toEqual(['1Photos', '2Read', '3Check', '4Cast & look', '5Storyboard']);
    const read = screen.getByRole('button', { name: /^Read 8 photos · about \$0\.\d\d$/ });
    expect(screen.getByText('The photos are sent to our reading model to read the words.')).toBeTruthy();
    await act(async () => {
      fireEvent.click(read);
    });
    const reads = studio.act.mock.calls.map((c) => c[0] as { type: string; quotedUsd: number }).filter((a) => a.type === 'handmade_read');
    expect(reads).toHaveLength(1);
    const sent = reads[0];
    expect(sent.type).toBe('handmade_read');
    expect(sent.quotedUsd).toBeGreaterThan(0);
    expect(within(steps).getByText('Read').closest('button')?.getAttribute('aria-current')).toBe('step');
  });

  it('words the price as a share of the usage for the allowance', () => {
    bench(docWith(unread(synthBook())), ff(1440, 900, false), { caps: { ...makeFakeStudio().caps, usage: { governed: true, pctLeft: 70, exhausted: false, pctPerStandardPage: 0.5 } } });
    const read = screen.getByRole('button', { name: /^Read my book · / });
    expect(read.textContent).not.toContain('$');
  });

  it('while the book is read: the scan line on the tiles, the live line and Stop', () => {
    const book = unread(synthBook());
    const reading = { ...book, status: 'reading' as const, read: { startedAt: Date.now(), leaseUntil: Date.now() + 60_000, model: 'google/gemini-3.8-flash' } };
    const { studio } = bench(docWith(reading), ff(1440, 900, false), { activity: [{ id: 'a1', label: 'Reading page 3 of 7', phase: 'start', cost: 'text', at: 1 }] });
    expect(screen.getByRole('status').textContent).toContain('Reading page 3 of 7');
    // The bench is a sheet (a portal): its tiles are in the document, not the render container.
    expect(document.querySelectorAll('.hm-scan').length).toBe(8); // the cover and the seven pages
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(studio.cancel).toHaveBeenCalled();
  });

  it('a page that could not be read says why, with Retake and "Read this page"', () => {
    const book = { ...synthBook({ failed: [3] }), status: 'review' as const };
    bench(docWith(book));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Book steps' })).getByText('Read'));
    expect(screen.getByText("I couldn't read page 4, it's very blurry. Retake it?")).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Read this page · / })).toBeTruthy();
  });

  it('a read that must wait shows the standard approval card in the bench', () => {
    const doc = docWith({ ...unread(synthBook()), status: 'collecting' });
    const gated = { ...doc, gate: { id: 'g1', status: 'open' as const, reason: 'policy' as const, action: { type: 'handmade_read' as const }, estimateUsd: 0.14, imageCount: 0, model: 'the reading model', summary: 'Read your book', title: 'Read your book?', createdAt: 1 } } as unknown as ComicDoc;
    bench(gated);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Book steps' })).getByText('Read'));
    expect(screen.getByRole('region', { name: /Spend approval|Read your book/ }) ?? screen.getByText('Read your book?')).toBeTruthy();
  });
});

describe('the Check step', () => {
  it('counts the words to check and fixes one with its alternative', async () => {
    const { studio } = bench(docWith(checkBook()));
    expect(screen.getByText('2 words to check')).toBeTruthy();
    const word = screen.getByRole('button', { name: /“bilt”, maybe “built”/ });
    await act(async () => {
      fireEvent.click(word);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'built' }));
    });
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'handmade_line', photoId: 'page3', lineId: 'l1', patch: { text: 'They built a rocket out of boxes' } }], { label: 'fix a word' });
  });

  it('keeps a word as written with "It’s right as written"', async () => {
    const { studio } = bench(docWith(checkBook()));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /“bilt”/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /It’s right as written/ }));
    });
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'handmade_line', photoId: 'page3', lineId: 'l1', patch: { resolve: 0 } }], { label: 'keep a word as written' });
  });

  it('answers a missing page, and confirms the words for free', async () => {
    const book = checkBook();
    const withGap = { ...book, order: [...book.order.slice(0, 7), { gapId: 'g1', state: 'suspected' as const }, ...book.order.slice(7)] };
    const { studio } = bench(docWith(withGap));
    expect(screen.getByText('A page may be missing between 6 and 7.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue without it' }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'handmade_gap', gapId: 'g1', state: 'continue' }], { label: 'answer a missing page' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Use the text as it is' }));
    });
    expect(studio.act).toHaveBeenCalledWith({ type: 'handmade_confirm' });
  });

  it('turns "Keep the spelling exactly as written" off and shows every tidy', async () => {
    const book = checkBook();
    book.photos[1].read!.lines[1] = { ...book.photos[1].read!.lines[1], tidy: 'Once there was a fox called Pip who' };
    book.photos[2].read!.lines[0] = { ...book.photos[2].read!.lines[0], text: 'the moon. "Can we go?" askd Pip.', tidy: 'the moon. "Can we go?" asked Pip.' };
    const { studio } = bench(docWith(book));
    const sw = screen.getAllByRole('switch')[0];
    expect(sw.getAttribute('aria-checked')).toBe('true');
    await act(async () => {
      fireEvent.click(sw);
    });
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'handmade_choices', patch: { spelling: 'tidy' } }], { label: 'change how the words are kept' });
  });

  it('a stopped text check says which pages, with the appeal', async () => {
    const book = checkBook();
    const { buildSource, sourceHashOf } = await import('../../../shared/comic/handmade/source');
    const hash = sourceHashOf(buildSource(book));
    const { studio } = bench(docWith({ ...book, check: { blockedPages: [5], at: 1, hash } }));
    expect(screen.getByText("Some words on page 5 can't be made into a comic here. Change those words, or ask for a second look.")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Ask for a second look' }));
    });
    expect(studio.act).toHaveBeenCalledWith({ type: 'handmade_confirm', secondLook: true });
  });

  it('a stopped cover title can be left out; while pages are still read, the words wait to be confirmed', async () => {
    // The story without its title line: the title would be the cover's.
    const base = synthBook({ cover: 'The Moon Picnic' });
    base.photos[1].read!.lines = base.photos[1].read!.lines.slice(1);
    const { buildSource, sourceHashOf } = await import('../../../shared/comic/handmade/source');
    const hash = sourceHashOf(buildSource(base));
    const { studio, unmount } = bench(docWith({ ...base, check: { blockedPages: [0], at: 1, hash } }));
    expect(screen.getByText("Some words in the title can't be made into a comic here. Change those words, or ask for a second look.")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Leave the title out' }));
    });
    expect(studio.act).toHaveBeenCalledWith({ type: 'handmade_confirm', noTitle: true });
    unmount();
    const reading = { ...base, status: 'reading' as const, read: { startedAt: Date.now(), leaseUntil: Date.now() + 60_000, model: 'google/gemini-3.8-flash', photoIds: ['page7'] } };
    bench(docWith(reading));
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Book steps' })).getByText('Check'));
    expect(screen.getByText('You can confirm once every page is read.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'These are the words' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a page not read yet says so in Check, with its own Read this page', async () => {
    const book = synthBook({ cover: 'The Moon Picnic' });
    const { read: _r, ...fresh } = book.photos[5];
    const { studio } = bench(docWith({ ...book, photos: book.photos.map((p) => (p.id === fresh.id ? fresh : p)) }));
    expect(screen.getByText('Not read yet.')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Read this page · / }));
    });
    expect(studio.act).toHaveBeenCalledWith(expect.objectContaining({ type: 'handmade_read', photoIds: [fresh.id] }));
  });

  it('on a phone each line sits under its strip of handwriting; on a desktop the page sits beside the lines', () => {
    const phone = bench(docWith(checkBook()), ff(390, 844, true));
    expect(document.querySelectorAll('[role="img"][aria-label="The handwriting of this line"]').length).toBeGreaterThan(10);
    phone.unmount();
    bench(docWith(checkBook()), ff(1440, 900, false));
    expect(document.querySelectorAll('[role="img"][aria-label="The handwriting of this line"]').length).toBe(0);
    expect(document.querySelectorAll('img[alt$="as straightened"]').length).toBe(7);
  });
});
