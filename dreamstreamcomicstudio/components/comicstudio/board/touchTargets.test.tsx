// Device-matrix follow-ups (ui-findings 2026-10-29, P2-BOARD): hover-only and sub-44 px controls on the
// Style and Cast tabs. Touch (pointer: coarse) gets visible 44 px controls; fine pointers keep the
// compact hover-revealed look (the desktop look is unchanged).

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { CastTab } from './CastTab';
import { StyleTab } from './StyleTab';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
  // The platform library is unavailable in tests: every surface falls back to procedural art.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('offline');
    })
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const touch = formFactorFor({ w: 882, h: 1104, coarse: true });
const mouse = formFactorFor({ w: 1440, h: 900, coarse: false });

const renderStyle = (ff: typeof touch) => {
  const doc = makeSampleDoc();
  render(
    <FormFactorProvider value={ff}>
      <StyleTab studio={makeStudio(doc)} doc={doc} />
    </FormFactorProvider>
  );
  return doc;
};

describe('StyleTab palette and "Never" chips', () => {
  it('each palette colour is one wide button; its Remove is a labelled button, never a hover-revealed dot', () => {
    const doc = renderStyle(touch);
    const palette = screen.getByRole('group', { name: 'Palette' });
    const bars = within(palette).getAllByRole('button', { name: /^Change / });
    expect(bars.length).toBe(doc.style.palette!.length);
    for (const b of bars) expect(b.className).toContain('w-full');
    expect(palette.querySelector('.hover-reveal')).toBeNull();
    fireEvent.click(bars[0]);
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
  });

  it('a "Never" chip’s remove button is 44 px square on touch, inside its own chip (its hit area never reaches the field below)', () => {
    renderStyle(touch);
    const b = within(screen.getByRole('group', { name: 'Never' })).getByRole('button', { name: /^Allow / });
    expect(b.className).toContain('coarse:h-11');
    expect(b.className).toContain('coarse:w-11');
  });
});

describe('CastTab', () => {
  it('on a character’s page the details still to add are 44 px tall on touch', () => {
    const doc = makeSampleDoc();
    render(
      <FormFactorProvider value={touch}>
        <CastTab studio={makeStudio(doc)} doc={doc} />
      </FormFactorProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open Maya' }));
    for (const b of within(screen.getByRole('group', { name: 'Add a detail' })).getAllByRole('button')) expect(b.className).toContain('coarse:h-11');
  });
});
