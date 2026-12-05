// The calmer composer for the young and simple voices (KID-3, docs/features/simple-creation.md § The right book): no
// Quality or Format chip, the mic first among the tools, and the book's shape one row of + away ("Book shape", which
// opens the Format panel as Shape tiles). Quality stays reachable from 1024 px, where its chip was its only home. The
// balanced voice keeps today's row.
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
import { StudioComposer, plusName } from './StudioComposer';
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
const chipNames = () => {
  const strip = screen.queryByRole('toolbar', { name: 'Comic options' });
  return strip ? within(strip).queryAllByRole('button').map((b) => b.getAttribute('aria-label') || b.textContent || '') : [];
};

describe('StudioComposer — the calm voices', () => {
  it('a simple voice on a desktop: no Quality or Format chip, the mic before +, and Book shape and Quality in +', async () => {
    const studio = makeFakeStudio({ doc: simpleDoc(), caps: SIMPLE });
    renderAt(DESKTOP, studio);
    expect(chipNames().some((n) => /^Quality/.test(n))).toBe(false);
    expect(chipNames().some((n) => /^Format/.test(n))).toBe(false);
    expect(chipNames().some((n) => /Art style/.test(n))).toBe(true);
    // The mic first among the tools, in the DOM (Tab follows what you see).
    const buttons = within(tools()).getAllByRole('button');
    const plus = screen.getByRole('button', { name: plusName({ researchInMenu: false, optionsInMenu: false }, true) });
    expect(buttons.indexOf(screen.getByTestId('mic'))).toBeLessThan(buttons.indexOf(plus));
    expect(plus).toHaveAccessibleName('Add images or a script, or change the book shape');
    expect(plus).toHaveAttribute('aria-haspopup', 'menu');

    fireEvent.click(plus);
    const options = within(screen.getByRole('menu', { name: 'Add to your message' })).getByRole('group', { name: 'Comic options' });
    const shape = within(options).getByRole('menuitem', { name: /^Book shape/ });
    expect(shape).toHaveTextContent('6-page comic');
    // From 1024 px the composer chip was quality's only home: it is a row here instead.
    expect(within(options).getByRole('menuitem', { name: /^Quality/ })).toBeInTheDocument();
    expect(within(options).queryByRole('menuitem', { name: /^Art style/ })).toBeNull();
    fireEvent.click(shape);
    const panel = await screen.findByRole('dialog', { name: 'Book shape' });
    expect(within(panel).getByRole('radiogroup', { name: 'Length' })).toBeInTheDocument();
    expect(within(panel).getByRole('radiogroup', { name: 'Kind' })).toBeInTheDocument();
  });

  it('a young creator on a phone: no Quality or Format chip, the mic first, Book shape in + (no Quality row: the header has it)', () => {
    const studio = makeFakeStudio({ caps: YOUNG });
    renderAt(PHONE, studio);
    expect(chipNames().some((n) => /^Quality|^Format/.test(n))).toBe(false);
    const buttons = within(tools()).getAllByRole('button');
    expect(buttons[0]).toBe(screen.getByTestId('mic'));
    fireEvent.click(screen.getByRole('button', { name: 'Add images, a script or research, or change the book shape' }));
    const options = within(screen.getByRole('menu', { name: 'Add to your message' })).getByRole('group', { name: 'Comic options' });
    expect(within(options).getByRole('menuitem', { name: /^Book shape/ })).toBeInTheDocument();
    expect(within(options).queryByRole('menuitem', { name: /^Quality/ })).toBeNull();
  });

  it('the balanced voice keeps today’s row: Quality and Format chips, the mic after +', () => {
    renderAt(DESKTOP, makeFakeStudio({ caps: SIMPLE }));
    expect(chipNames().some((n) => /^Quality/.test(n))).toBe(true);
    expect(chipNames().some((n) => /^Format/.test(n))).toBe(true);
    const buttons = within(tools()).getAllByRole('button');
    const plus = buttons.find((b) => /^Add images/.test(b.getAttribute('aria-label') || ''))!;
    expect(buttons.indexOf(screen.getByTestId('mic'))).toBeGreaterThan(buttons.indexOf(plus));
  });
});
