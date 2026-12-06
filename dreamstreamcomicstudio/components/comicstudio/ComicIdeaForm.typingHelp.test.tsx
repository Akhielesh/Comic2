// Typing help in New comic's Full idea form (KID-5, docs/features/voice-dictation.md § Typing help): small slips are
// fixed after the pause with "Fixed N words · Undo" under the box, Undo puts back the exact words, and a pasted script
// is left as it came, also once typing goes on after it. A tiny synthetic word list; synthetic sentences.
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ComicIdeaForm } from './ComicCreationWorkspace';
import { __resetLexiconForTests, parseLexicon } from './typing/lexicon';
import { TYPING_IDLE_MS } from './typing/useTypingHelp';
import { resetUsageStatus } from './conversation/testing/fixtures';

const WORDS = 'a and big castle dragon flew friend i it my over park the to was went with ship keeper lighthouse';
const LEX = parseLexicon(`#SCOWL test list\n@10\n${WORDS.split(' ').map((w) => `0${w}`).join('\n')}\n`);
const noop = () => undefined;

function Form() {
  const [idea, setIdea] = useState('');
  return <ComicIdeaForm name="" idea={idea} pending={false} error={null} onName={noop} onIdea={setIdea} onStart={noop} onDraft={noop} onStartBlank={noop} onClassic={noop} onLibrary={noop} />;
}

const field = () => screen.getByLabelText('Your comic idea or script') as HTMLTextAreaElement;
const type = (text: string, init: Record<string, unknown> = {}) => fireEvent.input(field(), { target: { value: text }, ...init });
const pause = () => act(() => void vi.advanceTimersByTime(TYPING_IDLE_MS));

beforeEach(() => {
  vi.useFakeTimers();
  __resetLexiconForTests(LEX);
  vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  __resetLexiconForTests();
});

describe('ComicIdeaForm — typing help', () => {
  it('fixes the slips after the pause, and Undo puts back the exact words', () => {
    render(<Form />);
    type('a dragun flew over teh castle ');
    pause();
    expect(field().value).toBe('a dragon flew over the castle ');
    expect(screen.getByRole('button', { name: 'Fixed 2 words' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Undo/ }));
    expect(field().value).toBe('a dragun flew over teh castle ');
    expect(screen.queryByRole('button', { name: /^Fixed/ })).toBeNull();
  });

  it('a pasted script is left as it came', () => {
    render(<Form />);
    type('a dragun flew over teh castle ', { inputType: 'insertFromPaste' });
    pause();
    expect(field().value).toBe('a dragun flew over teh castle ');
    expect(screen.queryByRole('button', { name: /^Fixed/ })).toBeNull();
  });

  it('a pasted script stays as it came while typing goes on after it; only the typed slip is fixed', () => {
    render(<Form />);
    type('a dragun flew', { inputType: 'insertFromPaste' });
    type('a dragun flew and', { inputType: 'insertText' });
    pause();
    expect(field().value).toBe('a dragun flew and');
    type('a dragun flew and my freind went ', { inputType: 'insertText' });
    pause();
    expect(field().value).toBe('a dragun flew and my friend went ');
    expect(screen.getByRole('button', { name: 'Fixed 1 word' })).toBeInTheDocument();
  });
});
