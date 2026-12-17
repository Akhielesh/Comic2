// The `panel-fixes` QA scene (dr-panelfix): one <main>, a drawn page in "Change a panel" mode with one target per panel,
// panel 2's Panel sheet open on its Fix tab (a bottom sheet at phone width), the price as a share of the usage on the allowance and in
// dollars on an own key, a tap recorded as fix_panel with its quote and never sent anywhere; landed: "Panel 2 fixed",
// Undo (recorded as a restore of the earlier take) and History.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { __resetAllowanceStore } from '../../../services/usageAllowance';
import { __resetPanelFixRuns } from '../../../components/comicstudio/layout/panelFixModel';
import { qaOps, clearQaOps } from '../../../components/comicstudio/testing/qaController';
import scene, { PANEL_FIXES_SCENE_PANEL_N, panelFixesSceneDoc } from './panel-fixes';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-panel-fixes-scene' } }) }));

const DOLLARS = /\$\s?\d/;
const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=panel-fixes${search}`);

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
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
});

afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  vi.restoreAllMocks();
  __resetAllowanceStore();
  __resetPanelFixRuns();
  clearQaOps();
  at('');
});

const acts = () => qaOps().filter((op) => op.kind === 'act').map((op) => op.payload as { type?: string; quotedUsd?: number; path?: string });

describe('panel-fixes QA scene', () => {
  it('is a drawn page whose panels have confirmed edges, no approval open; landed makes a new version from it', () => {
    const doc = panelFixesSceneDoc();
    const page = doc.pages.find((p) => p.render.cuts?.by === 'user')!;
    expect(page.render.status).toBe('ready');
    expect(page.render.cuts?.cuts).toHaveLength(page.panels.length);
    expect(page.panels.length).toBeGreaterThanOrEqual(PANEL_FIXES_SCENE_PANEL_N);
    expect(doc.gate).toBeNull();
    const landed = panelFixesSceneDoc('landed').pages.find((p) => p.id === page.id)!;
    expect(landed.render.parentPath).toBe(page.render.asset!.path);
    expect(landed.render.asset!.path).not.toBe(page.render.asset!.path);
  });

  it('opens panel 2’s fixes on the allowance: chips, the price as a share (no $), a tap recorded with its quote', async () => {
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('panel-fixes');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const pick = screen.getByTestId('panel-pick');
    expect(within(pick).getAllByRole('button', { name: /^Change panel \d$/ }).length).toBeGreaterThanOrEqual(PANEL_FIXES_SCENE_PANEL_N);
    const host = await screen.findByTestId('direct-fix');
    expect(within(host).getByRole('heading', { name: `Quick fixes · panel ${PANEL_FIXES_SCENE_PANEL_N}` })).toBeTruthy();
    const price = within(host).getByTestId('panel-fix-price');
    expect(price.textContent).toMatch(/of your usage/);
    expect(host.textContent).not.toMatch(DOLLARS);
    fireEvent.click(within(host).getByRole('button', { name: 'Fix the hands' }));
    await waitFor(() => expect(acts().some((a) => a.type === 'fix_panel')).toBe(true));
    expect(acts().find((a) => a.type === 'fix_panel')!.quotedUsd).toBeGreaterThan(0);
  });

  it('an own key reads dollars', async () => {
    at('&who=key');
    render(<scene.Scene />);
    const host = await screen.findByTestId('direct-fix');
    expect(within(host).getByTestId('panel-fix-price').textContent).toMatch(DOLLARS);
  });

  it('landed: "Panel 2 fixed", Undo recorded as the earlier take back, History offered', async () => {
    at('&state=landed&who=key');
    render(<scene.Scene />);
    const host = await screen.findByTestId('direct-fix');
    expect(within(host).getByTestId('panel-fix-status').textContent).toMatch(new RegExp(`^Panel ${PANEL_FIXES_SCENE_PANEL_N} fixed · ≈ \\$`));
    expect(within(host).getByRole('button', { name: /versions? — pick one \(free\)$/ })).toBeTruthy();
    fireEvent.click(within(host).getByTestId('panel-fix-undo'));
    await waitFor(() => expect(acts().some((a) => a.type === 'restore_render')).toBe(true));
    const page = panelFixesSceneDoc().pages.find((p) => p.render.cuts?.by === 'user')!;
    expect(acts().find((a) => a.type === 'restore_render')!.path).toBe(page.render.asset!.path);
  });

  it('pick mode only: the targets and the hint, nothing open; Done leaves it', () => {
    at('&open=0');
    render(<scene.Scene />);
    expect(screen.queryByTestId('panel-sheet')).toBeNull();
    expect(screen.getByTestId('panel-pick-hint').textContent).toBe('Tap a panel to change it.');
    fireEvent.click(screen.getByTestId('change-a-panel'));
    expect(screen.queryByTestId('panel-pick')).toBeNull();
  });
});
