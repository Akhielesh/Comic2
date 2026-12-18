// @vitest-environment jsdom
// Preferences › Touch (components/account/TouchGesturesCard.tsx): two-finger undo (VIS-2) and Haptics (fn-feel), each its
// own row, applying at once and kept for the account (services/comicVoicePrefs.ts) with this device's copy of Haptics
// mirrored where the gesture handlers read it (HAPTICS_KEY). Synthetic account ids only.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { hapticsHeldBy, TouchGesturesCard } from './TouchGesturesCard';
import { HAPTICS_KEY, loadComicVoicePrefs, normalizeComicVoicePrefs, replaceComicVoicePrefs, setComicVoicePrefs } from '../../services/comicVoicePrefs';
import { hapticsEnabled } from '../comicstudio/mobile/touch/pointerPolicy';

const A = 'user-touch-a';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('Preferences › Touch', () => {
  it('Haptics sits beside two-finger undo, both on until turned off', () => {
    render(<TouchGesturesCard userId={A} />);
    expect(screen.getByRole('switch', { name: /Tap with two fingers to undo/ })).toHaveAttribute('aria-checked', 'true');
    const haptics = screen.getByRole('switch', { name: /Haptics/ });
    expect(haptics).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(/On Android phones; iPhones show it on screen/)).toBeInTheDocument();
    expect(document.querySelector('[data-haptics]')!.className).toContain('coarse:min-h-12');
  });

  it('turning Haptics off applies at once, is kept for the account and silences this device', () => {
    render(<TouchGesturesCard userId={A} />);
    expect(hapticsEnabled()).toBe(true);
    fireEvent.click(screen.getByRole('switch', { name: /Haptics/ }));
    expect(loadComicVoicePrefs(A)).toEqual({ haptics: false });
    expect(localStorage.getItem(HAPTICS_KEY)).toBe('off');
    expect(hapticsEnabled()).toBe(false);
    expect(screen.getByRole('switch', { name: /Haptics/ })).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(screen.getByRole('switch', { name: /Haptics/ }));
    expect(loadComicVoicePrefs(A)).toEqual({ haptics: true });
    expect(localStorage.getItem(HAPTICS_KEY)).toBeNull();
    expect(hapticsEnabled()).toBe(true);
  });

  it('the account’s copy from another device sets this device too (cloudSync replaces the prefs)', () => {
    replaceComicVoicePrefs(A, { haptics: false, fingerUndo: true });
    expect(hapticsEnabled()).toBe(false);
    replaceComicVoicePrefs(A, {});
    expect(hapticsEnabled()).toBe(true);
    setComicVoicePrefs(A, { haptics: false });
    setComicVoicePrefs(A, { voice: 'simple' });
    expect(hapticsEnabled()).toBe(false);
  });

  it('says why Haptics does nothing on this device while Reduce motion or Data Saver is on', () => {
    expect(hapticsHeldBy(false, false)).toBeNull();
    expect(hapticsHeldBy(true, false)).toBe('Off on this device while Reduce motion is on.');
    expect(hapticsHeldBy(false, true)).toBe('Off on this device while Data Saver is on.');
    expect(hapticsHeldBy(true, true)).toBe('Off on this device while Reduce motion and Data Saver are on.');
    render(<TouchGesturesCard userId={A} />);
    expect(screen.queryByTestId('haptics-held')).toBeNull();
    cleanup();
    const realMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({ ...realMatchMedia(query), matches: query.includes('prefers-reduced-motion') })) as typeof window.matchMedia;
    try {
      render(<TouchGesturesCard userId={A} />);
      expect(screen.getByTestId('haptics-held')).toHaveTextContent('Off on this device while Reduce motion is on.');
      // Turned off by the person: the switch says it all, no second reason.
      fireEvent.click(screen.getByRole('switch', { name: /Haptics/ }));
      expect(screen.queryByTestId('haptics-held')).toBeNull();
    } finally {
      window.matchMedia = realMatchMedia;
    }
  });

  it('only a real boolean is kept', () => {
    expect(normalizeComicVoicePrefs({ haptics: 'off' })).toEqual({});
    expect(normalizeComicVoicePrefs({ haptics: false })).toEqual({ haptics: false });
  });
});
