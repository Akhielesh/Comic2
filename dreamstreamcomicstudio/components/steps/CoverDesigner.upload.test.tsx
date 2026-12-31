// A picture chosen for the cover that this browser cannot open: the person reads what to do, and nothing is saved.
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AppStep, type ComicState } from '../../types';

const { saveImageMock } = vi.hoisted(() => ({ saveImageMock: vi.fn() }));
vi.mock('../../services/db', async (original) => ({ ...(await original<object>()), saveImage: saveImageMock }));
vi.mock('../../services/imageService', () => ({ generateImage: vi.fn() }));
vi.mock('../../services/geminiService', () => ({ suggestCoverConcepts: vi.fn(async () => []) }));

import { PHOTO_NOT_OPENED } from '../../services/photoPrivacy';
import { CoverDesigner } from './CoverDesigner';

const state = {
  step: AppStep.COVER, maxStepReached: AppStep.COVER, flowVersion: 4, script: 'A door in the attic.', scenes: [], continuitySummary: '', overview: '', comments: [],
  isFeatured: false, coverPrompt: '', styleVariants: [], characters: [], items: [], locations: [], layoutType: 'grid', panels: []
} as unknown as ComicState;

/** The cover designer with `photo` just chosen for it. */
const choose = (photo: File) => {
  const onUpdate = vi.fn();
  const { container } = render(<CoverDesigner state={state} projectId="p1" onUpdate={onUpdate} onConfirm={vi.fn()} />);
  onUpdate.mockClear();
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [photo] } });
  return onUpdate;
};

it('says so in words, and saves nothing', async () => {
  const onUpdate = choose(new File([new Uint8Array([0, 0, 0, 24]), 'ftypheic', 'made-up bytes'], 'attic.heic', { type: 'image/heic' }));
  expect(await screen.findByText(PHOTO_NOT_OPENED)).toBeInTheDocument();
  expect(saveImageMock).not.toHaveBeenCalled();
  expect(onUpdate).not.toHaveBeenCalled();
});

it('a picture that could not be saved says so in our own words, never the server’s', async () => {
  saveImageMock.mockRejectedValueOnce(new Error('new row violates row-level policy'));
  const onUpdate = choose(new File(['GIF89a made-up'], 'attic.gif', { type: 'image/gif' }));
  expect(await screen.findByText('That picture could not be added. Try again.')).toBeInTheDocument();
  expect(screen.queryByText(/row-level/)).toBeNull();
  expect(onUpdate).not.toHaveBeenCalled();
});
