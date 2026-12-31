// Settings copy in member words (docs/features/cost-optimization.md § Settings speak plainly): the Generation Cost card
// says what Free-only does without model names, token billing or key prefixes; the server setup hint is for admins.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ comicsHost: false, admin: false }));

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: '11111111-2222-3333-4444-555555555555', email: 'reader.one@dreamstream.test' },
    signOut: vi.fn(),
    signOutAll: vi.fn(),
    signOutOthers: vi.fn(),
    resendVerificationEmail: vi.fn(),
    changePassword: vi.fn()
  })
}));
vi.mock('../services/supabase', () => ({
  supabase: { storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }) }) } }
}));
vi.mock('../services/db', () => ({
  getPrivateProfile: vi.fn(async () => ({ id: 'u', dob: '1990-01-01', phone_number: '', first_name: 'Reader', last_name: 'One' })),
  getUserProfile: vi.fn(async () => ({ id: 'u', username: 'reader_one', avatar_url: '' })),
  saveImage: vi.fn(),
  saveAvatarImage: vi.fn(),
  savePublicContactMessage: vi.fn(),
  syncMarketingConsentLegacy: vi.fn(),
  updateUserProfile: vi.fn(),
  upsertPrivateProfile: vi.fn()
}));
vi.mock('../services/billing', () => ({
  getAdminAccess: vi.fn(async () => ({ isAdmin: h.admin, isModerator: false })),
  getBillingSummary: vi.fn(async () => {
    throw new Error('offline');
  })
}));
vi.mock('../services/deviceSessions', () => ({ listDevices: vi.fn(async () => []), removeDevice: vi.fn(), currentDeviceId: () => 'device-1' }));
vi.mock('../services/studioAccessApi', () => ({ fetchAccountAccess: vi.fn(async () => null) }));
vi.mock('../services/invites', () => ({ getReferral: vi.fn(async () => null), sendReferral: vi.fn() }));
vi.mock('../services/productHost', async (orig) => ({ ...(await orig<object>()), isComicsHost: () => h.comicsHost }));
vi.mock('./admin/AdminConsole', () => ({ AdminConsole: () => null }));
vi.mock('./ApiConfiguration', () => ({ ApiConfiguration: () => null }));
vi.mock('./account/StudiosAccess', () => ({ StudiosAccess: () => null }));
vi.mock('./account/GithubAccountCard', () => ({ GithubAccountCard: () => null }));
vi.mock('./RedeemInvite', () => ({ RedeemInvite: () => null }));

const { AccountSettings } = await import('./AccountSettings');
const { forgetAdminAccess } = await import('../services/adminAccess');


beforeEach(() => {
  forgetAdminAccess();
  h.comicsHost = false;
  h.admin = false;
  window.history.replaceState({}, '', '/');
  window.sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => vi.clearAllMocks());

const costCard = async () => {
  render(<AccountSettings onClose={() => undefined} initialTab="preferences" />);
  const heading = await screen.findByRole('heading', { level: 3, name: 'Generation Cost' });
  return heading.closest('div') as HTMLElement;
};

describe('Settings › Preferences: Generation Cost speaks plainly', () => {
  it('a member reads what Free-only does, with no env-var, key prefix or billing jargon', async () => {
    const card = await costCard();
    expect(card).toHaveTextContent('When Free-only is on, a step never quietly switches to a paid model.');
    expect(card).toHaveTextContent('On by default. Turn it off to let a paid model take over when no free one can.');
    expect(card.textContent).not.toMatch(/nvapi|:free|NVIDIA|per token|Nano Banana|_API_KEY|NOT considered/);
  });

  it('an admin also reads the server setup behind the free tiers', async () => {
    h.admin = true;
    const card = await costCard();
    await waitFor(() => expect(card).toHaveTextContent('Admin: text uses :free models; images use NVIDIA’s free image tier when an nvapi- key is configured.'));
  });
});
