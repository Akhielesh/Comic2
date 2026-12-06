// @vitest-environment jsdom
// "Your drawings lead" Gallery demos (Settings → Gallery → Comic Studio): the tile before and while the drawings lead,
// empty, and the composer's nudge; each live on a local copy (nothing is sent, no network). Synthetic doodles only.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StyleSamplesGallery } from './StyleSamplesGallery';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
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
