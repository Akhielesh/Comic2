// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ writes: [] as string[], fail: false }));
vi.mock('./supabase', () => {
  const done = (what: string) => {
    db.writes.push(what);
    return db.fail ? Promise.reject(new Error('offline')) : Promise.resolve({ error: null });
  };
  const filters = { eq: () => filters, neq: () => done('delete') };
  return { supabase: { from: () => ({ upsert: () => done('upsert'), delete: () => filters }) } };
});

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 1), toFake: ['Date'] });
  db.writes = [];
  db.fail = false;
});
afterEach(() => vi.useRealTimers());

it('the session events of one page load write the device once; a later return writes it again', async () => {
  const { registerDevice } = await import('./deviceSessions');
  await Promise.all([registerDevice('a'), registerDevice('a')]);
  await registerDevice('a');
  expect(db.writes).toEqual(['upsert', 'delete']);
  await registerDevice('b');
  expect(db.writes).toHaveLength(4);
  vi.setSystemTime(Date.now() + 11 * 60_000);
  await registerDevice('b');
  expect(db.writes).toHaveLength(6);
});

it('a write that failed is tried at the next event', async () => {
  const { registerDevice } = await import('./deviceSessions');
  db.fail = true;
  await registerDevice('a');
  db.fail = false;
  await registerDevice('a');
  expect(db.writes).toEqual(['upsert', 'upsert', 'delete']);
});
