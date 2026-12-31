// Linking a GitHub account, once for the whole app: the card in a chat, the Connectors page and the account page all
// connect through this hook, by the sign-in window or with a token the person made on GitHub.
//
// It reads who is linked when it mounts, after a sign-in, and when another place on the page links or unlinks an account.
// Never on a timer. A token passes through `connectWithToken` once and is not kept anywhere here.

import { useCallback, useEffect, useRef, useState } from 'react';
import { GITHUB_CONNECTOR_ID } from '../../shared/github';
import { connectConnector, disconnectConnection, fetchCatalog, fetchConnections, type CatalogEntry, type ConnectionSummary } from '../../services/connectorsApi';
import type { SignInAttempt } from '../../services/connectorSignIn';
import { loaded, onSignInReturned } from '../../services/signInReturns';
import { userFacingErrorMessage } from '../../services/apiErrors';

export type GithubLink =
  | { state: 'checking' }
  /** The server could not be asked. */
  | { state: 'unknown' }
  /** This server has no GitHub connector. */
  | { state: 'unavailable' }
  | { state: 'off' }
  /** Linked once, but GitHub no longer accepts it: sign in again. */
  | { state: 'expired'; connection: ConnectionSummary }
  | { state: 'linked'; connection: ConnectionSummary };

export interface GithubConnect {
  link: GithubLink;
  /** The sign-in window can open; without it only a token works. */
  oauthReady: boolean;
  /** `window`: the sign-in window is open. `token`: a token was sent. `leaving`: the account is being unlinked. */
  busy: 'window' | 'token' | 'leaving' | null;
  error: string | null;
  /** How the last sign-in ended when that is not an error: it was cancelled, another tab finished it, or this page stopped waiting. */
  notice: string | null;
  /** Call it inside the click: it opens a window. Resolves with the linked account, or null when nothing was linked. */
  connect: () => Promise<ConnectionSummary | null>;
  connectWithToken: (token: string) => Promise<ConnectionSummary | null>;
  /** Close the sign-in window and stop waiting for it. */
  cancel: () => void;
  disconnect: (connectionId: string) => Promise<boolean>;
  /** Read again who is linked. */
  refresh: () => Promise<GithubLink>;
  /** Whether this account can no longer be used: unlinked, or GitHub stopped accepting it. False when nobody can say. */
  isGone: (connectionId: string) => Promise<boolean>;
}

const LINK_CHANGED = 'dreamstream:github-link-changed';

export const isGithubEntry = (entry: Pick<CatalogEntry, 'id'>): boolean => entry.id === GITHUB_CONNECTOR_ID;
/** An older server does not say whether its window can open: then "configured" is the answer, as for every other one. */
export const signInReady = (entry: CatalogEntry): boolean => entry.oauthReady ?? entry.configured;
const works = (c: ConnectionSummary): boolean => c.status === 'connected' || c.status === 'syncing';
const workingIds = (connections: readonly ConnectionSummary[]): ReadonlySet<string> =>
  new Set(connections.filter((c) => c.connectorId === GITHUB_CONNECTOR_ID && works(c)).map((c) => c.id));

/**
 * The account to use: one that was not working before this attempt, else the working one that was linked last (the rule
 * the tools follow too), else one to sign in to again.
 */
export const pickGithubLink = (connections: readonly ConnectionSummary[], before: ReadonlySet<string> = new Set()): GithubLink => {
  const linkedAt = (c: ConnectionSummary): number => Date.parse(c.linkedAt || '') || 0;
  const mine = connections.filter((c) => c.connectorId === GITHUB_CONNECTOR_ID).sort((a, b) => linkedAt(b) - linkedAt(a));
  const working = mine.filter(works);
  const best = working.find((c) => !before.has(c.id)) ?? working[0];
  if (best) return { state: 'linked', connection: best };
  return mine[0] ? { state: 'expired', connection: mine[0] } : { state: 'off' };
};

/** The account's login on GitHub (`octocat`), which is part of its addresses there. The label is the name the person chose to show. */
export const githubLogin = (connection: Pick<ConnectionSummary, 'accountLabel' | 'accountIdentifier'>): string => connection.accountIdentifier || connection.accountLabel || '';

interface Options {
  /** False: read nothing and do nothing (a preview, or a card that already has its connection). */
  enabled?: boolean;
  /** What the caller has already read, so it is not read twice. */
  known?: { oauthReady: boolean; connections: readonly ConnectionSummary[] };
}

export const useGithubConnect = ({ enabled = true, known }: Options = {}): GithubConnect => {
  const [link, setLink] = useState<GithubLink>(() => (known ? pickGithubLink(known.connections) : { state: 'checking' }));
  const [oauthReady, setOauthReady] = useState(known?.oauthReady ?? false);
  const [busy, setBusy] = useState<GithubConnect['busy']>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const attempt = useRef<SignInAttempt | null>(null);
  const running = useRef(false);
  const working = useRef<ReadonlySet<string>>(workingIds(known?.connections ?? []));
  const catalogRead = useRef(!!known);
  const sender = useRef({});

  const accept = useCallback((connections: readonly ConnectionSummary[], before?: ReadonlySet<string>): GithubLink => {
    const next = pickGithubLink(connections, before);
    working.current = workingIds(connections);
    setLink(next);
    return next;
  }, []);

  const refresh = useCallback(async (): Promise<GithubLink> => {
    try {
      const [catalog, connections] = await Promise.all([catalogRead.current ? null : fetchCatalog(), fetchConnections()]);
      if (catalog) {
        const entry = catalog.find(isGithubEntry);
        if (!entry) {
          setLink({ state: 'unavailable' });
          return { state: 'unavailable' };
        }
        catalogRead.current = true;
        setOauthReady(signInReady(entry));
      }
      return accept(connections);
    } catch {
      // What was known still stands; only a first read that failed has nothing to show.
      setLink((was) => (was.state === 'checking' ? { state: 'unknown' } : was));
      return { state: 'unknown' };
    }
  }, [accept]);

  const readAtStart = enabled && !known;
  useEffect(() => {
    if (readAtStart) void refresh();
  }, [readAtStart, refresh]);

  useEffect(() => {
    if (!enabled) return;
    const onChange = (e: Event) => {
      if ((e as CustomEvent).detail !== sender.current) void refresh();
    };
    window.addEventListener(LINK_CHANGED, onChange);
    const stop = onSignInReturned(({ provider }) => {
      if (provider !== GITHUB_CONNECTOR_ID) return;
      setNotice(null);
      void refresh();
    });
    return () => {
      window.removeEventListener(LINK_CHANGED, onChange);
      stop();
    };
  }, [enabled, refresh]);

  // One click leaves the place that opened the window: the person may still be at work in it, and the app finishes its answer.
  useEffect(() => () => attempt.current?.leave(), []);

  const linked = useCallback((connection: ConnectionSummary): ConnectionSummary => {
    working.current = new Set([...working.current, connection.id]);
    setLink({ state: 'linked', connection });
    setError(null);
    window.dispatchEvent(new CustomEvent(LINK_CHANGED, { detail: sender.current }));
    return connection;
  }, []);

  /** One attempt at a time, with its error said in plain words. */
  const run = useCallback(async <T,>(kind: NonNullable<GithubConnect['busy']>, fallback: string, work: () => Promise<T | null>): Promise<T | null> => {
    if (!enabled || running.current) return null;
    running.current = true;
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      return await work();
    } catch (err) {
      setError(userFacingErrorMessage(err, fallback));
      return null;
    } finally {
      running.current = false;
      setBusy(null);
    }
  }, [enabled]);

  const connect = useCallback(
    () =>
      run('window', 'The GitHub sign-in could not be opened. Try again in a moment.', async () => {
        const before = working.current;
        // Here by now: GithubConnectPanel.tsx, which has the button, brings it along. The account page goes without it until then.
        const { mayBeLinked, openSignIn, signInNotice, signInProblem } = loaded.signIn!;
        const mine = openSignIn('github');
        attempt.current = mine;
        try {
          // The person can also stop, or close the window, before the server has given the address.
          const started = await Promise.race([mine.start().then((start) => connectConnector(GITHUB_CONNECTOR_ID, start)), mine.result]);
          if ('mode' in started) {
            if (started.mode === 'completed') return linked(started.connection);
            mine.go(started.authorizationUrl);
          }
          const end = await mine.result;
          const error = end.kind === 'answered' && end.error;
          if (end.kind === 'elsewhere' || (end.kind === 'answered' && (!error || mayBeLinked(error)))) {
            const now = accept(await fetchConnections(), before);
            // When the server did not say how it ended, only an account that was not working before counts.
            if (now.state === 'linked' && (!error || !before.has(now.connection.id))) return linked(now.connection);
          }
          // Without the window's answer nothing is linked. One that still comes is finished by the app, and `refresh` hears of it.
          if (!mine.blocked) setNotice(signInNotice(end, 'github'));
          if (end.kind !== 'answered') return null;
          const why = error && signInProblem(error, 'github');
          setError(why ? `Couldn’t connect: ${why}` : 'GitHub answered, but the account is not linked yet. Try again.');
          return null;
        } finally {
          mine.cancel();
          if (attempt.current === mine) attempt.current = null;
        }
      }),
    [accept, linked, run]
  );

  const connectWithToken = useCallback(
    (token: string) =>
      run('token', 'GitHub did not accept that token. Check that you copied all of it.', async () => {
        const done = await connectConnector(GITHUB_CONNECTOR_ID, { apiKey: token });
        if (done.mode !== 'completed') throw new Error('The token could not be checked. Try again in a moment.');
        return linked(done.connection);
      }),
    [linked, run]
  );

  const disconnect = useCallback(
    async (connectionId: string): Promise<boolean> =>
      (await run('leaving', 'GitHub could not be disconnected. Try again in a moment.', async () => {
        await disconnectConnection(connectionId);
        window.dispatchEvent(new CustomEvent(LINK_CHANGED, { detail: sender.current }));
        await refresh();
        return true;
      })) === true,
    [refresh, run]
  );

  const cancel = useCallback(() => attempt.current?.cancel(), []);
  const isGone = useCallback(async (connectionId: string): Promise<boolean> => {
    try {
      return !(await fetchConnections()).some((c) => c.id === connectionId && works(c));
    } catch {
      return false;
    }
  }, []);

  return { link, oauthReady, busy, error, notice, connect, connectWithToken, cancel, disconnect, refresh, isGone };
};
