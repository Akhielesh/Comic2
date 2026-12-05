// Typing help in a box (docs/features/voice-dictation.md § Typing help): the 900 ms pause, the exact Undo, Change back
// per word, the word list fetched only on first focus (never /api), IME left alone, Ctrl/Cmd+Z, and no timer after
// unmount. A tiny synthetic word list; synthetic sentences.
import React, { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ANNOUNCE_GAP_MS, announcedText, resetAnnouncer } from '../../ds/announce';
import { __resetLexiconForTests, LEXICON_URL, parseLexicon, type Lexicon } from './lexicon';
import { TypingHelpRow } from './TypingHelpRow';
import { TYPING_IDLE_MS, useTypingHelp, type TypingHelp } from './useTypingHelp';

const WORDS = 'a and big castle dragon flew friend i it my over park the to was went with dog cat sun moon';
/** A list in the shipped format (every line shares nothing with the one before: prefix 0). */
const lexOf = (words: string): Lexicon => parseLexicon(`#SCOWL test list\n@10\n${words.split(' ').map((w) => `0${w}`).join('\n')}\n@known\n0bo\n`);
const LEX = lexOf(WORDS);

let help: TypingHelp | null = null;

const Box: React.FC<{ enabled?: boolean; protect?: Set<string>; lang?: string; load?: () => Promise<unknown> }> = ({ enabled = true, protect, lang, load }) => {
  const [value, setValue] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  help = useTypingHelp({ ref, enabled, protect, lang, value, load });
  return (
    <div>
      <textarea aria-label="Story" ref={ref} value={value} onChange={(e) => setValue(e.target.value)} />
      <TypingHelpRow help={help} presentation="popover" />
    </div>
  );
};

const box = () => screen.getByLabelText('Story') as HTMLTextAreaElement;
const type = (text: string, init: Record<string, unknown> = {}) => fireEvent.input(box(), { target: { value: text }, ...init });
const pause = (ms = TYPING_IDLE_MS) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  __resetLexiconForTests(LEX);
  resetAnnouncer();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  __resetLexiconForTests();
  help = null;
});

describe('useTypingHelp', () => {
  it('fixes finished words after the pause, keeps the caret, and says it once', () => {
    render(<Box />);
    type('a dragun flew over teh castle ');
    pause(TYPING_IDLE_MS - 1);
    expect(box().value).toBe('a dragun flew over teh castle ');
    pause(1);
    expect(box().value).toBe('a dragon flew over the castle ');
    expect(box().selectionStart).toBe(box().value.length);
    expect(screen.getByRole('button', { name: 'Fixed 2 words' })).toBeTruthy();
    pause(ANNOUNCE_GAP_MS);
    expect(announcedText()).toBe('Fixed 2 words');
    expect(help?.peekFixed()).toBe(2);
  });

  it('every input clears the timer: only a real 900 ms pause fixes', () => {
    render(<Box />);
    type('teh dog ');
    pause(800);
    type('teh dog ran ');
    pause(800);
    expect(box().value).toBe('teh dog ran ');
    pause(100);
    expect(box().value).toBe('the dog ran ');
  });

  it('Undo restores the exact text and caret', () => {
    render(<Box />);
    const typed = 'my freind went to teh park ';
    type(typed);
    box().setSelectionRange(typed.length, typed.length);
    pause();
    expect(box().value).toBe('my friend went to the park ');
    fireEvent.click(screen.getByRole('button', { name: /^Undo/ }));
    expect(box().value).toBe(typed);
    expect([box().selectionStart, box().selectionEnd]).toEqual([typed.length, typed.length]);
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
    expect(help?.peekFixed()).toBe(0);
    // Changed back on purpose: never fixed again in this box.
    type(`${typed}and `);
    pause();
    expect(box().value).toBe(`${typed}and `);
  });

  it('each word can be changed back on its own (and stays as typed)', () => {
    render(<Box />);
    type('a dragun flew over teh castle ');
    pause();
    fireEvent.click(screen.getByRole('button', { name: 'Fixed 2 words' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change back: dragon to dragun' }));
    expect(box().value).toBe('a dragun flew over the castle ');
    expect(screen.getByRole('button', { name: 'Fixed 1 word' })).toBeTruthy();
    expect(help?.peekFixed()).toBe(1);
    type('a dragun flew over the castle and a dragun ');
    pause();
    expect(box().value).toBe('a dragun flew over the castle and a dragun ');
  });

  it('Ctrl+Z or Cmd+Z right after a fix undoes it; after more typing it is the box’s own undo', () => {
    render(<Box />);
    type('teh dog ');
    pause();
    expect(box().value).toBe('the dog ');
    fireEvent.keyDown(box(), { key: 'z', ctrlKey: true });
    expect(box().value).toBe('teh dog ');
    type('teh dog and teh cat ');
    pause();
    expect(box().value).toBe('teh dog and teh cat '); // "teh" twice: the person's own word now
    type('my dragun ');
    pause();
    expect(box().value).toBe('my dragon ');
    fireEvent.keyDown(box(), { key: 'z', metaKey: true });
    expect(box().value).toBe('my dragun ');
    type('teh sun ');
    pause();
    type('the sun x');
    const e = fireEvent.keyDown(box(), { key: 'z', ctrlKey: true });
    expect(e).toBe(true); // not prevented: nothing to undo here
  });

  it('IME composition is never fixed and sets no timer', () => {
    render(<Box />);
    fireEvent.compositionStart(box());
    type('a dragun ', { isComposing: true });
    pause(TYPING_IDLE_MS * 2);
    expect(box().value).toBe('a dragun ');
    fireEvent.keyDown(box(), { key: 'Process', keyCode: 229 });
    fireEvent.compositionEnd(box());
    pause(TYPING_IDLE_MS * 2);
    expect(box().value).toBe('a dragun ');
  });

  it('a paste, a drop, the system’s own replacement and the box’s own undo are not typing: no timer, no fix', () => {
    render(<Box />);
    for (const inputType of ['insertFromPaste', 'insertFromDrop', 'insertReplacementText', 'historyUndo', 'historyRedo']) {
      type(`teh dog ${inputType} `, { inputType });
      pause(TYPING_IDLE_MS * 2);
      expect(box().value).toBe(`teh dog ${inputType} `);
    }
    // Typing after it is typing again.
    type('teh dog ran ', { inputType: 'insertText' });
    pause();
    expect(box().value).toBe('the dog ran ');
  });

  it('nothing is fetched before the box gets focus, then the list once, from our own /lexicon/ (never /api)', async () => {
    __resetLexiconForTests();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('nope', { status: 404 }));
    render(<Box />);
    type('teh dog ');
    pause();
    expect(fetchSpy).not.toHaveBeenCalled();
    fireEvent.focus(box());
    fireEvent.focus(box());
    await act(async () => undefined);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toBe(LEXICON_URL);
    expect(fetchSpy.mock.calls.some((c) => String(c[0]).includes('/api'))).toBe(false);
    // No list: typing simply works as before.
    type('teh dog ran ');
    pause();
    expect(box().value).toBe('teh dog ran ');
  });

  it('no timer survives unmount', () => {
    const { unmount } = render(<Box />);
    type('teh dog');
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('turned off, a comic not in English, or a protected name: no fixes', () => {
    const { unmount } = render(<Box enabled={false} />);
    type('teh dog ');
    pause();
    expect(box().value).toBe('teh dog ');
    unmount();
    render(<Box lang="fr" />);
    type('teh dog ');
    pause();
    expect(box().value).toBe('teh dog ');
    cleanup();
    render(<Box protect={new Set(['dragun'])} />);
    type('my dragun flew ');
    pause();
    expect(box().value).toBe('my dragun flew ');
  });

  it('takeFixed reads the count once (hint.fixed on a send) and an emptied box hides the row', () => {
    render(<Box />);
    type('teh dog and my dragun ');
    pause();
    expect(help?.takeFixed()).toBe(2);
    expect(help?.takeFixed()).toBe(0);
    type('teh cat ');
    pause();
    expect(screen.getByRole('button', { name: 'Fixed 1 word' })).toBeTruthy();
    type('');
    expect(screen.queryByRole('button', { name: 'Fixed 1 word' })).toBeNull();
  });
});
