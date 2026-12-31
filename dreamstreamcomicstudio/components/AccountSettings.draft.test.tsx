// Settings › Profile keeps what was typed and not saved for the visit (account/profileDraft.ts): leaving Settings and
// coming back finds it, a save, a discard, a sign-out and an account switch clear it, and it is never stored. The way
// through App (the studio menu, Back, a real sign-out) is App.profileDraft.test.tsx.
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

type Row = { username: string; avatar_url: string; first_name: string; last_name: string; phone_number: string; dob: string };
const h = vi.hoisted(() => ({
  user: { id: 'ada', email: 'ada@dreamstream.test' },
  rows: {} as Record<string, Row>,
  /** The account's one name, when it differs from first + last. */
  accountName: null as string | null,
  updateUserProfile: vi.fn(),
  updateAccountName: vi.fn(),
  saveAvatarImage: vi.fn()
}));

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: h.user, signOut: vi.fn(), signOutAll: vi.fn(), signOutOthers: vi.fn(), resendVerificationEmail: vi.fn(), changePassword: vi.fn() })
}));
vi.mock('../services/supabase', () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }) },
    storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn.example.invalid/${p}` } }) }) }
  }
}));
vi.mock('../services/db', () => ({
  getUserProfile: vi.fn(async (id: string) => ({ id, ...h.rows[id] })),
  getPrivateProfile: vi.fn(async (id: string) => ({ id, ...h.rows[id] })),
  updateUserProfile: h.updateUserProfile,
  upsertPrivateProfile: vi.fn(async (id: string, fields: Partial<Row>) => void Object.assign(h.rows[id], { phone_number: fields.phone_number ?? '', dob: fields.dob ?? '' })),
  saveAvatarImage: h.saveAvatarImage,
  savePublicContactMessage: vi.fn(),
  syncMarketingConsentLegacy: vi.fn()
}));
vi.mock('../services/accountName', async (orig) => ({ ...(await orig<object>()), updateAccountName: h.updateAccountName }));
vi.mock('../services/billing', () => ({
  getAdminAccess: vi.fn(async () => ({ isAdmin: false, isModerator: false })),
  getBillingSummary: vi.fn(async () => {
    throw new Error('offline');
  })
}));
vi.mock('../services/deviceSessions', () => ({ listDevices: vi.fn(async () => []), removeDevice: vi.fn(), currentDeviceId: () => 'device-1' }));
vi.mock('../services/studioAccessApi', () => ({ fetchAccountAccess: vi.fn(async () => (h.accountName ? { account: { name: h.accountName } } : null)) }));
vi.mock('./InviteFriends', () => ({ InviteFriends: () => null }));
vi.mock('./account/StudiosAccess', () => ({ StudiosAccess: () => null }));
vi.mock('./account/DeleteAccount', () => ({ DeleteAccountRow: () => null }));
vi.mock('./ApiConfiguration', () => ({ ApiConfiguration: () => null }));
vi.mock('./RedeemInvite', () => ({ RedeemInvite: () => null }));

const { AccountSettings } = await import('./AccountSettings');
const { forgetOtherIdentities, identityKey } = await import('../services/sessionIdentity');

const field = (label: 'Username *' | 'Name *' | 'Phone Number' | 'Date of Birth') => screen.getByLabelText(label);
const type = (label: Parameters<typeof field>[0], value: string) => fireEvent.change(field(label), { target: { value } });
const unsavedNote = () => screen.queryByText(/^Not saved yet\./);
const discard = () => screen.queryByRole('button', { name: 'Discard changes' });

/** Open Settings › Profile as this account, as App does (keyed by account), once its values have been read. */
const open = async (id = 'ada') => {
  h.user = { id, email: `${id}@dreamstream.test` };
  const view = render(<AccountSettings key={id} onClose={() => undefined} initialTab="profile" />);
  await screen.findByLabelText('Username *');
  await act(async () => undefined); // the account's one name
  return { leave: view.unmount };
};

/** What App does when the account settles: a sign-out ('guest') or another account. */
const accountIsNow = (id: string | null) => act(() => forgetOtherIdentities(identityKey(id)));
const save = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/ }));
  });
};
const pickPhoto = () => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [new File(['x'], 'me.png', { type: 'image/png' })], configurable: true });
  fireEvent.change(input);
};

/** Choose a photo whose upload is still under way; the result lets it finish. */
const startUpload = async () => {
  let finish: (path: string) => void = () => undefined;
  h.saveAvatarImage.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  pickPhoto();
  await waitFor(() => expect(h.saveAvatarImage).toHaveBeenCalled());
  return () => act(async () => finish('avatars/late.png'));
};
const latePhoto = () => document.querySelector('img[src="https://cdn.example.invalid/avatars/late.png"]');

beforeEach(() => {
  h.rows = {
    ada: { username: 'ada_saved', avatar_url: '', first_name: 'Ada', last_name: 'Saved', phone_number: '111', dob: '1990-01-01' },
    bea: { username: 'bea_saved', avatar_url: '', first_name: 'Bea', last_name: 'Saved', phone_number: '222', dob: '1980-02-02' }
  };
  h.accountName = null;
  h.updateUserProfile.mockReset().mockImplementation(async (id: string, fields: Partial<Row>) => void Object.assign(h.rows[id], fields));
  h.updateAccountName.mockReset().mockImplementation(async (name: string) => {
    const [first_name, ...rest] = name.split(' ');
    Object.assign(h.rows[h.user.id], { first_name, last_name: rest.join(' ') });
    return { ok: true, name };
  });
  h.saveAvatarImage.mockReset().mockResolvedValue('avatars/new.png');
  window.history.replaceState({}, '', '/');
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe('type, leave, return', () => {
  it('every typed field is still there, and the page says it is not saved', async () => {
    const first = await open();
    expect(unsavedNote()).toBeNull();
    expect(discard()).toBeNull();
    type('Username *', 'ada_typed');
    type('Name *', 'Ada Typed');
    type('Phone Number', '555 0100');
    type('Date of Birth', '1991-03-04');
    expect(unsavedNote()).toBeInTheDocument();
    first.leave();

    await open();
    expect(field('Username *')).toHaveValue('ada_typed');
    expect(field('Name *')).toHaveValue('Ada Typed');
    expect(field('Phone Number')).toHaveValue('555 0100');
    expect(field('Date of Birth')).toHaveValue('1991-03-04');
    expect(unsavedNote()).toBeInTheDocument();
    expect(discard()).toBeEnabled();
  });

  it('is held in memory only: nothing typed reaches browser storage or the address', async () => {
    const view = await open();
    type('Name *', 'Ada Typed');
    type('Phone Number', '555 0100');
    type('Date of Birth', '1991-03-04');
    view.leave();
    window.dispatchEvent(new Event('pagehide'));
    const kept = JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }, window.location.href]);
    for (const typed of ['Ada Typed', '555 0100', '1991-03-04']) expect(kept).not.toContain(typed);
  });

  it('a field nobody changed shows what the account has now, not an old copy', async () => {
    const view = await open();
    type('Name *', 'Ada Typed');
    view.leave();
    h.rows.ada.phone_number = '999';
    await open();
    expect(field('Phone Number')).toHaveValue('999');
    expect(field('Name *')).toHaveValue('Ada Typed');
  });

  it('a field typed back to its saved value is not a change any more', async () => {
    const view = await open();
    type('Name *', 'Ada Typed');
    type('Name *', 'Ada Saved');
    expect(unsavedNote()).toBeNull();
    view.leave();
    h.rows.ada.last_name = 'Elsewhere';
    await open();
    expect(field('Name *')).toHaveValue('Ada Elsewhere');
  });

  it('a typed name that matches first + last survives the account’s own name arriving after it', async () => {
    h.accountName = 'Ada S.';
    const view = await open();
    expect(field('Name *')).toHaveValue('Ada S.');
    type('Name *', 'Ada Saved');
    view.leave();
    await open();
    expect(field('Name *')).toHaveValue('Ada Saved');
    expect(unsavedNote()).toBeInTheDocument();
  });

  it('a photo still uploading when the person left is there, not saved, when they return', async () => {
    const view = await open();
    const finishUpload = await startUpload();
    view.leave();
    await finishUpload();
    await open();
    expect(latePhoto()).not.toBeNull();
    expect(unsavedNote()).toBeInTheDocument();
  });
});

describe('save', () => {
  it('clears the draft: the next visit shows the account’s values', async () => {
    const view = await open();
    type('Name *', '  Ada   Typed ');
    type('Phone Number', ' 555 0100 ');
    await save();
    expect(screen.getByText('Profile updated successfully.')).toBeInTheDocument();
    expect(field('Name *')).toHaveValue('Ada Typed');
    expect(field('Phone Number')).toHaveValue('555 0100');
    expect(unsavedNote()).toBeNull();
    view.leave();
    Object.assign(h.rows.ada, { first_name: 'Ada', last_name: 'Elsewhere', phone_number: '999' });
    await open();
    expect(field('Name *')).toHaveValue('Ada Elsewhere');
    expect(field('Phone Number')).toHaveValue('999');
    expect(unsavedNote()).toBeNull();
  });

  it('one that fails keeps everything, also after leaving', async () => {
    h.updateUserProfile.mockRejectedValue(new Error('Username is taken.'));
    const view = await open();
    type('Username *', 'ada_typed');
    type('Phone Number', '555 0100');
    await save();
    expect(screen.getByText('Username is taken.')).toBeInTheDocument();
    view.leave();
    await open();
    expect(field('Username *')).toHaveValue('ada_typed');
    expect(field('Phone Number')).toHaveValue('555 0100');
  });

  it('one that stores everything but the name keeps only the name', async () => {
    h.updateAccountName.mockResolvedValue({ ok: false, error: 'offline' });
    const view = await open();
    type('Name *', 'Ada Typed');
    type('Phone Number', '555 0100');
    await save();
    expect(unsavedNote()).toBeInTheDocument();
    view.leave();
    h.rows.ada.phone_number = '999';
    await open();
    expect(field('Name *')).toHaveValue('Ada Typed');
    expect(field('Phone Number')).toHaveValue('999');
  });

  it('one that lands after the person left and came back shows the new value as saved', async () => {
    let land: () => void = () => undefined;
    h.updateAccountName.mockReturnValue(new Promise((resolve) => (land = () => resolve({ ok: true, name: 'Ada Typed' }))));
    const view = await open();
    type('Name *', 'Ada Typed');
    await save();
    view.leave();
    await open(); // The account still has the old name when this visit reads it.
    expect(unsavedNote()).toBeInTheDocument();
    await act(async () => land());
    expect(field('Name *')).toHaveValue('Ada Typed');
    expect(unsavedNote()).toBeNull();
  });

  it('words typed while it was on its way stay, not saved', async () => {
    let land: () => void = () => undefined;
    h.updateAccountName.mockReturnValue(new Promise((resolve) => (land = () => resolve({ ok: true, name: 'Ada Typed' }))));
    await open();
    type('Name *', 'Ada Typed');
    await save();
    type('Name *', 'Ada Typed More');
    await act(async () => land());
    expect(field('Name *')).toHaveValue('Ada Typed More');
    expect(unsavedNote()).toBeInTheDocument();
  });
});

describe('discard', () => {
  it('puts the saved values back for good, and keeps the focus in the form', async () => {
    const view = await open();
    type('Name *', 'Ada Typed');
    type('Date of Birth', '1991-03-04');
    fireEvent.click(discard() as HTMLElement);
    expect(field('Name *')).toHaveValue('Ada Saved');
    expect(field('Date of Birth')).toHaveValue('1990-01-01');
    expect(unsavedNote()).toBeNull();
    expect(screen.getByRole('button', { name: /Save Changes/ })).toHaveFocus();
    view.leave();
    await open();
    expect(field('Name *')).toHaveValue('Ada Saved');
  });

  it('covers a photo still uploading: it does not come back when it finishes', async () => {
    await open();
    type('Name *', 'Ada Typed');
    const finishUpload = await startUpload();
    fireEvent.click(discard() as HTMLElement);
    await finishUpload();
    expect(latePhoto()).toBeNull();
    expect(unsavedNote()).toBeNull();
  });

  it('covers one whose upload started before the person left and came back', async () => {
    const view = await open();
    const finishUpload = await startUpload();
    view.leave();
    await open();
    type('Name *', 'Ada Typed');
    fireEvent.click(discard() as HTMLElement);
    await finishUpload();
    expect(latePhoto()).toBeNull();
    expect(unsavedNote()).toBeNull();
  });

  it('does not stop a photo chosen after it', async () => {
    await open();
    type('Name *', 'Ada Typed');
    fireEvent.click(discard() as HTMLElement);
    const finishUpload = await startUpload();
    await finishUpload();
    expect(latePhoto()).not.toBeNull();
    expect(unsavedNote()).toBeInTheDocument();
  });
});

describe('the account', () => {
  it('another account never sees it, before or after the switch has settled', async () => {
    const ada = await open('ada');
    type('Name *', 'Ada Typed');
    type('Phone Number', '555 0100');
    ada.leave();
    const bea = await open('bea');
    expect(field('Name *')).toHaveValue('Bea Saved');
    expect(field('Phone Number')).toHaveValue('222');
    expect(unsavedNote()).toBeNull();
    accountIsNow('bea');
    bea.leave();
    // The switch dropped it: it is not waiting for the first account either.
    accountIsNow('ada');
    await open('ada');
    expect(field('Name *')).toHaveValue('Ada Saved');
  });

  it('a form that stays mounted across a switch shows none of it, not even while the other account is read', async () => {
    h.user = { id: 'ada', email: 'ada@dreamstream.test' };
    const { rerender } = render(<AccountSettings onClose={() => undefined} initialTab="profile" />);
    await waitFor(() => expect(field('Name *')).toHaveValue('Ada Saved'));
    type('Name *', 'Ada Typed');
    h.user = { id: 'bea', email: 'bea@dreamstream.test' };
    rerender(<AccountSettings onClose={() => undefined} initialTab="profile" />);
    expect(field('Name *')).toHaveValue('');
    await waitFor(() => expect(field('Name *')).toHaveValue('Bea Saved'));
    expect(unsavedNote()).toBeNull();
  });

  it('a sign-out drops it, also for the same account signing in again', async () => {
    const view = await open();
    type('Name *', 'Ada Typed');
    view.leave();
    accountIsNow(null);
    accountIsNow('ada');
    await open();
    expect(field('Name *')).toHaveValue('Ada Saved');
    expect(unsavedNote()).toBeNull();
  });

  it('a photo that finishes uploading after the sign-out is not kept', async () => {
    const view = await open();
    const finishUpload = await startUpload();
    view.leave();
    accountIsNow(null);
    await finishUpload();
    accountIsNow('ada');
    await open();
    expect(latePhoto()).toBeNull();
    expect(unsavedNote()).toBeNull();
  });

  it('nor is one that finishes once the same account has signed in again', async () => {
    const view = await open();
    const finishUpload = await startUpload();
    view.leave();
    accountIsNow('ada');
    accountIsNow(null);
    accountIsNow('ada');
    await open();
    await finishUpload();
    expect(latePhoto()).toBeNull();
    expect(unsavedNote()).toBeNull();
  });
});
