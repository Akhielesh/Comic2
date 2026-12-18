// Gallery demo "The finish line" (fn-premiere): the "While it draws" card for a grown-up and a young creator, the Meet
// the cast page, "Your comic is ready" as a still frame, and the owner's End card after the premiere: dollars on an own
// key, a share of the usage on the allowance, and the kids' three with no Library and no price. Nothing is sent and
// nothing spends.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { castPlateMembers, bookComplete } from '../../../shared/comic/finish';
import { ComicStudioGallerySection } from '../../chat/ComponentGallery';
import { resetUsageStatus, showUsagePrices } from '../conversation/testing/fixtures';
import { PremiereGallery, premiereGalleryDoc } from './PremiereGallery';
import { PREMIERE_HEADING, premiereStillOf } from './PremiereLayer';

afterEach(() => {
  cleanup();
  resetUsageStatus();
  vi.restoreAllMocks();
});

const demo = (slot: string) => document.querySelector(`[data-premiere-demo="${slot}"]`) as HTMLElement;
const NO_DOLLARS = /\$\s?\d/;

describe('The finish line gallery demo', () => {
  it('is a finished comic: every page drawn, three cast members with sheets for the cast page', () => {
    const doc = premiereGalleryDoc();
    expect(bookComplete(doc)).toBe(true);
    expect(castPlateMembers(doc).map((m) => `${m.name}:${m.role}`)).toEqual(['Pip:Lead', 'Juno:Support', 'Moth:Companion']);
    expect(premiereStillOf(doc)?.path).toBe('gallery/premiere/cover.svg');
    expect(premiereStillOf(premiereGalleryDoc({ cover: false }))?.path).toBe('gallery/premiere/page-1.svg');
  });

  it('shows both cards, the cast page, the premiere and the three End cards, and spends nothing', () => {
    showUsagePrices();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<PremiereGallery />);

    // While it draws: a pick renames the demo's own comic, with Undo; the kids card asks who the book is for.
    const grown = within(demo('finishing')).getByRole('region', { name: 'While it draws' });
    const pick = within(grown).getByRole('button', { name: 'Lantern Night' });
    fireEvent.click(pick);
    expect(within(grown).getByRole('button', { name: 'Lantern Night' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Undo/ })).toBeInTheDocument();
    const kids = within(demo('finishing-kids')).getByRole('region', { name: 'While it draws' });
    expect(within(kids).getByLabelText('Who is it for?')).toBeInTheDocument();
    expect(kids.textContent).not.toMatch(/Library|Publish|\$|¢/);

    // The cast page: each figure from its sheet.
    const plate = within(demo('cast-page')).getByRole('img');
    expect(plate.getAttribute('aria-label')).toMatch(/Meet the cast/);
    expect(plate.querySelectorAll('[data-figure] image')).toHaveLength(3);

    // "Your comic is ready": the still, the title, one ink Read it.
    const layer = within(demo('premiere')).getByRole('dialog', { name: PREMIERE_HEADING });
    expect(layer.querySelector('[data-part="premiere-still"]')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
    expect(within(layer).getByText('The Lantern Fox')).toBeInTheDocument();
    expect(within(layer).getByRole('button', { name: 'Read it' })).toHaveAttribute('data-variant', 'default');
    expect(layer.querySelector('[data-variant="create"]')).toBeNull();

    // The End: dollars on an own key, a share of the usage on the allowance, the kids' three with no price.
    const ownKey = within(demo('end-own-key')).getByRole('button', { name: /Make a cover · / });
    expect(ownKey.textContent).toMatch(/\$\d/);
    expect(ownKey.className).not.toMatch(/--ds-(hue|accent|spark)/);
    fireEvent.click(ownKey);
    const allowance = demo('end-allowance');
    expect(within(allowance).getByRole('button', { name: /Make a cover · / }).textContent).toMatch(/usage/);
    expect(allowance.textContent).not.toMatch(NO_DOLLARS);
    expect(within(allowance).getByRole('button', { name: /Publish to the Library/ })).toBeInTheDocument();
    const young = demo('end-young');
    const steps = young.querySelector('[data-part="premiere-steps"]') as HTMLElement;
    expect(steps).toHaveAttribute('data-kids');
    // A young creator hears it first: the young done chips' order (chipPolicy doneSteps).
    expect(within(steps).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Read to me', 'Read it again', 'Make another']);
    expect(young.textContent).not.toMatch(/Library|Publish|cover|\$|¢/i);

    // Nothing reached the server (no price sheet read, no spend).
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('is listed in the Comic Studio gallery section', async () => {
    render(<ComicStudioGallerySection />);
    await waitFor(() => expect(screen.getByTestId('premiere-gallery')).toBeInTheDocument(), { timeout: 15_000 });
  }, 20_000);
});
