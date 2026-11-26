/**
 * code-recent-ref-thumb-removes: in the classic Reference Builder a click on a reference thumbnail deleted the photo at
 * once (the whole thumbnail was a "Remove reference" button with no visible cue and no undo). The thumbnail is now a
 * preview that enlarges the photo; removing is a separate labelled X whose tooltip says the same words, and a toast's
 * Undo puts the photo back where it was.
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/geminiService', () => ({
  extractWorldDetails: vi.fn(async () => ({ characters: [], items: [], locations: [] })),
  checkConsistency: vi.fn(async () => ({}))
}));
vi.mock('../../services/imageService', () => ({ generateImage: vi.fn() }));
vi.mock('../../services/db', () => ({ getImageUrl: vi.fn(async (id: string) => `data:image/png;base64,${id}`), saveImage: vi.fn(async () => 'img-new') }));
vi.mock('../../services/characterLibrary', () => ({ saveCharacterToLibrary: vi.fn(async () => {}) }));

import { MAX_IMAGE_ATTACHMENTS } from '../../shared/attachmentLimits';
import { ToastHost, dismissToast, resetToastsForTests } from '../ds/Toast';
import { ReferenceBuilder } from './ReferenceBuilder';

type Character = { id: string; name: string; bio: string; description: string; referenceImageIds: string[] };

const maya = (refs: string[]): Character => ({ id: 'c1', name: 'MAYA', bio: 'Pickpocket with a plan', description: 'Lean figure in a dark coat.', referenceImageIds: refs });

const renderBoard = (refs: string[]) => {
  const onDataUpdate = vi.fn();
  const characters = [maya(refs)];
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
  vi.unstubAllGlobals();
  act(() => {
    dismissToast();
    resetToastsForTests();
  });
  vi.clearAllMocks();
});

describe('classic reference thumbnails', () => {
  it('a thumbnail is a preview: clicking it enlarges the photo and removes nothing', async () => {
    const { onDataUpdate } = renderBoard(['ref-a', 'ref-b']);
    const preview = await photos().findByRole('button', { name: 'Enlarge reference 2 for MAYA' });
    await waitFor(() => expect(preview.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,ref-b'));
    fireEvent.click(preview);
    const dialog = screen.getByRole('dialog', { name: 'MAYA · reference 2' });
    expect(within(dialog).getByRole('img', { name: 'MAYA · reference 2' })).toHaveAttribute('src', 'data:image/png;base64,ref-b');
    expect(onDataUpdate).not.toHaveBeenCalled();
    expect(photos().getAllByRole('button', { name: /^Enlarge reference/ })).toHaveLength(2);
    // The preview is a real dialog for the keyboard: focus on Close, Esc closes it, focus goes back to the thumbnail.
    expect(within(dialog).getByRole('button', { name: 'Close' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'MAYA · reference 2' })).toBeNull();
  });

  it('removing is its own labelled X; its tooltip says exactly what its name says', async () => {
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
    const { saved } = renderBoard(['ref-a', 'ref-b', 'ref-c']);
    fireEvent.click(await photos().findByRole('button', { name: 'Remove reference 2 for MAYA' }));
    expect(saved()).toEqual(['ref-a', 'ref-c']);
    expect(await screen.findByText('Reference 2 removed from MAYA')).toBeInTheDocument();
    // The photo that took its place has the focus (the pressed X is gone).
    await waitFor(() => expect(photos().getByRole('button', { name: 'Remove reference 2 for MAYA' })).toHaveFocus());
    expect(photos().getByRole('button', { name: 'Remove reference 2 for MAYA' })).toHaveAttribute('data-ref-remove', 'ref-c');
    // A keyboard user tabs to the toast's Undo and presses it; the toast goes away with the button.
    const undo = screen.getByRole('button', { name: 'Undo' });
    act(() => undo.focus());
    fireEvent.click(undo);
    expect(saved()).toEqual(['ref-a', 'ref-b', 'ref-c']);
    // Undo brings its picture back at once, and focus lands on the restored photo.
    const restored = photos().getByRole('button', { name: 'Enlarge reference 2 for MAYA' });
    expect(restored).toHaveAttribute('data-ref-preview', 'ref-b');
    expect(restored.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,ref-b');
    await waitFor(() => expect(restored).toHaveFocus());
  });

  it('removing the last photo moves focus to the upload control; Undo restores it', async () => {
    const { saved } = renderBoard(['ref-a']);
    fireEvent.click(await photos().findByRole('button', { name: 'Remove reference 1 for MAYA' }));
    expect(saved()).toEqual([]);
    await waitFor(() => expect(screen.getByLabelText('Upload references for MAYA')).toHaveFocus());
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(saved()).toEqual(['ref-a']);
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
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onDataUpdate.mock.calls.length).toBe(calls);
    expect(screen.getByText(`Couldn't bring the photo back: MAYA already has ${MAX_IMAGE_ATTACHMENTS} references. Remove one first.`)).toBeInTheDocument();
  });
});
