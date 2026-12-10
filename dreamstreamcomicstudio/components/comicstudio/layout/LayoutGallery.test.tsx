// Gallery demo "Page layouts" (LAY-1): the Layout sheet undrawn, drawn (on the allowance and on an own key) and for
// kids, the family sheet and the layout card, on a synthetic comic. Nothing is sent, nothing spends, no colour sits on
// or beside the price, and people on the allowance never read a $.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { resetUsageStatus, showUsagePrices } from '../conversation/testing/fixtures';
import { isComposed } from '../../../shared/comic/composition/family';
import { layoutSheetView } from './layoutModel';
import { LayoutGallery, layoutGalleryDoc } from './LayoutGallery';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-gallery' } }) }));

const COLOUR = /--ds-(?:hue|accent|spark|art|success|warning|danger|info|wash)|\b(?:text|bg|border)-(?:red|amber|green|emerald|orange|blue|sky|rose|ds-hue)/;

afterEach(() => {
  cleanup();
  resetUsageStatus();
  vi.restoreAllMocks();
});

describe('Page layouts gallery demo', () => {
  it('is a composed, undrawn comic whose page 2 has a card that repeats page 1', () => {
    const doc = layoutGalleryDoc();
    expect(isComposed(doc)).toBe(true);
    expect(doc.pages.every((p) => !p.render.asset)).toBe(true);
    expect(layoutSheetView(doc, doc.pages[1]).options.some((o) => o.sameAs === 1)).toBe(true);
  });

  it('shows every demo, sends nothing, and prices Redraw in usage on the allowance and in dollars on an own key', async () => {
    showUsagePrices(1);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<LayoutGallery />);
    const root = screen.getByTestId('layout-gallery');
    expect(within(root).getAllByTestId('layout-picker')).toHaveLength(4);
    expect(within(root).getByRole('radiogroup', { name: 'Page family' })).toBeTruthy();
    expect(within(root).getByTestId('layout-change-card')).toBeTruthy();
    expect(within(within(root).getAllByTestId('layout-picker')[0]).getAllByText(/Same as page 1/).length).toBeGreaterThan(0);
    expect(within(within(root).getAllByTestId('layout-picker')[3]).getByTestId('layout-shuffle').textContent).toContain('Try another');

    const [, allowance, ownKey] = within(root).getAllByTestId('layout-picker');
    for (const picker of [allowance, ownKey]) {
      fireEvent.click(within(picker).getAllByRole('radio').find((r) => r.getAttribute('aria-checked') !== 'true')!);
    }
    const [usageRedraw, dollarRedraw] = within(root).getAllByTestId('layout-redraw');
    expect(usageRedraw.textContent).not.toContain('$');
    expect(usageRedraw.textContent).toMatch(/usage/);
    expect(dollarRedraw.textContent).toMatch(/\$\d/);
    for (const row of [usageRedraw, dollarRedraw]) expect(row.innerHTML).not.toMatch(COLOUR);

    // Undo on the card puts the demo's pages back, and the card then says so.
    await act(async () => {
      fireEvent.click(within(root).getByTestId('layout-change-undo'));
    });
    expect(within(root).queryByTestId('layout-change-undo')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
