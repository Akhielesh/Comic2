// Extras (A2 fix notes 6-7): an extra is described in words until it has a sheet, and a ready sheet is attached on every
// page it appears on; an extra Object's is not (prompts.ts castReferences skips an extra object on pages), so it says that
// instead, in the tab's own word ("Object", never "prop"). Their card says it in three words and their own page says it in
// full; nothing on the wall offers to draw one, and their own page does.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { CastTab } from './CastTab';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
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

describe('CastTab extras copy', () => {
  it('says an extra is described in words until it has a picture, and that a drawn one is used on its pages', () => {
    const doc = makeSampleDoc();
    render(<CastTab studio={makeStudio(doc)} doc={doc} />);
    const vendor = screen.getByRole('article', { name: 'Vendor' });
    expect(within(vendor).getByText('Described in words')).toBeInTheDocument();
    expect(vendor.textContent).not.toMatch(/\bprop/i);
    expect(within(vendor).queryByRole('button', { name: /Draw/ })).toBeNull();
    // A lead keeps its own note.
    expect(within(screen.getByRole('article', { name: 'Arjun' })).queryByText('Described in words')).toBeNull();
    fireEvent.click(within(vendor).getByRole('button', { name: 'Open Vendor' }));
    expect(screen.getByText('Extras are described in words until they have a picture. Once drawn, it is used on every page they are on.')).toBeInTheDocument();
    expect(within(screen.getByTestId('character-page')).getByRole('button', { name: 'Draw the picture' })).toBeInTheDocument();
  });

  it('an Object extra says it is never shown to pages as a picture, in the tab’s own word', () => {
    const doc = makeSampleDoc();
    doc.cast = doc.cast.map((c) => (c.name === 'Vendor' ? { ...c, name: 'Saffron tin', kind: 'object' as const } : c));
    render(<CastTab studio={makeStudio(doc)} doc={doc} />);
    const tin = screen.getByRole('article', { name: 'Saffron tin' });
    expect(within(tin).getByTestId('cast-kind')).toHaveTextContent('Object');
    expect(tin.textContent).not.toMatch(/\bprop/i);
    fireEvent.click(within(tin).getByRole('button', { name: 'Open Saffron tin' }));
    expect(screen.getByText('Extra objects are described in words on pages, never with a picture. Make it Support to use one.')).toBeInTheDocument();
    expect(screen.queryByText(/used on every page/)).toBeNull();
  });
});
