// The first-comic coach's Gallery demos (fn-coach): every step's line, the row's tips in turn (the balloon and panel tips
// show in the page editor), the sentence with Skip once they are seen, and Show it again.
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GuideGallery } from './GuideGallery';

describe('GuideGallery', () => {
  it('walks the tips with Got it, Skip turns the demo coach off, and Show it again brings it back', () => {
    render(<GuideGallery />);
    const gallery = document.querySelector('[data-slot="guide-gallery"]') as HTMLElement;
    expect(within(gallery).getAllByText('Read your plan. Nothing is drawn yet.').length).toBeGreaterThan(0);
    const demo = screen.getByText(/^One-time tips take the same line/).closest('figure') as HTMLElement;
    const tip = () => demo.querySelector('[data-coach-tip]') as HTMLElement | null;
    for (const id of ['first_read', 'first_publish']) {
      expect(tip()).toHaveAttribute('data-coach-tip', id);
      fireEvent.click(within(tip()!).getByRole('button', { name: 'Got it' }));
    }
    // One line, one thing: the tips are seen, so the sentence is back with Skip.
    expect(tip()).toBeNull();
    fireEvent.click(within(demo).getByRole('button', { name: 'Skip the first-comic coach' }));
    expect(demo).toHaveTextContent('The coach is off.');
    fireEvent.click(within(demo).getByRole('button', { name: 'Show it again' }));
    expect(tip()).toHaveAttribute('data-coach-tip', 'first_read');
    expect(screen.getByRole('button', { name: 'Show the coach again' })).toBeInTheDocument();
  });
});
