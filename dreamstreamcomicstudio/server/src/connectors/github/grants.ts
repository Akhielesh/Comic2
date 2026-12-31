// The repositories a person allowed the agent to work in: user_connections.metadata.github.workspaces.
//
// Read fresh from the connection's row every time. The row a chat turn started with can be minutes old, and a
// repository the person has taken back since then must not be written to.

import { ConnectorAuthError, type ConnectionRef } from '../types.js';
import { getConnection, updateConnectionMetadata } from '../store.js';
import { parseRepoName, type GithubWorkspaceGrant } from '../../../../shared/github.js';

/** Far more than anyone allows by hand; it keeps the row small. */
const MAX_GRANTS = 200;

const isGrant = (value: unknown): value is GithubWorkspaceGrant => {
  const grant = value as Partial<GithubWorkspaceGrant> | null;
  return (
    !!grant &&
    typeof grant === 'object' &&
    Number.isSafeInteger(grant.repoId) &&
    (grant.repoId as number) > 0 &&
    parseRepoName(grant.repo) !== null &&
    typeof grant.createdHere === 'boolean' &&
    typeof grant.grantedAt === 'string'
  );
};

/** The allowed repositories in a connection's metadata, newest first. */
export const grantsIn = (metadata: Record<string, unknown> | null | undefined): GithubWorkspaceGrant[] => {
  const kept = (metadata?.github as { workspaces?: unknown } | undefined)?.workspaces;
  return (Array.isArray(kept) ? kept : [])
    .filter(isGrant)
    .map(({ repoId, repo, createdHere, grantedAt }) => ({ repoId, repo, createdHere, grantedAt }))
    .sort((a, b) => b.grantedAt.localeCompare(a.grantedAt));
};

/** Two buttons pressed at once must not overwrite each other: one change to a connection's list at a time. */
const changes = new Map<string, Promise<unknown>>();

const inTurn = <T>(connectionId: string, change: () => Promise<T>): Promise<T> => {
  const before = changes.get(connectionId) ?? Promise.resolve();
  const mine = before.then(change, change);
  const settled = mine.catch(() => {});
  changes.set(connectionId, settled);
  void settled.then(() => {
    if (changes.get(connectionId) === settled) changes.delete(connectionId);
  });
  return mine;
};

export interface GrantBook {
  list(): Promise<GithubWorkspaceGrant[]>;
  /** Matched by GitHub's own number for the repository, never by its name. */
  find(repoId: number): Promise<GithubWorkspaceGrant | null>;
  add(grant: GithubWorkspaceGrant): Promise<GithubWorkspaceGrant>;
  remove(repoId: number): Promise<GithubWorkspaceGrant[]>;
}

export const createGrantBook = (connection: ConnectionRef): GrantBook => {
  const metadata = async (): Promise<Record<string, unknown>> => {
    const row = await getConnection(connection.id);
    if (!row || row.user_id !== connection.userId) {
      throw new ConnectorAuthError('no_credentials', 'GitHub is not connected any more. Connect it again.');
    }
    return row.metadata || {};
  };

  const write = async (current: Record<string, unknown>, workspaces: GithubWorkspaceGrant[]): Promise<void> => {
    const github = current.github && typeof current.github === 'object' ? current.github : {};
    await updateConnectionMetadata(connection.id, { ...current, github: { ...github, workspaces } });
  };

  return {
    list: async () => grantsIn(await metadata()),

    find: async (repoId) => grantsIn(await metadata()).find((grant) => grant.repoId === repoId) ?? null,

    add: (grant) =>
      inTurn(connection.id, async () => {
        const current = await metadata();
        const grants = grantsIn(current);
        const before = grants.find((g) => g.repoId === grant.repoId);
        // Allowing a repository that was created from here again does not make it one that was not.
        const next = { ...grant, createdHere: grant.createdHere || before?.createdHere === true };
        await write(current, [next, ...grants.filter((g) => g.repoId !== grant.repoId)].slice(0, MAX_GRANTS));
        return next;
      }),

    remove: (repoId) =>
      inTurn(connection.id, async () => {
        const current = await metadata();
        const kept = grantsIn(current).filter((g) => g.repoId !== repoId);
        await write(current, kept);
        return kept;
      })
  };
};
