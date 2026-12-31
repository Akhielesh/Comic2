import crypto from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, string | null>;
const tables: Record<string, Row[]> = {};
const calls = { reads: 0, writes: 0 };
/** Runs between a row being read and being written: somebody else using the app at that moment. */
let beforeWrite: ((table: string, row: Row) => void) | null = null;
/** Runs before each page after the first is read. */
let betweenPages: ((table: string) => void) | null = null;
let failWrites = false;
let failReads = false;

const compare = (a: string | null, b: string | null) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
const AFTER_PAIR = /^(\w+)\.gt\."([^"]*)",and\((\w+)\.eq\."([^"]*)",(\w+)\.gt\."([^"]*)"\)$/;

/** Just enough of the database client: select/gt/or/order/limit and update/eq/select, over the rows above. */
const from = (table: string) => ({
  select: () => {
    const order: string[] = [];
    let after: ((row: Row) => boolean) | null = null;
    const query = {
      gt: (column: string, value: string) => { after = (row) => compare(row[column], value) > 0; return query; },
      or: (filter: string) => {
        const parts = AFTER_PAIR.exec(filter);
        if (!parts) throw new Error(`a filter this stand-in does not know: ${filter}`);
        const [, first, firstValue, same, sameValue, second, secondValue] = parts;
        after = (row) => compare(row[first], firstValue) > 0 || (row[same] === sameValue && compare(row[second], secondValue) > 0);
        return query;
      },
      order: (column: string) => { order.push(column); return query; },
      limit: async (count: number) => {
        calls.reads += 1;
        if (failReads) return { data: null, error: { code: '57014' } };
        if (after) betweenPages?.(table);
        const rows = [...(tables[table] ?? [])]
          .sort((a, b) => order.map((c) => compare(a[c], b[c])).find((n) => n) ?? 0)
          .filter((row) => !after || after(row));
        return { data: rows.slice(0, count).map((row) => ({ ...row })), error: null };
      },
    };
    return query;
  },
  update: (change: Row) => {
    const where: Array<[string, string]> = [];
    const query = {
      eq: (column: string, value: string) => { where.push([column, value]); return query; },
      select: async () => {
        calls.writes += 1;
        if (failWrites) return { data: null, error: { code: '57014' } };
        const same = (row: Row, conditions: Array<[string, string]>) => conditions.every(([c, v]) => row[c] === v);
        const keyed = (tables[table] ?? []).find((row) => same(row, where.filter(([c]) => !c.endsWith('iv'))));
        if (keyed) beforeWrite?.(table, keyed);
        const hits = (tables[table] ?? []).filter((row) => same(row, where));
        for (const row of hits) Object.assign(row, change);
        return { data: hits, error: null };
      },
    };
    return query;
  },
});

vi.mock('./supabase.js', () => ({
  getSupabaseAdmin: () => ({ from }),
  getSupabaseCapabilityStatus: () => ({ supabaseConfigured: true, storagePersistenceEnabled: true }),
}));

const { decryptSecret, encryptSecret } = await import('../lib/secureStore.js');
const { resealStoredSecrets, SEALED_STORES, startReseal } = await import('./resealStoredSecrets.js');

const OLD = 'old-service-role-key-of-the-database';
const NEW_SERVICE = 'new-service-role-key-of-the-database';
const OWN = 'own-key-for-stored-secrets-0123456789';
const NAMES = ['SUPABASE_SERVICE_ROLE_KEY', 'SECURE_STORE_KEY', 'SECURE_STORE_PREVIOUS_KEY'];
const put = (vars: Record<string, string>) => {
  for (const name of NAMES) delete process.env[name];
  Object.assign(process.env, vars);
};
const sealed = (text: string) => encryptSecret(text)!;
const doc = (n: number, text = `board ${n}`): Row => {
  const s = sealed(text);
  return { user_id: 'u1', doc_id: `d${String(n).padStart(3, '0')}`, encrypted_data: s.ciphertext, iv: s.iv };
};
const totals = (counts: Awaited<ReturnType<typeof resealStoredSecrets>>, table: string) => counts.find((c) => c.table === table);
const before = { ...process.env };

beforeEach(() => {
  for (const { table } of SEALED_STORES) tables[table] = [];
  Object.assign(calls, { reads: 0, writes: 0 });
  beforeWrite = null;
  betweenPages = null;
  failWrites = false;
  failReads = false;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  put({ SUPABASE_SERVICE_ROLE_KEY: OLD });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const name of NAMES) {
    if (before[name] === undefined) delete process.env[name];
    else process.env[name] = before[name];
  }
});

describe('moving stored secrets to a new key', () => {
  it('moves every row, over several pages, and the service key can then be replaced', async () => {
    tables.user_space_docs = Array.from({ length: 45 }, (_, n) => doc(n));
    tables.user_space_docs.push({ user_id: 'u1', doc_id: 'removed', encrypted_data: null, iv: null });
    const access = sealed('access');
    const refresh = sealed('refresh');
    const only = sealed('only access');
    tables.connection_credentials = [
      { id: 'c1', encrypted_access: access.ciphertext, access_iv: access.iv, encrypted_refresh: refresh.ciphertext, refresh_iv: refresh.iv },
      { id: 'c2', encrypted_access: only.ciphertext, access_iv: only.iv, encrypted_refresh: null, refresh_iv: null },
    ];
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: OWN, SECURE_STORE_PREVIOUS_KEY: OLD });
    const counts = await resealStoredSecrets();
    expect(totals(counts, 'user_space_docs')).toMatchObject({ moved: 45, unreadable: 0, failed: 0 });
    expect(totals(counts, 'connection_credentials')).toMatchObject({ moved: 2, unreadable: 0, failed: 0 });

    put({ SUPABASE_SERVICE_ROLE_KEY: NEW_SERVICE, SECURE_STORE_KEY: OWN });
    expect(tables.user_space_docs.filter((row) => row.iv).map((row) => decryptSecret(row.encrypted_data!, row.iv!)))
      .toEqual(Array.from({ length: 45 }, (_, n) => `board ${n}`));
    const [both, one] = tables.connection_credentials;
    expect(decryptSecret(both.encrypted_access!, both.access_iv!)).toBe('access');
    expect(decryptSecret(both.encrypted_refresh!, both.refresh_iv!)).toBe('refresh');
    expect(decryptSecret(one.encrypted_access!, one.access_iv!)).toBe('only access');
    expect(one.encrypted_refresh).toBeNull();
  });

  it('writes nothing the second time', async () => {
    tables.user_space_docs = [doc(1), doc(2)];
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: OWN, SECURE_STORE_PREVIOUS_KEY: OLD });
    await resealStoredSecrets();
    calls.writes = 0;
    expect(totals(await resealStoredSecrets(), 'user_space_docs')).toMatchObject({ moved: 0, current: 2 });
    expect(calls.writes).toBe(0);
  });

  it('never writes over a change made in the meantime', async () => {
    tables.user_space_docs = [doc(1, 'first version')];
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: OWN, SECURE_STORE_PREVIOUS_KEY: OLD });
    beforeWrite = (_table, row) => {
      const s = sealed('newer version');
      Object.assign(row, { encrypted_data: s.ciphertext, iv: s.iv });
    };
    expect(totals(await resealStoredSecrets(), 'user_space_docs')).toMatchObject({ moved: 0, changedMeanwhile: 1, failed: 0 });
    const [row] = tables.user_space_docs;
    expect(decryptSecret(row.encrypted_data!, row.iv!)).toBe('newer version');
  });

  it('leaves a value no key opens exactly as it is, and counts it', async () => {
    put({ SUPABASE_SERVICE_ROLE_KEY: 'some-other-key-nobody-has-any-more' });
    const lost = sealed('lost');
    tables.user_settings = [{ user_id: 'u1', encrypted_data: lost.ciphertext, iv: lost.iv }];
    const untouched = { ...tables.user_settings[0] };
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: OWN, SECURE_STORE_PREVIOUS_KEY: OLD });
    expect(totals(await resealStoredSecrets(), 'user_settings')).toMatchObject({ moved: 0, unreadable: 1 });
    expect(tables.user_settings[0]).toEqual(untouched);
  });

  it('says when a read or a write failed, and goes on with the next table', async () => {
    const k = sealed('key');
    tables.user_api_keys = [{ id: 'k1', encrypted_key: k.ciphertext, iv: k.iv }];
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: OWN, SECURE_STORE_PREVIOUS_KEY: OLD });
    failWrites = true;
    expect(totals(await resealStoredSecrets(), 'user_api_keys')).toMatchObject({ moved: 0, failed: 1 });
    failReads = true;
    const counts = await resealStoredSecrets();
    expect(counts.map((c) => c.failed)).toEqual(SEALED_STORES.map(() => 1));
    expect(tables.user_api_keys[0]).toEqual({ id: 'k1', encrypted_key: k.ciphertext, iv: k.iv });
  });

  it('misses nobody when rows are removed while it reads', async () => {
    // Several people, so both halves of "after the last row" are used.
    tables.user_space_docs = Array.from({ length: 50 }, (_, n) => ({ ...doc(n), user_id: `u${Math.floor(n / 15)}` }));
    betweenPages = (table) => {
      if (table === 'user_space_docs') tables[table].splice(0, 5);
    };
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: OWN, SECURE_STORE_PREVIOUS_KEY: OLD });
    await resealStoredSecrets();
    put({ SUPABASE_SERVICE_ROLE_KEY: NEW_SERVICE, SECURE_STORE_KEY: OWN });
    expect(tables.user_space_docs).toHaveLength(40);
    expect(tables.user_space_docs.map((row) => decryptSecret(row.encrypted_data!, row.iv!)))
      .toEqual(tables.user_space_docs.map((row) => `board ${Number(row.doc_id!.slice(1))}`));
  });

  it('looks again a minute later, and catches what the server being replaced saved last', async () => {
    vi.useFakeTimers();
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const results = () => info.mock.calls.map((call) => call.map(String).join(' ')).filter((line) => line.includes('stored_secrets_resealed'));
    tables.user_space_docs = [doc(1), doc(2)];
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: OWN, SECURE_STORE_PREVIOUS_KEY: OLD });
    startReseal();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(results()).toHaveLength(1);
    expect(results()[0]).toMatch(/settled\W+false/);

    // The old server finishes a save: sealed with the old key, after the row was read.
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD });
    const late = doc(1, 'saved last');
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: OWN, SECURE_STORE_PREVIOUS_KEY: OLD });
    Object.assign(tables.user_space_docs[0], late);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(results()).toHaveLength(2);
    expect(results()[1]).toMatch(/settled\W+false/);
    await resealStoredSecrets();
    expect(results()[2]).toMatch(/settled\W+true/);

    put({ SUPABASE_SERVICE_ROLE_KEY: NEW_SERVICE, SECURE_STORE_KEY: OWN });
    const [row] = tables.user_space_docs;
    expect(decryptSecret(row.encrypted_data!, row.iv!)).toBe('saved last');
  });

  it('moves settings still in the format the browser once wrote, and nothing else in that format', async () => {
    const key = crypto.pbkdf2Sync('dreamstream-comic-studio-secret-key-v1', 'dreamstream-salt', 100000, 32, 'sha256');
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const words = Buffer.concat([cipher.update('{"version":1}', 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64');
    tables.user_settings = [{ user_id: 'u1', encrypted_data: words, iv: iv.toString('base64') }];
    tables.user_space_docs = [{ user_id: 'u1', doc_id: 'd1', encrypted_data: words, iv: iv.toString('base64') }];
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: OWN, SECURE_STORE_PREVIOUS_KEY: OLD });
    const counts = await resealStoredSecrets();
    expect(totals(counts, 'user_settings')).toMatchObject({ moved: 1, unreadable: 0 });
    expect(totals(counts, 'user_space_docs')).toMatchObject({ moved: 0, unreadable: 1 });
    expect(decryptSecret(tables.user_settings[0].encrypted_data!, tables.user_settings[0].iv!)).toBe('{"version":1}');
  });

  it('says that nothing was moved when the new key is too short to be used', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    tables.user_space_docs = [doc(1)];
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: 'too-short', SECURE_STORE_PREVIOUS_KEY: OLD });
    expect(await resealStoredSecrets()).toEqual([]);
    expect(calls).toEqual({ reads: 0, writes: 0 });
    expect(error.mock.calls.flat().map(String).join(' ')).toContain('stored_secrets_not_resealed');
    expect(info.mock.calls.flat().map(String).join(' ')).not.toContain('stored_secrets_resealed');
  });

  it('does nothing, not even read, unless a key change is under way', async () => {
    tables.user_space_docs = [doc(1)];
    expect(await resealStoredSecrets()).toEqual([]);
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: OWN });
    expect(await resealStoredSecrets()).toEqual([]);
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_PREVIOUS_KEY: OLD });
    expect(await resealStoredSecrets()).toEqual([]);
    expect(calls).toEqual({ reads: 0, writes: 0 });
  });

  it('logs counts, never an id, a value or a key', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    tables.user_space_docs = [doc(7, 'private words')];
    put({ SUPABASE_SERVICE_ROLE_KEY: OLD, SECURE_STORE_KEY: OWN, SECURE_STORE_PREVIOUS_KEY: OLD });
    await resealStoredSecrets();
    const text = info.mock.calls.flat().map(String).join('\n');
    expect(text).toContain('stored_secrets_resealed');
    for (const secret of ['d007', 'u1', 'private words', OLD, OWN]) expect(text).not.toContain(secret);
  });
});

describe('the list of tables', () => {
  it('names every file that seals something, so a new store cannot be forgotten', () => {
    // A file that calls encryptSecret either writes a table listed in SEALED_STORES or is one of the short-lived flows.
    const src = path.resolve(import.meta.dirname, '..');
    const files = (readdirSync(src, { recursive: true }) as string[])
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && !/(secureStore|resealStoredSecrets)\.ts$/.test(file))
      .filter((file) => /\bencryptSecret\(/.test(readFileSync(path.join(src, file), 'utf8')))
      .map((file) => file.split(path.sep).join('/'))
      .sort();
    expect(files).toEqual([
      'connectors/store.ts', // connection_credentials, and connector_oauth_state (minutes)
      'routes/account.ts', // user_api_keys, user_settings
      'routes/spaceDocs.ts', // user_space_docs
      'services/appleLoginAccounts.ts', // the Apple refresh token: see the note in live-security-runbook.md
      'services/appleLoginFlow.ts', // minutes
      'services/googleLoginFlow.ts', // minutes
    ]);
  });
});
