// VIS-2: the Redraw tray, the Change card and Before/After (synthetic comic only; nothing is drawn or spent).

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../../shared/comic/doc';
import { applyOps } from '../../../../shared/comic/ops';
import { directEdit, type DirectChange } from '../../../../shared/comic/direct/ops';
import { redrawTray, type RevertEntry } from '../../../../shared/comic/direct/tray';
import { quoteRenderPages } from '../../../../shared/comic/plan';
import { formatUsd } from '../../../../shared/comic/models';
import { trayMayShow } from '../../../../shared/comic/direct/trayGate';
import { resetUsageStatus, showUsagePrices } from '../../conversation/testing/fixtures';
import { makeStudio } from '../../board/__fixtures__/sampleDoc';
import type { StudioActOutcome, StudioController } from '../../types';
import { __resetPanelFixRuns } from '../panelFixModel';
import { directDemoDoc } from './DirectGallery';
import { changedBookDemoDoc, redrawDemoDoc, RedrawGallery } from './RedrawGallery';
import { lostJobState, RedrawTray, stopWords } from './RedrawTray';
import { partsOf } from '../../../../shared/comic/parts';
import { BeforeAfter } from './BeforeAfter';
import { __resetKeptTakes } from './ChangeCard';
import { studioReducer, initialStudioState, type StudioReducerAction, type StudioState } from '../../studioReducer';
import { explicitUndoEntry } from '../../useUndo';
import { makeSampleDoc } from '../../conversation/testing/fixtures';
import { __resetFeel } from '../../mobile/feedback';
import { DEVELOP } from '../../../chat/studioDesign';

const OK: StudioActOutcome = { ok: true, aborted: false, retryable: false, gated: false };

const pick = (doc: ComicDoc, panelId: string, changes: DirectChange[], log?: RevertEntry[]): ComicDoc => {
  let next = doc;
  for (const change of changes) {
    const edit = directEdit(next, { pageId: next.pages[0].id, panelId }, change);
    if (edit.ok === false) throw new Error(edit.reason);
    log?.push({ forward: edit.ops, inverse: edit.undo });
    next = applyOps(next, edit.ops);
  }
  return next;
};

const mount = (doc: ComicDoc, overrides: Partial<StudioController> = {}) => {
  const studio = makeStudio(doc, overrides);
  render(<RedrawTray studio={studio} doc={doc} byok defaultOpen />);
  return studio;
};

beforeEach(() => {
  __resetPanelFixRuns();
  __resetKeptTakes();
  __resetFeel();
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
});

describe('RedrawTray', () => {
  it('stays hidden while every drawing matches its plan', () => {
    const { container } = render(<RedrawTray studio={makeStudio(directDemoDoc('drawn'))} doc={directDemoDoc('drawn')} byok />);
    expect(container.innerHTML).toBe('');
  });

  it('one change: the line, the reasons, its price in ink, and a tap is a direct ask with the quote', async () => {
    const doc = directDemoDoc('changed');
    const act = vi.fn(async () => OK);
    mount(doc, { act });
    expect(screen.getByTestId('tray-line').textContent).toBe('Page 1 changed');
    const item = screen.getByTestId('tray-item');
    expect(item.textContent).toContain('Panel 2: the shot, the mood');
    const button = within(item).getByTestId('tray-redraw');
    expect(button.textContent).toMatch(/^Redraw in this light for real · /);
    // On a narrow screen the words wrap rather than cut: the whole name and its price stay readable.
    expect(button.className).toContain('whitespace-normal');
    expect(button.querySelector('.truncate')).toBeNull();
    fireEvent.click(button);
    const quote = redrawTray(doc, { byok: true }).items[0].usd;
    await waitFor(() => expect(act).toHaveBeenCalledTimes(1));
    expect(act).toHaveBeenCalledWith(expect.objectContaining({ type: 'fix_panel', pageId: 'pg_direct_1', panelId: 'pn_direct_2', mode: 'redraw', quotedUsd: quote, picks: expect.arrayContaining(['shot:close_up', 'mood:night']) }));
  });

  it('people on the allowance read a share of their usage, never dollars', () => {
    showUsagePrices(1.2);
    const doc = redrawDemoDoc('many');
    const studio = makeStudio(doc, { caps: { ...makeStudio().caps, usage: { governed: true } } as StudioController['caps'] });
    render(<RedrawTray studio={studio} doc={doc} byok={false} defaultOpen />);
    expect(screen.getByTestId('redraw-tray').textContent).not.toContain('$');
  });

  it('Redraw all asks for one Approve, then runs the jobs one after another', async () => {
    const doc = redrawDemoDoc('many');
    let release: (() => void) | null = null;
    const act = vi.fn(() => new Promise<StudioActOutcome>((resolve) => (release = () => resolve(OK))));
    mount(doc, { act });
    expect(screen.getAllByTestId('tray-item')).toHaveLength(2);
    fireEvent.click(screen.getByTestId('tray-redraw-all'));
    expect(act).not.toHaveBeenCalled();
    expect(screen.getByTestId('tray-approve').textContent).toContain('Redraw 2 changes on page 1?');
    fireEvent.click(screen.getByTestId('tray-approve-go'));
    await waitFor(() => expect(act).toHaveBeenCalledTimes(1));
    // The second waits for the first to finish (no timers).
    await act_(() => release!());
    await waitFor(() => expect(act).toHaveBeenCalledTimes(2));
    expect(act.mock.calls.map((c) => (c as unknown as [{ panelId: string }])[0].panelId)).toEqual(['pn_direct_2', 'pn_direct_3']);
    await act_(() => release!());
    await waitFor(() => expect(screen.getByTestId('tray-status').textContent).toBe('All redrawn.'));
  });

  it('focus moves to Approve when it appears and back to Redraw all when it goes', async () => {
    mount(redrawDemoDoc('many'), { act: vi.fn(async () => OK) });
    fireEvent.click(screen.getByTestId('tray-redraw-all'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('tray-approve-go')));
    fireEvent.click(screen.getByText('Not now'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('tray-redraw-all')));
  });

  it('over the comic’s budget the tray asks nothing: the server’s budget gate is the one Approve, in the chat', async () => {
    const doc = redrawDemoDoc('many');
    const budgeted = { ...doc, settings: { ...doc.settings, budgetUsd: 1 }, spend: { ...doc.spend, totalUsd: 0.999 } };
    const act = vi.fn(async (): Promise<StudioActOutcome> => ({ ...OK, gated: true }));
    mount(budgeted, { act });
    fireEvent.click(screen.getByTestId('tray-redraw-all'));
    expect(screen.queryByTestId('tray-approve')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('tray-status').textContent).toContain('It goes over the budget set for this comic, so it waits for your Approve in the chat.'));
    // One job reached the server (its gate asks once); the other waits for its own turn.
    expect(act).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('tray-status').textContent).toContain('One more goes over the budget');
  });

  it('a run whose stream ends without an answer stops there and never starts the next beside it', async () => {
    const act = vi.fn(async (): Promise<StudioActOutcome> => ({ ...OK, ok: false, aborted: true }));
    mount(redrawDemoDoc('many'), { act });
    fireEvent.click(screen.getByTestId('tray-redraw-all'));
    fireEvent.click(screen.getByTestId('tray-approve-go'));
    await waitFor(() => expect(screen.getByTestId('tray-status').textContent).toBe('The run stopped here. A redraw that was still drawing lands on its own.'));
    expect(act).toHaveBeenCalledTimes(1);
  });

  it('a dropped connection is no stop: the approved rest carries on by itself once the doc shows the job landed', async () => {
    const lost: StudioActOutcome = { ok: false, aborted: false, retryable: true, gated: false, lost: true, error: 'The connection dropped before the studio answered.' };
    const act = vi.fn(async (): Promise<StudioActOutcome> => (act.mock.calls.length === 1 ? lost : OK));
    const doc = redrawDemoDoc('many');
    const studio = makeStudio(doc, { act });
    const { rerender } = render(<RedrawTray studio={studio} doc={doc} byok defaultOpen />);
    fireEvent.click(screen.getByTestId('tray-redraw-all'));
    fireEvent.click(screen.getByTestId('tray-approve-go'));
    await waitFor(() => expect(act).toHaveBeenCalledTimes(1));
    // Calm words, never "Try again", and nothing started beside the job in flight.
    await waitFor(() => expect(screen.getByTestId('tray-status').textContent).toMatch(/connection dropped during redraw 1 of 2|Redrawing 1 of 2/));
    expect(screen.getByTestId('tray-status').textContent).not.toMatch(/Try again/);
    // The catch-up shows panel 2's redraw landed (a new drawing, its panel current): panel 3's job follows, no Approve.
    const page = doc.pages[0];
    const parts = { ...page.render.parts!, panels: { ...page.render.parts!.panels, pn_direct_2: partsOf(doc, page).panels!.pn_direct_2 } };
    const landed = { ...doc, pages: [{ ...page, render: { ...page.render, parts, asset: { ...page.render.asset!, path: 'gallery/direct-page-after.svg' }, parentPath: page.render.asset!.path } }] };
    rerender(<RedrawTray studio={{ ...studio, doc: landed }} doc={landed} byok defaultOpen />);
    await waitFor(() => expect(act).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('tray-approve')).toBeNull();
    expect((act.mock.calls[1] as unknown as [{ type: string; panelId: string }])[0]).toMatchObject({ type: 'fix_panel', panelId: 'pn_direct_3' });
    await waitFor(() => expect(screen.getByTestId('tray-status').textContent).toBe('All redrawn.'));
  });

  it('a dropped run nothing speaks for offers Carry on (no second Approve) or Stop here', async () => {
    const lost: StudioActOutcome = { ok: false, aborted: false, retryable: true, gated: false, lost: true };
    const act = vi.fn(async (): Promise<StudioActOutcome> => (act.mock.calls.length === 1 ? lost : OK));
    mount(redrawDemoDoc('many'), { act, busy: false });
    fireEvent.click(screen.getByTestId('tray-redraw-all'));
    fireEvent.click(screen.getByTestId('tray-approve-go'));
    await waitFor(() => expect(screen.getByTestId('tray-carry-on')).toBeTruthy());
    expect(screen.getByTestId('tray-status').textContent).toBe('The connection dropped during redraw 1 of 2. If it started, it lands on its own; the rest are still approved.');
    for (const button of screen.getAllByTestId('tray-redraw')) expect(button).toBeDisabled();
    fireEvent.click(screen.getByTestId('tray-carry-on'));
    await waitFor(() => expect(act).toHaveBeenCalledTimes(3));
    expect(screen.queryByTestId('tray-approve')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('tray-status').textContent).toBe('All redrawn.'));
  });

  it('lostJobState reads the doc: drawing, landed, ended with a new error, or not known yet', () => {
    const doc = redrawDemoDoc('one');
    const page = doc.pages[0];
    const job = { id: 'x', pageId: page.id, from: page.render.asset!.path, errorBefore: undefined, updatedBefore: page.render.updatedAt };
    const withRender = (patch: Partial<typeof page.render>) => ({ pages: [{ ...page, render: { ...page.render, ...patch } }] });
    expect(lostJobState(doc, job)).toBe('unknown');
    expect(lostJobState(withRender({ status: 'rendering' }), job)).toBe('drawing');
    expect(lostJobState(withRender({ asset: { ...page.render.asset!, path: 'new.png' } }), job)).toBe('landed');
    expect(lostJobState(withRender({ error: 'The model was busy.', updatedAt: 99 }), job)).toBe('ended');
    expect(lostJobState(doc, { ...job, sawBusy: true })).toBe('ended');
  });

  it('a dropped connection is never a stop word; only a young creator is told to ask a grown-up', () => {
    expect(stopWords({ ok: false, aborted: false, retryable: true, gated: false, lost: true, error: 'The connection dropped.' })).toBeNull();
    const broke: StudioActOutcome = { ok: false, aborted: false, retryable: false, gated: false, code: 'BILLING_DENIED', error: 'Not enough credit.' };
    expect(stopWords(broke)).toBe('Not enough left for this redraw. The chat says how to go on.');
    expect(stopWords(broke, true)).toBe('Not enough drawing time left. Ask a grown-up for more.');
  });

  it('an adult writing a storybook gets the normal way on when credit runs out; a young creator asks a grown-up', async () => {
    const base = directDemoDoc('changed');
    const storybook = { ...base, format: { ...base.format, kind: 'storybook' as const } };
    const broke = vi.fn(async (): Promise<StudioActOutcome> => ({ ok: false, aborted: false, retryable: false, gated: false, code: 'BILLING_DENIED', error: 'Not enough credit.' }));
    const adult = makeStudio(storybook, { act: broke });
    render(<RedrawTray studio={{ ...adult, caps: { ...adult.caps, youngCreator: undefined } as unknown as typeof adult.caps }} doc={storybook} byok defaultOpen />);
    fireEvent.click(screen.getByTestId('tray-redraw'));
    await waitFor(() => expect(screen.getByTestId('tray-item').textContent).toContain('Not enough left for this redraw. The chat says how to go on.'));
    expect(screen.getByTestId('tray-item').textContent).not.toContain('grown-up');
    cleanup();
    __resetPanelFixRuns();
    const young = makeStudio(storybook, { act: broke });
    render(<RedrawTray studio={{ ...young, caps: { ...young.caps, youngCreator: true } }} doc={storybook} byok defaultOpen />);
    fireEvent.click(screen.getByTestId('tray-redraw'));
    await waitFor(() => expect(screen.getByTestId('tray-item').textContent).toContain('Ask a grown-up for more.'));
  });

  it('a drawing over the comic’s rating shows the veil’s words, never the art, in its thumbnail', () => {
    const doc = directDemoDoc('changed');
    const page = doc.pages[0];
    const over = { ...doc, settings: { ...doc.settings, rating: 'PG' as const }, pages: [{ ...page, render: { ...page.render, asset: { ...page.render.asset!, safety: { assessed: 'PG-13' as const, at: 1 } } } }] };
    const urlFor = vi.fn(() => 'blob:art');
    mount(over, { urlFor });
    const item = screen.getByTestId('tray-item');
    expect(within(item).queryByRole('img', { name: /as drawn/ })).toBeNull();
    expect(within(item).getByRole('img', { name: /: Rated PG-13$/ })).toBeTruthy();
  });

  it('a refusal stops the run and says so; not enough credit points at the chat', async () => {
    const doc = redrawDemoDoc('many');
    const act = vi.fn(async (): Promise<StudioActOutcome> => ({ ok: false, aborted: false, retryable: false, gated: false, code: 'BILLING_DENIED', error: 'Not enough credit.' }));
    mount(doc, { act });
    fireEvent.click(screen.getByTestId('tray-redraw-all'));
    fireEvent.click(screen.getByTestId('tray-approve-go'));
    await waitFor(() => expect(screen.getByTestId('tray-status').textContent).toContain('Not enough left for this redraw. The chat says how to go on.'));
    expect(act).toHaveBeenCalledTimes(1);
  });

  it('a gated job says it waits for Approve in the chat', async () => {
    const doc = directDemoDoc('changed');
    mount(doc, { act: vi.fn(async () => ({ ...OK, gated: true })) });
    fireEvent.click(screen.getByTestId('tray-redraw'));
    await waitFor(() => expect(screen.getByTestId('tray-item').textContent).toContain('Waiting for your Approve in the chat.'));
  });

  it('Keep the old drawing puts this visit’s picks back for free, with one Undo', () => {
    const log: RevertEntry[] = [];
    const doc = pick(directDemoDoc('drawn'), 'pn_direct_2', [{ kind: 'shot', shot: 'close_up' }, { kind: 'mood', mood: 'night' }], log);
    const patch = vi.fn(async () => undefined);
    mount(doc, { patch, undoEntries: () => log.map((e) => ({ ...e, label: 'pick' })) });
    fireEvent.click(screen.getByTestId('tray-keep'));
    expect(patch).toHaveBeenCalledTimes(1);
    const [ops, opts] = patch.mock.calls[0] as unknown as [Parameters<typeof applyOps>[1], { undo: boolean; label: string }];
    expect(opts).toEqual({ undo: true, label: 'Keep the old drawing of panel 2' });
    expect(redrawTray(applyOps(doc, ops), { byok: true }).items).toEqual([]);
  });

  it('offline: nothing can start, and it says why', () => {
    const spy = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    mount(directDemoDoc('changed'));
    expect(screen.getByTestId('tray-redraw')).toBeDisabled();
    expect(screen.getByTestId('tray-status').textContent).toContain('You’re offline');
    spy.mockRestore();
  });

  it('kid words', () => {
    const doc = redrawDemoDoc('one', { kids: true });
    render(<RedrawTray studio={makeStudio(doc)} doc={doc} byok defaultOpen />);
    expect(screen.getByTestId('tray-redraw').textContent).toMatch(/^Draw panel 2 again/);
  });

  it('the gallery shows every state', () => {
    render(<RedrawGallery />);
    for (const id of ['one', 'many', 'book', 'drawing', 'take', 'kids', 'question', 'chat-change']) expect(screen.getByTestId(`redraw-gallery-${id}`)).toBeTruthy();
    // VIS-5: the chat's Change card for the landed take, live (Before/After, Keep, Back · Free, Try another).
    expect(within(screen.getByTestId('redraw-gallery-chat-change')).getByTestId('chat-change-card').getAttribute('data-state')).toBe('live');
    expect(within(screen.getByTestId('redraw-gallery-drawing')).getByTestId('tray-line').textContent).toContain('is being drawn');
  });
});

describe('RedrawTray on the board: one offer for the changed pages', () => {
  const quoteOf = (doc: ComicDoc, byok: boolean) => quoteRenderPages(doc, { byok, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride, holdBack: {} });
  const board = (doc: ComicDoc, overrides: Partial<StudioController> = {}, props: Partial<React.ComponentProps<typeof RedrawTray>> = {}) => {
    const studio = makeStudio(doc, { caps: { ...DEFAULT_CAPS, byok: true }, ...overrides });
    const tree = (d: ComicDoc, more: Partial<React.ComponentProps<typeof RedrawTray>> = {}) => <RedrawTray studio={studio} doc={d} byok {...props} {...more} />;
    return { studio, tree, view: render(tree(doc)) };
  };
  const text = () => screen.getByTestId('redraw-tray').textContent ?? '';

  it('one line, one button, one price: the tap sends one action with the price it showed', async () => {
    const doc = changedBookDemoDoc(12);
    const act = vi.fn(async (): Promise<StudioActOutcome> => ({ ...OK, gated: true }));
    board(doc, { act });
    const quote = quoteOf(doc, true);
    expect(quote.pageIds).toHaveLength(12);
    expect(screen.getByTestId('tray-line').textContent).toBe('12 pages changed');
    const button = screen.getByTestId('tray-offer');
    expect(button.textContent).toBe(`Redraw the changed pages · ≈ ${formatUsd(quote.usd)}`);
    expect(text().match(/\$/g)).toHaveLength(1);
    // The words wrap on a narrow screen: the whole name and its price stay readable.
    expect(button.className).toContain('whitespace-normal');
    fireEvent.click(button);
    await waitFor(() => expect(act).toHaveBeenCalledTimes(1));
    expect(act).toHaveBeenCalledWith({ type: 'render_pages', quotedUsd: quote.usd });
    // The server's approval is the one that asks: the tray adds no Approve and no second line about it.
    expect(screen.queryByTestId('tray-approve')).toBeNull();
    expect(screen.getByTestId('tray-status').textContent).toBe('');
  });

  it('on the allowance the same button reads a share of the usage, and binds the price of who pays', async () => {
    showUsagePrices(1.2);
    const doc = changedBookDemoDoc(12);
    const act = vi.fn(async () => OK);
    board(doc, { act, caps: { ...makeStudio().caps, usage: { governed: true, pctLeft: 90, exhausted: false, pctPerStandardPage: 1.2 } } as StudioController['caps'] }, { byok: false });
    expect(screen.getByTestId('tray-offer').textContent).toMatch(/^Redraw the changed pages · ≈\s?\d+(\.\d+)?% of your usage$/);
    expect(text()).not.toMatch(/\$|¢/);
    fireEvent.click(screen.getByTestId('tray-offer'));
    await waitFor(() => expect(act).toHaveBeenCalledWith({ type: 'render_pages', quotedUsd: quoteOf(doc, false).usd }));
    expect(quoteOf(doc, false).usd).toBeGreaterThan(quoteOf(doc, true).usd);
  });

  it('a young creator still approves it first, once: the tap alone starts nothing', async () => {
    showUsagePrices(1.2);
    const doc = changedBookDemoDoc(4);
    const act = vi.fn(async () => OK);
    const caps = { ...DEFAULT_CAPS, youngCreator: true, usage: { governed: true, pctLeft: 90, exhausted: false, pctPerStandardPage: 1.2 } } as StudioController['caps'];
    const { view, tree } = board(doc, { act, caps }, { byok: false });
    const price = screen.getByTestId('tray-offer').textContent!.split(' · ')[1];
    fireEvent.click(screen.getByTestId('tray-offer'));
    expect(act).not.toHaveBeenCalled();
    expect(screen.getByTestId('tray-line').textContent).toBe('Draw these 4 pages again?');
    // One price still: the Approve took the place of the button, and has the focus.
    expect(screen.queryByTestId('tray-offer')).toBeNull();
    const approve = screen.getByTestId('tray-offer-approve-go');
    expect(approve.textContent).toBe(`Approve · ${price}`);
    expect(approve).toHaveFocus();
    expect(text()).not.toMatch(/\$|¢/);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(act).not.toHaveBeenCalled();
    expect(screen.getByTestId('tray-offer')).toHaveFocus();
    // Another page in it, or another price, is another question.
    fireEvent.click(screen.getByTestId('tray-offer'));
    view.rerender(tree({ ...changedBookDemoDoc(5), id: doc.id }));
    expect(screen.queryByTestId('tray-offer-approve')).toBeNull();
    view.rerender(tree(doc));
    expect(screen.queryByTestId('tray-offer-approve')).toBeNull();
    fireEvent.click(screen.getByTestId('tray-offer'));
    fireEvent.click(screen.getByTestId('tray-offer-approve-go'));
    await waitFor(() => expect(act).toHaveBeenCalledTimes(1));
    expect(act).toHaveBeenCalledWith({ type: 'render_pages', quotedUsd: quoteOf(doc, false).usd });
  });

  it('One at a time opens every page with its own price, and no sum of them', () => {
    board(changedBookDemoDoc(6));
    const each = screen.getByTestId('tray-each');
    expect(each).toHaveTextContent('One at a time');
    expect(each).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryAllByTestId('tray-item')).toHaveLength(0);
    fireEvent.click(each);
    expect(screen.getByTestId('tray-each')).toHaveAttribute('aria-expanded', 'true');
    const rows = screen.getAllByTestId('tray-item');
    expect(rows).toHaveLength(6);
    for (const row of rows) expect(within(row).getByTestId('tray-redraw').textContent).toMatch(/\$\d/);
    expect(screen.queryByTestId('tray-redraw-all')).toBeNull();
    expect(screen.queryByTestId('tray-quick')).toBeNull();
  });

  it('a refusal says why, once, and the button stays', async () => {
    const act = vi.fn(async (): Promise<StudioActOutcome> => ({ ok: false, aborted: false, retryable: false, gated: false, code: 'BILLING_DENIED', error: 'Not enough credit.' }));
    board(changedBookDemoDoc(4), { act });
    fireEvent.click(screen.getByTestId('tray-offer'));
    await waitFor(() => expect(screen.getByTestId('tray-status').textContent).toBe('Not enough left for this redraw. The chat says how to go on.'));
    expect(screen.getByTestId('tray-offer')).toBeInTheDocument();
  });

  it('offline it waits, and says so', () => {
    const spy = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    const { studio } = board(changedBookDemoDoc(4));
    expect(screen.getByTestId('tray-offer')).toBeDisabled();
    expect(screen.getByTestId('tray-status').textContent).toContain('You’re offline');
    expect(studio.act).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('its button goes with the bar once the pages are on their way: focus is handed to the studio, never dropped', () => {
    const main = document.createElement('main');
    main.id = 'studio-main';
    document.body.append(main);
    try {
      const doc = changedBookDemoDoc(4);
      const { view, tree } = board(doc);
      const button = screen.getByTestId('tray-offer');
      button.focus();
      expect(button).toHaveFocus();
      view.rerender(tree({ ...doc, pages: doc.pages.map((p) => ({ ...p, render: { ...p.render, status: 'queued' as const } })) }));
      expect(screen.queryByTestId('redraw-tray')).toBeNull();
      expect(main).toHaveFocus();
    } finally {
      main.remove();
    }
  });

  it('while they are being drawn the bar is gone: the chat counts, the cards show it', () => {
    const doc = changedBookDemoDoc(4);
    const { view, tree } = board(doc);
    const at = (status: 'queued' | 'rendering' | 'ready', from = 0) => ({ ...doc, pages: doc.pages.map((p, i) => ({ ...p, render: { ...p.render, status: i < from ? ('ready' as const) : status } })) });
    view.rerender(tree(at('queued')));
    expect(screen.queryByTestId('redraw-tray')).toBeNull();
    // Down to the last page it is still that same run.
    view.rerender(tree(at('rendering', 3)));
    expect(screen.queryByTestId('redraw-tray')).toBeNull();
    view.rerender(tree(at('ready')));
    expect(screen.queryByTestId('redraw-tray')).toBeNull();
  });

  it('held (the Book card, its run or an open approval): nothing is for sale here, and it comes back after', () => {
    const doc = changedBookDemoDoc(4);
    const { view, tree } = board(doc, {}, { held: true });
    expect(screen.queryByTestId('redraw-tray')).toBeNull();
    view.rerender(tree(doc, { held: false }));
    expect(screen.getByTestId('tray-offer')).toBeInTheDocument();
  });

  it('held while its own run is on the way: only how it goes, with no price', async () => {
    let release: (() => void) | null = null;
    const act = vi.fn(() => new Promise<StudioActOutcome>((resolve) => (release = () => resolve(OK))));
    const doc = redrawDemoDoc('many');
    const { view, tree } = board(doc, { act }, { defaultOpen: true });
    fireEvent.click(screen.getByTestId('tray-redraw-all'));
    fireEvent.click(screen.getByTestId('tray-approve-go'));
    await waitFor(() => expect(act).toHaveBeenCalledTimes(1));
    view.rerender(tree(doc, { held: true }));
    expect(screen.getByTestId('redraw-tray')).toHaveAttribute('data-state', 'held');
    expect(text()).toBe('Redrawing 1 of 2…');
    await act_(() => release!());
  });

  it('only panels changed: the board still sells just those panels, never their pages', () => {
    const doc = redrawDemoDoc('many');
    board(doc);
    expect(screen.queryByTestId('tray-offer')).toBeNull();
    expect(screen.getByTestId('tray-quick').textContent).toContain(formatUsd(redrawTray(doc, { byok: true }).usd));
  });

  it('while a page has no picture yet, the header sells the drawing: the bar lists what changed and names no price', () => {
    const doc = changedBookDemoDoc(4);
    doc.pages[3] = { ...doc.pages[3], render: { status: 'none', history: [] } };
    board(doc);
    expect(screen.getByTestId('tray-line').textContent).toBe('Pages 1 to 3 changed');
    expect(screen.queryByTestId('tray-offer')).toBeNull();
    expect(text()).not.toMatch(/\$/);
  });

  it('the page editor never sells the other pages', () => {
    const base = redrawDemoDoc('one');
    const others = changedBookDemoDoc(5).pages.slice(1);
    const doc = { ...base, pages: [base.pages[0], ...others] };
    board(doc, {}, { pageIds: [base.pages[0].id], defaultOpen: true });
    expect(screen.queryByTestId('tray-offer')).toBeNull();
    expect(screen.queryByTestId('tray-each')).toBeNull();
    expect(screen.getByTestId('tray-line').textContent).toBe('Page 1 changed');
    expect(screen.getAllByTestId('tray-item')).toHaveLength(1);
  });
});

describe('ChangeCard', () => {
  const landed = { takeLanded: () => true };

  it('a take from an earlier visit is finished work: no card, and no tray for it', () => {
    const doc = redrawDemoDoc('take');
    const { container } = render(<RedrawTray studio={makeStudio(doc)} doc={doc} byok defaultOpen />);
    expect(container.innerHTML).toBe('');
    expect(trayMayShow(doc, doc.pages[0])).toBe(false);
    expect(trayMayShow(doc, doc.pages[0], () => true)).toBe(true);
  });

  it('a take over the comic’s rating is the board’s veil’s to speak for; an earlier take over it is veiled in the card', () => {
    const doc = redrawDemoDoc('take');
    const page = doc.pages[0];
    const pg = { ...doc, settings: { ...doc.settings, rating: 'PG' as const } };
    const overAfter = { ...pg, pages: [{ ...page, render: { ...page.render, asset: { ...page.render.asset!, safety: { assessed: 'PG-13' as const, at: 2 } } } }] };
    const { container } = render(<RedrawTray studio={makeStudio(overAfter, landed)} doc={overAfter} byok defaultOpen />);
    expect(container.innerHTML).toBe('');
    cleanup();
    const overBefore = { ...pg, pages: [{ ...page, render: { ...page.render, history: page.render.history.map((v) => ({ ...v, safety: { assessed: 'PG-13' as const, at: 1 } })) } }] };
    mount(overBefore, landed);
    const card = screen.getByTestId('change-card');
    expect(card.querySelector('[data-safety="over_rating"]')).toBeTruthy();
    expect(card.textContent).toContain('Rated PG-13 — your comic is PG');
  });

  it('a landed directed take: Back to the earlier take is free (restore_render), Try another is a priced redraw', async () => {
    const doc = redrawDemoDoc('take');
    const act = vi.fn(async () => OK);
    mount(doc, { act, ...landed });
    const card = screen.getByTestId('change-card');
    expect(card.textContent).toContain('Panel 2 on page 1 redrawn');
    fireEvent.click(within(card).getByTestId('change-back'));
    await waitFor(() => expect(act).toHaveBeenCalledWith({ type: 'restore_render', target: { kind: 'page', id: 'pg_direct_1' }, path: 'gallery/direct-page.svg' }));
    fireEvent.click(within(card).getByTestId('change-again'));
    await waitFor(() => expect(act).toHaveBeenCalledWith(expect.objectContaining({ type: 'fix_panel', panelId: 'pn_direct_2', mode: 'redraw', picks: ['shot:close_up'] })));
  });

  it('held: the comparison and its free way back stay, and nothing on it has a price', async () => {
    const doc = redrawDemoDoc('take');
    const act = vi.fn(async () => OK);
    render(<RedrawTray studio={makeStudio(doc, { act, ...landed })} doc={doc} byok defaultOpen held />);
    const card = screen.getByTestId('change-card');
    expect(within(card).queryByTestId('change-again')).toBeNull();
    expect(screen.getByTestId('redraw-tray').textContent).not.toMatch(/\$/);
    fireEvent.click(within(card).getByTestId('change-back'));
    await waitFor(() => expect(act).toHaveBeenCalledWith(expect.objectContaining({ type: 'restore_render' })));
  });

  it('Back uses the take’s own Undo while it is the newest edit; Keep hides the card', () => {
    const doc = redrawDemoDoc('take');
    const undo = vi.fn();
    const act = vi.fn(async () => OK);
    mount(doc, { act, undo, canUndo: true, undoLabel: 'redraw of panel 2 on page 1', ...landed });
    fireEvent.click(screen.getByTestId('change-back'));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(act).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('change-keep'));
    expect(screen.queryByTestId('change-card')).toBeNull();
  });

  it('fn-feel ready: the new take glows once its picture has loaded, never the earlier take, and only once in the visit', async () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true, writable: true });
    try {
      const doc = redrawDemoDoc('take');
      mount(doc, landed);
      const after = screen.getByAltText('Panel 2 after') as HTMLImageElement;
      const crop = after.parentElement!;
      // At mount the picture is still on its way: no ring over the empty well, no buzz.
      expect(crop.classList.contains(DEVELOP)).toBe(false);
      expect(vibrate).not.toHaveBeenCalled();
      fireEvent.load(after);
      await waitFor(() => expect(crop.classList.contains(DEVELOP)).toBe(true));
      expect(vibrate).toHaveBeenCalledWith([10, 30, 10]);
      expect(screen.getByAltText('Panel 2 before').parentElement!.classList.contains(DEVELOP)).toBe(false);
      // The card shown again (a remount, the chat scrolled back): the take has had its moment.
      cleanup();
      mount(doc, landed);
      const again = screen.getByAltText('Panel 2 after') as HTMLImageElement;
      fireEvent.load(again);
      await act(async () => {
        await Promise.resolve();
      });
      expect(again.parentElement!.classList.contains(DEVELOP)).toBe(false);
      expect(vibrate).toHaveBeenCalledTimes(1);
    } finally {
      delete (navigator as unknown as { vibrate?: unknown }).vibrate;
    }
  });
});

describe('BeforeAfter', () => {
  it('phones get a range with spoken values; hold shows the earlier take; Blink swaps on a tap', () => {
    render(<BeforeAfter beforeUrl="a" afterUrl="b" imgAspect={2 / 3} label="Panel 2" phone />);
    const range = screen.getByRole('slider');
    expect(range.getAttribute('aria-valuetext')).toBe('50% of the earlier take showing');
    fireEvent.change(range, { target: { value: '80' } });
    expect(range.getAttribute('aria-valuetext')).toBe('80% of the earlier take showing');
    const hold = screen.getByTestId('before-after-hold');
    fireEvent.pointerDown(hold);
    expect(screen.getByTestId('before-after').getAttribute('data-view')).toBe('hold');
    fireEvent.pointerUp(hold);
    fireEvent.click(screen.getByTestId('before-after-blink'));
    expect(screen.getByTestId('before-after-before')).toBeTruthy();
    fireEvent.click(screen.getByTestId('before-after-blink'));
    expect(screen.getByTestId('before-after-after')).toBeTruthy();
  });

  it('the new take is shown once its picture loads: the after crop wide, the whole slider frame on a phone', async () => {
    const wide = vi.fn();
    render(<BeforeAfter beforeUrl="a" afterUrl="b" imgAspect={2 / 3} label="Panel 2" phone={false} onAfterShown={wide} />);
    expect(wide).not.toHaveBeenCalled();
    const after = screen.getByAltText('Panel 2 after');
    fireEvent.load(after);
    await waitFor(() => expect(wide).toHaveBeenCalledWith(after.parentElement));
    // The earlier take loading says nothing.
    fireEvent.load(screen.getByAltText('Panel 2 before'));
    expect(wide).toHaveBeenCalledTimes(1);
    cleanup();
    const phone = vi.fn();
    render(<BeforeAfter beforeUrl="a" afterUrl="b" imgAspect={2 / 3} label="Panel 2" phone onAfterShown={phone} />);
    fireEvent.load(screen.getByAltText('Panel 2 after'));
    // On a phone the earlier take covers the after's left half: the ring goes on the frame that holds both.
    await waitFor(() => expect(phone).toHaveBeenCalledWith(screen.getByTestId('before-after-frame')));
  });

  it('wide screens show both side by side, and holding \\ shows the earlier take', () => {
    render(<BeforeAfter beforeUrl="a" afterUrl="b" imgAspect={2 / 3} label="Panel 2" phone={false} />);
    expect(screen.getByTestId('before-after').getAttribute('data-view')).toBe('side');
    fireEvent.keyDown(window, { key: '\\' });
    expect(screen.getByTestId('before-after').getAttribute('data-view')).toBe('hold');
    fireEvent.keyUp(window, { key: '\\' });
    expect(screen.getByTestId('before-after').getAttribute('data-view')).toBe('side');
  });
});

describe('server-named undo (reducer and entry)', () => {
  const T = 1_760_000_100_000;
  const run = (state: StudioState, ...actions: StudioReducerAction[]) => actions.reduce(studioReducer, state);
  it('a user batch carrying undo is queued with its exact pair and note; one without is not', () => {
    const loaded = run(initialStudioState(), { type: 'load_success', doc: makeSampleDoc({ rev: 5 }), urls: {}, now: T });
    const started = run(loaded, { type: 'stream_start', streamId: 's1', kind: 'action', now: T });
    const target = { kind: 'page' as const, id: 'p1' };
    const forward = [{ op: 'render_use' as const, target, path: 'b.png', at: 1 }];
    const inverse = [{ op: 'render_use' as const, target, path: 'a.png', at: 1 }];
    const withUndo = run(started, {
      type: 'stream_event',
      streamId: 's1',
      now: T,
      event: { type: 'ops', rev: 6, ops: [{ op: 'note_add', text: 'n' }], origin: 'job', undo: { label: 'redraw of panel 2 on page 1', forward, inverse, note: 'What was spent stays spent.' } }
    });
    expect(withUndo.undoInbox).toEqual([expect.objectContaining({ rev: 6, origin: 'user', label: 'redraw of panel 2 on page 1', explicit: { forward, inverse }, note: 'What was spent stays spent.' })]);
    const plain = run(started, { type: 'stream_event', streamId: 's1', now: T, event: { type: 'ops', rev: 6, ops: [{ op: 'note_add', text: 'n' }], origin: 'user' } });
    expect(plain.undoInbox).toEqual([]);
    const entry = explicitUndoEntry(forward, inverse, { origin: 'user', label: 'redraw of panel 2 on page 1', at: T, note: 'What was spent stays spent.' });
    expect(entry).toMatchObject({ forward, inverse, note: 'What was spent stays spent.', label: 'redraw of panel 2 on page 1' });
    expect(explicitUndoEntry([], inverse, { origin: 'user', at: T })).toBeNull();
  });

  it('a directed take landing now is remembered for the Change card; a refetch keeps it, a new comic starts clean', () => {
    const loaded = run(initialStudioState(), { type: 'load_success', doc: makeSampleDoc({ rev: 5 }), urls: {}, now: T });
    const started = run(loaded, { type: 'stream_start', streamId: 's1', kind: 'action', now: T });
    const target = { kind: 'page' as const, id: 'p1' };
    const take = run(started, {
      type: 'stream_event',
      streamId: 's1',
      now: T,
      event: { type: 'ops', rev: 6, origin: 'job', ops: [{ op: 'render', target, patch: { status: 'ready', asset: { path: 'take.png', source: 'generated', at: 2 }, change: { kind: 'direct', panelIds: ['pn_2'] } } }] }
    });
    expect(take.takesLanded).toEqual(['take.png']);
    // A plain page drawing is not a directed take.
    const plain = run(take, { type: 'stream_event', streamId: 's1', now: T, event: { type: 'ops', rev: 7, origin: 'job', ops: [{ op: 'render', target, patch: { status: 'ready', asset: { path: 'page.png', source: 'generated', at: 3 } } }] } });
    expect(plain.takesLanded).toEqual(['take.png']);
    expect(run(plain, { type: 'load_success', doc: makeSampleDoc({ rev: 9 }), urls: {}, now: T }).takesLanded).toEqual(['take.png']);
    expect(run(plain, { type: 'load_start' }).takesLanded).toBeUndefined();
  });
});

const act_ = async (fn: () => void) => {
  await act(async () => {
    fn();
  });
};
