// Gallery demo "Page layouts" (LAY-1): the Layout sheet undrawn, drawn (on the allowance and on an own key) and for
// kids, the family sheet and the layout card, on a synthetic comic; drawn to the layout (LAY-2): the cells sweep, the
// loose notice and the off notice; shape it by hand (LAY-3): Layout mode on a drawn page, a panel reshaped past its
// drawing with its redraw in usage and in dollars, the kids' bar and the reading-order note; From the Library (LAY-5):
// the Originals' page designs and the design card's Undo. Nothing is sent, nothing spends, no colour sits on or beside
// the price, and people on the allowance never read a $.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { resetUsageStatus, showUsagePrices } from '../conversation/testing/fixtures';
import { isComposed } from '../../../shared/comic/composition/family';
import { layoutSheetView } from './layoutModel';
import { cellsMode, guideVerdictOf } from '../../../shared/comic/composition/cells';
import { CELLS_DEMO_PAGES, cellsDemoDoc, handLayoutDemoDoc, LayoutGallery, layoutGalleryDoc } from './LayoutGallery';
import { layoutModeOf, readingOrderNote } from '../../../shared/comic/editor/handLayout';
import { fitViewOf } from './layoutModeModel';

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
    expect(within(root).getAllByTestId('layout-picker')).toHaveLength(6);
    // The last two are the page editor's Layout panel, with panel 2's own tools above the layouts.
    expect(within(root).getAllByTestId('layout-panel')).toHaveLength(2);
    expect(within(root).getAllByTestId('panel-tools').every((t) => within(t).getByRole('radio', { name: 'Panel 2' }).getAttribute('aria-checked') === 'true')).toBe(true);
    expect(within(root).getByRole('radiogroup', { name: 'Page family' })).toBeTruthy();
    // The layout card twice: a family change (LAY-1) and the Director's set_page_design (LAY-5, a page design row).
    const [familyCard, designCard] = within(root).getAllByTestId('layout-change-card');
    expect(within(familyCard).queryByTestId('layout-change-design')).toBeNull();
    expect(within(designCard).getByTestId('layout-change-design').getAttribute('aria-label')).toBe('Page design: As in Four Letters and a Hat Shop, was Studio');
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
      fireEvent.click(within(familyCard).getByTestId('layout-change-undo'));
    });
    expect(within(familyCard).queryByTestId('layout-change-undo')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('drawn to the layout: a page sweeping its cells, the loose and the off notice, usage words or dollars, no colour', () => {
    const doc = cellsDemoDoc();
    expect(doc.pages.map((p) => guideVerdictOf(p)?.status ?? p.render.status)).toEqual(CELLS_DEMO_PAGES.map((p) => (p.state === 'drawing' ? 'rendering' : p.state)));
    expect(doc.pages.every((p) => cellsMode(doc, p, { composedPages: true }))).toBe(true);

    showUsagePrices(1);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<LayoutGallery />);
    const root = screen.getByTestId('layout-gallery');
    expect(within(root).getByTestId('cells-sweep').querySelectorAll('[data-cell]')).toHaveLength(3);
    const [loose, usage, dollars] = within(root).getAllByTestId('cells-notice');
    expect(loose.getAttribute('data-kind')).toBe('loose');
    expect(loose.textContent).toContain('Panel 2 is cropped tight.');
    expect(usage.getAttribute('data-kind')).toBe('off');
    expect(within(usage).getByTestId('cells-redraw').textContent).toMatch(/usage/);
    expect(usage.textContent).not.toContain('$');
    expect(within(dollars).getByTestId('cells-redraw').textContent).toMatch(/\$\d/);
    for (const notice of [loose, usage, dollars]) expect(notice.innerHTML).not.toMatch(COLOUR);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('From the Library: the sheet with an Original on the pages offers its layouts; the design card undoes to Studio', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<LayoutGallery />);
    const root = screen.getByTestId('layout-gallery');
    const rows = within(root).getAllByTestId('library-designs');
    // Every Page design demo carries the Library row; the Hat Shop one offers its layouts.
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(rows.every((r) => within(r).getAllByRole('radio').length === 9)).toBe(true);
    expect(within(root).getAllByTestId('library-layouts-too')).toHaveLength(1);
    const designCard = within(root).getAllByTestId('layout-change-card')[1];
    await act(async () => {
      fireEvent.click(within(designCard).getByTestId('layout-change-undo'));
    });
    expect(within(designCard).queryByTestId('layout-change-undo')).toBeNull();
    expect(designCard.textContent).toContain('Put back as it was.');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('shape it by hand: Layout mode on a drawn page, a reshaped panel’s redraw in usage or dollars, kids, the order note', () => {
    const fits = handLayoutDemoDoc();
    expect(layoutModeOf(fits, fits.pages[0], { composedPages: true })).toMatchObject({ on: true, drawn: true });
    expect(fits.pages[0].panels.map((p) => fitViewOf(fits, fits.pages[0], p.id, false)?.fits)).toEqual([true, true, true]);
    const reshaped = handLayoutDemoDoc('reshaped');
    expect(fitViewOf(reshaped, reshaped.pages[0], reshaped.pages[0].panels[1].id, false)?.fits).toBe(false);
    const order = handLayoutDemoDoc('order');
    expect(readingOrderNote(order, order.pages[0])?.text).toBe('Readers may read panel 3 before panel 2');

    showUsagePrices(1);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<LayoutGallery />);
    const root = screen.getByTestId('layout-gallery');
    const modes = within(root).getAllByTestId('layout-mode');
    expect(modes).toHaveLength(5);
    const bars = within(root).getAllByTestId('layout-bar');
    expect(bars).toHaveLength(5);
    const [plain, usage, dollars, kids, ordered] = bars;
    expect(within(plain).getByTestId('layout-fit-word').textContent).toBe('Panel 2 · Fits the drawing');
    expect(within(usage).getByTestId('layout-fit-word').textContent).toBe('Panel 2 · Needs a redraw to fit');
    expect(within(usage).getByTestId('layout-redraw-panel').textContent).toMatch(/^Redraw panel 2 to fit · .*usage/);
    expect(usage.textContent).not.toContain('$');
    expect(within(dollars).getByTestId('layout-redraw-panel').textContent).toMatch(/\$\d/);
    expect(kids.getAttribute('data-kids')).toBe('true');
    expect(Array.from(kids.querySelectorAll('[data-tool]')).map((b) => b.getAttribute('data-tool'))).toEqual(['bigger', 'split', 'join', 'more']);
    expect(within(ordered).getByTestId('layout-order-note').textContent).toContain('Readers may read panel 3 before panel 2');
    for (const bar of bars) expect(bar.innerHTML).not.toMatch(COLOUR);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
