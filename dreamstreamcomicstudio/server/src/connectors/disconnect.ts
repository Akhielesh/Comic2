import { connectorRegistry } from './registry.js';
import { deleteConnection, loadCredentials, type ConnectionRow, type StoredCredentials } from './store.js';
import type { AccountConnector } from './types.js';
import { logger } from '../lib/logger.js';

/**
 * Takes a sign-in back at the provider, best effort: true once it agreed. A token the person made themselves is theirs
 * to keep or delete.
 */
export async function revokeSignIn(connector: AccountConnector, credentials: StoredCredentials): Promise<boolean> {
  if (credentials.tokenType === 'api_key') return false;
  try {
    await connector.revoke({ accessToken: credentials.accessToken, refreshToken: credentials.refreshToken });
    return true;
  } catch (err) {
    logger.warn('connector_revoke_failed', { message: (err as Error)?.message });
    return false;
  }
}

/** A Google grant can back multiple services, including Stream Studio's Drive saving. */
export async function disconnectAccountConnector(connection: ConnectionRow, accountConnections: readonly ConnectionRow[]): Promise<boolean> {
  const connector = connectorRegistry.get(connection.connector_id);
  const group = connector?.metadata.providerGroup;
  const sharesGrant = group && accountConnections.some((other) =>
    other.id !== connection.id &&
    other.auth_type === 'user_oauth' &&
    other.status !== 'disconnected' &&
    other.account_identifier === connection.account_identifier &&
    connectorRegistry.get(other.connector_id)?.metadata.providerGroup === group
  );
  const credentials = connector && connection.auth_type === 'user_oauth' && !sharesGrant
    ? await loadCredentials(connection.id).catch(() => null)
    : null;
  await deleteConnection(connection.id);
  return connector && credentials ? revokeSignIn(connector, credentials) : false;
}
