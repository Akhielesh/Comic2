// The secret of one sign-in attempt. Only the browser that starts it holds the secret: the server gets its SHA-256 at the
// start and the secret itself at the end, so an answer from the provider is of use to that browser alone.
// Stream Studio uses this too (live/driveUpload.ts), so it imports nothing.

const base64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

export const newSignInSecret = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));

export const signInChallenge = async (secret: string): Promise<string> =>
  base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))));

/** How a secret, its challenge and the server's grant are all written: 32 bytes in base64url. */
export const isSignInToken = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
