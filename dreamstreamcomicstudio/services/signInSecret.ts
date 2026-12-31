// One sign-in attempt in the browser: its secret, the tab that keeps it, and how the answer finds that tab.
//
// Only the browser that starts an attempt holds the secret: the server gets its SHA-256 at the start and the secret itself at
// the end, so an answer from the provider is of use to that browser alone. The SHA-256 is also the attempt's name. The
// sign-in window brings it back with the answer, so a tab knows its own answer from another tab's, and an answer that nobody
// asked for is not listened to. The name says nothing about the secret.
//
// Stream Studio uses this too (live/driveConnect.ts), so it imports only the little that every page has (signInKept.ts).

import { ANSWER, KEPT_KEY } from './signInKept';

const base64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

export const newSignInSecret = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));

export const signInChallenge = async (secret: string): Promise<string> =>
  base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))));

/** How a secret, its challenge and the server's grant are all written: 32 bytes in base64url. */
export const isSignInToken = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

// --- The secrets this tab keeps ------------------------------------------------------------------------------------------
//
// The page can be gone when the answer comes: reloaded, dropped by a phone, or sent to the provider itself because the window
// was blocked. So a secret waits in this tab's sessionStorage from the moment its attempt leaves for the provider until the
// attempt ends.

/** Longer than the server keeps an attempt. */
const KEPT_FOR_MS = 25 * 60_000;

export interface KeptSecret {
  secret: string;
  provider: 'google' | 'github';
  at: number;
  /** This whole page went to the provider: the answer comes back in the address of this tab. */
  whole?: boolean;
}

export const keptSecrets = (): KeptSecret[] => {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(KEPT_KEY) || '[]');
    return (Array.isArray(kept) ? (kept as KeptSecret[]) : []).filter(
      (one) => isSignInToken(one?.secret) && (one.provider === 'google' || one.provider === 'github') && Math.abs(Date.now() - one.at) < KEPT_FOR_MS
    );
  } catch {
    return [];
  }
};

/** Throws where the browser gives this page no storage. */
const writeKept = (kept: readonly KeptSecret[]): void => (kept.length ? sessionStorage.setItem(KEPT_KEY, JSON.stringify(kept)) : sessionStorage.removeItem(KEPT_KEY));

/** False when this tab cannot keep it. */
export const keepSecret = (one: KeptSecret): boolean => {
  try {
    writeKept([...keptSecrets(), one]);
    return true;
  } catch {
    return false;
  }
};

export const forgetSecret = (secret: string): void => {
  try {
    writeKept(keptSecrets().filter((one) => one.secret !== secret));
  } catch {
    /* no storage, so nothing in it */
  }
};

/** Remove what this tab kept for attempts that have run out. */
const dropExpired = (): void => forgetSecret('');

// --- The answer ------------------------------------------------------------------------------------------------------------
//
// The window posts it to the page that opened it. That link is cut when the provider's page has an opener policy of its own,
// and the page may have been reloaded. So the window can also end up on a page of ours, which offers the answer to the other
// tabs of this address over a channel that only they hear. The tab that waits for it takes it, finishes with the server and
// says so there.

const CHANNEL = 'ds.connector-sign-in';
/** A tab took the answer. */
const TAKEN = 'taken';
/** The attempt is over: how it went, in words. */
const ENDED = 'ended';
/** A page that keeps a secret has just loaded: a window that still has an answer offers it again. */
const WAITING = 'waiting';
/** A window that could not close brings its answer a second time, within this. */
const REPEAT_MS = 60_000;

/** What a sign-in window comes back with. `attempt`: the name of the attempt it belongs to. */
export type SignInReturn = ({ grant: string } | { error: string }) & { attempt?: string };

/** How a sign-in went, for the person. */
export interface SignInWords {
  connected: boolean;
  title: string;
  message?: string;
}

const readAnswer = (data: unknown): SignInReturn | null => {
  const { type, grant, error, attempt } = (data ?? {}) as Record<string, unknown>;
  if (type !== ANSWER) return null;
  const whose = isSignInToken(attempt) ? { attempt } : {};
  if (isSignInToken(grant)) return { grant, ...whose };
  return { error: typeof error === 'string' && error ? error : 'callback_failed', ...whose };
};

const openChannel = (): BroadcastChannel | null => {
  try {
    return new BroadcastChannel(CHANNEL);
  } catch {
    return null; // an old browser: the window that opened the other one still hears it
  }
};
const tell = (message: { type: string; attempt?: string; words?: SignInWords }): void => {
  const channel = openChannel();
  channel?.postMessage(message);
  channel?.close();
};

/** The secrets this page waits with. */
const waitedFor = new Set<string>();
/** How the attempts of this page ended, for a window that asks again. */
const endings = new Map<string, SignInWords>();

/**
 * Wait for the answer to one attempt: from the window it opened, or from anywhere when it carries the attempt's name. `take`
 * is called once at most, and closes `popup` itself. Whoever takes the answer ends the attempt with `endAttempt`. Returns what
 * stops the waiting.
 */
export const waitForAnswer = (secret: string, popup: Window | null, take: (back: SignInReturn) => void): (() => void) => {
  const channel = openChannel();
  const listening = new AbortController();
  let taken = false;
  waitedFor.add(secret);
  const stop = () => {
    waitedFor.delete(secret);
    window.clearTimeout(timer);
    listening.abort();
    channel?.close();
  };
  let timer = window.setTimeout(() => {
    stop();
    forgetSecret(secret);
  }, KEPT_FOR_MS);

  const hear = async (data: unknown, source: MessageEventSource | null) => {
    const back = readAnswer(data);
    if (!back) return;
    // An answer without a name is only believed from the window this attempt opened.
    if (back.attempt ? back.attempt !== (await signInChallenge(secret)) : !popup || source !== popup) return;
    if (listening.signal.aborted) return;
    void signInChallenge(secret).then((attempt) => {
      tell({ type: TAKEN, attempt });
      const words = endings.get(secret);
      if (words) tell({ type: ENDED, attempt, words });
    });
    if (taken) return;
    taken = true;
    window.clearTimeout(timer);
    timer = window.setTimeout(stop, REPEAT_MS);
    try {
      if (source !== popup) (source as Window | null)?.close?.();
    } catch {
      /* it closes itself */
    }
    take(back);
  };
  window.addEventListener('message', (e) => void hear(e.data, e.source), { signal: listening.signal });
  if (channel) channel.onmessage = (e: MessageEvent) => void hear(e.data, null);
  return stop;
};

/** The attempt is over: its secret is forgotten, and a window that could not close hears how it went. */
export const endAttempt = (secret: string, words?: SignInWords): void => {
  forgetSecret(secret);
  if (!words) return;
  endings.set(secret, words);
  void signInChallenge(secret).then((attempt) => tell({ type: ENDED, attempt, words }));
};

/**
 * After a load: wait for the answers to the attempts this tab started before, whose windows may still be at the provider. Asks
 * for them too, as a window can have come back while the tab was gone. Returns what stops the waiting.
 */
export const resumeWaiting = (which: (one: KeptSecret) => boolean, take: (back: SignInReturn, mine: KeptSecret) => void): (() => void) => {
  dropExpired();
  const stranded = keptSecrets().filter((one) => !one.whole && !waitedFor.has(one.secret) && which(one));
  const stops = stranded.map((mine) => waitForAnswer(mine.secret, null, (back) => take(back, mine)));
  if (stops.length) tell({ type: WAITING });
  return () => stops.forEach((stop) => stop());
};

/**
 * Offer the answer this window came back with to the tab that waits for it, and to the page that opened this window, at our own
 * addresses only. Offered again whenever a tab loads that waits for one. Returns what stops it.
 */
export const offerAnswer = (back: SignInReturn, origins: readonly string[], on: { taken: () => void; ended: (words: SignInWords) => void }): (() => void) => {
  const channel = openChannel();
  const offer = () => {
    const message = { type: ANSWER, ...back };
    channel?.postMessage(message);
    const opener = window.opener as Window | null;
    if (!opener || opener === window) return;
    for (const origin of origins) {
      try {
        opener.postMessage(message, origin);
      } catch {
        /* the opener is gone */
      }
    }
  };
  if (channel) {
    channel.onmessage = (e: MessageEvent) => {
      const { type, attempt, words } = (e.data ?? {}) as { type?: string; attempt?: string; words?: SignInWords };
      // The tab that asks hears the channel. The window that opened this one may be somebody else's page by now.
      if (type === WAITING) return channel.postMessage({ type: ANSWER, ...back });
      if (!back.attempt || attempt !== back.attempt) return;
      if (type === TAKEN) on.taken();
      if (type === ENDED && words) on.ended(words);
    };
  }
  offer();
  return () => channel?.close();
};

/**
 * Finish an attempt in one tab only. A copy of the tab has a copy of the secret and hears the same answer: the first one to
 * take it finishes, and the other one gets null once that is done. Without locks both ask, and the server lets one through.
 */
export const inOneTab = async <T>(secret: string, finish: () => Promise<T>): Promise<T | null> => {
  const locks = navigator.locks as LockManager | undefined;
  if (!locks) return finish();
  const name = `${CHANNEL}.${await signInChallenge(secret)}`;
  /** Whether no other tab was here before. Held from then on for as long as this page lives. */
  const first = () =>
    new Promise<boolean>((resolve) => {
      void locks.request(`${name}.done`, { ifAvailable: true }, (lock) => {
        resolve(!!lock);
        return lock && new Promise(() => undefined);
      });
    });
  return locks.request(name, async () => ((await first()) ? finish() : null));
};
