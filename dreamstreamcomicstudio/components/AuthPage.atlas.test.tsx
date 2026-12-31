// @vitest-environment jsdom
// The sign-in card on Atlas (DS-3; master plan §1.3, the :315 card): the same auth logic (AuthPage.signIn.test.tsx
// pins it) in paper and ink — one <main> with a heading, every field named by its label, a keyboard-reachable
// "Remember me", calm status callouts instead of a shaking red banner, legal links that are real links, and no
// comic chrome (Bangers, black borders, comic shadows, brand hues) anywhere on the card.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DENSITY, STATUS_SURFACE } from './chat/studioDesign';

const auth = vi.hoisted(() => ({ signInWithPassword: vi.fn(), signOut: vi.fn() }));
vi.mock('../services/supabase', () => ({
  supabase: { auth, rpc: vi.fn() },
  getAuthPersistMode: () => 'local',
  setAuthPersistMode: vi.fn(),
  getAuthRedirectUrl: () => 'https://dreamstreamstudio.ai/auth/callback'
}));
vi.mock('../services/googleSignIn', () => ({ googleSignInAvailable: vi.fn(async () => false), startGoogleSignIn: vi.fn(), pendingGoogleSignIn: () => null, completeGoogleSignIn: vi.fn(), cancelGoogleSignIn: vi.fn() }));
vi.mock('./Turnstile', () => ({ Turnstile: () => null, resetTurnstile: vi.fn() }));
vi.mock('../services/clientConfig', () => ({ turnstileEnabled: () => false, buildApiUrl: (p: string) => p }));

import { AuthPage, INVITE_CODE, INVITE_CODE_TEXT } from './AuthPage';
import { googleSignInAvailable, startGoogleSignIn } from '../services/googleSignIn';

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const LEGACY = /border-black|shadow-comic|font-comic|(?<![\w-])font-display|brand-(?:yellow|blue|red|black)|text-white|animate-shake|#[0-9a-f]{6}\b/i;

beforeEach(() => auth.signInWithPassword.mockReset());
afterEach(cleanup);

describe('AuthPage on Atlas', () => {
  it('is one main landmark with a heading, its fields named by their labels, and no comic chrome', () => {
    const { container } = render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
    const main = screen.getByRole('main');
    expect(within(main).getByRole('heading', { level: 1, name: 'Welcome back' })).toBeInTheDocument();
    // The label says "Email or username"; the box repeats nothing (the same words twice were read twice), and the long
    // "user@example.com or username" that was cut to "user@example.com or userna" in the 320 px field is gone.
    expect(screen.getByLabelText(/Email or username/)).not.toHaveAttribute('placeholder');
    expect(screen.getByLabelText(/^Password/)).toHaveAttribute('type', 'password');
    expect(container.innerHTML).not.toMatch(LEGACY);
    // The two choices are one radio group (the DS Segmented), not two loose buttons.
    expect(screen.getByRole('radiogroup', { name: 'Sign in or join' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Sign in' })).toHaveAttribute('aria-checked', 'true');
  });

  it('“Remember me” is a real, reachable checkbox and the password toggle says what it does', () => {
    render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
    const remember = screen.getByRole('checkbox', { name: 'Remember me' });
    expect(remember).toBeChecked();
    expect(remember.className.split(/\s+/)).not.toContain('hidden');
    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText(/^Password/)).toHaveAttribute('type', 'text');
  });

  it('a failed sign-in reads as a calm alert on the error surface, never a shaking red banner', async () => {
    render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/Email or username/), { target: { value: 'ada@example.com' } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'wrong' } });
    auth.signInWithPassword.mockResolvedValueOnce({ data: {}, error: { message: 'Invalid login credentials' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enter Studio' }));
    await settle();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Invalid credentials. If this account is new, verify your email first.');
    for (const cls of STATUS_SURFACE.error.split(' ')) expect(alert.className.split(/\s+/)).toContain(cls);
    expect(alert.className).not.toMatch(/animate-|red-\d/);
  });

  it('never offers Google inside the DreamStream app (Google refuses embedded web views); email and password stay', async () => {
    vi.mocked(googleSignInAvailable).mockClear();
    vi.mocked(googleSignInAvailable).mockResolvedValue(true);
    (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage: vi.fn() } } };
    try {
      render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
      await settle();
      expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull();
      expect(googleSignInAvailable).not.toHaveBeenCalled();
      expect(screen.getByLabelText(/Email or username/)).toBeInTheDocument();
      expect(screen.getByLabelText(/^Password/)).toBeInTheDocument();
      cleanup();
      // Outside the app (no `dsBridge` handler) nothing changes: available Google shows.
      delete (window as unknown as { webkit?: unknown }).webkit;
      render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
      expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();
    } finally {
      delete (window as unknown as { webkit?: unknown }).webkit;
      vi.mocked(googleSignInAvailable).mockResolvedValue(false);
    }
  });

  it('exposes Google only when available and retains the requested voice workspace', async () => {
    vi.mocked(googleSignInAvailable).mockResolvedValueOnce(true);
    render(<AuthPage initialMode="signup" returnToWorkspace="voice" onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }));
    await settle();
    expect(startGoogleSignIn).toHaveBeenCalledWith('voice', undefined);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    cleanup();
    render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
    await settle();
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Enter Studio' })).toBeEnabled();
  });

  it('an invite opens sign-up: the invite is shown, and the legal words are links to the pages', () => {
    const onOpenTerms = vi.fn();
    const onOpenPrivacy = vi.fn();
    const { container } = render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={onOpenPrivacy} onOpenTerms={onOpenTerms} pendingInviteCode="DS-ABCD-EFGH" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Create your account' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/check your invite code DS-ABCD-EFGH/);
    // The code is one monospace block that moves to the next line whole: never "DS-" on one line and "ABCD-EFGH" on the
    // next. Only a code longer than a whole line may wrap inside it, so the card never grows past a phone's width.
    const code = container.querySelector('[data-slot="invite-code"]')!;
    expect(code.className).toBe(INVITE_CODE);
    for (const c of ['inline-block', 'max-w-full', '[overflow-wrap:anywhere]']) expect(code.classList.contains(c), c).toBe(true);
    // The full stop travels with the code (a line may break after an inline block, even before punctuation); only the
    // code is monospace.
    expect(code.textContent).toBe('DS-ABCD-EFGH.');
    const mono = code.firstElementChild!;
    expect(mono.textContent).toBe('DS-ABCD-EFGH');
    expect(mono.className).toBe(INVITE_CODE_TEXT);
    expect(INVITE_CODE_TEXT).toContain('font-mono');
    expect(code.nextSibling).toBeNull();
    const terms = screen.getByRole('link', { name: 'Terms and Conditions' });
    expect(terms).toHaveAttribute('href', '/?view=terms');
    fireEvent.click(terms);
    expect(onOpenTerms).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('link', { name: 'Privacy Policy' }));
    expect(onOpenPrivacy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('checkbox', { name: /I accept the Terms and Conditions/ })).not.toBeChecked();
    expect(container.innerHTML).not.toMatch(LEGACY);
  });

  it('the sign-in link has one name, and every submit label is in sentence case (“Enter Studio” stays)', () => {
    render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Email me a sign-in link' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send the link' })).toHaveAttribute('type', 'submit');
    fireEvent.click(screen.getByRole('button', { name: 'Back to password sign-in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    expect(screen.getByRole('button', { name: 'Send reset link' })).toHaveAttribute('type', 'submit');
    cleanup();
    render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} pendingInviteCode="DS-ABCD-EFGH" />);
    expect(screen.getByRole('button', { name: 'Create account' })).toHaveAttribute('type', 'submit');
    expect(document.body.textContent).not.toMatch(/magic link/i);
    expect(document.body.textContent).not.toMatch(/Send Magic Link|Send Reset Link|Create Account/);
  });

  it('pressing the checked “Sign in” on the reset or sign-in-link step goes back to the password step', () => {
    render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
    for (const step of ['Email me a sign-in link', 'Forgot password?']) {
      fireEvent.click(screen.getByRole('button', { name: step }));
      expect(screen.queryByRole('heading', { level: 1, name: 'Welcome back' })).toBeNull();
      const signIn = screen.getByRole('radio', { name: 'Sign in' });
      expect(signIn).toHaveAttribute('aria-checked', 'true');
      fireEvent.click(signIn);
      expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeInTheDocument();
    }
    // On the password step itself the press changes nothing.
    fireEvent.click(screen.getByRole('radio', { name: 'Sign in' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeInTheDocument();
  });

  it('an unverified email offers “Resend verification email” as a 44 px coarse target', async () => {
    render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/Email or username/), { target: { value: 'ada@example.com' } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'secret-pass' } });
    auth.signInWithPassword.mockResolvedValueOnce({ data: {}, error: { message: 'Email not confirmed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enter Studio' }));
    await settle();
    const resend = screen.getByRole('button', { name: 'Resend verification email' });
    for (const cls of DENSITY.coarse.split(' ')) expect(resend.className.split(/\s+/)).toContain(cls);
  });

  it('offers email signup and lets a returning member switch back without an invitation', () => {
    render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Sign up' }));
    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Sign in' }));
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
  });

  it('reads its mode once, at mount: App keys it per request, so a header "Sign up" on the open page switches the form', () => {
    const h = { onLoginSuccess: vi.fn(), onOpenPrivacy: vi.fn(), onOpenTerms: vi.fn() };
    const { rerender } = render(<AuthPage key="auth-1" initialMode="signin" {...h} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeInTheDocument();
    // The same key keeps the mounted form (the mode prop alone changes nothing): why App bumps the key.
    rerender(<AuthPage key="auth-1" initialMode="signup" {...h} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeInTheDocument();
    rerender(<AuthPage key="auth-2" initialMode="signup" {...h} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Create your account' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();
    rerender(<AuthPage key="auth-3" initialMode="signin" {...h} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeInTheDocument();
  });

  it('under the comics header: no second brand above the card, and the page fills the space below the header row', () => {
    const original = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, hostname: 'comics.dreamstreamstudio.ai' } });
    try {
      render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
      expect(screen.queryByTestId('auth-brand')).toBeNull();
      expect(screen.getByRole('main').className.split(/\s+/)).toContain('min-h-[calc(100dvh-var(--header-h))]');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original });
    }
    cleanup();
    render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
    expect(screen.getByTestId('auth-brand')).toHaveTextContent('DreamStream');
    expect(screen.getByTestId('auth-brand').querySelector('svg')).toHaveAttribute('data-mark', 'main');
    expect(screen.getByRole('main').className.split(/\s+/)).toContain('min-h-[100dvh]');
  });

  it('on the comics host, a member of the main site finds their way back to its front page (never the bare "/")', () => {
    const original = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, hostname: 'comics.dreamstreamstudio.ai' } });
    try {
      render(<AuthPage initialMode="signin" onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
      const link = screen.getByRole('link', { name: 'Sign in there' });
      expect(link).toHaveAttribute('href', 'https://dreamstreamstudio.ai/?home=1');
      for (const cls of DENSITY.coarseSquare.split(' ')) expect(link.className.split(/\s+/)).toContain(cls);
      // The line says who it is for, instead of naming studios nobody has explained.
      expect(link.closest('p')).toHaveTextContent('Have a DreamStream account on the main site? Sign in there');
      expect(screen.getByRole('main')).not.toHaveTextContent(/other DreamStream studios/i);
      cleanup();
      // Registering interest is about Comic Studio alone: no line about the main site under that card.
      render(<AuthPage initialMode="signup" onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
      expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Sign in there' })).toBeNull();
      expect(screen.getByRole('main')).not.toHaveTextContent(/other DreamStream studios/i);
      cleanup();
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original });
    }
    // On the main site itself the card is already there: no such link.
    render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} />);
    expect(screen.queryByRole('link', { name: 'Sign in there' })).toBeNull();
  });
});
