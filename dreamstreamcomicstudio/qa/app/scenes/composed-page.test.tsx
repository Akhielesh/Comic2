// The `composed-page` QA scene (LAY-2): one <main> and the board's page cards for a comic drawn into its cells, with
// COMIC_COMPOSED_PAGES on. ok says nothing and shows the page in its frames; loose names the tightest panel with a free
// Reframe; off keeps the page as drawn (free, recorded as one page_cuts patch with its Undo label) or redraws it to the
// layout with its price (a share of the usage on the allowance, dollars on an own key), and offers Make panels editable;
// a page drawing into its cells sweeps them. Nothing is sent anywhere; taps are recorded in window.__qaOps.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { __resetAllowanceStore } from '../../../services/usageAllowance';
import { clearQaOps, qaOps } from '../../../components/comicstudio/testing/qaController';
import { artModeOf } from '../../../shared/comic/doc';
import { cellsMode, guideVerdictOf } from '../../../shared/comic/composition/cells';
import scene, { composedPageSceneDoc } from './composed-page';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-composed-page-scene' } }) }));

const DOLLARS = /\$\s?\d/;
const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=composed-page${search}`);

const realMatchMedia = window.matchMedia;
beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
});

afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  vi.restoreAllMocks();
  __resetAllowanceStore();
  clearQaOps();
  at('');
});

const cardOf = (n: number) => screen.getByRole('article', { name: `Page ${n}` });
const acts = () => qaOps().filter((op) => op.kind === 'act').map((op) => op.payload as { type?: string; quotedUsd?: number; force?: boolean; pageIds?: string[]; pageId?: string });

describe('composed-page QA scene', () => {
  it('is four cells pages: ok in its frames, loose in its frames, off as one picture, and one drawing', () => {
    const doc = composedPageSceneDoc();
    const [ok, loose, off, drawing] = doc.pages;
    expect(doc.pages.every((p) => cellsMode(doc, p, { composedPages: true }))).toBe(true);
    expect(guideVerdictOf(ok)).toEqual({ status: 'ok' });
    expect(artModeOf(ok)).toBe('panels');
    expect(guideVerdictOf(loose)).toEqual({ status: 'loose', panel: 2 });
    expect(artModeOf(loose)).toBe('panels');
    expect(guideVerdictOf(off)).toEqual({ status: 'off' });
    expect(artModeOf(off)).not.toBe('panels');
    expect(drawing.render.status).toBe('rendering');
    expect(doc.gate).toBeNull();
  });

  it('shows each page’s word on the allowance, never a $, and records Keep, Redraw and Make panels editable', async () => {
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('composed-page');
    expect(screen.getAllByRole('main')).toHaveLength(1);

    // ok: nothing to say.
    expect(within(cardOf(1)).queryByTestId('cells-notice')).toBeNull();
    // loose: the tightest panel, with Reframe.
    const loose = await within(cardOf(2)).findByTestId('cells-notice');
    expect(loose.textContent).toContain('Panel 2 is cropped tight.');
    expect(within(loose).getByRole('button', { name: 'Reframe panel 2 on page 2' })).toBeTruthy();
    // drawing: the cells sweep, no notice.
    expect(within(cardOf(4)).getByTestId('cells-sweep').querySelectorAll('[data-cell]')).toHaveLength(3);
    expect(within(cardOf(4)).queryByTestId('cells-notice')).toBeNull();

    // off: as drawn, keep (free) or redraw (priced as usage).
    const off = await within(cardOf(3)).findByTestId('cells-notice');
    expect(off.textContent).toContain("Page 3 didn't follow its layout.");
    const redraw = within(off).getByTestId('cells-redraw');
    expect(redraw.textContent).toMatch(/usage/);
    expect(screen.getByRole('main').textContent).not.toMatch(DOLLARS);

    fireEvent.click(within(off).getByRole('button', { name: 'Keep it as drawn: page 3, free' }));
    await waitFor(() => expect(qaOps().some((op) => op.kind === 'patch')).toBe(true));
    const patch = qaOps().find((op) => op.kind === 'patch')!.payload as { ops: { op: string; pageId: string; cuts: unknown }[]; opts: { label?: string } };
    expect(patch.ops).toEqual([expect.objectContaining({ op: 'page_cuts', pageId: 'pg_3', cuts: null })]);
    expect(patch.opts.label).toBe('Undo keep page 3 as drawn');

    fireEvent.click(within(cardOf(3)).getByRole('button', { name: 'Page 3 actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Make panels editable/ }));
    await waitFor(() => expect(acts().some((a) => a.type === 'panelize_page')).toBe(true));
    expect(acts().find((a) => a.type === 'panelize_page')!.pageId).toBe('pg_3');
  });

  it('an own key reads the redraw in dollars, and the tap carries its quote', async () => {
    at('&state=off&who=key');
    render(<scene.Scene />);
    expect(screen.getAllByRole('article')).toHaveLength(1);
    const off = await within(cardOf(3)).findByTestId('cells-notice');
    const redraw = within(off).getByTestId('cells-redraw');
    expect(redraw.textContent).toMatch(DOLLARS);
    fireEvent.click(redraw);
    await waitFor(() => expect(acts().some((a) => a.type === 'render_pages')).toBe(true));
    const act = acts().find((a) => a.type === 'render_pages')!;
    expect(act).toMatchObject({ pageIds: ['pg_3'], force: true });
    expect(act.quotedUsd).toBeGreaterThan(0);
  });
});
