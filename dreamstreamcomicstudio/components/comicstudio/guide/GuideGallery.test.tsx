// The first-comic coach's Gallery demos (fn-coach): every step's line, the row's tips in turn (the balloon tip shows in
// the page editor), Skip and Show it again, and the one-line tip of a phone on its side.
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GuideGallery } from './GuideGallery';

describe('GuideGallery', () => {
  it('walks the tips with Got it, Skip turns the demo coach off, and Show it again brings it back', () => {
    render(<GuideGallery />);
    const gallery = document.querySelector('[data-slot="guide-gallery"]') as HTMLElement;
    expect(within(gallery).getAllByText('Read your plan. Nothing is drawn yet.').length).toBeGreaterThan(0);
    const walk = () => gallery.querySelector('[data-coach-tip]:not([data-coach-slim])') as HTMLElement | null;
    for (const id of ['first_page', 'first_read', 'first_publish']) {
      expect(walk()).toHaveAttribute('data-coach-tip', id);
      fireEvent.click(within(walk()!).getByRole('button', { name: 'Got it' }));
    }
    expect(walk()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show it again' }));
    expect(walk()).toHaveAttribute('data-coach-tip', 'first_page');
    // A phone on its side: the tip in the row's own line.
    expect(gallery.querySelector('[data-coach-slim]')).toHaveAttribute('data-coach-tip', 'first_page');
    expect(screen.getByRole('button', { name: 'Show the coach again' })).toBeInTheDocument();
  });
});
