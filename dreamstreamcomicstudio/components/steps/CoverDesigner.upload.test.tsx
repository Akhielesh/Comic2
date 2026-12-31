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

it('says so in words, and saves nothing', async () => {
  const state = {
    step: AppStep.COVER, maxStepReached: AppStep.COVER, flowVersion: 4, script: 'A door in the attic.', scenes: [], continuitySummary: '', overview: '', comments: [],
    isFeatured: false, coverPrompt: '', styleVariants: [], characters: [], items: [], locations: [], layoutType: 'grid', panels: []
  } as unknown as ComicState;
  const onUpdate = vi.fn();
  const { container } = render(<CoverDesigner state={state} projectId="p1" onUpdate={onUpdate} onConfirm={vi.fn()} />);
  onUpdate.mockClear();
  const photo = new File([new Uint8Array([0, 0, 0, 24]), 'ftypheic', 'made-up bytes'], 'attic.heic', { type: 'image/heic' });
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [photo] } });
  expect(await screen.findByText(PHOTO_NOT_OPENED)).toBeInTheDocument();
  expect(saveImageMock).not.toHaveBeenCalled();
  expect(onUpdate).not.toHaveBeenCalled();
});
