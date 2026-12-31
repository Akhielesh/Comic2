// @vitest-environment node
// The list of allowed repositories and the notes beside it, over the real store and one stored row that behaves as the
// table does: every write moves `updated_at`, and a write that names an older one changes nothing.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored = vi.hoisted(() => ({ row: null as any, between: null as null | (() => void) }));
vi.mock('../../services/supabase.js', () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            const data = structuredClone(stored.row);
            stored.between?.();
            return { data, error: null };
          }
        })
      }),
      update: (patch: object) => ({
        eq: () => ({
          eq: (_column: string, updatedAt: number) => ({
            select: async () => {
              if (stored.row?.updated_at !== updatedAt) return { data: [], error: null };
              stored.row = { ...stored.row, ...structuredClone(patch), updated_at: updatedAt + 1 };
              return { data: [{ id: ID }], error: null };
            }
          })
        })
      })
    })
  })
}));

import { ConnectorAuthError } from '../types.js';
import { GithubConnector } from '../connectors/github.js';
import { createGrantBook } from './grants.js';

const ID = vi.hoisted(() => '00000000-0000-4000-8000-000000000001');
const connection = { id: ID, userId: 'u1', connectorId: 'github', accountIdentifier: 'octo', grantedScopes: [], metadata: {} };
const grant = (repoId: number) => ({ repoId, repo: `octo/r${repoId}`, createdHere: false, grantedAt: `2026-12-01T00:00:0${repoId % 10}.000Z` });
const github = () => stored.row.metadata.github;
const allowedIds = () => github().workspaces.map((w: { repoId: number }) => w.repoId).sort();

/** Another process writes the row after this one has read it to change it. */
const meanwhile = (write: (metadata: any) => void): void => {
  let reads = 0;
  stored.between = () => {
    // The first read only asks whose connection it is.
    if (++reads !== 2) return;
    write(stored.row.metadata);
    stored.row.updated_at++;
  };
};

let book: ReturnType<typeof createGrantBook>;
beforeEach(() => {
  stored.between = null;
  stored.row = { id: ID, user_id: 'u1', updated_at: 1, metadata: { kept: 'yes', github: { linkedAt: 'first', workspaces: [grant(1)] } } };
  book = createGrantBook(connection);
});

describe('a change to the list while somebody else writes the row', () => {
  it('a repository taken back at the same moment stays taken back, and a new sign-in keeps its date', async () => {
    meanwhile((metadata) => Object.assign(metadata.github, { linkedAt: 'second', workspaces: [] }));
    await book.add(grant(2));
    expect(stored.row.metadata).toEqual({ kept: 'yes', github: { linkedAt: 'second', workspaces: [grant(2)] } });
  });

  it('taking one back leaves a repository allowed at the same moment on the list, and says so', async () => {
    meanwhile((metadata) => metadata.github.workspaces.push(grant(3)));
    expect((await book.remove(1)).map((w) => w.repoId)).toEqual([3]);
    expect(allowedIds()).toEqual([3]);
  });

  it('two processes that allow a repository each keep both', async () => {
    vi.resetModules();
    const other = (await import('./grants.js')).createGrantBook(connection);
    await Promise.all([book.add(grant(2)), other.add(grant(3))]);
    expect(allowedIds()).toEqual([1, 2, 3]);
  });

  it('so do many buttons pressed at once in one process', async () => {
    await Promise.all([2, 3, 4, 5, 6, 7, 8].map((id) => createGrantBook(connection).add(grant(id))));
    expect(allowedIds()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it.each([
    ['is gone', () => void (stored.row = null)],
    ['goes meanwhile', () => void (stored.between = () => void (stored.row = null))],
    ['is another person’s', () => void (stored.row.user_id = 'u2')]
  ])('changes nothing when the connection %s', async (_what, make) => {
    make();
    const before = structuredClone(stored.row);
    await expect(book.add(grant(2))).rejects.toBeInstanceOf(ConnectorAuthError);
    if (before?.user_id === 'u2') expect(stored.row).toEqual(before);
  });
});

describe('where a work branch started', () => {
  it('is known for that branch of that repository, and gives no repository a place on the list', async () => {
    await book.add(grant(2));
    await book.noteStart(1, 'dreamstream/fix', 'develop');
    await book.noteStart(9, 'dreamstream/fix', 'develop');
    expect((await book.find(1))?.startOf('dreamstream/fix')).toBe('develop');
    expect((await book.find(1))?.startOf('dreamstream/other')).toBeUndefined();
    expect((await book.find(2))?.startOf('dreamstream/fix')).toBeUndefined();
    expect(await book.find(9)).toBeNull();
    expect(github().branchStarts).toEqual([{ repoId: 1, branch: 'dreamstream/fix', from: 'develop' }]);
  });

  it('is written once for each branch, and cleared when the branch starts from the default one', async () => {
    await book.noteStart(1, 'dreamstream/fix', 'develop');
    await book.noteStart(1, 'dreamstream/fix', 'release');
    expect(github().branchStarts).toEqual([{ repoId: 1, branch: 'dreamstream/fix', from: 'release' }]);
    await book.noteStart(1, 'dreamstream/fix', null);
    expect(github()).toEqual({ linkedAt: 'first', workspaces: [grant(1)] });
  });

  it('is kept for the newest 50', async () => {
    for (let i = 1; i <= 52; i++) await book.noteStart(1, `dreamstream/w${i}`, 'develop');
    const { startOf } = (await book.find(1))!;
    expect(github().branchStarts).toHaveLength(50);
    expect([startOf('dreamstream/w2'), startOf('dreamstream/w3'), startOf('dreamstream/w52')]).toEqual([undefined, 'develop', 'develop']);
  });

  it('goes with the repository when it is taken back, also when both happen at once', async () => {
    await book.add(grant(2));
    await book.noteStart(1, 'dreamstream/a', 'develop');
    await book.noteStart(2, 'dreamstream/b', 'develop');
    await book.remove(1);
    expect(github().branchStarts).toEqual([{ repoId: 2, branch: 'dreamstream/b', from: 'develop' }]);
    meanwhile((metadata) => (metadata.github.workspaces = []));
    await book.noteStart(2, 'dreamstream/c', 'develop');
    expect(github()).toEqual({ linkedAt: 'first', workspaces: [] });
  });

  it('stays when the account is linked again, and when a repository is allowed', async () => {
    await book.noteStart(1, 'dreamstream/fix', 'develop');
    stored.row.metadata = new GithubConnector().linkedMetadata(stored.row.metadata);
    await book.add(grant(2));
    expect(github().linkedAt).not.toBe('first');
    expect((await book.find(1))?.startOf('dreamstream/fix')).toBe('develop');
  });

  it('reads nothing from a note that is not one', async () => {
    github().branchStarts = [null, 'x', { repoId: 1, branch: 'dreamstream/a' }, { repoId: '1', branch: 'dreamstream/a', from: 'x' }, { repoId: 1, branch: 'dreamstream/a', from: 'develop' }];
    expect((await book.find(1))?.startOf('dreamstream/a')).toBe('develop');
    github().branchStarts = 'develop';
    expect((await book.find(1))?.startOf('dreamstream/a')).toBeUndefined();
  });
});
