// @vitest-environment jsdom
// Continue with Apple on the sign-in card (docs/features/sign-in-with-apple.md): hidden until the backend says the
// owner configured it, Apple's white-with-outline (light) or white (dark) button above Google's, the same verification
// challenge, the profile step for a new account (Apple's first-time name, the Hide My Email words) and the
// existing-account way out. Apple's button and flow load on demand (components/AppleSignInKit.ts): only once the
// backend says Apple is configured, or when Apple's return is in the address.
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ signInWithPassword: vi.fn(), signOut: vi.fn() }));
const apple = vi.hoisted(() => ({ start: vi.fn(), pending: vi.fn(), complete: vi.fn(), cancel: vi.fn(), captcha: { on: false } }));
vi.mock('../services/supabase', () => ({
  supabase: { auth, rpc: vi.fn() },
  getAuthPersistMode: () => 'local',
  setAuthPersistMode: vi.fn(),
  getAuthRedirectUrl: () => 'https://dreamstreamstudio.ai/auth/callback'
}));
vi.mock('../services/googleSignIn', () => ({ googleSignInAvailable: vi.fn(async () => false), startGoogleSignIn: vi.fn(), pendingGoogleSignIn: () => null, completeGoogleSignIn: vi.fn(), cancelGoogleSignIn: vi.fn() }));
vi.mock('../services/appleSignIn', () => ({ appleSignInAvailable: vi.fn(), startAppleSignIn: apple.start, pendingAppleSignIn: apple.pending, completeAppleSignIn: apple.complete, cancelAppleSignIn: apple.cancel }));
vi.mock('./Turnstile', () => ({ Turnstile: () => null, resetTurnstile: vi.fn() }));
vi.mock('../services/clientConfig', () => ({ turnstileEnabled: () => apple.captcha.on, buildApiUrl: (p: string) => p }));

import { AuthPage } from './AuthPage';
import { googleSignInAvailable } from '../services/googleSignIn';
import { APPLE_BUTTON_DARK } from './AppleSignInButton';
import { BUTTON_VARIANT } from './ds/Button';

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const available = async () => true;
/** The address Apple's form_post return lands on (the backend's 303 to `/?view=auth#apple_finish=<grant>`). */
const returningFromApple = () => window.history.replaceState({}, '', '/?view=auth#apple_finish=' + 'g'.repeat(43));
const page = (props: Partial<React.ComponentProps<typeof AuthPage>> = {}) =>
  render(<AuthPage onLoginSuccess={vi.fn()} onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} {...props} />);

beforeEach(() => {
  vi.clearAllMocks();
  apple.pending.mockReturnValue(null);
  apple.captcha.on = false;
  sessionStorage.clear();
  window.history.replaceState({}, '', '/?view=auth');
});
afterEach(cleanup);

describe('Continue with Apple', () => {
  it('is absent until the app passes the check and the backend says Apple is configured', async () => {
    page();
    await settle();
    expect(screen.queryByRole('button', { name: 'Continue with Apple' })).toBeNull();
    cleanup();
    page({ checkAppleAvailability: async () => false });
    await settle();
    expect(screen.queryByRole('button', { name: 'Continue with Apple' })).toBeNull();
    expect(screen.queryByText('Or continue with email')).toBeNull();
    // Nothing of Apple's flow was loaded or asked: no return is in the address and the tab kept no attempt.
    expect(apple.pending).not.toHaveBeenCalled();
    expect(apple.complete).not.toHaveBeenCalled();
  });

  it("sits above Google, outlined like it in light and white in dark, and starts with the requested workspace", async () => {
    vi.mocked(googleSignInAvailable).mockResolvedValueOnce(true);
    page({ initialMode: 'signup', returnToWorkspace: 'voice', checkAppleAvailability: available });
    const button = await screen.findByRole('button', { name: 'Continue with Apple' });
    const google = screen.getByRole('button', { name: 'Continue with Google' });
    expect(button.compareDocumentPosition(google) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const classes = button.className.split(/\s+/);
    // Light: Apple's "white with outline", Google's outline look, so the form's submit stays the card's one primary.
    for (const cls of BUTTON_VARIANT.outline.split(' ')) expect(classes).toContain(cls);
    expect(google.className.split(/\s+/)).toEqual(expect.arrayContaining(BUTTON_VARIANT.outline.split(' ')));
    expect(classes.filter(cls => !cls.startsWith('dark:') && /--ds-(?:ink|accent)/.test(cls) && cls.startsWith('bg-'))).toEqual([]);
    // Dark: Apple's "white", the only style Apple allows on a dark background.
    for (const cls of APPLE_BUTTON_DARK.split(' ')) expect(classes).toContain(cls);
    expect(button.className).not.toContain('--ds-on-accent');
    expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Or continue with email')).toBeInTheDocument();
    fireEvent.click(button);
    await settle();
    expect(apple.start).toHaveBeenCalledWith('voice', undefined);
    expect(screen.getByRole('status')).toHaveTextContent('Connecting to Apple…');
    expect(google).toBeDisabled();
  });

  it('asks for the verification challenge first, exactly as Google does', async () => {
    apple.captcha.on = true;
    page({ checkAppleAvailability: available });
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Apple' }));
    await settle();
    expect(apple.start).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Please complete the verification challenge.');
  });

  it("finishes a new account with Apple's first-time name and says the address is Apple's private relay", async () => {
    apple.pending.mockReturnValue('ready');
    apple.complete.mockResolvedValueOnce({ needsProfile: true, firstName: 'Ada', lastName: 'Lovelace', email: 'x1y2@privaterelay.appleid.com', privateEmail: true });
    returningFromApple();
    page({ checkAppleAvailability: available });
    expect(await screen.findByRole('heading', { level: 1, name: 'Finish your Apple signup' })).toBeInTheDocument();
    // The profile step's form loads as the sign-in gets under way (AuthPage `loadProfileStep`), so it may follow the heading.
    expect(await screen.findByText(/Apple is hiding your email\. We will write to you through Apple's private address, x1y2@privaterelay\.appleid\.com\./)).toBeInTheDocument();
    expect(screen.getByLabelText(/^First name/)).toHaveValue('Ada');
    expect(screen.getByLabelText(/^Last name/)).toHaveValue('Lovelace');
    expect(screen.queryByRole('radiogroup', { name: 'Sign in or join' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Continue with Apple' })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Username/), { target: { value: 'ada_l' } });
    fireEvent.change(screen.getByLabelText(/^Date of birth/), { target: { value: '2000-03-14' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /I accept the Terms/ }));
    apple.complete.mockResolvedValueOnce({ needsProfile: false, destination: null });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await settle();
    expect(apple.complete).toHaveBeenLastCalledWith({ firstName: 'Ada', lastName: 'Lovelace', username: 'ada_l', dob: '2000-03-14', acceptedTerms: true });
  });

  it('names a verified, shared address plainly and lets the person go back to the other ways in', async () => {
    apple.pending.mockReturnValue('ready');
    apple.complete.mockResolvedValueOnce({ needsProfile: true, firstName: '', lastName: '', email: 'ada@icloud.com', privateEmail: false });
    // A reload on the profile step: the address no longer holds Apple's return, the tab kept its attempt.
    sessionStorage.setItem('ds.appleSignIn.attempt', '{}');
    page({ checkAppleAvailability: available });
    expect(await screen.findByText('Apple verified ada@icloud.com. Complete your profile to open the studio.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use another sign-in method' }));
    expect(apple.cancel).toHaveBeenCalledOnce();
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeInTheDocument();
  });

  it('offers the existing account when the address already has one, and says a cancel calmly', async () => {
    apple.pending.mockReturnValue('ready');
    apple.complete.mockRejectedValueOnce(Object.assign(new Error('This email already has an account. Use your existing sign-in method.'), { code: 'email-conflict' }));
    returningFromApple();
    page({ checkAppleAvailability: available });
    expect(await screen.findByRole('alert')).toHaveTextContent('This email already has an account.');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with my existing account' }));
    expect(screen.queryByRole('button', { name: 'Sign in with my existing account' })).toBeNull();
    cleanup();
    apple.pending.mockReturnValue('error');
    window.history.replaceState({}, '', '/?view=auth#apple_error=cancelled');
    page({ checkAppleAvailability: available });
    expect(await screen.findByRole('alert')).toHaveTextContent('Apple sign-in was cancelled or expired. Try again or use email.');
  });
});
