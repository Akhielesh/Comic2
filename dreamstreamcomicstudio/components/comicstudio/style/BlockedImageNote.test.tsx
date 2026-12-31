// @vitest-environment jsdom
// "Can't use that one" (STY-4; style-from-drawings.md § Reuse and refusals): one plain sentence for each reason (the
// medium, never the maker), the closest looks as pictures that apply with one free tap (use_preset, replacing a look the
// drawings lead), and the one step a photo, a tiny picture or writing offers instead. No price anywhere on it.
// Synthetic data only.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SOURCE_CODES, type ComicDoc, type SourceNoteCard } from '../../../shared/comic/doc';
import { ToastHost, resetToastsForTests } from '../../ds/Toast';
import { makeFakeStudio, makeSampleDoc } from '../conversation/testing/fixtures';
import type { StudioController } from '../types';
import { BlockedImageNote } from './BlockedImageNote';

vi.mock('../newComic', () => ({ requestNewComic: vi.fn() }));
const { requestNewComic } = await import('../newComic');

afterEach(() => {
  cleanup();
  act(() => resetToastsForTests());
});

const LOOKS = ['watercolor-storybook', 'ligne-claire', 'indie-risograph'];
const PHOTO = 'comic:sky:u/owner1/p/sky/refs/beach.webp';

const note = (extra: Partial<SourceNoteCard>): SourceNoteCard => ({ type: 'source_note', id: 'card_note', code: 'other_member', ...extra });

const studioWith = (edit?: (d: ComicDoc) => void) => {
  const doc = makeSampleDoc();
  edit?.(doc);
  return makeFakeStudio({ doc, act: vi.fn(async () => ({ ok: true, gated: false, aborted: false, retryable: false })) as never });
};

describe('BlockedImageNote', () => {
  it.each(SOURCE_CODES)('%s: one sentence, no price, no maker', (code) => {
    const looks = code === 'other_member' || code === 'held_original' || code === 'over_rating' ? LOOKS : undefined;
    const { container } = render(<BlockedImageNote note={note({ code, ...(looks ? { looks } : {}), ...(code === 'over_rating' ? { limit: 'G' } : {}) })} studio={studioWith() as unknown as StudioController} />);
    const el = container.querySelector(`[data-source-note="${code}"]`)!;
    expect(el).not.toBeNull();
    expect(el.textContent).not.toMatch(/\$|¢|%/);
    if (code === 'over_rating') expect(el.textContent).toContain("That one is rated above this comic's G limit.");
    if (looks) expect(within(el as HTMLElement).getAllByRole('button', { name: /^Use the .* look$/ })).toHaveLength(3);
  });

  it('a look applies with one tap, free, and replaces a look the drawings lead', async () => {
    const studio = studioWith((d) => {
      d.style.lead = 'samples';
    });
    render(<BlockedImageNote note={note({ looks: LOOKS })} studio={studio as unknown as StudioController} />);
    fireEvent.click(screen.getAllByRole('button', { name: /^Use the .* look$/ })[0]);
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'use_preset', presetId: 'watercolor-storybook', switchFrom: 'samples' }));
    expect(await screen.findAllByText(/^Your book now uses /)).not.toHaveLength(0);
  });

  it("Snap it closer opens the Style tab; a handmade book opens New comic", () => {
    const studio = studioWith();
    const { unmount } = render(<BlockedImageNote note={note({ code: 'too_small', offer: 'snap' })} studio={studio as unknown as StudioController} />);
    fireEvent.click(screen.getByRole('button', { name: 'Snap it closer' }));
    expect(studio.setTab).toHaveBeenCalledWith('style');
    unmount();
    render(<BlockedImageNote note={note({ code: 'writing', offer: 'handmade' })} studio={studio as unknown as StudioController} />);
    fireEvent.click(screen.getByRole('button', { name: 'Make a comic from a handmade book' }));
    expect(requestNewComic).toHaveBeenCalled();
  });

  it('a photo can go on a character instead: pick who, and it is adopted there', async () => {
    const studio = studioWith();
    const firstCharacter = studio.doc!.cast.find((c) => c.name.trim())!;
    render(<BlockedImageNote note={note({ code: 'photo_as_style', offer: 'likeness', itemId: PHOTO })} studio={studio as unknown as StudioController} />);
    const offer = screen.getByRole('button', { name: 'Use it for a character' });
    expect(offer).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(offer);
    expect(offer).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: firstCharacter.name.trim() }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'library_use', itemId: PHOTO, to: { kind: 'character', id: firstCharacter.id } }));
    expect(await screen.findByText(/· free$/)).toBeInTheDocument();
  });

  it("a held book's note offers the closest published Studio Original: its picture names the trait, one free tap adopts it with Undo", async () => {
    const studio = studioWith();
    const { container } = render(<BlockedImageNote note={note({ code: 'held_original', looks: ['original:harbor'] })} studio={studio as unknown as StudioController} />);
    expect(container.textContent).toContain("That Studio Original isn't out yet.");
    const tile = screen.getByRole('button', { name: 'Use the look of The Harbor That Listened' });
    expect(tile.querySelector('[data-kit-art="harbor"]')).not.toBeNull();
    expect(tile.textContent).toContain('The Harbor That Listened');
    fireEvent.click(tile);
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'library_use', itemId: 'original:harbor' }));
    expect(await screen.findByText('Added the look of The Harbor That Listened · free')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Undo/ })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\$|¢/);
  });

  it('a look already there says so and adds nothing', async () => {
    const studio = studioWith((d) => {
      d.style.refs = [{ path: 'u/o/p/x/ref/k.webp', role: 'inspiration', addedBy: 'library', provenance: { kind: 'original', key: 'fox', title: 'The Fox Who Borrowed Tomorrow', item: 'original:fox' } } as never];
    });
    render(
      <>
        <BlockedImageNote note={note({ code: 'other_member', looks: ['original:fox'] })} studio={studio as unknown as StudioController} />
        <ToastHost />
      </>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use the look of The Fox Who Borrowed Tomorrow' }));
    expect(await screen.findByText('The look of The Fox Who Borrowed Tomorrow is already there.')).toBeInTheDocument();
    expect(studio.act).not.toHaveBeenCalled();
  });
});
