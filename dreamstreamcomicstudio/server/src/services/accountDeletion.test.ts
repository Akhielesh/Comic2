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
  defaultDeps,
  deletionStatus,
  drainFolder,
  NOTICE_RETRY_MS,
  OWING_BATCH,
  PURGE_LISTS_PER_PASS,
  PURGE_OBJECTS_PER_PASS,
  PURGE_STUCK_ATTEMPTS,
  purgeAccount,
  purgeRetryDelayMs,
  requestDeletion,
  revokeAccountConnectors,
  runDuePurges,
  supabaseDeletionStorage,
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
  notice_due: false,
  renewal_due: false,
  kept_private: 0,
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
        if (!current) {
          current = row({ status: 'scheduled', requested_at: '2026-12-10T12:00:00.000Z', purge_after: '2027-01-09T12:00:00.000Z', notice_due: true, renewal_due: true });
        }
        log.push('request');
        return { row: { ...current }, created };
      }),
      cancel: vi.fn(async () => {
        if (!current) return { cancelled: true, renewalStopped: false };
        if (current.status === 'purging') return { cancelled: false, renewalStopped: current.renewal_stopped };
        const stopped = current.renewal_stopped;
        current = null;
        log.push('cancel');
        return { cancelled: true, renewalStopped: stopped };
      }),
      settle: vi.fn(async (request, done) => {
        if (current?.status !== 'scheduled' || current.requested_at !== request.requested_at) return false;
        if (done.notice) current.notice_due = false;
        if (done.renewal) current.renewal_due = false;
        if (done.renewalStopped !== undefined) current.renewal_stopped = done.renewalStopped;
        return true;
      }),
      owing: vi.fn(async () => []),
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
      details: vi.fn(async () => ({ paidPlan: true, nurseries: 1, classicPublic: 0 }))
    },
    storage,
    buckets: ['comic-assets', 'comic-private'],
    publicBucket: 'comic-assets',
    privateBucket: 'comic-private',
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
      renews: vi.fn(async () => true),
      stop: vi.fn(async () => {
        log.push('renewal');
        return true;
      }),
      resume: vi.fn(async () => {
        log.push('resume');
        return 'resumed' as const;
      }),
      cancelAll: vi.fn(async () => {
        log.push('billing');
        return 1;
      })
    },
    connectors: {
      revokeAll: vi.fn(async () => {
        log.push('connectors');
        return 2;
      })
    },
    apple: {
      revoke: vi.fn(async () => {
        log.push('apple');
        return 'revoked' as const;
      })
    },
    editionKeys: vi.fn(async (): Promise<ReadonlySet<string> | null> => new Set<string>()),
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
    expect((await deletionStatus(ADA, { details: true }, deps)).details).toEqual({ paidPlan: true, nurseries: 1, classicPublic: 0 });
  });

  it('never answers "nothing to tell" when what only this account loses can’t be read', async () => {
    const { deps } = makeDeps();
    vi.mocked(deps.store.details).mockRejectedValueOnce(new Error('Listed comics could not be read: timeout'));
    await expect(deletionStatus(ADA, { details: true }, deps)).rejects.toThrow('Listed comics could not be read');
  });

  it('says how many classic comics the request made private (Keep my account leaves them so)', async () => {
    const { deps, setRow } = makeDeps();
    setRow(row({ status: 'scheduled', kept_private: 2 }));
    expect((await deletionStatus(ADA, {}, deps)).keptPrivate).toBe(2);
    setRow(row({ status: 'purging', kept_private: 2 }));
    expect((await deletionStatus(ADA, {}, deps)).keptPrivate).toBeUndefined();
  });
});

describe('request', () => {
  it('records, stops work, stops renewal, sends one email, then signs out everywhere', async () => {
    const { deps, log } = makeDeps();
    const status = await requestDeletion({ userId: ADA, email: 'ada@example.test', jwt: 'jwt-1' }, deps);
    expect(status).toMatchObject({ available: true, state: 'scheduled', purgeAfter: '2027-01-09T12:00:00.000Z' });
    expect(log).toEqual(['request', 'stop', 'renewal', 'email', 'signout']);
    expect(vi.mocked(deps.store.settle).mock.calls.map(([, done]) => done)).toEqual([{ renewalStopped: true }, { renewal: true }, { notice: true }]);
    expect(await deps.store.read(ADA)).toMatchObject({ notice_due: false, renewal_due: false, renewal_stopped: true });
    expect(deps.sendNotice).toHaveBeenCalledWith({
      to: 'ada@example.test', userId: ADA, firstName: 'Ada', purgeDate: 'January 9, 2027',
      signInUrl: 'https://comics.dreamstreamstudio.ai/', comic: true, keptPrivate: 0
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
      renewal: { renews: async () => true, stop: async () => { throw new Error('stripe down'); }, resume: async () => 'resumed', cancelAll: async () => 0 },
      auth: {
        signOutEverywhere: async () => { throw new Error('auth down'); },
        deleteUser: async () => 'deleted',
        account: async () => ({ email: 'ada@example.test', comic: false })
      }
    });
    const status = await requestDeletion({ userId: ADA, jwt: 'jwt-1' }, deps);
    expect(status.state).toBe('scheduled');
    expect(await deps.store.read(ADA)).toMatchObject({ renewal_due: true, notice_due: false });
    expect(vi.mocked(deps.sendNotice).mock.calls[0][0]).toMatchObject({ to: 'ada@example.test', signInUrl: 'https://dreamstreamstudio.ai/', comic: false });
  });

  it('tries to stop the renewal again on a later request when the first try failed', async () => {
    const { deps, log } = makeDeps();
    vi.mocked(deps.renewal.stop).mockRejectedValueOnce(new Error('stripe timeout'));
    await requestDeletion({ userId: ADA, email: 'ada@example.test', jwt: 'jwt-1' }, deps);
    expect(await deps.store.read(ADA)).toMatchObject({ renewal_due: true });
    const later = { ...deps, now: () => Date.parse('2026-12-10T12:10:00.000Z') };
    log.length = 0;
    await requestDeletion({ userId: ADA, email: 'ada@example.test', jwt: 'jwt-2' }, later);
    expect(log).toEqual(['request', 'stop', 'renewal', 'signout']);
    expect(await deps.store.read(ADA)).toMatchObject({ renewal_due: false, renewal_stopped: true });
    expect(deps.sendNotice).toHaveBeenCalledTimes(1);
    // Once stopped, a third request leaves the plan alone.
    log.length = 0;
    await requestDeletion({ userId: ADA, email: 'ada@example.test', jwt: 'jwt-3' }, later);
    expect(log).toEqual(['request', 'stop', 'signout']);
  });

  it('an email that could not go out is sent by a later request, once', async () => {
    const { deps, log } = makeDeps();
    vi.mocked(deps.sendNotice).mockRejectedValueOnce(new Error('rate_limited'));
    expect((await requestDeletion({ userId: ADA, email: 'ada@example.test' }, deps)).state).toBe('scheduled');
    expect(await deps.store.read(ADA)).toMatchObject({ notice_due: true });
    const later = { ...deps, now: () => Date.parse('2026-12-10T12:10:00.000Z') };
    log.length = 0;
    await requestDeletion({ userId: ADA, email: 'ada@example.test' }, later);
    await requestDeletion({ userId: ADA, email: 'ada@example.test' }, later);
    expect(log.filter((l) => l === 'email')).toHaveLength(1);
  });

  it('two requests at once send one email: the second leaves the rest to the first', async () => {
    const { deps } = makeDeps();
    await Promise.all([1, 2].map(() => requestDeletion({ userId: ADA, email: 'ada@example.test' }, deps)));
    expect(deps.sendNotice).toHaveBeenCalledTimes(1);
    expect(deps.renewal.stop).toHaveBeenCalledTimes(1);
  });

  it('a plan the person had already stopped, or one Stripe does not know, is not recorded as stopped for the request', async () => {
    const own = makeDeps();
    vi.mocked(own.deps.renewal.renews).mockResolvedValue(false);
    await requestDeletion({ userId: ADA, email: 'ada@example.test' }, own.deps);
    expect(own.deps.renewal.stop).not.toHaveBeenCalled();
    expect(await own.deps.store.read(ADA)).toMatchObject({ renewal_due: false, renewal_stopped: false });
    const unknown = makeDeps();
    vi.mocked(unknown.deps.renewal.stop).mockResolvedValue(false);
    await requestDeletion({ userId: ADA, email: 'ada@example.test' }, unknown.deps);
    expect(await unknown.deps.store.read(ADA)).toMatchObject({ renewal_due: false, renewal_stopped: false });
  });

  it('the hourly pass finishes what a lost request still owes: the plan’s stop and the email', async () => {
    const { deps, log, setRow } = makeDeps();
    const owed = row({ status: 'scheduled', requested_at: '2026-12-10T10:00:00.000Z', purge_after: '2027-01-09T12:00:00.000Z', notice_due: true, renewal_due: true, kept_private: 2 });
    setRow(owed);
    vi.mocked(deps.store.owing).mockResolvedValueOnce([owed]);
    expect(await runDuePurges(deps)).toEqual([]);
    // A request made in the last ten minutes is still being finished by the call that made it.
    expect(deps.store.owing).toHaveBeenCalledWith(OWING_BATCH, '2026-12-10T11:50:00.000Z');
    expect(log).toEqual(['renewal', 'email']);
    expect(vi.mocked(deps.sendNotice).mock.calls[0][0]).toMatchObject({ to: 'ada@example.test', purgeDate: 'January 9, 2027', keptPrivate: 2 });
    expect(deps.auth.signOutEverywhere).not.toHaveBeenCalled();
    expect(await deps.store.read(ADA)).toMatchObject({ notice_due: false, renewal_due: false, renewal_stopped: true });
  });

  it('keeps owing the email while the address can’t be read, and stops trying after three days', async () => {
    const { deps, setRow } = makeDeps();
    const owed = row({ status: 'scheduled', requested_at: '2026-12-10T10:00:00.000Z', notice_due: true });
    setRow(owed);
    vi.mocked(deps.store.owing).mockResolvedValue([owed]);
    vi.mocked(deps.auth.account).mockRejectedValueOnce(new Error('auth down'));
    await runDuePurges(deps);
    expect(deps.sendNotice).not.toHaveBeenCalled();
    // The try itself is noted (it goes to the back of the line), nothing else.
    expect(vi.mocked(deps.store.settle).mock.calls).toEqual([[owed, {}]]);
    await runDuePurges({ ...deps, now: () => Date.parse(owed.requested_at) + NOTICE_RETRY_MS });
    expect(deps.sendNotice).not.toHaveBeenCalled();
    expect(deps.store.settle).toHaveBeenLastCalledWith(owed, { notice: true });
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

  it('turns the renewal back on also when Stripe had stopped it but that could not be written down', async () => {
    const { deps } = makeDeps();
    const settle = vi.mocked(deps.store.settle).getMockImplementation()!;
    vi.mocked(deps.store.settle).mockImplementation(async (request, done) => {
      if (done.renewal) throw new Error('database down');
      return settle(request, done);
    });
    await requestDeletion({ userId: ADA, email: 'a@example.test', jwt: 'j' }, deps);
    // The next pass finds the plan stopped already, and must not take that for the person's own doing.
    vi.mocked(deps.store.settle).mockImplementation(settle);
    vi.mocked(deps.renewal.renews).mockResolvedValue(false);
    vi.mocked(deps.store.owing).mockResolvedValueOnce([(await deps.store.read(ADA))!]);
    await runDuePurges(deps);
    expect(await deps.store.read(ADA)).toMatchObject({ renewal_due: false, renewal_stopped: true });
    await cancelDeletion(ADA, deps);
    expect(deps.renewal.resume).toHaveBeenCalledTimes(1);
  });

  it('a Keep while the plan is being stopped leaves it renewing, and no email says the account will go', async () => {
    const { deps, log } = makeDeps();
    vi.mocked(deps.renewal.stop).mockImplementationOnce(async () => {
      await cancelDeletion(ADA, deps);
      log.push('stopped after the Keep');
      return true;
    });
    await requestDeletion({ userId: ADA, email: 'a@example.test' }, deps);
    expect(log).toEqual(['request', 'stop', 'cancel', 'resume', 'stopped after the Keep', 'resume']);
    expect(deps.sendNotice).not.toHaveBeenCalled();
  });

  it('kept and asked for again while the plan was being stopped: the stop belongs to the new request', async () => {
    const { deps, setRow } = makeDeps();
    vi.mocked(deps.renewal.stop).mockImplementationOnce(async () => {
      setRow(row({ status: 'scheduled', requested_at: '2026-12-10T12:01:00.000Z', notice_due: true, renewal_due: true }));
      return true;
    });
    await requestDeletion({ userId: ADA, email: 'a@example.test' }, deps);
    expect(deps.renewal.resume).not.toHaveBeenCalled();
    expect(await deps.store.read(ADA)).toMatchObject({ renewal_due: false, renewal_stopped: true, notice_due: true });
    expect(deps.sendNotice).not.toHaveBeenCalled();
  });

  it('a Keep before the email went out: it is not sent', async () => {
    const { deps } = makeDeps();
    vi.mocked(deps.auth.account).mockImplementationOnce(async () => {
      await cancelDeletion(ADA, deps);
      return { email: 'a@example.test', comic: true };
    });
    await requestDeletion({ userId: ADA, email: 'a@example.test' }, deps);
    expect(deps.sendNotice).not.toHaveBeenCalled();
  });

  it('says when the plan ended during the 30 days, instead of promising it is back', async () => {
    const { deps } = makeDeps();
    await requestDeletion({ userId: ADA, email: 'a@example.test', jwt: 'j' }, deps);
    vi.mocked(deps.renewal.resume).mockResolvedValueOnce('ended');
    expect(await cancelDeletion(ADA, deps)).toEqual({ available: true, state: 'none', planEnded: true });
  });

  it('a resume that fails keeps the account and says the plan is still set to end', async () => {
    const { deps } = makeDeps();
    await requestDeletion({ userId: ADA, email: 'a@example.test', jwt: 'j' }, deps);
    vi.mocked(deps.renewal.resume).mockRejectedValueOnce(new Error('stripe down'));
    expect(await cancelDeletion(ADA, deps)).toEqual({ available: true, state: 'none', planEnding: true });
  });

  it('is refused once the permanent deletion has begun', async () => {
    const { deps, setRow } = makeDeps();
    setRow(row({ status: 'purging' }));
    await expect(cancelDeletion(ADA, deps)).rejects.toBeInstanceOf(DeletionConflict);
  });
});

describe('purge', () => {
  const OTHER = '7c1d2e3f-4a5b-4c6d-8e7f-901234567890';
  const seed = () => ({
    'comic-assets': [
      `pub/${KEY}/p1.webp`, `pub/${KEY}/og.png`,
      `u/${ADA}/p/proj/img/p1.webp`, `u/${ADA}/p/proj/img/p1-w480.webp`, `u/${ADA}/standalone/x.webp`, `u/${ADA}/tmp/avatar.webp`,
      // The classic lane the browser writes: uploads and the avatar (services/db.ts clientUploadPath).
      `${ADA}/avatar-x.png`, `${ADA}/2b9c.webp`,
      `u/${OTHER}/p/x/img/a.webp`, `${OTHER}/avatar-y.png`, 'pub/OtherKeyOtherKeyOther1/a.webp'
    ],
    'comic-private': [
      `u/${ADA}/p/proj/ref/photo.webp`, `u/${ADA}/p/proj/img/draft-v1-1.webp`,
      // Ada's images held for a safety review, and someone else's.
      `q/${ADA}/proj/held.webp`, `q/${OTHER}/proj/held.webp`
    ]
  });

  it('goes billing, storage, connectors, rows, then the auth user, and leaves others’ files alone', async () => {
    const { deps, log, buckets } = makeDeps({}, seed());
    expect(await purgeAccount(row(), deps)).toBe('purged');
    expect(deps.apple.revoke).toHaveBeenCalledWith(ADA);
    expect(log).toEqual([
      'billing',
      'progress {"purge_step":"billing"}',
      'progress {"purge_step":"storage"}',
      'apple',
      'connectors',
      'progress {"purge_step":"connectors"}',
      'rows',
      'auth'
    ]);
    // The avatar photo and the browser's uploads go too; nothing of Ada's is left at any public URL.
    expect([...buckets.get('comic-assets')!].sort()).toEqual([`${OTHER}/avatar-y.png`, 'pub/OtherKeyOtherKeyOther1/a.webp', `u/${OTHER}/p/x/img/a.webp`]);
    expect([...buckets.get('comic-private')!]).toEqual([`q/${OTHER}/proj/held.webp`]);
  });

  it('never drains a Studio Original’s folder, even if the account’s publication keys name it', async () => {
    const EDITION = 'StudioOriginalKey00001';
    const { deps, buckets } = makeDeps({}, { ...seed(), 'comic-assets': [...seed()['comic-assets'], `pub/${EDITION}/cover.webp`, `pub/${EDITION}/p01_w480.webp`] });
    vi.mocked(deps.store.publicationKeys).mockResolvedValue([KEY, EDITION]);
    vi.mocked(deps.editionKeys).mockResolvedValue(new Set([EDITION]));
    expect(await purgeAccount(row(), deps)).toBe('purged');
    const left = [...buckets.get('comic-assets')!];
    expect(left).toContain(`pub/${EDITION}/cover.webp`);
    expect(left).toContain(`pub/${EDITION}/p01_w480.webp`);
    expect(left.some((p) => p.startsWith(`pub/${KEY}/`))).toBe(false);
  });

  it('while the Studio Originals can’t be read, drains the rest, then fails and backs off with every pub/ folder left; finishes once they can', async () => {
    const { deps, log, buckets } = makeDeps({}, seed());
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(deps.editionKeys).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('database down'));
    expect(await purgeAccount(row(), deps)).toBe('failed');
    // Ada's own lanes went; her publication folder waits; nothing moved past storage.
    expect([...buckets.get('comic-assets')!].sort()).toEqual([`${OTHER}/avatar-y.png`, `pub/${KEY}/og.png`, `pub/${KEY}/p1.webp`, 'pub/OtherKeyOtherKeyOther1/a.webp', `u/${OTHER}/p/x/img/a.webp`]);
    // The normal failed path: the error is recorded and the account waits out a longer lease (an hour after the first
    // failure); the lease is never just handed back for the next pass.
    expect(log.at(-1)).toBe(
      'progress {"last_error":"Publication folders wait: the Studio Originals could not be read","lease_until":"2026-12-10T13:00:00.000Z"}'
    );
    expect(log.some((l) => l.includes('"lease_until":null'))).toBe(false);
    // The sixth failure raises the stuck alert, as any failed pass does.
    expect(await purgeAccount(row({ purge_step: 'billing', attempts: PURGE_STUCK_ATTEMPTS }), deps)).toBe('failed');
    expect(log.at(-1)).toContain('"lease_until":"2026-12-11T12:00:00.000Z"');
    expect(errors.mock.calls.filter(([line]) => String(line).includes('"event":"account_purge_stuck"'))).toHaveLength(1);
    expect(log.some((l) => l.includes('"purge_step":"storage"'))).toBe(false);
    expect(deps.auth.deleteUser).not.toHaveBeenCalled();
    expect(await purgeAccount(row({ purge_step: 'billing', attempts: PURGE_STUCK_ATTEMPTS + 1 }), deps)).toBe('purged');
    expect([...buckets.get('comic-assets')!].some((p) => p.startsWith(`pub/${KEY}/`))).toBe(false);
    errors.mockRestore();
  });

  it('a pass whose budget runs out before the folders are drained only pauses, even while the Studio Originals can’t be read', async () => {
    const many = Array.from({ length: PURGE_OBJECTS_PER_PASS + 40 }, (_, i) => `u/${ADA}/p/proj/img/p${String(i).padStart(4, '0')}.webp`);
    const { deps, log } = makeDeps({}, { 'comic-assets': [...many, `pub/${KEY}/p1.webp`], 'comic-private': [] });
    vi.mocked(deps.editionKeys).mockResolvedValue(null);
    expect(await purgeAccount(row(), deps)).toBe('paused');
    expect(log.at(-1)).toBe('progress {"lease_until":null,"last_error":null,"attempts":0}');
    // The next pass drains the rest, then fails on the held-back publication folder.
    expect(await purgeAccount(row({ purge_step: 'billing', attempts: 2 }), deps)).toBe('failed');
    expect(log.at(-1)).toContain('"last_error":"Publication folders wait: the Studio Originals could not be read"');
  });

  it('ends a subscription the request could not stop, before the rows that link it go; a failure is retried, never skipped', async () => {
    const { deps, log } = makeDeps({}, seed());
    vi.mocked(deps.renewal.cancelAll).mockRejectedValueOnce(new Error('stripe down'));
    expect(await purgeAccount(row(), deps)).toBe('failed');
    expect(deps.store.purgeRows).not.toHaveBeenCalled();
    expect(deps.auth.deleteUser).not.toHaveBeenCalled();
    expect(log.some((l) => l.includes('"purge_step"'))).toBe(false);
    // The next pass starts over at billing, and goes on.
    log.length = 0;
    expect(await purgeAccount(row({ attempts: 2 }), deps)).toBe('purged');
    expect(log[0]).toBe('billing');
    expect(deps.renewal.cancelAll).toHaveBeenCalledTimes(2);
  });

  it('resumes where it stopped: a pass that ran out of budget gives the lease back, the next one finishes', async () => {
    const many = Array.from({ length: PURGE_OBJECTS_PER_PASS + 40 }, (_, i) => `u/${ADA}/p/proj/img/p${String(i).padStart(4, '0')}.webp`);
    const { deps, log, buckets } = makeDeps({}, { 'comic-assets': many, 'comic-private': [] });
    expect(await purgeAccount(row(), deps)).toBe('paused');
    // A pass that only ran out of budget is no failed try: it doesn't count as one, or a big account would be tried last.
    expect(log).toEqual(['billing', 'progress {"purge_step":"billing"}', 'progress {"lease_until":null,"last_error":null,"attempts":0}']);
    expect(buckets.get('comic-assets')!.size).toBe(40);
    expect(deps.auth.deleteUser).not.toHaveBeenCalled();
    log.length = 0;
    expect(await purgeAccount(row({ attempts: 2, purge_step: 'billing' }), deps)).toBe('purged');
    expect(buckets.get('comic-assets')!.size).toBe(0);
    expect(log.at(-1)).toBe('auth');
  });

  it('does every step again on a later pass: what arrived between two passes can’t stay behind or refuse the last step', async () => {
    const { deps, log, buckets } = makeDeps({}, seed());
    vi.mocked(deps.auth.deleteUser).mockRejectedValueOnce(new Error('Database error deleting user'));
    expect(await purgeAccount(row(), deps)).toBe('failed');
    // Meanwhile somebody follows the account and a late upload lands.
    buckets.get('comic-assets')!.add(`u/${ADA}/p/proj/img/late.webp`);
    log.length = 0;
    expect(await purgeAccount(row({ purge_step: 'connectors', attempts: 2 }), deps)).toBe('purged');
    expect(log.filter((l) => !l.startsWith('progress'))).toEqual(['billing', 'apple', 'connectors', 'rows', 'auth']);
    expect([...buckets.get('comic-assets')!].some((p) => p.startsWith(`u/${ADA}/`))).toBe(false);
  });

  it('forgets a request whose account is already gone', async () => {
    const { deps, log } = makeDeps({}, seed());
    vi.mocked(deps.auth.deleteUser).mockResolvedValueOnce('gone');
    expect(await purgeAccount(row({ purge_step: 'connectors' }), deps)).toBe('purged');
    expect(log.slice(-2)).toEqual(['rows', 'forget']);
  });

  it('gets through an account with more published comics than one pass may list', async () => {
    const keys = Array.from({ length: PURGE_LISTS_PER_PASS + 60 }, (_, i) => `Many${String(i).padStart(18, '0')}`);
    const { deps, buckets } = makeDeps({}, { 'comic-assets': keys.map((k) => `pub/${k}/p1.webp`), 'comic-private': [] });
    vi.mocked(deps.store.publicationKeys).mockResolvedValue(keys);
    let passes = 0;
    let outcome = 'paused';
    while (outcome === 'paused' && passes < 6) {
      passes += 1;
      outcome = await purgeAccount(row(), deps);
    }
    expect(outcome).toBe('purged');
    expect(buckets.get('comic-assets')!.size).toBe(0);
  });

  it('revokes Sign in with Apple before the account goes; a passing Apple failure is retried, never skipped', async () => {
    const { deps, log } = makeDeps({}, seed());
    vi.mocked(deps.apple.revoke).mockResolvedValueOnce('failed');
    expect(await purgeAccount(row({ purge_step: 'storage' }), deps)).toBe('failed');
    expect(deps.connectors.revokeAll).not.toHaveBeenCalled();
    expect(deps.store.purgeRows).not.toHaveBeenCalled();
    expect(deps.auth.deleteUser).not.toHaveBeenCalled();
    expect(log.some((l) => l.includes('"purge_step":"connectors"'))).toBe(false);
    // The next pass revokes it and finishes.
    log.length = 0;
    expect(await purgeAccount(row({ purge_step: 'storage', attempts: 2 }), deps)).toBe('purged');
    expect(log.slice(-5)).toEqual(['apple', 'connectors', 'progress {"purge_step":"connectors"}', 'rows', 'auth']);
  });

  it('still deletes in its 30 days when there is no Apple sign-in, or one that can never be revoked from here', async () => {
    for (const outcome of ['none', 'unrevocable'] as const) {
      const { deps } = makeDeps({}, seed());
      vi.mocked(deps.apple.revoke).mockResolvedValueOnce(outcome);
      expect(await purgeAccount(row({ purge_step: 'storage' }), deps)).toBe('purged');
      expect(deps.auth.deleteUser).toHaveBeenCalledTimes(1);
    }
  });

  it('revokes a grant two connectors share once, with the last of them', async () => {
    const conns = [
      { id: 'c-gmail', group: 'google', account: 'ada@example.test' },
      { id: 'c-drive', group: 'google', account: 'ada@example.test' },
      { id: 'c-slack', group: 'slack', account: 'ada' }
    ];
    const seen: string[][] = [];
    // disconnectAccountConnector's rule: revoke upstream only when no other live connection shares the grant.
    const disconnect = vi.fn(async (conn: (typeof conns)[number], list: readonly (typeof conns)[number][]) => {
      seen.push(list.map((c) => c.id));
      return !list.some((o) => o.id !== conn.id && o.group === conn.group && o.account === conn.account);
    });
    const revoked = await revokeAccountConnectors(ADA, { list: async () => conns as never, disconnect: disconnect as never });
    expect(revoked).toBe(2);
    expect(seen).toEqual([['c-gmail', 'c-drive', 'c-slack'], ['c-drive', 'c-slack'], ['c-slack']]);
  });

  it('records a failure and backs the account off for longer each time, so it never holds every slot', async () => {
    const { deps, log } = makeDeps({}, seed());
    vi.mocked(deps.store.purgeRows).mockRejectedValueOnce(new Error('violates foreign key constraint'));
    expect(await purgeAccount(row(), deps)).toBe('failed');
    expect(deps.auth.deleteUser).not.toHaveBeenCalled();
    // now() is 2026-12-10T12:00Z; the first failure waits an hour.
    expect(log.at(-1)).toBe('progress {"last_error":"violates foreign key constraint","lease_until":"2026-12-10T13:00:00.000Z"}');
    expect(purgeRetryDelayMs(1)).toBe(60 * 60_000);
    expect(purgeRetryDelayMs(3)).toBe(4 * 60 * 60_000);
    expect(purgeRetryDelayMs(PURGE_STUCK_ATTEMPTS)).toBe(24 * 60 * 60_000);
    expect(purgeRetryDelayMs(40)).toBe(24 * 60 * 60_000);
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
    vi.mocked(deps.store.owing).mockClear();
    vi.mocked(deps.store.claim).mockRejectedValueOnce(new DeletionUnavailable());
    expect(await runDuePurges(deps)).toEqual([]);
    expect(deps.store.owing).not.toHaveBeenCalled();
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

  it("empties the library's bucket too, and passes one that was never made", async () => {
    expect(defaultDeps().buckets).toContain('chat-library');
    const answer = { data: null as unknown, error: null as { message: string } | null };
    const storage = supabaseDeletionStorage((() => ({ storage: { from: () => ({ list: async () => answer }) } })) as never);
    answer.error = { message: 'Bucket not found' };
    expect(await storage.list('chat-library', `u/${ADA}`, 100)).toEqual([]);
    answer.error = { message: 'upstream timed out' };
    await expect(storage.list('chat-library', `u/${ADA}`, 100)).rejects.toThrow('Storage list failed');
  });
});
