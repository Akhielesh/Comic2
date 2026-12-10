// Sign in with Apple's two cheap checks, all the sign-in card needs on the site's first load
// (docs/features/sign-in-with-apple.md): is Apple configured, and may an Apple sign-in be coming back to this tab.
// The flow itself (services/appleSignIn.ts) and the button load only once one of them says yes
// (components/AppleSignInKit.ts), so every visitor's first load carries none of them while Apple stays unconfigured.
import { buildApiUrl } from './clientConfig';

/** Where the tab keeps its Apple attempt (services/appleSignIn.ts reads and writes it). */
export const APPLE_ATTEMPT_KEY = 'ds.appleSignIn.attempt';

/** True only when the backend has the owner's Apple keys and the sign-in tables (the button is hidden otherwise). */
export async function appleSignInAvailable(signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch(buildApiUrl('/api/auth/apple/status'), { signal, cache: 'no-store', redirect: 'error' });
    return response.ok && (await response.json()).enabled === true;
  } catch { return false; }
}

/**
 * True when this tab may be finishing an Apple sign-in: Apple's return is in the address, or the tab kept an attempt.
 * Only then does the card load the flow to ask pendingAppleSignIn, which decides; a false here is always a null there.
 */
export function appleSignInMayBeReturning(): boolean {
  const params = new URLSearchParams(window.location.hash.slice(1));
  if (params.has('apple_finish') || params.has('apple_error')) return true;
  try { return sessionStorage.getItem(APPLE_ATTEMPT_KEY) !== null; } catch { return false; }
}
