// Test kit: an in-memory `chat_sync` table behind a Supabase-shaped client, for chatSync / chatStorage
// tests. It honours the column list of each select, the `eq` / `in` / `gt` / `gte` / `lt` filters, `order('key')`
// and `range`, and records every select and every write that landed (an upsert or an update), so a test can tell a
// manifest read (`key, updated_at`) from a body read (a select that names `data`). Rows given without `key` / `updated_at` derive them
// from their data, as chatSync.push writes them. Not imported by app code.

export interface FakeChatSyncRow {
  user_id: string;
  kind: string;
  data: Record<string, unknown>;
  key?: string;
  updated_at?: string;
}

export interface FakeChatSyncCloud {
  /** The signed-in user per Supabase (whose token the requests ride on). */
  user: string | null;
  /** Like PostgREST max-rows: no answer holds more rows than this (unset: no cap). */
  maxRows?: number;
  rows: FakeChatSyncRow[];
  /** Every write that landed, whole rows, in order. */
  upserts: { key: string; user_id: string; kind: string; data: Record<string, unknown>; updated_at?: string }[];
  /** Every select: the column list asked for and how many rows came back. */
  selects: { columns: string; rows: number }[];
  /** When set, every write waits for it before it lands (a slow upload). */
  upsertGate?: Promise<void>;
  /** When set, every read waits for it before it is answered (the chats have not come down yet). */
  selectGate?: Promise<void>;
  /**
   * The connection, when a test needs one that is slow, breaks or refuses. It decides about each request: `run` does it
   * and gives the answer, which may still be held or lost; without `run` it never arrived.
   */
  on?: (request: FakeRequest, run: () => Promise<FakeAnswer>) => Promise<FakeAnswer>;
}

export interface FakeRequest {
  op: 'select' | 'upsert' | 'update' | 'delete';
  columns: string;
}
export interface FakeAnswer {
  data: Record<string, unknown>[] | null;
  error: { code?: string; message: string } | null;
  count?: number;
}
/** What a request gets when the connection breaks under it, on the way there or back. */
export const LOST: FakeAnswer = { data: null, error: { message: 'TypeError: Failed to fetch' } };

export const createFakeChatSyncCloud = (): FakeChatSyncCloud => ({ user: null, rows: [], upserts: [], selects: [] });

const asking = (cloud: FakeChatSyncCloud, op: FakeRequest['op'], columns: string, run: () => Promise<FakeAnswer>): Promise<FakeAnswer> =>
  cloud.on ? cloud.on({ op, columns }, run) : run();

export const rowKey = (r: FakeChatSyncRow): string => r.key ?? `${r.kind}:${String(r.data.id)}`;
export const rowUpdatedAt = (r: FakeChatSyncRow): string =>
  r.updated_at ?? new Date(Number(r.data.updatedAt) || 0).toISOString();

/** True for a select that downloads row bodies. */
export const isBodySelect = (columns: string): boolean => columns.split(',').some((c) => c.trim() === 'data');

const project = (r: FakeChatSyncRow, columns: string): Record<string, unknown> => {
  const full: Record<string, unknown> = { key: rowKey(r), user_id: r.user_id, kind: r.kind, data: r.data, updated_at: rowUpdatedAt(r) };
  const out: Record<string, unknown> = {};
  for (const c of columns.split(',').map((x) => x.trim()).filter(Boolean)) out[c] = full[c];
  return out;
};

const query = (cloud: FakeChatSyncCloud, columns: string, opts?: { count?: string }) => {
  const eqs: [string, unknown][] = [];
  let inFilter: [string, unknown[]] | null = null;
  const gts: [string, string][] = [];
  let ordered = false;
  let range: [number, number] | null = null;
  const run = async (): Promise<FakeAnswer> => {
    if (cloud.selectGate) await cloud.selectGate;
    let rows = cloud.rows.filter((r) =>
      eqs.every(([col, v]) => (col === 'key' ? rowKey(r) : (r as unknown as Record<string, unknown>)[col]) === v)
    );
    for (const [col, v] of gts) rows = rows.filter((r) => String(col === 'key' ? rowKey(r) : (r as unknown as Record<string, unknown>)[col]) > v);
    if (inFilter) {
      const [col, values] = inFilter;
      rows = rows.filter((r) => values.includes(col === 'key' ? rowKey(r) : (r as unknown as Record<string, unknown>)[col]));
    }
    if (ordered) rows = [...rows].sort((a, b) => (rowKey(a) < rowKey(b) ? -1 : rowKey(a) > rowKey(b) ? 1 : 0));
    const count = rows.length;
    if (range) rows = rows.slice(range[0], range[1] + 1);
    if (cloud.maxRows !== undefined) rows = rows.slice(0, cloud.maxRows);
    cloud.selects.push({ columns, rows: rows.length });
    return { data: rows.map((r) => project(r, columns)), error: null, ...(opts?.count ? { count } : {}) };
  };
  const builder = {
    eq(col: string, v: unknown) {
      eqs.push([col, v]);
      return builder;
    },
    in(col: string, values: unknown[]) {
      inFilter = [col, values];
      return builder;
    },
    gt(col: string, v: string) {
      gts.push([col, v]);
      return builder;
    },
    order() {
      ordered = true;
      return builder;
    },
    range(from: number, to: number) {
      range = [from, to];
      return builder;
    },
    then: <T>(resolve: (v: FakeAnswer) => T, reject?: (e: unknown) => T) => asking(cloud, 'select', columns, run).then(resolve, reject)
  };
  return builder;
};

type Written = FakeChatSyncCloud['upserts'][number];

/** A write that lands when it is awaited: `rows` says which rows it writes, once any slow upload is let through. */
const writing = (cloud: FakeChatSyncCloud, op: 'upsert' | 'update', rows: () => Written[]) => {
  const land = async (): Promise<FakeAnswer> => {
    if (cloud.upsertGate) await cloud.upsertGate;
    const written = rows();
    const keys = new Set(written.map((r) => r.key));
    cloud.upserts.push(...written);
    // What the table keeps is a copy, as it would be over the network.
    cloud.rows = [...cloud.rows.filter((r) => !keys.has(rowKey(r))), ...written.map((r) => ({ ...r, data: JSON.parse(JSON.stringify(r.data)) as Record<string, unknown> }))];
    return { data: written.map((r) => ({ key: r.key })), error: null };
  };
  const run = () => asking(cloud, op, 'key', land);
  return {
    select: () => run(),
    then: <T>(resolve: (v: FakeAnswer) => T, reject?: (e: unknown) => T) => run().then(resolve, reject)
  };
};

const valueOf = (r: FakeChatSyncRow, col: string) =>
  String(col === 'key' ? rowKey(r) : col === 'updated_at' ? rowUpdatedAt(r) : (r as unknown as Record<string, unknown>)[col]);

/** A Supabase-shaped client over `cloud` (only what chatSync uses). */
export const makeFakeChatSyncSupabase = (cloud: FakeChatSyncCloud) => ({
  auth: { getUser: async () => ({ data: { user: cloud.user ? { id: cloud.user } : null } }) },
  from: () => ({
    select: (columns: string, opts?: { count?: string }) => query(cloud, columns, opts),
    upsert: (row: Written, opts?: { ignoreDuplicates?: boolean }) =>
      writing(cloud, 'upsert', () => (opts?.ignoreDuplicates && cloud.rows.some((r) => rowKey(r) === row.key) ? [] : [row])),
    update: (patch: Partial<Written>) => {
      const tests: ((r: FakeChatSyncRow) => boolean)[] = [];
      const filters = {
        eq: (col: string, v: string) => (tests.push((r) => valueOf(r, col) === v), filters),
        gte: (col: string, v: string) => (tests.push((r) => valueOf(r, col) >= v), filters),
        lt: (col: string, v: string) => (tests.push((r) => valueOf(r, col) < v), filters),
        select: () =>
          writing(cloud, 'update', () =>
            cloud.rows
              .filter((r) => tests.every((ok) => ok(r)))
              .map((r) => ({ key: rowKey(r), user_id: r.user_id, kind: r.kind, data: r.data, updated_at: rowUpdatedAt(r), ...patch }))
          ).select()
      };
      return filters;
    },
    delete: () => {
      const tests: ((r: FakeChatSyncRow) => boolean)[] = [];
      const run = (columns: string) => asking(cloud, 'delete', columns, async () => {
        const gone = cloud.rows.filter((r) => tests.every((ok) => ok(r)));
        cloud.rows = cloud.rows.filter((r) => !gone.includes(r));
        return { data: gone.map((r) => project(r, columns)), error: null };
      });
      const filters = {
        eq: (col: string, v: string) => (tests.push((r) => valueOf(r, col) === v), filters),
        gte: (col: string, v: string) => (tests.push((r) => valueOf(r, col) >= v), filters),
        lt: (col: string, v: string) => (tests.push((r) => valueOf(r, col) < v), filters),
        select: run,
        then: <T>(resolve: (v: FakeAnswer) => T, reject?: (e: unknown) => T) => run('key').then(({ error }) => resolve({ data: null, error }), reject)
      };
      return filters;
    }
  })
});
