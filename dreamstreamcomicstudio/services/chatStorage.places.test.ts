// @vitest-environment jsdom
// What a place service only lends (where a place is, its rating, hours, photo and reviews) may be on the screen and
// nowhere else: not in the chat this browser stores, not in the copy that goes to the account, and not in a chat stored
// before that rule. The chat that is open keeps all of it, so the next question can still be about it.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeIndexedDb } from '../tests/fakeIndexedDb';

const A = '11111111-1111-4111-8111-111111111111';
const cloud = vi.hoisted(() => ({
  user: null as string | null,
  rows: [] as { user_id: string; kind: string; data: Record<string, unknown> }[],
  upserts: [] as { key: string; user_id: string; kind: string; data: Record<string, unknown> }[],
  selects: [] as { columns: string; rows: number }[]
}));
vi.mock('./supabase', async () => {
  const { makeFakeChatSyncSupabase } = await import('./chatSync.testkit');
  return { supabase: makeFakeChatSyncSupabase(cloud) };
});
const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
afterAll(() => vi.unstubAllGlobals());

import { createEmptySession, getChatSession, listChatSessions, saveChatSession, saveChatSessionHere, setChatSessionUser, syncFromCloud, type ChatSession } from './chatStorage';
import { setLocalOwner } from './localOwner';

const flush = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0)); };
const LENT = /38\.7123|12 Rua|"rating"|812|pics\.example/;
const chat = (): ChatSession => {
  const patio = { name: 'Patio', lat: 38.7123, lng: -9.13, address: '12 Rua Example', rating: 4.3, reviewCount: 812, image: 'https://pics.example.org/a.jpg', source: 'Foursquare', sourceUrl: 'https://foursquare.com/v/abc123' };
  const card = () => ({ type: 'places_results', data: { query: 'tapas', near: 'Lisbon', results: [patio] }, origin: { tool: 'find_places', args: { query: 'tapas', near: 'Lisbon' } } });
  const found = () => [{ tool: 'find_places', text: '[1] Patio · 12 Rua Example · 812 reviews' }];
  return {
    ...createEmptySession(), title: 'Tapas',
    turns: [{ id: 't1', role: 'user', content: 'Tapas near Lisbon' }, { id: 't2', role: 'assistant', content: 'Try Patio.', artifacts: [card()], gathered: found(), variants: [{ content: 'Before', artifacts: [card()], gathered: found() }] }]
  } as unknown as ChatSession;
};
const stored = () => JSON.stringify(idb.rows('dreamstream_chat', 'sessions'));
/** A chat as this browser stored it before the rule. */
const storeAsBefore = (row: ChatSession) =>
  new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('dreamstream_chat');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('sessions', 'readwrite');
      tx.objectStore('sessions').put(row);
      tx.oncomplete = () => resolve();
    };
  });

beforeEach(async () => {
  localStorage.clear();
  idb.reset();
  Object.assign(cloud, { user: A, rows: [], upserts: [] });
  setLocalOwner(A);
  setChatSessionUser(A);
  await listChatSessions();
});

describe('places in a stored chat', () => {
  it('are stored and sent as names and links, and stay whole in the chat that is open', async () => {
    const s = chat();
    const before = JSON.stringify(s.turns);
    await saveChatSession(s);
    await flush();
    expect(stored()).not.toMatch(LENT);
    expect(cloud.upserts).toHaveLength(1);
    expect(JSON.stringify(cloud.upserts)).not.toMatch(LENT);
    expect(JSON.stringify(s.turns)).toBe(before);
    const back = await getChatSession(s.id);
    expect(back!.turns[1]).toMatchObject({ content: 'Try Patio.', artifacts: [{ origin: { tool: 'find_places', args: { query: 'tapas', near: 'Lisbon' } }, data: { lent: 'away', results: [{ name: 'Patio', sourceUrl: 'https://foursquare.com/v/abc123' }] } }] });
  });

  it('are stored that way while the answer is still being written', async () => {
    await saveChatSessionHere(chat());
    expect(stored()).not.toMatch(LENT);
  });

  it('lose the rest when a chat from before the rule is read, here and in the account once it is saved', async () => {
    await storeAsBefore({ ...chat(), ownerUserId: A });
    expect(stored()).toMatch(LENT);
    const [read] = await listChatSessions();
    expect(JSON.stringify(read)).not.toMatch(LENT);
    await saveChatSession(read);
    await flush();
    expect(stored() + JSON.stringify(cloud.rows)).not.toMatch(LENT);
  });

  it('leave the disk once the chats are listed, whoever they belong to, and nothing is sent for it', async () => {
    const B = '22222222-2222-4222-8222-222222222222';
    const rows = [{ ...chat(), ownerUserId: A, updatedAt: 5, rev: 'cloud.5' }, { ...chat(), ownerUserId: B, updatedAt: 6 }];
    for (const row of rows) await storeAsBefore(row);
    await listChatSessions();
    await flush();
    expect(stored()).not.toMatch(LENT);
    const now = idb.rows('dreamstream_chat', 'sessions') as unknown as ChatSession[];
    for (const row of rows) expect(now.find((r) => r.id === row.id)).toMatchObject({ updatedAt: row.updatedAt, ownerUserId: row.ownerUserId, title: 'Tapas' });
    expect(now.find((r) => r.id === rows[0].id)?.rev).toBe('cloud.5');
    expect(cloud.upserts).toEqual([]);
  });

  it('do not come back from what the account still holds of an older chat', async () => {
    const old = { ...chat(), ownerUserId: A, updatedAt: 1_000 };
    cloud.rows.push({ user_id: A, kind: 'session', data: JSON.parse(JSON.stringify(old)) });
    await syncFromCloud();
    await flush();
    expect(stored()).toContain('Try Patio.');
    expect(stored()).not.toMatch(LENT);
  });

  it('do not come back when a chat is joined with the account’s copy', async () => {
    const old = { ...chat(), ownerUserId: A, updatedAt: 1_000 };
    cloud.rows.push({ user_id: A, kind: 'session', data: JSON.parse(JSON.stringify(old)) });
    // This device never saw the account's copy, so the upload finds it there and joins the two.
    await saveChatSession({ ...old, updatedAt: 2_000, turns: [...old.turns.slice(0, 1), { id: 't9', role: 'user', content: 'Or pizza?' } as ChatSession['turns'][number]] });
    await flush();
    expect(JSON.stringify(cloud.rows)).toContain('Or pizza?');
    expect(JSON.stringify(cloud.rows)).toContain('Try Patio.');
    expect(stored() + JSON.stringify(cloud.rows)).not.toMatch(LENT);
  });
});
