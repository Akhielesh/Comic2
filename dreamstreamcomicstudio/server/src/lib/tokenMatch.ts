// Shared-token checks compared by digest.
//
// Both sides are SHA-256 digests (always 32 bytes), so crypto.timingSafeEqual compares equal
// lengths whatever was presented, multibyte text included. Every expected token is compared (no
// early exit), and anything that cannot be read is a plain no, never a thrown error.

import crypto from 'crypto';

const sha256 = (value: string): Buffer => crypto.createHash('sha256').update(value, 'utf8').digest();

/** True when `presented` is a non-empty string equal to one of the non-empty `expected` tokens. */
export const tokenMatches = (presented: unknown, expected: readonly string[]): boolean => {
  try {
    if (typeof presented !== 'string' || !presented) return false;
    const digest = sha256(presented);
    let ok = false;
    for (const token of expected) {
      if (typeof token === 'string' && token && crypto.timingSafeEqual(digest, sha256(token))) ok = true;
    }
    return ok;
  } catch {
    return false;
  }
};
