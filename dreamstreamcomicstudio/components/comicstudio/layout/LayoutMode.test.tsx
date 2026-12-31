// Layout mode on screen (LAY-3; docs/features/pro-edit.md § Layout mode, page-compositions.md § Shape it by hand): the
// lines between pictures are sliders (spoken values, 1 % and Shift 5 % steps, Enter for the tilt, Esc steps back then
// leaves), the panels are named buttons after them (Enter cycles the corners), every change is ONE patch with an Undo
// toast, refusals are said in words, kids get 56 px handles and plain words, and on a drawn page the fit words and the
// two "Redraw … to fit" asks behave as direct asks (start at once with their price; governed people never see $; no
// colour beside a price). In the page editor, Layout mode is offered only where it can work. Synthetic docs; act and
// patch are fakes.

import React, { useMemo, useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { CUSTOM_COMPOSITION, type Box, type ComicDoc, type Page } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import { applyOps } from '../../../shared/comic/ops';
import { baseDoc, drawnPage, pageOf, panel, withPages } from '../../../shared/comic/editor/__fixtures__/editorDoc';
import { layoutModeOf, straightFramesOf } from '../../../shared/comic/editor/handLayout';
import { estimateDocJobs } from '../../../shared/comic/plan';
import { panelFixJobs } from '../../../shared/comic/panelFix';
import { DOLLAR_CONTEXT } from '../../../services/costDisplay';
import { costFormat } from '../conversation/cost';
import { resetUsageStatus, showUsagePrices } from '../conversation/testing/fixtures';
import { makeSampleDoc, makeStudio, SAMPLE_NOW } from '../board/__fixtures__/sampleDoc';
import { PageEditor } from '../board/PageEditor';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { ZoomContext } from '../mobile/touch/TouchCanvas';
import type { StudioController } from '../types';
import { LayoutMode } from './LayoutMode';
import type { LayoutPresentation } from '../board/layoutPresentation';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-layout-mode' } }) }));
const allowance = vi.hoisted(() => ({ status: null as unknown }));
vi.mock('../../usage/useUsageAllowance', () => ({ useUsageAllowance: () => allowance.status }));

const ON: StudioCaps = { ...DEFAULT_CAPS, composedPages: true, byok: true };
const KIDS: StudioCaps = { ...ON, youngCreator: true };
/** No hue, accent, spark, art or status colour: prices and the controls that spend stay ink. */
const COLOUR = /--ds-(?:hue|accent|spark|art|success|warning|danger|info|wash)|\b(?:text|bg|border)-(?:red|amber|green|emerald|orange|blue|sky|rose|ds-hue)/;

const tiers = (): ComicDoc => withPages(baseDoc(), [drawnPage('pg_a', 1, 'two-tiers', [panel('p1', 1), panel('p2', 2)])]);
const grid = (): ComicDoc => withPages(baseDoc(), [drawnPage('pg_a', 1, 'four-grid', [panel('p1', 1), panel('p2', 2), panel('p3', 3), panel('p4', 4)])]);
const withFrame = (doc: ComicDoc, id: string, box: (b: Box) => Box): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((pg) => ({ ...pg, panels: pg.panels.map((p) => (p.id === id ? { ...p, frame: { ...p.frame!, box: box(p.frame!.box) } } : p)) }))
});
/** Panel 1 reshaped past its drawing (a shorter, wider frame than was drawn). */
const unfit = (): ComicDoc => withFrame(tiers(), 'p1', (b) => ({ ...b, h: b.h * 0.6 }));
/** The page laid out by the person (its own 'custom' layout): in a book that takes cells it draws into its frames. */
const laidOut = (doc: ComicDoc): ComicDoc => ({ ...doc, pages: doc.pages.map((p) => ({ ...p, composition: { id: CUSTOM_COMPOSITION, v: 1, by: 'person' as const } })) });
const withRender = (doc: ComicDoc, render: Partial<Page['render']>): ComicDoc => ({ ...doc, pages: doc.pages.map((p) => ({ ...p, render: { ...p.render, ...render } as Page['render'] })) });

interface Spies {
  patch: Mock<(ops: DocOp[], opts?: unknown) => void>;
  act: Mock<(action: Record<string, unknown>) => Promise<unknown>>;
  onLeave: Mock<() => void>;
}

/** The studio's doc as patches leave it (patch applies the ops), so spoken values and the Undo follow the edit. */
const Harness: React.FC<{ initial: ComicDoc; caps: StudioCaps; spies: Spies; compose?: boolean; byok?: boolean; presentation?: LayoutPresentation; pro?: boolean }> = ({
  initial,
  caps,
  spies,
  compose,
  byok = true,
  presentation = 'popover',
  pro
}) => {
  const [doc, setDoc] = useState(initial);
  const studio: StudioController = useMemo(
    () =>
      makeStudio(doc, {
        caps,
        act: spies.act as unknown as StudioController['act'],
        patch: (async (ops: DocOp[], opts?: unknown) => {
          spies.patch(ops, opts);
          setDoc((d) => applyOps(d, ops));
        }) as StudioController['patch']
      }),
    [doc, caps, spies]
  );
  const page = doc.pages[0];
  const v = layoutModeOf(doc, page, caps);
  if (!v.on) return <p>Layout mode is off</p>;
  const view = compose === undefined ? v : { ...v, compose };
  return <LayoutMode studio={studio} page={page} view={view} rtl={false} pro={pro} presentation={presentation} barHost={null} byok={byok} onLeave={spies.onLeave as unknown as () => void} />;
};

const mount = (initial: ComicDoc, opts: { caps?: StudioCaps; compose?: boolean; byok?: boolean; presentation?: LayoutPresentation; pro?: boolean; zoom?: number } = {}) => {
  const spies: Spies = {
    patch: vi.fn<(ops: DocOp[], opts?: unknown) => void>(),
    act: vi.fn<(action: Record<string, unknown>) => Promise<unknown>>(async () => undefined),
    onLeave: vi.fn<() => void>()
  };
  const harness = <Harness initial={initial} caps={opts.caps ?? ON} spies={spies} compose={opts.compose} byok={opts.byok} presentation={opts.presentation} pro={opts.pro} />;
  // The stage's pinch zoom, as TouchCanvas provides it around the page.
  const utils = render(opts.zoom ? <ZoomContext.Provider value={{ scale: opts.zoom }}>{harness}</ZoomContext.Provider> : harness);
  return { ...utils, spies };
};

const gutters = () => screen.getAllByRole('slider');
const frameButton = (id: string) => document.querySelector<HTMLButtonElement>(`[data-testid="layout-frame-button"][data-panel="${id}"]`)!;
const tool = (id: string) => screen.getByTestId('layout-bar').querySelector<HTMLButtonElement>(`[data-tool="${id}"]`);
const toolIds = () => Array.from(screen.getByTestId('layout-bar').querySelectorAll('[data-tool]')).map((b) => b.getAttribute('data-tool'));
const pick = (id: string) => fireEvent.click(frameButton(id));
const lastOps = (spies: Spies): DocOp[] => spies.patch.mock.calls[spies.patch.mock.calls.length - 1][0];
const p1Box = (doc: ComicDoc) => straightFramesOf(doc, pageOf(doc, 'pg_a'))[0];

beforeEach(() => {
  resetUsageStatus();
  allowance.status = null;
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
  vi.restoreAllMocks();
});

describe('the lines between pictures are sliders', () => {
  it('a slider per line, spoken by its pictures and where it sits; vertical between rows', () => {
    mount(tiers());
    const [line] = gutters();
    expect(gutters()).toHaveLength(1);
    expect(line.getAttribute('aria-valuetext')).toMatch(/^Line between pictures 1 and 2, \d+% from the top$/);
    expect(line.getAttribute('aria-orientation')).toBe('vertical');
    expect(line.getAttribute('aria-valuemin')).toBe('0');
    expect(line.getAttribute('aria-valuemax')).toBe('100');
    expect(line.getAttribute('tabindex')).toBe('0');
  });

  it('arrows move a line 1 % (Shift 5 %): one patch each, an Undo toast, the spoken value follows', () => {
    const doc = tiers();
    const before = p1Box(doc);
    const { spies } = mount(doc);
    const docListener = vi.fn();
    document.addEventListener('keydown', docListener);
    const v0 = Number(gutters()[0].getAttribute('aria-valuenow'));
    fireEvent.keyDown(gutters()[0], { key: 'ArrowDown' });
    expect(spies.patch).toHaveBeenCalledTimes(1);
    expect(p1Box(applyOps(doc, lastOps(spies))).h).toBeCloseTo(before.h + 0.01, 3);
    expect(Number(gutters()[0].getAttribute('aria-valuenow'))).toBe(v0 + 1);
    // The editor's own keys (its Esc closes the editor) never see a key the line used.
    expect(docListener).not.toHaveBeenCalled();
    const toast = screen.getByText(/^Move the line between /);
    expect(within(toast.parentElement!).getByRole('button', { name: /Undo/ })).toBeTruthy();

    fireEvent.keyDown(gutters()[0], { key: 'ArrowDown', shiftKey: true });
    expect(spies.patch).toHaveBeenCalledTimes(2);
    expect(Number(gutters()[0].getAttribute('aria-valuenow'))).toBe(v0 + 6);
    document.removeEventListener('keydown', docListener);
  });

  it('Undo on the toast puts the line back (one patch of the inverse)', () => {
    const doc = tiers();
    const { spies } = mount(doc);
    const v0 = gutters()[0].getAttribute('aria-valuenow');
    fireEvent.keyDown(gutters()[0], { key: 'ArrowUp' });
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    expect(spies.patch).toHaveBeenCalledTimes(2);
    expect(gutters()[0].getAttribute('aria-valuenow')).toBe(v0);
  });

  it('Enter switches a line’s arrows to its tilt (a slant, said so); Esc steps back, then leaves Layout mode', () => {
    const { spies } = mount(tiers());
    const line = () => gutters()[0];
    fireEvent.keyDown(line(), { key: 'Enter' });
    expect(line().getAttribute('data-tilting')).toBe('true');
    expect(line().getAttribute('aria-label')).toMatch(/\. Tilt$/);
    fireEvent.keyDown(line(), { key: 'ArrowRight' });
    expect(spies.patch).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/^Slant the line between /)).toBeTruthy();
    expect(line().getAttribute('aria-valuetext')).toMatch(/, slanted$/);
    fireEvent.keyDown(line(), { key: 'Escape' });
    expect(line().getAttribute('data-tilting')).toBeNull();
    expect(spies.onLeave).not.toHaveBeenCalled();
    fireEvent.keyDown(line(), { key: 'Escape' });
    expect(spies.onLeave).toHaveBeenCalledTimes(1);
  });

  it('two lines that meet on a small page can each be grabbed: one pill slides along its line', () => {
    const paper = { width: 600, height: 900 };
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => paper.width);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => paper.height);
    const share = (v: string) => parseFloat(v.replace('calc(', '')) / 100;
    const spot = (el: HTMLElement) => ({ x: share(el.style.left) * paper.width, y: share(el.style.top) * paper.height });
    const doc = () => withPages(baseDoc(), [drawnPage('pg_a', 1, 'big-top-two', [panel('p1', 1), panel('p2', 2), panel('p3', 3)])]);
    const pills = () => ({
      row: spot(gutters().find((el) => el.getAttribute('aria-orientation') === 'vertical')!),
      column: spot(gutters().find((el) => el.getAttribute('aria-orientation') !== 'vertical')!)
    });
    mount(doc());
    expect(pills().row.x).toBeCloseTo(300, 0);
    cleanup();
    Object.assign(paper, { width: 170, height: 255 });
    mount(doc());
    const { row, column } = pills();
    expect(Math.max(Math.abs(row.x - column.x), Math.abs(row.y - column.y))).toBeGreaterThanOrEqual(44);
  });

  it('Tab reaches the lines first, then the panels (DOM order, no tabindex games)', () => {
    mount(grid());
    const stops = Array.from(screen.getByTestId('layout-handles').querySelectorAll<HTMLElement>('[role="slider"], [data-testid="layout-frame-button"]'));
    const firstFrame = stops.findIndex((el) => el.getAttribute('data-testid') === 'layout-frame-button');
    expect(firstFrame).toBeGreaterThan(0);
    expect(stops.slice(0, firstFrame).every((el) => el.getAttribute('role') === 'slider')).toBe(true);
    expect(stops.slice(firstFrame).every((el) => el.getAttribute('data-testid') === 'layout-frame-button')).toBe(true);
  });
});

describe('handles under a pinch, and the phone dock', () => {
  it('a tap goes through a panel’s number to the panel (or the line) under it, and the arrow keys then move that panel', () => {
    mount(grid());
    expect(frameButton('p2').className).toContain('pointer-events-none');
    const body = document.querySelector<HTMLElement>('[data-testid="layout-frame"][data-panel="p2"]')!;
    fireEvent.pointerDown(body);
    fireEvent.click(body);
    expect(frameButton('p2')).toHaveFocus();
    expect(frameButton('p2')).toHaveAttribute('aria-pressed', 'true');
  });

  it('in a panel too small for its corner, the panel’s button sits in the middle, clear of the lines around it', () => {
    mount(grid());
    const button = frameButton('p1');
    expect(button.className).toContain('left-[min(var(--x),var(--mid-x))]');
    expect(button.className).toContain('top-[min(var(--y),var(--mid-y))]');
    expect(button.style.getPropertyValue('--mid-x')).toMatch(/^calc\([\d.]+% - 22px\)$/);
    expect(button.style.getPropertyValue('--mid-y')).toMatch(/^calc\([\d.]+% - 22px\)$/);
  });

  it('handles keep their screen size at any zoom: 44 px (56 px for kids) divided back out of the page’s scale', () => {
    mount(tiers(), { zoom: 3 });
    const [line] = gutters();
    expect(line.style.width).toBe('44px');
    expect(line.style.transform).toMatch(/^scale\(0\.333/);
    pick('p1');
    const corners = Array.from(document.querySelectorAll<HTMLElement>('[data-handle]'));
    expect(corners.length).toBeGreaterThan(0);
    for (const c of corners) expect(c.style.transform).toMatch(/^scale\(0\.333/);
    cleanup();
    // At fit (no zoom) nothing is scaled.
    mount(tiers());
    expect(gutters()[0].style.transform).toBe('');
  });

  it("a panel's button sits clear of its corner handles (they reach half a handle past the corner), at any zoom", () => {
    mount(tiers());
    pick('p1');
    // 44 px handles reach 22 px past a corner on screen; the button starts 24 px in, so a tap on it never grabs a corner.
    expect(frameButton('p1').style.getPropertyValue('--x')).toMatch(/\+ 24px\)$/);
    expect(frameButton('p1').style.getPropertyValue('--y')).toMatch(/\+ 24px\)$/);
    cleanup();
    mount(tiers(), { zoom: 2 });
    expect(frameButton('p1').style.getPropertyValue('--x')).toMatch(/\+ 12px\)$/);
  });

  it('docked on a phone, the bar scrolls inside its cap instead of growing over the page', () => {
    mount(tiers(), { presentation: 'dock' });
    pick('p1');
    const bar = screen.getByTestId('layout-bar');
    expect(bar.getAttribute('data-presentation')).toBe('dock');
    for (const k of ['min-h-0', 'overflow-y-auto', 'overscroll-contain']) expect(bar.className.split(/\s+/)).toContain(k);
  });
});

describe('the panels are named buttons', () => {
  it('each panel says its number, shape and place; Enter picks, then cycles its corners; Esc steps back', () => {
    const { spies } = mount(grid());
    expect(frameButton('p1').getAttribute('aria-label')).toBe('Panel 1, tall, top left');
    expect(frameButton('p4').getAttribute('aria-label')).toBe('Panel 4, tall, bottom right');
    fireEvent.keyDown(frameButton('p1'), { key: 'Enter' });
    expect(frameButton('p1').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByTestId('layout-corner')).toHaveLength(4);
    fireEvent.keyDown(frameButton('p1'), { key: 'Enter' });
    expect(frameButton('p1').getAttribute('aria-label')).toMatch(/\. bottom right corner$/i);
    fireEvent.keyDown(frameButton('p1'), { key: 'Escape' });
    expect(frameButton('p1').getAttribute('aria-label')).toBe('Panel 1, tall, top left');
    expect(spies.onLeave).not.toHaveBeenCalled();
    fireEvent.keyDown(frameButton('p1'), { key: 'Escape' });
    expect(spies.onLeave).toHaveBeenCalledTimes(1);
  });

  it('with a corner chosen, arrows resize from it: one patch', () => {
    const doc = grid();
    const before = p1Box(doc);
    const { spies } = mount(doc);
    fireEvent.keyDown(frameButton('p1'), { key: 'Enter' });
    fireEvent.keyDown(frameButton('p1'), { key: 'Enter' });
    fireEvent.keyDown(frameButton('p1'), { key: 'ArrowLeft' });
    expect(spies.patch).toHaveBeenCalledTimes(1);
    const after = p1Box(applyOps(doc, lastOps(spies)));
    expect(after.x).toBeCloseTo(before.x, 3);
    expect(after.w).toBeLessThan(before.w);
  });

  it('adults: 44 px handles; Panel words; Bigger · Split · Join · Edge · More once a panel is picked', () => {
    mount(tiers());
    expect(gutters()[0].style.width).toBe('44px');
    expect(toolIds()).toEqual(['more']);
    pick('p1');
    expect(toolIds()).toEqual(['bigger', 'split', 'join', 'edge', 'more']);
    expect(within(screen.getByTestId('layout-bar')).getByRole('heading').textContent).toBe('Panel 1');
  });
});

describe('the bar: one edit each, refusals in words', () => {
  it('Split makes two panels of one: one patch and its Undo toast', () => {
    const doc = tiers();
    const { spies } = mount(doc);
    pick('p1');
    fireEvent.click(tool('split')!);
    expect(spies.patch).toHaveBeenCalledTimes(1);
    expect(pageOf(applyOps(doc, lastOps(spies)), 'pg_a').panels).toHaveLength(3);
    expect(screen.getByRole('button', { name: /Undo/ })).toBeTruthy();
  });

  it('Join on a drawn page is refused in words (nothing changes)', () => {
    const { spies } = mount(tiers());
    pick('p1');
    fireEvent.click(tool('join')!);
    expect(spies.patch).not.toHaveBeenCalled();
    expect(screen.getByTestId('layout-notice').textContent).toMatch(/drawn separately/);
  });

  it('Edge and More open in place; Shadow is one edit; Done leaves', () => {
    const { spies } = mount(tiers());
    pick('p1');
    fireEvent.click(tool('edge')!);
    expect(within(screen.getByTestId('layout-edges')).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Straight', 'Slant', 'Open', 'To the edge']);
    fireEvent.click(tool('more')!);
    expect(screen.queryByTestId('layout-edges')).toBeNull();
    const shadow = screen.getByTestId('layout-shadow');
    expect([shadow.textContent, shadow.getAttribute('aria-pressed')]).toEqual(['Shadow', 'false']);
    fireEvent.click(shadow);
    expect(spies.patch).toHaveBeenCalledTimes(1);
    // One stable name: aria-pressed alone says it is on.
    expect([screen.getByTestId('layout-shadow').textContent, screen.getByTestId('layout-shadow').getAttribute('aria-pressed')]).toEqual(['Shadow', 'true']);
    expect(screen.getByTestId('layout-mirror')).toBeTruthy();
    fireEvent.click(screen.getByTestId('layout-done'));
    expect(spies.onLeave).toHaveBeenCalledTimes(1);
  });

  it('Pro: the chosen panel’s numbers (X, Y, W, H) in the bar', () => {
    mount(tiers(), { pro: true });
    expect(screen.queryByTestId('layout-numbers')).toBeNull();
    pick('p1');
    const numbers = screen.getByTestId('layout-numbers');
    for (const k of ['X', 'Y', 'W', 'H']) expect(within(numbers).getByText(k)).toBeTruthy();
  });

  it('while the page draws, the tools and lines wait and say why', () => {
    mount(withRender(tiers(), { status: 'rendering' }));
    expect(screen.getByTestId('layout-waiting').textContent).toBe("Page 1 is being drawn. Change its layout when it's done.");
    expect(gutters()[0].getAttribute('aria-disabled')).toBe('true');
    pick('p1');
    expect(tool('split')!.disabled).toBe(true);
  });

  it('a page that reads out of order says so softly, with a free Renumber (one patch)', () => {
    const doc = grid();
    const page = pageOf(doc, 'pg_a');
    const [b2, b3] = [page.panels[1].frame!.box, page.panels[2].frame!.box];
    const swapped = withFrame(withFrame(doc, 'p2', () => b3), 'p3', () => b2);
    const { spies } = mount(swapped);
    const note = screen.getByTestId('layout-order-note');
    expect(note.textContent).toContain('Readers may read panel 3 before panel 2');
    fireEvent.click(within(note).getByRole('button', { name: 'Renumber the panels' }));
    expect(spies.patch).toHaveBeenCalledTimes(1);
    expect(lastOps(spies).some((op) => op.op === 'panels_order')).toBe(true);
    expect(screen.queryByTestId('layout-order-note')).toBeNull();
  });
});

describe('kids', () => {
  it('56 px round handles, plain words, Bigger · Split · Join on the bar and Edges behind More', () => {
    mount(tiers(), { caps: KIDS });
    expect(screen.getByTestId('layout-bar').getAttribute('data-kids')).toBe('true');
    expect(gutters()[0].style.width).toBe('56px');
    expect(gutters()[0].getAttribute('aria-valuetext')).toMatch(/^The white line between pictures 1 and 2/);
    expect(frameButton('p1').getAttribute('aria-label')).toMatch(/^Picture 1, /);
    pick('p1');
    expect(toolIds()).toEqual(['bigger', 'split', 'join', 'more']);
    expect(within(screen.getByTestId('layout-bar')).getByRole('heading').textContent).toBe('Picture 1');
    fireEvent.click(tool('more')!);
    const more = screen.getByTestId('layout-more');
    expect(within(more).getByText('Edges')).toBeTruthy();
    expect(within(more).getByRole('radio', { name: 'Picture to the edge' })).toBeTruthy();
    expect(within(more).getByTestId('layout-shadow').textContent).toBe('Shadow');
    // Only Edges and Shadow: Breathing room and Mirror stay adult tools.
    expect(within(more).queryByTestId('layout-mirror')).toBeNull();
    expect(within(more).queryByText('More space')).toBeNull();
  });
});

describe('fit words and the redraws on a drawn page', () => {
  it('a frame inside its drawing fits (free); nothing to redraw', () => {
    mount(tiers());
    pick('p1');
    expect(screen.getByTestId('layout-fit-word').textContent).toBe('Panel 1 · Fits the drawing');
    expect(screen.queryByTestId('layout-redraw-panel')).toBeNull();
    expect(screen.queryByTestId('layout-redraw-page')).toBeNull();
  });

  it('no pick: the page says which panel needs a redraw; picked: the panel’s own word and its direct ask', async () => {
    const doc = unfit();
    const { spies } = mount(doc, { compose: false });
    expect(screen.getByTestId('layout-fit-word').textContent).toBe('Panel 1 needs a redraw to fit.');
    expect(screen.queryByTestId('layout-redraw-panel')).toBeNull();
    pick('p1');
    expect(screen.getByTestId('layout-fit-word').textContent).toBe('Panel 1 · Needs a redraw to fit');
    const ask = screen.getByTestId('layout-redraw-panel');
    const usd = estimateDocJobs(doc, panelFixJobs(), { byok: true }).usd;
    const price = costFormat(DOLLAR_CONTEXT).approx(usd);
    expect(ask.textContent).toBe(`Redraw panel 1 to fit · ${price}`);
    // Where the page does not draw into its frames, the whole-page redraw is not offered (it would not draw them).
    expect(screen.queryByTestId('layout-redraw-page')).toBeNull();
    // A direct ask: it starts at once with its quote (no Approve card here); the balance check still stops it server-side.
    fireEvent.click(ask);
    await waitFor(() => expect(spies.act).toHaveBeenCalledTimes(1));
    expect(spies.act.mock.calls[0][0]).toEqual({ type: 'fix_panel', pageId: 'pg_a', panelId: 'p1', mode: 'extend', quotedUsd: usd });
    expect(spies.patch).not.toHaveBeenCalled();
  });

  it('the dotted outline and the fit word always agree: "Beyond this needs a redraw" exactly when it needs one', () => {
    for (const [doc, fits] of [
      [tiers(), true],
      [unfit(), false]
    ] as const) {
      mount(doc);
      // Pick panel 1, then take its first corner (the outline shows while a frame is being changed).
      fireEvent.keyDown(frameButton('p1'), { key: 'Enter' });
      fireEvent.keyDown(frameButton('p1'), { key: 'Enter' });
      const outline = screen.getByTestId('layout-reach');
      expect(outline.hasAttribute('data-past')).toBe(!fits);
      expect(screen.getByTestId('layout-fit-word').textContent).toBe(fits ? 'Panel 1 · Fits the drawing' : 'Panel 1 · Needs a redraw to fit');
      expect(screen.getByTestId('layout-notice').textContent).toBe(fits ? '' : 'Beyond this needs a redraw');
      cleanup();
    }
  });

  it('a drawn page in a book that takes cells, its frames moved without a layout of its own: only the panel’s ask', () => {
    // Frames moved by a path that is not a hand edit (a check's quick fix, an older edit): the page has no layout, so a
    // page redraw would draw from its sentence, not these frames. No page ask, no page quote.
    const doc = unfit();
    expect(layoutModeOf(doc, doc.pages[0], ON)).toMatchObject({ on: true, drawn: true, compose: true, cellsPage: false });
    mount(doc);
    pick('p1');
    expect(screen.getByTestId('layout-redraw-panel')).toBeTruthy();
    expect(screen.queryByTestId('layout-redraw-page')).toBeNull();
  });

  it('where the page draws into its frames, "Redraw page 1 to fit" too: the page into its frames', async () => {
    const doc = laidOut(unfit());
    expect(layoutModeOf(doc, doc.pages[0], ON)).toMatchObject({ cellsPage: true });
    const { spies } = mount(doc);
    pick('p1');
    const page = screen.getByTestId('layout-redraw-page');
    expect(page.textContent).toMatch(/^Redraw page 1 to fit · ≈ \$/);
    fireEvent.click(page);
    await waitFor(() => expect(spies.act).toHaveBeenCalledTimes(1));
    expect(spies.act.mock.calls[0][0]).toMatchObject({ type: 'render_pages', pageIds: ['pg_a'], force: true, followFrames: true });
    expect(typeof spies.act.mock.calls[0][0].quotedUsd).toBe('number');
  });

  it('a price that went up or a low balance stops at Approve: the words say so', async () => {
    const { spies } = mount(unfit());
    spies.act.mockResolvedValueOnce({ ok: true, gated: true });
    pick('p1');
    fireEvent.click(screen.getByTestId('layout-redraw-panel'));
    await waitFor(() => expect(screen.getByTestId('layout-redraw-status').textContent).toBe('Waiting for your Approve in the chat.'));
  });

  it('on DreamStream’s allowance: a share of their usage, never $', () => {
    showUsagePrices(1);
    mount(laidOut(unfit()), { caps: { ...DEFAULT_CAPS, composedPages: true }, byok: false });
    pick('p1');
    const fit = screen.getByTestId('layout-fit');
    expect(within(fit).getByTestId('layout-redraw-panel')).toBeTruthy();
    expect(within(fit).getByTestId('layout-redraw-page')).toBeTruthy();
    expect(fit.textContent).not.toContain('$');
    expect(fit.textContent).toMatch(/usage/);
  });

  it('no colour on or beside a price or a control that spends', () => {
    mount(laidOut(unfit()));
    pick('p1');
    expect(screen.getByTestId('layout-redraw-page')).toBeTruthy();
    const bar = screen.getByTestId('layout-bar');
    for (const el of [bar, ...Array.from(bar.querySelectorAll('*'))]) expect(String(el.getAttribute('class') ?? '')).not.toMatch(COLOUR);
  });

  it('kids: plain words on the fit and the ask', () => {
    mount(unfit(), { caps: KIDS });
    expect(screen.getByTestId('layout-fit-word').textContent).toBe('Picture 1 needs drawing again to fit.');
    pick('p1');
    expect(screen.getByTestId('layout-redraw-panel').textContent).toMatch(/^Draw picture 1 again to fit · /);
  });
});

describe('in the page editor', () => {
  const BOXES = [
    { x: 0, y: 0, w: 1, h: 0.5 },
    { x: 0, y: 0.5, w: 0.5, h: 0.5 },
    { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }
  ];
  /** Page 1 drawn and shown in its frames; page 2 planned, not drawn, no cells. */
  const framedDoc = () =>
    makeSampleDoc((d) => {
      const p = d.pages[0];
      p.artMode = 'panels';
      p.panels = p.panels.map((pn, i) => ({ ...pn, frame: { box: BOXES[i] } }));
      p.render = { ...p.render, cuts: { status: 'ok', by: 'user', at: 1, cuts: p.panels.map((pn, i) => ({ panelId: pn.id, drawn: i + 1, box: BOXES[i], conf: 1 })) } };
    });
  const open = (doc: ComicDoc, pageId: string, caps: StudioCaps) => {
    const studio = makeStudio(doc, { focusedPageId: pageId, caps });
    render(
      <FormFactorProvider value={formFactorFor({ w: 1280, h: 800 })}>
        <PageEditor studio={studio} doc={doc} pageId={pageId} />
      </FormFactorProvider>
    );
    return studio;
  };
  // The editor opens its panel on demand: fetched first, so a busy machine is not a failure.
  beforeAll(async () => {
    await import('./LayoutPanel');
  });
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
  });

  it('a drawn page shown in frames opens with the handles on the page and the bar', async () => {
    open(framedDoc(), 'pg_1', ON);
    expect(screen.getByRole('radio', { name: 'Layout' })).toHaveAttribute('aria-checked', 'true');
    expect(await screen.findByTestId('layout-mode')).toBeTruthy();
    expect(await screen.findByTestId('layout-bar')).toBeTruthy();
    expect(screen.getAllByRole('slider', { name: /^Line between pictures/ }).length).toBeGreaterThan(0);
  });

  it('no handles on a page not drawn yet without cells, and none with composed pages off: Layout has the page’s layouts instead', async () => {
    open(framedDoc(), 'pg_2', ON);
    expect(screen.queryByTestId('layout-mode')).toBeNull();
    expect(within(await screen.findByTestId('layout-panel')).getByRole('radiogroup', { name: 'Layouts for page 2' })).toBeInTheDocument();
    cleanup();
    open(framedDoc(), 'pg_1', { ...DEFAULT_CAPS });
    expect(screen.queryByTestId('layout-mode')).toBeNull();
  });

  it('a panel picked on the page is the one the Layout panel speaks of, and the other way round', async () => {
    open(framedDoc(), 'pg_1', ON);
    await screen.findByTestId('layout-mode');
    const chips = within(await screen.findByRole('radiogroup', { name: 'Panel to change' }));
    const ids = makeSampleDoc().pages[0].panels.map((p) => p.id);
    fireEvent.click(frameButton(ids[1]));
    await waitFor(() => expect(chips.getByRole('radio', { name: 'Panel 2' })).toBeChecked());
    fireEvent.click(chips.getByRole('radio', { name: 'Panel 3' }));
    await waitFor(() => expect(frameButton(ids[2])).toHaveAttribute('aria-pressed', 'true'));
    expect(frameButton(ids[1])).toHaveAttribute('aria-pressed', 'false');
  });

  it('in a children’s book the floating card waits until a picture is picked: the panel beside the page has the rest', async () => {
    open(framedDoc(), 'pg_1', KIDS);
    await screen.findByTestId('layout-mode');
    expect(screen.queryByTestId('layout-bar')).toBeNull();
    fireEvent.click(frameButton(makeSampleDoc().pages[0].panels[0].id));
    expect(await screen.findByTestId('layout-bar')).toBeTruthy();
  });

  describe('on a phone', () => {
    const phone = (doc: ComicDoc, caps: StudioCaps) => (
      <FormFactorProvider value={formFactorFor({ w: 390, h: 844, coarse: true })}>
        <PageEditor studio={makeStudio(doc, { focusedPageId: 'pg_1', caps })} doc={doc} pageId="pg_1" />
      </FormFactorProvider>
    );
    const sheet = () => screen.queryByRole('region', { name: 'Page tools sheet' });

    it('Move the panels brings up the layouts, in Layout, with one set of tools at the foot', async () => {
      render(phone(framedDoc(), KIDS));
      const move = await screen.findByTestId('layout-pick-look');
      expect(move).toHaveTextContent(/^Move the panels$/);
      expect(sheet()).toBeNull();
      fireEvent.click(move);
      expect(sheet()).toHaveAttribute('data-detent', 'half');
      expect(within(sheet()!).getByTestId('pe-layout')).toBeInTheDocument();
      expect(screen.getByTestId('layout-bar-host')).not.toBeVisible();
    });

    it('a layout picked in the sheet that gives the page its handles leaves the sheet where it is', async () => {
      const planned = makeSampleDoc();
      const { rerender } = render(phone(planned, ON));
      fireEvent.click(screen.getByRole('radio', { name: 'Layout' }));
      expect(sheet()).toHaveAttribute('data-detent', 'half');
      rerender(phone(framedDoc(), ON));
      expect(await screen.findByTestId('layout-mode')).toBeTruthy();
      expect(sheet()).toHaveAttribute('data-detent', 'half');
    });
  });

  it('a planned page keeps its sketch’s own numbers: the panel buttons are there, with no second number', async () => {
    const doc = withRender(laidOut(grid()), { status: 'none', asset: undefined, cuts: undefined });
    render(<LayoutMode studio={makeStudio(doc, { caps: ON })} page={doc.pages[0]} view={{ on: true, drawn: false, kids: false, compose: true, cellsPage: true }} rtl={false} presentation="popover" barHost={null} byok onLeave={() => undefined} />);
    expect(frameButton('p2')).toHaveAccessibleName(/^Panel 2/);
    expect(frameButton('p2').textContent).toBe('');
    cleanup();
    mount(grid());
    expect(frameButton('p2').textContent).toBe('2');
  });

  it('Esc in the panel bar puts the handles away, not the editor', async () => {
    const studio = open(framedDoc(), 'pg_1', ON);
    await screen.findByTestId('layout-bar');
    act(() => {
      screen.getByTestId('layout-done').focus();
    });
    fireEvent.keyDown(screen.getByTestId('layout-done'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('layout-mode')).toBeNull());
    expect(screen.getByRole('radio', { name: /Layout/ })).toBeTruthy();
    expect(studio.openPage).not.toHaveBeenCalledWith(null);
  });
});
