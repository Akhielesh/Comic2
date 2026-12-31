// The sign-in window of an account connector (Google, GitHub): the one way this app opens it, waits for its answer,
// finishes the sign-in with the server and notices that the person closed it. The Connectors page, the GitHub cards in
// chat, the account page and the mail tile all use this.
//
// Four rules it keeps:
//   - The window opens inside the click. A browser blocks window.open after a request has been awaited, so it is
//     reserved first and sent to the provider once the server has answered.
//   - Only this attempt can finish it. The window comes back with a grant, and nothing is linked until the server gets
//     that grant from the signed-in person together with the secret made here (services/signInSecret.ts). The secret stays
//     in memory; only when the window was blocked and this whole page goes to the provider does it wait in this tab.
//   - The provider returns to the registered API callback, which can be on another DreamStream host, so the window's
//     message is known by the window it comes from, not by its origin.
//   - `popup.closed` is not polled: reading it while the window shows the provider's page makes Chrome log a warning on
//     every read. It is read once, when the person comes back to this page.

import { completeSignIn } from './connectorsApi';
import { isSignInToken, newSignInSecret, signInChallenge } from './signInSecret';

const RESULT_MESSAGE = 'connector-oauth-result';
/** A late answer from the window gets this long to arrive before a closed window counts as "closed it". */
export const CLOSED_GRACE_MS = 700;

export type SignInProvider = 'google' | 'github';

interface Provider {
  name: string;
  origin: string;
  /** How long the window may stay open. GitHub is longer: someone may still have to create an account there. */
  patienceMs: number;
}

const PROVIDERS: Record<SignInProvider, Provider> = {
  google: { name: 'Google', origin: 'https://accounts.google.com', patienceMs: 3 * 60_000 },
  github: { name: 'GitHub', origin: 'https://github.com', patienceMs: 10 * 60_000 }
};

export type SignInResult =
  /** The sign-in came to an end. `error` can come with `connected`: some services were linked, some were not. */
  | { kind: 'answered'; connected?: string; error?: string }
  /** The person closed the window before it answered. */
  | { kind: 'closed' }
  | { kind: 'timed_out' }
  /** `cancel()` was called, or the page is leaving for the provider's own (the window was blocked). */
  | { kind: 'cancelled' };

/** The server did not say how it ended: the account may be linked, and only the list of connections knows. */
export const NO_ANSWER = 'no_answer';

export interface SignInAttempt {
  /** The browser refused the window: `go` will take this whole page to the provider instead. */
  readonly blocked: boolean;
  /** What the server must be told when it is asked for the provider's address. */
  challenge(): Promise<string>;
  /** Send the window to the provider's sign-in. Throws, and ends the attempt, for any address that is not the provider's. */
  go(authorizationUrl: string): void;
  /** Close the window and stop waiting. Safe to call at any time, also after the end; too late once the window answered. */
  cancel(): void;
  /** How it ended. Settles once and never rejects. */
  readonly result: Promise<SignInResult>;
}

// --- The secret of an attempt that takes this whole page with it ---------------------------------------------------

const LEFT_KEY = 'ds.connectorSignIn';
/** Longer than the server keeps an attempt. */
const LEFT_FOR_MS = 25 * 60_000;

interface LeftSecret {
  secret: string;
  provider: SignInProvider;
  at: number;
}

const forgetLeftSecret = (): void => {
  try {
    sessionStorage.removeItem(LEFT_KEY);
  } catch {
    /* no storage, so nothing in it */
  }
};

const readLeftSecret = (): LeftSecret | null => {
  try {
    const left = JSON.parse(sessionStorage.getItem(LEFT_KEY) || 'null') as LeftSecret | null;
    if (isSignInToken(left?.secret) && Object.hasOwn(PROVIDERS, left.provider) && Math.abs(Date.now() - left.at) < LEFT_FOR_MS) return left;
  } catch {
    /* none */
  }
  return null;
};

/** The one request that links the account. Its answer is the only word on how the sign-in went. */
const finishWithServer = async (grant: string, secret: string): Promise<SignInResult> => {
  try {
    const { connected, error } = await completeSignIn(grant, secret);
    return { kind: 'answered', ...(connected.length ? { connected: connected.join(',') } : {}), ...(error ? { error } : {}) };
  } catch (err) {
    const { status, code } = err as { status?: number; code?: string };
    return { kind: 'answered', error: !status || status >= 500 ? NO_ANSWER : code || 'callback_failed' };
  }
};

/** Open the provider's sign-in window. Call it inside the click, before anything is awaited. */
export const openSignIn = (provider: SignInProvider): SignInAttempt => {
  const { name, origin, patienceMs } = PROVIDERS[provider];
  // First of all: a new window starts with a copy of what this tab keeps.
  forgetLeftSecret();
  const popup = window.open('', '_blank', 'popup=yes,width=520,height=700');
  if (popup?.document.body) {
    popup.document.title = `Connect to ${name}`;
    popup.document.body.textContent = `Opening ${name}…`;
  }
  const secret = newSignInSecret();

  let resolve!: (result: SignInResult) => void;
  const result = new Promise<SignInResult>((r) => {
    resolve = r;
  });
  const listening = new AbortController();
  let over = false;
  let grace: number | undefined;

  /** The window is done with: nothing more is heard from it. */
  const stop = (close: boolean) => {
    over = true;
    listening.abort();
    window.clearTimeout(grace);
    window.clearTimeout(patience);
    if (!close) return;
    try {
      popup?.close();
    } catch {
      /* already gone */
    }
  };
  const finish = (end: SignInResult) => {
    if (over) return;
    stop(end.kind !== 'closed');
    resolve(end);
  };

  const onMessage = (e: MessageEvent) => {
    if (over || !popup || e.source !== popup) return;
    const data = e.data as { type?: unknown; grant?: unknown; error?: unknown } | null;
    if (data?.type !== RESULT_MESSAGE) return;
    if (!isSignInToken(data.grant)) return finish({ kind: 'answered', error: typeof data.error === 'string' && data.error ? data.error : 'callback_failed' });
    stop(true);
    void finishWithServer(data.grant, secret).then(resolve);
  };
  const onReturn = () => {
    if (!popup || document.visibilityState !== 'visible') return;
    window.clearTimeout(grace);
    grace = window.setTimeout(() => {
      if (popup.closed) finish({ kind: 'closed' });
    }, CLOSED_GRACE_MS);
  };
  const patience = window.setTimeout(() => finish({ kind: 'timed_out' }), patienceMs);
  window.addEventListener('message', onMessage, { signal: listening.signal });
  window.addEventListener('focus', onReturn, { signal: listening.signal });
  document.addEventListener('visibilitychange', onReturn, { signal: listening.signal });

  return {
    blocked: !popup,
    result,
    challenge: () => signInChallenge(secret),
    cancel: () => finish({ kind: 'cancelled' }),
    go: (authorizationUrl) => {
      if (over) return;
      let target: URL | null = null;
      try {
        target = new URL(authorizationUrl);
      } catch {
        /* not an address at all */
      }
      if (!target || target.origin !== origin) {
        finish({ kind: 'cancelled' });
        throw new Error(`Could not open the ${name} sign-in page.`);
      }
      if (popup) {
        popup.location.href = target.href;
        return;
      }
      try {
        sessionStorage.setItem(LEFT_KEY, JSON.stringify({ secret, provider, at: Date.now() } satisfies LeftSecret));
      } catch {
        finish({ kind: 'cancelled' });
        throw new Error(`Your browser blocked the ${name} window. Allow pop-ups for this site, then connect again.`);
      }
      window.location.assign(target.href);
      finish({ kind: 'cancelled' });
    }
  };
};

// --- Coming back without a window that could answer -----------------------------------------------------------------

/** What the provider's return left in the address of this page. */
export type SignInReturn = { grant: string } | { error: string };

/** Read what a sign-in left in the address, once: it leaves the address bar at once, before anything is done with it. */
export const takeSignInReturn = (): SignInReturn | null => {
  const { hash, pathname, search } = window.location;
  const params = new URLSearchParams(hash.slice(1));
  const grant = params.get('connector_grant');
  const error = params.get('connector_error');
  if (!grant && !error) return null;
  window.history.replaceState(window.history.state, '', pathname + search);
  return grant ? { grant } : { error: error! };
};

/**
 * When this page is the sign-in window and could not close: hand the answer to the page that waits for it, at our own
 * addresses only, and close. False when this tab has to finish the sign-in itself.
 */
export const relaySignInReturn = (back: SignInReturn, origins: readonly string[]): boolean => {
  const opener = window.opener as Window | null;
  if (!opener || opener === window || readLeftSecret()) return false;
  for (const origin of origins) {
    try {
      opener.postMessage({ type: RESULT_MESSAGE, ...back }, origin);
    } catch {
      /* the opener is gone */
    }
  }
  window.close();
  return true;
};

const RETURNED = 'dreamstream:connector-sign-in-returned';
/** Hear that a sign-in which took the whole page there and back has linked an account. Returns the unsubscribe. */
export const onSignInReturned = (listener: () => void): (() => void) => {
  window.addEventListener(RETURNED, listener);
  return () => window.removeEventListener(RETURNED, listener);
};

/** Finish a sign-in that took this whole page to the provider and back, and say in plain words how it went. */
export const finishSignInReturn = async (back: SignInReturn, signedIn: boolean): Promise<{ connected: boolean; title: string; message?: string }> => {
  const left = readLeftSecret();
  forgetLeftSecret();
  if ('error' in back) return { connected: false, title: 'Nothing was connected', message: sentence(signInProblem(back.error, left?.provider)) };
  if (!left || !signedIn) {
    const why = left ? 'You are signed out here. Sign in, then connect again.' : 'This tab did not start the sign-in. Connect again from where you started.';
    return { connected: false, title: 'Nothing was connected', message: why };
  }
  const end = await finishWithServer(back.grant, left.secret);
  if (end.kind !== 'answered') return { connected: false, title: 'Nothing was connected' };
  if (end.connected || end.error === NO_ANSWER) window.dispatchEvent(new CustomEvent(RETURNED));
  const message = end.error ? sentence(signInProblem(end.error, left.provider)) : undefined;
  if (end.connected) return { connected: true, title: `${connectedName(end.connected)} connected`, message };
  return { connected: false, title: end.error === NO_ANSWER ? 'The sign-in may not have finished' : 'Nothing was connected', message };
};

// --- Words ----------------------------------------------------------------------------------------------------------

const sentence = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}${/[.!?]$/.test(words) ? '' : '.'}`;

/** "google_drive" from the server, as words. */
export const connectedName = (ids: string): string => ids.replace(/_/g, ' ').replace(/,/g, ', ').replace(/\bgithub\b/g, 'GitHub');

/** What an error code means, to follow "Couldn't connect: ". No provider: a page that came back without saying which. */
export const signInProblem = (code: string, provider?: SignInProvider): string => {
  const name = provider ? PROVIDERS[provider].name : 'The service';
  switch (code) {
    case 'access_denied':
      return 'you cancelled the consent screen';
    case 'invalid_or_expired_state':
      return 'the request expired — please try again';
    case 'no_credentials':
      return 'this connector is not configured on the server';
    case 'storage_unavailable':
      return 'secure storage is unavailable on the server';
    case NO_ANSWER:
      return 'DreamStream did not answer — please try again';
    case 'missing_permissions':
      return `${name} didn’t grant all the requested permissions. Review your connections and reconnect the services you want to use.`;
    default:
      // The code comes from the address of the page that came back: words nobody here wrote are not shown.
      return `${name} did not finish the sign-in — please try again`;
  }
};
