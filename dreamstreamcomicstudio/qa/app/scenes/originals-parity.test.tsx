// The `originals-parity` QA scene (LAY-5): one <main>, nine "As in <title>" cards (only the publishable Originals),
// every content edge within 2% of what was measured, the measured outline on by default and off with outline=0, one
// book alone with book=<key>, and nothing fetched.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { PUBLISHABLE_ORIGINAL_KEYS } from '../../../shared/comic/originals';
import { ORIGINAL_DESIGN_IDS } from '../../../shared/comic/doc';
import scene, { parityCard } from './originals-parity';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=originals-parity${search}`);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  at('');
});

describe('originals-parity QA scene', () => {
  it('measures every publishable Original within 2% on every edge', () => {
    expect(scene.id).toBe('originals-parity');
    expect([...ORIGINAL_DESIGN_IDS].sort()).toEqual([...PUBLISHABLE_ORIGINAL_KEYS].sort());
    for (const key of ORIGINAL_DESIGN_IDS) {
      const card = parityCard(key);
      expect(card, key).not.toBeNull();
      expect(card!.rows.filter((r) => !r.ok).map((r) => `${key} ${r.edge}`)).toEqual([]);
    }
  });

  it('shows nine labelled cards with their outlines and fetches nothing', () => {
    at('');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<scene.Scene />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const cards = screen.getAllByTestId('parity-card');
    expect(cards.map((c) => c.getAttribute('data-book'))).toEqual([...ORIGINAL_DESIGN_IDS]);
    expect(screen.getAllByRole('heading', { level: 2 }).every((h) => /^As in /.test(h.textContent ?? ''))).toBe(true);
    expect(screen.getAllByTestId('parity-outline')).toHaveLength(9);
    expect(cards.every((c) => c.getAttribute('data-off') === '0')).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('book=<key> shows one; outline=0 hides the measured line', () => {
    at('&book=hat-shop&outline=0');
    render(<scene.Scene />);
    const cards = screen.getAllByTestId('parity-card');
    expect(cards).toHaveLength(1);
    expect(cards[0].getAttribute('data-book')).toBe('hat-shop');
    expect(screen.queryByTestId('parity-outline')).toBeNull();
  });
});
