// @vitest-environment jsdom
// Same hand on the page tiles (style-from-drawings.md § Same hand), on a synthetic samples-led comic: a checked page
// reads "Same hand" or "Drifting" as a word plus an icon in its header (never colour alone, and away from every price);
// a drifting page says what moved and, in Exactly only, offers an ink [Redraw closer to your drawings · ≈x] that sends
// the page's own quote and the flags (never automatic); Inspired shows the words only; the flag off shows nothing; a
// compact card (a phone's two columns) shows the word too, and "What drifted" opens the note and Redraw closer.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc, QcStyle, RefAsset } from '../../../shared/comic/doc';
import { PageCard, PagesTab } from './PagesTab';
import { pageDrawUsd } from './boardModel';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';

const ON: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true, byok: true };
const drawing = (path: string): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, photo: false });
const MISS: QcStyle = { fit: { score: 0.5, flags: ['thin_lines', 'shading'] }, sameHand: 0.4 };
const PASS: QcStyle = { fit: { score: 0.9, flags: [] }, sameHand: 0.85 };

const comic = (style: QcStyle, strength: 'exact' | 'inspired' = 'exact'): ComicDoc =>
  makeSampleDoc((d) => {
    d.style = { ...d.style, refs: [drawing('u/style/d1.png'), drawing('u/style/d2.png')], lead: 'samples', strength };
    d.pages = d.pages.map((p) => (p.id === 'pg_1' ? { ...p, render: { ...p.render, qc: { score: 0.8, issues: [], checkedAt: 1, style } } } : p));
  });

const card = (n: number) => screen.getByRole('article', { name: `Page ${n}` });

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
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('PagesTab: Same hand', () => {
  it('Drifting in Exactly: the word in the header, what moved, and Redraw closer with the page’s quote', async () => {
    const doc = comic(MISS);
    const studio = makeStudio(doc, { caps: ON });
    render(<PagesTab studio={studio} doc={doc} />);
    const tile = card(1);
    const word = tile.querySelector('[data-slot="page-style-word"]') as HTMLElement;
    expect(word).toHaveTextContent('Drifting');
    expect(word.closest('header')).not.toBeNull();
    expect(word.querySelector('svg')).not.toBeNull();
    fireEvent.click(within(tile).getByRole('button', { name: 'What drifted' }));
    expect(within(tile).getByText('Lines are thinner than yours; added shading; colours match.')).toBeInTheDocument();
    const usd = pageDrawUsd(doc, 'pg_1', true);
    const redraw = within(tile).getByRole('button', { name: /^Redraw closer to your drawings on page 1, ≈ \$/ });
    // Ink only: the button and its price carry no status colour.
    expect(redraw.closest('[data-line="style"]')?.innerHTML).not.toMatch(/--ds-(success|warning)-text/);
    await act(async () => {
      fireEvent.click(redraw);
    });
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', pageIds: ['pg_1'], force: true, includeCover: false, styleNote: ['thin_lines', 'shading'], quotedUsd: usd });
    // Other tiles the check never read have no word.
    expect(card(2).querySelector('[data-slot="page-style-word"]')).toBeNull();
  });

  it('Same hand: the word, nothing to redraw', () => {
    const doc = comic(PASS);
    render(<PagesTab studio={makeStudio(doc, { caps: ON })} doc={doc} />);
    expect(card(1).querySelector('[data-slot="page-style-word"]')).toHaveTextContent('Same hand');
    expect(within(card(1)).queryByRole('button', { name: /Redraw closer/ })).toBeNull();
  });

  it('Inspired: the words only, never a Redraw closer', () => {
    const doc = comic(MISS, 'inspired');
    render(<PagesTab studio={makeStudio(doc, { caps: ON })} doc={doc} />);
    expect(card(1).querySelector('[data-slot="page-style-word"]')).toHaveTextContent('Drifting');
    fireEvent.click(within(card(1)).getByRole('button', { name: 'What drifted' }));
    expect(within(card(1)).getByText('Lines are thinner than yours; added shading; colours match.')).toBeInTheDocument();
    expect(within(card(1)).queryByRole('button', { name: /Redraw closer/ })).toBeNull();
  });

  it('the flag off: no word at all', () => {
    const doc = comic(MISS);
    render(<PagesTab studio={makeStudio(doc, { caps: { ...DEFAULT_CAPS, byok: true } })} doc={doc} />);
    expect(document.querySelector('[data-slot="page-style-word"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /Redraw closer/ })).toBeNull();
  });

  it('a compact card shows the word, and What drifted opens the note and Redraw closer (a disclosure)', async () => {
    const doc = comic(MISS);
    const studio = makeStudio(doc, { caps: ON });
    render(<PageCard studio={studio} doc={doc} page={doc.pages[0]} selected={false} onToggleSelect={() => undefined} byok compact />);
    const word = document.querySelector('[data-slot="page-style-word"]') as HTMLElement;
    expect(word).toHaveTextContent('Drifting');
    expect(word.querySelector('.sr-only')).toBeNull();
    // Closed: the note and the button wait behind the disclosure.
    const more = screen.getByRole('button', { name: 'What drifted' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Lines are thinner than yours; added shading; colours match.')).toBeNull();
    expect(screen.queryByRole('button', { name: /Redraw closer/ })).toBeNull();
    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    const note = screen.getByText('Lines are thinner than yours; added shading; colours match.');
    expect(more.getAttribute('aria-controls')).toBe(note.closest('[data-line="style"]')!.id);
    const closer = screen.getByTestId('redraw-closer');
    const usd = pageDrawUsd(doc, 'pg_1', true);
    await act(async () => {
      fireEvent.click(closer);
    });
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_pages', pageIds: ['pg_1'], force: true, includeCover: false, styleNote: ['thin_lines', 'shading'], quotedUsd: usd });
  });

  it('a compact card of a page in the same hand has no disclosure', () => {
    const doc = comic(PASS);
    render(<PageCard studio={makeStudio(doc, { caps: ON })} doc={doc} page={doc.pages[0]} selected={false} onToggleSelect={() => undefined} byok compact />);
    expect(document.querySelector('[data-slot="page-style-word"]')).toHaveTextContent('Same hand');
    expect(screen.queryByRole('button', { name: 'What drifted' })).toBeNull();
  });
});
