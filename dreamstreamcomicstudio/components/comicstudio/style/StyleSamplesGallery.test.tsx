// @vitest-environment jsdom
// "Your drawings lead" Gallery demos (Settings → Gallery → Comic Studio): the tile before and while the drawings lead,
// empty, and the composer's nudge; the Look card in each state; each live on a local copy (nothing is sent, no
// network). Synthetic doodles and made-up words only.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetUsageStatus, showUsagePrices } from '../conversation/testing/fixtures';
import { StyleSamplesGallery } from './StyleSamplesGallery';

// The person's usage status is already known (the header meter read it), as in the app.
beforeEach(() => showUsagePrices(2));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetUsageStatus();
});

describe('StyleSamplesGallery', () => {
  it('shows each state, and Draw like these leads on the local copy without a network call', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    render(<StyleSamplesGallery />);
    expect(screen.getByRole('heading', { name: '3 drawings in Style' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Led by your drawings (2)' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your drawings' })).toBeInTheDocument();
    expect(screen.getByText('Draw my comic like these drawings?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Draw like these' }));
    expect(screen.getByRole('heading', { name: 'Led by your drawings (3)' })).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('the nudge moves the sent drawings and steps aside', async () => {
    render(<StyleSamplesGallery />);
    fireEvent.click(screen.getByRole('button', { name: 'Use my drawings' }));
    await waitFor(() => expect(screen.getByText('Moved 2 drawings to Style. They lead the look now.')).toBeInTheDocument());
    expect(screen.queryByText('Draw my comic like these drawings?')).toBeNull();
  });
});

describe('StyleSamplesGallery: the Look card', () => {
  /** A demo by its caption. */
  const demo = (title: RegExp) => screen.getAllByText(title).find((el) => el.tagName === 'FIGCAPTION')!.closest('figure')!;

  it('shows every state; prices read as a share of the usage on the allowance and in dollars on an own key', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { container } = render(<StyleSamplesGallery />);
    const states = [...container.querySelectorAll('[data-slot="look-card"], [data-slot="look-panel"]')].map((el) => el.getAttribute('data-state'));
    // The leading tile's own Look (its drawings not studied yet), then the ten Look demos.
    expect(states).toEqual(['measured', 'measured', 'studying', 'read', 'read', 'stale', 'failed', 'read', 'read', 'read', 'read']);
    // Said once on the card and once in its polite live line.
    expect(within(demo(/^Leading: one sent first/)).getAllByText('2 drawings, not studied yet')).toHaveLength(2);
    const measured = demo(/^The Look card, measured/);
    expect(within(measured).getByRole('button', { name: /^Read my drawings · / }).textContent).toMatch(/usage/);
    expect(measured.textContent).not.toMatch(/\$/);
    expect(within(demo(/^Stale/)).getByRole('button', { name: /^Read again · ≈ ?\$/ })).toBeInTheDocument();
    expect(within(demo(/^The kids card/)).getByRole('button', { name: 'Yes, like that!' })).toBeInTheDocument();
    expect(within(demo(/^Two styles/)).getByRole('button', { name: 'Mix them' })).toBeInTheDocument();
    expect(within(demo(/^Published art/)).getByText('Published art is followed loosely, as inspiration.')).toBeInTheDocument();
    expect(within(demo(/^In the Style panel/)).getByRole('button', { name: 'Leave it out' })).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a chip tap applies on the local copy; Read my drawings only shows the studying state', async () => {
    render(<StyleSamplesGallery />);
    const read = demo(/^What I learned: tap/);
    const lines = within(read).getByRole('radiogroup', { name: 'Lines: pick the words' });
    fireEvent.click(within(lines).getByRole('radio', { name: 'thin neat outlines' }));
    await waitFor(() => expect(within(lines).getByRole('radio', { name: 'thin neat outlines' })).toHaveAttribute('aria-checked', 'true'));
    const measured = demo(/^The Look card, measured/);
    fireEvent.click(within(measured).getByRole('button', { name: /^Read my drawings/ }));
    await waitFor(() => expect(measured.querySelector('[data-slot="look-card"]')).toHaveAttribute('data-state', 'studying'));
  });
});
