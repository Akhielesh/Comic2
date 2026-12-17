// @vitest-environment jsdom
// QA scene `feel` (fn-feel): the moments on one page, with motion on and off (the layout smoke records both on a real
// browser; here the scene's own words and classes are checked under both). Synthetic only.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import scene from './feel';
import { __resetFeel } from '../../../components/comicstudio/mobile/feedback';
import { __resetDevelopedOnce } from '../../../components/studio/kit/streamMotion';
import { LIFTED, REFUSE, SETTLE } from '../../../components/chat/studioDesign';

const setReduced = (reduce: boolean) => {
  (window as unknown as { matchMedia: unknown }).matchMedia = (query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => true,
    onchange: null
  });
};

let vibrate: ReturnType<typeof vi.fn>;

beforeEach(() => {
  __resetFeel();
  __resetDevelopedOnce();
  localStorage.clear();
  vibrate = vi.fn(() => true);
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true, writable: true });
});

afterEach(() => {
  cleanup();
  delete (navigator as unknown as { vibrate?: unknown }).vibrate;
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
});

describe('QA scene feel', () => {
  it('is the feel scene, one main', () => {
    expect(scene.id).toBe('feel');
    setReduced(false);
    render(<scene.Scene />);
    expect(document.querySelectorAll('main')).toHaveLength(1);
  });

  it('motion on: each moment plays on the tile, Lift holds it, the count counts and Haptics is beside two-finger undo', () => {
    setReduced(false);
    render(<scene.Scene />);
    expect(screen.getByTestId('feel-status').textContent).toMatch(/^Motion here: on\. Vibration: on/);
    const tile = screen.getByTestId('feel-tile');
    fireEvent.click(screen.getByRole('button', { name: 'Lift' }));
    expect(tile.className).toContain(LIFTED);
    expect(vibrate).toHaveBeenLastCalledWith(8);
    fireEvent.click(screen.getByRole('button', { name: 'Put it down' }));
    expect(tile.className).not.toContain(LIFTED);
    expect(tile.className).toContain(SETTLE);
    fireEvent.click(screen.getByRole('button', { name: 'Can’t go further' }));
    expect(tile.className).toContain(REFUSE);
    fireEvent.click(screen.getByRole('button', { name: 'Needs you' }));
    expect(screen.getByTestId('feel-dot').className).toContain('ds-pop');
    expect(screen.getByTestId('feel-count').textContent).toContain('2 of 6');
    expect(screen.getByRole('switch', { name: /Haptics/ })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /Tap with two fingers to undo/ })).toBeInTheDocument();
  });

  it('motion off (reduced motion): nothing moves or vibrates, the page still shows and the count is plain', () => {
    setReduced(true);
    render(<scene.Scene />);
    expect(screen.getByTestId('feel-status').textContent).toMatch(/^Motion here: off/);
    const tile = screen.getByTestId('feel-tile');
    fireEvent.click(screen.getByRole('button', { name: 'Snap' }));
    expect(tile.className).not.toContain(SETTLE);
    expect(vibrate).not.toHaveBeenCalled();
    expect(screen.getByAltText('Page 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'A page lands' }));
    expect(screen.getByTestId('feel-count').textContent).toContain('3 of 6');
  });

  it('Haptics off in the scene silences the vibration; the tile still moves', () => {
    setReduced(false);
    render(<scene.Scene />);
    fireEvent.click(screen.getByRole('switch', { name: /Haptics/ }));
    expect(screen.getByTestId('feel-status').textContent).toContain('Vibration: off');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(vibrate).not.toHaveBeenCalled();
    expect(screen.getByTestId('feel-tile').className).toContain(SETTLE);
  });
});
