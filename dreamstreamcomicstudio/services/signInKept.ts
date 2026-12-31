// What every page carries of account sign-ins, Stream Studio included: whether this tab keeps something of one, and a window
// that gets no copy of it. The sign-in code itself (signInSecret.ts and what is built on it) is loaded when it is needed, so
// this stays small and imports nothing.

/** Where a tab keeps the secrets of the attempts under way (signInSecret.ts). */
export const KEPT_KEY = 'ds.connectorSignIn';
/** The name of an answer from a sign-in window. The server's callback page uses it too (server/src/routes/connectors.ts). */
export const ANSWER = 'connector-oauth-result';

/** This tab started a sign-in whose answer may still come. */
export const keepsSignIn = (): boolean => {
  try {
    return !!sessionStorage.getItem(KEPT_KEY);
  } catch {
    return false;
  }
};

/** Open a sign-in window that gets none of the secrets kept here: a new window starts with a copy of this tab's storage. */
export const openWithoutSecrets = (open: () => Window | null): Window | null => {
  let kept: string | null = null;
  try {
    kept = sessionStorage.getItem(KEPT_KEY);
    sessionStorage.removeItem(KEPT_KEY);
  } catch {
    /* no storage, so nothing to copy */
  }
  try {
    return open();
  } finally {
    if (kept) sessionStorage.setItem(KEPT_KEY, kept);
  }
};

/** Keep the answers that reach this page while the code that takes them is loading. Returns what hands them on. */
export const holdAnswers = (): (() => void) => {
  const held: MessageEvent[] = [];
  const hear = (e: MessageEvent) => void (e.data?.type === ANSWER && held.push(e));
  window.addEventListener('message', hear);
  return () => {
    window.removeEventListener('message', hear);
    for (const e of held.splice(0)) window.dispatchEvent(e);
  };
};
