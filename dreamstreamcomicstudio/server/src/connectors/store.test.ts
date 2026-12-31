import { beforeEach, describe, expect, it, vi } from 'vitest';

const upsert = vi.hoisted(() => vi.fn());
/** One stored row, and what somebody else writes to it between a read and the write that follows. */
const stored = vi.hoisted(() => ({ row: null as null | { updated_at: string; metadata: Record<string, unknown> }, between: null as null | (() => void) }));
vi.mock('../services/supabase.js', () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      upsert: (row: unknown, options: unknown) => {
        upsert(row, options);
        return { select: () => ({ single: async () => ({ data: { id: 'c1' }, error: null }) }) };
      },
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
          eq: (_column: string, updatedAt: string) => ({
            select: async () => {
              if (stored.row?.updated_at !== updatedAt) return { data: [], error: null };
              Object.assign(stored.row, patch);
              return { data: [{ id: 'c1' }], error: null };
            }
          })
        })
      })
    })
  })
}));

import { changeConnectionMetadata, upsertConnection } from './store.js';

const base = { userId: 'u1', connectorId: 'github', authType: 'user_oauth' as const, accountIdentifier: 'octo' };

beforeEach(() => upsert.mockClear());

describe('connecting the same account again', () => {
  it('does not name the metadata column when it is to be kept, so the stored value stays', async () => {
    await upsertConnection({ ...base, keepMetadata: true });
    expect(upsert.mock.calls[0][0]).not.toHaveProperty('metadata');
    expect(upsert.mock.calls[0][1]).toEqual({ onConflict: 'user_id,connector_id,account_identifier' });
  });

  it('starts afresh otherwise, as before', async () => {
    await upsertConnection(base);
    expect(upsert.mock.calls[0][0]).toMatchObject({ metadata: {} });
  });
});

describe('changing the metadata of a connection', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const note = (current: Record<string, unknown>) => ({ ...current, noted: true });

  it('keeps what somebody else wrote in between', async () => {
    stored.row = { updated_at: '1', metadata: { allowed: ['a', 'b'] } };
    stored.between = () => {
      stored.between = null;
      stored.row = { updated_at: '2', metadata: { allowed: ['a'] } };
    };
    await changeConnectionMetadata(id, note);
    expect(stored.row.metadata).toEqual({ allowed: ['a'], noted: true });
  });

  it('gives up on a row that never stands still, and does nothing for one that is gone', async () => {
    let n = 0;
    stored.row = { updated_at: 'first', metadata: {} };
    stored.between = () => void (stored.row!.updated_at = String(++n));
    await expect(changeConnectionMetadata(id, note)).rejects.toThrow('kept changing');
    expect(stored.row.metadata).toEqual({});
    Object.assign(stored, { row: null, between: null });
    await expect(changeConnectionMetadata(id, note)).resolves.toBeUndefined();
  });
});
