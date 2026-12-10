// @vitest-environment node
// Delete my account: the service with synthetic stand-ins for the database, storage, auth, mail and billing.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __accountPurgeForTests,
  __resetAccountDeletionForTests,
  accountPurgeOnRequest,
  cancelDeletion,
  DeletionConflict,
  DeletionUnavailable,
  deletionStatus,
  drainFolder,
  PURGE_OBJECTS_PER_PASS,
  purgeAccount,
  requestDeletion,
  runDuePurges,
  wakeAccountPurge,
  type DeletionDeps,
  type DeletionRow,
  type DeletionStorage,
  type StorageItem
} from './accountDeletion.js';

const ADA = '0b6f1c1e-6f6d-4c51-9a0f-2f3d6a1e0a11';
const KEY = 'A1b2C3d4E5f6G7h8I9j0Kk';

/** A bucket as Supabase lists it: one folder level at a time, folders without an id. */
function fakeStorage(seed: Record<string, string[]>) {
  const buckets = new Map<string, Set<string>>(Object.entries(seed).map(([b, paths]) => [b, new Set(paths)]));
  const calls: string[] = [];
  const storage: DeletionStorage = {
    async list(bucket, folder, limit) {
      calls.push(`list ${bucket} ${folder}`);
      const prefix = `${folder}/`;
      const seen = new Map<string, StorageItem>();
      for (const path of [...(buckets.get(bucket) ?? [])].sort()) {
        if (!path.startsWith(prefix)) continue;
        const rest = path.slice(prefix.length);
        const [head, ...more] = rest.split('/');
        if (!seen.has(head)) seen.set(head, { name: head, id: more.length ? null : `id-${path}` });
      }
      return [...seen.values()].slice(0, limit);
    },
    async remove(bucket, paths) {
      calls.push(`remove ${bucket} ${paths.length}`);
      for (const p of paths) buckets.get(bucket)?.delete(p);
    }
  };
  return { storage, buckets, calls };
}

const row = (over: Partial<DeletionRow> = {}): DeletionRow => ({
  user_id: ADA,
  status: 'purging',
  requested_at: '2026-11-01T10:00:00.000Z',
  purge_after: '2026-12-01T10:00:00.000Z',
  renewal_stopped: false,
  purge_step: null,
  attempts: 1,
  ...over
});

function makeDeps(over: Partial<DeletionDeps> = {}, storageSeed: Record<string, string[]> = {}) {
  const log: string[] = [];
  const { storage, buckets } = fakeStorage(storageSeed);
  let current: DeletionRow | null = null;
  const deps: DeletionDeps = {
    store: {
      read: vi.fn(async () => current),
      request: vi.fn(async () => {
        const created = !current;
        if (!current) current = row({ status: 'scheduled', requested_at: '2026-12-10T12:00:00.000Z', purge_after: '2027-01-09T12:00:00.000Z' });
        log.push('request');
        return { row: current, created };
      }),
      cancel: vi.fn(async () => {
        if (!current) return { cancelled: true, renewalStopped: false };
        if (current.status === 'purging') return { cancelled: false, renewalStopped: current.renewal_stopped };
        const stopped = current.renewal_stopped;
        current = null;
        log.push('cancel');
        return { cancelled: true, renewalStopped: stopped };
      }),
      markRenewalStopped: vi.fn(async () => {
        if (current) current.renewal_stopped = true;
      }),
      claim: vi.fn(async () => []),
      progress: vi.fn(async (_id, patch) => {
        log.push(`progress ${JSON.stringify(patch)}`);
      }),
      purgeRows: vi.fn(async () => {
        log.push('rows');
        return 12;
      }),
      forget: vi.fn(async () => {
        log.push('forget');
      }),
      publicationKeys: vi.fn(async () => [KEY, '../nope']),
      details: vi.fn(async () => ({ paidPlan: true, nurseries: 1 }))
    },
    storage,
    buckets: ['comic-assets', 'comic-private'],
    publicBucket: 'comic-assets',
    auth: {
      signOutEverywhere: vi.fn(async () => {
        log.push('signout');
      }),
      deleteUser: vi.fn(async () => {
        log.push('auth');
        return 'deleted' as const;
      }),
      account: vi.fn(async () => ({ email: 'ada@example.test', firstName: 'Ada', comic: true }))
    },
    sendNotice: vi.fn(async () => {
      log.push('email');
    }),
    stopWork: vi.fn(() => {
      log.push('stop');
      return 1;
    }),
    renewal: {
      stop: vi.fn(async () => {
        log.push('renewal');
        return true;
      }),
      resume: vi.fn(async () => {
        log.push('resume');
      })
    },
    connectors: {
      revokeAll: vi.fn(async () => {
        log.push('connectors');
        return 2;
      })
    },
    now: () => Date.parse('2026-12-10T12:00:00.000Z'),
    ...over
  };
  return { deps, log, buckets, setRow: (r: DeletionRow | null) => { current = r; } };
}

beforeEach(() => __resetAccountDeletionForTests());

describe('status', () => {
  it('stays hidden until the SQL is applied, and looks again later', async () => {
    const { deps } = makeDeps();
    vi.mocked(deps.store.read).mockRejectedValueOnce(new DeletionUnavailable());
    expect(await deletionStatus(ADA, {}, deps)).toEqual({ available: false, state: 'none' });
    // Within five minutes the answer is remembered (no query).
    expect(await deletionStatus(ADA, {}, deps)).toEqual({ available: false, state: 'none' });
    expect(deps.store.read).toHaveBeenCalledTimes(1);
    const later = { ...deps, now: () => Date.parse('2026-12-10T12:06:00.000Z') };
    expect(await deletionStatus(ADA, {}, later)).toEqual({ available: true, state: 'none' });
  });

  it('reports a scheduled request, with the sheet’s details only when asked', async () => {
    const { deps, setRow } = makeDeps();
    setRow(row({ status: 'scheduled' }));
    const plain = await deletionStatus(ADA, {}, deps);
    expect(plain).toEqual({ available: true, state: 'scheduled', requestedAt: '2026-11-01T10:00:00.000Z', purgeAfter: '2026-12-01T10:00:00.000Z' });
    expect(deps.store.details).not.toHaveBeenCalled();
    expect((await deletionStatus(ADA, { details: true }, deps)).details).toEqual({ paidPlan: true, nurseries: 1 });
  });
});

describe('request', () => {
  it('records, stops work, stops renewal, sends one email, then signs out everywhere', async () => {
    const { deps, log } = makeDeps();
    const status = await requestDeletion({ userId: ADA, email: 'ada@example.test', jwt: 'jwt-1' }, deps);
    expect(status).toMatchObject({ available: true, state: 'scheduled', purgeAfter: '2027-01-09T12:00:00.000Z' });
    expect(log).toEqual(['request', 'stop', 'renewal', 'email', 'signout']);
    expect(deps.store.markRenewalStopped).toHaveBeenCalledWith(ADA);
    expect(deps.sendNotice).toHaveBeenCalledWith({
      to: 'ada@example.test', userId: ADA, firstName: 'Ada', purgeDate: 'January 9, 2027',
      signInUrl: 'https://comics.dreamstreamstudio.ai/', comic: true
    });
    expect(deps.auth.signOutEverywhere).toHaveBeenCalledWith('jwt-1');
  });

  it('is idempotent: a second request sends no second email and changes no plan', async () => {
    const { deps, log } = makeDeps();
    await requestDeletion({ userId: ADA, email: 'ada@example.test', jwt: 'jwt-1' }, deps);
    log.length = 0;
    await requestDeletion({ userId: ADA, email: 'ada@example.test', jwt: 'jwt-2' }, deps);
    expect(log).toEqual(['request', 'stop', 'signout']);
    expect(deps.sendNotice).toHaveBeenCalledTimes(1);
  });

  it('keeps the request when what follows it fails, and links the main studio for a main-app account', async () => {
    const { deps } = makeDeps({
      stopWork: () => { throw new Error('boom'); },
      renewal: { stop: async () => { throw new Error('stripe down'); }, resume: async () => undefined },
      auth: {
        signOutEverywhere: async () => { throw new Error('auth down'); },
        deleteUser: async () => 'deleted',
        account: async () => ({ email: 'ada@example.test', comic: false })
      }
    });
    const status = await requestDeletion({ userId: ADA, jwt: 'jwt-1' }, deps);
    expect(status.state).toBe('scheduled');
    expect(deps.store.markRenewalStopped).not.toHaveBeenCalled();
    expect(vi.mocked(deps.sendNotice).mock.calls[0][0]).toMatchObject({ to: 'ada@example.test', signInUrl: 'https://dreamstreamstudio.ai/', comic: false });
  });

  it('says so when the SQL is not applied', async () => {
    const { deps } = makeDeps();
    vi.mocked(deps.store.request).mockRejectedValueOnce(new DeletionUnavailable());
    await expect(requestDeletion({ userId: ADA }, deps)).rejects.toBeInstanceOf(DeletionUnavailable);
    expect(deps.stopWork).not.toHaveBeenCalled();
    expect(deps.auth.signOutEverywhere).not.toHaveBeenCalled();
  });
});

describe('Keep my account', () => {
  it('restores, and resumes the plan only when the request had stopped it', async () => {
    const { deps, log } = makeDeps();
    await requestDeletion({ userId: ADA, email: 'a@example.test', jwt: 'j' }, deps);
    log.length = 0;
    expect(await cancelDeletion(ADA, deps)).toEqual({ available: true, state: 'none' });
    expect(log).toEqual(['cancel', 'resume']);
    // Nothing to cancel: a no-op.
    expect(await cancelDeletion(ADA, deps)).toEqual({ available: true, state: 'none' });
    expect(deps.renewal.resume).toHaveBeenCalledTimes(1);
  });

  it('is refused once the permanent deletion has begun', async () => {
    const { deps, setRow } = makeDeps();
    setRow(row({ status: 'purging' }));
    await expect(cancelDeletion(ADA, deps)).rejects.toBeInstanceOf(DeletionConflict);
  });
});

describe('purge', () => {
  const seed = () => ({
    'comic-assets': [
      `pub/${KEY}/p1.webp`, `pub/${KEY}/og.png`,
      `u/${ADA}/p/proj/img/p1.webp`, `u/${ADA}/p/proj/img/p1-w480.webp`, `u/${ADA}/standalone/x.webp`, `u/${ADA}/tmp/avatar.webp`,
      'u/someone-else/p/x/img/a.webp', 'pub/OtherKeyOtherKeyOther1/a.webp', `q/${ADA}/proj/held.webp`
    ],
    'comic-private': [`u/${ADA}/p/proj/ref/photo.webp`, `u/${ADA}/p/proj/img/draft-v1-1.webp`]
  });

  it('goes storage, connectors, rows, then the auth user, and leaves others’ files and the safety hold alone', async () => {
    const { deps, log, buckets } = makeDeps({}, seed());
    expect(await purgeAccount(row(), deps)).toBe('purged');
    expect(log).toEqual([
      'progress {"purge_step":"storage"}',
      'connectors',
      'progress {"purge_step":"connectors"}',
      'rows',
      'auth'
    ]);
    expect([...buckets.get('comic-assets')!].sort()).toEqual(['pub/OtherKeyOtherKeyOther1/a.webp', `q/${ADA}/proj/held.webp`, 'u/someone-else/p/x/img/a.webp']);
    expect([...buckets.get('comic-private')!]).toEqual([]);
  });

  it('resumes where it stopped: a pass that ran out of budget gives the lease back, the next one finishes', async () => {
    const many = Array.from({ length: PURGE_OBJECTS_PER_PASS + 40 }, (_, i) => `u/${ADA}/p/proj/img/p${String(i).padStart(4, '0')}.webp`);
    const { deps, log, buckets } = makeDeps({}, { 'comic-assets': many, 'comic-private': [] });
    expect(await purgeAccount(row(), deps)).toBe('paused');
    expect(log).toEqual(['progress {"lease_until":null,"last_error":null}']);
    expect(buckets.get('comic-assets')!.size).toBe(40);
    expect(deps.auth.deleteUser).not.toHaveBeenCalled();
    log.length = 0;
    expect(await purgeAccount(row({ attempts: 2 }), deps)).toBe('purged');
    expect(buckets.get('comic-assets')!.size).toBe(0);
    expect(log.at(-1)).toBe('auth');
  });

  it('skips the steps an earlier pass finished, and forgets a request whose account is already gone', async () => {
    const { deps, log } = makeDeps({}, seed());
    vi.mocked(deps.auth.deleteUser).mockResolvedValueOnce('gone');
    expect(await purgeAccount(row({ purge_step: 'rows' }), deps)).toBe('purged');
    expect(log).toEqual(['forget']);
    expect(deps.connectors.revokeAll).not.toHaveBeenCalled();
    expect(deps.store.purgeRows).not.toHaveBeenCalled();
  });

  it('records a failure and keeps the account (and its lease) for a later try', async () => {
    const { deps, log } = makeDeps({}, seed());
    vi.mocked(deps.store.purgeRows).mockRejectedValueOnce(new Error('violates foreign key constraint'));
    expect(await purgeAccount(row(), deps)).toBe('failed');
    expect(deps.auth.deleteUser).not.toHaveBeenCalled();
    expect(log.at(-1)).toBe('progress {"last_error":"violates foreign key constraint"}');
  });

  it('carries on when revoking connectors at the provider fails', async () => {
    const { deps } = makeDeps({}, seed());
    vi.mocked(deps.connectors.revokeAll).mockRejectedValueOnce(new Error('provider down'));
    expect(await purgeAccount(row(), deps)).toBe('purged');
  });

  it('never purges a malformed account id', async () => {
    const { deps } = makeDeps({}, seed());
    expect(await purgeAccount(row({ user_id: '../../etc' }), deps)).toBe('failed');
    expect(deps.auth.deleteUser).not.toHaveBeenCalled();
  });

  it('a pass claims due accounts and works each; with no SQL it does nothing', async () => {
    const { deps } = makeDeps({}, seed());
    vi.mocked(deps.store.claim).mockResolvedValueOnce([row()]);
    expect(await runDuePurges(deps)).toEqual(['purged']);
    expect(deps.store.claim).toHaveBeenCalledWith(2, 900);
    vi.mocked(deps.store.claim).mockRejectedValueOnce(new DeletionUnavailable());
    expect(await runDuePurges(deps)).toEqual([]);
  });

  it('drains nested folders and stops at its budget', async () => {
    const { storage, buckets } = fakeStorage({ b: ['u/x/a/1', 'u/x/a/b/2', 'u/x/3', 'u/y/4'] });
    expect(await drainFolder(storage, 'b', 'u/x', { objects: 10, lists: 20 })).toBe(true);
    expect([...buckets.get('b')!]).toEqual(['u/y/4']);
    const tight = fakeStorage({ b: ['u/x/1', 'u/x/2', 'u/x/3'] });
    expect(await drainFolder(tight.storage, 'b', 'u/x', { objects: 2, lists: 20 })).toBe(false);
    expect(tight.buckets.get('b')!.size).toBe(1);
    expect(await drainFolder(tight.storage, 'b', 'u/x', { objects: 10, lists: 0 })).toBe(false);
  });
});

describe('no timer', () => {
  it('runs on real requests at most once an hour, never on the idle probe', async () => {
    const next = vi.fn();
    const req = (method: string, probe = false) => ({ method, get: (h: string) => (probe && h === 'X-Studio-Idle-Probe' ? '1' : undefined) }) as never;
    // The idle probe neither runs a pass nor spends the hour.
    accountPurgeOnRequest(req('HEAD', true), {} as never, next);
    expect(__accountPurgeForTests()).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);
    const { deps } = makeDeps();
    wakeAccountPurge(deps);
    expect(__accountPurgeForTests()).toBeDefined();
    await __accountPurgeForTests();
    expect(deps.store.claim).toHaveBeenCalledTimes(1);
  });

  it('holds no interval or self-arming timeout', () => {
    const src = readFileSync(new URL('./accountDeletion.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/setInterval\s*\(/);
    expect(src).not.toMatch(/setTimeout\s*\(/);
  });
});
