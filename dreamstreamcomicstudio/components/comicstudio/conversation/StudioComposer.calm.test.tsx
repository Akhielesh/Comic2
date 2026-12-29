// The calmer composer for the young and simple voices (KID-3, docs/features/simple-creation.md § The right book): no
// quality chip, the same +, mic, Send as everyone, and the book's shape one row of + away ("Book shape", which opens the
// Format panel as Shape tiles). Quality stays reachable from 1024 px, where its chip is its only home: a row of +.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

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

import type { StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../shared/comic/doc';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import type { ComicStudioController } from '../useStudio';
import { StudioComposer } from './StudioComposer';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices } from './testing/fixtures';

const SIMPLE = { simple: true } as Partial<StudioCaps> as StudioCaps;
const YOUNG = { simple: true, youngCreator: true } as Partial<StudioCaps> as StudioCaps;
const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });
const DESKTOP = formFactorFor({ w: 1440, h: 900, coarse: false });

beforeEach(() => {
  window.localStorage.clear();
  showDollarPrices();
});
afterEach(() => {
  resetUsageStatus();
  cleanup();
});

const simpleDoc = (): ComicDoc => {
  const base = makeSampleDoc();
  return { ...base, format: { ...base.format, kind: 'comic', pageCount: 6 }, settings: { ...base.settings, voice: 'simple' } };
};

const renderAt = (ff: ReturnType<typeof formFactorFor>, studio: ComicStudioController) =>
  render(
    <FormFactorProvider value={ff}>
      <StudioComposer studio={studio} />
    </FormFactorProvider>
  );

const tools = () => document.querySelector('[data-composer-tools]') as HTMLElement;
const qualityChip = () => document.querySelector('[data-action="quality"]');
const CALM_PLUS = 'Add images, a script or research, or change the book shape and style';

describe('StudioComposer — the calm voices', () => {
  it('a simple voice on a desktop: no quality chip, the mic right after +, and Book shape and Quality in +', async () => {
    const studio = makeFakeStudio({ doc: simpleDoc(), caps: SIMPLE });
    renderAt(DESKTOP, studio);
    expect(qualityChip()).toBeNull();
    const buttons = within(tools()).getAllByRole('button');
    const plus = screen.getByRole('button', { name: CALM_PLUS });
    // The order never flips with the voice: a tool stays where the hand left it.
    expect(buttons.indexOf(screen.getByTestId('mic'))).toBeGreaterThan(buttons.indexOf(plus));
    expect(plus).toHaveAttribute('aria-haspopup', 'menu');

    fireEvent.click(plus);
    const options = within(screen.getByRole('menu', { name: 'Add to your message' })).getByRole('group', { name: 'Comic options' });
    const shape = within(options).getByRole('menuitem', { name: /^Book shape/ });
    expect(shape).toHaveTextContent('6-page comic');
    // From 1024 px the composer chip was quality's only home: it is a row here instead.
    expect(within(options).getByRole('menuitem', { name: /^Quality/ })).toBeInTheDocument();
    expect(within(options).getByRole('menuitem', { name: /^Art style/ })).toBeInTheDocument();
    fireEvent.click(shape);
    const panel = await screen.findByRole('dialog', { name: 'Book shape' });
    expect(within(panel).getByRole('radiogroup', { name: 'Length' })).toBeInTheDocument();
    expect(within(panel).getByRole('radiogroup', { name: 'Kind' })).toBeInTheDocument();
  });

  it('a young creator on a phone: no quality chip, + then the mic, Book shape in + (no Quality row: the header has it)', () => {
    const studio = makeFakeStudio({ caps: YOUNG });
    renderAt(PHONE, studio);
    expect(qualityChip()).toBeNull();
    const buttons = within(tools()).getAllByRole('button');
    expect(buttons.slice(0, 2)).toEqual([screen.getByRole('button', { name: CALM_PLUS }), screen.getByTestId('mic')]);
    fireEvent.click(screen.getByRole('button', { name: CALM_PLUS }));
    const options = within(screen.getByRole('menu', { name: 'Add to your message' })).getByRole('group', { name: 'Comic options' });
    expect(within(options).getByRole('menuitem', { name: /^Book shape/ })).toBeInTheDocument();
    expect(within(options).queryByRole('menuitem', { name: /^Quality/ })).toBeNull();
  });

  it('the balanced voice has the quality chip, and the mic after +', () => {
    renderAt(DESKTOP, makeFakeStudio({ caps: SIMPLE }));
    expect(qualityChip()).not.toBeNull();
    const buttons = within(tools()).getAllByRole('button');
    const plus = buttons.find((b) => /^Add images/.test(b.getAttribute('aria-label') || ''))!;
    expect(buttons.indexOf(screen.getByTestId('mic'))).toBeGreaterThan(buttons.indexOf(plus));
  });
});

describe('StudioComposer: the sheet of my own pictures', () => {
  it('opens above the message box, so the words being written stay in sight', async () => {
    const at = (top: number, bottom: number, left: number, right: number) => ({ left, right, top, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-composer-box') ? at(600, 740, 360, 1000) : at(700, 736, 380, 416);
    });
    try {
      renderAt(DESKTOP, makeFakeStudio({ caps: { styleSamples: true } as Partial<StudioCaps> as StudioCaps }));
      fireEvent.click(document.querySelector('[data-composer-tools] [aria-haspopup="menu"]')!);
      fireEvent.click(within(screen.getByRole('menu', { name: 'Add to your message' })).getByRole('menuitem', { name: /^From my comics and images/ }));
      const sheet = await screen.findByRole('dialog', { name: 'Use a look from…' });
      expect(parseFloat(sheet.style.top) + 240).toBeLessThanOrEqual(600);
    } finally {
      spy.mockRestore();
    }
  });
});
