// @vitest-environment jsdom
// The Style page's Gallery demos: each state of a look, live on a local copy (nothing is sent), and never a stand-in
// picture for a look that has no drawing.
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LookPageGallery } from './LookPageGallery';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const demo = (title: RegExp) => within(screen.getAllByText(title).find((el) => el.tagName === 'FIGCAPTION')!.closest('figure')!);

describe('LookPageGallery', () => {
  it('shows a drawn look, a sample that says so, and a look with only its colours, without a network call', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    render(<LookPageGallery />);
    expect(demo(/^Your look, shown on/).getByRole('list', { name: 'Your comic in this look' })).toBeInTheDocument();
    expect(demo(/^Nothing drawn yet/).getByText(/^A sample of Storybook watercolor from another story/)).toBeInTheDocument();
    const bare = demo(/^Nothing drawn and no sample/);
    expect(bare.queryAllByRole('img')).toEqual([]);
    expect(bare.getByText(/Nothing is drawn in this look yet/)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a new look asks first, then applies with Undo', () => {
    render(<LookPageGallery />);
    const choose = demo(/^Choose a look/);
    fireEvent.click(choose.getByRole('button', { name: /^Noir ink/ }));
    fireEvent.click(choose.getByRole('button', { name: 'Switch look' }));
    expect(choose.getByRole('button', { name: /^Noir ink/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(choose.getByRole('button', { name: 'Undo' }));
    expect(choose.getByRole('button', { name: /^Ligne claire/ })).toHaveAttribute('aria-pressed', 'true');
  });
});
