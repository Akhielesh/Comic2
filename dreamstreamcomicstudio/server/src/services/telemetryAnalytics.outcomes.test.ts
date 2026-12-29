// @vitest-environment node
// What model health starts from after a restart: the day's chat turns, by model. The database is a fake.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ rows: [] as unknown[], error: null as unknown, columns: '', types: [] as string[] }));
vi.mock('./supabase.js', () => {
  const query: Record<string, unknown> = {
    select: (columns: string) => ((db.columns = columns), query),
    in: (_column: string, types: string[]) => ((db.types = types), query),
    gte: () => query,
    order: () => query,
    limit: async () => ({ data: db.rows, error: db.error })
  };
  return {
    getSupabaseCapabilityStatus: () => ({ storagePersistenceEnabled: true }),
    getSupabaseAdmin: () => ({ from: () => query })
  };
});
const { getRecentTextOutcomes } = await import('./telemetryAnalytics.js');

const AT = '2026-12-28T10:00:00.000Z';
const row = (event_type: string, metadata: Record<string, unknown> | null) => ({ event_type, metadata, created_at: AT });

beforeEach(() => {
  db.rows = [];
  db.error = null;
});

describe('the day’s chat turns by model', () => {
  it('reads answers with their wait, failures with their cause, and an empty answer as a failure', async () => {
    db.rows = [
      row('chat_failed', { requestedModel: 'auto', failedModel: 'vendor/b', code: 'MODEL_TIMEOUT' }),
      row('chat_turn', { model: 'vendor/a', empty: true }),
      row('chat_turn', { model: 'vendor/a', ttftMs: 812 })
    ];
    const at = Date.parse(AT);
    // Newest first in the database, oldest first here.
    expect(await getRecentTextOutcomes()).toEqual([
      { at, model: 'vendor/a', ok: true, ttftMs: 812 },
      { at, model: 'vendor/a', ok: false, code: 'EMPTY_ANSWER' },
      { at, model: 'vendor/b', ok: false, code: 'MODEL_TIMEOUT' }
    ]);
    expect(db.types).toEqual(['chat_turn', 'chat_failed']);
    expect(db.columns).not.toContain('user');
  });

  it('leaves out what names no model or no cause', async () => {
    db.rows = [
      row('chat_failed', { requestedModel: 'auto', code: 'MODEL_TIMEOUT' }),
      row('chat_failed', { requestedModel: 'vendor/a' }),
      row('chat_turn', null)
    ];
    expect(await getRecentTextOutcomes()).toEqual([]);
  });

  it('a database that does not answer means nothing is known', async () => {
    db.error = new Error('down');
    expect(await getRecentTextOutcomes()).toEqual([]);
  });
});
