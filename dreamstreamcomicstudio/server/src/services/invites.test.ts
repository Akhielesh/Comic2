// @vitest-environment node
//
// Invite codes: generated with the platform CSPRNG as DS- plus four groups of four symbols from
// the unambiguous alphabet; redeemed by an exact lookup of the normalised code. Codes in the
// first shape (DS-XXXX-XXXX) keep working. Every code that cannot be used (wrong shape, unknown,
// revoked, expired, used up) gets one and the same answer.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const NEW_CODE = 'DS-7K9F-Q3MX-H2WE-5RTA';
const OLD_CODE = 'DS-AB2C-DE3F';
const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  /** Every filter method called on access_invites, in order. */
  inviteFilters: [] as { method: string; col: string; value: unknown }[]
}));

vi.mock('./supabase.js', () => {
  class Query {
    private filters: ((r: Record<string, unknown>) => boolean)[] = [];
    private op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    private payload: unknown;
    private single = false;
    constructor(private table: string) {}
    select() {
      return this;
    }
    insert(payload: unknown) {
      this.op = 'insert';
      this.payload = payload;
      return this;
    }
    update(payload: unknown) {
      this.op = 'update';
      this.payload = payload;
      return this;
    }
    upsert(payload: unknown) {
      this.op = 'upsert';
      this.payload = payload;
      return this;
    }
    private record(method: string, col: string, value: unknown) {
      if (this.table === 'access_invites') db.inviteFilters.push({ method, col, value });
    }
    eq(col: string, value: unknown) {
      this.record('eq', col, value);
      this.filters.push((r) => r[col] === value);
      return this;
    }
    ilike(col: string, value: unknown) {
      this.record('ilike', col, value);
      this.filters.push((r) => String(r[col]).toLowerCase() === String(value).toLowerCase());
      return this;
    }
    like(col: string, value: unknown) {
      this.record('like', col, value);
      return this;
    }
    maybeSingle() {
      this.single = true;
      return this;
    }
    then<T>(resolve: (v: { data: unknown; error: unknown }) => T) {
      const rows = db.tables[this.table] || (db.tables[this.table] = []);
      if (this.op === 'insert') {
        const list = (Array.isArray(this.payload) ? this.payload : [this.payload]) as Record<string, unknown>[];
        const inserted = list.map((row, i) => ({ id: `${this.table}-${rows.length + i + 1}`, ...row }));
        rows.push(...inserted);
        return Promise.resolve({ data: inserted, error: null }).then(resolve);
      }
      if (this.op === 'upsert') return Promise.resolve({ data: null, error: null }).then(resolve);
      const matched = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === 'update') {
        for (const r of matched) Object.assign(r, this.payload as Record<string, unknown>);
        return Promise.resolve({ data: null, error: null }).then(resolve);
      }
      return Promise.resolve({ data: this.single ? matched[0] ?? null : matched, error: null }).then(resolve);
    }
  }
  return { getSupabaseAdmin: () => ({ from: (table: string) => new Query(table) }) };
});
vi.mock('./mailer.js', () => ({ APP_PUBLIC_URL: 'https://app.example.test', sendBetaInvite: vi.fn(async () => ({ ok: true })) }));
vi.mock('./emailStore.js', () => ({ normalizeEmail: (e: string) => String(e || '').trim().toLowerCase() }));

const { generateCode, generateInvites, isInviteCodeFormat, normalizeInviteCode, redeemInvite, INVITE_CODE_UNUSABLE } =
  await import('./invites.js');

const invite = (code: string, extra: Record<string, unknown> = {}) => ({
  id: `invite-${code}`,
  code,
  status: 'active',
  max_uses: 5,
  use_count: 0,
  expires_at: null,
  metadata: {},
  created_by: null,
  ...extra
});

beforeEach(() => {
  db.tables = { access_invites: [], access_invite_redemptions: [] };
  db.inviteFilters = [];
});

describe('generateCode', () => {
  it('is DS- and four groups of four symbols from the unambiguous alphabet', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateCode();
      expect(code).toMatch(/^DS-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
      expect(isInviteCodeFormat(code)).toBe(true);
    }
  });

  it('draws from the platform CSPRNG, not Math.random', () => {
    const spy = vi.spyOn(Math, 'random');
    generateCode();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('gives a batch of distinct codes', async () => {
    const rows = await generateInvites({ count: 50, createdBy: USER });
    expect(new Set(rows.map((r) => r.code)).size).toBe(50);
  });
});

describe('normalizeInviteCode and the code format', () => {
  it('trims, upper-cases, drops spaces and reads typographic dashes as hyphens', () => {
    expect(normalizeInviteCode('  ds-7k9f-q3mx-h2we-5rta \n')).toBe(NEW_CODE);
    expect(normalizeInviteCode('DS - AB2C - DE3F')).toBe(OLD_CODE);
    expect(normalizeInviteCode('DS–AB2C—DE3F')).toBe(OLD_CODE);
  });

  it('gives nothing for a non-string or an oversized input', () => {
    expect(normalizeInviteCode(42)).toBe('');
    expect(normalizeInviteCode({ code: OLD_CODE })).toBe('');
    expect(normalizeInviteCode('D'.repeat(65))).toBe('');
  });

  it('accepts exactly the two issued shapes', () => {
    expect(isInviteCodeFormat(OLD_CODE)).toBe(true);
    expect(isInviteCodeFormat(NEW_CODE)).toBe(true);
    for (const code of [
      'DS-AB2C',
      'DS-AB2C-DE3F-GH4J',
      'DS-AB2C-DE3F-GH4J-KM5N-PQ6R',
      'DS-AB0C-DE3F', // 0 is not in the alphabet
      'DS-ABIC-DE3F', // nor is I
      'XS-AB2C-DE3F',
      'DS-AB2C-DE3%',
      'DS-AB2C_DE3F',
      'DS-%',
      '%'
    ]) {
      expect(isInviteCodeFormat(code)).toBe(false);
    }
  });
});

describe('redeemInvite', () => {
  it('redeems a new-shape code by an exact lookup of the normalised code', async () => {
    db.tables.access_invites.push(invite(NEW_CODE));
    const out = await redeemInvite({ code: ' ds-7k9f-q3mx-h2we-5rta ', userId: USER, email: 'reader@example.com' });
    expect(out.ok).toBe(true);
    expect(db.inviteFilters[0]).toEqual({ method: 'eq', col: 'code', value: NEW_CODE });
    expect(db.inviteFilters.some((f) => f.method === 'ilike' || f.method === 'like')).toBe(false);
    expect(db.tables.access_invite_redemptions).toHaveLength(1);
    expect(db.tables.access_invites[0].use_count).toBe(1);
  });

  it('keeps redeeming codes in the first shape, referral codes included', async () => {
    db.tables.access_invites.push(invite(OLD_CODE, { label: 'referral', max_uses: 25 }));
    const out = await redeemInvite({ code: 'ds-ab2c-de3f', userId: USER });
    expect(out.ok).toBe(true);
    expect(db.inviteFilters[0]).toEqual({ method: 'eq', col: 'code', value: OLD_CODE });
  });

  it('answers a repeat redemption by the same person as already done', async () => {
    db.tables.access_invites.push(invite(OLD_CODE));
    await redeemInvite({ code: OLD_CODE, userId: USER });
    const again = await redeemInvite({ code: OLD_CODE, userId: USER });
    expect(again).toMatchObject({ ok: true, alreadyRedeemed: true });
  });

  it('gives the same answer for a wrong shape, an unknown, a revoked, an expired and a used-up code', async () => {
    db.tables.access_invites.push(
      invite('DS-RVKD-CDE2', { status: 'revoked' }),
      invite('DS-EXPD-CDE2', { expires_at: '2020-01-01T00:00:00.000Z' }),
      invite('DS-USED-CDE2', { use_count: 1, max_uses: 1, status: 'redeemed' })
    );
    const answers = await Promise.all(
      ['DS-%', 'DS-%-%', 'DS-ZZZZ-ZZZZ', 'DS-RVKD-CDE2', 'DS-EXPD-CDE2', 'DS-USED-CDE2', 'DS-ZZZZ-ZZZZ-ZZZZ-ZZZZ'].map((code) =>
        redeemInvite({ code, userId: USER })
      )
    );
    for (const answer of answers) expect(answer).toEqual({ ok: false, message: INVITE_CODE_UNUSABLE });
    expect(db.tables.access_invite_redemptions).toHaveLength(0);
  });

  it('never looks up a code outside the two shapes', async () => {
    db.tables.access_invites.push(invite(OLD_CODE));
    for (const code of ['DS-%', 'ds-ab2c-%', '%', 'DS-AB2C-DE3_', 'DS-*']) {
      expect(await redeemInvite({ code, userId: USER })).toEqual({ ok: false, message: INVITE_CODE_UNUSABLE });
    }
    expect(db.inviteFilters).toHaveLength(0);
  });

  it('asks for a code when none was given', async () => {
    expect(await redeemInvite({ code: '   ', userId: USER })).toEqual({ ok: false, message: 'Enter an invite code.' });
    expect(await redeemInvite({ code: undefined, userId: USER })).toEqual({ ok: false, message: 'Enter an invite code.' });
    expect(await redeemInvite({ code: 12345678, userId: USER })).toEqual({ ok: false, message: INVITE_CODE_UNUSABLE });
  });
});
