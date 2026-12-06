// KID-4 (docs/features/simple-creation.md § Make my comic): New comic's Simple start. One question, one box, the drawings
// tray, the picture starters and one ink "Make my comic" (the first of the two taps; the Book card's Make it! is the
// second). It sends nothing itself: onMake gets the words and the ready drawings, once. Synthetic text and files only.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('../../chat/DictationButton', () => ({
  DictationButton: ({ onFinal, disabled, size }: { onFinal: (text: string) => void; disabled?: boolean; size?: string }) => (
    <button type="button" data-testid="mic" data-size={size} disabled={disabled} onClick={() => onFinal('and a lantern')}>
      mock-mic
    </button>
  )
}));
vi.mock('../../../services/speech', () => ({ stopSpeaking: vi.fn() }));

import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import type { PreparedImage } from '../refs/downscale';
import { __resetLexiconForTests, parseLexicon } from '../typing/lexicon';
import { TYPING_IDLE_MS } from '../typing/useTypingHelp';
import type { DrawingTrayDeps } from './DrawingTray';
import { SIMPLE_START_HELP, SimpleStart, makeText, withSeed, type SimpleStartProps, type SimpleStartWays } from './SimpleStart';
import { STORY_SEEDS } from './StorySeeds';

afterEach(cleanup);

const AT_390 = formFactorFor({ w: 390, h: 844, coarse: true });
const SIDEWAYS = formFactorFor({ w: 844, h: 390, coarse: true });
const AT_1440 = formFactorFor({ w: 1440, h: 900, coarse: false });

const prepared = (f: File): PreparedImage => ({
  blob: f,
  mimeType: f.type,
  w: 800,
  h: 600,
  hash: `h-${f.name}`,
  name: f.name,
  bytes: f.size,
  sourceBytes: f.size
});

const ways = (): SimpleStartWays => ({ onDraft: vi.fn(), onStart: vi.fn(), onStartBlank: vi.fn(), onClassic: vi.fn(), onHandmade: vi.fn(), onImages: vi.fn() });

/** The page around it: New comic keeps the words (its draft) and passes them back in. */
const Page: React.FC<Partial<SimpleStartProps> & { first?: string }> = ({ first = '', ...props }) => {
  const [idea, setIdea] = useState(first);
  return (
    <SimpleStart
      idea={idea}
      onIdea={setIdea}
      pending={false}
      error={null}
      onMake={vi.fn()}
      ways={ways()}
      trayDeps={{ prepare: async (f) => prepared(f as File), reject: async () => null, createUrl: () => 'blob:x', revokeUrl: () => undefined }}
      {...props}
    />
  );
};

const renderAt = (ff: ReturnType<typeof formFactorFor>, node: React.ReactElement) => render(<FormFactorProvider value={ff}>{node}</FormFactorProvider>);
const box = () => screen.getByRole('textbox', { name: 'Your story' }) as HTMLTextAreaElement;
const makeButton = () => screen.getByRole('button', { name: /Make my comic|Getting your book ready/ });
const pick = (files: File[]) => {
  const input = document.querySelector<HTMLInputElement>('[data-drawing-input="pick"]')!;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  fireEvent.change(input);
};

describe('makeText and withSeed', () => {
  it('the words go as they are; drawings alone ask for a comic from them; nothing gives nothing', () => {
    expect(makeText('  A dragon  ', 2)).toBe('A dragon');
    expect(makeText('', 1)).toBe('Make a comic from my drawing.');
    expect(makeText(' ', 3)).toBe('Make a comic from my drawings.');
    expect(makeText('', 0)).toBe('');
  });

  it('a starter fills an empty box, swaps another starter, and follows the person’s own words', () => {
    const [a, b] = STORY_SEEDS;
    expect(withSeed('', a.text)).toBe(a.text);
    expect(withSeed(a.text, b.text)).toBe(b.text);
    expect(withSeed('My cat Pip  \n', a.text)).toBe(`My cat Pip\n\n${a.text}`);
  });
});

describe('SimpleStart', () => {
  it('one question, one 16 px box, the help line, and Make my comic off until there is something to make', () => {
    renderAt(AT_1440, <Page />);
    expect(screen.getByRole('heading', { level: 1, name: 'What’s your story?' })).toBeInTheDocument();
    expect(box().className).toContain('text-[16px]');
    expect(box()).toHaveAttribute('placeholder', 'A dragon who is scared of the dark…');
    expect(makeButton()).toBeDisabled();
    expect(makeButton()).toHaveAccessibleDescription(SIMPLE_START_HELP);
    // One button that makes something, and it is ink (never the spark: it spends nothing yet, and the Book card is next).
    expect(makeButton().getAttribute('data-variant') ?? '').not.toBe('create');
  });

  it('typing and Make my comic hands over the words once (the comic is made by New comic)', () => {
    const onMake = vi.fn();
    renderAt(AT_1440, <Page onMake={onMake} />);
    fireEvent.change(box(), { target: { value: 'A dragon who is scared of the dark' } });
    fireEvent.click(makeButton());
    expect(onMake).toHaveBeenCalledExactlyOnceWith({ text: 'A dragon who is scared of the dark', drawings: [] });
  });

  it('Ctrl+Enter (or Cmd+Enter) makes it from the box; a plain Enter is a new line', () => {
    const onMake = vi.fn();
    renderAt(AT_1440, <Page onMake={onMake} first="A robot who wants a garden" />);
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onMake).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true });
    expect(onMake).toHaveBeenCalledExactlyOnceWith({ text: 'A robot who wants a garden', drawings: [] });
  });

  it('a picture starter fills the box and keeps the focus there', () => {
    renderAt(AT_1440, <Page />);
    const starters = screen.getByRole('group', { name: 'Picture starters' });
    fireEvent.click(within(starters).getByRole('button', { name: STORY_SEEDS[1].title }));
    expect(box()).toHaveValue(STORY_SEEDS[1].text);
    expect(document.activeElement).toBe(box());
    expect(makeButton()).toBeEnabled();
  });

  it('the spoken words go in where the cursor is (after what is typed), as in the studio', () => {
    renderAt(AT_1440, <Page first="A fox" />);
    box().setSelectionRange(5, 5);
    fireEvent.click(screen.getByTestId('mic'));
    expect(box()).toHaveValue('A fox and a lantern');
    box().setSelectionRange(0, 0);
    fireEvent.click(screen.getByTestId('mic'));
    expect(box()).toHaveValue('and a lantern A fox and a lantern');
  });

  it('drawings alone make a comic from the drawings; Make my comic waits while they get ready', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const onMake = vi.fn();
    const trayDeps: DrawingTrayDeps = {
      prepare: async (f) => (await gate, prepared(f as File)),
      reject: async () => null,
      createUrl: () => 'blob:x',
      revokeUrl: () => undefined
    };
    renderAt(AT_1440, <Page onMake={onMake} trayDeps={trayDeps} />);
    pick([new File(['bo'], 'bo.png', { type: 'image/png' })]);
    await screen.findByText('Getting ready…');
    expect(makeButton()).toBeDisabled();
    expect(makeButton()).toHaveAccessibleDescription('Your drawings are getting ready…');
    await act(async () => release());
    await screen.findByText('Ready');
    expect(makeButton()).toBeEnabled();
    fireEvent.click(makeButton());
    expect(onMake).toHaveBeenCalledTimes(1);
    const made = onMake.mock.calls[0][0];
    expect(made.text).toBe('Make a comic from my drawing.');
    expect(made.drawings.map((d: PreparedImage) => d.name)).toEqual(['bo.png']);
  });

  it('a pasted picture goes to the drawings; pasted words stay words', async () => {
    renderAt(AT_1440, <Page />);
    fireEvent.paste(box(), { clipboardData: { files: [new File(['p'], 'paste.png', { type: 'image/png' })], types: ['Files'] } });
    expect(await screen.findByText('Ready')).toBeInTheDocument();
    expect(box()).toHaveValue('');
  });

  it('while the book is being set up: the button says so, the box and the tray wait, and nothing more is sent', () => {
    const onMake = vi.fn();
    renderAt(AT_1440, <Page onMake={onMake} first="A dragon" pending />);
    expect(makeButton()).toHaveTextContent('Getting your book ready…');
    expect(box()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add my drawings' })).toBeDisabled();
    fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true });
    expect(onMake).not.toHaveBeenCalled();
  });

  it('an error is said in words, as an alert', () => {
    renderAt(AT_1440, <Page error="We couldn’t make the comic. Try again." />);
    expect(screen.getByRole('alert')).toHaveTextContent('We couldn’t make the comic. Try again.');
  });

  it('More ways to start keeps every other way in; the two that need words wait for them', () => {
    const w = ways();
    renderAt(AT_1440, <Page ways={w} />);
    const more = document.querySelector('[data-simple-start-more]') as HTMLDetailsElement;
    expect(within(more).getByText('More ways to start')).toBeInTheDocument();
    expect(within(more).getByRole('button', { name: 'Draft it for me' })).toBeDisabled();
    expect(within(more).getByRole('button', { name: 'Work step by step' })).toBeDisabled();
    for (const [name, fn] of [
      ['From a handmade book', w.onHandmade],
      ['Start blank', w.onStartBlank],
      ['Use the classic editor', w.onClassic],
      ['Create a standalone image', w.onImages]
    ] as const) {
      fireEvent.click(within(more).getByRole('button', { name }));
      expect(fn).toHaveBeenCalledTimes(1);
    }
    fireEvent.change(box(), { target: { value: 'A dragon' } });
    fireEvent.click(within(more).getByRole('button', { name: 'Draft it for me' }));
    expect(w.onDraft).toHaveBeenCalledTimes(1);
  });

  it('typing help (KID-5): small typos fixed after a pause, Undo under the box, the count goes with Make my comic; the mic is the large one', () => {
    vi.useFakeTimers();
    const words = 'a and big castle dragon flew friend i it my over park the to was went who is scared of dark';
    __resetLexiconForTests(parseLexicon(`#SCOWL test list\n@10\n${words.split(' ').map((w) => `0${w}`).join('\n')}\n`));
    try {
      const onMake = vi.fn();
      renderAt(AT_390, <Page onMake={onMake} />);
      expect(screen.getByTestId('mic')).toHaveAttribute('data-size', 'large');
      fireEvent.input(box(), { target: { value: 'a dragun who is scaerd of teh dark ' } });
      act(() => void vi.advanceTimersByTime(TYPING_IDLE_MS));
      expect(box().value).toBe('a dragon who is scared of the dark ');
      expect(screen.getByRole('button', { name: 'Fixed 3 words' })).toBeInTheDocument();
      fireEvent.click(makeButton());
      expect(onMake).toHaveBeenCalledExactlyOnceWith({ text: 'a dragon who is scared of the dark', drawings: [], fixed: 3 });
    } finally {
      __resetLexiconForTests();
      vi.useRealTimers();
    }
  });

  it.each([
    ['a phone: one column, the button docked at the foot, the starters out of the way while the keyboard is up', AT_390, 'phone'],
    ['a phone held sideways: the box beside the starters', SIDEWAYS, 'side'],
    ['a desktop: one column', AT_1440, 'column']
  ])('%s', async (_name, ff, layout) => {
    renderAt(ff, <Page />);
    await waitFor(() => expect(document.querySelector('[data-simple-start]')).toHaveAttribute('data-simple-start', layout));
    const dock = makeButton().closest('[data-simple-start-dock]');
    const seeds = document.querySelector('[data-simple-start-seeds]')!;
    if (layout === 'phone') {
      expect(dock).toHaveAttribute('data-simple-start-dock', 'docked');
      expect(dock!.className).toContain('sticky');
      expect(seeds.className).toContain('[html.kb-open_&]:hidden');
      expect(makeButton().className).toContain('w-full');
    } else {
      expect(dock).toBeNull();
      expect(seeds.className).not.toContain('kb-open');
    }
  });
});
