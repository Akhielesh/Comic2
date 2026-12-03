// Never lose a draft (G20; docs/features/composer-drafts.md) in the Comic Director's message box: the words and photos
// outlive the box (leaving the comic, a reload), a prefill goes after the words instead of over them, a send that
// answers after the box closed lands in the draft the next box shows, and Edit on a failed message brings its photos.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('../../chat/DictationButton', () => ({ DictationButton: () => null }));
vi.mock('../../../hooks/useDictation', () => ({
  voiceInputSupported: () => false,
  webSpeechSupported: () => false,
  loadDictationSettings: () => ({ engine: 'whisper', model: 'base' })
}));
// jsdom can't decode images: the shared refs pipeline is stubbed to "prepared as is" (its own tests cover it).
vi.mock('../refs/downscale', async (importOriginal) => {
  const real = await importOriginal<typeof import('../refs/downscale')>();
  return {
    ...real,
    prepareImageFile: vi.fn(async (file: File) => ({ blob: file, mimeType: file.type || 'image/jpeg', w: 1200, h: 900, name: file.name, bytes: file.size, sourceBytes: file.size }))
  };
});
vi.mock('../studioApi', async (importOriginal) => ({ ...(await importOriginal<typeof import('../studioApi')>()), deleteInboxRef: vi.fn(async () => undefined) }));

import { StudioComposer } from './StudioComposer';
import { ConversationPane } from './ConversationPane';
import { composeInStudio } from './composerBus';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices } from './testing/fixtures';
import { DraftOwnerContext, __reloadComposerDraftsForTests, COMPOSER_DRAFTS_PREFIX } from '../../../services/composerDrafts';
import { DIRECTOR_NOTES_HEADING, directorSeedOf } from '../../../services/assistantStory';
import { deleteInboxRef } from '../studioApi';
import type { ComicStudioController } from '../useStudio';

const OWNER = 'acct-drafts';
const INBOX = 'u/1/p/proj_1/ref/inbox/cat.webp';
const box = () => screen.getByLabelText('Message the Comic Director') as HTMLTextAreaElement;
const fileInput = () => screen.getByTestId('composer-file-input') as HTMLInputElement;
const owned = (ui: React.ReactElement, owner = OWNER) => <DraftOwnerContext.Provider value={owner}>{ui}</DraftOwnerContext.Provider>;
const type = (value: string) => fireEvent.change(box(), { target: { value } });

beforeEach(() => {
  window.localStorage.clear();
  showDollarPrices();
});
afterEach(() => {
  vi.restoreAllMocks();
  resetUsageStatus();
});

describe('the Director’s box keeps its draft', () => {
  it('words and an uploaded photo come back when the comic opens again', async () => {
    const uploadRef = vi.fn(async () => ({ ref: { path: INBOX } }));
    const studio = makeFakeStudio({ uploadRef: uploadRef as never });
    const first = render(owned(<StudioComposer studio={studio} />));
    type('Make page 2 rain');
    fireEvent.change(fileInput(), { target: { files: [new File(['x'], 'cat.png', { type: 'image/png' })] } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
    first.unmount(); // All comics, Library, a recent comic: the studio goes away

    render(owned(<StudioComposer studio={studio} />));
    expect(box().value).toBe('Make page 2 rain');
    // The chip shows the inbox copy (this box's own preview went with the old box).
    expect(screen.getByAltText('cat.png')).toHaveAttribute('src', `https://cdn.test/${INBOX}`);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(studio.send).toHaveBeenCalledWith('Make page 2 rain', { attachments: [], inboxPaths: [INBOX] });
    await waitFor(() => expect(box().value).toBe(''));
    expect(screen.queryByAltText('cat.png')).not.toBeInTheDocument();
  });

  it('survives a reload: the words by text, the photo by its inbox path (never its bytes)', async () => {
    const doc = makeSampleDoc({ refInbox: [{ path: INBOX, name: 'cat.png', source: 'upload', at: 1 }] });
    const uploadRef = vi.fn(async () => ({ ref: { path: INBOX } }));
    const studio = makeFakeStudio({ doc, uploadRef: uploadRef as never });
    const first = render(owned(<StudioComposer studio={studio} />));
    type('After the API keys page');
    fireEvent.change(fileInput(), { target: { files: [new File(['x'], 'cat.png', { type: 'image/png' })] } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
    first.unmount();
    __reloadComposerDraftsForTests();
    const stored = window.sessionStorage.getItem(COMPOSER_DRAFTS_PREFIX + OWNER) ?? '';
    expect(stored).toContain(INBOX);
    expect(stored).not.toContain('data:');

    render(owned(<StudioComposer studio={studio} />));
    expect(box().value).toBe('After the API keys page');
    expect(screen.getByAltText('cat.png')).toBeInTheDocument();
  });

  it('a photo the inbox no longer has, or one still uploading when the box closed, is named instead of lost silently', async () => {
    const uploadRef = vi.fn(() => new Promise(() => undefined)); // never finishes
    const studio = makeFakeStudio({ uploadRef: uploadRef as never });
    const first = render(owned(<StudioComposer studio={studio} />));
    type('Two photos');
    fireEvent.change(fileInput(), { target: { files: [new File(['x'], 'slow.png', { type: 'image/png' })] } });
    await waitFor(() => expect(uploadRef).toHaveBeenCalled());
    first.unmount();

    render(owned(<StudioComposer studio={studio} />));
    expect(box().value).toBe('Two photos');
    expect(screen.queryByAltText('slow.png')).not.toBeInTheDocument();
    expect(screen.getByText('“slow.png” was still uploading when you left. Add it again.')).toBeInTheDocument();
  });

  it('each comic and each account keeps its own draft', () => {
    const a = makeFakeStudio({ doc: makeSampleDoc() });
    const b = makeFakeStudio({ doc: { ...makeSampleDoc(), id: 'proj_2' } });
    const view = render(owned(<StudioComposer studio={a} />));
    type('For comic one');
    view.rerender(owned(<StudioComposer key="b" studio={b} />));
    expect(box().value).toBe('');
    type('For comic two');
    view.rerender(owned(<StudioComposer key="a" studio={a} />));
    expect(box().value).toBe('For comic one');
    view.rerender(owned(<StudioComposer key="a-other" studio={a} />, 'acct-someone-else'));
    expect(box().value).toBe('');
  });

  it('the phone Ask sheet keeps its own draft beside the docked box', () => {
    const studio = makeFakeStudio();
    const sheet = render(owned(<StudioComposer studio={studio} variant="sheet" />));
    type('Make page 2 moodier');
    sheet.unmount(); // the sheet closed
    const docked = render(owned(<StudioComposer studio={studio} />));
    expect(box().value).toBe('');
    docked.unmount();
    render(owned(<StudioComposer studio={studio} variant="sheet" />));
    expect(box().value).toBe('Make page 2 moodier');
  });

  it('a send refused after the box closed comes back in the next box', async () => {
    let answer: (v: unknown) => void = () => undefined;
    const studio = makeFakeStudio({ send: vi.fn(() => new Promise((r) => (answer = r))) as never });
    const first = render(owned(<StudioComposer studio={studio} />));
    type('Keep this');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(box().value).toBe('');
    first.unmount();
    await act(async () => answer('refused'));
    render(owned(<StudioComposer studio={studio} />));
    expect(box().value).toBe('Keep this');
  });

  it('a seed (the assistant’s notes) goes in once, even when the box comes back to the same draft', () => {
    const studio = makeFakeStudio();
    const seed = { id: 'notes-1', text: 'Notes from my chat with the assistant:\n- a lighthouse', keepUntilSent: true };
    const first = render(owned(<StudioComposer studio={studio} initialIdea={seed} />));
    expect(box().value).toBe(seed.text);
    type('My edit of the notes');
    first.unmount();
    render(owned(<StudioComposer studio={studio} initialIdea={seed} />));
    expect(box().value).toBe('My edit of the notes');
  });

  it('a note the assistant saved after the draft took the earlier ones goes in on its own: no note twice', () => {
    const studio = makeFakeStudio();
    const n1 = { id: 'n1', text: 'A lighthouse on the cliff.', at: 1 };
    const n2 = { id: 'n2', text: 'A storm at dusk.', at: 2 };
    const n3 = { id: 'n3', text: 'The keeper has a cat.', at: 3 };
    const first = render(owned(<StudioComposer studio={studio} initialIdea={directorSeedOf([n1])} />));
    expect(box().value).toBe(`${DIRECTOR_NOTES_HEADING}\n\n${n1.text}`);
    first.unmount(); // left without Send: the note waits, and so does the draft holding it

    const second = render(owned(<StudioComposer studio={studio} initialIdea={directorSeedOf([n1, n2])} />));
    expect(box().value).toBe(`${DIRECTOR_NOTES_HEADING}\n\n${n1.text}\n\n${n2.text}`);
    // Edited by hand (the first note taken out): the next note still never brings it back.
    type(`My own take.\n\n${n2.text}`);
    second.unmount();
    __reloadComposerDraftsForTests();
    render(owned(<StudioComposer studio={studio} initialIdea={directorSeedOf([n1, n2, n3])} />));
    expect(box().value).toBe(`My own take.\n\n${n2.text}\n\n${n3.text}`);
  });

  it('taking out a photo that came back with the draft deletes the inbox copy this box uploaded, a reused one never', async () => {
    vi.mocked(deleteInboxRef).mockClear().mockImplementation(async () => undefined);
    const doc = makeSampleDoc({ refInbox: [{ path: INBOX, name: 'cat.png', source: 'upload', at: 1 }] });
    const uploadRef = vi.fn(async () => ({ ref: { path: INBOX } }));
    const studio = makeFakeStudio({ doc, uploadRef: uploadRef as never });
    const first = render(owned(<StudioComposer studio={studio} />));
    fireEvent.change(fileInput(), { target: { files: [new File(['x'], 'cat.png', { type: 'image/png' })] } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
    first.unmount();
    __reloadComposerDraftsForTests(); // the pipeline that uploaded it is gone, and so is module memory

    const second = render(owned(<StudioComposer studio={studio} />));
    fireEvent.click(screen.getByRole('button', { name: 'Remove cat.png' }));
    expect(deleteInboxRef).toHaveBeenCalledWith(doc.id, INBOX);
    second.unmount();

    // The server's exact duplicate of a photo already in the inbox: someone else's copy, kept.
    vi.mocked(deleteInboxRef).mockClear();
    const reused = makeFakeStudio({ doc, uploadRef: vi.fn(async () => ({ duplicateOf: INBOX })) as never });
    const third = render(owned(<StudioComposer studio={reused} />));
    fireEvent.change(fileInput(), { target: { files: [new File(['y'], 'cat.png', { type: 'image/png' })] } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
    third.unmount();
    render(owned(<StudioComposer studio={reused} />));
    fireEvent.click(screen.getByRole('button', { name: 'Remove cat.png' }));
    expect(deleteInboxRef).not.toHaveBeenCalled();
  });
});

describe('a prefill never replaces the draft', () => {
  it('a card’s prefill goes after what was typed, on a new line', () => {
    render(owned(<StudioComposer studio={makeFakeStudio()} />));
    type('Make the hero taller.');
    act(() => composeInStudio({ text: 'Change page 3: ' }));
    expect(box().value).toBe('Make the hero taller.\n\nChange page 3: ');
    // A second prefill nobody typed into takes the first one's place; the typed words stay.
    act(() => composeInStudio({ text: 'Change the cover: ' }));
    expect(box().value).toBe('Make the hero taller.\n\nChange the cover: ');
    type('Make the hero taller.\n\nChange the cover: night sky');
    act(() => composeInStudio({ text: 'Art style: ' }));
    expect(box().value).toBe('Make the hero taller.\n\nChange the cover: night sky\n\nArt style: ');
  });

  it('words coming back from a refused send always stay', () => {
    render(owned(<StudioComposer studio={makeFakeStudio()} />));
    act(() => composeInStudio({ text: 'Change page 3: ' }));
    act(() => composeInStudio({ text: 'Write page 4 with AI', append: true }));
    expect(box().value).toBe('Change page 3:\n\nWrite page 4 with AI');
    act(() => composeInStudio({ text: 'Change the cover: ' }));
    expect(box().value).toBe('Change page 3:\n\nWrite page 4 with AI\n\nChange the cover: ');
  });
});

describe('Edit on a failed message', () => {
  const failedStudio = (extra: Partial<ComicStudioController> = {}) =>
    makeFakeStudio({
      doc: makeSampleDoc({
        conversation: [{ id: 'm1', role: 'assistant', text: 'Ready when you are.', at: 1 }],
        refInbox: [{ path: INBOX, name: 'cat.png', source: 'upload', at: 1 }]
      }),
      pendingMessage: {
        id: 'pm',
        text: 'Use these for the cast',
        attachments: [
          { name: 'notes.txt', mimeType: 'text/plain', dataUrl: 'data:text/plain;base64,SGVsbG8=' },
          { name: 'inline.jpg', mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,QUJD' }
        ],
        inboxPaths: [INBOX],
        attachmentTargets: [null, { kind: 'style' }],
        at: 1,
        status: 'failed',
        error: 'Out of credit'
      },
      ...extra
    });

  it('restores its words after the draft, and its photos and files, before the bubble goes', () => {
    const studio = failedStudio();
    render(owned(<ConversationPane studio={studio} />));
    type('My own note');
    fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
    expect(box().value).toBe('My own note\n\nUse these for the cast');
    const dock = within(document.querySelector('[data-composer-dock]') as HTMLElement);
    expect(dock.getByAltText('cat.png')).toHaveAttribute('src', `https://cdn.test/${INBOX}`);
    expect(dock.getByAltText('inline.jpg')).toBeInTheDocument();
    expect(dock.getByText('notes.txt')).toBeInTheDocument();
    expect(studio.dismissPendingMessage).toHaveBeenCalled();
    // Sent again, they travel as before: the inline photo and the file inside the message, the inbox photo by path,
    // and the inbox photo is still the style reference.
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(studio.send).toHaveBeenCalledWith('My own note\n\nUse these for the cast', {
      attachments: [
        { name: 'notes.txt', mimeType: 'text/plain', dataUrl: 'data:text/plain;base64,SGVsbG8=' },
        { name: 'inline.jpg', mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,QUJD' }
      ],
      inboxPaths: [INBOX],
      attachmentTargets: [null, { kind: 'style' }]
    });
  });
});
