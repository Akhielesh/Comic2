// Gallery demo "Your book and its languages": drawn pages are pictures, the page still to draw is its plan, and the
// translation card names the language that needs a look first. Nothing is sent and nobody on the allowance reads a $.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { resetUsageStatus, showUsagePrices } from '../conversation/testing/fixtures';
import { BookGallery } from './BookGallery';

afterEach(() => {
  resetUsageStatus();
  vi.restoreAllMocks();
});

describe('Your book gallery demo', () => {
  it('shows the art of what is drawn, the plan of what is not, and one language to look at', () => {
    showUsagePrices(1);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = render(<BookGallery />);
    const tiles = within(screen.getByRole('list', { name: /Pages in this book/ })).getAllByRole('button');
    expect(tiles.map((t) => !!t.querySelector('img'))).toEqual([true, true, true, true, false]);
    expect(tiles[4].querySelector('svg')).not.toBeNull();
    const card = screen.getByRole('region', { name: 'Translated into 6 languages' });
    expect(within(card).getAllByRole('listitem')[0]).toHaveTextContent(/Korean.*1 line to review/);
    expect(container.textContent).not.toContain('$');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
