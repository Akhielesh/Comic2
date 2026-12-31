// ============================================================================
// Token lifecycle — valid-access-token resolution with automatic refresh
// ============================================================================
//
// getValidAccessToken is the single source of a usable token for sync/fetch. It:
//   * returns an API key unchanged (api_key connectors)
//   * returns the access token if it is comfortably unexpired
//   * otherwise refreshes via the connector, PERSISTS the new token, and clears any
//     prior error status
//   * on a revoked/expired refresh token, marks the connection 'expired' so the UI
//     shows a "reconnect" prompt — never silently failing.
//
// A refresh token may be single-use (GitHub's is): the first refresh ends it and returns the
// next one. So a connection is refreshed by ONE request at a time and the others wait for its
// token, and a refused refresh looks once more at what is stored, in case another process got
// there first. Connecting again takes its turn in the same line, so a refresh that is still
// under way cannot write an old sign-in over the new one.
// ============================================================================

import { ConnectorAuthError, type AccountConnector, type TokenSet } from './types.js';
import {
  loadCredentials,
  saveCredentials,
  setConnectionStatus,
  type ConnectionRow,
  type StoredCredentials
} from './store.js';

/** Refresh this many ms BEFORE the real expiry to avoid using a token mid-flight. */
const EXPIRY_SKEW_MS = 60_000;

/** How long the other request gets to store its new tokens before ours looks again. */
const REREAD_AFTER_MS = 300;

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The refresh (or the new sign-in) a connection is busy with; answers with the token to use. */
const underWay = new Map<string, Promise<string>>();

const takeTurn = (connectionId: string, work: () => Promise<string>): Promise<string> => {
  const mine = work().finally(() => {
    if (underWay.get(connectionId) === mine) underWay.delete(connectionId);
  });
  underWay.set(connectionId, mine);
  return mine;
};

/** Usable as it is: an API key, a token with time left, or one that may not run out at all. */
const isUsable = (creds: StoredCredentials, connector: AccountConnector): boolean => {
  if (creds.tokenType === 'api_key') return true;
  if (!creds.expiresAt) return connector.tokensMayNotExpire === true;
  return new Date(creds.expiresAt).getTime() - Date.now() > EXPIRY_SKEW_MS;
};

const loadOrExpire = async (connection: ConnectionRow): Promise<StoredCredentials> => {
  const creds = await loadCredentials(connection.id);
  if (creds) return creds;
  await setConnectionStatus(connection.id, 'expired', 'No stored credentials — please reconnect.');
  throw new ConnectorAuthError('no_credentials', 'No stored credentials for this connection');
};

export const getValidAccessToken = async (
  connection: ConnectionRow,
  connector: AccountConnector
): Promise<string> => {
  const creds = await loadOrExpire(connection);
  if (isUsable(creds, connector)) return creds.accessToken;
  return underWay.get(connection.id) ?? takeTurn(connection.id, () => refreshStored(connection, connector));
};

const refreshStored = async (connection: ConnectionRow, connector: AccountConnector): Promise<string> => {
  // Read again: another request may have finished a refresh between our first look and our turn.
  let creds = await loadOrExpire(connection);
  for (let again = false; ; again = true) {
    if (isUsable(creds, connector)) return creds.accessToken;
    if (!creds.refreshToken) {
      await setConnectionStatus(connection.id, 'expired', 'Session expired — please reconnect.');
      throw new ConnectorAuthError('expired', 'Access token expired and no refresh token is on file');
    }
    try {
      const refreshed = await connector.refresh(creds.refreshToken);
      await saveRefreshed(connection, refreshed);
      if (connection.status === 'error' || connection.status === 'expired') {
        await setConnectionStatus(connection.id, 'connected', null);
      }
      return refreshed.accessToken;
    } catch (err) {
      if (!again && err instanceof ConnectorAuthError && err.code === 'invalid_grant') {
        await pause(REREAD_AFTER_MS);
        const latest = await loadCredentials(connection.id);
        if (latest && latest.refreshToken !== creds.refreshToken) {
          creds = latest;
          continue;
        }
      }
      await markReconnectIfAuth(connection, err);
      throw err;
    }
  }
};

/** The old refresh token may be spent by now, so a passing storage fault must not lose the new one. */
const saveRefreshed = async (connection: ConnectionRow, tokens: TokenSet): Promise<void> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await saveCredentials(connection.id, connection.user_id, 'oauth2', tokens);
    } catch (err) {
      if (attempt >= 3) throw err;
      await pause(200 * attempt);
    }
  }
};

/**
 * Stores the tokens of a new sign-in or a pasted key, after any refresh of the old ones has finished. Returns what they
 * replaced, as far as it could be read.
 */
export const replaceCredentials = async (
  connection: Pick<ConnectionRow, 'id'>,
  userId: string,
  tokenType: 'oauth2' | 'api_key',
  tokens: TokenSet
): Promise<StoredCredentials | null> => {
  const before = underWay.get(connection.id);
  let replaced: StoredCredentials | null = null;
  await takeTurn(connection.id, async () => {
    await before?.catch(() => {});
    replaced = await loadCredentials(connection.id).catch(() => null);
    await saveCredentials(connection.id, userId, tokenType, tokens);
    return tokens.accessToken;
  });
  return replaced;
};

/**
 * Translate an auth failure surfaced during a data call (or refresh) into a connection
 * status the UI can act on. Revoked/expired/invalid_grant → 'expired' (reconnect);
 * anything else → 'error'.
 */
export const markReconnectIfAuth = async (connection: ConnectionRow, err: unknown): Promise<void> => {
  if (err instanceof ConnectorAuthError) {
    if (err.code === 'invalid_grant' || err.code === 'revoked' || err.code === 'expired' || err.code === 'no_credentials') {
      await setConnectionStatus(connection.id, 'expired', 'Your connection was revoked or expired — please reconnect.');
      return;
    }
    if (err.code === 'unauthorized') {
      await setConnectionStatus(connection.id, 'expired', 'Authorization is no longer valid — please reconnect.');
      return;
    }
  }
  await setConnectionStatus(connection.id, 'error', `Connection error: ${(err as Error)?.message || 'unknown'}`);
};
