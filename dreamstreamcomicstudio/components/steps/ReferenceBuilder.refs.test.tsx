/**
 * code-recent-ref-thumb-removes: in the classic Reference Builder a click on a reference thumbnail deleted the photo at
 * once (the whole thumbnail was a "Remove reference" button with no visible cue and no undo). The thumbnail is now a
 * preview that enlarges the photo; removing is a separate labelled X whose tooltip says the same words, and Undo (the
 * card's own, under its photos, and the toast's) puts the photo back where it was. Focus follows each change, and the
 * focus this board moves in code opens a tooltip only for the keyboard (never after a tap or a click).
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

vi.mock('../../services/geminiService', () => ({
  extractWorldDetails: vi.fn(async () => ({ characters: [], items: [], locations: [] })),
  checkConsistency: vi.fn(async () => ({}))
}));
vi.mock('../../services/imageService', () => ({ generateImage: vi.fn() }));
vi.mock('../../services/db', () => ({ getImageUrl: vi.fn(async (id: string) => `data:image/png;base64,${id}`), saveImage: vi.fn(async () => 'img-new') }));
vi.mock('../../services/characterLibrary', () => ({ saveCharacterToLibrary: vi.fn(async () => {}) }));

import { getImageUrl } from '../../services/db';
import { MAX_IMAGE_ATTACHMENTS } from '../../shared/attachmentLimits';
import { ToastHost, dismissToast, resetToastsForTests } from '../ds/Toast';
import { ReferenceBuilder } from './ReferenceBuilder';

type Character = { id: string; name: string; bio: string; description: string; referenceImageIds: string[] };

const maya = (refs: string[], name = 'MAYA'): Character => ({ id: 'c1', name, bio: 'Pickpocket with a plan', description: 'Lean figure in a dark coat.', referenceImageIds: refs });

const renderBoard = (refs: string[], name?: string) => {
  const onDataUpdate = vi.fn();
  const characters = [maya(refs, name)];
  const utils = render(
    <>
      <ReferenceBuilder
        scenes={[{ id: 1, rawText: 'MAYA crosses the market.', synopsis: 'Maya crosses.', characters: ['MAYA'], setting: 'Market' }]}
        script={'MAYA crosses the market.'}
        currentStyle={'comic style'}
        projectId={'project-1'}
        initialCharacters={characters}
        initialItems={[]}
        initialLocations={[]}
        agentSettings={{ confirmPolicy: 'big_spends', outputTargets: ['comic'], autoPageCount: true }}
        onDataUpdate={onDataUpdate}
        onConfirm={() => {}}
      />
      <ToastHost />
    </>
  );
  /** The reference ids the board last saved. */
  const saved = () => (onDataUpdate.mock.calls.at(-1)?.[0].characters[0].referenceImageIds ?? null) as string[] | null;
  return { ...utils, onDataUpdate, saved };
};

const photos = () => within(screen.getByRole('list', { name: 'Reference photos for MAYA' }));
const card = () => within(document.getElementById('card-c1') as HTMLElement);
/** The toast's Undo (the card has one of its own too). */
const toastUndo = () => within(document.querySelector('[data-slot="toast"]') as HTMLElement).getByRole('button', { name: 'Undo' });

let matchesSpy: MockInstance | undefined;
/**
 * What `:focus-visible` says for the focused control: true after the keyboard, false after a tap or a click (the
 * browser's own heuristic; jsdom only guesses at it, so each test that cares says which person it is).
 */
const focusVisible = (visible: boolean) => {
  const matches = Element.prototype.matches;
  matchesSpy?.mockRestore();
  matchesSpy = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
    return selector === ':focus-visible' ? visible && this === document.activeElement : matches.call(this, selector);
  });
};

beforeEach(() => {
  // jsdom has no layout: the tooltip (Radix) measures its trigger, and a focused trigger opens it.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  matchesSpy?.mockRestore();
  matchesSpy = undefined;
  vi.unstubAllGlobals();
  act(() => {
    dismissToast();
    resetToastsForTests();
  });
  vi.clearAllMocks();
});

describe('classic reference thumbnails', () => {
  it('a thumbnail is a preview: clicking it enlarges the photo and removes nothing', async () => {
    focusVisible(true);
    const { onDataUpdate } = renderBoard(['ref-a', 'ref-b']);
    const preview = await photos().findByRole('button', { name: 'Enlarge reference 2 for MAYA' });
    await waitFor(() => expect(preview.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,ref-b'));
    // A keyboard user is on the thumbnail and presses it.
    act(() => preview.focus());
    fireEvent.click(preview);
    const dialog = screen.getByRole('dialog', { name: 'MAYA · reference 2' });
    expect(within(dialog).getByRole('img', { name: 'MAYA · reference 2' })).toHaveAttribute('src', 'data:image/png;base64,ref-b');
    expect(onDataUpdate).not.toHaveBeenCalled();
    expect(photos().getAllByRole('button', { name: /^Enlarge reference/ })).toHaveLength(2);
    // The preview is a real dialog for the keyboard: focus on Close, Tab and Shift+Tab stay on its two controls, Esc
    // closes it and focus goes back to the thumbnail.
    const close = within(dialog).getByRole('button', { name: 'Close' });
    const download = within(dialog).getByRole('link', { name: 'Download' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: 'Tab' });
    expect(download).toHaveFocus();
    fireEvent.keyDown(download, { key: 'Tab', shiftKey: true });
    expect(close).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'MAYA · reference 2' })).toBeNull();
    expect(preview).toHaveFocus();
  });

  it('closing the preview after a click puts focus back on the thumbnail without popping its tooltip', async () => {
    focusVisible(false);
    renderBoard(['ref-a', 'ref-b']);
    const preview = await photos().findByRole('button', { name: 'Enlarge reference 2 for MAYA' });
    await waitFor(() => expect(preview.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,ref-b'));
    act(() => preview.focus());
    fireEvent.click(preview);
    // A click on the scrim closes it.
    fireEvent.click(screen.getByRole('dialog', { name: 'MAYA · reference 2' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(preview).toHaveFocus();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('removing is its own labelled X; its tooltip says exactly what its name says', async () => {
    focusVisible(true);
    renderBoard(['ref-a', 'ref-b']);
    const remove = await photos().findByRole('button', { name: 'Remove reference 1 for MAYA' });
    // No native title doubling the tooltip; the X is left out of the card's PNG / PDF export.
    expect(remove).not.toHaveAttribute('title');
    expect(remove).toHaveAttribute('data-export-ignore', 'true');
    // A 44 px target on a coarse pointer (ds IconButton).
    expect(remove.className).toMatch(/coarse:min-h-\[var\(--ds-density-touch\)\]/);
    expect(remove.className).toMatch(/coarse:min-w-\[var\(--ds-density-touch\)\]/);
    act(() => remove.focus());
    const tip = await screen.findByRole('tooltip');
    expect(tip).toHaveTextContent('Remove reference 1 for MAYA');
    const preview = photos().getByRole('button', { name: 'Enlarge reference 1 for MAYA' });
    expect(preview.className).toMatch(/coarse:min-h-\[var\(--ds-density-touch\)\]/);
  });

  it('X removes the photo, says so in a toast, and Undo puts it back at the same place', async () => {
    focusVisible(true);
    const { saved } = renderBoard(['ref-a', 'ref-b', 'ref-c']);
    fireEvent.click(await photos().findByRole('button', { name: 'Remove reference 2 for MAYA' }));
    expect(saved()).toEqual(['ref-a', 'ref-c']);
    expect(await screen.findByText('Reference 2 removed from MAYA')).toBeInTheDocument();
    // The photo that took its place has the focus (the pressed X is gone), and for the keyboard its tooltip says so.
    await waitFor(() => expect(photos().getByRole('button', { name: 'Remove reference 2 for MAYA' })).toHaveFocus());
    expect(photos().getByRole('button', { name: 'Remove reference 2 for MAYA' })).toHaveAttribute('data-ref-remove', 'ref-c');
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Remove reference 2 for MAYA');
    // A keyboard user tabs to the toast's Undo and presses it; the toast goes away with the button.
    const undo = toastUndo();
    act(() => undo.focus());
    fireEvent.click(undo);
    expect(saved()).toEqual(['ref-a', 'ref-b', 'ref-c']);
    // Undo brings its picture back at once, and focus lands on the restored photo. The card's own Undo is done too.
    const restored = photos().getByRole('button', { name: 'Enlarge reference 2 for MAYA' });
    expect(restored).toHaveAttribute('data-ref-preview', 'ref-b');
    expect(restored.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,ref-b');
    await waitFor(() => expect(restored).toHaveFocus());
    expect(card().queryByText('Reference 2 removed.')).toBeNull();
  });

  it('a tap or a click on X moves focus quietly: no tooltip pops up on the photo that slid under the finger', async () => {
    focusVisible(false);
    renderBoard(['ref-a', 'ref-b', 'ref-c']);
    fireEvent.click(await photos().findByRole('button', { name: 'Remove reference 2 for MAYA' }), { detail: 1 });
    const next = photos().getByRole('button', { name: 'Remove reference 2 for MAYA' });
    await waitFor(() => expect(next).toHaveFocus());
    expect(screen.queryByRole('tooltip')).toBeNull();
    // Undo from the toast: the restored thumbnail takes the focus, quietly as well.
    fireEvent.click(toastUndo(), { detail: 1 });
    const restored = photos().getByRole('button', { name: 'Enlarge reference 2 for MAYA' });
    await waitFor(() => expect(restored).toHaveFocus());
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('the card keeps its own Undo beside the photos, in the tab order, whatever happens to the toast', async () => {
    focusVisible(true);
    const { saved } = renderBoard(['ref-a', 'ref-b', 'ref-c']);
    fireEvent.click(await photos().findByRole('button', { name: 'Remove reference 2 for MAYA' }));
    expect(saved()).toEqual(['ref-a', 'ref-c']);
    // The toast's time runs out (or another card's toast takes the one slot).
    act(() => {
      dismissToast();
    });
    await waitFor(() => expect(screen.queryByText('Reference 2 removed from MAYA')).toBeNull());
    expect(card().getByText('Reference 2 removed.')).toBeInTheDocument();
    // It comes right after the card's photos and upload control, so a keyboard user reaches it in a Tab or two.
    const undo = card().getByRole('button', { name: 'Undo' });
    const upload = screen.getByLabelText('Upload references for MAYA');
    expect(upload.compareDocumentPosition(undo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // It stays out of the card's PNG / PDF.
    expect(undo.closest('[data-export-ignore="true"]')).not.toBeNull();
    act(() => undo.focus());
    fireEvent.click(undo);
    expect(saved()).toEqual(['ref-a', 'ref-b', 'ref-c']);
    const restored = photos().getByRole('button', { name: 'Enlarge reference 2 for MAYA' });
    await waitFor(() => expect(restored).toHaveFocus());
    expect(card().queryByText('Reference 2 removed.')).toBeNull();
    expect(card().queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it("the card's Undo also dismisses the toast for the same removal", async () => {
    const { saved } = renderBoard(['ref-a', 'ref-b']);
    fireEvent.click(await photos().findByRole('button', { name: 'Remove reference 1 for MAYA' }));
    expect(await screen.findByText('Reference 1 removed from MAYA')).toBeInTheDocument();
    fireEvent.click(card().getByRole('button', { name: 'Undo' }));
    expect(saved()).toEqual(['ref-a', 'ref-b']);
    await waitFor(() => expect(screen.queryByText('Reference 1 removed from MAYA')).toBeNull());
  });

  it('removing the last photo moves focus to the upload control; Undo restores it', async () => {
    const { saved } = renderBoard(['ref-a']);
    fireEvent.click(await photos().findByRole('button', { name: 'Remove reference 1 for MAYA' }));
    expect(saved()).toEqual([]);
    await waitFor(() => expect(screen.getByLabelText('Upload references for MAYA')).toHaveFocus());
    await screen.findByText('Reference 1 removed from MAYA');
    fireEvent.click(toastUndo());
    expect(saved()).toEqual(['ref-a']);
  });

  describe('a photo that cannot be shown says so instead of offering to enlarge it', () => {
    const signed = vi.mocked(getImageUrl).getMockImplementation()!;
    afterEach(() => {
      vi.mocked(getImageUrl).mockImplementation(signed);
    });

    it('no link came back (a private path, a session that did not resolve): "could not be loaded", and pressing it opens nothing', async () => {
      focusVisible(true);
      vi.mocked(getImageUrl).mockImplementation(async (id: string) => (id === 'ref-gone' ? undefined : `data:image/png;base64,${id}`));
      const { onDataUpdate, saved } = renderBoard(['ref-a', 'ref-gone']);
      const gone = await photos().findByRole('button', { name: 'Reference 2 for MAYA could not be loaded' });
      expect(gone).toHaveAttribute('aria-disabled', 'true');
      expect(gone.querySelector('img')).toBeNull();
      expect(photos().queryByRole('button', { name: 'Enlarge reference 2 for MAYA' })).toBeNull();
      // Its tooltip says the same words as its name.
      act(() => gone.focus());
      expect(await screen.findByRole('tooltip')).toHaveTextContent('Reference 2 for MAYA could not be loaded');
      fireEvent.click(gone);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(onDataUpdate).not.toHaveBeenCalled();
      // The photo that did load is still a preview, and the X still removes the one that did not.
      expect(photos().getByRole('button', { name: 'Enlarge reference 1 for MAYA' })).toBeInTheDocument();
      fireEvent.click(photos().getByRole('button', { name: 'Remove reference 2 for MAYA' }));
      expect(saved()).toEqual(['ref-a']);
    });

    it('while its link is still on the way it says "Loading", then becomes the preview', async () => {
      let resolve!: (url: string) => void;
      vi.mocked(getImageUrl).mockImplementation((id: string) =>
        id === 'ref-slow' ? new Promise<string>((done) => { resolve = done; }) : Promise.resolve(`data:image/png;base64,${id}`)
      );
      renderBoard(['ref-slow']);
      const loading = await photos().findByRole('button', { name: 'Loading reference 1 for MAYA' });
      expect(loading).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(loading);
      expect(screen.queryByRole('dialog')).toBeNull();
      await act(async () => resolve('data:image/png;base64,ref-slow'));
      const ready = await photos().findByRole('button', { name: 'Enlarge reference 1 for MAYA' });
      expect(ready).not.toHaveAttribute('aria-disabled');
      expect(ready.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,ref-slow');
    });

    it('a link whose picture fails to load drops to "could not be loaded" instead of opening a broken preview', async () => {
      renderBoard(['ref-a', 'ref-b']);
      const preview = await photos().findByRole('button', { name: 'Enlarge reference 1 for MAYA' });
      await waitFor(() => expect(preview.querySelector('img')).not.toBeNull());
      fireEvent.error(preview.querySelector('img')!);
      const broken = photos().getByRole('button', { name: 'Reference 1 for MAYA could not be loaded' });
      expect(broken.querySelector('img')).toBeNull();
      fireEvent.click(broken);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(photos().getByRole('button', { name: 'Enlarge reference 2 for MAYA' })).toBeInTheDocument();
    });
  });

  it('a card without a name says "this character" on every control, the upload one included', async () => {
    renderBoard(['ref-a'], '');
    const list = await screen.findByRole('list', { name: 'Reference photos for this character' });
    expect(within(list).getByRole('button', { name: 'Enlarge reference 1 for this character' })).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: 'Remove reference 1 for this character' })).toBeInTheDocument();
    expect(within(list).getByLabelText('Upload references for this character')).toBeInTheDocument();
  });

  it('Undo never overfills a card that filled up meanwhile, and says why', async () => {
    const full = Array.from({ length: MAX_IMAGE_ATTACHMENTS }, (_, i) => `ref-${i}`);
    const { saved, rerender, onDataUpdate } = renderBoard(full);
    fireEvent.click(await photos().findByRole('button', { name: 'Remove reference 1 for MAYA' }));
    expect(saved()).toHaveLength(MAX_IMAGE_ATTACHMENTS - 1);
    // Another photo lands before Undo (the parent hands the card back full).
    rerender(
      <>
        <ReferenceBuilder
          scenes={[{ id: 1, rawText: 'MAYA crosses the market.', synopsis: 'Maya crosses.', characters: ['MAYA'], setting: 'Market' }]}
          script={'MAYA crosses the market.'}
          currentStyle={'comic style'}
          projectId={'project-1'}
          initialCharacters={[maya([...full.slice(1), 'ref-new'])]}
          initialItems={[]}
          initialLocations={[]}
          agentSettings={{ confirmPolicy: 'big_spends', outputTargets: ['comic'], autoPageCount: true }}
          onDataUpdate={onDataUpdate}
          onConfirm={() => {}}
        />
        <ToastHost />
      </>
    );
    const calls = onDataUpdate.mock.calls.length;
    fireEvent.click(toastUndo());
    expect(onDataUpdate.mock.calls.length).toBe(calls);
    // It says why, and promises nothing it cannot keep: this removal's Undo is done, on the card as well.
    const why = `Couldn't bring the photo back: MAYA already has ${MAX_IMAGE_ATTACHMENTS} references.`;
    expect(screen.getByText(why)).toHaveAttribute('role', 'status');
    expect(card().queryByRole('button', { name: 'Undo' })).toBeNull();
    // The line describes the card until the card changes: the next removal clears it.
    fireEvent.click(photos().getByRole('button', { name: 'Remove reference 1 for MAYA' }));
    expect(screen.queryByText(why)).toBeNull();
    expect(card().getByText('Reference 1 removed.')).toBeInTheDocument();
  });
});
