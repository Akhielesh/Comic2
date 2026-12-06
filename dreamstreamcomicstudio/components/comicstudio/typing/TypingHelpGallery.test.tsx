// Typing help's Gallery demos (Settings → Gallery → Comic Studio): the fixed demos run the real rules once on an
// invented sentence with a tiny synthetic word list (no timer, no network), Undo and Change back reach only their own
// box, the right-to-left demo mirrors, "Fix my typing" off changes nothing, and only the Try it box loads the real list,
// on its first focus, from our own origin.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { __resetLexiconForTests, LEXICON_URL } from './lexicon';
import { DEMO_TYPED, TypingHelpDemo, TypingHelpGallery, fixedAfterPause } from './TypingHelpGallery';

const figure = (container: HTMLElement, re: RegExp) => Array.from(container.querySelectorAll('figure')).find((f) => re.test(f.textContent ?? ''))!;
const boxIn = (el: HTMLElement) => el.querySelector('textarea') as HTMLTextAreaElement;

let fetchSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  __resetLexiconForTests();
  fetchSpy = vi.fn(async () => new Response(null, { status: 404 }));
  vi.stubGlobal('fetch', fetchSpy);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  __resetLexiconForTests();
});

describe('TypingHelpGallery', () => {
  it('the real rules fix the three slips in the invented sentence, each change where it stands', () => {
    const after = fixedAfterPause(DEMO_TYPED);
    expect(after.value).toBe('a dragon who is scared of the dark ');
    expect(after.changes.map((c) => `${c.from}>${c.to}`)).toEqual(['dragun>dragon', 'scaerd>scared', 'teh>the']);
    for (const c of after.changes) expect(after.value.slice(c.at, c.at + c.to.length)).toBe(c.to);
  });

  it('shows every demo, with no network until the Try it box gets focus', async () => {
    const { container } = render(<TypingHelpGallery />);
    expect(container.querySelectorAll('figure')).toHaveLength(6);
    expect(screen.getAllByRole('button', { name: 'Fixed 3 words' })).toHaveLength(4);
    expect(fetchSpy).not.toHaveBeenCalled();
    const off = figure(container, /Fix my typing” off/);
    expect(boxIn(off).value).toBe(DEMO_TYPED);
    expect(within(off).queryByRole('button', { name: /^Fixed/ })).toBeNull();
    const tryIt = figure(container, /The real thing/);
    await act(async () => {
      fireEvent.focus(boxIn(tryIt));
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toBe(LEXICON_URL);
    expect(fetchSpy.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin' });
  });

  it('Undo puts back the exact words in its own box only', () => {
    const { container } = render(<TypingHelpGallery />);
    const first = figure(container, /After a pause/);
    const second = figure(container, /a phone’s sheet/);
    fireEvent.click(within(first).getByRole('button', { name: /^Undo/ }));
    expect(boxIn(first).value).toBe(DEMO_TYPED);
    expect(within(first).queryByRole('button', { name: /^Fixed/ })).toBeNull();
    expect(boxIn(second).value).toBe('a dragon who is scared of the dark ');
  });

  it('Change back reverts one word and keeps the others', () => {
    render(<TypingHelpDemo presentation="popover" />);
    fireEvent.click(screen.getByRole('button', { name: 'Fixed 3 words' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change back: scared to scaerd' }));
    expect((screen.getByLabelText('Your idea') as HTMLTextAreaElement).value).toBe('a dragon who is scaerd of the dark ');
    // The list stays open for the next one, its count one fewer.
    expect(screen.getByRole('button', { name: 'Fixed 2 words' })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Change back: the to teh' }));
    expect((screen.getByLabelText('Your idea') as HTMLTextAreaElement).value).toBe('a dragon who is scaerd of teh dark ');
  });

  it('the list open from the start, and its arrow turns round right to left', () => {
    const { container } = render(
      <div dir="rtl">
        <TypingHelpDemo state="list" presentation="popover" />
      </div>
    );
    expect(container.querySelector('[data-typing-help-demo="list"]')).not.toBeNull();
    const list = document.querySelector('[data-typing-help-list]') as HTMLElement;
    expect(within(list).getAllByRole('button', { name: /^Change back/ })).toHaveLength(3);
    // The popover is portalled out of the dir="rtl" subtree: the list carries the direction itself.
    expect(list.closest('[dir="rtl"]')).toBe(list);
    expect(list.querySelector('svg')?.getAttribute('class')).toContain('rtl:rotate-180');
  });

  it('after a Change back the focus moves to the next change, and the last one hands it to the box', () => {
    render(<TypingHelpDemo presentation="popover" />);
    fireEvent.click(screen.getByRole('button', { name: 'Fixed 3 words' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change back: scared to scaerd' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Change back: the to teh' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change back: the to teh' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Change back: dragon to dragun' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change back: dragon to dragun' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Your idea'));
  });
});
