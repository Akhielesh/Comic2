// Server-side secret encryption for the BYOK key mirror (user_api_keys).
//
// The previous scheme encrypted keys in the BROWSER with a hardcoded secret shipped
// in the bundle (services/crypto.ts), so anyone with the frontend could decrypt every
// row in a DB dump. This encrypts with AES-256-GCM under a key derived from a secret only
// the server holds, so the stored ciphertext is useless without it.
//
// Which secret: SECURE_STORE_KEY when it is set, otherwise the Supabase service-role key (all there
// was before). A separate secret means the Supabase key can be replaced without making everything
// stored here unreadable. Writing always uses the first of the two. Reading also tries the other,
// and SECURE_STORE_PREVIOUS_KEY: one more secret that may open things, for the time of a change
// (the GCM tag makes trying safe). While it is set next to SECURE_STORE_KEY,
// services/resealStoredSecrets.ts moves the stored rows to SECURE_STORE_KEY at each start.
// How to change a key: docs/infrastructure/live-security-runbook.md §1.
//
// Note: the client already transmits BYOK keys to the server in request headers for
// every generation, so routing the *storage* write through the server adds no new
// exposure; it only removes the decryptable-by-anyone liability.

import crypto from 'node:crypto';

/** Shorter than this is a typing mistake, not a secret: it is left out, and said so, rather than trusted. */
export const SECURE_STORE_KEY_MIN_CHARS = 32;

/** Names already warned about: once each is enough. */
const warned = new Set<string>();

const usable = (name: 'SECURE_STORE_KEY' | 'SECURE_STORE_PREVIOUS_KEY'): string | null => {
  const value = process.env[name] ?? '';
  if (!value.trim()) return null;
  if (value.trim().length >= SECURE_STORE_KEY_MIN_CHARS) return value;
  if (!warned.has(name)) {
    warned.add(name);
    console.warn(`[secure-store] ${name} is shorter than ${SECURE_STORE_KEY_MIN_CHARS} characters and is not used`);
  }
  return null;
};

// Derive a stable 32-byte key from a server secret (domain-separated).
const deriveKey = (secret: string): Buffer => crypto.createHash('sha256').update(`byok-wrap-v1:${secret}`).digest();

/** Every key that may open a stored value; the first one seals new values. */
const keyRing = (): Buffer[] => {
  const previous = usable('SECURE_STORE_PREVIOUS_KEY');
  const secrets = [
    usable('SECURE_STORE_KEY')?.trim(),
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    // A copy of either key above: the first is used without the spaces around it, the second exactly as it is stored.
    previous,
    previous?.trim()
  ];
  return [...new Set(secrets.filter((secret): secret is string => Boolean(secret)))].map(deriveKey);
};

/** True when new values are sealed with SECURE_STORE_KEY and not with the Supabase service-role key. */
export const hasOwnStoreKey = (): boolean => usable('SECURE_STORE_KEY') !== null;

export interface SealedSecret { ciphertext: string; iv: string }

const seal = (plaintext: string, key: Buffer): SealedSecret => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  // ciphertext||authTag, base64 (same layout WebCrypto produces) so the column shape
  // is unchanged.
  return { ciphertext: Buffer.concat([enc, tag]).toString('base64'), iv: iv.toString('base64') };
};

const unseal = (ciphertextB64: string, ivB64: string, key: Buffer): string | null => {
  try {
    const raw = Buffer.from(ciphertextB64, 'base64');
    const iv = Buffer.from(ivB64, 'base64');
    if (raw.length < 17) return null;
    const tag = raw.subarray(raw.length - 16);
    const enc = raw.subarray(0, raw.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
};

export const isSecureStoreAvailable = (): boolean => keyRing().length > 0;

export const encryptSecret = (plaintext: string): SealedSecret | null => {
  const [key] = keyRing();
  return key ? seal(plaintext, key) : null;
};

export const decryptSecret = (ciphertextB64: string, ivB64: string): string | null => {
  for (const key of keyRing()) {
    const plaintext = unseal(ciphertextB64, ivB64, key);
    if (plaintext !== null) return plaintext;
  }
  return null;
};

/**
 * A stored value moved to the current key: 'current' when it is there already, null when no key opens it
 * (it is then left exactly as it is), otherwise the same content sealed again.
 */
export const resealSecret = (ciphertextB64: string, ivB64: string): SealedSecret | 'current' | null => {
  const [current, ...older] = keyRing();
  if (!current) return null;
  if (unseal(ciphertextB64, ivB64, current) !== null) return 'current';
  for (const key of older) {
    const plaintext = unseal(ciphertextB64, ivB64, key);
    if (plaintext !== null) return seal(plaintext, current);
  }
  return null;
};

// ---- Legacy client-scheme decryption (migration only) --------------------------
//
// Before the settings snapshot moved server-side, services/crypto.ts encrypted it in
// the BROWSER with this hardcoded app secret (PBKDF2 → AES-256-GCM). The secret
// shipped in the public bundle, so this provided no real protection — but existing
// `user_settings` rows are still in that format. This decryptor lets the server read
// (and then re-encrypt) those rows once; it must never be used for new writes.

const LEGACY_APP_SECRET = 'dreamstream-comic-studio-secret-key-v1';
const LEGACY_SALT = 'dreamstream-salt';

const getLegacyKey = (): Buffer =>
  crypto.pbkdf2Sync(LEGACY_APP_SECRET, LEGACY_SALT, 100000, 32, 'sha256');

export const decryptLegacyClientBlob = (ciphertextB64: string, ivB64: string): string | null => {
  try {
    const raw = Buffer.from(ciphertextB64, 'base64');
    const iv = Buffer.from(ivB64, 'base64');
    if (raw.length < 17) return null;
    // WebCrypto AES-GCM emits ciphertext||authTag — the same layout encryptSecret uses.
    const tag = raw.subarray(raw.length - 16);
    const enc = raw.subarray(0, raw.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', getLegacyKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
};
