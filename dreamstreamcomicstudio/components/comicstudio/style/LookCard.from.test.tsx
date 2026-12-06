// @vitest-environment jsdom
// The Look card's sample strip after "Use a look from…" (STY-4; style-from-drawings.md § Reuse and refusals): a drawing
// that came from another comic says "From: Sky Lanterns" under it and in its name, an upload says nothing, and the strip
// ends with the opener for "Use a look from…", which opens the sheet on My comics without a single request. Flag off:
// no opener and no sheet. Synthetic data only.
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc, RefAsset, StyleProfile } from '../../../shared/comic/doc';
import { STYLE_MEASURES } from '../../../shared/comic/style/fingerprint';
import { profileKeyOf } from '../../../shared/comic/style/sampleSet';
import { makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { makeFakeStudio } from '../conversation/testing/fixtures';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { LookCard } from './LookCard';

afterEach(cleanup);

const ON: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true };
const SKY_ITEM = 'comic:sky:u/owner1/p/sky/refs/dragon.webp';
const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, photo: false, ...extra });
const REFS = [
  drawing('u/style/d1.png', { addedBy: 'library', provenance: { kind: 'comic', projectId: 'sky', title: 'Sky Lanterns', item: SKY_ITEM } }),
  drawing('u/style/d2.png'),
  drawing('u/style/d3.png')
];
const measured = (): StyleProfile => {
  const centre = Object.fromEntries(STYLE_MEASURES.map((k) => [k, 0.4])) as StyleProfile['centre'];
  const bands = Object.fromEntries(STYLE_MEASURES.map((k) => [k, [0.3, 0.5]])) as StyleProfile['bands'];
  return { v: 1, key: profileKeyOf(REFS), status: 'measured', at: 1, samples: REFS.map((r) => r.path), bands, centre, palette: ['#d23c3c'] };
};
const comic = (): ComicDoc =>
  makeSampleDoc((d) => {
    d.style = { ...d.style, status: 'drafted', refs: REFS, lead: 'samples', profile: measured() };
    d.pages = [];
  });

describe('LookCard: where a drawing came from', () => {
  it('"From: Sky Lanterns" under a drawing adopted from another comic, nothing under an upload', () => {
    render(<LookCard studio={makeFakeStudio({ doc: comic(), caps: ON })} />);
    const strip = screen.getByRole('list', { name: 'The drawings I learn from' });
    const from = strip.querySelectorAll('[data-slot="look-from"]');
    expect([...from].map((n) => n.textContent)).toEqual(['From: Sky Lanterns']);
    // The words are in the picture's name for a screen reader (the visible line is hidden from it, not said twice).
    expect(within(strip).getByRole('img', { name: 'Drawing 1, from Sky Lanterns' })).toBeInTheDocument();
    expect(within(strip).getByRole('img', { name: 'Drawing 2' })).toBeInTheDocument();
    expect(from[0]).toHaveAttribute('aria-hidden', 'true');
  });

  it('the strip ends with "Use a look from…", which opens the sheet on My comics and asks for nothing', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(
      <FormFactorProvider value={formFactorFor({ w: 1440, h: 900 })}>
        <LookCard studio={makeFakeStudio({ doc: comic(), caps: ON })} />
      </FormFactorProvider>
    );
    const opener = screen.getByRole('button', { name: 'Use a look from…' });
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Use a look from…' });
    expect(within(dialog).getByRole('tab', { name: 'My comics' })).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByText('No other comics yet')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('flag off: no opener and no sheet', () => {
    const { container } = render(<LookCard studio={makeFakeStudio({ doc: comic(), caps: DEFAULT_CAPS })} />);
    expect(container.innerHTML).toBe('');
    expect(screen.queryByRole('button', { name: 'Use a look from…' })).toBeNull();
  });
});
