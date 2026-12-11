// The `direct` QA scene (VIS-1): one <main>, a synthetic page in "Change a panel" mode with panel 2's Panel sheet open
// (a bottom sheet at phone width); planned: a pick is recorded as a free patch with its Undo label; changed: the bar's
// Redraw panel 2 is recorded as fix_panel with its picks and quote and never sent anywhere; the allowance view shows no
// dollars; kids: the big pictures and the Magic row.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { __resetAllowanceStore } from '../../../services/usageAllowance';
import { __resetPanelFixRuns } from '../../../components/comicstudio/layout/panelFixModel';
import { __resetDirectTab } from '../../../components/comicstudio/layout/direct/directModel';
import { qaOps, clearQaOps } from '../../../components/comicstudio/testing/qaController';
import scene from './direct';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-direct-scene' } }) }));

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=direct${search}`);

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
  __resetDirectTab();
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

type Recorded = { type?: string; quotedUsd?: number; picks?: string[]; ops?: unknown[]; opts?: { label?: string } };
const recorded = (kind: string) => qaOps().filter((op) => op.kind === kind).map((op) => op.payload as Recorded);

describe('direct QA scene', () => {
  it('planned: panel 2’s sheet opens; a picture is one free patch with its Undo label', async () => {
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('direct');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const sheet = await screen.findByTestId('panel-sheet');
    expect(within(sheet).getByTestId('direct-title').textContent).toBe('Page 1 · Panel 2');
    fireEvent.click(within(sheet).getByRole('radio', { name: /Over the shoulder/ }));
    await waitFor(() => expect(recorded('patch')).toHaveLength(1));
    expect(recorded('patch')[0].opts?.label).toBe('Over the shoulder on panel 2');
    expect(recorded('act')).toHaveLength(0);
    expect(within(sheet).getByTestId('direct-bar-line').textContent).toBe('Saved to the plan · free');
  });

  it('changed: Redraw panel 2 is recorded as fix_panel with its picks and quote', async () => {
    at('&state=changed');
    render(<scene.Scene />);
    const sheet = await screen.findByTestId('panel-sheet');
    expect(within(sheet).getByTestId('direct-bar-line').textContent).toBe('Changed since drawn · 2 changes · needs a redraw');
    fireEvent.click(within(sheet).getByTestId('direct-redraw'));
    await waitFor(() => expect(recorded('act').some((a) => a.type === 'fix_panel')).toBe(true));
    const sent = recorded('act').find((a) => a.type === 'fix_panel')!;
    expect(sent.quotedUsd).toBeGreaterThan(0);
    expect(sent.picks).toEqual(expect.arrayContaining(['shot:close_up', 'mood:night']));
  });

  it('on DreamStream’s allowance: a share of the usage, never dollars', async () => {
    at('&state=changed&who=allowance');
    render(<scene.Scene />);
    const sheet = await screen.findByTestId('panel-sheet');
    expect(within(sheet).getByTestId('direct-redraw').textContent).toMatch(/of your usage/);
    expect(sheet.textContent).not.toMatch(/\$\s?\d/);
  });

  it('kids: Camera · Faces · Light · Words and the Magic row', async () => {
    at('&who=kids');
    render(<scene.Scene />);
    const sheet = await screen.findByTestId('panel-sheet');
    expect(within(sheet).getAllByRole('tab').map((t) => t.textContent?.trim())).toEqual(['Camera', 'Faces', 'Light', 'Words']);
    expect(within(sheet).getByTestId('direct-magic')).toBeTruthy();
  });
});
