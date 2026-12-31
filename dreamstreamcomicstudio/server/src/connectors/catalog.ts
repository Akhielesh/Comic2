// ============================================================================
// Client-facing connector catalog
// ============================================================================
//
// Merges code-defined connector metadata (the registry) with DB enablement/config
// and reports whether each connector is actually CONFIGURED (OAuth client present /
// API key available), so the UI can show "Available" vs "Unavailable" honestly.
// `oauthReady` is the narrower answer: the provider's sign-in window can open here. A
// connector that also takes the user's own token is configured without it.
// ============================================================================

import { connectorRegistry } from './registry.js';
import { getCatalogState } from './store.js';
import type { AccountConnector, ConnectorAuthType, ConnectorCapabilities, ConnectorCategory } from './types.js';

export interface ClientCatalogEntry {
  id: string;
  displayName: string;
  description: string;
  icon: string;
  category: ConnectorCategory;
  authType: ConnectorAuthType;
  providerGroup?: 'google';
  requiredScopes: string[];
  capabilities: ConnectorCapabilities;
  userProvidesKey: boolean;
  /** Whether the connector can actually be connected in this deployment. */
  configured: boolean;
  /** Whether its sign-in window can open here. False for a connector that only takes a key. */
  oauthReady: boolean;
  docsUrl?: string;
}

const isOAuthReady = (connector: AccountConnector): boolean =>
  connector.metadata.authType === 'user_oauth' && (connector.oauthReady?.() ?? false);

const isConfigured = (connector: AccountConnector): boolean => {
  const { apiKeyEnv, userProvidesKey } = connector.metadata;
  if (isOAuthReady(connector)) return true;
  // Otherwise by key: connectable if a shared platform key exists OR the user supplies their own.
  const sharedPresent = Boolean(apiKeyEnv && (process.env[apiKeyEnv] || '').trim());
  return sharedPresent || Boolean(userProvidesKey);
};

export const buildClientCatalog = async (): Promise<ClientCatalogEntry[]> => {
  const state = await getCatalogState().catch(() => new Map());
  return connectorRegistry
    .list()
    .map((c) => {
      const m = c.metadata;
      const row = state.get(m.id);
      return {
        id: m.id,
        displayName: m.displayName,
        description: m.description,
        icon: m.icon,
        category: m.category,
        authType: m.authType,
        providerGroup: m.providerGroup,
        requiredScopes: m.requiredScopes,
        capabilities: m.capabilities,
        userProvidesKey: Boolean(m.userProvidesKey),
        configured: isConfigured(c),
        oauthReady: isOAuthReady(c),
        docsUrl: m.docsUrl,
        enabled: row?.enabled ?? true
      };
    })
    .filter((e) => e.enabled)
    .map(({ enabled, ...rest }) => rest);
};
