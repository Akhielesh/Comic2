// Fix one panel on screen (docs/features/pro-edit.md § Fix one panel): the chips a drawn panel offers, the one price
// line (dollars on the person's own key, a share of their usage for people on DreamStream's allowance, never a colour),
// what a tap sends, the typed field, and the states the streamed doc drives: fixing, waiting for Approve, refused,
// failed, "Panel 2 fixed" with Undo and History, back to the earlier take. Synthetic docs; act is a fake.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import { estimateDocJobs } from '../../../shared/comic/plan';
import { panelFixJobs } from '../../../shared/comic/panelFix';
import { DOLLAR_CONTEXT } from '../../../services/costDisplay';
import { costFormat } from '../conversation/cost';
import { resetUsageStatus, showUsagePrices } from '../conversation/testing/fixtures';
import { makeSampleDoc, makeStudio } from '../board/__fixtures__/sampleDoc';
import type { StudioController } from '../types';
import { PanelFixes } from './PanelFixes';
import { PanelFixHost } from './PanelFixHost';
import PanelPickLayer, { pickHint } from './PanelPickLayer';
import { PagesTab } from '../board/PagesTab';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { __resetPanelFixRuns } from './panelFixModel';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-panel-fix' } }) }));

const BOXES = [
  { x: 0, y: 0, w: 1, h: 0.5 },
  { x: 0, y: 0.5, w: 0.5, h: 0.5 },
  { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }
];
const FROM = 'u/proj/pages/p1.png';
const NEW = 'u/proj/pages/p1-fix.png';
const PAGE = 'pg_1';
const PANEL = 'pg_1_p2';
const BYOK_CAPS: StudioCaps = { ...DEFAULT_CAPS, byok: true };

/** Page 1 drawn, its three panels confirmed by the person (user cuts). */
const drawnDoc = (mutate?: (page: Page, doc: ComicDoc) => void): ComicDoc =>
  makeSampleDoc((d) => {
    const p = d.pages[0];
    p.render = { ...p.render, cuts: { status: 'ok', by: 'user', at: 1, cuts: p.panels.map((panel, i) => ({ panelId: panel.id, drawn: i + 1, box: BOXES[i], conf: 1 })) } };
    mutate?.(p, d);
  });

const dollars = (doc: ComicDoc) => costFormat(DOLLAR_CONTEXT).approx(estimateDocJobs(doc, panelFixJobs(), { byok: true }).usd);

const mount = (studio: StudioController, panelId = PANEL, byok = true) => {
  const view = render(<PanelFixes studio={studio} pageId={PAGE} panelId={panelId} byok={byok} />);
  return {
    ...view,
    rerenderWith: (next: StudioController) => view.rerender(<PanelFixes studio={next} pageId={PAGE} panelId={panelId} byok={byok} />)
  };
};
const section = () => screen.getByTestId('panel-fixes');
const chipLabels = () => within(section()).queryAllByRole('button').filter((b) => b.hasAttribute('data-fix')).map((b) => b.textContent);
const chip = (id: string) => section().querySelector<HTMLButtonElement>(`button[data-fix="${id}"]`)!;
const status = () => screen.getByTestId('panel-fix-status').textContent;
const actCalls = (studio: StudioController) => (studio.act as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);

/** No hue, accent, spark, art or status colour anywhere in the block: prices and spend chips stay ink. */
const COLOUR = /--ds-(?:hue|accent|spark|art|success|warning|danger|info|wash)|\b(?:text|bg|border)-(?:red|amber|green|emerald|orange|blue|sky|rose|ds-hue)/;

beforeEach(() => {
  resetUsageStatus();
  __resetPanelFixRuns();
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
  __resetPanelFixRuns();
});

describe('PanelFixes: chips and the one price line', () => {
  it('panel 2 offers six fixes, names Maya, and every chip points at one dollar price on the person’s own key', () => {
    const doc = drawnDoc();
    mount(makeStudio(doc, { caps: BYOK_CAPS }));
    expect(chipLabels()).toEqual(['Fix the hands', 'Match Maya to the sheet', 'Closer shot', 'Brighter', "Change Maya's expression…", "Say what's wrong"]);
    const price = screen.getByTestId('panel-fix-price');
    expect(price.textContent).toBe(`Draws only panel 2 again, in the same hand. The lettering stays. Each fix: ${dollars(doc)}.`);
    expect(dollars(doc)).toMatch(/^≈ \$\d/);
    for (const b of within(section()).getAllByRole('button')) expect(b.getAttribute('aria-describedby')).toBe(price.id);
    expect(screen.getByRole('heading', { name: 'Quick fixes · panel 2' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Fixes for panel 2' })).toBeTruthy();
    expect(section().getAttribute('data-view')).toBe('ready');
  });

  it('a panel with no named cast offers no match and no expression', () => {
    mount(makeStudio(drawnDoc(), { caps: BYOK_CAPS }), 'pg_1_p1');
    expect(chipLabels()).toEqual(['Fix the hands', 'Closer shot', 'Brighter', "Say what's wrong"]);
  });

  it('on DreamStream’s allowance the price is a share of their usage: no $ anywhere', () => {
    showUsagePrices(1);
    mount(makeStudio(drawnDoc(), { caps: DEFAULT_CAPS }), PANEL, false);
    const text = section().textContent ?? '';
    expect(text).not.toContain('$');
    expect(screen.getByTestId('panel-fix-price').textContent).toMatch(/Each fix: .*of your usage\.$/);
  });

  it('no colour on or beside the price or a chip that spends', () => {
    mount(makeStudio(drawnDoc(), { caps: BYOK_CAPS }));
    for (const el of [section(), ...Array.from(section().querySelectorAll('*'))]) expect(String(el.getAttribute('class') ?? '')).not.toMatch(COLOUR);
  });

  it('under reduced motion no button eases (the first chip takes focus as a sheet opens)', () => {
    mount(makeStudio(drawnDoc(), { caps: BYOK_CAPS }));
    expect(section().className.split(/\s+/)).toContain('motion-reduce:[&_button]:transition-none');
  });

  it('kid words: plain chips, no jargon, the same price', () => {
    const doc = drawnDoc();
    mount(makeStudio(doc, { caps: { ...BYOK_CAPS, simple: true, youngCreator: true } as StudioCaps }));
    expect(chipLabels()).toEqual(['Fix the hands', 'Make Maya look right', 'Move in closer', 'Make it brighter', "Change Maya's face…", 'Tell me what to fix']);
    expect(screen.getByRole('heading', { name: 'Fix panel 2' })).toBeTruthy();
    expect(screen.getByTestId('panel-fix-price').textContent).toBe(`Only panel 2 changes. The words stay. Each fix: ${dollars(doc)}.`);
  });
});

describe('PanelFixes: a tap starts the fix at once with its quote', () => {
  it('hands sends fix_panel (mode fix) with the price it showed, and the block reads "Fixing panel 2"', async () => {
    const doc = drawnDoc();
    const studio = makeStudio(doc, { caps: BYOK_CAPS });
    mount(studio);
    const usd = estimateDocJobs(doc, panelFixJobs(), { byok: true }).usd;
    fireEvent.click(chip('hands'));
    await waitFor(() => expect(studio.act).toHaveBeenCalledTimes(1));
    expect(actCalls(studio)[0]).toEqual({
      type: 'fix_panel',
      pageId: PAGE,
      panelId: PANEL,
      mode: 'fix',
      instruction: 'Fix the hands in this panel: natural, readable poses with the right number of fingers. Change nothing else.',
      quotedUsd: usd
    });
    expect(status()).toBe(`Fixing panel 2 · ${dollars(doc)}`);
    expect(section().getAttribute('data-view')).toBe('fixing');
    // The pending chip stays (busy); the others wait.
    expect(chip('brighter').disabled).toBe(true);
    expect(screen.queryByTestId('panel-fix-price')).toBeNull();
  });

  it('closer is a redraw of the same moment; match names Maya', async () => {
    const studio = makeStudio(drawnDoc(), { caps: BYOK_CAPS });
    const view = mount(studio);
    fireEvent.click(chip('closer'));
    await waitFor(() => expect(studio.act).toHaveBeenCalledTimes(1));
    expect(actCalls(studio)[0]).toMatchObject({ type: 'fix_panel', mode: 'redraw', instruction: expect.stringMatching(/^A closer shot of the same moment/) });
    view.unmount();
    __resetPanelFixRuns();

    const again = makeStudio(drawnDoc(), { caps: BYOK_CAPS });
    mount(again);
    fireEvent.click(chip('match'));
    await waitFor(() => expect(again.act).toHaveBeenCalledTimes(1));
    expect(actCalls(again)[0]).toMatchObject({ mode: 'fix', instruction: expect.stringMatching(/^Match Maya to the character sheet/) });
  });

  it('expression asks first: the field names Maya, Fix it carries the price, Escape closes only the field', async () => {
    const doc = drawnDoc();
    const studio = makeStudio(doc, { caps: BYOK_CAPS });
    // The sheet or popover around it listens for Escape too: the field's Escape stops at the field.
    const outer = vi.fn();
    const onDocument = vi.fn();
    document.addEventListener('keydown', onDocument);
    render(
      <div onKeyDown={outer}>
        <PanelFixes studio={studio} pageId={PAGE} panelId={PANEL} byok />
      </div>
    );
    fireEvent.click(chip('expression'));
    expect(chip('expression').getAttribute('aria-expanded')).toBe('true');
    const field = screen.getByLabelText("Maya's new expression") as HTMLInputElement;
    const send = screen.getByRole('button', { name: new RegExp(`^Fix it · ${dollars(doc).replace(/[$.]/g, '\\$&')}$`) }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(outer).not.toHaveBeenCalled();
    expect(onDocument).not.toHaveBeenCalled();
    document.removeEventListener('keydown', onDocument);
    expect(screen.queryByLabelText("Maya's new expression")).toBeNull();
    expect(studio.act).not.toHaveBeenCalled();

    fireEvent.click(chip('expression'));
    fireEvent.change(screen.getByLabelText("Maya's new expression"), { target: { value: 'relieved' } });
    fireEvent.click(screen.getByRole('button', { name: /^Fix it/ }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledTimes(1));
    expect(actCalls(studio)[0]).toMatchObject({
      type: 'fix_panel',
      mode: 'fix',
      instruction: "Change Maya's expression in this panel to: relieved. Keep the pose, outfit and everything else."
    });
  });

  it('a stale quote or the balance opens Approve: "Waiting for your Approve in the chat."; declined brings the chips back', async () => {
    const studio = makeStudio(drawnDoc(), { caps: BYOK_CAPS, act: vi.fn(async () => ({ ok: true, aborted: false, retryable: false, gated: true })) });
    const view = mount(studio);
    fireEvent.click(chip('brighter'));
    await waitFor(() => expect(studio.act).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    // The stream's ops open the gate in the doc before act resolves.
    const gate = (status: 'open' | 'declined') => (d: ComicDoc) => {
      d.gate = { id: 'g1', action: actCalls(studio)[0], title: 'Fix panel 2?', summary: '', estimateUsd: 0.05, imageCount: 1, model: 'm', createdAt: 1, status, reason: 'budget' };
    };
    view.rerenderWith({ ...studio, doc: drawnDoc((_p, d) => gate('open')(d)) });
    expect(status()).toBe('Waiting for your Approve in the chat.');
    expect(section().getAttribute('data-view')).toBe('gated');
    expect(chip('hands').disabled).toBe(true);
    view.rerenderWith({ ...studio, doc: drawnDoc((_p, d) => gate('declined')(d)) });
    expect(section().getAttribute('data-view')).toBe('ready');
    expect(chip('hands').disabled).toBe(false);
  });

  it('refused (the pre-spend check): its words, nothing drawn, the chips back', async () => {
    // What act resolves for a blocked fix_panel: the route reports it as `refused` on the closing done event.
    const studio = makeStudio(drawnDoc(), {
      caps: BYOK_CAPS,
      act: vi.fn(async () => ({ ok: false, error: 'Your balance is too low for this fix.', code: 'BILLING_DENIED', aborted: false, retryable: false, gated: false, refused: true }))
    });
    mount(studio);
    fireEvent.click(chip('hands'));
    await waitFor(() => expect(status()).toBe('Your balance is too low for this fix.'));
    expect(section().getAttribute('data-view')).toBe('failed');
    expect(chip('hands').disabled).toBe(false);
  });

  it('a refusal ends that fix for good: another panel landing later is not read as this one', async () => {
    const doc = drawnDoc();
    const studio = makeStudio(doc, {
      caps: BYOK_CAPS,
      act: vi.fn(async () => ({ ok: false, error: "Panel 2 can't be fixed right now.", code: 'VALIDATION', aborted: false, retryable: false, gated: false, refused: true }))
    });
    const view = mount(studio);
    fireEvent.click(chip('hands'));
    await waitFor(() => expect(section().getAttribute('data-view')).toBe('failed'));
    // Panel 3's fix (elsewhere) draws and lands from the same start: panel 2's line stays its own refusal.
    view.rerenderWith({ ...studio, doc: drawnDoc((p) => (p.render = { ...p.render, status: 'rendering', updatedAt: (p.render.updatedAt ?? 0) + 1 })) });
    expect(section().getAttribute('data-view')).toBe('unavailable');
    view.rerenderWith({
      ...studio,
      doc: drawnDoc((p) => (p.render = { ...p.render, status: 'ready', asset: { ...p.render.asset!, path: NEW }, history: [...p.render.history, p.render.asset!], origin: 'edit', parentPath: FROM, updatedAt: (p.render.updatedAt ?? 0) + 2 }))
    });
    expect(section().getAttribute('data-view')).not.toBe('landed');
    expect(screen.queryByTestId('panel-fix-undo')).toBeNull();
    expect(chip('hands').disabled).toBe(false);
  });
});

describe('PanelFixes: what the streamed doc says', () => {
  it('landed: "Panel 2 fixed" with its price, Undo puts the earlier take back (free), History is there; then "Back to the earlier take."', async () => {
    const doc = drawnDoc();
    const studio = makeStudio(doc, { caps: BYOK_CAPS });
    const view = mount(studio);
    fireEvent.click(chip('hands'));
    await waitFor(() => expect(studio.act).toHaveBeenCalledTimes(1));

    const drawing = drawnDoc((p) => (p.render = { ...p.render, status: 'rendering' }));
    view.rerenderWith({ ...studio, doc: drawing });
    expect(status()).toBe(`Fixing panel 2 · ${dollars(doc)}`);

    const landed = drawnDoc((p) => (p.render = { ...p.render, status: 'ready', asset: { ...p.render.asset!, path: NEW }, history: [...p.render.history, p.render.asset!], origin: 'edit', parentPath: FROM }));
    view.rerenderWith({ ...studio, doc: landed });
    expect(status()).toBe(`Panel 2 fixed · ${dollars(doc)}`);
    expect(section().getAttribute('data-view')).toBe('landed');
    const undo = screen.getByTestId('panel-fix-undo');
    expect(undo.getAttribute('aria-label')).toBe('Undo: put the earlier take of panel 2 back (free)');
    expect(screen.getByRole('button', { name: /^Page 1: \d+ versions? — pick one \(free\)$/ })).toBeTruthy();
    // A fresh fix stays one tap away.
    expect(chip('hands').disabled).toBe(false);

    fireEvent.click(undo);
    await waitFor(() => expect(studio.act).toHaveBeenCalledTimes(2));
    expect(actCalls(studio)[1]).toEqual({ type: 'restore_render', target: { kind: 'page', id: PAGE }, path: FROM });

    view.rerenderWith({ ...studio, doc: drawnDoc() });
    expect(status()).toBe('Back to the earlier take.');
    expect(screen.queryByTestId('panel-fix-undo')).toBeNull();
  });

  it('Undo survives closing: a remount on the same panel still offers it', async () => {
    const studio = makeStudio(drawnDoc(), { caps: BYOK_CAPS });
    const view = mount(studio);
    fireEvent.click(chip('hands'));
    await waitFor(() => expect(studio.act).toHaveBeenCalledTimes(1));
    const landed = drawnDoc((p) => (p.render = { ...p.render, asset: { ...p.render.asset!, path: NEW }, parentPath: FROM, origin: 'edit' }));
    view.rerenderWith({ ...studio, doc: landed });
    view.unmount();
    mount({ ...studio, doc: landed });
    expect(screen.getByTestId('panel-fix-undo')).toBeTruthy();
  });

  it('a failed fix shows the page’s new error; the chips come back', async () => {
    const studio = makeStudio(drawnDoc(), { caps: BYOK_CAPS });
    const view = mount(studio);
    fireEvent.click(chip('hands'));
    await waitFor(() => expect(studio.act).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    const failed = drawnDoc((p) => (p.render = { ...p.render, error: 'Panel 2 couldn’t be drawn this time. Nothing on the page changed.', updatedAt: p.render.updatedAt! + 5 }));
    view.rerenderWith({ ...studio, doc: failed });
    expect(status()).toBe('Panel 2 couldn’t be drawn this time. Nothing on the page changed.');
    expect(chip('hands').disabled).toBe(false);
  });

  it('no fix can start: one quiet line, no chips, no price (no checked edges, drawing, not drawn)', () => {
    const view = mount(makeStudio(makeSampleDoc(), { caps: BYOK_CAPS }));
    expect(status()).toBe('This panel has no verified rectangular boundary yet. Mark an area inside the panel to edit it safely.');
    expect(chipLabels()).toEqual([]);
    expect(screen.queryByTestId('panel-fix-price')).toBeNull();
    view.rerenderWith(makeStudio(drawnDoc((p) => (p.render = { ...p.render, status: 'rendering' })), { caps: BYOK_CAPS }));
    expect(status()).toBe("Page 1 is being drawn. Fix a panel when it's done.");
    view.rerenderWith(makeStudio(drawnDoc((p) => (p.render = { status: 'none', history: [] })), { caps: BYOK_CAPS }));
    expect(status()).toBe("Page 1 isn't drawn yet. Draw it first, then fix a panel.");
  });
});

describe('PanelPickLayer and the thin host', () => {
  it('one target per panel with checked edges; a tap opens that panel’s fixes; clicks stay inside the layer', async () => {
    const outer = vi.fn();
    const doc = drawnDoc();
    const studio = makeStudio(doc, { caps: BYOK_CAPS });
    const onClose = vi.fn();
    render(
      <div onClick={outer}>
        <div style={{ position: 'relative' }}>
          <PanelPickLayer studio={studio} page={doc.pages[0]} byok onClose={onClose} />
        </div>
      </div>
    );
    const targets = screen.getAllByRole('button', { name: /^Fix panel \d$/ });
    expect(targets.map((t) => t.getAttribute('aria-label'))).toEqual(['Fix panel 1', 'Fix panel 2', 'Fix panel 3']);
    expect(document.activeElement).toBe(targets[0]);
    expect(screen.getByTestId('panel-pick-hint').textContent).toBe('Tap a panel to fix it.');
    // A long hint wraps inside its box.
    expect(screen.getByTestId('panel-pick-hint').className).toMatch(/\[overflow-wrap:anywhere\]/);
    fireEvent.click(targets[1]);
    expect(outer).not.toHaveBeenCalled();
    expect(targets[1].getAttribute('aria-expanded')).toBe('true');
    await screen.findByTestId('panel-fix-host');
    expect(screen.getByRole('heading', { name: 'Quick fixes · panel 2' })).toBeTruthy();
    fireEvent.keyDown(targets[0], { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a page shown in its frames: guide cuts give each rectangular cell a target, set on the frame the card shows', () => {
    // A layout guide's page (artMode 'panels'): the drawing's cut and the frame it is shown in differ.
    const frames = [
      { x: 0.04, y: 0.04, w: 0.92, h: 0.44 },
      { x: 0.04, y: 0.52, w: 0.44, h: 0.44 },
      { x: 0.52, y: 0.52, w: 0.44, h: 0.44 }
    ];
    const doc = drawnDoc((p) => {
      p.artMode = 'panels';
      p.panels.forEach((panel, i) => (panel.frame = { box: frames[i] }));
      p.render = { ...p.render, cuts: { ...p.render!.cuts!, by: 'guide' } };
    });
    render(<PanelPickLayer studio={makeStudio(doc, { caps: BYOK_CAPS })} page={doc.pages[0]} byok onClose={vi.fn()} />);
    const targets = screen.getAllByRole('button', { name: /^Fix panel \d$/ });
    expect(targets).toHaveLength(3);
    expect(targets[1].style.left).toBe('4%');
    expect(targets[1].style.top).toBe('52%');
    expect(targets[1].style.width).toBe('44%');
    expect(screen.getByTestId('panel-pick-hint').textContent).toBe('Tap a panel to fix it.');
    cleanup();
    // Cuts the app only estimated: no target, and the hint points to Mark an area.
    const unsure = drawnDoc((p) => {
      p.artMode = 'panels';
      p.panels.forEach((panel, i) => (panel.frame = { box: frames[i] }));
      p.render = { ...p.render, cuts: { ...p.render!.cuts!, by: 'estimate' } };
    });
    render(<PanelPickLayer studio={makeStudio(unsure, { caps: BYOK_CAPS })} page={unsure.pages[0]} byok onClose={vi.fn()} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByTestId('panel-pick-hint').textContent).toMatch(/^No panel here has checked edges yet/);
  });

  it('Escape with no fixes open leaves pick mode', () => {
    const doc = drawnDoc();
    const onClose = vi.fn();
    render(<PanelPickLayer studio={makeStudio(doc, { caps: BYOK_CAPS })} page={doc.pages[0]} byok onClose={onClose} />);
    fireEvent.keyDown(screen.getAllByRole('button')[0], { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the hint names the panels that can’t be fixed on their own', () => {
    expect(pickHint([], 3)).toBe('Tap a panel to fix it.');
    expect(pickHint([2], 3)).toBe("Tap a panel to fix it. Panel 2 can't be fixed on its own yet; open the page to mark an area there.");
    expect(pickHint([1, 3], 4)).toBe("Tap a panel to fix it. Panels 1 and 3 can't be fixed on their own yet; open the page to mark an area there.");
    expect(pickHint([1, 2, 3], 3)).toBe("No panel here has checked edges yet, so one can't be fixed on its own. Open the page and mark an area instead.");
    expect(pickHint([], 0)).toBe('This page has no panels to fix.');
    // A phone's compact card: short, so the hint leaves the art visible ("Edit" is the card's own button).
    expect(pickHint([], 3, true)).toBe('Tap a panel.');
    expect(pickHint([2], 3, true)).toBe('Tap a panel. Panel 2: use Edit.');
    expect(pickHint([1, 3], 4, true)).toBe('Tap a panel. Panels 1 and 3: use Edit.');
    expect(pickHint([1, 2, 3], 3, true)).toBe('No checked edges yet. Use Edit to mark an area.');
    const doc = makeSampleDoc();
    render(<PanelPickLayer studio={makeStudio(doc, { caps: BYOK_CAPS })} page={doc.pages[0]} byok onClose={vi.fn()} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByTestId('panel-pick-hint').textContent).toMatch(/^No panel here has checked edges yet/);
  });

  it('the host is labelled for its panel and holds the one component', async () => {
    const doc = drawnDoc();
    const anchor = { current: document.body };
    render(<PanelFixHost open onClose={vi.fn()} anchorRef={anchor} studio={makeStudio(doc, { caps: BYOK_CAPS })} pageId={PAGE} panelId={PANEL} byok />);
    const host = await screen.findByTestId('panel-fix-host');
    expect(within(host).getAllByTestId('panel-fixes')).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: 'Fix panel 2' })).toBeTruthy();
  });
});

describe('Pages board: Fix a panel', () => {
  it('a drawn page card offers "Fix a panel"; its targets sit over the art and never open the editor', async () => {
    const doc = drawnDoc();
    const studio = makeStudio(doc, { caps: BYOK_CAPS });
    render(<PagesTab studio={studio} doc={doc} />);
    const page1 = screen.getByRole('article', { name: 'Page 1' });
    // Only drawn pages offer it (page 2 is only planned).
    expect(within(screen.getByRole('article', { name: 'Page 2' })).queryByTestId('fix-a-panel')).toBeNull();
    const toggle = within(page1).getByTestId('fix-a-panel');
    expect(toggle.getAttribute('aria-label')).toBe('Fix a panel on page 1');
    // Only the page cards carry the card id prefix (the breadcrumb and the parts tree find a card by it).
    expect(Array.from(document.querySelectorAll('[id^="board-page-card-"]')).every((el) => el.getAttribute('role') === 'article' || el.tagName === 'ARTICLE')).toBe(true);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    const layer = await within(page1).findByTestId('panel-pick');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggle.getAttribute('aria-label')).toBe('Done fixing panels on page 1');
    fireEvent.click(within(layer).getByRole('button', { name: 'Fix panel 2' }));
    expect(studio.openPage).not.toHaveBeenCalled();
    await screen.findByTestId('panel-fix-host');
    fireEvent.click(screen.getByRole('button', { name: 'Brighter' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledTimes(1));
    expect(actCalls(studio)[0]).toMatchObject({ type: 'fix_panel', pageId: PAGE, panelId: PANEL, mode: 'fix', quotedUsd: expect.any(Number) });
    expect(studio.openPage).not.toHaveBeenCalled();
  });

  it('Escape on a target leaves pick mode with focus back on the "Fix a panel" toggle, not the page body', async () => {
    const doc = drawnDoc();
    render(<PagesTab studio={makeStudio(doc, { caps: BYOK_CAPS })} doc={doc} />);
    const page1 = screen.getByRole('article', { name: 'Page 1' });
    const toggle = within(page1).getByTestId('fix-a-panel');
    fireEvent.click(toggle);
    const layer = await within(page1).findByTestId('panel-pick');
    const target = within(layer).getByRole('button', { name: 'Fix panel 1' });
    expect(document.activeElement).toBe(target);
    fireEvent.keyDown(target, { key: 'Escape' });
    expect(within(page1).queryByTestId('panel-pick')).toBeNull();
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
  });

  describe('on a phone (compact cards by default)', () => {
    const DENSITY_KEY = 'cs.pages.cols';
    beforeEach(() => {
      try {
        localStorage.removeItem(DENSITY_KEY);
      } catch {
        /* no storage: the phone default holds */
      }
    });

    it('the compact card offers "Fix a panel" too; a target opens the fixes as a bottom sheet with a short hint', async () => {
      const doc = drawnDoc();
      const studio = makeStudio(doc, { caps: BYOK_CAPS });
      render(
        <FormFactorProvider value={formFactorFor({ w: 360, h: 740, coarse: true })}>
          <PagesTab studio={studio} doc={doc} />
        </FormFactorProvider>
      );
      const page1 = screen.getByRole('article', { name: 'Page 1' });
      expect(page1.getAttribute('data-density')).toBe('compact');
      fireEvent.click(within(page1).getByTestId('fix-a-panel'));
      const layer = await within(page1).findByTestId('panel-pick');
      expect(within(layer).getByTestId('panel-pick-hint').textContent).toBe('Tap a panel.');
      fireEvent.click(within(layer).getByRole('button', { name: 'Fix panel 2' }));
      expect(studio.openPage).not.toHaveBeenCalled();
      const host = await screen.findByTestId('panel-fix-host');
      expect(within(host).getAllByTestId('panel-fixes')).toHaveLength(1);
      expect(screen.getByRole('dialog', { name: 'Fix panel 2' })).toBeTruthy();
    });
  });
});
