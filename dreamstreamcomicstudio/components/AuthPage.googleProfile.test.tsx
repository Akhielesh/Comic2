// @vitest-environment jsdom
// Google's profile step on the sign-in card after Sign in with Apple joined it (docs/features/sign-in-with-apple.md).
// The step's form now loads when a provider sign-in gets under way, not with the site, and it is the form Apple shares
// (ProviderAccountProfile with provider="Google"). This pins that a Google sign-up still reads and sends exactly what
// it did: the same heading and words, no last name and no Apple line, the same payload, the same way back. A failed
// load of the form says so and offers Try again. Synthetic data only.
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const google = vi.hoisted(() => ({ pending: vi.fn(), complete: vi.fn(), cancel: vi.fn() }));
vi.mock('../services/supabase', () => ({
  supabase: { auth: { signInWithPassword: vi.fn(), signOut: vi.fn() }, rpc: vi.fn() },
  getAuthPersistMode: () => 'local',
  setAuthPersistMode: vi.fn(),
  getAuthRedirectUrl: () => 'https://dreamstreamstudio.ai/auth/callback'
}));
vi.mock('../services/googleSignIn', () => ({
  googleSignInAvailable: vi.fn(async () => true),
  startGoogleSignIn: vi.fn(),
  pendingGoogleSignIn: google.pending,
  completeGoogleSignIn: google.complete,
  cancelGoogleSignIn: google.cancel
}));
vi.mock('../services/usernames', () => ({ checkUsername: vi.fn(async () => ({ available: true, suggestions: [] })), signInWithUsername: vi.fn() }));
vi.mock('./Turnstile', () => ({ Turnstile: () => null, resetTurnstile: vi.fn() }));
vi.mock('../services/clientConfig', () => ({ turnstileEnabled: () => false, buildApiUrl: (p: string) => p }));

import { AuthPage } from './AuthPage';

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const page = () => render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);

beforeEach(() => {
  vi.clearAllMocks();
  google.pending.mockReturnValue(null);
  sessionStorage.clear();
  window.history.replaceState({}, '', '/?view=auth');
});
afterEach(cleanup);

describe('Google’s profile step', () => {
  it('reads and sends what it did before Apple came', async () => {
    google.pending.mockReturnValue('ready');
    google.complete.mockResolvedValueOnce({ needsProfile: true, firstName: 'Ada', email: 'ada@example.test' });
    page();
    expect(await screen.findByRole('heading', { level: 1, name: 'Finish your Google signup' })).toBeInTheDocument();
    expect(await screen.findByText('Google verified ada@example.test. Complete your profile to open the studio.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^First name/)).toHaveValue('Ada');
    expect(screen.queryByLabelText(/Last name/)).toBeNull();
    expect(screen.queryByText(/Apple/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Username/), { target: { value: 'ada_l' } });
    fireEvent.change(screen.getByLabelText(/^Date of birth/), { target: { value: '2000-03-14' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /I accept the Terms/ }));
    google.complete.mockResolvedValueOnce({ needsProfile: false, destination: null });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await settle();
    expect(google.complete).toHaveBeenLastCalledWith({ firstName: 'Ada', username: 'ada_l', dob: '2000-03-14', acceptedTerms: true });
    expect(Object.keys(google.complete.mock.lastCall![0]).sort()).toEqual(['acceptedTerms', 'dob', 'firstName', 'username']);
  });

  it('goes back to the other ways in the way it always did', async () => {
    google.pending.mockReturnValue('ready');
    google.complete.mockResolvedValueOnce({ needsProfile: true, firstName: '', email: 'ada@example.test' });
    page();
    fireEvent.click(await screen.findByRole('button', { name: 'Use another sign-in method' }));
    expect(google.cancel).toHaveBeenCalledOnce();
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeInTheDocument();
  });

  it('a form that fails to load says so, offers Try again, and the step goes on', async () => {
    let fail = true;
    vi.resetModules();
    vi.doMock('./GoogleAccountProfile', async (importOriginal) => {
      if (fail) throw new Error('Failed to fetch dynamically imported module');
      return importOriginal();
    });
    const { AuthPage: FreshAuthPage } = await import('./AuthPage');
    google.pending.mockReturnValue('ready');
    google.complete.mockResolvedValueOnce({ needsProfile: true, firstName: 'Ada', email: 'ada@example.test' });
    render(<FreshAuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
    expect(await screen.findByText('The sign-up form didn’t load')).toBeInTheDocument();
    expect(screen.getByText('Check your connection and try again.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('The sign-up form didn’t load');
    expect(screen.getByRole('heading', { level: 1, name: 'Finish your Google signup' })).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Google verified ada@example.test. Complete your profile to open the studio.')).toBeInTheDocument();
    expect(screen.queryByText('The sign-up form didn’t load')).toBeNull();
    vi.doUnmock('./GoogleAccountProfile');
  });
});
