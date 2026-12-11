// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  lookup: vi.fn(), createUser: vi.fn(), getUserById: vi.fn(), generateLink: vi.fn(), checkName: vi.fn(), factors: vi.fn(),
  saveToken: vi.fn(), tokens: vi.fn(), revoke: vi.fn(), configured: vi.fn(),
}));
vi.mock('./supabase.js', () => ({ getSupabaseAdmin: () => ({
  rpc: (name: string, args: unknown) => name === 'lookup_signup_handles' ? h.checkName(args)
    : name === 'save_apple_login_token' ? h.saveToken(args)
    : name === 'apple_login_tokens' ? h.tokens(args)
    : ({ single: () => h.lookup(name, args) }),
  auth: { admin: { createUser: h.createUser, getUserById: h.getUserById, generateLink: h.generateLink, mfa: { listFactors: h.factors } } },
}) }));
vi.mock('./appleIdentity.js', () => ({ revokeAppleToken: h.revoke, appleConfigured: h.configured }));
vi.mock('../lib/secureStore.js', () => ({
  encryptSecret: (value: string) => ({ ciphertext: 'sealed:' + value, iv: 'iv' }),
  decryptSecret: (ciphertext: string) => ciphertext.startsWith('sealed:') ? ciphertext.slice(7) : null,
}));
import { cleanName, issueAppleSession, resolveAppleAccount, revokeAppleSignIn } from './appleLoginAccounts.js';

const identity = { sub: '001234.apple-sub', email: 'x1y2@privaterelay.appleid.com', privateEmail: true };
const user = { id: 'member', email: identity.email, email_confirmed_at: '2026-01-01', app_metadata: { dreamstream_apple_sub: identity.sub } };
const bound = { bound_id: user.id, login_email: user.email, email_in_use: true };
const missing = { bound_id: null, login_email: null, email_in_use: false };
const profile = { username: 'reader_one', firstName: 'Ada', lastName: 'Lovelace', dob: '2000-01-01', acceptedTerms: true };
beforeEach(() => {
  vi.resetAllMocks();
  h.lookup.mockResolvedValue({ data: bound });
  h.factors.mockResolvedValue({ data: { factors: [] } });
  h.getUserById.mockResolvedValue({ data: { user } });
  h.generateLink.mockResolvedValue({ data: { user, properties: { hashed_token: 'test-one-time-proof' } } });
  h.createUser.mockResolvedValue({ data: { user } });
  h.saveToken.mockResolvedValue({ data: true, error: null });
  h.configured.mockReturnValue(true);
});

describe('binding a verified Apple identity to a DreamStream login', () => {
  it('creates one confirmed account on the relay address with a protected subject, the first-sign-in name and a referral', async () => {
    h.lookup.mockResolvedValueOnce({ data: missing });
    const referralCode = 'a'.repeat(32);
    await expect(issueAppleSession(identity, { ...profile, referralCode }, { client: 'web', refreshToken: 'refresh-1' })).resolves.toEqual({ tokenHash: 'test-one-time-proof' });
    expect(h.lookup).toHaveBeenCalledWith('lookup_apple_login', { p_subject: identity.sub, p_email: identity.email });
    expect(h.createUser).toHaveBeenCalledWith(expect.objectContaining({
      email: 'x1y2@privaterelay.appleid.com', email_confirm: true,
      app_metadata: { dreamstream_apple_sub: identity.sub, dreamstream_referral_code: referralCode },
      user_metadata: expect.objectContaining({ username: 'reader_one', first_name: 'Ada', last_name: 'Lovelace', terms_accepted: true, marketing_consent: false }),
    }));
    expect(h.createUser.mock.calls[0][0].app_metadata).not.toHaveProperty('dreamstream_google_sub');
    expect(h.generateLink).toHaveBeenCalledWith({ type: 'magiclink', email: identity.email });
    expect(h.saveToken).toHaveBeenCalledWith({ p_user: 'member', p_subject: identity.sub, p_client: 'web', p_ciphertext: 'sealed:refresh-1', p_iv: 'iv' });
  });
  it('leaves out an empty last name and keeps the comic studio as the sign-up source', async () => {
    h.lookup.mockResolvedValueOnce({ data: missing });
    await issueAppleSession(identity, { ...profile, lastName: '  ', signupSource: 'comic_studio' });
    const metadata = h.createUser.mock.calls[0][0].user_metadata;
    expect(metadata).not.toHaveProperty('last_name');
    expect(metadata.signup_source).toBe('comic_studio');
  });
  it('refuses account linking by email alone, including when another signup wins a race', async () => {
    const conflict = { ...missing, email_in_use: true };
    h.lookup.mockResolvedValue({ data: conflict });
    expect(await resolveAppleAccount(identity)).toBe('email-conflict');
    await expect(issueAppleSession(identity, profile)).rejects.toMatchObject({ code: 'email-conflict' });
    expect(h.createUser).not.toHaveBeenCalled();
    h.lookup.mockResolvedValueOnce({ data: missing });
    h.createUser.mockResolvedValueOnce({ data: { user: null }, error: {} });
    await expect(issueAppleSession(identity, profile)).rejects.toMatchObject({ code: 'email-conflict' });
    expect(h.generateLink).not.toHaveBeenCalled();
  });
  it('signs a bound person in without a profile and refuses changed, banned, unconfirmed or Google-only identities', async () => {
    expect(await resolveAppleAccount(identity)).toBe('bound');
    await expect(issueAppleSession(identity)).resolves.toEqual({ tokenHash: 'test-one-time-proof' });
    expect(h.createUser).not.toHaveBeenCalled();
    h.generateLink.mockResolvedValueOnce({ data: { user: { ...user, id: 'unrelated' }, properties: { hashed_token: 'wrong' } } });
    await expect(issueAppleSession(identity)).rejects.toMatchObject({ code: 'identity-mismatch' });
    for (const patch of [{ email_confirmed_at: null }, { app_metadata: { dreamstream_google_sub: identity.sub } }, { banned_until: '2200-01-01' }, { email: 'changed@example.test' }]) {
      h.getUserById.mockResolvedValueOnce({ data: { user: { ...user, ...patch } } });
      await expect(issueAppleSession(identity)).rejects.toMatchObject({ code: 'identity-mismatch' });
    }
    h.lookup.mockResolvedValueOnce({ data: { ...bound, login_email: 'someone-else@example.test' } });
    await expect(issueAppleSession(identity)).rejects.toMatchObject({ code: 'identity-mismatch' });
    expect(h.generateLink).toHaveBeenCalledTimes(2);
  });
  it('returns a recoverable handle collision without binding the other person or issuing a session', async () => {
    h.lookup.mockResolvedValue({ data: missing });
    h.createUser.mockResolvedValue({ data: { user: null }, error: { message: 'Database error saving new user' } });
    h.checkName.mockResolvedValue({ data: [{ handle: 'reader_one', profile_id: 'different-account' }], error: null });
    await expect(issueAppleSession(identity, { ...profile, username: 'Reader_One' })).rejects.toMatchObject({ code: 'username-taken' });
    expect(h.generateLink).not.toHaveBeenCalled();
  });
  it('leaves accounts with two-step sign-in on their established sign-in and keeps no token for them', async () => {
    h.factors.mockResolvedValueOnce({ data: { factors: [{ status: 'verified' }] } });
    await expect(issueAppleSession(identity, undefined, { client: 'app', refreshToken: 'r' })).rejects.toMatchObject({ code: 'identity-mismatch' });
    h.factors.mockResolvedValueOnce({ data: null, error: {} });
    await expect(issueAppleSession(identity)).rejects.toMatchObject({ code: 'unavailable' });
    expect(h.generateLink).not.toHaveBeenCalled();
    expect(h.saveToken).not.toHaveBeenCalled();
  });
  it('enforces age, valid names and explicit consent before creating a user', async () => {
    h.lookup.mockResolvedValue({ data: missing });
    for (const patch of [{ acceptedTerms: false }, { dob: new Date().toISOString().slice(0, 10) }, { username: '@' }, { firstName: '' }]) {
      await expect(issueAppleSession(identity, { ...profile, ...patch })).rejects.toMatchObject({ code: 'invalid-profile' });
    }
    await expect(issueAppleSession(identity)).rejects.toMatchObject({ code: 'needs-profile' });
    expect(h.createUser).not.toHaveBeenCalled();
  });
  it('still signs in when the refresh token cannot be kept', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    h.saveToken.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    await expect(issueAppleSession(identity, undefined, { client: 'app', refreshToken: 'refresh-2' })).resolves.toEqual({ tokenHash: 'test-one-time-proof' });
    expect(warn).toHaveBeenCalledWith('[apple-login] the Apple refresh token was not kept');
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/refresh-2|member|privaterelay/);
    warn.mockRestore();
  });
  it('cleans a name to one line of at most 100 characters', () => {
    expect(cleanName('  Ada\n\tLovelace\u0007 ')).toBe('Ada Lovelace');
    expect(cleanName('x'.repeat(140))).toHaveLength(100);
    expect([cleanName(undefined), cleanName(42)]).toEqual(['', '']);
  });
});

describe('revoking Sign in with Apple when an account is deleted', () => {
  it('revokes every kept token with its own client', async () => {
    h.tokens.mockResolvedValue({ data: [{ client: 'app', ciphertext: 'sealed:r-app', iv: 'iv' }, { client: 'web', ciphertext: 'sealed:r-web', iv: 'iv' }], error: null });
    h.revoke.mockResolvedValue(true);
    await expect(revokeAppleSignIn('member')).resolves.toBe('revoked');
    expect(h.tokens).toHaveBeenCalledWith({ p_user: 'member' });
    expect(h.revoke.mock.calls).toEqual([['app', 'r-app'], ['web', 'r-web']]);
  });
  it('has nothing to revoke without tokens or without the Apple tables', async () => {
    h.tokens.mockResolvedValueOnce({ data: [], error: null });
    await expect(revokeAppleSignIn('member')).resolves.toBe('none');
    h.tokens.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
    await expect(revokeAppleSignIn('member')).resolves.toBe('none');
    expect(h.revoke).not.toHaveBeenCalled();
  });
  it('asks to be tried again only when Apple, the network or the database fail for now', async () => {
    h.tokens.mockResolvedValueOnce({ data: null, error: { code: '57014' } });
    await expect(revokeAppleSignIn('member')).resolves.toBe('failed');
    const rows = { data: [{ client: 'web', ciphertext: 'sealed:r-web', iv: 'iv' }], error: null };
    h.tokens.mockResolvedValue(rows);
    h.revoke.mockResolvedValueOnce(false);
    await expect(revokeAppleSignIn('member')).resolves.toBe('failed');
    h.revoke.mockRejectedValueOnce(new Error('offline'));
    await expect(revokeAppleSignIn('member')).resolves.toBe('failed');
  });
  it('lets the purge delete the account when a kept token can never be revoked: keys removed, store key changed, unknown client', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    h.tokens.mockResolvedValue({ data: [{ client: 'app', ciphertext: 'sealed:r-app', iv: 'iv' }, { client: 'web', ciphertext: 'sealed:r-web', iv: 'iv' }], error: null });
    // The owner removed APPLE_PRIVATE_KEY or APPLE_SERVICES_ID after people signed up with Apple: every later pass is the same.
    h.configured.mockReturnValue(false);
    await expect(revokeAppleSignIn('member')).resolves.toBe('unrevocable');
    await expect(revokeAppleSignIn('member')).resolves.toBe('unrevocable');
    expect(h.revoke).not.toHaveBeenCalled();
    h.configured.mockReturnValue(true);
    h.revoke.mockResolvedValue(true);
    h.tokens.mockResolvedValueOnce({ data: [{ client: 'web', ciphertext: 'unreadable', iv: 'iv' }, { client: 'app', ciphertext: 'sealed:r-app', iv: 'iv' }], error: null });
    await expect(revokeAppleSignIn('member')).resolves.toBe('unrevocable');
    expect(h.revoke.mock.calls).toEqual([['app', 'r-app']]);
    h.tokens.mockResolvedValueOnce({ data: [{ client: 'tv', ciphertext: 'sealed:r-tv', iv: 'iv' }], error: null });
    await expect(revokeAppleSignIn('member')).resolves.toBe('unrevocable');
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[apple-login\] \d Apple authorization\(s\) could not be revoked/));
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/member|r-app|r-web|sealed/);
    warn.mockRestore();
  });
  it('still asks for another pass when a passing failure meets a token that can never be revoked', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    h.tokens.mockResolvedValue({ data: [{ client: 'app', ciphertext: 'unreadable', iv: 'iv' }, { client: 'web', ciphertext: 'sealed:r-web', iv: 'iv' }], error: null });
    h.revoke.mockRejectedValueOnce(new Error('offline'));
    await expect(revokeAppleSignIn('member')).resolves.toBe('failed');
    h.revoke.mockResolvedValueOnce(true);
    await expect(revokeAppleSignIn('member')).resolves.toBe('unrevocable');
    warn.mockRestore();
  });
});
