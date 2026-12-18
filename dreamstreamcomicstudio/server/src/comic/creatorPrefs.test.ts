// @vitest-environment node
// dr-chatlink: creator preferences. Rows only on the person's tap, never a voice or an age, never for a young creator;
// the Director's block is at most 600 characters and a slow or failing store never holds a turn. Synthetic rows only.
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, type ComicDoc } from '../../../shared/comic/doc.js';
import { CREATOR_PREFS_BLOCK_MAX, creatorPreferenceItems, creatorPreferencesBlock } from '../../../shared/comic/creatorPrefs.js';
import { rememberComicDefaults, savedComicDefaults } from './creatorPrefs.js';
import { creatorPreferencesForTurn, listMemoriesForSettings, rememberCreatorPreferences } from '../services/userMemory.js';
import type { StudioCaps } from '../../../shared/comic/capabilities.js';

const doc = (patch: Partial<ComicDoc> = {}): ComicDoc => ({
  ...createEmptyDoc('55555555-5555-4555-8555-555555555555', 'Moon Fox', 1),
  style: { status: 'locked', name: 'Ink wash', presetId: 'ink_wash', spec: 'SECRET SPEC', refs: [], options: [] } as ComicDoc['style'],
  brief: { title: 'Moon Fox', logline: 'SECRET LOGLINE', audience: 'kids aged 7', notes: [] } as ComicDoc['brief'],
  ...patch
});
const adultCaps = {} as StudioCaps;
const youngCaps = { youngCreator: true } as unknown as StudioCaps;

describe('what Remember for my next comics saves', () => {
  it('the look and the format only: never the story, an audience, an age or a voice', () => {
    const items = creatorPreferenceItems(doc());
    expect(items.map((i) => i.kind)).toEqual(['style', 'preference']);
    expect(items[0].content).toBe('Comic look: Ink wash (preset ink_wash)');
    expect(items[1].content).toMatch(/^Comic format: /);
    const all = JSON.stringify(items);
    for (const word of ['SECRET', 'kids', 'aged', 'voice', 'young', 'Moon Fox']) expect(all).not.toContain(word);
  });

  it('a comic with no look yet saves its format only', () => {
    expect(creatorPreferenceItems(doc({ style: { status: 'empty', refs: [], options: [] } as unknown as ComicDoc['style'] })).map((i) => i.kind)).toEqual(['preference']);
  });
});

describe('the CREATOR PREFERENCES block', () => {
  it('is at most 600 characters, reads only comic_studio style/preference rows, and is null when none', () => {
    const rows = [
      { product: 'comic_studio', kind: 'style', content: 'Comic look: Ink wash' },
      { product: 'chat_connected', kind: 'preference', content: 'From the inbox: SECRET' },
      { product: 'comic_studio', kind: 'fact', content: 'Lives in SECRET town' },
      ...Array.from({ length: 20 }, (_, i) => ({ product: 'comic_studio', kind: 'preference', content: `Comic format: storybook number ${i} ${'x'.repeat(60)}` }))
    ];
    const block = creatorPreferencesBlock(rows)!;
    expect(block.length).toBeLessThanOrEqual(CREATOR_PREFS_BLOCK_MAX);
    expect(block).toMatch(/^CREATOR PREFERENCES/);
    expect(block).toContain('Comic look: Ink wash');
    expect(block).not.toContain('SECRET');
    expect(creatorPreferencesBlock([])).toBeNull();
    expect(creatorPreferencesBlock([{ product: 'chat', kind: 'preference', content: 'x' }])).toBeNull();
  });
});

describe('reading them for a turn (time-boxed, fail-open)', () => {
  it('a slow store gives no rows within the wait', async () => {
    vi.useFakeTimers();
    const never = () => ({ from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ neq: () => ({ in: () => ({ order: () => ({ limit: () => new Promise(() => {}) }) }) }) }) }) }) }) }) as never;
    const pending = creatorPreferencesForTurn('u1', { waitMs: 300, db: never, enabled: async () => true });
    await vi.advanceTimersByTimeAsync(301);
    await expect(pending).resolves.toEqual([]);
    vi.useRealTimers();
  });

  it('a failing store, or memory turned off, gives no rows', async () => {
    const broken = () => { throw new Error('down'); };
    await expect(creatorPreferencesForTurn('u1', { db: broken as never, enabled: async () => true })).resolves.toEqual([]);
    const db = vi.fn();
    await expect(creatorPreferencesForTurn('u1', { db: db as never, enabled: async () => false })).resolves.toEqual([]);
    expect(db).not.toHaveBeenCalled();
  });
});

describe('the routes’ logic', () => {
  it('refuses a young creator, by account or by an age said in the comic, and writes nothing', async () => {
    const remember = vi.fn();
    await expect(rememberComicDefaults({ userId: 'u1', doc: doc(), caps: youngCaps }, { remember })).rejects.toMatchObject({ status: 403 });
    const said = doc({ conversation: [{ id: 'm1', role: 'user', text: "I'm 8 and I love foxes", at: 1 }] as unknown as ComicDoc['conversation'] });
    await expect(rememberComicDefaults({ userId: 'u1', doc: said, caps: adultCaps }, { remember })).rejects.toMatchObject({ status: 403 });
    expect(remember).not.toHaveBeenCalled();
    await expect(savedComicDefaults({ userId: 'u1', caps: youngCaps }, { list: vi.fn() })).resolves.toEqual([]);
  });

  it('saves on the tap, and says so plainly when memory is off', async () => {
    const remember = vi.fn(async () => ({ saved: 2, enabled: true }));
    await expect(rememberComicDefaults({ userId: 'u1', doc: doc(), caps: adultCaps }, { remember })).resolves.toMatchObject({ saved: 2 });
    expect(remember).toHaveBeenCalledWith('u1', creatorPreferenceItems(doc()));
    await expect(rememberComicDefaults({ userId: 'u1', doc: doc(), caps: adultCaps }, { remember: async () => ({ saved: 0, enabled: false }) })).rejects.toMatchObject({ status: 409 });
  });

  // A fake store that records each call: the delete chain records its filters, the upsert its rows.
  const fakeStore = (upsertError: { message: string } | null = null) => {
    const calls: string[] = [];
    const chain = () => {
      const filters: string[] = [];
      const b: Record<string, unknown> = {};
      for (const m of ['eq', 'in', 'not']) b[m] = (...args: unknown[]) => (filters.push(`${m}:${args.map(String).join(' ')}`), b);
      b.then = (resolve: (v: unknown) => void) => (calls.push(`delete[${filters.join('; ')}]`), resolve({ error: null }));
      return b;
    };
    const upsert = (rows: { embedding: unknown; product: string; content_hash: string }[]) => {
      calls.push(`upsert:${rows.map((r) => `${r.product}/${r.embedding}`).join(',')}`);
      return Promise.resolve({ error: upsertError });
    };
    return { calls, db: (() => ({ from: () => ({ delete: chain, upsert }) })) as never };
  };

  it('the store write puts the new set in first, then removes only the old rows it does not hold, with no embedding call', async () => {
    const { calls, db } = fakeStore();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(rememberCreatorPreferences('u1', creatorPreferenceItems(doc()), { db, enabled: async () => true })).resolves.toEqual({ saved: 2, enabled: true });
    expect(calls).toHaveLength(2);
    expect(calls[0]).toBe('upsert:comic_studio/null,comic_studio/null');
    expect(calls[1]).toMatch(/^delete\[eq:user_id u1; eq:product comic_studio; in:kind style,preference; not:content_hash in \([0-9a-f]{64},[0-9a-f]{64}\)\]$/);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('a failed write leaves the earlier defaults in place (nothing is deleted)', async () => {
    const { calls, db } = fakeStore({ message: 'timeout' });
    await expect(rememberCreatorPreferences('u1', creatorPreferenceItems(doc()), { db, enabled: async () => true })).rejects.toThrow('timeout');
    expect(calls).toEqual(['upsert:comic_studio/null,comic_studio/null']);
  });

  it('New comic’s line reads nothing while memory is off, as the Director reads nothing', async () => {
    const list = vi.fn(async () => [{ id: 'r1', product: 'comic_studio', kind: 'style', content: 'Comic look: Ink wash', updated_at: 'x' }]);
    await expect(savedComicDefaults({ userId: 'u1', caps: adultCaps }, { list, enabled: async () => false })).resolves.toEqual([]);
    expect(list).not.toHaveBeenCalled();
    await expect(savedComicDefaults({ userId: 'u1', caps: adultCaps }, { list, enabled: async () => true })).resolves.toEqual([{ kind: 'style', content: 'Comic look: Ink wash' }]);
  });
});

describe('Chat Settings’ list (Saved in your account)', () => {
  const row = (id: string, product = 'chat_studio') => ({ id, product, kind: 'fact', content: `Synthetic memory ${id}`, updated_at: 'x' });

  it('always holds the comic defaults, even past the newest-rows window, once each', async () => {
    const recent = Array.from({ length: 100 }, (_, i) => row(`m${i}`));
    const comic = [row('c1', 'comic_studio'), row('m3', 'comic_studio')];
    const out = await listMemoriesForSettings('u1', { recent: async () => recent, comic: async () => comic });
    expect(out).toHaveLength(101);
    expect(out.filter((r) => r.product === 'comic_studio').map((r) => r.id)).toEqual(['c1']);
    expect(out.filter((r) => r.id === 'm3')).toHaveLength(1);
  });

  it('a failed comic read leaves the list as it was', async () => {
    const recent = [row('m1')];
    await expect(listMemoriesForSettings('u1', { recent: async () => recent, comic: async () => { throw new Error('down'); } })).resolves.toEqual(recent);
  });
});
