// The `layout-mode` QA scene (LAY-3): one <main>, a drawn page in Layout mode with panel 2 chosen, the bar docked under
// the page on a phone in portrait, a 300 px rail on a phone in landscape and a popover on a desktop; a key press on a
// line records ONE patch; reshaped: "Redraw panel 2 to fit" as a share of the usage on the allowance (no $) and in
// dollars on an own key, a tap recorded as fix_panel with its quote and never sent anywhere; order: the soft note and
// its free Renumber; kids: 56 px handles and the kids' bar.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { __resetAllowanceStore } from '../../../services/usageAllowance';
import { qaOps, clearQaOps } from '../../../components/comicstudio/testing/qaController';
import { FormFactorProvider, formFactorFor } from '../../../components/comicstudio/mobile/useFormFactor';
import scene, { LAYOUT_MODE_SCENE_PANEL_N, layoutModeSceneDoc } from './layout-mode';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-layout-mode-scene' } }) }));

const DOLLARS = /\$\s?\d/;
const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=layout-mode${search}`);
const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });
const PHONE_LANDSCAPE = formFactorFor({ w: 852, h: 393, coarse: true });
const DESKTOP = formFactorFor({ w: 1280, h: 800 });
const mount = (ff = DESKTOP) =>
  render(
    <FormFactorProvider value={ff}>
      <scene.Scene />
    </FormFactorProvider>
  );

const patches = () => qaOps().filter((op) => op.kind === 'patch');
const acts = () => qaOps().filter((op) => op.kind === 'act').map((op) => op.payload as { type?: string; quotedUsd?: number; mode?: string });

beforeEach(() => {
  clearQaOps();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  __resetAllowanceStore();
  clearQaOps();
  at('');
});

describe('layout-mode QA scene', () => {
  it('is a drawn page shown in its frames, panels confirmed, no approval open', () => {
    const doc = layoutModeSceneDoc();
    const page = doc.pages[0];
    expect(page.artMode).toBe('panels');
    expect(page.render.status).toBe('ready');
    expect(page.render.cuts?.cuts).toHaveLength(page.panels.length);
    expect(page.panels.every((p) => !!p.frame?.box)).toBe(true);
    expect(doc.gate).toBeNull();
  });

  it('opens with panel 2 chosen; a key press on a line records one patch', () => {
    at('');
    mount();
    expect(scene.id).toBe('layout-mode');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByTestId('layout-mode')).toBeTruthy();
    const chosen = document.querySelector(`[data-testid="layout-frame-button"][aria-pressed="true"]`)!;
    expect(chosen.getAttribute('aria-label')).toMatch(new RegExp(`^Panel ${LAYOUT_MODE_SCENE_PANEL_N}, `));
    expect(screen.getAllByTestId('layout-corner')).toHaveLength(4);
    // The line between the rows (a vertical slider: Up moves it up).
    const line = screen.getAllByRole('slider').find((el) => el.getAttribute('aria-orientation') === 'vertical')!;
    fireEvent.keyDown(line, { key: 'ArrowUp' });
    expect(patches()).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Undo/ })).toBeTruthy();
  });

  it('presents the bar per device: dock on a phone, a 300 px rail in landscape, a popover on a desktop', () => {
    at('');
    mount(PHONE);
    expect(screen.getByTestId('layout-bar').getAttribute('data-presentation')).toBe('dock');
    cleanup();
    mount(PHONE_LANDSCAPE);
    expect(screen.getByTestId('layout-bar').getAttribute('data-presentation')).toBe('rail');
    expect(screen.getByTestId('layout-bar-host').style.width).toBe('300px');
    cleanup();
    mount(DESKTOP);
    expect(screen.getByTestId('layout-bar').getAttribute('data-presentation')).toBe('popover');
  });

  it('reshaped, on the allowance: Redraw panel 2 to fit as a share of the usage, recorded with its quote', async () => {
    at('&state=reshaped');
    mount();
    const bar = screen.getByTestId('layout-bar');
    expect(within(bar).getByTestId('layout-fit-word').textContent).toBe(`Panel ${LAYOUT_MODE_SCENE_PANEL_N} · Needs a redraw to fit`);
    const ask = within(bar).getByTestId('layout-redraw-panel');
    expect(ask.textContent).toMatch(/usage/);
    expect(bar.textContent).not.toMatch(DOLLARS);
    fireEvent.click(ask);
    await waitFor(() => expect(acts().some((a) => a.type === 'fix_panel')).toBe(true));
    const sent = acts().find((a) => a.type === 'fix_panel')!;
    expect(sent.mode).toBe('extend');
    expect(sent.quotedUsd).toBeGreaterThan(0);
  });

  it('reshaped on an own key reads dollars', () => {
    at('&state=reshaped&who=key');
    mount();
    expect(screen.getByTestId('layout-redraw-panel').textContent).toMatch(DOLLARS);
  });

  it('order: the soft note and a free Renumber (one patch)', () => {
    at('&state=order');
    mount();
    const note = screen.getByTestId('layout-order-note');
    expect(note.textContent).toContain('Readers may read panel 3 before panel 2');
    fireEvent.click(within(note).getByRole('button', { name: 'Renumber the panels' }));
    expect(patches()).toHaveLength(1);
  });

  it('kids: 56 px handles and Bigger · Split · Join on the bar', () => {
    at('&kids=1');
    mount(PHONE);
    expect(screen.getAllByRole('slider')[0].style.width).toBe('56px');
    expect(Array.from(screen.getByTestId('layout-bar').querySelectorAll('[data-tool]')).map((b) => b.getAttribute('data-tool'))).toEqual(['bigger', 'split', 'join', 'more']);
  });

  it('Done leaves Layout mode; the mode button brings it back', () => {
    at('&pick=0');
    mount();
    expect(document.querySelector('[data-testid="layout-frame-button"][aria-pressed="true"]')).toBeNull();
    fireEvent.click(screen.getByTestId('layout-done'));
    expect(screen.queryByTestId('layout-mode')).toBeNull();
    fireEvent.click(screen.getByTestId('layout-mode-reopen'));
    expect(screen.getByTestId('layout-mode')).toBeTruthy();
  });
});
