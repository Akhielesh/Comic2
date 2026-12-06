// New comic with drawings (STY-2, docs/features/style-from-drawings.md § New comic): with caps.styleSamples the Full
// form's idea box holds the one drawings tray, up to 8; the help line says what they are for, the line under it adds what
// studying them first costs (the one price function, in the person's terms), and both starts carry the ready drawings.
// Without the flag the form is as it was. Synthetic files; the preparation is faked (no canvas in jsdom).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { formatUsd } from '../../shared/comic/models';
import { estimateStyleRead } from '../../shared/comic/priceBook';
import { ComicIdeaForm, DRAWINGS_GETTING_READY, drawingsLeadHelp, type ComicIdeaFormProps } from './ComicCreationWorkspace';
import { HOME_START_HELP } from './home/homeModel';
import { resetUsageStatus, showUsagePrices } from './conversation/testing/fixtures';
import { MAX_FULL_DRAWINGS, type DrawingTrayDeps } from './start/DrawingTray';
import type { PreparedImage } from './refs/downscale';

const noop = () => undefined;
const file = (name: string) => new File([name], name, { type: 'image/png' });
const prepared = (f: Blob & { name?: string }): PreparedImage => ({
  blob: f,
  mimeType: f.type,
  w: 1600,
  h: 1200,
  hash: `h-${f.name}`,
  name: f.name || 'drawing.png',
  bytes: f.size,
  sourceBytes: f.size
});
const trayDeps = (over: Partial<DrawingTrayDeps> = {}): DrawingTrayDeps => {
  let n = 0;
  return { prepare: async (f) => prepared(f), reject: async () => null, createUrl: () => `blob:drawing-${(n += 1)}`, revokeUrl: noop, ...over };
};

const SAMPLES = { styleSamples: true, byok: false, admin: false } as const;
const IDEA = 'A lighthouse keeper and a vanished ship.';

const form = (over: Partial<ComicIdeaFormProps> = {}) => {
  const props: ComicIdeaFormProps = {
    name: '', idea: IDEA, pending: false, error: null,
    onName: noop, onIdea: noop, onStart: vi.fn(), onDraft: vi.fn(), onStartBlank: noop, onClassic: noop, onLibrary: noop,
    ...over
  };
  render(<ComicIdeaForm {...props} />);
  return props;
};
const field = () => screen.getByLabelText('Your comic idea or script');
const draft = () => screen.getByRole('button', { name: /Draft it for me/ });
const stepByStep = () => screen.getByRole('button', { name: 'Work step by step' });
const readyNames = async (count: number) => {
  const list = await screen.findByRole('list', { name: 'Your drawings' });
  await waitFor(() => expect(within(list).getAllByText('Ready')).toHaveLength(count));
};

beforeEach(() => {
  // Nothing here may reach the network: the price book and the allowance read fail quietly.
  vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
  vi.unstubAllGlobals();
});

describe('New comic with drawings: flag off', () => {
  it('without caps.styleSamples the form has no tray and starts with no drawings, as before', () => {
    const props = form({ caps: { styleSamples: false, byok: false, admin: false }, trayDeps: trayDeps() });
    expect(screen.queryByRole('button', { name: 'Add my drawings' })).toBeNull();
    expect(field()).toHaveAccessibleDescription(new RegExp(`^${HOME_START_HELP.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    fireEvent.click(draft());
    expect(props.onDraft).toHaveBeenCalledWith(undefined);
    fireEvent.click(stepByStep());
    expect(props.onStart).toHaveBeenCalledWith(undefined);
  });

  it('caps not read yet: no tray either (nothing shows before the caps say so)', () => {
    form({ caps: undefined });
    expect(screen.queryByRole('button', { name: 'Add my drawings' })).toBeNull();
  });
});

describe('New comic with drawings: flag on', () => {
  it('the idea box holds the one tray, up to 8, and says so', () => {
    form({ caps: SAMPLES, trayDeps: trayDeps() });
    expect(screen.getByRole('button', { name: 'Add my drawings' })).toHaveAccessibleDescription(`Up to ${MAX_FULL_DRAWINGS}, or drop them here`);
    expect(MAX_FULL_DRAWINGS).toBe(8);
  });

  it('3 ready drawings: the help line says what they are for, and both starts carry them, in the tray order', async () => {
    const props = form({ caps: SAMPLES, trayDeps: trayDeps({ initial: [file('a.png'), file('b.png'), file('c.png')] }) });
    await readyNames(3);
    expect(screen.getByText(drawingsLeadHelp(3))).toBeInTheDocument();
    expect(drawingsLeadHelp(3)).toBe("We'll learn the style from your 3 drawings and draw every page that way.");
    expect(drawingsLeadHelp(1)).toBe("We'll learn the style from your drawing and draw every page that way.");
    fireEvent.click(draft());
    expect((props.onDraft as ReturnType<typeof vi.fn>).mock.calls[0][0].map((d: PreparedImage) => d.name)).toEqual(['a.png', 'b.png', 'c.png']);
    fireEvent.click(stepByStep());
    expect((props.onStart as ReturnType<typeof vi.fn>).mock.calls[0][0]).toHaveLength(3);
  });

  it('governed: the line under the box adds what studying them first uses, as a share, never dollars; ink, not a colour', async () => {
    showUsagePrices(1);
    form({ caps: SAMPLES, trayDeps: trayDeps({ initial: [file('a.png'), file('b.png'), file('c.png')] }) });
    await readyNames(3);
    expect(draft()).toHaveAccessibleDescription(/^Planning 6 pages uses .+\. Studying your 3 drawings first uses (?:about|less than) [\d.]+% of your usage\.$/);
    const line = document.getElementById(draft().getAttribute('aria-describedby')!)!;
    expect(line.className).toContain('comic-idea-cost');
    expect(document.body.textContent).not.toMatch(/\$|¢/);
  });

  it('own key for the read: its price in dollars, from the one price function over the drawings', async () => {
    form({ caps: { styleSamples: true, byok: true, admin: false }, trayDeps: trayDeps({ initial: [file('a.png'), file('b.png')] }) });
    await readyNames(2);
    const usd = estimateStyleRead([{ w: 1600, h: 1200 }, { w: 1600, h: 1200 }], { byok: true }).usd;
    expect(usd).toBeGreaterThan(0);
    expect(draft()).toHaveAccessibleDescription(new RegExp(`Studying your 2 drawings first uses about ${formatUsd(usd).replace(/[.*+?^${}()|[\]\\$]/g, '\\$&')}\\.$`));
  });

  it('no words yet: no price line, and neither start (the drawings alone do not start a comic)', async () => {
    form({ idea: '', caps: SAMPLES, trayDeps: trayDeps({ initial: [file('a.png')] }) });
    await readyNames(1);
    expect(screen.queryByText(/Studying your/)).toBeNull();
    expect(draft()).toBeDisabled();
    expect(stepByStep()).toBeDisabled();
  });

  it('while a drawing is getting ready the starts wait, and the help line says why', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    form({ caps: SAMPLES, trayDeps: trayDeps({ initial: [file('a.png')], prepare: async (f) => (await gate, prepared(f)) }) });
    await screen.findByText('Getting ready…');
    expect(screen.getByText(DRAWINGS_GETTING_READY)).toBeInTheDocument();
    expect(draft()).toBeDisabled();
    expect(stepByStep()).toBeDisabled();
    await act(async () => release());
    await readyNames(1);
    expect(draft()).toBeEnabled();
  });

  it('holds 8 of 10: the rest are left out and the tray says 8 is the most', async () => {
    const ten = Array.from({ length: 10 }, (_, i) => file(`d${i + 1}.png`));
    const props = form({ caps: SAMPLES, trayDeps: trayDeps({ initial: ten }) });
    await readyNames(8);
    expect(screen.getByRole('button', { name: 'Add my drawings' })).toBeDisabled();
    expect(screen.getByText('8 is the most')).toBeInTheDocument();
    fireEvent.click(draft());
    expect((props.onDraft as ReturnType<typeof vi.fn>).mock.calls[0][0]).toHaveLength(8);
  });

  it('a pasted picture goes to the drawings; pasted words stay words', async () => {
    form({ caps: SAMPLES, trayDeps: trayDeps() });
    fireEvent.paste(field(), { clipboardData: { files: [file('paste.png')], types: ['Files'] } });
    await readyNames(1);
    const words = fireEvent.paste(field(), { clipboardData: { files: [], types: ['text/plain'], getData: () => 'more words' } });
    expect(words).toBe(true); // not prevented: the browser pastes the words
  });

  it('a pending start freezes the tray with the form', () => {
    form({ pending: true, caps: SAMPLES, trayDeps: trayDeps() });
    expect(screen.getByRole('button', { name: 'Add my drawings' })).toBeDisabled();
  });
});
