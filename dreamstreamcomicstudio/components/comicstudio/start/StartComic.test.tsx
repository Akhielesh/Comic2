// New comic (docs/features/simple-creation.md § Make my comic): one box, four chips, one Make my comic. It sends nothing
// itself: onMake gets the words, the chips' lines and the ready drawings, once. Synthetic text and files only.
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

import { splitIdea } from '../../../shared/comic/startLines';
import { withLookBrief, originalLook } from '../library/originalLooks';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import type { PreparedImage } from '../refs/downscale';
import { __resetLexiconForTests, parseLexicon } from '../typing/lexicon';
import { TYPING_IDLE_MS } from '../typing/useTypingHelp';
import type { DrawingTrayDeps } from './DrawingTray';
import { START_HELP, StartComic, makeText, withSeed, type StartComicProps, type StartWays } from './StartComic';
import { START_SEEDS } from './StorySeeds';

afterEach(cleanup);

const AT_390 = formFactorFor({ w: 390, h: 844, coarse: true });
const SIDEWAYS = formFactorFor({ w: 844, h: 390, coarse: true });
const AT_1440 = formFactorFor({ w: 1440, h: 900, coarse: false });

const prepared = (f: File): PreparedImage => ({ blob: f, mimeType: f.type, w: 800, h: 600, hash: `h-${f.name}`, name: f.name, bytes: f.size, sourceBytes: f.size });
const ways = (): StartWays => ({ onBlank: vi.fn(), onHandmade: vi.fn(), onClassic: vi.fn(), onImages: vi.fn() });

/** The page around it keeps the idea and the title (its draft) and passes them back in. */
const Page: React.FC<Partial<StartComicProps> & { first?: string; seen?: (idea: string) => void }> = ({ first = '', seen, ...props }) => {
  const [idea, setIdea] = useState(first);
  const [name, setName] = useState('');
  return (
    <StartComic
      idea={idea}
      onIdea={(next) => (seen?.(next), setIdea(next))}
      name={name}
      onName={setName}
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
const title = () => screen.getByRole('textbox', { name: 'Comic name' }) as HTMLInputElement;
const makeButton = () => screen.getByRole('button', { name: /Make my comic|Getting your book ready/ });
const chip = (id: string) => document.querySelector(`[data-start-chip="${id}"]`) as HTMLButtonElement;
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const pickFiles = (files: File[]) => {
  const input = document.querySelector<HTMLInputElement>('[data-drawing-input="pick"]')!;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  fireEvent.change(input);
};
/** Opens a chip's picker (a tap focuses the chip) and taps one of its tiles: the picker closes and the chip has the focus back. */
const choose = async (id: string, tile: RegExp | string) => {
  chip(id).focus();
  fireEvent.click(chip(id));
  fireEvent.click(await screen.findByRole('radio', { name: tile }));
  await waitFor(() => expect(chip(id)).toHaveFocus());
};

describe('makeText and withSeed', () => {
  it('the words go as they are; drawings alone ask for a comic from them; nothing gives nothing', () => {
    expect(makeText('  A dragon  ', 2)).toBe('A dragon');
    expect(makeText('', 1)).toBe('Make a comic from my drawing.');
    expect(makeText(' ', 3)).toBe('Make a comic from my drawings.');
    expect(makeText('', 0)).toBe('');
  });

  it('a seed fills an empty box, swaps another seed, and follows the person’s own words', () => {
    const [a, b] = START_SEEDS;
    expect(withSeed('', a.text)).toBe(a.text);
    expect(withSeed(a.text, b.text)).toBe(b.text);
    expect(withSeed('My cat Pip  \n', a.text)).toBe(`My cat Pip\n\n${a.text}`);
  });
});

describe('StartComic', () => {
  it('one question, a 16 px box ready to type in, every chip undecided, and Make my comic off until there is something to make', () => {
    renderAt(AT_1440, <Page />);
    expect(screen.getByRole('heading', { level: 1, name: 'What’s your story?' })).toBeInTheDocument();
    expect(box().className).toContain('text-[16px]');
    expect(document.activeElement).toBe(box());
    for (const name of ['Format', 'Length', 'Feel', 'Look']) expect(screen.getByRole('button', { name: `${name}: You decide` })).toBeInTheDocument();
    expect(makeButton()).toBeDisabled();
    expect(makeButton()).toHaveAccessibleDescription(START_HELP);
    // Ink, never the spark: it spends nothing.
    expect(makeButton().getAttribute('data-variant') ?? '').not.toBe('create');
  });

  it('a touch screen keeps its keyboard down until the box is tapped', () => {
    renderAt(AT_390, <Page />);
    expect(document.activeElement).not.toBe(box());
  });

  it('Make my comic hands over the words once', () => {
    const onMake = vi.fn();
    renderAt(AT_1440, <Page onMake={onMake} />);
    type('A dragon who is scared of the dark');
    fireEvent.click(makeButton());
    expect(onMake).toHaveBeenCalledExactlyOnceWith({ text: 'A dragon who is scared of the dark', drawings: [] });
  });

  it('Ctrl+Enter or Cmd+Enter makes it from the box; a plain Enter is a new line; Enter in the title goes on to the story', () => {
    const onMake = vi.fn();
    renderAt(AT_1440, <Page onMake={onMake} first="A robot who wants a garden" />);
    fireEvent.keyDown(box(), { key: 'Enter' });
    title().focus();
    fireEvent.keyDown(title(), { key: 'Enter' });
    expect(document.activeElement).toBe(box());
    expect(onMake).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true });
    // A held key is one press.
    fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true, repeat: true });
    expect(onMake).toHaveBeenCalledExactlyOnceWith({ text: 'A robot who wants a garden', drawings: [] });
    fireEvent.keyDown(box(), { key: 'Enter', metaKey: true });
    expect(onMake).toHaveBeenCalledTimes(2);
  });

  it('the chips fill in from the words, and the words alone are sent', () => {
    const onMake = vi.fn();
    renderAt(AT_1440, <Page onMake={onMake} />);
    type('A funny 12-page manga about a dragon who is scared of the dark');
    expect(chip('format')).toHaveAccessibleName('Format: Manga, from your words');
    expect(chip('length')).toHaveAccessibleName('Length: 12 pages, from your words');
    expect(chip('feel')).toHaveAccessibleName('Feel: Funny, from your words');
    expect(chip('look')).toHaveAccessibleName('Look: You decide');
    fireEvent.click(makeButton());
    expect(onMake.mock.calls[0][0].text).toBe('A funny 12-page manga about a dragon who is scared of the dark');
  });

  it('a pick wins over the words, goes along as a line, and its first tile takes it back', async () => {
    const onMake = vi.fn();
    renderAt(AT_1440, <Page onMake={onMake} first="A 12-page manga about a dragon" />);
    await choose('format', /^Webtoon/);
    expect(chip('format')).toHaveAccessibleName('Format: Webtoon');
    await choose('length', /^6 pages/);
    await choose('feel', /^Cozy/);
    await choose('look', /^Noir ink/);
    // The box never shows the lines.
    expect(box()).toHaveValue('A 12-page manga about a dragon');
    fireEvent.click(makeButton());
    const { words, lines } = splitIdea(onMake.mock.calls[0][0].text);
    expect(words).toBe('A 12-page manga about a dragon');
    expect(lines).toEqual({ format: 'Format: 6-page webtoon.', feel: 'Feel: Cozy.', look: 'Look: Noir ink.' });
    await choose('format', /^From your words/);
    expect(chip('format')).toHaveAccessibleName('Format: Manga, from your words');
  });

  describe('words that ask for another length than the one picked', () => {
    const line = () => document.querySelector('[data-length-note]');
    const tap = (name: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Which length' })).getByRole('button', { name }));

    it('are asked about on one line with two taps; sent without an answer, the words win', async () => {
      const onMake = vi.fn();
      renderAt(AT_390, <Page onMake={onMake} first="A goose who guards a lighthouse" />);
      await choose('length', /^8 pages/);
      expect(line()).toBeNull();
      type('A goose who guards a lighthouse, 15 pages');
      expect(screen.getByText('You wrote 15 pages. Use 15 or 8?')).toHaveAttribute('role', 'status');
      // The chip shows what would be made now, never the count that would be left behind.
      expect(chip('length')).toHaveAccessibleName('Length: 15 pages, from your words');
      for (const b of within(screen.getByRole('group', { name: 'Which length' })).getAllByRole('button')) expect(b.className).toContain('coarse:min-h-[var(--ds-density-touch)]');
      fireEvent.click(makeButton());
      expect(onMake.mock.calls[0][0].text).toBe('A goose who guards a lighthouse, 15 pages');
    });

    it('the pick kept: it goes along, the line goes, and the same words never ask again', async () => {
      const onMake = vi.fn();
      renderAt(AT_1440, <Page onMake={onMake} first="A goose who guards a lighthouse" />);
      await choose('length', /^8 pages/);
      type('A goose who guards a lighthouse, 15 pages');
      tap('8 pages');
      expect(line()).toBeNull();
      expect(chip('length')).toHaveAccessibleName('Length: 8 pages');
      expect(document.activeElement).toBe(chip('length'));
      type('A goose who guards a lighthouse, 15 pages, at night');
      expect(line()).toBeNull();
      fireEvent.click(makeButton());
      expect(splitIdea(onMake.mock.calls[0][0].text).lines).toEqual({ format: 'Format: 8 pages.' });
      // Another number is another question.
      type('A goose who guards a lighthouse, 12 pages, at night');
      expect(screen.getByText('You wrote 12 pages. Use 12 or 8?')).toBeInTheDocument();
    });

    it('the words kept: the pick goes', async () => {
      const seen = vi.fn();
      renderAt(AT_1440, <Page seen={seen} first="A goose who guards a lighthouse" />);
      await choose('length', /^8 pages/);
      type('A goose who guards a lighthouse, 15 pages');
      tap('15 pages');
      expect(line()).toBeNull();
      expect(chip('length')).toHaveAccessibleName('Length: 15 pages, from your words');
      expect(seen).toHaveBeenLastCalledWith('A goose who guards a lighthouse, 15 pages');
    });

    it('a draft opened again asks again, and other picks stay with the words’ length', async () => {
      const onMake = vi.fn();
      renderAt(AT_1440, <Page onMake={onMake} first={'A goose manga, 15-20 pages.\n\nFormat: 8-page webtoon.'} usual={{ look: 'Look: Noir ink.' }} />);
      expect(screen.getByText('You wrote 15 to 20 pages. Use 18 or 8?')).toBeInTheDocument();
      await choose('feel', /^Cozy/);
      expect(line()).toHaveAttribute('data-length-note', 'asks');
      fireEvent.click(makeButton());
      expect(splitIdea(onMake.mock.calls[0][0].text).lines).toEqual({ format: 'Format: webtoon.', feel: 'Feel: Cozy.', look: 'Look: Noir ink.' });
    });

    it('a limit is said as a limit, with nothing to answer', () => {
      renderAt(AT_1440, <Page young first="A goose comic, 30 pages" />);
      expect(screen.getByText('You wrote 30 pages. Your comic can have up to 12.')).toBeInTheDocument();
      expect(screen.queryByRole('group', { name: 'Which length' })).toBeNull();
      expect(chip('length')).toHaveAccessibleName('Length: 12 pages, from your words');
    });

    it('another language is not guessed at: the pick stands, unasked', async () => {
      renderAt(AT_1440, <Page first="Un cómic de 15 páginas sobre un faro" />);
      await choose('length', /^8 pages/);
      expect(line()).toBeNull();
      expect(chip('length')).toHaveAccessibleName('Length: 8 pages');
    });
  });

  it('the format picker shows a little page of each kind', async () => {
    renderAt(AT_1440, <Page />);
    fireEvent.click(chip('format'));
    const tiles = within(await screen.findByRole('radiogroup', { name: 'Format' })).getAllByRole('radio');
    expect(tiles.map((t) => t.querySelector('[data-format-art]')?.getAttribute('data-format-art') ?? 'open')).toEqual(['open', 'strip', 'comic', 'manga', 'webtoon', 'storybook']);
    expect(tiles[0]).toBeChecked();
  });

  it('an idea from the Library opens with its chips set and its art direction out of the box, and is sent whole', () => {
    const onMake = vi.fn();
    const look = originalLook('DSOriginalPort001')!;
    renderAt(AT_1440, <Page onMake={onMake} first={withLookBrief('A cat who sails', look.brief)} />);
    expect(box()).toHaveValue('A cat who sails');
    expect(chip('look').getAttribute('data-from')).toBe('pick');
    expect(chip('look')).toHaveAccessibleName(/^Look: Like /);
    fireEvent.click(makeButton());
    const { lines } = splitIdea(onMake.mock.calls[0][0].text);
    expect(look.brief.split('\n')).toContain(lines.art);
  });

  it('what the person usually makes fills the empty chips and goes along; their words still win', () => {
    const onMake = vi.fn();
    const usual = { kind: 'webtoon' as const, look: 'Look: Noir ink.' };
    renderAt(AT_1440, <Page onMake={onMake} usual={usual} />);
    expect(chip('format')).toHaveAccessibleName('Format: Webtoon, your usual');
    expect(chip('look')).toHaveAccessibleName('Look: Noir ink, your usual');
    type('A cat who sails');
    fireEvent.click(makeButton());
    expect(splitIdea(onMake.mock.calls[0][0].text).lines).toEqual({ format: 'Format: webtoon.', look: 'Look: Noir ink.' });
    type('A manga about a cat who sails');
    fireEvent.click(makeButton());
    expect(splitIdea(onMake.mock.calls[1][0].text).lines).toEqual({ look: 'Look: Noir ink.' });
  });

  it('a young creator sees the large mic and none of the grown-up feels', async () => {
    renderAt(AT_1440, <Page young />);
    expect(screen.getByTestId('mic')).toHaveAttribute('data-size', 'large');
    fireEvent.click(chip('feel'));
    const labels = within(await screen.findByRole('radiogroup', { name: 'Feel' })).getAllByRole('radio').map((t) => t.textContent ?? '');
    expect(labels.some((l) => l.startsWith('Funny'))).toBe(true);
    for (const grown of ['Spooky', 'Romantic', 'Dramatic']) expect(labels.some((l) => l.startsWith(grown))).toBe(false);
  });

  it('a story idea fills the box, keeps the focus there and sends nothing', () => {
    const onMake = vi.fn();
    renderAt(AT_1440, <Page onMake={onMake} />);
    const seeds = screen.getByRole('group', { name: 'Story ideas' });
    expect(within(seeds).getAllByRole('button')).toHaveLength(START_SEEDS.length);
    fireEvent.click(within(seeds).getByRole('button', { name: START_SEEDS[1].title }));
    expect(box()).toHaveValue(START_SEEDS[1].text);
    expect(document.activeElement).toBe(box());
    expect(makeButton()).toBeEnabled();
    expect(onMake).not.toHaveBeenCalled();
  });

  it('what is typed stays as typed, even when it looks like one of the lines', () => {
    const seen = vi.fn();
    renderAt(AT_1440, <Page seen={seen} />);
    type('A fox\n\nFormat: 8-page manga');
    expect(box()).toHaveValue('A fox\n\nFormat: 8-page manga');
    expect(seen).toHaveBeenLastCalledWith('A fox\n\nFormat: 8-page manga');
  });

  it('the spoken words go in where the cursor is, as in the studio', () => {
    renderAt(AT_1440, <Page first="A fox" />);
    box().setSelectionRange(5, 5);
    fireEvent.click(screen.getByTestId('mic'));
    expect(box()).toHaveValue('A fox and a lantern');
  });

  it('drawings alone make a comic from the drawings; the button waits while they get ready', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const onMake = vi.fn();
    const trayDeps: DrawingTrayDeps = { prepare: async (f) => (await gate, prepared(f as File)), reject: async () => null, createUrl: () => 'blob:x', revokeUrl: () => undefined };
    renderAt(AT_1440, <Page onMake={onMake} trayDeps={trayDeps} usual={{ look: 'Look: Noir ink.' }} />);
    pickFiles([new File(['bo'], 'bo.png', { type: 'image/png' })]);
    await screen.findByText('Getting ready…');
    expect(makeButton()).toBeDisabled();
    expect(makeButton()).toHaveAccessibleDescription('Your drawings are getting ready…');
    await act(async () => release());
    await screen.findByText('Ready');
    expect(chip('look')).toHaveAccessibleName('Look: Your drawing');
    fireEvent.click(makeButton());
    const made = onMake.mock.calls[0][0];
    // Their drawing leads the look, over the usual one.
    expect(made.text).toBe('Make a comic from my drawing.');
    expect(made.drawings.map((d: PreparedImage) => d.name)).toEqual(['bo.png']);
  });

  it('a pasted or dropped picture goes to the drawings; a dropped text file goes into the box', async () => {
    renderAt(AT_1440, <Page first="My notes" />);
    fireEvent.paste(box(), { clipboardData: { files: [new File(['p'], 'paste.png', { type: 'image/png' })], types: ['Files'] } });
    expect(await screen.findByText('Ready')).toBeInTheDocument();
    expect(box()).toHaveValue('My notes');
    const script = new File(['PAGE 1\nA door.'], 'script.txt', { type: 'text/plain' });
    script.text = async () => 'PAGE 1\nA door.';
    fireEvent.drop(box(), { dataTransfer: { files: [script], types: ['Files'] } });
    await waitFor(() => expect(box()).toHaveValue('My notes\n\nPAGE 1\nA door.'));
  });

  it('while the comic is being made: the button says so, everything waits, and nothing more is sent', () => {
    const onMake = vi.fn();
    renderAt(AT_1440, <Page onMake={onMake} first="A dragon" pending />);
    expect(makeButton()).toHaveTextContent('Getting your book ready…');
    expect(box()).toBeDisabled();
    expect(chip('format')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add my drawings' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Other ways' })).toBeDisabled();
    fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true });
    expect(onMake).not.toHaveBeenCalled();
  });

  it('a start that failed says so as an alert, keeps the words, and Try again goes the way that failed, else makes it from the box', () => {
    const onRetry = vi.fn();
    const view = renderAt(AT_1440, <Page first="A dragon" error={{ text: 'We couldn’t make the comic.', onRetry }} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('We couldn’t make the comic. Your words are still here.');
    expect(box()).toHaveValue('A dragon');
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    view.unmount();
    const onMake = vi.fn();
    renderAt(AT_1440, <Page first="A dragon" onMake={onMake} error={{ text: 'We couldn’t make the comic.' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onMake).toHaveBeenCalledExactlyOnceWith({ text: 'A dragon', drawings: [] });
  });

  it('Other ways holds the quiet starts', async () => {
    const w = ways();
    renderAt(AT_1440, <Page ways={w} />);
    for (const [name, fn] of [
      ['Blank pages', w.onBlank],
      ['From my drawings', w.onHandmade],
      ['Classic editor', w.onClassic],
      ['A single image', w.onImages]
    ] as const) {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Other ways' }), { key: 'Enter' });
      fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${name}`) }));
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });

  it('typing help: small typos fixed after a pause, Undo under the box, the count goes with Make my comic', () => {
    vi.useFakeTimers();
    const words = 'a and big castle dragon flew friend i it my over park the to was went who is scared of dark';
    __resetLexiconForTests(parseLexicon(`#SCOWL test list\n@10\n${words.split(' ').map((w) => `0${w}`).join('\n')}\n`));
    try {
      const onMake = vi.fn();
      renderAt(AT_390, <Page onMake={onMake} />);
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
    ['a phone: one column, the button docked at the foot, the ideas out of the way while the keyboard is up', AT_390, 'phone'],
    ['a phone held sideways: the box beside the ideas', SIDEWAYS, 'side'],
    ['a desktop: one column', AT_1440, 'column']
  ])('%s', (_name, ff, layout) => {
    renderAt(ff, <Page />);
    expect(document.querySelector('[data-start-comic]')).toHaveAttribute('data-start-comic', layout);
    const dock = makeButton().closest('[data-start-dock]');
    const seeds = document.querySelector('[data-start-seeds]')!;
    if (layout === 'phone') {
      expect(dock).toHaveAttribute('data-start-dock', 'docked');
      expect(dock!.className).toContain('sticky');
      expect(seeds.className).toContain('[html.kb-open_&]:hidden');
    } else {
      expect(dock).toBeNull();
      expect(seeds.className).not.toContain('kb-open');
    }
  });
});
