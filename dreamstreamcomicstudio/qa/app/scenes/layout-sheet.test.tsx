// The `layout-sheet` QA scene (LAY-1): one <main>, page 2's Layout sheet open from its Layout button with the Director's
// pick first and "Same as page 1"; a tap recorded as one page_composition op, never sent anywhere; a drawn page's Redraw
// in usage words on the allowance and dollars on an own key; the kids sheet; the family sheet; the layout card's Undo.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { __resetAllowanceStore } from '../../../services/usageAllowance';
import { qaOps, clearQaOps } from '../../../components/comicstudio/testing/qaController';
import { isComposed } from '../../../shared/comic/composition/family';
import scene, { layoutSceneDoc } from './layout-sheet';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-layout-scene' } }) }));

const DOLLARS = /\$\s?\d/;
const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=layout-sheet${search}`);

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
  clearQaOps();
  at('');
});

const patches = () => qaOps().filter((op) => op.kind === 'patch').flatMap((op) => (op.payload as { ops?: { op: string }[] }).ops ?? (op.payload as { op: string }[]));
const acts = () => qaOps().filter((op) => op.kind === 'act').map((op) => op.payload as { type?: string; quotedUsd?: number; force?: boolean });

describe('layout-sheet QA scene', () => {
  it('is a composed, synthetic comic; drawn draws page 2 only', () => {
    expect(scene.id).toBe('layout-sheet');
    const doc = layoutSceneDoc();
    expect(isComposed(doc)).toBe(true);
    expect(layoutSceneDoc({ drawn: true }).pages.filter((p) => p.render.asset).map((p) => p.id)).toEqual(['pg_2']);
  });

  it("opens page 2's Layout sheet: the Director's pick first, Same as page 1, a tap recorded and never sent", () => {
    at('');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<scene.Scene />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const sheet = screen.getByTestId('layout-sheet');
    const radios = within(sheet).getAllByRole('radio');
    expect(radios[0].getAttribute('aria-label')).toMatch(/The Director's pick/);
    expect(within(sheet).getAllByText(/Same as page 1/).length).toBeGreaterThan(0);
    fireEvent.click(radios.find((r) => !/On the page now/.test(r.getAttribute('aria-label') ?? ''))!);
    expect(JSON.stringify(qaOps())).toContain('page_composition');
    expect(sheet.textContent).not.toMatch(DOLLARS);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a drawn page: Redraw in usage words on the allowance, dollars on an own key, recorded with force and its quote', async () => {
    at('&page=drawn');
    const { unmount } = render(<scene.Scene />);
    let sheet = screen.getByTestId('layout-sheet');
    fireEvent.click(within(sheet).getAllByRole('radio').find((r) => r.getAttribute('aria-checked') !== 'true')!);
    expect(screen.getByTestId('layout-redraw').textContent).not.toContain('$');
    await act(async () => {
      fireEvent.click(within(screen.getByTestId('layout-redraw')).getByRole('button'));
    });
    expect(acts()).toEqual([expect.objectContaining({ type: 'render_pages', force: true, quotedUsd: expect.any(Number) })]);
    unmount();
    __resetAllowanceStore();
    at('&page=drawn&who=key');
    render(<scene.Scene />);
    sheet = screen.getByTestId('layout-sheet');
    fireEvent.click(within(sheet).getAllByRole('radio').find((r) => r.getAttribute('aria-checked') !== 'true')!);
    expect(screen.getByTestId('layout-redraw').textContent).toMatch(DOLLARS);
  });

  it('kids: three big cards and Try another', () => {
    at('&kids=1');
    render(<scene.Scene />);
    const sheet = screen.getByTestId('layout-sheet');
    expect(within(sheet).getAllByRole('radio').length).toBeLessThanOrEqual(3);
    expect(within(sheet).getByTestId('layout-shuffle').textContent).toContain('Try another');
  });

  it('the family row opens the family sheet; the card view undoes the change', async () => {
    at('&view=family');
    const { unmount } = render(<scene.Scene />);
    expect(screen.queryByTestId('layout-sheet')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change the page family' }));
    expect(await screen.findByTestId('family-sheet')).toBeTruthy();
    unmount();
    clearQaOps();
    at('&view=card');
    render(<scene.Scene />);
    await act(async () => {
      fireEvent.click(screen.getByTestId('layout-change-undo'));
    });
    expect(JSON.stringify(qaOps())).toContain('page_composition');
    expect(patches().length).toBeGreaterThan(0);
  });
});
