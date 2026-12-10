// The `effects` QA scene (fn-effects): one <main>, the drawn page with its effects, the Effects drawer open on panel 2
// (a bottom sheet at phone width) with twelve tiles and the sound words; a tap records one layer op in window.__qaOps
// and the new effect's handles show; `state=selected` shows panel 1's rain with its handles and the drawer shut.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { EFFECT_TILES } from '../../../shared/comic/assets/effects';
import { qaOps, clearQaOps } from '../../../components/comicstudio/testing/qaController';
import { resetFormFactorStore } from '../../../components/comicstudio/mobile/useFormFactor';
import scene from './effects';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-effects-scene' } }) }));

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=effects${search}`);
const realMatchMedia = window.matchMedia;

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion') || query.includes('pointer: coarse') || query.includes('hover: none'),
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
  resetFormFactorStore();
});

afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  resetFormFactorStore();
  clearQaOps();
});

describe('QA scene: effects', () => {
  it('is registered by its file name', () => {
    expect(scene.id).toBe('effects');
  });

  it('opens the drawer on panel 2 at phone width; a tap records one layer op kept in the panel and shows its handles', async () => {
    at('');
    render(<scene.Scene />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    // The editor's own button, named by the words on it.
    expect(screen.getByRole('button', { name: 'Effects · Free' }).getAttribute('aria-expanded')).toBe('true');
    const drawer = await screen.findByTestId('effects-drawer', undefined, { timeout: 4000 });
    expect(drawer.getAttribute('data-presentation')).toBe('bottom');
    expect(within(drawer).getAllByTestId('effect-preview')).toHaveLength(EFFECT_TILES.length);
    fireEvent.click(within(drawer).getByRole('button', { name: 'Add sparkles to panel 2' }));
    const patches = qaOps().filter((o) => o.kind === 'patch');
    expect(patches).toHaveLength(1);
    expect(JSON.stringify(patches[0].payload)).toMatch(/"op":"layer".*"clip":"pn_fx_2"/);
    // The sheet closed on the phone; the new effect is selected with its handles.
    expect(screen.queryByTestId('effects-drawer')).toBeNull();
    expect(screen.getByTestId('overlay-handles')).toBeTruthy();
    expect(screen.getByTestId('overlay-bar').textContent).toContain('Sparkles');
  });

  it('state=selected: the rain in panel 1 with its handles, the drawer shut', () => {
    at('&state=selected');
    render(<scene.Scene />);
    expect(screen.queryByTestId('effects-drawer')).toBeNull();
    expect(screen.getByTestId('overlay-handles').getAttribute('data-layer')).toBe('ly_fx_rain');
    expect(screen.getByRole('group', { name: /^Rain: drag to move/ })).toBeTruthy();
  });
});
