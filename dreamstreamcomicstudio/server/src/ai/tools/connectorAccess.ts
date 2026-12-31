// What every connected-account tool does before it asks a service for anything: find the signed-in person's own
// connection, and say plainly when there is none, when it needs a new sign-in, or when nobody is signed in.

import type { ToolContext, ToolExecResult } from './types.js';
import { GITHUB_CONNECTOR_ID } from '../../../../shared/github.js';
import { connectorRegistry } from '../../connectors/index.js';
import { getActiveConnection, listConnections, type ConnectionRow } from '../../connectors/store.js';
import type { AccountConnector } from '../../connectors/types.js';

export const notConnected = (label: string): ToolExecResult => ({
  content: `No ${label} connection found for this account. Ask the user to connect ${label} in the Connectors section, then try again.`,
  notice: { level: 'info', message: `${label} isn't connected`, fix: `Open Connectors → connect ${label}.` }
});

export const needsAuth = (label: string): ToolExecResult => ({
  content: `The ${label} connection's authorization has expired or was revoked. Ask the user to reconnect ${label} in Connectors.`,
  notice: { level: 'warn', message: `${label} needs reconnect`, fix: `Open Connectors → reconnect ${label}.` }
});

export const signInFirst = (): ToolExecResult => ({
  content: 'This tool reads the signed-in user\'s connected accounts, but no user is signed in this turn.',
  notice: { level: 'info', message: 'Sign in to use connected-account tools' }
});

/**
 * The GitHub account to act as when several are linked: one that works, and of those the one linked last. Never by
 * `updated_at`, which also moves when a repository is taken back or a sign-in runs out.
 */
export const pickGithubConnection = <T extends Pick<ConnectionRow, 'connector_id' | 'status' | 'metadata' | 'created_at'>>(rows: readonly T[]): T | null => {
  const works = (row: T): number => (row.status === 'connected' || row.status === 'syncing' ? 1 : 0);
  const linkedAt = (row: T): string => {
    const at = (row.metadata?.github as { linkedAt?: unknown } | undefined)?.linkedAt;
    return typeof at === 'string' ? at : '';
  };
  const newer = (a: string | undefined, b: string | undefined): number => (Date.parse(b || '') || 0) - (Date.parse(a || '') || 0);
  const [best] = rows
    .filter((row) => row.connector_id === GITHUB_CONNECTOR_ID && row.status !== 'disconnected')
    .sort((a, b) => works(b) - works(a) || newer(linkedAt(a), linkedAt(b)) || newer(a.created_at, b.created_at));
  return best ?? null;
};

export type ResolvedConnection =
  | { connection: ConnectionRow; connector: AccountConnector }
  /** `why` tells a tool that can offer to connect from one that can only say so. */
  | { fail: ToolExecResult; why: 'signed_out' | 'not_connected' | 'lookup_failed' };

/** Resolve the user's connection + connector instance, or a friendly failure result. */
export const resolveConnection = async (
  ctx: ToolContext | undefined,
  connectorId: string,
  label: string
): Promise<ResolvedConnection> => {
  if (!ctx?.userId) return { fail: signInFirst(), why: 'signed_out' };
  const connector = connectorRegistry.get(connectorId);
  if (!connector) return { fail: notConnected(label), why: 'not_connected' };
  let connection: ConnectionRow | null = null;
  try {
    connection =
      connectorId === GITHUB_CONNECTOR_ID
        ? pickGithubConnection(await listConnections(ctx.userId))
        : await getActiveConnection(ctx.userId, connectorId);
  } catch {
    return {
      fail: { content: `Could not look up the ${label} connection right now.`, notice: { level: 'warn', message: 'lookup failed' } },
      why: 'lookup_failed'
    };
  }
  if (!connection) return { fail: notConnected(label), why: 'not_connected' };
  return { connection, connector };
};

/** A JSON schema object, for a tool's `parameters`. */
export const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  required
});
