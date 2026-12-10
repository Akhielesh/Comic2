// The Panel sheet on screen (VIS-1; docs/features/direct.md): its tabs and picture radiogroups, one free edit per tap
// with its own Undo, the keys, the bottom bar's states (free, matches, changed with Redraw panel N and its price, busy),
// what Redraw sends, no dollars for governed people and no colour beside the price, the big-picture variant, the
// gallery demo (directOwnerOnly.test.ts pins where the sheet's code may load). Synthetic comic only; act is a fake.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../../shared/comic/doc';
import { applyOps } from '../../../../shared/comic/ops';
import { MOODS, SHOTS } from '../../../../shared/comic/direct/vocab';
import { directEdit } from '../../../../shared/comic/direct/ops';
import { resetUsageStatus, showUsagePrices } from '../../conversation/testing/fixtures';
import { makeStudio } from '../../board/__fixtures__/sampleDoc';
import type { StudioController } from '../../types';
import { __resetPanelFixRuns } from '../panelFixModel';
import { DirectPanel } from './DirectPanel';
import { DirectGallery, directDemoDoc, useDirectDemoStudio } from './DirectGallery';
import { __resetDirectTab, directBarOf, lastDirectTab } from './directModel';

vi.mock('../../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-direct' } }) }));

const PAGE = 'pg_direct_1';
const PANEL = 'pn_direct_2';
const BYOK_CAPS: StudioCaps = { ...DEFAULT_CAPS, byok: true };
/** No hue, accent, spark, art or status colour anywhere in the bar: prices and the control that spends stay ink. */
const COLOUR = /--ds-(?:hue|accent|spark|art|success|warning|danger|info|wash)|\b(?:text|bg|border)-(?:red|amber|green|emerald|orange|blue|sky|rose|ds-hue)/;

beforeEach(() => {
  __resetDirectTab();
  __resetPanelFixRuns();
  resetUsageStatus();
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
});

const mount = (studio: StudioController, props: Partial<React.ComponentProps<typeof DirectPanel>> = {}) => {
  const onPanel = vi.fn();
  const onClose = vi.fn();
  const view = render(<DirectPanel studio={studio} pageId={PAGE} panelId={PANEL} onPanel={onPanel} onClose={onClose} {...props} />);
  return { ...view, onPanel, onClose };
};
const patchCalls = (studio: StudioController) => (studio.patch as ReturnType<typeof vi.fn>).mock.calls;
const actCalls = (studio: StudioController) => (studio.act as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);

/** A local studio with a real undo stack (the gallery's), rendered around the sheet. */
const Live: React.FC<{ doc: ComicDoc; onOps?: Parameters<typeof useDirectDemoStudio>[1] }> = ({ doc, onOps }) => {
  const studio = useDirectDemoStudio(doc, onOps);
  return (
    <>
      <span data-testid="live-shot">{studio.doc!.pages[0].panels[1].shot}</span>
      <DirectPanel studio={studio} pageId={PAGE} panelId={PANEL} onPanel={() => undefined} onClose={() => undefined} />
    </>
  );
};

describe('Panel sheet: tabs and pictures', () => {
  it('four tabs of icon and word; each tab is radiogroups of picture tiles; the current shot says "Now"', () => {
    mount(makeStudio(directDemoDoc('planned'), { caps: BYOK_CAPS }));
    expect(screen.getByTestId('direct-title').textContent).toBe('Page 1 · Panel 2');
    expect(screen.getAllByRole('tab').map((t) => t.textContent?.trim())).toEqual(['Camera', 'Mood', 'People', 'Fix']);
    const shots = screen.getByRole('radiogroup', { name: 'Shot' });
    const tiles = within(shots).getAllByRole('radio');
    expect(tiles).toHaveLength(SHOTS.length + 1);
    // The Director chooses the camera until the person picks: Auto is checked, the plan's shot says "Now".
    expect(tiles[0].getAttribute('aria-checked')).toBe('true');
    expect(within(shots).getByRole('radio', { name: /Waist up/ }).textContent).toMatch(/Now/);
    expect(screen.getByRole('radiogroup', { name: 'Camera angle' })).toBeTruthy();
    fireEvent.click(screen.getByTestId('direct-tab-mood'));
    expect(within(screen.getByRole('radiogroup', { name: 'Light' })).getAllByRole('radio')).toHaveLength(MOODS.length + 1);
    fireEvent.click(screen.getByTestId('direct-tab-people'));
    expect(screen.getByRole('radiogroup', { name: "Maya's face" })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: "Maya's pose" })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Where Maya stands' })).toBeTruthy();
  });

  it('reopens on the tab used last in this visit', () => {
    const view = mount(makeStudio(directDemoDoc('planned'), { caps: BYOK_CAPS }));
    fireEvent.click(screen.getByTestId('direct-tab-people'));
    expect(lastDirectTab()).toBe('people');
    view.unmount();
    mount(makeStudio(directDemoDoc('planned'), { caps: BYOK_CAPS }));
    expect(screen.getByTestId('direct-tab-people').getAttribute('aria-selected')).toBe('true');
  });

  it('a tap is one free edit with userSet and its own Undo label; nothing is drawn', () => {
    const studio = makeStudio(directDemoDoc('planned'), { caps: BYOK_CAPS });
    mount(studio);
    fireEvent.click(screen.getByRole('radio', { name: /^Close-up/ }));
    expect(patchCalls(studio)).toHaveLength(1);
    const [ops, opts] = patchCalls(studio)[0];
    expect(ops).toEqual([{ op: 'panel', pageId: PAGE, id: PANEL, patch: { shot: 'close_up', userSet: { camera: true } } }]);
    expect(opts).toMatchObject({ undo: true, label: 'Close-up on panel 2', coalesce: `direct:${PANEL}:shot` });
    expect(studio.act).not.toHaveBeenCalled();
    expect(screen.getByTestId('direct-bar-line').textContent).toBe('Saved to the plan · free');
  });

  it('Undo in the bar takes the last pick back (the studio’s own undo stack)', async () => {
    render(<Live doc={directDemoDoc('planned')} />);
    expect(screen.queryByTestId('direct-undo')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /^Eyes only/ }));
    await waitFor(() => expect(screen.getByTestId('live-shot').textContent).toBe('extreme_close_up'));
    const undo = screen.getByTestId('direct-undo');
    expect(undo.getAttribute('aria-label')).toBe('Undo: Eyes only on panel 2 (free)');
    fireEvent.click(undo);
    await waitFor(() => expect(screen.getByTestId('live-shot').textContent).toBe('medium'));
    expect(screen.queryByTestId('direct-undo')).toBeNull();
  });

  it('a refusal is said in words, never sent', () => {
    const base = directDemoDoc('planned');
    const edit = directEdit(base, { pageId: PAGE, panelId: PANEL }, { kind: 'shot', shot: 'close_up' });
    if (!edit.ok) throw new Error('edit refused');
    const studio = makeStudio(applyOps(base, edit.ops), { caps: BYOK_CAPS });
    mount(studio);
    // Already a close-up the person chose: key 5 asks for it again.
    fireEvent.keyDown(screen.getByTestId('direct-panel'), { key: '5', code: 'Digit5' });
    expect(screen.getByTestId('direct-note').textContent).toBe('It’s already that shot.');
    expect(studio.patch).not.toHaveBeenCalled();
    // Panel 3 has only Leo in it: "Add someone" offers Maya.
    cleanup();
    mount(makeStudio(base, { caps: BYOK_CAPS }), { panelId: 'pn_direct_3', initialTab: 'people' });
    expect(screen.getByRole('button', { name: 'Add Maya to panel 3' })).toBeTruthy();
  });

  it('keys on a fine pointer: 1-9 shots, Shift+1-6 angles, M the Mood tab, [ and ] the panels', () => {
    const studio = makeStudio(directDemoDoc('planned'), { caps: BYOK_CAPS });
    const { onPanel } = mount(studio);
    const root = screen.getByTestId('direct-panel');
    fireEvent.keyDown(root, { key: '5', code: 'Digit5' });
    expect(patchCalls(studio)[0][0][0].patch).toMatchObject({ shot: SHOTS[4].id });
    fireEvent.keyDown(root, { key: '@', code: 'Digit2', shiftKey: true });
    expect(patchCalls(studio)[1][0][0].patch).toMatchObject({ angle: 'low angle' });
    fireEvent.keyDown(root, { key: 'm', code: 'KeyM' });
    expect(screen.getByTestId('direct-tab-mood').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(root, { key: ']', code: 'BracketRight' });
    expect(onPanel).toHaveBeenLastCalledWith('pn_direct_3');
    fireEvent.keyDown(root, { key: '[', code: 'BracketLeft' });
    expect(onPanel).toHaveBeenLastCalledWith('pn_direct_1');
  });
});

describe('Panel sheet: the bottom bar', () => {
  it('drawn and matching: no spend control', () => {
    mount(makeStudio(directDemoDoc('drawn'), { caps: BYOK_CAPS }));
    expect(screen.getByTestId('direct-bar-line').textContent).toBe('Drawn · matches the plan');
    expect(screen.queryByTestId('direct-redraw')).toBeNull();
  });

  it('drawn, then changed: the count, "Redraw panel 2" with its dollar price on an own key, in ink only', () => {
    mount(makeStudio(directDemoDoc('changed'), { caps: BYOK_CAPS }));
    expect(screen.getByTestId('direct-bar-line').textContent).toBe('Changed since drawn · 2 changes · needs a redraw');
    const redraw = screen.getByTestId('direct-redraw');
    expect(redraw.textContent).toMatch(/^Redraw panel 2 · ≈ \$\d/);
    const bar = screen.getByTestId('direct-bar');
    expect(bar.outerHTML).not.toMatch(COLOUR);
  });

  it('Redraw sends one fix_panel redraw of only that panel, with the change in words, its picks and the quote', async () => {
    const doc = directDemoDoc('changed');
    const studio = makeStudio(doc, { caps: BYOK_CAPS });
    mount(studio);
    fireEvent.click(screen.getByTestId('direct-redraw'));
    await waitFor(() => expect(studio.act).toHaveBeenCalledTimes(1));
    const sent = actCalls(studio)[0];
    expect(sent).toMatchObject({ type: 'fix_panel', pageId: PAGE, panelId: PANEL, mode: 'redraw', quotedUsd: expect.any(Number) });
    expect(sent.quotedUsd).toBeGreaterThan(0);
    expect(sent.picks).toEqual(expect.arrayContaining(['shot:close_up', 'mood:night']));
    expect(sent.instruction).toMatch(/CLOSE-UP/);
    expect(sent.instruction).toMatch(/Same moment and the same people/);
    // The run is on its way: the button waits and the line says so.
    expect(screen.getByTestId('direct-bar-line').textContent).toMatch(/^Redrawing panel 2 · /);
  });

  it('on DreamStream’s allowance the price is a share of their usage: no $ anywhere in the sheet', () => {
    showUsagePrices(1);
    mount(makeStudio(directDemoDoc('changed'), { caps: DEFAULT_CAPS }));
    expect(screen.getByTestId('direct-redraw').textContent).toMatch(/of your usage/);
    expect(screen.getByTestId('direct-panel').textContent).not.toContain('$');
  });

  it('a page drawing now: the tiles wait and the line says why', () => {
    const doc = directDemoDoc('changed');
    doc.pages[0].render = { ...doc.pages[0].render, status: 'rendering' };
    const studio = makeStudio(doc, { caps: BYOK_CAPS });
    mount(studio);
    expect(screen.getByTestId('direct-bar-line').textContent).toBe('Page 1 is being drawn. Changes wait until it finishes.');
    const close = screen.getByRole('radio', { name: /Close-up/ }) as HTMLButtonElement;
    expect(close.disabled).toBe(true);
    expect(screen.queryByTestId('direct-redraw')).toBeNull();
  });

  it('a changed panel without checked edges offers "Open the page" instead of a redraw', () => {
    const doc = directDemoDoc('changed');
    doc.pages[0].render = { ...doc.pages[0].render, cuts: undefined };
    const onOpenPage = vi.fn();
    mount(makeStudio(doc, { caps: BYOK_CAPS }), { onOpenPage });
    expect(screen.queryByTestId('direct-redraw')).toBeNull();
    expect(screen.getByTestId('direct-bar-line').textContent).toMatch(/^Changed since drawn .* Mark an area/);
    fireEvent.click(screen.getAllByTestId('direct-open-page')[0]);
    expect(onOpenPage).toHaveBeenCalledTimes(1);
  });

  it('directBarOf: free before drawing, current, changed with the count, busy, held back', () => {
    const planned = directDemoDoc('planned');
    expect(directBarOf(planned, planned.pages[0], planned.pages[0].panels[1])).toMatchObject({ kind: 'free', canRedraw: false });
    const drawn = directDemoDoc('drawn');
    expect(directBarOf(drawn, drawn.pages[0], drawn.pages[0].panels[1])).toMatchObject({ kind: 'current' });
    const changed = directDemoDoc('changed');
    expect(directBarOf(changed, changed.pages[0], changed.pages[0].panels[1])).toMatchObject({ kind: 'changed', changes: 2, canRedraw: true });
    // Only panel 2 changed: panel 3 still matches what was drawn.
    expect(directBarOf(changed, changed.pages[0], changed.pages[0].panels[2])).toMatchObject({ kind: 'current' });
    const busy = applyOps(changed, [{ op: 'render', target: { kind: 'page', id: PAGE }, patch: { status: 'queued' } }]);
    expect(directBarOf(busy, busy.pages[0], busy.pages[0].panels[1])).toMatchObject({ kind: 'busy', readOnly: true });
  });
});

describe('Panel sheet: big pictures', () => {
  it('a picture book: Camera · Faces · Light, at most four tiles a row, the Magic row, no lens and no Fix tab', async () => {
    const studio = makeStudio(directDemoDoc('planned', { kids: true }), { caps: BYOK_CAPS });
    mount(studio);
    expect(screen.getByTestId('direct-panel').getAttribute('data-variant')).toBe('big');
    expect(screen.getAllByRole('tab').map((t) => t.textContent?.trim())).toEqual(['Camera', 'Faces', 'Light']);
    const magic = within(screen.getByTestId('direct-magic')).getAllByRole('button');
    expect(magic.map((b) => b.textContent?.trim())).toEqual(['Zoom in', 'Night time', 'Make it funny', 'Golden light']);
    expect(screen.queryByRole('button', { name: /More/ })).toBeNull();
    const grid = screen.getByRole('radiogroup', { name: 'Shot' });
    expect((grid as HTMLElement).style.getPropertyValue('--cols')).toBe('4');
    // No age words and no questions anywhere.
    expect(screen.getByTestId('direct-panel').textContent).not.toMatch(/\b(child|kid|age|years? old)\b|\?/i);
    fireEvent.click(magic[1]);
    expect(patchCalls(studio)[0][0][0].patch).toMatchObject({ mood: 'night' });
  });
});

describe('the gallery demo', () => {
  it('shows a planned panel, a drawn one that changed and the big-picture variant', () => {
    render(<DirectGallery />);
    expect(screen.getByTestId('direct-gallery-planned')).toBeTruthy();
    expect(within(screen.getByTestId('direct-gallery-changed')).getByTestId('direct-redraw')).toBeTruthy();
    expect(within(screen.getByTestId('direct-gallery-kids')).getByTestId('direct-magic')).toBeTruthy();
  });
});

// Kept last: a fake timer would leak into the tests above.
describe('Panel sheet: a landed redraw', () => {
  it('reads "Panel 2 redrawn" with the earlier take back (free) and History', async () => {
    const doc = directDemoDoc('changed');
    const studio = makeStudio(doc, { caps: BYOK_CAPS });
    const view = mount(studio);
    fireEvent.click(screen.getByTestId('direct-redraw'));
    await waitFor(() => expect(studio.act).toHaveBeenCalledTimes(1));
    const from = doc.pages[0].render.asset!.path;
    const landed: ComicDoc = {
      ...doc,
      pages: [{ ...doc.pages[0], render: { ...doc.pages[0].render, asset: { ...doc.pages[0].render.asset!, path: `${from}.v2` }, parentPath: from, history: [doc.pages[0].render.asset!] } }]
    };
    await act(async () => {
      view.rerender(<DirectPanel studio={{ ...studio, doc: landed }} pageId={PAGE} panelId={PANEL} onPanel={() => undefined} onClose={() => undefined} />);
    });
    expect(screen.getByTestId('direct-bar-line').textContent).toMatch(/^Panel 2 redrawn · ≈ \$/);
    fireEvent.click(screen.getByTestId('direct-earlier'));
    await waitFor(() => expect(actCalls(studio).some((a) => a.type === 'restore_render' && a.path === from)).toBe(true));
  });
});
