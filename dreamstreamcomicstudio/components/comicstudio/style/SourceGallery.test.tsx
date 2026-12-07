// @vitest-environment jsdom
// The Gallery's "Use what's already yours" demos (STY-4): every state the brief names is reachable (each tab, a comic
// still opening, "No other comics yet", on a phone at 320, on its side, a tablet and a desktop; picture options; the
// "From:" line; every reason a picture can't be used), each demo is live on its own synthetic comic, and not one of them
// makes a request of its own (the Look card's price words read the app's usage status, which the app already holds; it
// is published here first). Synthetic data only.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SOURCE_CODES } from '../../../shared/comic/doc';
import { resetToastsForTests } from '../../ds/Toast';
import { resetUsageStatus, showDollarPrices } from '../conversation/testing/fixtures';
import { SourceGallery } from './SourceGallery';

let fetchSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  showDollarPrices();
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no requests in the Gallery'));
});
afterEach(() => {
  cleanup();
  act(() => resetToastsForTests());
  fetchSpy.mockRestore();
  resetUsageStatus();
});

const sheet = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-slot="source-inline"]')!;
const layout = (root: HTMLElement) => sheet(root).querySelector('[data-slot="source-sheet"]')!;
const pick = (group: string, name: string) => fireEvent.click(within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name }));
const selectedTab = (root: HTMLElement) => within(sheet(root)).getByRole('tab', { selected: true }).textContent;

describe('SourceGallery', () => {
  it('one live sheet: a tablet with Sky Lanterns open beside the covers, then each screen and each state', async () => {
    const { container } = render(<SourceGallery />);
    expect(container.querySelectorAll('[data-slot="source-inline"]')).toHaveLength(1);
    await waitFor(() => expect(within(sheet(container)).getByRole('listbox')).toBeInTheDocument());
    expect(layout(container)).toHaveAttribute('data-panes', '2');

    pick('Screen', 'Phone 320');
    expect(layout(container)).toHaveAttribute('data-panes', '1');
    expect(layout(container)).toHaveAttribute('data-cols', '2');
    expect(within(sheet(container)).getByRole('button', { name: 'Sky Lanterns' })).toBeInTheDocument();
    pick('Screen', 'Sideways');
    expect(layout(container)).toHaveAttribute('data-cols', '3');
    pick('Screen', 'Desktop');
    expect(layout(container)).toHaveAttribute('data-cols', '4');

    pick('What it shows', 'Opening');
    expect(sheet(container).textContent).toContain('Opening “Sky Lanterns”…');
    pick('What it shows', 'No comics');
    expect(within(sheet(container)).getAllByText('No other comics yet')).toHaveLength(1);
    pick('What it shows', 'My images');
    expect(selectedTab(container)).toBe('My images');
    await waitFor(() => expect(within(sheet(container)).getAllByRole('option')).toHaveLength(3));
    pick('What it shows', 'This comic');
    expect(selectedTab(container)).toBe('This comic');
    // This comic offers its drawn pictures (Pip's sheet), not the uploads that already are its references.
    expect(within(sheet(container)).getByRole('option', { name: /Pip’s sheet/ })).toBeInTheDocument();
    expect(within(sheet(container)).queryByRole('option', { name: /The cat drawing/ })).toBeNull();
    pick('What it shows', 'Camera');
    expect(selectedTab(container)).toBe('Camera and Files');
    fireEvent.click(within(sheet(container)).getByRole('button', { name: 'Take a photo or choose files' }));
    expect(screen.getByText('Here the device’s own camera and file picker opens.')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('picture options, "From:" and every refusal are on the page, with no price on a sheet or a note', () => {
    const { container } = render(<SourceGallery />);
    expect(container.querySelectorAll('img[data-visual="image"]')).toHaveLength(2);
    expect([...container.querySelectorAll('[data-slot="look-from"]')].map((n) => n.textContent)).toEqual(['From: Sky Lanterns']);
    for (const code of SOURCE_CODES) expect(container.querySelector(`[data-source-note="${code}"]`)).not.toBeNull();
    // Adopting is free (the Look card's own Read button keeps its quote).
    for (const el of [sheet(container), ...container.querySelectorAll<HTMLElement>('[data-source-note]')]) expect(el.textContent).not.toMatch(/\$|¢/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('adopting on the tablet adds the picture here with a free Undo; the beach photo gets its note instead', async () => {
    const { container } = render(<SourceGallery />);
    const tablet = sheet(container);
    const grid = await within(tablet).findByRole('listbox');
    fireEvent.click(within(grid).getByRole('option', { name: /A red paper lantern/ }));
    fireEvent.click(within(tablet).getByRole('menuitem', { name: 'Use as the look' }));
    expect(await screen.findByText('Added a red paper lantern drawn in marker from “Sky Lanterns” · free')).toBeInTheDocument();
    fireEvent.click(within(grid).getByRole('option', { name: /A photo of a beach/ }));
    fireEvent.click(within(tablet).getByRole('menuitem', { name: 'Use as the look' }));
    await waitFor(() => expect(tablet.querySelector('[data-source-note="photo_as_style"]')).not.toBeNull());
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a picture option adopts with one tap', async () => {
    render(<SourceGallery />);
    fireEvent.click(screen.getByRole('button', { name: /The cat drawing/ }));
    expect(await screen.findByText('Added the cat drawing · free')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
