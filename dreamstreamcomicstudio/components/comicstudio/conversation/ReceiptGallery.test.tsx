// Gallery demo "Work receipts" (docs/features/work-receipts.md): four synthetic replies, each with a working receipt
// row; an Undo in the demo really takes its change back on the demo's own copy of the comic.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ReceiptGallery } from './ReceiptGallery';

afterEach(cleanup);

describe('ReceiptGallery', () => {
  it('shows four demos, and an Undo in one of them takes its change back', () => {
    render(<ReceiptGallery />);
    const demos = document.querySelectorAll('[data-receipt-demo]');
    expect(demos).toHaveLength(4);
    const first = demos[0] as HTMLElement;
    const row = within(first).getByRole('button', { name: /^Changed \d+ things/ });
    fireEvent.click(row);
    fireEvent.click(within(first).getByRole('button', { name: /^Undo: Cast/ }));
    expect(first.querySelector('[data-receipt-item^="character:"]')).toHaveAttribute('data-state', 'undone');
    // No amounts anywhere in the demo.
    expect(document.querySelector('[data-slot="receipt-gallery"]')?.textContent).not.toMatch(/\$|¢/);
    expect(screen.getAllByText(/Changed \d+ things/).length).toBeGreaterThanOrEqual(4);
  });
});
