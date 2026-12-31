// "Open" on a deck: the file of the deck as it stands goes to the reader, and the same file can be made again later.
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const files = vi.hoisted(() => ({ exportDeckPptx: vi.fn(), downloadPlatformFile: vi.fn() }));
const reader = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('../../../../services/platformExport', async (original) => ({ ...(await original<typeof import('../../../../services/platformExport')>()), ...files }));
vi.mock('../../files/turnFiles', async (original) => ({ ...(await original<typeof import('../../files/turnFiles')>()), useOpenMadeFile: () => reader.open }));

import type { DeckDraftArtifact } from '../../../../apiTypes';
import type { DeckStory } from '../../../../packages/platform-core/src/models/deck';
import { deckPath, isDeckPath } from '../../../../services/reader/madeDeck';
import { deckFileAgain } from './deckAgain';
import { forgetDecks, useDeck } from './deckStore';
import { OpenDeck } from './OpenDeck';

const MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const story: DeckStory = { v: 1, title: 'Bikes', size: '16:9', look: 'studio', slides: [{ id: 'a', title: 'Bikes' }] };
const file = { blob: new Blob(['x']), fileName: 'bikes.pptx', mime: MIME, size: 1 };
const press = (): Promise<void> => act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Open in the reader' })));

beforeEach(() => {
  forgetDecks();
  localStorage.clear();
  files.exportDeckPptx.mockReset().mockResolvedValue(file);
  files.downloadPlatformFile.mockReset();
  reader.open.mockReset().mockResolvedValue(true);
});
afterEach(cleanup);

describe('Open on a deck', () => {
  it('hands the reader the file, called by its deck, and saves nothing', async () => {
    render(<OpenDeck story={story} draftId="d/1" />);
    await press();
    expect(reader.open).toHaveBeenCalledWith({ name: 'd-1/bikes.pptx', blob: file.blob, mime: MIME });
    expect(files.downloadPlatformFile).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Open in the reader' })).toBeTruthy();
  });
  it('gives the file itself where no reader answers', async () => {
    reader.open.mockResolvedValue(false);
    render(<OpenDeck story={story} draftId="d1" />);
    await press();
    expect(files.downloadPlatformFile).toHaveBeenCalledWith(file);
  });
  it('can be pressed again after it failed', async () => {
    files.exportDeckPptx.mockRejectedValueOnce(new Error('no'));
    render(<OpenDeck story={story} draftId="d1" />);
    await press();
    expect(reader.open).not.toHaveBeenCalled();
    await press();
    expect(reader.open).toHaveBeenCalledTimes(1);
  });
  it('knows its file whatever the deck is called now', () => {
    expect(isDeckPath(deckPath('d/1', 'trams.pptx'), 'd/1')).toBe(true);
    expect(isDeckPath(deckPath('d1', 'trams.pptx'), 'd')).toBe(false);
  });
});

describe('the file of a deck, made again', () => {
  const data = (over: Partial<DeckDraftArtifact> = {}): DeckDraftArtifact => ({ draftId: 'd1', story, governed: true, ...over });
  it('has what the person changed', async () => {
    expect(await deckFileAgain(data())).toBe(file.blob);
    const { result } = renderHook(() => useDeck('d1', story));
    act(() => result.current.change({ ...story, title: 'Trams' }));
    await deckFileAgain(data());
    expect(JSON.stringify(files.exportDeckPptx.mock.calls[1])).toContain('Trams');
  });
  it('is nothing for a card without slides', async () => {
    expect(await deckFileAgain(data({ story: { ...story, slides: [] } }))).toBeNull();
  });
});
