// The sign-in window of an account connector (Google, GitHub): the one way this app opens it, waits for its answer,
// finishes the sign-in with the server and notices that the person closed it. The Connectors page, the GitHub cards in
// chat, the account page and the mail tile all use this.
//
// Every page gets this only when there is something for it to do (services/signInReturns.ts).
//
// Five rules it keeps:
//   - The window opens inside the click. A browser blocks window.open after a request has been awaited, so it is
//     reserved first and sent to the provider once the server has answered.
//   - Only this attempt can finish it. The window comes back with a grant, and nothing is linked until the server gets
//     that grant from the signed-in person together with the secret made here. The secret stays in this tab
//     (services/signInSecret.ts, which also says how the answer finds it).
//   - The answer is known by its attempt or by the window it comes from, not by its origin: the provider returns to the
//     registered API callback, which can be on another DreamStream host.
//   - `popup.closed` is a hint. It is also true while the window stands at a provider whose page cuts it off from this
//     one. So the page is told that the window looks closed, and an answer that still arrives is finished (`finishLate`).
//     It is not polled: reading it while the window shows the provider's page makes Chrome log a warning on every read.
//     It is read once, when the person comes back to this page.
//   - A page that has waited long enough stops waiting and leaves the window alone: the person may be typing a password in it.

import { completeSignIn, fetchConnections, type SignInStart } from './connectorsApi';
import { openWithoutSecrets } from './signInKept';
import { broughtBack, broughtIsKnown, loaded, passOn, tellSignInReturned } from './signInReturns';
import {
  endAttempt,
  forgetSecret,
  inOneTab,
  keepSecret,
  keptSecrets,
  newSignInSecret,
  offerAnswer,
  resumeWaiting,
  signInChallenge,
  waitForAnswer,
  type KeptSecret,
  type SignInReturn,
  type SignInWords
} from './signInSecret';

export { onSignInReturned, takeSignInReturn } from './signInReturns';
export type { SignInReturn, SignInWords } from './signInSecret';

/** A late answer from the window gets this long to arrive before a window that looks closed is reported as closed. */
export const CLOSED_GRACE_MS = 700;

export type SignInProvider = 'google' | 'github';

interface Provider {
  name: string;
  origin: string;
  /** How long the page waits. The server takes an answer for ten minutes, so there is still time to finish after it. */
  patienceMs: number;
}

const PROVIDERS: Record<SignInProvider, Provider> = {
  google: { name: 'Google', origin: 'https://accounts.google.com', patienceMs: 3 * 60_000 },
  github: { name: 'GitHub', origin: 'https://github.com', patienceMs: 5 * 60_000 }
};

export type SignInResult =
  /** The sign-in came to an end. `error` can come with `connected`: some services were linked, some were not. */
  | { kind: 'answered'; connected?: string; error?: string }
  /** A copy of this tab has finished it and says how it went. The list of connections is up to date by now. */
  | { kind: 'elsewhere' }
  /** The window looks closed and has not answered. An answer that still comes is finished all the same, see onSignInReturned. */
  | { kind: 'closed' }
  /** The page has waited long enough. The window is still there and can be finished, which the page says (`stillOpen`). */
  | { kind: 'timed_out' }
  /** `cancel()` or `leave()` was called, or the page is leaving for the provider's own (the window was blocked). */
  | { kind: 'cancelled' };

type Answered = Extract<SignInResult, { kind: 'answered' }>;

/** Nobody said how it ended: the server did not answer. */
export const NO_ANSWER = 'no_answer';
/**
 * The account may be linked all the same, and only the list of connections knows. That is so for an "expired" answer too in a
 * browser without locks: a copy of this tab may have used it (`inOneTab`).
 */
export const mayBeLinked = (error?: string): boolean => error === NO_ANSWER || (error === 'invalid_or_expired_state' && !('locks' in navigator));

export interface SignInAttempt {
  /** The browser refused the window: `go` will take this whole page to the provider instead. */
  readonly blocked: boolean;
  /** What the server must be told when it is asked for the provider's address. */
  start(): Promise<SignInStart>;
  /** Send the window to the provider's sign-in. Throws, and ends the attempt, for any address that is not the provider's. */
  go(authorizationUrl: string): void;
  /** Close the window and stop waiting. Safe to call at any time, also after the end; too late once the window answered. */
  cancel(): void;
  /** The place that waits goes away. A window that is at the provider stays open, and the app finishes its answer. */
  leave(): void;
  /** How it ended. Settles once and never rejects. */
  readonly result: Promise<SignInResult>;
}

/** The one request that links the account. Its answer is the only word on how the sign-in went. */
const finishWithServer = async (grant: string, secret: string): Promise<Answered> => {
  // Until now a page that loads again could finish it. From now on it has nothing left to send twice.
  forgetSecret(secret);
  broughtIsKnown();
  try {
    const { connected, error } = await completeSignIn(grant, secret);
    return { kind: 'answered', ...(connected.length ? { connected: connected.join(',') } : {}), ...(error ? { error } : {}) };
  } catch (err) {
    const { status, code } = err as { status?: number; code?: string };
    return { kind: 'answered', error: !status || status >= 500 ? NO_ANSWER : code || 'callback_failed' };
  }
};

/** Finish the sign-in with the answer it got, and end the attempt. Null: a copy of this tab has done it. */
const finishAttempt = async (back: SignInReturn, { secret, provider }: KeptSecret): Promise<Answered | null> => {
  const end: Answered | null = 'error' in back ? { kind: 'answered', error: back.error } : await inOneTab(secret, () => finishWithServer(back.grant, secret));
  endAttempt(secret, end ? wordsFor(end, provider) : undefined);
  return end;
};

/** An answer for an attempt whose page has stopped waiting: the app finishes it, and says how it went. */
const finishLate = (back: ReceivedSignIn): void => {
  if (!passOn(back)) void finishSignInReturn(back, true);
};

/** Open the provider's sign-in window. Call it inside the click, before anything is awaited. */
export const openSignIn = (provider: SignInProvider): SignInAttempt => {
  const { name, origin, patienceMs } = PROVIDERS[provider];
  const popup = openWithoutSecrets(() => window.open('', '_blank', 'popup=yes,width=520,height=700'));
  if (popup?.document.body) {
    popup.document.title = `Connect to ${name}`;
    popup.document.body.textContent = `Opening ${name}…`;
  }
  // An attempt that took this whole page with it is over once the page starts another one.
  for (const one of keptSecrets()) if (one.whole) forgetSecret(one.secret);
  const mine: KeptSecret = { secret: newSignInSecret(), provider, at: Date.now(), ...(popup ? {} : { whole: true }) };

  let resolve!: (result: SignInResult) => void;
  const result = new Promise<SignInResult>((r) => {
    resolve = r;
  });
  const watching = new AbortController();
  /** The caller has been told how it ended, or is about to be. */
  let over = false;
  let atProvider = false;
  let grace: number | undefined;

  const closePopup = () => {
    try {
      popup?.close();
    } catch {
      /* already gone */
    }
  };
  const settle = () => {
    over = true;
    watching.abort();
    window.clearTimeout(grace);
    window.clearTimeout(patience);
  };
  const stopWaiting = waitForAnswer(mine.secret, popup, (back) => {
    closePopup();
    if (over) return finishLate({ ...back, mine });
    settle();
    void finishAttempt(back, mine).then((end) => resolve(end ?? { kind: 'elsewhere' }));
  });
  /** The caller has waited long enough. The secret stays, for an answer that is still on its way. */
  const letGo = (end: SignInResult) => {
    if (over) return;
    settle();
    resolve(end);
  };
  const cancel = () => {
    if (over) return;
    settle();
    stopWaiting();
    forgetSecret(mine.secret);
    closePopup();
    resolve({ kind: 'cancelled' });
  };

  const onReturn = () => {
    if (!popup || document.visibilityState !== 'visible') return;
    window.clearTimeout(grace);
    grace = window.setTimeout(() => {
      if (popup.closed) letGo({ kind: 'closed' });
    }, CLOSED_GRACE_MS);
  };
  const patience = window.setTimeout(() => letGo({ kind: 'timed_out' }), patienceMs);
  window.addEventListener('focus', onReturn, { signal: watching.signal });
  document.addEventListener('visibilitychange', onReturn, { signal: watching.signal });

  return {
    blocked: !popup,
    result,
    start: async () => ({ browserChallenge: await signInChallenge(mine.secret), ...(popup ? {} : { wholePage: true }) }),
    cancel,
    leave: () => (atProvider ? letGo({ kind: 'cancelled' }) : cancel()),
    go: (authorizationUrl) => {
      if (over) return;
      let target: URL | null = null;
      try {
        target = new URL(authorizationUrl);
      } catch {
        /* not an address at all */
      }
      if (!target || target.origin !== origin) {
        cancel();
        throw new Error(`Could not open the ${name} sign-in page.`);
      }
      const kept = keepSecret(mine);
      if (popup) {
        atProvider = true;
        popup.location.href = target.href;
        return;
      }
      if (!kept) {
        cancel();
        throw new Error(`Your browser blocked the ${name} window. Allow pop-ups for this site, then connect again.`);
      }
      stopWaiting();
      window.location.assign(target.href);
      letGo({ kind: 'cancelled' });
    }
  };
};

// --- Answers that reach the app without a page that waits for them ---------------------------------------------------------

/** An answer this tab can finish: `mine` is the attempt it belongs to, when that is known already. */
export type ReceivedSignIn = SignInReturn & { mine?: KeptSecret };

/** The attempt of this tab that an answer in its address belongs to. Without a name it can only be one that took the page along. */
const attemptOf = async ({ attempt }: SignInReturn): Promise<KeptSecret | undefined> => {
  const kept = keptSecrets();
  if (!attempt) return kept.find((one) => one.whole);
  for (const one of kept) if ((await signInChallenge(one.secret)) === attempt) return one;
  return undefined;
};

/** How long another tab has to take the answer this window brings. */
export const ANSWER_MS = 2000;
/** Longer than the tab that took it waits for the server. */
const END_MS = 50_000;

/**
 * Receive every sign-in answer that no page waits for, from when the app starts (watchSignIns in signInReturns.ts). `finish`
 * gets the ones this tab has to finish (finishSignInReturn): it went to the provider itself, or it was reloaded while its
 * window was there. When this page is the sign-in window, the answer goes to the tab that waits for it and the window closes;
 * `say` gets the words for a window that the browser does not let close. An answer that nobody takes is for `finish` too.
 * `origins`: our own addresses, where a page that opened this window may be. Returns what stops it.
 */
export const receiveSignIns = (origins: readonly string[], finish: (back: ReceivedSignIn) => void, say: (words: SignInWords) => void): (() => void) => {
  const stops = [resumeWaiting(() => true, (back, mine) => finish({ ...back, mine }))];

  let on = true;
  let timer: number | undefined;
  const back = broughtBack();
  if (back) {
    void attemptOf(back).then((mine) => {
      if (!on) return;
      if (mine) return finish({ ...back, mine }); // still kept here, until it is finished
      broughtIsKnown();
      // Once this window has said how it went it is an ordinary page of the app, and the person may be working in it.
      let said = false;
      let linked = false;
      timer = window.setTimeout(() => {
        said = true;
        finish(back);
      }, ANSWER_MS);
      stops.push(
        offerAnswer(back, origins, {
          taken: () => {
            window.clearTimeout(timer);
            timer = window.setTimeout(() => say(wordsFor({ kind: 'answered', error: NO_ANSWER })), END_MS);
            if (!said) window.close();
          },
          ended: (words) => {
            window.clearTimeout(timer);
            // A copy of the tab that was too late cannot take back what the first one said.
            if (!linked) say(words);
            linked ||= words.connected;
          }
        })
      );
    });
  }
  return () => {
    on = false;
    window.clearTimeout(timer);
    for (const stop of stops) stop();
  };
};

/** Finish a sign-in that no page waited for, and say in plain words how it went. Null: a copy of this tab did, and says so. */
export const finishSignInReturn = async (back: ReceivedSignIn, signedIn: boolean): Promise<SignInWords | null> => {
  const mine = back.mine ?? (await attemptOf(back));
  if (!mine || !signedIn) broughtIsKnown(); // nothing will be sent
  if ('grant' in back && !(mine && signedIn)) {
    const message = mine ? 'You are signed out here. Sign in, then connect again.' : 'This tab did not start the sign-in. Connect again from where you started.';
    const words = { connected: false, title: NOTHING_CONNECTED, message };
    if (mine) endAttempt(mine.secret, words);
    return words;
  }
  if (!mine) return wordsFor({ kind: 'answered', error: 'error' in back ? back.error : undefined });
  const end = await finishAttempt(back, mine);
  broughtIsKnown();
  tellSignInReturned({ provider: mine.provider, linked: !end || !!end.connected || mayBeLinked(end.error) });
  if (!end) return null;
  if (end.error !== NO_ANSWER && mayBeLinked(end.error)) {
    const now = (await fetchConnections().catch(() => [])).filter(
      (one) => one.authType === 'user_oauth' && (one.connectorId === 'github') === (mine.provider === 'github') && (one.status === 'connected' || one.status === 'syncing')
    );
    if (now.length) return { connected: true, title: `${connectedName(now.map((one) => one.connectorId).join(','))} connected`, message: 'If something is missing, connect it again.' };
  }
  return wordsFor(end, mine.provider);
};

// --- Words ----------------------------------------------------------------------------------------------------------

const sentence = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}${/[.!?]$/.test(words) ? '' : '.'}`;

/** "google_drive" from the server, as words. */
export const connectedName = (ids: string): string => ids.replace(/_/g, ' ').replace(/,/g, ', ').replace(/\bgithub\b/g, 'GitHub');

const NOTHING_CONNECTED = 'Nothing was connected';

/** What a page says when it stops waiting for a window that is still open. */
export const stillOpen = (provider: SignInProvider): string =>
  `This page has stopped waiting for ${PROVIDERS[provider].name}. You can still finish in the window that opened, and the account is connected then.`;

/** What a page says when a copy of its tab has finished the sign-in. */
export const FINISHED_ELSEWHERE = 'Another tab has finished this sign-in and says how it went.';

/** What is said beside the button when its sign-in ended without an answer there. */
export const signInNotice = ({ kind }: SignInResult, provider: SignInProvider): string | null =>
  kind === 'timed_out' ? stillOpen(provider) : kind === 'elsewhere' ? FINISHED_ELSEWHERE : kind === 'cancelled' ? 'Sign-in cancelled. Nothing was connected.' : null;

/** How a sign-in ended, for a notice. */
const wordsFor = ({ connected, error }: Answered, provider?: SignInProvider): SignInWords => {
  const message = error ? sentence(signInProblem(error, provider)) : undefined;
  if (connected) return { connected: true, title: `${connectedName(connected)} connected`, message };
  return { connected: false, title: error === NO_ANSWER ? 'The sign-in may not have finished' : NOTHING_CONNECTED, message };
};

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

loaded.signIn = { mayBeLinked, openSignIn, signInNotice, signInProblem };
