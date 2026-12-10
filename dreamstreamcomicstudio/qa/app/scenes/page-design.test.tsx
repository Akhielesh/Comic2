// The `page-design` QA scene (LAY-4): one <main>, the Page design sheet open from its row over a synthetic comic in
// Story text under, a tap recorded as a page_design op (with the paired lettering) and never sent anywhere, the kids
// sheet's four big cards, words drawn into the picture with no Words choices, and the row alone with open=0.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { qaOps, clearQaOps } from '../../../components/comicstudio/testing/qaController';
import { designOf } from '../../../shared/comic/composition/designs';
import scene, { designSceneDoc } from './page-design';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-page-design-scene' } }) }));

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=page-design${search}`);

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
  clearQaOps();
  at('');
});

const designGroup = () => screen.getByRole('radiogroup', { name: /Page designs|Ways your pages can look/ });

describe('page-design QA scene', () => {
  it('is a synthetic comic in Story text under; design=classic has none; the drawing is a harness image', () => {
    expect(scene.id).toBe('page-design');
    expect(designOf(designSceneDoc())?.id).toBe('story_under');
    expect(designSceneDoc({ design: 'classic' }).pageDesign).toBeUndefined();
    expect(designSceneDoc().pages[0].render.asset?.path).toMatch(/^qa\/design-page-1-1000x1500\.png$/);
  });

  it('opens the sheet: seven mini-pages, a tap recorded and never sent', async () => {
    at('');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<scene.Scene />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    await screen.findByTestId('page-design-sheet');
    const cards = within(designGroup()).getAllByRole('radio');
    expect(cards).toHaveLength(7);
    fireEvent.click(cards.find((c) => c.getAttribute('data-design') === 'picturebook')!);
    const recorded = JSON.stringify(qaOps());
    expect(recorded).toContain('page_design');
    expect(recorded).toContain('picturebook');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('page-design-row').textContent).toContain('Picture book');
  });

  it('kids: four big cards and no Fine-tune', async () => {
    at('&kids=1');
    render(<scene.Scene />);
    await screen.findByTestId('page-design-sheet');
    expect(within(designGroup()).getAllByRole('radio').map((c) => c.getAttribute('data-design'))).toEqual(['picturebook', 'studio', 'classic', 'poster']);
    expect(screen.queryByTestId('design-tweaks')).toBeNull();
  });

  it('inart: no Words choices', async () => {
    at('&inart=1');
    render(<scene.Scene />);
    await screen.findByTestId('page-design-sheet');
    expect(screen.queryByRole('radiogroup', { name: 'Words' })).toBeNull();
    expect(screen.getByTestId('design-tweaks').textContent).toContain('stay there');
  });

  it('open=0: the row only', () => {
    at('&open=0');
    render(<scene.Scene />);
    expect(screen.getByTestId('page-design-row')).toBeTruthy();
    expect(screen.queryByTestId('page-design-sheet')).toBeNull();
  });
});
