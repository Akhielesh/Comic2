// Settings inside an iOS app that owns the account (bridge v2 `embedded` + `nav.account`; docs/features/ios-app-bridge.md
// § 7): Profile, Security (Delete my account is on Profile) and Sign out give way to one Account row that opens the
// app's own Account sheet; if the app cannot, Profile opens here and everything comes back. A v1 app and the browser
// keep every account control. Any app: no Tester access, the person's own keys last, "in this app". Everywhere: Legal
// opens the two real pages. Synthetic data only.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const h = vi.hoisted(() => ({
  user: { id: '11111111-2222-3333-4444-555555555555', email: 'reader.one@dreamstream.test' } as { id: string; email: string } | null,
  getReferral: vi.fn(),
  changePassword: vi.fn(async (_value: string) => ({ success: true, message: 'Password updated successfully.' })),
  avatarUrl: '',
  comicsHost: false,
  adminAccess: vi.fn(async () => ({ isAdmin: false, isModerator: false })),
  saveAvatarImage: vi.fn(async () => 'avatars/new.png')
}));

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: h.user,
    signOut: vi.fn(),
    signOutAll: vi.fn(),
    signOutOthers: vi.fn(),
    resendVerificationEmail: vi.fn(),
    changePassword: h.changePassword
  })
}));
vi.mock('../services/supabase', () => ({
  supabase: { storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }) }) } }
}));
vi.mock('../services/db', () => ({
  getPrivateProfile: vi.fn(async () => ({ id: 'u', dob: '1990-01-01', phone_number: '', first_name: 'Reader', last_name: 'One' })),
  getUserProfile: vi.fn(async () => ({ id: 'u', username: 'reader_one', avatar_url: h.avatarUrl })),
  saveImage: vi.fn(),
  saveAvatarImage: h.saveAvatarImage,
  savePublicContactMessage: vi.fn(),
  syncMarketingConsentLegacy: vi.fn(),
  updateUserProfile: vi.fn(),
  upsertPrivateProfile: vi.fn()
}));
vi.mock('../services/billing', () => ({
  getAdminAccess: h.adminAccess,
  getBillingSummary: vi.fn(async () => {
    throw new Error('offline');
  })
}));
vi.mock('../services/deviceSessions', () => ({
  listDevices: vi.fn(async () => []),
  removeDevice: vi.fn(),
  currentDeviceId: () => 'device-1'
}));
vi.mock('../services/studioAccessApi', () => ({ fetchAccountAccess: vi.fn(async () => null) }));
vi.mock('../services/memberReferrals', () => ({ getMemberReferral: h.getReferral }));
vi.mock('./admin/AdminConsole', () => ({ AdminConsole: () => null }));
vi.mock('../services/productHost', async (orig) => ({ ...(await orig<object>()), isComicsHost: () => h.comicsHost }));
vi.mock('./ApiConfiguration', () => ({ ApiConfiguration: () => 'Your own keys' }));
vi.mock('./account/StudiosAccess', () => ({ StudiosAccess: () => null }));
vi.mock('./account/GithubAccountCard', () => ({ GithubAccountCard: () => null }));
vi.mock('./RedeemInvite', () => ({ RedeemInvite: () => 'Tester access' }));
// The server can delete accounts, so Delete my account shows wherever Profile is allowed to hold it.
vi.mock('../services/accountDeletion', () => ({ fetchDeletionStatus: vi.fn(async () => ({ available: true, status: 'active' })) }));

const { AccountSettings } = await import('./AccountSettings');


const { resetAppBridgeForTests, startAppBridge } = await import('../services/appBridge');

type Message = { id: string; type: string };
const sent: Message[] = [];
const installApp = (version: number, context: Record<string, unknown>, account: string = 'success') => {
  sent.length = 0;
  const postMessage = (m: Message) => {
    sent.push(m);
    if (m.type === 'bridge.hello') return Promise.resolve({ v: 1, id: m.id, status: 'success', version, actions: ['app.context', 'nav.account'] });
    if (m.type === 'app.context') return Promise.resolve({ v: 1, id: m.id, status: 'success', surface: 'studio', ...context });
    return Promise.resolve({ v: 1, id: m.id, status: m.type === 'nav.account' ? account : 'success' });
  };
  (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
};
const navNames = () =>
  within(screen.getByRole('navigation', { name: 'Settings sections' }))
    .getAllByRole('button')
    .map((b) => b.textContent?.trim());

beforeEach(() => {
  h.user = { id: '11111111-2222-3333-4444-555555555555', email: 'reader.one@dreamstream.test' };
  h.getReferral.mockResolvedValue({ url: 'https://dreamstream.test/join/r-abc', verifiedSignups: 0 });
  h.adminAccess.mockResolvedValue({ isAdmin: false, isModerator: false });
  h.comicsHost = false;
  window.history.replaceState({}, '', '/');
  window.sessionStorage.clear();
  resetAppBridgeForTests();
});
afterEach(() => {
  delete (window as unknown as { webkit?: unknown }).webkit;
  resetAppBridgeForTests();
  vi.clearAllMocks();
});

const open = async (tab: 'profile' | 'settings' | 'preferences' | 'legal' = 'profile', onNavigate?: (view: string) => void) => {
  render(<AccountSettings onClose={() => undefined} initialTab={tab} onNavigate={onNavigate} />);
  await waitFor(() => expect(screen.getByRole('heading', { level: 2 })).toBeInTheDocument());
};

describe('Settings in an app that owns the account', () => {
  it('shows Account in place of Profile, Security and Sign out, and opens on Preferences', async () => {
    installApp(2, { embedded: true });
    await act(async () => {
      await startAppBridge();
    });
    await open('profile');
    expect(screen.getByRole('heading', { level: 2, name: 'Preferences' })).toBeInTheDocument();
    const names = navNames();
    expect(names).toContain('Account');
    for (const gone of ['Profile', 'Security', 'Sign Out']) expect(names, gone).not.toContain(gone);
    // Delete my account lives on Profile, which is not on screen.
    expect(screen.queryByText(/Delete my account/i)).toBeNull();
  });

  it('Account opens the app’s Account sheet (nav.account {}) and the studio stays where it was', async () => {
    installApp(2, { embedded: true });
    await act(async () => {
      await startAppBridge();
    });
    await open('settings');
    await act(async () => {
      fireEvent.click(within(screen.getByRole('navigation', { name: 'Settings sections' })).getByRole('button', { name: 'Account' }));
    });
    expect(sent.filter((m) => m.type === 'nav.account')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 2, name: 'API & Models' })).toBeInTheDocument();
  });

  it('if the app cannot, Profile opens here and every account control comes back', async () => {
    installApp(2, { embedded: true }, 'unavailable');
    await act(async () => {
      await startAppBridge();
    });
    await open('settings');
    await act(async () => {
      fireEvent.click(within(screen.getByRole('navigation', { name: 'Settings sections' })).getByRole('button', { name: 'Account' }));
    });
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Profile' })).toBeInTheDocument());
    const names = navNames();
    for (const back of ['Profile', 'Security', 'Sign Out']) expect(names, back).toContain(back);
    expect(names).not.toContain('Account');
  });

  it('adding a date of birth (App opens Profile for it): Profile shows, with its reason, but never Delete or Sign out', async () => {
    installApp(2, { embedded: true });
    await act(async () => {
      await startAppBridge();
    });
    render(<AccountSettings onClose={() => undefined} initialTab="profile" requireDobCompletion />);
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Profile' })).toBeInTheDocument());
    expect(screen.getByText(/Please add your date of birth/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Date of Birth/)).toBeInTheDocument();
    const names = navNames();
    for (const kept of ['Account', 'Profile', 'Preferences']) expect(names, kept).toContain(kept);
    for (const gone of ['Security', 'Sign Out']) expect(names, gone).not.toContain(gone);
    // Give the deletion check its turn: Delete my account still lives in the app's sheet.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.queryByText(/Delete my account/i)).toBeNull();
  });

  it('once the date is saved (the requirement goes), Profile stays for the rest of the visit', async () => {
    installApp(2, { embedded: true });
    await act(async () => {
      await startAppBridge();
    });
    const view = render(<AccountSettings onClose={() => undefined} initialTab="profile" requireDobCompletion />);
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Profile' })).toBeInTheDocument());
    view.rerender(<AccountSettings onClose={() => undefined} initialTab="profile" requireDobCompletion={false} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Profile' })).toBeInTheDocument();
  });

  it('a password recovery link opens Security with its new password form; Sign out stays in the app', async () => {
    installApp(2, { embedded: true });
    await act(async () => {
      await startAppBridge();
    });
    const handled = vi.fn();
    render(<AccountSettings onClose={() => undefined} initialTab="security" openPasswordReset onPasswordResetHandled={handled} />);
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Security' })).toBeInTheDocument());
    expect(handled).toHaveBeenCalled();
    expect(screen.getByText(/Recovery link verified/)).toBeInTheDocument();
    expect(screen.getByLabelText('New Password')).toBeInTheDocument();
    // Signing this device out lives in the app's sheet; signing the others out stays.
    expect(screen.queryByRole('button', { name: /Sign Out Everywhere/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Sign Out Other Devices/ })).toBeInTheDocument();
    const names = navNames();
    for (const kept of ['Account', 'Security']) expect(names, kept).toContain(kept);
    for (const gone of ['Profile', 'Sign Out']) expect(names, gone).not.toContain(gone);
  });

  it('a v1 app, a v2 app that is not embedded, and the browser keep every account control', async () => {
    for (const setup of [() => installApp(1, { embedded: true }), () => installApp(2, { embedded: false }), () => undefined]) {
      resetAppBridgeForTests();
      delete (window as unknown as { webkit?: unknown }).webkit;
      setup();
      await act(async () => {
        await startAppBridge();
      });
      const view = render(<AccountSettings onClose={() => undefined} initialTab="profile" />);
      await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Profile' })).toBeInTheDocument());
      const names = navNames();
      for (const kept of ['Profile', 'Security', 'Sign Out']) expect(names, kept).toContain(kept);
      expect(names).not.toContain('Account');
      expect(await screen.findByText('Delete my account')).toBeInTheDocument();
      view.unmount();
    }
    expect(sent.filter((m) => m.type === 'nav.account')).toHaveLength(0);
  });
});

describe('Settings inside any app, and in the browser', () => {
  it('has no Tester access in the app, and the person’s own keys are the last section', async () => {
    for (const setup of [() => installApp(1, {}), () => installApp(2, { embedded: true })]) {
      resetAppBridgeForTests();
      setup();
      await act(async () => {
        await startAppBridge();
      });
      const view = render(<AccountSettings onClose={() => undefined} initialTab="settings" />);
      await screen.findByText('Your own keys');
      expect(screen.queryByText(/Tester access/)).toBeNull();
      expect(navNames().filter((name) => name !== 'Sign Out').slice(-3)).toEqual(['Contact', 'Legal', 'API & Models']);
      view.unmount();
    }
  });

  it('is unchanged in the browser: Tester access first, API & Models before Contact', async () => {
    await open('settings');
    expect(await screen.findByText(/Tester access/)).toHaveTextContent('Tester accessYour own keys');
    expect(navNames()).toEqual(['Profile', 'Security', 'Preferences', 'API & Models', 'Contact', 'Legal', 'Sign Out']);
  });

  it('says where the look and the alerts are kept: this app, or this browser', async () => {
    h.comicsHost = true;
    for (const place of ['app', 'browser'] as const) {
      if (place === 'app') installApp(2, { embedded: true });
      else delete (window as unknown as { webkit?: unknown }).webkit;
      const view = render(<AccountSettings onClose={() => undefined} initialTab="preferences" />);
      expect(await screen.findByText(`Light, Dark, Paper or System (follows your device), for Comic Studio in this ${place}.`)).toBeInTheDocument();
      expect(screen.getByText(`Saved in this ${place}.`)).toBeInTheDocument();
      // With nothing chosen the app's studio follows the device, and the control says so.
      expect(screen.getByRole('radio', { name: place === 'app' ? 'System' : 'Light' })).toHaveAttribute('aria-checked', 'true');
      view.unmount();
    }
  });
});

describe('Legal', () => {
  it('is two rows that open the real pages; no text of its own', async () => {
    const onNavigate = vi.fn();
    await open('legal', onNavigate);
    const rows = screen.getAllByRole('link');
    expect(rows.map((row) => [row.textContent, row.getAttribute('href')])).toEqual([
      ['Privacy Policy', '/?view=privacy'],
      ['Terms of Service', '/?view=terms']
    ]);
    expect(document.body).not.toHaveTextContent(/Feb 11, 2026|Last Updated|Effective Date/i);
    for (const row of rows) fireEvent.click(row);
    expect(onNavigate.mock.calls).toEqual([['privacy'], ['terms']]);
    // A click for a new tab is the browser's own.
    onNavigate.mockClear();
    const own = (e: Event) => e.preventDefault();
    window.addEventListener('click', own);
    fireEvent.click(rows[0], { metaKey: true });
    window.removeEventListener('click', own);
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
