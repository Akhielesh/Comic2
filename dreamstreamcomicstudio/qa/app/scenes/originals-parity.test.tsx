// The `originals-parity` QA scene (LAY-5): one <main>, nine "As in <title>" cards (only the publishable Originals),
// every content edge within 2% of what was measured, the book's own layout drawn in the plate beside an Original page
// redrawn from its measurements (as many frames each, mean IoU ≥ 0.85 as the parity test scores it), the measured
// outline on by default and off with outline=0, one book alone with book=<key>, a chosen page with page=<n>, and
// nothing fetched.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { PUBLISHABLE_ORIGINAL_KEYS } from '../../../shared/comic/originals';
import { ORIGINAL_DESIGN_IDS } from '../../../shared/comic/doc';
import scene, { FIT_FLOOR, parityCard } from './originals-parity';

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

  it('draws each book’s own layout in the plate, as many frames as the Original page beside it, at the parity test’s fit', () => {
    for (const key of ORIGINAL_DESIGN_IDS) {
      const card = parityCard(key)!;
      expect(card.frames.length, key).toBeGreaterThan(0);
      expect(card.frames, key).toHaveLength(card.original.frames.length);
      expect(card.fit.mean, key).toBeGreaterThanOrEqual(FIT_FLOOR);
      expect(card.original.tone, key).toMatch(/^#[0-9a-f]{6}$/);
      // Every frame sits inside the plate's live area.
      const { live } = card.plate;
      for (const f of card.frames) {
        expect(f.x).toBeGreaterThanOrEqual(live.x - 1e-6);
        expect(f.y).toBeGreaterThanOrEqual(live.y - 1e-6);
        expect(f.x + f.w).toBeLessThanOrEqual(live.x + live.w + 1e-6);
        expect(f.y + f.h).toBeLessThanOrEqual(live.y + live.h + 1e-6);
      }
    }
    // page=<n> picks that measured page; a page the book does not have falls back to the median fit.
    expect(parityCard('harbor', 3)!.original.page).toBe(3);
    expect(parityCard('harbor', 999)!.original.page).toBe(parityCard('harbor')!.original.page);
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
    expect(cards.every((c) => Number(c.getAttribute('data-fit')) >= FIT_FLOOR)).toBe(true);
    // Page beside page: the plate's frames and the Original's measured page, with the same number of frames.
    expect(screen.getAllByTestId('parity-original')).toHaveLength(9);
    for (const c of cards) {
      const drawn = c.querySelectorAll('[data-testid="parity-frames"] rect').length;
      expect(drawn, c.getAttribute('data-book')!).toBeGreaterThan(0);
      expect(c.querySelectorAll('[data-testid="parity-original"] rect[style*="stroke"]').length).toBe(drawn);
    }
    expect(screen.getAllByTestId('parity-fit').every((p) => /over the book/.test(p.textContent ?? ''))).toBe(true);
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
