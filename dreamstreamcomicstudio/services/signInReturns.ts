// What the app carries of account sign-ins: a look for something to do. The sign-in code itself (connectorSignIn.ts) is loaded
// when there is something: an answer in the address, a secret this tab keeps, or an answer that comes after its page stopped
// waiting. So this stays small and has only types from there.

import type { ReceivedSignIn } from './connectorSignIn';
import { holdAnswers, keepsSignIn } from './signInKept';
import type { SignInReturn, SignInWords } from './signInSecret';

/** Read what a sign-in left in the address, once: it leaves the address bar at once, before anything is done with it. */
export const takeSignInReturn = (): SignInReturn | null => {
  const { hash, pathname, search } = window.location;
  const params = new URLSearchParams(hash.slice(1));
  const [grant, error, attempt] = ['grant', 'error', 'attempt'].map((name) => params.get(`connector_${name}`));
  if (!grant && !error) return null;
  window.history.replaceState(window.history.state, '', pathname + search);
  return { ...(grant ? { grant } : { error: error! }), ...(attempt ? { attempt } : {}) };
};

/** What this page came back with, until it is known whose it is. Outside the call: the app may be set up twice. */
let brought: SignInReturn | null = null;
export const broughtBack = (): SignInReturn | null => (brought ??= takeSignInReturn());
export const broughtIsKnown = (): void => void (brought = null);

type Finish = (back: ReceivedSignIn) => void;
let finishLate: Finish | null = null;
/** An answer that came after its page stopped waiting, for the app to finish. False: no app is here to do it. */
export const passOn = (back: ReceivedSignIn): boolean => {
  finishLate?.(back);
  return !!finishLate;
};

type SignInCode = typeof import('./connectorSignIn');
/**
 * The sign-in code, once it is here (it puts itself in). A window has to open inside the click, so whoever draws the button
 * imports connectorSignIn.ts, and what only passes the click on (useGithubConnect.ts) finds it here.
 */
export const loaded: { signIn?: Pick<SignInCode, 'mayBeLinked' | 'openSignIn' | 'signInProblem' | 'stillOpen'> } = {};

/** An answer does not come twice, so a download that fails is tried once more. */
const signInCode = () => {
  const load = () => import('./connectorSignIn');
  return load().catch(() => new Promise((resolve) => setTimeout(resolve, 1000)).then(load));
};
const NOT_LOADED: SignInWords = { connected: false, title: 'Nothing was connected', message: 'A part of DreamStream did not load. Connect again in a moment.' };

/** Receive every sign-in answer that no page waits for, for as long as the app is up (receiveSignIns in connectorSignIn.ts). */
export const watchSignIns = (origins: readonly string[], finish: Finish, say: (words: SignInWords) => void): (() => void) => {
  finishLate = finish;
  const back = broughtBack();
  let stop = (): void => undefined;
  if (back || keepsSignIn()) {
    let on = true;
    const handOn = holdAnswers();
    stop = () => {
      on = false;
      handOn();
    };
    void signInCode().then(
      ({ receiveSignIns }) => {
        if (!on) return;
        stop = receiveSignIns(origins, finish, say);
        handOn();
      },
      () => {
        if (!on || !back) return;
        broughtIsKnown();
        finish(back); // which says that it did not load
      }
    );
  }
  return () => {
    finishLate = null;
    stop();
  };
};

/** Finish a sign-in that no page waited for. Says how it went, or null when a copy of this tab finished it and says so. */
export const finishReturn = (back: ReceivedSignIn, signedIn: boolean): Promise<SignInWords | null> =>
  signInCode().then(
    ({ finishSignInReturn }) => finishSignInReturn(back, signedIn),
    () => NOT_LOADED
  );

const RETURNED = 'dreamstream:connector-sign-in-returned';
export const tellSignInReturned = (): void => void window.dispatchEvent(new CustomEvent(RETURNED));
/** Hear that a sign-in no page waited for has linked an account. Returns the unsubscribe. */
export const onSignInReturned = (listener: () => void): (() => void) => {
  window.addEventListener(RETURNED, listener);
  return () => window.removeEventListener(RETURNED, listener);
};
