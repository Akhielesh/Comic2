// @vitest-environment jsdom
// Same hand Gallery demos (Settings → Gallery → Comic Studio): the Style check passed and missed (side by side and the
// phone's wipe), Same hand / Drifting tiles (Redraw closer in Exactly only), and a figure used exactly as drawn; each
// live on a local copy (nothing is sent, no network). Synthetic doodles only.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetUsageStatus, showUsagePrices } from '../conversation/testing/fixtures';
import { SameHandGallery } from './SameHandGallery';

beforeEach(() => showUsagePrices(2));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetUsageStatus();
});

/** A demo by its caption. */
const demo = (title: RegExp) => screen.getAllByText(title).find((el) => el.tagName === 'FIGCAPTION')!.closest('figure')!;

describe('SameHandGallery', () => {
  it('shows pass, miss, the phone’s wipe, the tiles and an adopted figure without a network call or a dollar', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { container } = render(<SameHandGallery />);
    const passed = demo(/^The Style check, page 1 drawn again closer and passing/);
    expect(within(passed).getByRole('status')).toHaveTextContent('Page 1 now reads as the same hand as your drawings.');
    // Nothing more to redraw: Keep going is the one way on (the rest waits for it, never runs alone).
    expect(within(passed).queryByRole('button', { name: /^Redraw/ })).toBeNull();
    expect(within(passed).getByRole('button', { name: 'Keep going' })).toBeInTheDocument();
    const missed = demo(/^The Style check, page 1 missed/);
    expect(within(missed).getByRole('button', { name: /^Redraw page 1 closer/ })).toBeInTheDocument();
    expect(within(demo(/^On a phone/)).getByRole('slider', { name: 'Compare your drawings and page 1' })).toHaveAttribute('aria-valuetext', '50% your drawings, 50% page 1');
    expect(demo(/^A page that reads as the same hand/).querySelector('[data-slot="page-style-word"]')).toHaveTextContent('Same hand');
    // What moved, and the way back, open from the tile's own "What drifted".
    const exact = within(demo(/^Drifting in Exactly/));
    fireEvent.click(exact.getByTestId('what-drifted'));
    expect(exact.getByRole('button', { name: /^Redraw closer to your drawings/ })).toBeInTheDocument();
    const inspired = within(demo(/^Drifting in Inspired/));
    fireEvent.click(inspired.getByTestId('what-drifted'));
    expect(inspired.queryByRole('button', { name: /Redraw closer/ })).toBeNull();
    expect(within(demo(/^Characters in your drawings/)).getByText('Pip · Drawn by you: used exactly as drawn')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\$/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('Keep going settles the missed check on the local copy; Someone new uses the other figure, and Undo takes it back', async () => {
    render(<SameHandGallery />);
    const missed = demo(/^The Style check, page 1 missed/);
    await act(async () => {
      fireEvent.click(within(missed).getByRole('button', { name: 'Keep going' }));
    });
    expect(within(missed).queryByRole('button', { name: 'Keep going' })).toBeNull();
    const figures = demo(/^Characters in your drawings/);
    await act(async () => {
      fireEvent.click(within(figures).getByRole('button', { name: 'Someone new' }));
    });
    expect(within(figures).getByText('Someone new · Drawn by you: used exactly as drawn')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    expect(within(figures).queryByText('Someone new · Drawn by you: used exactly as drawn')).toBeNull();
    expect(within(figures).getByText('Pip · Drawn by you: used exactly as drawn')).toBeInTheDocument();
  });
});
