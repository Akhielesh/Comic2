import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decryptLegacyClientBlob, encryptSecret, decryptSecret, isSecureStoreAvailable, resealSecret } from './secureStore.js';

describe('secureStore (server-side BYOK encryption)', () => {
  beforeEach(() => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-secret';
  });

  it('round-trips a key', () => {
    const enc = encryptSecret('sk-or-v1-abcdef0123456789');
    expect(enc).not.toBeNull();
    const back = decryptSecret(enc!.ciphertext, enc!.iv);
    expect(back).toBe('sk-or-v1-abcdef0123456789');
  });

  it('uses a fresh iv each time (ciphertext differs for the same input)', () => {
    const a = encryptSecret('same-key');
    const b = encryptSecret('same-key');
    expect(a!.iv).not.toBe(b!.iv);
    expect(a!.ciphertext).not.toBe(b!.ciphertext);
    expect(decryptSecret(a!.ciphertext, a!.iv)).toBe('same-key');
    expect(decryptSecret(b!.ciphertext, b!.iv)).toBe('same-key');
  });

  it('fails closed (returns null) when the server secret is absent', () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(isSecureStoreAvailable()).toBe(false);
    expect(encryptSecret('x')).toBeNull();
    expect(decryptSecret('y', 'z')).toBeNull();
  });

  it('returns null on tampered ciphertext (GCM auth)', () => {
    const enc = encryptSecret('tamper-me');
    const tampered = `${enc!.ciphertext.slice(0, -4)}AAAA`;
    expect(decryptSecret(tampered, enc!.iv)).toBeNull();
  });
});

describe('a key of its own, and changing it', () => {
  const OLD = 'old-service-role-key-of-the-database';
  const NEW_SERVICE = 'new-service-role-key-of-the-database';
  const OWN = 'own-key-for-stored-secrets-0123456789';

  const put = (vars: Record<string, string>) => {
    for (const name of ['SUPABASE_SERVICE_ROLE_KEY', 'SECURE_STORE_KEY', 'SECURE_STORE_PREVIOUS_KEY']) delete process.env[name];
    Object.assign(process.env, vars);
  };
  afterEach(() => put({ SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-secret' }));

  it('without its own key, everything works as before', () => {
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD });
    const sealed = encryptSecret('kept')!;
    expect(decryptSecret(sealed.ciphertext, sealed.iv)).toBe('kept');
    expect(resealSecret(sealed.ciphertext, sealed.iv)).toBe('current');
  });

  it('opens what the service key sealed, and seals new values with its own key', () => {
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD });
    const before = encryptSecret('kept')!;
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: OWN });
    expect(decryptSecret(before.ciphertext, before.iv)).toBe('kept');
    const after = encryptSecret('new')!;
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD });
    expect(decryptSecret(after.ciphertext, after.iv)).toBeNull();
  });

  it('replacing the service key alone loses nothing once the own key is in use', () => {
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD });
    const before = encryptSecret('kept')!;
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: OWN, SECURE_STORE_PREVIOUS_KEY: OLD });
    const moved = resealSecret(before.ciphertext, before.iv);
    if (moved === null || moved === 'current') throw new Error('should have moved');
    expect(moved.iv).not.toBe(before.iv);

    // The new service key arrives while the previous one is still named: a row nobody moved yet still opens.
    put({ SUPABASE_SERVICE_ROLE_KEY: NEW_SERVICE, SECURE_STORE_KEY: OWN, SECURE_STORE_PREVIOUS_KEY: OLD });
    expect(decryptSecret(before.ciphertext, before.iv)).toBe('kept');
    // And with the previous one gone, what was moved opens and the old copy is useless.
    put({ SUPABASE_SERVICE_ROLE_KEY: NEW_SERVICE, SECURE_STORE_KEY: OWN });
    expect(decryptSecret(moved.ciphertext, moved.iv)).toBe('kept');
    expect(resealSecret(moved.ciphertext, moved.iv)).toBe('current');
    expect(decryptSecret(before.ciphertext, before.iv)).toBeNull();
    expect(resealSecret(before.ciphertext, before.iv)).toBeNull();
  });

  it('opens with the previous key exactly as it was stored, a line break at its end included', () => {
    put({ SUPABASE_SERVICE_ROLE_KEY: `${OLD}\n` });
    const before = encryptSecret('kept')!;
    put({ SUPABASE_SERVICE_ROLE_KEY: NEW_SERVICE, SECURE_STORE_KEY: OWN, SECURE_STORE_PREVIOUS_KEY: `${OLD}\n` });
    expect(decryptSecret(before.ciphertext, before.iv)).toBe('kept');
    // The own key is used without the space around it, and so is a copy of it.
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: ` ${OWN}\n` });
    const own = encryptSecret('own')!;
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_PREVIOUS_KEY: `${OWN}\n` });
    expect(decryptSecret(own.ciphertext, own.iv)).toBe('own');
  });

  it('leaves out a key too short to be one, and says so once without the value', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: 'short' });
    const sealed = encryptSecret('kept')!;
    encryptSecret('again');
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD });
    expect(decryptSecret(sealed.ciphertext, sealed.iv)).toBe('kept');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0])).toContain('SECURE_STORE_KEY');
    warn.mockRestore();
  });
});

describe('decryptLegacyClientBlob (migration of in-browser-encrypted user_settings)', () => {
  // Reproduce exactly what services/crypto.ts produced in the browser: PBKDF2 over
  // the (public) app secret + static salt, AES-256-GCM, ciphertext||tag base64.
  const legacyEncrypt = (plaintext: string): { ciphertext: string; iv: string } => {
    const key = crypto.pbkdf2Sync('dreamstream-comic-studio-secret-key-v1', 'dreamstream-salt', 100000, 32, 'sha256');
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return {
      ciphertext: Buffer.concat([enc, cipher.getAuthTag()]).toString('base64'),
      iv: iv.toString('base64')
    };
  };

  it('decrypts a blob produced by the legacy client scheme', () => {
    const snapshot = JSON.stringify({ version: 1, keys: [], settings: { defaultTextModel: 'x' } });
    const enc = legacyEncrypt(snapshot);
    expect(decryptLegacyClientBlob(enc.ciphertext, enc.iv)).toBe(snapshot);
  });

  it('returns null for server-scheme blobs (so the two schemes are unambiguous)', () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-secret';
    const enc = encryptSecret('{"version":2}');
    expect(decryptLegacyClientBlob(enc!.ciphertext, enc!.iv)).toBeNull();
    expect(decryptSecret(enc!.ciphertext, enc!.iv)).toBe('{"version":2}');
  });

  it('returns null on garbage input', () => {
    expect(decryptLegacyClientBlob('not-base64!!!', 'zz')).toBeNull();
    expect(decryptLegacyClientBlob('', '')).toBeNull();
  });
});
