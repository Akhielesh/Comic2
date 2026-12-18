// VIS-3 on a phone: the pin card at the foot of the screen never grows past what is visible above the keyboard (a
// landscape phone with the keyboard up keeps about 150 px), scrolls inside, and lays its suggestions in one sideways
// row when that view is short. The keyboard is a stand-in here (useKeyboardInset); synthetic comic only.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities';
import { makeStudio } from '../../board/__fixtures__/sampleDoc';
import type { KeyboardInset } from '../../mobile/useKeyboardInset';
import { PinComposer } from './PinComposer';
import { pinsDemoDoc } from './PinGallery';

const inset = vi.hoisted(() => ({ now: { kb: 0, appH: 0 } as KeyboardInset }));
vi.mock('../../mobile/useKeyboardInset', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../mobile/useKeyboardInset')>();
  const useKeyboardInset = () => inset.now;
  return { ...real, useKeyboardInset, default: useKeyboardInset };
});

afterEach(() => {
  cleanup();
  inset.now = { kb: 0, appH: 0 };
});

const phoneCard = () => {
  const doc = pinsDemoDoc('one');
  const page = doc.pages[0];
  render(<PinComposer studio={makeStudio(doc, { caps: { ...DEFAULT_CAPS, byok: true } })} doc={doc} page={page} pin={page.pins![0]} byok phone onClose={() => undefined} />);
  return screen.getByTestId('pin-composer');
};

describe('the pin card on a phone', () => {
  it('a landscape phone with the keyboard up: capped to the view above the keyboard, scrolls inside, suggestions in one row', () => {
    inset.now = { kb: 220, appH: 170, open: true };
    const card = phoneCard();
    expect(card.style.bottom).toBe('220px');
    expect(card.style.maxHeight).toBe('calc(170px - var(--sa-bottom-eff,0px) - 16px)');
    expect(card.className).toContain('overflow-y-auto');
    expect(card.getAttribute('data-short')).toBe('true');
    const chips = screen.getByTestId('pin-chips');
    expect(chips.className).toContain('flex-nowrap');
    expect(chips.className).toContain('overflow-x-auto');
    for (const chip of screen.getAllByTestId('pin-chip')) expect(chip.className).toContain('shrink-0');
  });

  it('a portrait phone keeps its wrapped suggestions, and is still capped to what is visible', () => {
    inset.now = { kb: 300, appH: 520, open: true };
    const card = phoneCard();
    expect(card.style.maxHeight).toBe('calc(520px - var(--sa-bottom-eff,0px) - 16px)');
    expect(card.hasAttribute('data-short')).toBe(false);
    expect(screen.getByTestId('pin-chips').className).toContain('flex-wrap');
    cleanup();
    // Before the view is measured: never taller than the dynamic viewport.
    inset.now = { kb: 0, appH: 0 };
    expect(phoneCard().style.maxHeight).toBe('calc(100dvh - var(--sa-bottom-eff,0px) - 16px)');
  });
});
