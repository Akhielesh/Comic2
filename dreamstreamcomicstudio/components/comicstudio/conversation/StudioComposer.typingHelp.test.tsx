// Typing help in the studio's box (KID-5, docs/features/voice-dictation.md § Typing help): after a 900 ms pause the
// finished words are fixed on the device, "Fixed 2 words · Undo" sits right under the box (before the toolbar in Tab
// order), the count goes with the message as hint.fixed, and the comic's own cast, a comic not in English, an IME
// composition and "Fix my typing" turned off are all left alone. At 320 px (a phone) and 1024 px, in RTL too. The young
// and simple voices get the large mic. A tiny synthetic word list; synthetic sentences.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const mic = vi.hoisted(() => ({ sizes: [] as Array<string | undefined> }));
vi.mock('../../chat/DictationButton', () => ({
  DictationButton: (p: { size?: string }) => {
    mic.sizes.push(p.size);
    return (
      <button type="button" data-testid="mic" data-size={p.size}>
        mock-mic
      </button>
    );
  }
}));
vi.mock('../../../hooks/useDictation', () => ({
  voiceInputSupported: () => true,
  webSpeechSupported: () => true,
  loadDictationSettings: () => ({ engine: 'webspeech', model: 'base' })
}));
vi.mock('../studioApi', async (importOriginal) => ({ ...(await importOriginal<typeof import('../studioApi')>()), deleteInboxRef: vi.fn(async () => undefined) }));
const auth = vi.hoisted(() => ({ user: null as { id: string } | null }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: auth.user }) }));

import type { StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../shared/comic/doc';
import { setComicVoicePrefs } from '../../../services/comicVoicePrefs';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { __resetLexiconForTests, parseLexicon } from '../typing/lexicon';
import { TYPING_IDLE_MS } from '../typing/useTypingHelp';
import type { ComicStudioController } from '../useStudio';
import { StudioComposer } from './StudioComposer';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices } from './testing/fixtures';

const WORDS = 'a and big castle dragon flew friend i it my over park the to was went with dog cat sun moon';
const LEX = parseLexicon(`#SCOWL test list\n@10\n${WORDS.split(' ').map((w) => `0${w}`).join('\n')}\n`);
const PHONE_320 = formFactorFor({ w: 320, h: 568, coarse: true });
const WIDE_1024 = formFactorFor({ w: 1024, h: 768, coarse: false });

const box = () => screen.getByLabelText('Message the Comic Director') as HTMLTextAreaElement;
const type = (text: string, init: Record<string, unknown> = {}) => fireEvent.input(box(), { target: { value: text }, ...init });
const pause = (ms = TYPING_IDLE_MS) => act(() => void vi.advanceTimersByTime(ms));

const renderAt = (ff: ReturnType<typeof formFactorFor>, studio: ComicStudioController, dir: 'ltr' | 'rtl' = 'ltr') =>
  render(
    <div dir={dir}>
      <FormFactorProvider value={ff}>
        <StudioComposer studio={studio} />
      </FormFactorProvider>
    </div>
  );

beforeEach(() => {
  window.localStorage.clear();
  showDollarPrices();
  vi.useFakeTimers();
  __resetLexiconForTests(LEX);
  auth.user = null;
  mic.sizes.length = 0;
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
  vi.useRealTimers();
  __resetLexiconForTests();
});

describe('StudioComposer — typing help', () => {
  for (const [label, ff] of [
    ['320 px phone', PHONE_320],
    ['1024 px', WIDE_1024]
  ] as const) {
    for (const dir of ['ltr', 'rtl'] as const) {
      it(`${label}, ${dir}: fixes after the pause, the row sits under the box before the toolbar, and the count goes with the send`, async () => {
        const studio = makeFakeStudio();
        renderAt(ff, studio, dir);
        type('a dragun flew over teh castle ');
        pause(TYPING_IDLE_MS - 1);
        expect(box().value).toBe('a dragun flew over teh castle ');
        pause(1);
        expect(box().value).toBe('a dragon flew over the castle ');
        const fixed = screen.getByRole('button', { name: 'Fixed 2 words' });
        const undo = screen.getByRole('button', { name: /^Undo/ });
        const row = fixed.closest('[data-typing-help-row]') as HTMLElement;
        // Under the box, before the toolbar (Tab goes box → Fixed 2 words → Undo → the tools).
        const toolbar = document.querySelector('[data-composer-toolbar]') as HTMLElement;
        expect(box().compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(row.compareDocumentPosition(toolbar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(fixed.compareDocumentPosition(undo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        // No motion, ink on paper; the arrow in the list turns round in RTL.
        expect(row.className).not.toMatch(/animate-|slide-in|ds-rise-in/);
        fireEvent.click(fixed);
        expect(document.querySelector('[data-typing-help-list] svg')?.getAttribute('class')).toContain('rtl:rotate-180');
        fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
        // Send: the words as fixed, and how many were fixed.
        fireEvent.click(screen.getByRole('button', { name: 'Send' }));
        await act(async () => undefined);
        expect(studio.send).toHaveBeenCalledWith('a dragon flew over the castle', { attachments: [], fixed: 2 });
        expect(screen.queryByRole('button', { name: /^Fixed/ })).toBeNull();
      });
    }

    it(`${label}: an IME composition is never fixed and sets no timer`, () => {
      renderAt(ff, makeFakeStudio(), 'rtl');
      fireEvent.compositionStart(box());
      type('a dragun ', { isComposing: true });
      pause(TYPING_IDLE_MS * 2);
      fireEvent.keyDown(box(), { key: 'Process', keyCode: 229 });
      fireEvent.compositionEnd(box());
      pause(TYPING_IDLE_MS * 2);
      expect(box().value).toBe('a dragun ');
      expect(screen.queryByRole('button', { name: /^Fixed/ })).toBeNull();
    });
  }

  it('a refused send puts the words back with their count: sent again, they carry it again', async () => {
    const studio = makeFakeStudio();
    studio.send.mockResolvedValueOnce('refused');
    renderAt(WIDE_1024, studio);
    type('a dragun flew over teh castle ');
    pause();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    for (let i = 0; i < 5; i += 1) await act(async () => undefined);
    expect(studio.send).toHaveBeenLastCalledWith('a dragon flew over the castle', { attachments: [], fixed: 2 });
    expect(box().value).toBe('a dragon flew over the castle ');
    // The words came back already fixed: they are not fixed again, and no row comes back.
    expect(screen.queryByRole('button', { name: /^Fixed/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    for (let i = 0; i < 5; i += 1) await act(async () => undefined);
    expect(studio.send).toHaveBeenCalledTimes(2);
    expect(studio.send).toHaveBeenLastCalledWith('a dragon flew over the castle', { attachments: [], fixed: 2 });
  });

  it('Undo puts back the exact words and the next send carries no count', async () => {
    const studio = makeFakeStudio();
    renderAt(WIDE_1024, studio);
    type('my freind went to teh park ');
    pause();
    fireEvent.click(screen.getByRole('button', { name: /^Undo/ }));
    expect(box().value).toBe('my freind went to teh park ');
    fireEvent.keyDown(box(), { key: 'Enter' });
    await act(async () => undefined);
    expect(studio.send).toHaveBeenCalledWith('my freind went to teh park', []);
  });

  it('never the comic’s own cast or places, and nothing in a comic that is not in English', () => {
    const doc = makeSampleDoc();
    const cast: ComicDoc = { ...doc, cast: [{ ...doc.cast[0], name: 'Captain Dragun' }, ...doc.cast.slice(1)] };
    const { unmount } = renderAt(WIDE_1024, makeFakeStudio({ doc: cast }));
    type('my dragun flew to teh park ');
    pause();
    // The name stays as the comic spells it; the slip beside it is still fixed.
    expect(box().value).toBe('my dragun flew to the park ');
    unmount();
    renderAt(WIDE_1024, makeFakeStudio({ doc: { ...doc, format: { ...doc.format, language: 'fr' } } }));
    type('a dragun flew over teh castle ');
    pause();
    expect(box().value).toBe('a dragun flew over teh castle ');
  });

  it('"Fix my typing" turned off in Preferences: the box is left as typed', () => {
    auth.user = { id: 'typist-1' };
    setComicVoicePrefs('typist-1', { typingHelp: false });
    renderAt(WIDE_1024, makeFakeStudio());
    type('a dragun flew over teh castle ');
    pause();
    expect(box().value).toBe('a dragun flew over teh castle ');
  });

  it('the young and simple voices get the large mic; everyone else the usual one', () => {
    const doc = makeSampleDoc();
    const { unmount } = renderAt(PHONE_320, makeFakeStudio({ doc: { ...doc, settings: { ...doc.settings, voice: 'simple' } }, caps: { simple: true } as Partial<StudioCaps> as StudioCaps }));
    expect(screen.getByTestId('mic')).toHaveAttribute('data-size', 'large');
    unmount();
    renderAt(PHONE_320, makeFakeStudio());
    expect(screen.getByTestId('mic')).toHaveAttribute('data-size', 'default');
  });
});
