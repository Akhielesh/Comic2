// @vitest-environment jsdom
// How the Director talks to this account (services/comicVoicePrefs.ts; docs/features/simple-creation.md § Preferences),
// and its card in Preferences (components/account/DirectorVoiceCard.tsx).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import {
  COMIC_VOICE_PREFS_CHANGED,
  loadComicVoicePrefs,
  normalizeComicVoicePrefs,
  replaceComicVoicePrefs,
  setComicVoicePrefs,
  useComicVoicePrefs,
  voicePreferenceOf
} from './comicVoicePrefs';
import { DirectorVoiceCard, VOICE_PREFERENCE_CHOICES } from '../components/account/DirectorVoiceCard';
import { VOICE_SAMPLES } from '../shared/comic/voice';

const A = 'user-a';
const B = 'user-b';

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the store', () => {
  it('keeps only known, valid fields (junk from storage or the cloud is dropped, never thrown)', () => {
    expect(normalizeComicVoicePrefs({ voice: 'simple', startSimple: true, typingHelp: false, extra: 1 })).toEqual({ voice: 'simple', startSimple: true, typingHelp: false });
    expect(normalizeComicVoicePrefs({ voice: 'young', startSimple: 'yes' })).toEqual({});
    expect(normalizeComicVoicePrefs({ voice: 'auto' })).toEqual({ voice: 'auto' });
    for (const junk of [null, undefined, 'simple', 3, [1]]) expect(normalizeComicVoicePrefs(junk)).toEqual({});
  });

  it('per account: one account’s choice is not another’s', () => {
    setComicVoicePrefs(A, { voice: 'detailed' });
    expect(loadComicVoicePrefs(A)).toEqual({ voice: 'detailed' });
    expect(loadComicVoicePrefs(B)).toEqual({});
  });

  it('a patch keeps the other fields; replace takes the account’s copy whole', () => {
    setComicVoicePrefs(A, { voice: 'simple' });
    setComicVoicePrefs(A, { startSimple: true });
    expect(loadComicVoicePrefs(A)).toEqual({ voice: 'simple', startSimple: true });
    replaceComicVoicePrefs(A, { voice: 'balanced' });
    expect(loadComicVoicePrefs(A)).toEqual({ voice: 'balanced' });
  });

  it('says so on the page when it changes (cloudSync pushes it, open studios re-read it)', () => {
    const heard = vi.fn();
    window.addEventListener(COMIC_VOICE_PREFS_CHANGED, heard);
    setComicVoicePrefs(A, { voice: 'simple' });
    window.removeEventListener(COMIC_VOICE_PREFS_CHANGED, heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('blocked storage keeps the choice for this page and never throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(() => setComicVoicePrefs('blocked', { voice: 'detailed' })).not.toThrow();
    expect(loadComicVoicePrefs('blocked')).toEqual({ voice: 'detailed' });
  });

  it('the hint carries a real choice, never Automatic', () => {
    expect(voicePreferenceOf({ voice: 'simple' })).toBe('simple');
    expect(voicePreferenceOf({ voice: 'auto' })).toBeUndefined();
    expect(voicePreferenceOf({})).toBeUndefined();
    expect(voicePreferenceOf(null)).toBeUndefined();
  });

  it('the hook follows changes made anywhere on the page', () => {
    const { result } = renderHook(() => useComicVoicePrefs(A));
    expect(result.current[0]).toEqual({});
    act(() => setComicVoicePrefs(A, { voice: 'detailed' }));
    expect(result.current[0]).toEqual({ voice: 'detailed' });
    act(() => result.current[1]({ startSimple: true }));
    expect(result.current[0]).toEqual({ voice: 'detailed', startSimple: true });
  });
});

describe('Preferences: "How the Director talks"', () => {
  it('four choices, each with a sample reply; Automatic until one is chosen', () => {
    render(<DirectorVoiceCard userId={A} />);
    const group = screen.getByRole('radiogroup', { name: 'How the Director talks' });
    const radios = Array.from(group.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
    expect(radios.map((r) => r.value)).toEqual(['auto', 'simple', 'balanced', 'detailed']);
    expect(radios.map((r) => r.checked)).toEqual([true, false, false, false]);
    for (const c of VOICE_PREFERENCE_CHOICES) expect(screen.getByText(`“${c.sample}”`)).toBeInTheDocument();
    expect(screen.getByText(`“${VOICE_SAMPLES.simple[0]}”`)).toBeInTheDocument();
    // A sample never shows a price (a governed person never reads dollars).
    for (const c of VOICE_PREFERENCE_CHOICES) expect(c.sample).not.toMatch(/\$|¢|\bcents?\b/);
  });

  it('a choice applies at once and is kept for the account (no Save)', () => {
    render(<DirectorVoiceCard userId={A} />);
    fireEvent.click(screen.getByRole('radio', { name: /^Simple/ }));
    expect(loadComicVoicePrefs(A)).toEqual({ voice: 'simple' });
    expect((screen.getByRole('radio', { name: /^Simple/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /^Automatic/ }));
    expect(loadComicVoicePrefs(A)).toEqual({ voice: 'auto' });
  });

  it('New comic is one screen, so the card has no switch for it; a choice stored earlier is kept untouched', () => {
    setComicVoicePrefs(A, { startSimple: true });
    render(<DirectorVoiceCard userId={A} />);
    // The only switch is "Fix my typing", which is for everyone.
    expect(screen.getAllByRole('switch').map((s) => s.getAttribute('aria-checked'))).toEqual(['true']);
    fireEvent.click(screen.getByRole('radio', { name: /^Detailed/ }));
    expect(loadComicVoicePrefs(A)).toEqual({ voice: 'detailed', startSimple: true });
  });

  it('"Fix my typing": for everyone, on until turned off, applies at once and is the same stored choice the boxes read', () => {
    render(<DirectorVoiceCard userId={A} />);
    const sw = screen.getByRole('switch', { name: /Fix my typing/ });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(loadComicVoicePrefs(A)).toEqual({});
    // It says the words stay on the device.
    expect(screen.getByText(/your words are not sent anywhere to check/)).toBeInTheDocument();
    fireEvent.click(sw);
    expect(loadComicVoicePrefs(A)).toEqual({ typingHelp: false });
    expect(screen.getByRole('switch', { name: /Fix my typing/ })).toHaveAttribute('aria-checked', 'false');
    const { result } = renderHook(() => useComicVoicePrefs(A));
    expect(result.current[0].typingHelp).toBe(false);
    fireEvent.click(screen.getByRole('switch', { name: /Fix my typing/ }));
    expect(loadComicVoicePrefs(A)).toEqual({ typingHelp: true });
  });

  it('rows are 48 px under a coarse pointer', () => {
    render(<DirectorVoiceCard userId={A} />);
    const row = document.querySelector('[data-voice-choice="simple"]')!;
    expect(row.className).toContain('coarse:min-h-12');
  });
});
