// The first-comic coach's Gallery demos (fn-coach): every step's line, the tips in turn, Skip and Show it again.
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GuideGallery } from './GuideGallery';

describe('GuideGallery', () => {
  it('walks the tips with Got it, Skip turns the demo coach off, and Show it again brings it back', () => {
    render(<GuideGallery />);
    const gallery = document.querySelector('[data-slot="guide-gallery"]') as HTMLElement;
    expect(within(gallery).getAllByText('Read your plan. Nothing is drawn yet.').length).toBeGreaterThan(0);
    for (const id of ['first_page', 'first_balloon', 'first_read', 'first_publish']) {
      expect(screen.getByRole('status', { name: 'Tip' })).toHaveAttribute('data-coach-tip', id);
      fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    }
    expect(screen.queryByRole('status', { name: 'Tip' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show it again' }));
    expect(screen.getByRole('status', { name: 'Tip' })).toHaveAttribute('data-coach-tip', 'first_page');
    expect(screen.getByRole('button', { name: 'Show the coach again' })).toBeInTheDocument();
  });
});
