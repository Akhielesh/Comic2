// Gallery demo "Read the plan" (dr-storyboard): a planned page in pencil with its beats and lettered lines, a tapped
// caption opening its panel sheet, and the last page's one estimate and Approve in ink, in dollars on an own key and as a
// share of the usage on the allowance. Nothing is sent and nothing spends.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { ComicStudioGallerySection } from '../../chat/ComponentGallery';
import { resetUsageStatus, showUsagePrices } from '../conversation/testing/fixtures';
import { StoryboardGallery, storyboardGalleryDoc } from './StoryboardGallery';
import { storyboardOffered } from './storyboardModel';

afterEach(() => {
  cleanup();
  resetUsageStatus();
  vi.restoreAllMocks();
});

describe('Read the plan gallery demo', () => {
  it('is a planned comic, not drawn: the storyboard is offered for it', () => {
    const doc = storyboardGalleryDoc();
    expect(doc.pages.every((p) => p.render.status === 'none' && !p.render.asset)).toBe(true);
    expect(storyboardOffered(doc)).toBe(true);
  });

  it('shows the planned page in pencil, opens a tapped panel, and quotes once per end page in ink', () => {
    // The person's usage status is already known (the header meter read it), as in the app.
    showUsagePrices();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<StoryboardGallery />);
    // Outside the reader, the demo carries the reader's token set (ink on paper, the sheet's glass) itself.
    const root = screen.getByTestId('storyboard-gallery');
    expect(root.hasAttribute('data-reader-root')).toBe(true);
    const page = screen.getByTestId('storyboard-page');
    expect(page.closest('[data-reader-root]')).toBe(root);
    expect(page.querySelector('[data-wireframe-tone="pencil"]')).toBeTruthy();
    expect((page.textContent ?? '').replace(/\s+/g, '')).toContain('THEIRSISHUGE.');
    expect(page.innerHTML).not.toMatch(/--ds-(hue|accent|spark|art)/);

    // The sheet starts on panel 2 without taking the focus (nobody tapped it: the Gallery's own focus stays put); a tapped
    // caption opens its own panel with the focus, as in the reader; Change this panel only says what it would do.
    const first = screen.getByRole('dialog', { name: 'Page 1, panel 2' });
    expect(first).toBeInTheDocument();
    expect(first.contains(document.activeElement)).toBe(false);
    fireEvent.click(page.querySelector('[data-storyboard-panel="1:3"]') as HTMLElement);
    const sheet = screen.getByRole('dialog', { name: 'Page 1, panel 3' });
    expect(sheet.contains(document.activeElement)).toBe(true);
    expect(sheet.textContent).toContain('Ada: Ours is braver.');
    fireEvent.click(within(sheet).getByTestId('storyboard-change-panel'));
    expect(screen.getByRole('status').textContent).toContain('“Page 1, panel 3:”');

    // The last page, twice: dollars on an own key, a share of the usage on the allowance; Approve in ink both times.
    const ends = screen.getAllByTestId('storyboard-end');
    expect(ends).toHaveLength(2);
    const [ownKey, allowance] = ends;
    expect(within(ownKey).getAllByTestId('storyboard-estimate')).toHaveLength(1);
    expect(within(ownKey).getByTestId('storyboard-estimate').textContent).toMatch(/\$\d/);
    expect(within(allowance).getByTestId('storyboard-estimate').textContent).toMatch(/of your usage/);
    expect(allowance.textContent).not.toMatch(/\$\s?\d/);
    for (const end of ends) {
      const approve = within(end).getByRole('button', { name: 'Approve & render all' });
      expect(approve.className).not.toMatch(/--ds-(hue|accent|spark)/);
      fireEvent.click(approve);
    }
    // Nothing reached the server (no price sheet read, no spend).
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('is listed in the Comic Studio gallery section', async () => {
    render(<ComicStudioGallerySection />);
    await waitFor(() => expect(screen.getByTestId('storyboard-gallery')).toBeInTheDocument(), { timeout: 15_000 });
  }, 20_000);
});
