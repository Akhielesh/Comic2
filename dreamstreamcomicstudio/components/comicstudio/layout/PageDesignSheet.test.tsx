// The Page design sheet (LAY-4; docs/features/page-compositions.md § Page designs): a radiogroup of designs, each card a
// mini-page of the comic's own page 1 in that design; a tap dresses every page at once (one patch, Undo); arrows move
// between the cards without picking; Fine-tune rows change the design (a run on one row coalesces into one Undo); young
// voices get four big cards and no Fine-tune; words drawn into the picture get no Words choices; a handmade book is
// told why there is nothing here. Free and ink only: no price anywhere. Synthetic comics only.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import { makeStudio } from '../board/__fixtures__/sampleDoc';
import type { PatchOptions, StudioController } from '../types';
import { PageDesignPicker } from './PageDesignSheet';
import { designGalleryDoc } from './designGalleryDoc';
import { ORIGINAL_DESIGNS } from '../../../shared/comic/composition/originalDesigns';
import { PAPER_LABEL } from '../../../shared/comic/composition/designs';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-page-designs' } }) }));

afterEach(() => cleanup());

const COMPOSED: StudioCaps = { ...DEFAULT_CAPS, composedPages: true };
const studioFor = (doc: ComicDoc, caps: StudioCaps = COMPOSED) => makeStudio(doc, { caps, patch: vi.fn(async () => undefined) });
const calls = (studio: StudioController) => (studio.patch as ReturnType<typeof vi.fn>).mock.calls as [DocOp[], PatchOptions | undefined][];
const group = () => screen.getByRole('radiogroup', { name: /Page designs|Ways your pages can look/ });
const cards = () => within(group()).getAllByRole('radio');
const card = (id: string) => cards().find((c) => c.getAttribute('data-design') === id)!;

describe('PageDesignPicker', () => {
  it('lists every design as a radio, each a mini-page of page 1, the one on the pages checked', () => {
    render(<PageDesignPicker studio={studioFor(designGalleryDoc({ design: { id: 'story_under' } }))} />);
    expect(cards()).toHaveLength(7);
    expect(cards().filter((c) => c.getAttribute('aria-checked') === 'true').map((c) => c.getAttribute('data-design'))).toEqual(['story_under']);
    expect(card('story_under').getAttribute('aria-label')).toBe('Story text under, cream paper, book type, story text under the art, on the pages now');
    expect(within(card('poster')).getByTestId('design-mini').getAttribute('data-design')).toBe('poster');
    expect(screen.getByTestId('page-design-picker').textContent).not.toMatch(/\$\s?\d|cents?\b/i);
    // Under reduced motion no card or button eases (the popover reveal and the first focus start no transition).
    expect(screen.getByTestId('page-design-picker').className.split(/\s+/)).toContain('motion-reduce:[&_button]:transition-none');
  });

  it('a tap dresses every page at once: one patch with Undo, the lettering in the same change', () => {
    const studio = studioFor(designGalleryDoc());
    render(<PageDesignPicker studio={studio} />);
    fireEvent.click(card('picturebook'));
    expect(calls(studio)).toHaveLength(1);
    const [ops, opts] = calls(studio)[0];
    expect(ops.map((o) => o.op)).toEqual(['page_design', 'letter_style']);
    expect(opts?.label).toBe('Undo page design');
    expect(screen.getByRole('status').textContent).toBe('Every page now wears Picture book.');
  });

  it('tapping the card already on the pages sends nothing', () => {
    const studio = studioFor(designGalleryDoc({ design: { id: 'studio' } }));
    render(<PageDesignPicker studio={studio} />);
    fireEvent.click(card('studio'));
    expect(calls(studio)).toHaveLength(0);
  });

  it('Classic takes the design off', () => {
    const studio = studioFor(designGalleryDoc({ design: { id: 'studio' } }));
    render(<PageDesignPicker studio={studio} />);
    fireEvent.click(card('classic'));
    expect(calls(studio)[0][0]).toEqual([{ op: 'page_design', design: null }]);
  });

  it('arrows, Home and End move between the cards without picking; Enter picks', () => {
    const studio = studioFor(designGalleryDoc({ design: { id: 'studio' } }));
    render(<PageDesignPicker studio={studio} autoFocus />);
    expect(document.activeElement).toBe(card('studio'));
    expect(cards().filter((c) => c.tabIndex === 0)).toEqual([card('studio')]);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(card('classic'));
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(document.activeElement).toBe(card('poster'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(card('studio'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(document.activeElement).toBe(card('studio'));
    expect(calls(studio)).toHaveLength(0);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    fireEvent.click(document.activeElement!);
    expect(calls(studio)[0][0][0]).toEqual({ op: 'page_design', design: null });
  });

  it('Fine-tune: a row changes the design on the pages, coalesced per row', () => {
    const studio = studioFor(designGalleryDoc({ design: { id: 'studio' } }));
    render(<PageDesignPicker studio={studio} />);
    const tweaks = screen.getByTestId('design-tweaks');
    fireEvent.click(within(within(tweaks).getByRole('radiogroup', { name: 'Paper' })).getByRole('radio', { name: /Cream/ }));
    const [ops, opts] = calls(studio)[0];
    expect(ops).toEqual([{ op: 'page_design', design: { id: 'studio', paper: 'cream' } }]);
    expect(opts).toEqual(expect.objectContaining({ label: 'Undo page design', coalesce: 'page-design-paper' }));
    fireEvent.click(within(tweaks).getByRole('switch'));
    expect(calls(studio)[1][0]).toEqual([{ op: 'page_design', design: { id: 'studio', grain: true } }]);
    expect(calls(studio)[1][1]?.coalesce).toBe('page-design-grain');
  });

  it('Fine-tune: a Type change brings the balloon lettering along', () => {
    const studio = studioFor(designGalleryDoc({ design: { id: 'studio' } }));
    render(<PageDesignPicker studio={studio} />);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Type' })).getByRole('radio', { name: 'Book' }));
    expect(calls(studio)[0][0].map((o) => o.op)).toEqual(['page_design', 'letter_style']);
  });

  it('Frames: offered only where pages have editable panels (a page drawn whole keeps the frames in its picture)', () => {
    render(<PageDesignPicker studio={studioFor(designGalleryDoc({ design: { id: 'studio' } }))} />);
    expect(screen.queryByRole('radiogroup', { name: 'Frames' })).toBeNull();
    expect(screen.getByTestId('design-tweaks').textContent).toContain('The frames are drawn into the pictures, so they stay as drawn.');
    cleanup();
    const doc = designGalleryDoc({ design: { id: 'studio' } });
    doc.pages[0] = {
      ...doc.pages[0],
      artMode: 'panels',
      panels: doc.pages[0].panels.map((p, k) => ({ ...p, frame: { box: { x: 0, y: k / 3, w: 1, h: 1 / 3 }, src: { path: `u/proj/f${k}.png`, source: 'generated', at: 1 } } }))
    } as Page;
    render(<PageDesignPicker studio={studioFor(doc)} />);
    expect(screen.getByRole('radiogroup', { name: 'Frames' })).toBeTruthy();
    expect(screen.getByTestId('design-tweaks').textContent).toContain('Pages with editable panels take it; the others keep the frames drawn into them.');
  });

  it('no Fine-tune on Classic', () => {
    render(<PageDesignPicker studio={studioFor(designGalleryDoc())} />);
    expect(screen.queryByTestId('design-tweaks')).toBeNull();
  });

  it('words drawn into the picture: no Words choices, a plain note instead', () => {
    render(<PageDesignPicker studio={studioFor(designGalleryDoc({ design: { id: 'story_under' }, inArt: true }))} />);
    expect(screen.queryByRole('radiogroup', { name: 'Words' })).toBeNull();
    expect(screen.getByTestId('design-tweaks').textContent).toContain('The words are drawn into the pictures, so they stay there.');
    expect(screen.getByTestId('design-tweaks').textContent).not.toContain('The balloons take the lettering');
  });

  it('young voices: four big cards, Picture book first, kind words and no Fine-tune', () => {
    const studio = studioFor(designGalleryDoc({ design: { id: 'studio' } }), { ...COMPOSED, youngCreator: true });
    render(<PageDesignPicker studio={studio} />);
    expect(screen.getByTestId('page-design-picker').getAttribute('data-kids')).toBe('true');
    expect(cards().map((c) => c.getAttribute('data-design'))).toEqual(['picturebook', 'studio', 'classic', 'poster']);
    expect(group().getAttribute('aria-label')).toBe('Ways your pages can look');
    expect(screen.queryByTestId('design-tweaks')).toBeNull();
    fireEvent.click(card('picturebook'));
    expect(screen.getByRole('status').textContent).toBe('Your pages look like Picture book now.');
    expect(screen.getByTestId('page-design-picker').textContent).not.toMatch(/child|kid|years? old/i);
  });

  it('a handmade book is told why there is no design', () => {
    const doc = designGalleryDoc();
    doc.handmade = { status: 'ready' } as unknown as ComicDoc['handmade'];
    render(<PageDesignPicker studio={studioFor(doc)} />);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(document.body.textContent).toContain('A handmade book keeps its own pages');
  });

  it('a failed save says so', async () => {
    const studio = makeStudio(designGalleryDoc(), {
      caps: COMPOSED,
      patch: vi.fn(async (_ops: DocOp[], opts?: PatchOptions) => {
        opts?.onFailed?.(true);
      }) as unknown as StudioController['patch']
    });
    render(<PageDesignPicker studio={studio} />);
    fireEvent.click(card('poster'));
    expect(await screen.findByText("That design didn't save. Try again.")).toBeTruthy();
  });
});

describe('From the Library (LAY-5)', () => {
  const library = () => screen.getByRole('radiogroup', { name: 'From the Library' });
  const books = () => within(library()).getAllByRole('radio');
  const book = (id: string) => books().find((c) => c.getAttribute('data-design') === id)!;

  it('lists the nine Originals, each "As in <title>", in their own group; no price', () => {
    render(<PageDesignPicker studio={studioFor(designGalleryDoc({ design: { id: 'studio' } }))} />);
    expect(books().map((c) => c.getAttribute('data-design'))).toEqual(['orchard', 'fox', 'table-nine', 'harbor', 'margin', 'parrots', 'glass-hills', 'night-atlas', 'hat-shop']);
    const labels = books().map((c) => c.getAttribute('aria-label') ?? '');
    expect(labels.every((t) => /^As in /.test(t))).toBe(true);
    expect(books().every((c) => (c.textContent ?? '').includes('As in '))).toBe(true);
    expect(labels.some((t) => t.startsWith('As in Four Letters and a Hat Shop, '))).toBe(true);
    expect(labels.join(' ')).not.toMatch(/Tide|Bubble/);
    expect(books().filter((c) => c.getAttribute('aria-checked') === 'true')).toHaveLength(0);
    // One tab stop per group: the catalog's card on the pages, and the Library's first.
    expect(books().filter((c) => c.tabIndex === 0)).toEqual([book('orchard')]);
    expect(within(book('harbor')).getByTestId('design-mini').getAttribute('data-design')).toBe('harbor');
    expect(screen.getByTestId('library-designs').textContent).not.toMatch(/\$\s?\d|cents?\b/i);
    expect(screen.queryByTestId('library-layouts-too')).toBeNull();
  });

  it('a tap dresses every page in that Original’s design: one patch with Undo, said in words', () => {
    const studio = studioFor(designGalleryDoc({ design: { id: 'studio' } }));
    render(<PageDesignPicker studio={studio} />);
    fireEvent.click(book('hat-shop'));
    expect(calls(studio)).toHaveLength(1);
    const [ops, opts] = calls(studio)[0];
    expect(ops[0]).toEqual({ op: 'page_design', design: { id: 'hat-shop' } });
    expect(opts?.label).toBe('Undo page design');
    expect(screen.getByRole('status').textContent).toBe('Every page now wears the pages of Four Letters and a Hat Shop.');
  });

  it('arrows stay within the Library row', () => {
    const studio = studioFor(designGalleryDoc({ design: { id: 'studio' } }));
    render(<PageDesignPicker studio={studio} />);
    book('orchard').focus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(book('fox'));
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(document.activeElement).toBe(book('hat-shop'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(book('orchard'));
    expect(calls(studio)).toHaveLength(0);
  });

  it('with an Original’s design on the pages: its card is checked and focused, and "Use its layouts too" sets its family (free, Undo)', () => {
    const studio = studioFor(designGalleryDoc({ design: { id: 'harbor' } }));
    render(<PageDesignPicker studio={studio} autoFocus />);
    expect(document.activeElement).toBe(book('harbor'));
    expect(book('harbor').getAttribute('aria-checked')).toBe('true');
    const too = screen.getByTestId('library-layouts-too');
    expect(too.textContent).toBe('Use its layouts too');
    expect(too.getAttribute('aria-label')).toBe('Use the layouts of The Harbor That Listened too: Cinematic');
    fireEvent.click(too);
    const [ops, opts] = calls(studio)[0];
    expect(ops[0]).toEqual({ op: 'format', patch: { layoutFamily: 'cinematic', layoutVariety: 'steady' } });
    expect(ops.slice(1).every((o) => o.op === 'page_composition')).toBe(true);
    expect(opts?.label).toBe('Undo page family');
    expect(screen.getByRole('status').textContent).toBe('The pages are now laid out Cinematic.');
  });

  it('no layouts offer once the book wears that family already', () => {
    const doc = designGalleryDoc({ design: { id: 'harbor' } });
    doc.format = { ...doc.format, layoutFamily: 'cinematic', layoutVariety: 'steady' };
    render(<PageDesignPicker studio={studioFor(doc)} />);
    expect(screen.queryByTestId('library-layouts-too')).toBeNull();
  });

  it('Fine-tune with an Original’s design on the pages: its own paper is chosen, and its nearest swatch replaces it', () => {
    const studio = studioFor(designGalleryDoc({ design: { id: 'harbor' } }));
    render(<PageDesignPicker studio={studio} />);
    const tweaks = screen.getByTestId('design-tweaks');
    const paper = within(tweaks).getByRole('radiogroup', { name: 'Paper' });
    const own = within(paper).getByRole('radio', { name: 'Its own' });
    expect(own.getAttribute('aria-checked')).toBe('true');
    expect(tweaks.textContent).toContain('a swatch replaces it');
    const nearest = ORIGINAL_DESIGNS.harbor.entry.paper;
    fireEvent.click(within(paper).getByRole('radio', { name: PAPER_LABEL[nearest] }));
    expect(calls(studio)[0][0]).toEqual([{ op: 'page_design', design: { id: 'harbor', paper: nearest } }]);
  });

  it('"Its own" puts the book’s paper back after a swatch', () => {
    const studio = studioFor(designGalleryDoc({ design: { id: 'harbor', paper: 'kraft' } }));
    render(<PageDesignPicker studio={studio} />);
    const paper = within(screen.getByTestId('design-tweaks')).getByRole('radiogroup', { name: 'Paper' });
    expect(within(paper).getByRole('radio', { name: PAPER_LABEL.kraft }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(paper).getByRole('radio', { name: 'Its own' }));
    expect(calls(studio)[0][0]).toEqual([{ op: 'page_design', design: { id: 'harbor' } }]);
  });

  it('a Studio design has no "Its own" paper', () => {
    render(<PageDesignPicker studio={studioFor(designGalleryDoc({ design: { id: 'studio' } }))} />);
    expect(within(screen.getByTestId('design-tweaks')).queryByRole('radio', { name: 'Its own' })).toBeNull();
  });

  it('young voices see all nine too, with kind words', () => {
    const studio = studioFor(designGalleryDoc({ design: { id: 'picturebook' } }), { ...COMPOSED, youngCreator: true });
    render(<PageDesignPicker studio={studio} />);
    expect(books()).toHaveLength(9);
    expect(screen.getByTestId('library-designs').textContent).toContain('Pages like the books in the Library.');
    expect(screen.getByTestId('page-design-picker').textContent).not.toMatch(/child|kid|years? old/i);
  });
});
