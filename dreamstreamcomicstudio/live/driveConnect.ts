/**
 * Connecting Google Drive: what happens between the consent window and "connected". Loaded by driveUpload.ts when there is
 * a window to wait for, so the first load of Stream Studio goes without it. The window itself is opened there, in the click.
 *
 * The popup comes back with a grant, and nothing is connected until this page finishes the sign-in with it and the secret
 * it made for this attempt (services/signInSecret.ts). A popup can look closed while it stands at Google, so an answer that
 * comes after connect() gave up, or after this page was reloaded, is finished too: the shared status then says so, and a
 * failure is said by the app.
 */

import {
  endAttempt,
  forgetSecret,
  inOneTab,
  keepSecret,
  newSignInSecret,
  resumeWaiting,
  signInChallenge,
  waitForAnswer,
  type SignInReturn,
} from '@/services/signInSecret';
import { apiCall, closeQuietly, DRIVE_CONNECTOR_ID, DriveError, driveErrorMessage, errorFromApi, freshStatus, getDriveStatus, requireToken, sayLateFailure, type DriveStatus } from './driveUpload';

const isGoogleConsentUrl = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'accounts.google.com';
  } catch {
    return false;
  }
};

function popupClosed(popup: Window): boolean {
  try {
    return popup.closed;
  } catch {
    return true;
  }
}

/**
 * Wait for the consent window: its answer, or null when it looks closed. An answer after that is finished late. `stop` ends
 * the attempt: nothing is waited for any more.
 */
function waitForConsent(popup: Window, secret: string, opts: { signal?: AbortSignal; timeoutMs?: number }): { answer: Promise<SignInReturn | null>; stop: () => void } {
  let stop!: () => void;
  const answer = new Promise<SignInReturn | null>((resolve, reject) => {
    let settled = false;
    let grace: ReturnType<typeof setTimeout> | undefined;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
      opts.signal?.removeEventListener('abort', onAbort);
      clearTimeout(grace);
      clearTimeout(timeout);
      fn();
    };
    const stopWaiting = waitForAnswer(secret, popup, (back) => {
      closeQuietly(popup);
      if (settled) finishLate(back, secret);
      else settle(() => resolve(back));
    });
    // Back on our page: the user finished, or gave up and closed the window. We don't poll
    // popup.closed (Google's consent page makes Chrome log a COOP warning on every read);
    // instead give a late answer a beat, then look once.
    const onReturn = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(grace);
      grace = setTimeout(() => {
        if (popupClosed(popup)) settle(() => resolve(null));
      }, 900);
    };
    stop = () => {
      closeQuietly(popup);
      stopWaiting();
      forgetSecret(secret);
      settle(() => resolve(null));
    };
    const onAbort = () => {
      settle(() => reject(new DriveError('aborted')));
      stop();
    };
    const timeout = setTimeout(() => settle(() => resolve(null)), opts.timeoutMs ?? 5 * 60_000);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    if (opts.signal?.aborted) onAbort();
    else opts.signal?.addEventListener('abort', onAbort, { once: true });
  });
  return { answer, stop };
}

/** Google's address for this attempt, from the server. */
async function consentUrl(secret: string, signal: AbortSignal): Promise<string> {
  const { status, data } = await apiCall(await requireToken(), `/api/connectors/${DRIVE_CONNECTOR_ID}/connect`, {
    method: 'POST',
    body: { browserChallenge: await signInChallenge(secret) },
    signal,
  });
  const url = data?.authorizationUrl;
  if (status !== 200 || typeof url !== 'string') throw errorFromApi(status, data);
  if (!isGoogleConsentUrl(url)) throw new DriveError('server', 'Unexpected sign-in address from the server — try again.');
  return url;
}

/** connectDrive() in driveUpload.ts, once the window is open. */
export async function connect(popup: Window, opts: { signal?: AbortSignal; timeoutMs?: number }): Promise<DriveStatus> {
  const secret = newSignInSecret();
  // From the start: the person can close the window before the server has given the address.
  const { answer, stop } = waitForConsent(popup, secret, opts);
  const asking = new AbortController();
  try {
    const url = await Promise.race([consentUrl(secret, asking.signal), answer.then(() => null)]);
    if (!url || popupClosed(popup)) throw new DriveError('consent_closed', 'Google Drive isn’t connected — the sign-in window was closed.');
    popup.location.href = url;
  } catch (e) {
    asking.abort();
    stop();
    throw e;
  }
  keepSecret({ secret, provider: 'google', at: Date.now() });
  const back = await answer;
  if (back) return finishConnect(back, secret);
  const s = await freshStatus();
  if (s.connected && !s.expired) return s;
  throw new DriveError('consent_closed');
}

/** What the server says when the sign-in is finished: Drive is connected, or why not. */
interface Finished {
  connected?: boolean;
  /** It connected other Google services: the app started it in this tab, and it was not about Drive. */
  other?: boolean;
  /** A copy of this tab has finished it, and says how it went. */
  elsewhere?: boolean;
  error?: string;
  /** The request itself failed. The answer may have been lost on its way back, so the status decides. */
  failed?: unknown;
}

async function finishConsent(grant: string, secret: string): Promise<Finished> {
  try {
    const { status, data } = await apiCall(await requireToken(), '/api/connectors/oauth/complete', { method: 'POST', body: { grant, secret } });
    if (status !== 200) throw errorFromApi(status, data);
    const linked: unknown[] = Array.isArray(data?.connected) ? data.connected : [];
    const connected = linked.includes(DRIVE_CONNECTOR_ID);
    return {
      connected,
      other: !connected && linked.length > 0,
      error: typeof data?.error === 'string' ? data.error : undefined,
    };
  } catch (failed) {
    return { failed };
  }
}

/** Finish with the window's answer. Resolves with the fresh status once Drive is connected; throws why it is not. */
async function finishConnect(back: SignInReturn, secret: string): Promise<DriveStatus> {
  forgetSecret(secret);
  // Null: a copy of this tab has finished it, and says how it went. Here the status decides.
  const end: Finished | null = 'error' in back ? { error: back.error } : await inOneTab(secret, () => finishConsent(back.grant, secret));
  if (end?.other) {
    endAttempt(secret, { connected: true, title: 'Google connected' });
    return getDriveStatus();
  }
  try {
    const status = await connectedStatus(end ?? { elsewhere: true });
    endAttempt(secret, { connected: true, title: 'Google Drive connected' });
    return status;
  } catch (e) {
    if (end) endAttempt(secret, { connected: false, title: 'Google Drive was not connected', message: driveErrorMessage(e) });
    throw e;
  }
}

/** The status after an answer, or the reason why Drive is not connected. */
async function connectedStatus({ connected, elsewhere, error, failed }: Finished): Promise<DriveStatus> {
  const s = await freshStatus(connected);
  if (s.connected && !s.expired) return s;
  if (s.connected && s.expired) {
    throw new DriveError('reconnect', 'Google Drive connected without permission to save files. Connect again and leave the Drive box ticked on Google’s screen.');
  }
  if (failed) throw failed;
  if (error === 'missing_permissions') {
    throw new DriveError('reconnect', 'Google Drive needs permission to save files. Connect again and leave the Drive box ticked on Google’s screen.');
  }
  if (error) throw new DriveError(/access_denied/i.test(error) ? 'consent_declined' : 'server', error === 'no_credentials' ? new DriveError('unavailable').message : undefined);
  if (elsewhere) throw new DriveError('server', 'Another tab has finished this sign-in and says how it went.');
  throw new DriveError('server', 'Google answered, but whether Drive is connected could not be checked. Try again in a moment.');
}

/** Nobody waits for this one any more: the shared status shows that Drive is connected, and the app says why it is not. */
const finishLate = (back: SignInReturn, secret: string): void => void finishConnect(back, secret).catch(sayLateFailure);

/** After a load: wait for the consent windows this tab had open before. */
export const resume = (): void =>
  void resumeWaiting(
    (one) => one.provider === 'google',
    (back, { secret }) => finishLate(back, secret),
  );
