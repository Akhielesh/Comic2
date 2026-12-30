// @vitest-environment jsdom
// The Gallery's Studio Originals as looks demos (STY-5): a Library card's one row of actions whose "Use this look" opens
// the sheet ([New comic], the newest 6 comics, More…) on each screen and in either direction; the End card's look
// actions; the Look card of an Original alone and mixed with the person's drawings (a swap and Only my drawings work on
// the local copy); and the presets' Use this look. Not one demo makes a request of its own, and none shows a price
// beside an adoption. Synthetic data only.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ORIGINAL_STYLE_KITS } from '../../../shared/comic/originalStyles';
import { resetToastsForTests } from '../../ds/Toast';
import { resetUsageStatus, showDollarPrices } from '../conversation/testing/fixtures';
import { OriginalLooksGallery } from './OriginalLooksGallery';

const KIT = ORIGINAL_STYLE_KITS['glass-hills'];

let fetchSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  showDollarPrices();
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no requests in the Gallery'));
});
afterEach(() => {
  cleanup();
  act(() => resetToastsForTests());
  fetchSpy.mockRestore();
  resetUsageStatus();
});

const pick = (group: string, name: string) => fireEvent.click(within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name }));
const slot = (root: HTMLElement, name: string) => root.querySelector<HTMLElement>(`[data-slot="${name}"]`)!;

describe('OriginalLooksGallery', () => {
  it('the card’s one row of actions opens the sheet on every screen and in either direction', async () => {
    const { container } = render(<OriginalLooksGallery />);
    const showcase = slot(container, 'use-look-showcase');
    const row = showcase.querySelector('[data-look-actions]')!;
    expect(within(row as HTMLElement).getAllByRole('button').map((b) => b.textContent)).toEqual(['Start a comic like this', 'Use this look']);
    for (const screenName of ['Phone 320', 'Sideways', 'Tablet', 'Desktop']) {
      pick('Screen', screenName);
      fireEvent.click(screen.getByRole('button', { name: `Use the look of ${KIT.title}` }));
      const sheet = await screen.findByRole('dialog', { name: `Use the look of ${KIT.title}` });
      const rows = within(sheet).getAllByRole('button').filter((b) => b.hasAttribute('data-use-look-row'));
      // New comic, the newest 6, More….
      expect(rows[0]).toHaveTextContent('New comic');
      expect(rows.slice(1, 7).map((r) => r.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('Sky Lanterns')]));
      expect(rows.at(-1)).toHaveTextContent('More…');
      fireEvent.keyDown(sheet, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog', { name: `Use the look of ${KIT.title}` })).toBeNull());
    }
    pick('Direction', 'Right to left');
    expect(slot(container, 'use-look-showcase').querySelector('[dir="rtl"]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: `Use the look of ${KIT.title}` }));
    const sheet = await screen.findByRole('dialog', { name: `Use the look of ${KIT.title}` });
    fireEvent.click(within(sheet).getByRole('button', { name: /Sky Lanterns/ }));
    expect(await screen.findByText('Here “Sky Lanterns” opens and the look is added, free, with Undo.')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('the End card offers the look’s two actions, named for the book, and nothing navigates', () => {
    const { container } = render(<OriginalLooksGallery />);
    const end = slot(container, 'original-end-card').querySelector<HTMLElement>('[data-reader-root]')!;
    expect(within(end).getByRole('link', { name: `Start a comic like ${KIT.title}` })).toBeInTheDocument();
    expect(within(end).getByRole('link', { name: `Use the look of ${KIT.title}` })).toBeInTheDocument();
    expect(within(end).queryByText(/Make comics like this/)).toBeNull();
  });

  it('the Look card alone and mixed: crops and From:, a swap, Mix them and Only my drawings, all free', async () => {
    const { container } = render(<OriginalLooksGallery />);
    const alone = slot(container, 'original-kit-only');
    expect(within(alone).getByText(`From: ${KIT.title}`)).toBeInTheDocument();
    expect(within(alone).getByRole('list', { name: `What the look of ${KIT.title} is taken from` })).toBeInTheDocument();

    const mixed = slot(container, 'original-mixed');
    fireEvent.click(within(mixed).getByRole('button', { name: `Colour from ${KIT.title}. Use your drawings instead` }));
    await waitFor(() => expect(within(mixed).getByRole('button', { name: `Colour from your drawings. Use ${KIT.title} instead` })).toBeInTheDocument());
    fireEvent.click(within(mixed).getByRole('button', { name: 'Only my drawings' }));
    await waitFor(() => expect(within(mixed).queryByText(`From: ${KIT.title}`)).toBeNull());
    for (const el of [alone, mixed]) expect(el.querySelector('[data-mix-offer]')?.textContent ?? '').not.toMatch(/\$|¢/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('the presets’ Use this look sets the look with its sample picture, free, with Undo', async () => {
    const { container } = render(<OriginalLooksGallery />);
    const presets = slot(container, 'original-presets');
    expect(within(presets).getByText('The look is Modern heroic, in words only.')).toBeInTheDocument();
    fireEvent.click(within(presets).getByRole('button', { name: 'Use the look of Noir ink' }));
    expect(await within(presets).findByText('The look is Noir ink, with its sample picture in Style.')).toBeInTheDocument();
    expect(within(presets).getByText(/in use/)).toBeInTheDocument();
    expect(await screen.findByText('Added the look of Noir ink · free')).toBeInTheDocument();
    expect(presets.textContent).not.toMatch(/\$|¢/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
