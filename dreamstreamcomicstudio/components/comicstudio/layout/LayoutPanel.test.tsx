// The page editor's Layout panel: every layout this page can take, at once, in groups and drawn with the page's own
// pictures; and one panel's size, camera, place and shape by hand. A page not drawn yet changes on the tap, free, with a
// labelled Undo. A drawn page shows the change and its price first, and nothing moves until the person says so.
// Synthetic docs only.

import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act as act_, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page, type Panel } from '../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { chooseCompositions, withChoices } from '../../../shared/comic/composition/choose';
import { planPlaced, type PlacedEdit } from '../../../shared/comic/structure/edit';
import { structureOptionsFor } from '../conversation/cards/structure/edits';
import { drawnLayoutBoxes } from '../../../shared/comic/pageGeometry';
import { resetUsageStatus, showUsagePrices } from '../conversation/testing/fixtures';
import { makeStudio } from '../board/__fixtures__/sampleDoc';
import type { PatchOptions, StudioController } from '../types';
import { LayoutPanel } from './LayoutPanel';
import { LAYOUT_GROUP_NAMES, layoutGroupsOf, layoutSheetView, resizeChoice } from './layoutModel';
import { pageArtOf } from './pageArt';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-layouts' } }) }));

const ACTIONS = ['The boat leaves the harbor.', 'Mara reads the map.', 'A light on the far shore.', 'Everyone looks up.'];
const panelsOf = (pageN: number, count: number): Panel[] =>
  Array.from({ length: count }, (_, k) => ({ id: `pn_${pageN}_${k + 1}`, n: k + 1, size: 'medium', shot: k === 0 ? 'wide' : 'medium', action: ACTIONS[k], castIds: [], lines: [] })) as Panel[];

/** Three pages of three panels in the Classic family, words over the art; `older`: a book from before layouts were chosen. */
const bookOf = ({ older = false, count = 3 } = {}): ComicDoc => {
  const doc = createEmptyDoc('doc_layout_panel', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageAspect: '2:3', lettering: 'overlay', ...(older ? {} : { layoutFamily: 'classic', layoutVariety: 'varied' }) };
  doc.planStatus = 'approved';
  doc.pages = [1, 2, 3].map((n) => ({ id: `pg_${n}`, n, summary: `Page ${n}.`, layout: older ? 'Row 1: one wide panel. Row 2: two equal panels.' : '', panels: panelsOf(n, count), render: emptyRender(), balloons: [] }) as unknown as Page);
  if (!older) doc.pages = withChoices(doc.pages, chooseCompositions(doc, { family: 'classic' }));
  return doc;
};
const drawn = (doc: ComicDoc, pageId: string): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((p) => (p.id === pageId ? { ...p, render: { ...p.render, status: 'ready', asset: { path: `u/proj/pages/${pageId}.png`, source: 'generated', at: 1, w: 1000, h: 1500 } } } : p)) as Page[]
});

const CELLS: StudioCaps = { ...DEFAULT_CAPS, composedPages: true };

/** The panel as the editor holds it: the studio patches a real doc, and the picked panel is the editor's own state. */
const mount = (start: ComicDoc, { caps = DEFAULT_CAPS, act = vi.fn(async () => ({ ok: true, gated: false }) as never), pageId = 'pg_2' }: { caps?: StudioCaps; act?: StudioController['act']; pageId?: string } = {}) => {
  const patch = vi.fn();
  const seen: { doc: ComicDoc; change: (edits: PlacedEdit[]) => void; failPutBack?: boolean } = { doc: start, change: () => undefined };
  const Host: React.FC = () => {
    const [doc, setDoc] = useState(start);
    const [panelId, setPanelId] = useState<string | undefined>();
    seen.doc = doc;
    // Somebody else's edit (the Director, another tab): it lands in the doc, not through this studio's patch.
    seen.change = (edits) => {
      const plan = planPlaced(doc, edits, structureOptionsFor(doc, caps));
      if (plan.ok !== false) act_(() => setDoc((d) => applyOps(d, plan.ops)));
    };
    patch.mockImplementation(async (ops: DocOp[], opts?: PatchOptions) => (seen.failPutBack && opts?.undo === false ? opts.onFailed?.(true) : setDoc((d) => applyOps(d, ops))));
    return <LayoutPanel studio={makeStudio(doc, { caps, patch, act })} pageId={pageId} byok={false} {...(panelId ? { panelId } : {})} onPanelId={setPanelId} />;
  };
  render(<Host />);
  return { patch, act, seen };
};
const pickPanel = (n: number) => fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Panel to change' })).getByRole('radio', { name: `Panel ${n}` }));
const row = (name: string) => within(screen.getByRole('group', { name }));
/** The picked panel, by the number it has now. */
const pickedPanel = () => screen.queryAllByRole('radio', { name: /^Panel \d$/ }).find((r) => r.getAttribute('aria-checked') === 'true')?.getAttribute('aria-label') ?? null;
const lastLabel = (patch: ReturnType<typeof vi.fn>) => (patch.mock.calls[patch.mock.calls.length - 1][1] as { label: string }).label;

const COLOUR = /--ds-(?:hue|accent|spark|art|success|warning|danger|info|wash)|\b(?:text|bg|border)-(?:red|amber|green|emerald|orange|blue|sky|rose|ds-hue)/;

beforeEach(() => resetUsageStatus());
afterEach(() => {
  cleanup();
  resetUsageStatus();
});

describe('the layouts in the panel', () => {
  it('shows every layout this page can take at once, in named groups, with no "More layouts" to find', () => {
    mount(bookOf());
    const group = screen.getByRole('radiogroup', { name: 'Layouts for page 2' });
    expect(within(group).getAllByRole('radio').length).toBeGreaterThanOrEqual(8);
    const names = within(group).getAllByRole('group').map((g) => g.getAttribute('aria-label'));
    expect(names[0]).toBe('Best for this page');
    expect(names.length).toBeGreaterThanOrEqual(3);
    expect(names.every((n) => Object.values(LAYOUT_GROUP_NAMES).includes(n!))).toBe(true);
    expect(screen.queryByRole('button', { name: /More layouts/ })).toBeNull();
  });

  it('a book for children made by a grown-up still has every layout; a young creator gets three big cards', () => {
    const doc = { ...bookOf(), brief: { ...bookOf().brief, audience: 'Readers 9 and up' } } as ComicDoc;
    mount(doc);
    const grown = document.querySelectorAll('[data-key]').length;
    expect(grown).toBeGreaterThanOrEqual(8);
    cleanup();
    mount(doc, { caps: { ...DEFAULT_CAPS, youngCreator: true } });
    expect(document.querySelectorAll('[data-key]').length).toBeLessThanOrEqual(3);
    expect(document.querySelectorAll('[data-layout-group]')).toHaveLength(0);
  });

  it('slanted, inset and edge-to-edge pages are offered where the book can be drawn into them', () => {
    const doc = bookOf();
    const page = doc.pages[1];
    const ids = (cells: boolean) => layoutGroupsOf(layoutSheetView(doc, page, { cells, more: true }).options).map((g) => g.id);
    expect(ids(false)).not.toContain('slanted');
    expect(ids(true)).toEqual(expect.arrayContaining(['suggested', 'slanted']));
    expect(ids(true).some((id) => id === 'inset' || id === 'edge')).toBe(true);
    mount(doc, { caps: CELLS });
    expect(screen.getByRole('group', { name: 'Slanted' })).toBeInTheDocument();
    // Each layout is in one group only.
    const keys = [...document.querySelectorAll('[data-key]')].map((el) => el.getAttribute('data-key'));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('a page not drawn yet takes a layout on the tap, free, with Undo; an older book too', () => {
    for (const older of [false, true]) {
      const { patch, act, seen } = mount(bookOf({ older }));
      // Marked as on the page only when it is: an older book's page has none of these yet, and the first card takes Tab.
      expect(document.querySelectorAll('[data-key][aria-checked="true"]')).toHaveLength(older ? 0 : 1);
      expect(document.querySelectorAll('[data-key][tabindex="0"]')).toHaveLength(1);
      const other = screen.getAllByRole('radio').find((r) => r.getAttribute('data-key') && r.getAttribute('aria-checked') === 'false')!;
      const key = other.getAttribute('data-key');
      fireEvent.click(other);
      expect(patch).toHaveBeenCalledTimes(1);
      expect(patch.mock.calls[0][0]).toEqual([expect.objectContaining({ op: 'page_composition', pageId: 'pg_2' })]);
      expect(lastLabel(patch)).toMatch(/page 2/);
      expect(seen.doc.pages[1].composition?.id).toBe(key);
      expect(act).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it('a drawn page shows its own pictures in each layout, and asks with the price before anything is drawn', () => {
    showUsagePrices();
    const doc = drawn(bookOf(), 'pg_2');
    const { patch, act } = mount(doc);
    const card = document.querySelector('[data-key]')!;
    expect(card.querySelectorAll('image').length).toBeGreaterThan(0);
    // The page beside it is what they have: no redraw is offered, and no price shown, until a layout is picked.
    expect(screen.queryByTestId('layout-redraw')).toBeNull();
    expect(screen.queryByTestId('layout-preview')).toBeNull();
    const other = [...document.querySelectorAll<HTMLElement>('[data-key]')].find((el) => el.getAttribute('aria-checked') === 'false')!;
    fireEvent.click(other);
    expect(screen.getByTestId('layout-preview')).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
    expect(act).not.toHaveBeenCalled();
    const ask = screen.getByTestId('layout-redraw');
    expect(ask.textContent).toMatch(/Redraw page 2/);
    expect(ask.textContent).toMatch(/%/);
    expect(ask.textContent).not.toMatch(/\$/);
    expect(ask.outerHTML).not.toMatch(COLOUR);
  });

  it('a withheld drawing is never shown in a thumbnail', () => {
    const doc = drawn(bookOf(), 'pg_2');
    const page = doc.pages[1];
    const studio = makeStudio(doc);
    expect(pageArtOf(studio, doc, page)?.cuts).toHaveLength(3);
    const held = { ...page, render: { ...page.render, asset: { ...page.render.asset!, safety: { quarantined: true, at: 1 } } } } as Page;
    expect(pageArtOf(studio, doc, held)).toBeUndefined();
    expect(pageArtOf(studio, doc, doc.pages[0])).toBeUndefined();
  });
});

describe('one panel by hand', () => {
  it('asks for a panel first; picking one shows its tools, picking it again puts them away', () => {
    mount(bookOf());
    expect(screen.queryByRole('group', { name: 'Size' })).toBeNull();
    pickPanel(2);
    for (const name of ['Size', 'Camera', 'Place', 'Shape']) expect(screen.getByRole('group', { name })).toBeInTheDocument();
    pickPanel(2);
    expect(screen.queryByRole('group', { name: 'Size' })).toBeNull();
  });

  it('Bigger and Smaller move to the nearest layout that really makes it so', () => {
    const doc = bookOf();
    const page = doc.pages[1];
    const area = (d: ComicDoc, i: number) => {
      const b = drawnLayoutBoxes(d, d.pages[1])[i];
      return b.w * b.h;
    };
    for (const i of [0, 1, 2]) {
      for (const dir of ['bigger', 'smaller'] as const) {
        const choice = resizeChoice(doc, page, i, dir);
        if (!choice) continue;
        const next = applyOps(doc, [{ op: 'page_composition', pageId: 'pg_2', composition: { id: choice.entry.id, v: 1, by: 'person', ...(choice.params ? { params: choice.params } : {}) } }]);
        if (dir === 'bigger') expect(area(next, i)).toBeGreaterThan(area(doc, i));
        else expect(area(next, i)).toBeLessThan(area(doc, i));
      }
    }
    const { patch, seen } = mount(doc);
    pickPanel(2);
    const before = area(doc, 1);
    const bigger = row('Size').getByRole('button', { name: 'Bigger' });
    if (!bigger.hasAttribute('disabled')) {
      fireEvent.click(bigger);
      expect(patch).toHaveBeenCalledTimes(1);
      expect(area(seen.doc, 1)).toBeGreaterThan(before);
      // Said as what was asked for, not as the layout that does it.
      expect(lastLabel(patch)).toBe('Make panel 2 bigger');
      expect(screen.getByText(/^Panel 2 is bigger\./)).toBeInTheDocument();
    } else expect(resizeChoice(doc, page, 1, 'bigger')).toBeNull();
  });

  it('swap, join, split and a closer camera are free on a page not drawn yet, each with its own Undo words', () => {
    const { patch, act, seen } = mount(bookOf());
    const actions = () => seen.doc.pages[1].panels.map((p) => p.action);
    pickPanel(1);
    fireEvent.click(row('Place').getByRole('button', { name: 'Swap with' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Swap panel 1 with' })).getByRole('button', { name: 'Panel 3' }));
    expect(actions()).toEqual([ACTIONS[2], ACTIONS[1], ACTIONS[0]]);
    expect(lastLabel(patch)).toMatch(/swap/i);

    // The panel that was picked is panel 3 now, and still the one picked.
    expect(pickedPanel()).toBe('Panel 3');
    fireEvent.click(row('Place').getByRole('button', { name: 'Earlier' }));
    expect(actions()).toEqual([ACTIONS[2], ACTIONS[0], ACTIONS[1]]);

    fireEvent.click(row('Shape').getByRole('button', { name: 'Join with panel 3' }));
    expect(actions()).toHaveLength(2);

    fireEvent.click(row('Shape').getByRole('button', { name: 'Split in two' }));
    const field = screen.getByLabelText('What happens in the second one?');
    expect(screen.getByRole('button', { name: 'Split' })).toBeDisabled();
    fireEvent.change(field, { target: { value: 'The map blows away.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Split' }));
    expect(actions()).toHaveLength(3);
    expect(actions()).toContain('The map blows away.');

    const shots = () => seen.doc.pages[1].panels.map((p) => p.shot);
    const before = shots();
    fireEvent.click(row('Camera').getByRole('button', { name: 'Closer' }));
    expect(shots()[1]).not.toBe(before[1]);
    expect([shots()[0], shots()[2]]).toEqual([before[0], before[2]]);
    expect(act).not.toHaveBeenCalled();
    expect(patch.mock.calls.every((c) => (c[1] as { label?: string }).label)).toBe(true);
  });

  describe('the picked panel stays the picked one wherever it moves', () => {
    const order = (d: ComicDoc) => d.pages[1].panels.map((p) => p.id);
    const shot = (d: ComicDoc, id: string) => d.pages[1].panels.find((p) => p.id === id)!.shot;
    const later = () => fireEvent.click(row('Place').getByRole('button', { name: 'Later' }));

    it('Later twice moves the same panel two places', () => {
      const { seen } = mount(bookOf({ count: 4 }));
      pickPanel(1);
      later();
      expect(pickedPanel()).toBe('Panel 2');
      later();
      expect(order(seen.doc)).toEqual(['pn_2_2', 'pn_2_3', 'pn_2_1', 'pn_2_4']);
    });

    it('the tools after a move act on it: the camera, and Remove, which leaves nothing picked', () => {
      const { seen } = mount(bookOf({ count: 4 }));
      pickPanel(1);
      later();
      const was = [shot(seen.doc, 'pn_2_1'), shot(seen.doc, 'pn_2_2')];
      fireEvent.click(row('Camera').getByRole('button', { name: 'Closer' }));
      expect(shot(seen.doc, 'pn_2_1')).not.toBe(was[0]);
      expect(shot(seen.doc, 'pn_2_2')).toBe(was[1]);
      fireEvent.click(row('Shape').getByRole('button', { name: 'Remove' }));
      expect(order(seen.doc)).toEqual(['pn_2_2', 'pn_2_3', 'pn_2_4']);
      expect(pickedPanel()).toBeNull();
      expect(screen.queryByRole('group', { name: 'Shape' })).toBeNull();
    });

    it('a change waiting for a yes is put away when somebody else moves the panels, and draws nothing', () => {
      const { seen, patch, act } = mount(drawn(bookOf({ count: 4 }), 'pg_2'));
      pickPanel(1);
      later();
      expect(screen.getByTestId('panel-change-ask')).toBeInTheDocument();
      seen.change([{ do: 'swap_panels', pageId: 'pg_2', a: 'pn_2_1', b: 'pn_2_2' }]);
      expect(screen.queryByTestId('panel-change-ask')).toBeNull();
      expect(screen.getByText(/^The panels on this page changed, so nothing was drawn/)).toBeInTheDocument();
      expect(pickedPanel()).toBe('Panel 2');
      expect(patch).not.toHaveBeenCalled();
      expect(act).not.toHaveBeenCalled();
    });

    it('a change that stayed though its drawing did not start says that, and is not offered a second time', async () => {
      const refused = { ok: false, aborted: false, retryable: false, gated: false, refused: true, code: 'PROVIDER_ERROR', error: 'The model is down right now.' };
      const { seen } = mount(drawn(bookOf({ count: 4 }), 'pg_2'), { act: vi.fn(async () => refused as never) });
      pickPanel(1);
      later();
      // The change saves; putting it back does not.
      seen.failPutBack = true;
      await act_(async () => void fireEvent.click(screen.getByTestId('panel-change-redraw')));
      expect(order(seen.doc)).toEqual(['pn_2_2', 'pn_2_1', 'pn_2_3', 'pn_2_4']);
      expect(screen.getByText(/The pages kept the change\. Undo puts them back\.$/)).toBeInTheDocument();
      expect(screen.queryByText(/nothing was drawn\. Pick/)).toBeNull();
      expect(screen.queryByTestId('panel-change-ask')).toBeNull();
    });
  });

  it('on a drawn page the change is shown with its price first; saying yes changes the page and draws it once', async () => {
    showUsagePrices();
    const { patch, act } = mount(drawn(bookOf(), 'pg_2'));
    pickPanel(1);
    fireEvent.click(row('Shape').getByRole('button', { name: 'Remove' }));
    const ask = screen.getByTestId('panel-change-ask');
    expect(patch).not.toHaveBeenCalled();
    expect(act).not.toHaveBeenCalled();
    expect(ask).toHaveTextContent('The drawing you have stays in Versions.');
    expect(ask.outerHTML).not.toMatch(COLOUR);
    const go = screen.getByTestId('panel-change-redraw');
    expect(go.textContent).toMatch(/Change it and redraw · .*%/);
    fireEvent.click(go);
    await waitFor(() => expect(act).toHaveBeenCalledTimes(1));
    expect(act).toHaveBeenCalledWith(expect.objectContaining({ type: 'render_pages', pageIds: ['pg_2'], quotedUsd: expect.any(Number) }));
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it('Keep it as it is leaves everything alone', () => {
    const { patch, act } = mount(drawn(bookOf(), 'pg_2'));
    pickPanel(1);
    fireEvent.click(row('Shape').getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep it as it is' }));
    expect(screen.queryByTestId('panel-change-ask')).toBeNull();
    expect(patch).not.toHaveBeenCalled();
    expect(act).not.toHaveBeenCalled();
  });

  it('every control is 44 px on a touch screen', () => {
    mount(bookOf());
    pickPanel(2);
    for (const b of screen.getByTestId('panel-tools').querySelectorAll('button')) expect(b.className).toMatch(/coarse:(?:min-)?h-11/);
  });
});
