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
import { directEdit, type DirectChange } from '../../../../shared/comic/direct/ops';
import { panelRedrawMeta } from '../../../../shared/comic/direct/redrawMeta';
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

/** A local studio with a real undo stack (the gallery's), rendered around the sheet; [ and ] move it between panels. */
const Live: React.FC<{ doc: ComicDoc; onOps?: Parameters<typeof useDirectDemoStudio>[1] }> = ({ doc, onOps }) => {
  const studio = useDirectDemoStudio(doc, onOps);
  const [panelId, setPanelId] = React.useState(PANEL);
  return (
    <>
      <span data-testid="live-shot">{studio.doc!.pages[0].panels[1].shot}</span>
      <DirectPanel studio={studio} pageId={PAGE} panelId={panelId} onPanel={setPanelId} onClose={() => undefined} />
    </>
  );
};

/** A doc after one free pick on panel 2 (or another panel). */
const picked = (doc: ComicDoc, change: DirectChange, panelId = PANEL): ComicDoc => {
  const edit = directEdit(doc, { pageId: PAGE, panelId }, change);
  if (edit.ok === false) throw new Error(edit.reason);
  return applyOps(doc, edit.ops);
};

describe('Panel sheet: tabs and pictures', () => {
  it('four tabs of icon and word; each tab is radiogroups of picture tiles; the current shot says "Now"', () => {
    mount(makeStudio(directDemoDoc('planned'), { caps: BYOK_CAPS }));
    expect(screen.getByTestId('direct-title').textContent).toBe('Page 1 · Panel 2');
    expect(screen.getAllByRole('tab').map((t) => t.textContent?.trim())).toEqual(['Camera', 'Mood', 'People', 'Words', 'Fix']);
    const shots = screen.getByRole('radiogroup', { name: 'Shot' });
    const tiles = within(shots).getAllByRole('radio');
    expect(tiles).toHaveLength(SHOTS.length + 1);
    // The Director chooses the camera until the person picks: Auto is checked, the plan's shot says "Now".
    expect(tiles[0].getAttribute('aria-checked')).toBe('true');
    expect(within(shots).getByRole('radio', { name: /Waist up/ }).textContent).toMatch(/Now/);
    expect(screen.getByRole('radiogroup', { name: 'Camera angle' })).toBeTruthy();
    // Five small tiles to a row: the words wrap rather than cut ("Over the shoulder" stays whole).
    for (const label of within(shots).getAllByRole('radio').map((t) => t.querySelector('[data-slot="preset-label"]'))) {
      expect(label?.className).not.toMatch(/\btruncate\b/);
    }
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
    expect(opts).toMatchObject({ undo: true, label: 'Close-up on panel 2' });
    // One pick, one Undo: never merged into the pick before it.
    expect(opts.coalesce).toBeUndefined();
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
    // The name is on the button itself, not only for a screen reader.
    expect(undo.textContent).toBe('Undo · Eyes only on panel 2');
    fireEvent.click(undo);
    await waitFor(() => expect(screen.getByTestId('live-shot').textContent).toBe('medium'));
    expect(screen.queryByTestId('direct-undo')).toBeNull();
  });

  it('two quick picks are two Undos, each named; moving to another panel leaves the last pick’s Undo behind', async () => {
    render(<Live doc={directDemoDoc('planned')} />);
    fireEvent.click(screen.getByRole('radio', { name: /^Close-up/ }));
    fireEvent.click(screen.getByRole('radio', { name: /^Wide/ }));
    await waitFor(() => expect(screen.getByTestId('live-shot').textContent).toBe('wide'));
    expect(screen.getByTestId('direct-undo').textContent).toBe('Undo · Wide on panel 2');
    fireEvent.click(screen.getByTestId('direct-undo'));
    await waitFor(() => expect(screen.getByTestId('live-shot').textContent).toBe('close_up'));
    fireEvent.click(screen.getByRole('radio', { name: /^Wide/ }));
    await waitFor(() => expect(screen.getByTestId('direct-undo')).toBeTruthy());
    fireEvent.keyDown(screen.getByTestId('direct-panel'), { key: ']', code: 'BracketRight' });
    await waitFor(() => expect(screen.getByTestId('direct-title').textContent).toBe('Page 1 · Panel 3'));
    expect(screen.queryByTestId('direct-undo')).toBeNull();
  });

  it('arrow keys stay in the sheet: Looking and Lens are one Tab stop each, and an arrow moves and chooses', () => {
    const studio = makeStudio(directDemoDoc('planned'), { caps: BYOK_CAPS });
    mount(studio, { initialTab: 'people' });
    const behind = vi.fn();
    document.addEventListener('keydown', behind);
    try {
      const looking = screen.getByRole('radiogroup', { name: 'Where Maya looks' });
      const radios = within(looking).getAllByRole('radio');
      expect(radios.map((r) => r.textContent)).toEqual(['Anywhere', 'At us', 'Left', 'Right', 'Up', 'Down', 'At Leo']);
      expect(radios.filter((r) => r.tabIndex === 0)).toEqual([radios[0]]);
      radios[0].focus();
      fireEvent.keyDown(radios[0], { key: 'ArrowRight', code: 'ArrowRight' });
      expect(patchCalls(studio)[0][0][0].patch.direction).toMatchObject({ cast: { c_maya: { gaze: 'at the reader' } } });
      expect(document.activeElement).toBe(radios[1]);
      // Any arrow in the sheet, on a radio or a plain button, never reaches the page behind it.
      fireEvent.keyDown(screen.getByRole('button', { name: 'Add Lantern to panel 2' }), { key: 'ArrowLeft', code: 'ArrowLeft' });
      fireEvent.click(screen.getByTestId('direct-tab-camera'));
      fireEvent.click(screen.getByRole('button', { name: /^More/ }));
      const lenses = within(screen.getByRole('radiogroup', { name: 'Lens' })).getAllByRole('radio');
      expect(lenses.filter((r) => r.tabIndex === 0)).toEqual([lenses[0]]);
      fireEvent.keyDown(lenses[0], { key: 'ArrowRight', code: 'ArrowRight' });
      expect(behind).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', behind);
    }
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

  it('a page out of date for a change no panel records: the page says so, and no panel offers to spend', () => {
    // Drawn before panels were recorded, then panel 2 changed: no panel can name it or make the page current.
    const older = directDemoDoc('changed');
    older.pages[0].render = { ...older.pages[0].render, parts: undefined };
    for (const panel of older.pages[0].panels) {
      expect(directBarOf(older, older.pages[0], panel)).toMatchObject({ kind: 'page', canRedraw: false, changes: 0 });
    }
    // Drawn with its parts, then the book's style changed: the same, on every panel.
    const drawn = directDemoDoc('drawn');
    const restyled = applyOps(drawn, [{ op: 'style', patch: { spec: `${drawn.style.spec} Heavy ink washes.` } }]);
    expect(directBarOf(restyled, restyled.pages[0], restyled.pages[0].panels[0])).toMatchObject({ kind: 'page' });
    mount(makeStudio(older, { caps: BYOK_CAPS }));
    expect(screen.getByTestId('direct-bar-line').textContent).toBe('Page 1 changed since it was drawn · redraw the page to show it');
    expect(screen.queryByTestId('direct-redraw')).toBeNull();
  });

  it('a changed panel on a page that stays out of date after its redraw says so before the spend', () => {
    // Drawn before the page-wide record existed (every page drawn before this release): the panel's redraw draws its
    // change, but what else moved can't be told, so the page keeps reading out of date until it is redrawn whole.
    const changed = directDemoDoc('changed');
    const { page: _page, sheets: _sheets, ...older } = changed.pages[0].render.parts!;
    changed.pages[0].render = { ...changed.pages[0].render, parts: older };
    expect(directBarOf(changed, changed.pages[0], changed.pages[0].panels[1])).toMatchObject({ kind: 'changed', canRedraw: true, pageToo: true });
    // Another panel with nothing of its own to draw reads current: the change is panel 2's own, and its redraw draws it.
    expect(directBarOf(changed, changed.pages[0], changed.pages[0].panels[2])).toMatchObject({ kind: 'current', canRedraw: false });
    // What the server will do agrees: this panel's redraw keeps the page out of date.
    const meta = panelRedrawMeta(changed, changed.pages[0], changed.pages[0].render, [PANEL], true);
    expect(meta.specHash).toBe(changed.pages[0].render.specHash);
    mount(makeStudio(changed, { caps: BYOK_CAPS }));
    expect(screen.getByTestId('direct-bar-line').textContent).toBe('Changed since drawn · 2 changes · needs a redraw · page 1 stays out of date until it’s redrawn whole');
    expect(screen.getByTestId('direct-redraw')).toBeTruthy();
    // A page whose only change is this panel's own: no such words (the demo's "changed" state).
    expect(directBarOf(directDemoDoc('changed'), directDemoDoc('changed').pages[0], directDemoDoc('changed').pages[0].panels[1]).pageToo).toBe(false);
  });
});

describe('Panel sheet: big pictures', () => {
  it('a picture book: Camera · Faces · Light · Words, at most four tiles a row, the Magic row, no lens and no Fix tab', async () => {
    const studio = makeStudio(directDemoDoc('planned', { kids: true }), { caps: BYOK_CAPS });
    mount(studio);
    expect(screen.getByTestId('direct-panel').getAttribute('data-variant')).toBe('big');
    expect(screen.getAllByRole('tab').map((t) => t.textContent?.trim())).toEqual(['Camera', 'Faces', 'Light', 'Words']);
    const magic = within(screen.getByTestId('direct-magic')).getAllByRole('button');
    expect(magic.map((b) => b.textContent?.trim())).toEqual(['Zoom in', 'Night time', 'Funny face', 'Golden light']);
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

  it('a Redraw in the gallery answers at once as a preview and never spins', async () => {
    render(<DirectGallery />);
    const changed = screen.getByTestId('direct-gallery-changed');
    fireEvent.click(within(changed).getByTestId('direct-redraw'));
    await waitFor(() => expect(within(changed).getByTestId('direct-bar-line').textContent).toBe('This is a preview: nothing is drawn or charged here.'));
    expect(within(changed).getByTestId('direct-redraw').getAttribute('aria-busy')).not.toBe('true');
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
    // The server's new version: this panel drawn from its plan (VIS-1 redrawMeta), the page current again.
    const meta = panelRedrawMeta(doc, doc.pages[0], doc.pages[0].render, [PANEL], true);
    const landed: ComicDoc = {
      ...doc,
      pages: [{ ...doc.pages[0], render: { ...doc.pages[0].render, ...meta, asset: { ...doc.pages[0].render.asset!, path: `${from}.v2` }, parentPath: from, history: [doc.pages[0].render.asset!] } }]
    };
    await act(async () => {
      view.rerender(<DirectPanel studio={{ ...studio, doc: landed }} pageId={PAGE} panelId={PANEL} onPanel={() => undefined} onClose={() => undefined} />);
    });
    expect(screen.getByTestId('direct-bar-line').textContent).toMatch(/^Panel 2 redrawn · ≈ \$/);
    expect(screen.queryByTestId('direct-redraw')).toBeNull();
    // A new pick on the redrawn panel: the bar says it changed again and offers Redraw, with the earlier take beside it.
    const again = picked(landed, { kind: 'angle', angle: 'high' });
    await act(async () => {
      view.rerender(<DirectPanel studio={{ ...studio, doc: again }} pageId={PAGE} panelId={PANEL} onPanel={() => undefined} onClose={() => undefined} />);
    });
    expect(screen.getByTestId('direct-bar-line').textContent).toBe('Changed since drawn · 1 change · needs a redraw');
    expect(screen.getByTestId('direct-bar').getAttribute('data-state')).toBe('changed');
    expect(screen.getByTestId('direct-redraw')).toBeTruthy();
    fireEvent.click(screen.getByTestId('direct-earlier'));
    await waitFor(() => expect(actCalls(studio).some((a) => a.type === 'restore_render' && a.path === from)).toBe(true));
  });
});

describe('the bar on a page drawn before the page-wide record (VIS-1 parts per panel only)', () => {
  it('the changed panel offers its own redraw and says the page stays out of date; another panel reads current', async () => {
    const { directBarOf } = await import('./directModel');
    const { directDemoDoc } = await import('./DirectGallery');
    const { directEdit } = await import('../../../../shared/comic/direct/ops');
    const { applyOps } = await import('../../../../shared/comic/ops');
    const base = directDemoDoc('drawn');
    const older = { ...base, pages: base.pages.map((p) => { const { page: _p, sheets: _s, ...parts } = p.render.parts!; return { ...p, render: { ...p.render, parts } }; }) };
    const edit = directEdit(older, { pageId: older.pages[0].id, panelId: 'pn_direct_2' }, { kind: 'shot', shot: 'close_up' });
    if (edit.ok === false) throw new Error(edit.reason);
    const doc = applyOps(older, edit.ops);
    const page = doc.pages[0];
    const changed = directBarOf(doc, page, page.panels.find((p) => p.id === 'pn_direct_2')!);
    expect(changed).toMatchObject({ kind: 'changed', canRedraw: true, pageToo: true });
    expect(changed.line).toContain('stays out of date until it’s redrawn whole');
    const other = page.panels.find((p) => p.id !== 'pn_direct_2')!;
    expect(directBarOf(doc, page, other).kind).toBe('current');
  });
});
