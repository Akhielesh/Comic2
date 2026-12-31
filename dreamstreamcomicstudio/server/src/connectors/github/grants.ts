// The repositories a person allowed the agent to work in: user_connections.metadata.github.workspaces. Beside them, in
// `branchStarts`, a note of the work branches there that did not start from the default branch. It says where their pull
// request goes and is never a permission.
//
// Read fresh from the connection's row every time. The row a chat turn started with can be minutes old, and a
// repository the person has taken back since then must not be written to.

import { ConnectorAuthError, type ConnectionRef } from '../types.js';
import { changeConnectionMetadata, getConnection } from '../store.js';
import { parseRepoName, type GithubWorkspaceGrant } from '../../../../shared/github.js';

/** Far more than anyone allows by hand; it keeps the row small. */
const MAX_GRANTS = 200;
/** Work that is still open; the oldest note goes first. */
const MAX_BRANCH_STARTS = 50;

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

/** `branch` of this repository was started from `from`, which is not its default branch. */
interface BranchStart {
  repoId: number;
  branch: string;
  from: string;
}

const isBranchStart = (value: unknown): value is BranchStart => {
  const start = value as Partial<BranchStart> | null;
  return !!start && typeof start === 'object' && Number.isSafeInteger(start.repoId) && [start.branch, start.from].every((name) => typeof name === 'string' && name !== '');
};

/** The notes in a connection's metadata, newest first, as they are kept. */
const branchStartsIn = (metadata: Record<string, unknown>): BranchStart[] => {
  const kept = (metadata.github as { branchStarts?: unknown } | undefined)?.branchStarts;
  return (Array.isArray(kept) ? kept : []).filter(isBranchStart).map(({ repoId, branch, from }) => ({ repoId, branch, from }));
};

/**
 * One change to a connection's list at a time. The store makes a change again when the row was written in between, but
 * only a few times: several buttons pressed at once in this process wait for each other instead of using those up.
 */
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

interface Kept {
  workspaces: GithubWorkspaceGrant[];
  branchStarts: BranchStart[];
}

/** An allowed repository, as it stood at one moment. */
export interface AllowedRepo {
  grant: GithubWorkspaceGrant;
  /** The branch a work branch was started from, when that is noted. */
  startOf(branch: string): string | undefined;
}

export interface GrantBook {
  list(): Promise<GithubWorkspaceGrant[]>;
  /** Matched by GitHub's own number for the repository, never by its name. */
  find(repoId: number): Promise<AllowedRepo | null>;
  add(grant: GithubWorkspaceGrant): Promise<GithubWorkspaceGrant>;
  /** Takes the repository off the list, and its notes with it. */
  remove(repoId: number): Promise<GithubWorkspaceGrant[]>;
  /** Notes where a new work branch started. Null, for the default branch, clears what an earlier branch of that name left. */
  noteStart(repoId: number, branch: string, from: string | null): Promise<void>;
}

export const createGrantBook = (connection: ConnectionRef): GrantBook => {
  const gone = () => new ConnectorAuthError('no_credentials', 'GitHub is not connected any more. Connect it again.');

  const metadata = async (): Promise<Record<string, unknown>> => {
    const row = await getConnection(connection.id);
    if (!row || row.user_id !== connection.userId) throw gone();
    return row.metadata || {};
  };

  /** `make` gets what is stored at that moment, and again when somebody else wrote it in between: it only works on that. */
  const change = (make: (kept: Kept) => Kept): Promise<void> =>
    inTurn(connection.id, async () => {
      // Whose connection it is: the store changes a row by its id alone.
      await metadata();
      let made = false;
      await changeConnectionMetadata(connection.id, (current) => {
        made = true;
        const { workspaces, branchStarts } = make({ workspaces: grantsIn(current), branchStarts: branchStartsIn(current) });
        const github: Record<string, unknown> = { ...(current.github && typeof current.github === 'object' ? current.github : {}), workspaces };
        delete github.branchStarts;
        // Only for repositories on the list, so one that is taken back leaves nothing behind.
        const starts = branchStarts.filter((start) => workspaces.some((grant) => grant.repoId === start.repoId)).slice(0, MAX_BRANCH_STARTS);
        return { ...current, github: { ...github, ...(starts.length ? { branchStarts: starts } : {}) } };
      });
      if (!made) throw gone();
    });

  return {
    list: async () => grantsIn(await metadata()),

    find: async (repoId) => {
      const current = await metadata();
      const grant = grantsIn(current).find((g) => g.repoId === repoId);
      if (!grant) return null;
      const starts = branchStartsIn(current).filter((start) => start.repoId === repoId);
      return { grant, startOf: (branch) => starts.find((start) => start.branch === branch)?.from };
    },

    add: async (grant) => {
      let next = grant;
      await change(({ workspaces, branchStarts }) => {
        const before = workspaces.find((g) => g.repoId === grant.repoId);
        // Allowing a repository that was created from here again does not make it one that was not.
        next = { ...grant, createdHere: grant.createdHere || before?.createdHere === true };
        return { workspaces: [next, ...workspaces.filter((g) => g.repoId !== grant.repoId)].slice(0, MAX_GRANTS), branchStarts };
      });
      return next;
    },

    remove: async (repoId) => {
      let left: GithubWorkspaceGrant[] = [];
      await change(({ workspaces, branchStarts }) => {
        left = workspaces.filter((g) => g.repoId !== repoId);
        return { workspaces: left, branchStarts };
      });
      return left;
    },

    noteStart: (repoId, branch, from) =>
      change(({ workspaces, branchStarts }) => {
        const others = branchStarts.filter((start) => start.repoId !== repoId || start.branch !== branch);
        return { workspaces, branchStarts: from === null ? others : [{ repoId, branch, from }, ...others] };
      })
  };
};
