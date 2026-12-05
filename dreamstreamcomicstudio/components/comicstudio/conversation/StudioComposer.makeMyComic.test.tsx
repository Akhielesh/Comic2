// KID-4 (docs/features/simple-creation.md § Make my comic): New comic's Make my comic opens the comic and its first
// message goes out on its own, once: the idea, the drawings New comic uploaded, and the Simple start mark. No second
// Send. A long story goes as the comic's script file. A refused send puts the words and the drawings back in the box;
// drawings that could not come along are said once.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

vi.mock('../../chat/DictationButton', () => ({
  DictationButton: () => (
    <button type="button" data-testid="mic">
      mock-mic
    </button>
  )
}));
vi.mock('../../../hooks/useDictation', () => ({
  voiceInputSupported: () => true,
  webSpeechSupported: () => true,
  loadDictationSettings: () => ({ engine: 'webspeech', model: 'base' })
}));
vi.mock('../studioApi', async (importOriginal) => ({ ...(await importOriginal<typeof import('../studioApi')>()), deleteInboxRef: vi.fn(async () => undefined) }));

import { MAX_MESSAGE_CHARS, StudioComposer, type ComposerSeed } from './StudioComposer';
import { makeFakeStudio, resetUsageStatus, showDollarPrices } from './testing/fixtures';

const textarea = () => screen.getByLabelText('Message the Comic Director') as HTMLTextAreaElement;

beforeEach(() => {
  window.localStorage.clear();
  showDollarPrices();
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
});

const SEED: ComposerSeed = {
  id: 'proj_new',
  text: 'A dragon who is scared of the dark',
  send: { start: 'simple', inboxPaths: ['u/x/inbox/d1.webp', 'u/x/inbox/d2.webp'] }
};

describe('Make my comic: the first message sends itself', () => {
  it('sends once the comic is open, with the drawings and the Simple start mark, and never twice', async () => {
    const studio = makeFakeStudio();
    const consumed = vi.fn();
    const { rerender } = render(<StudioComposer studio={{ ...studio, doc: null }} initialIdea={SEED} onInitialIdeaConsumed={consumed} />);
    expect(studio.send).not.toHaveBeenCalled();
    rerender(<StudioComposer studio={studio} initialIdea={SEED} onInitialIdeaConsumed={consumed} />);
    await waitFor(() =>
      expect(studio.send).toHaveBeenCalledExactlyOnceWith('A dragon who is scared of the dark', {
        start: 'simple',
        inboxPaths: ['u/x/inbox/d1.webp', 'u/x/inbox/d2.webp']
      })
    );
    expect(consumed).toHaveBeenCalledExactlyOnceWith('proj_new');
    // The box stays empty (the words went), and a later render with the same seed sends nothing more.
    expect(textarea()).toHaveValue('');
    rerender(<StudioComposer studio={studio} initialIdea={{ ...SEED }} onInitialIdeaConsumed={consumed} />);
    expect(studio.send).toHaveBeenCalledTimes(1);
  });

  it('a refused send puts the words back in the box to send by hand', async () => {
    const studio = makeFakeStudio();
    studio.send.mockResolvedValueOnce('refused');
    render(<StudioComposer studio={studio} initialIdea={{ id: 'proj_r', text: 'A brave little boat', send: { start: 'simple' } }} />);
    await waitFor(() => expect(textarea()).toHaveValue('A brave little boat'));
    expect(studio.send).toHaveBeenCalledWith('A brave little boat', { start: 'simple' });
  });

  it('a refused send keeps the drawings too: they come back as the box’s photos, beside the words', async () => {
    const studio = makeFakeStudio();
    studio.send.mockResolvedValueOnce('refused');
    render(<StudioComposer studio={studio} initialIdea={SEED} />);
    await waitFor(() => expect(textarea()).toHaveValue('A dragon who is scared of the dark'));
    expect(screen.getAllByRole('button', { name: /^Remove Photo [12]$/ })).toHaveLength(2);
    expect(textarea()).toHaveAttribute('placeholder', 'Your story is ready. Send it to the Director.');
  });

  it('a story longer than one message goes as the comic’s script file, as Send sends it (never refused for its length)', async () => {
    const studio = makeFakeStudio();
    const story = `Once upon a time. ${'The kite flew higher and higher. '.repeat(Math.ceil(MAX_MESSAGE_CHARS / 30))}`;
    expect(story.length).toBeGreaterThan(MAX_MESSAGE_CHARS);
    render(<StudioComposer studio={studio} initialIdea={{ id: 'proj_long', text: story, send: { start: 'simple', inboxPaths: ['u/x/inbox/d1.webp'] } }} />);
    await waitFor(() => expect(studio.send).toHaveBeenCalledTimes(1));
    const [text, opts] = studio.send.mock.calls[0] as [string, { start?: string; inboxPaths?: string[]; attachments?: Array<{ name: string; mimeType: string; dataUrl: string }> }];
    expect(text).toBe('');
    expect(opts).toMatchObject({ start: 'simple', inboxPaths: ['u/x/inbox/d1.webp'] });
    expect(opts.attachments).toEqual([expect.objectContaining({ name: 'pasted-script.txt', mimeType: 'text/plain' })]);
    expect(opts.attachments?.[0]?.dataUrl.startsWith('data:text/plain;base64,')).toBe(true);
  });

  it('drawings that could not come along are said once', async () => {
    const studio = makeFakeStudio();
    render(<StudioComposer studio={studio} initialIdea={{ id: 'proj_d', text: 'Bo flies a kite', send: { start: 'simple', inboxPaths: ['u/x/inbox/d1.webp'], dropped: 2 } }} />);
    expect(await screen.findByText('2 drawings couldn’t come along. Add them again with +.')).toBeInTheDocument();
  });

  it('a plain seed (Work step by step) still only prefills and waits for Send', () => {
    const studio = makeFakeStudio();
    render(<StudioComposer studio={studio} initialIdea={{ id: 'proj_p', text: 'A heist on the rooftops' }} />);
    expect(textarea()).toHaveValue('A heist on the rooftops');
    expect(studio.send).not.toHaveBeenCalled();
  });
});
