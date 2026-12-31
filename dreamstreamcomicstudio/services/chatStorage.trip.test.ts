// @vitest-environment jsdom
// What a map service only lends (its times, its fares, its pictures) may be on the screen and nowhere else: not in the
// chat this browser stores, not in the copy that goes to the account, and not in a chat stored before that rule.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../shared/trip/sample';
import type { TripBoardData } from '../shared/trip/types';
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

import { branchSession, createEmptySession, getChatSession, listChatSessions, saveChatSession, saveChatSessionHere, setChatSessionUser, type ChatSession } from './chatStorage';
import { setLocalOwner } from './localOwner';

const flush = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0)); };
const LENT = /LENT WORDS|1h Lent|"minutes":181|4321/;
/** A trip whose way to Porto was told by a map service, with the fare and the words that came with it. */
const board = (): TripBoardData => {
  const b = sampleTripBoard();
  b.sources.push({ key: 'maps', url: 'https://www.google.com/maps', title: 'Google Maps: Lisbon to Porto', site: 'google.com', credit: 'Google Maps', snippet: 'LENT WORDS', readAt: '2026-12-01T00:00:00Z' });
  const way = b.legs.find((l) => l.key === 'leg-lis-opo')!.options[0];
  Object.assign(way, { minutes: 181, minutesBasis: 'live', runs: '1h Lent', src: ['maps'], price: { low: 4321, currency: 'EUR', per: 'person', basis: 'live', src: ['maps'] } });
  return b;
};
const chat = (): ChatSession => {
  const card = () => ({ type: 'trip_board', data: board() });
  return {
    ...createEmptySession(), title: 'Portugal',
    turns: [{ id: 't1', role: 'user', content: 'Plan it' }, { id: 't2', role: 'assistant', content: 'Done', artifacts: [card()], variants: [{ content: 'Before', artifacts: [card()] }] }]
  } as unknown as ChatSession;
};
const trips = (s: ChatSession | undefined) => (s!.turns[1].artifacts![0].data as unknown as TripBoardData);

beforeEach(async () => {
  localStorage.clear();
  idb.reset();
  Object.assign(cloud, { user: A, rows: [], upserts: [] });
  setLocalOwner(A);
  setChatSessionUser(A);
  await listChatSessions();
});

describe('a trip in a stored chat', () => {
  it('is stored, sent and copied without what was only lent, and stays whole on the screen', async () => {
    const s = chat();
    expect(JSON.stringify(s)).toMatch(LENT);
    await saveChatSession(s);
    await flush();
    expect(JSON.stringify(idb.rows('dreamstream_chat', 'sessions'))).not.toMatch(LENT);
    expect(cloud.upserts).toHaveLength(1);
    expect(JSON.stringify(cloud.upserts)).not.toMatch(LENT);
    // The answer that is on the screen now is not touched.
    expect(trips(s).legs.find((l) => l.key === 'leg-lis-opo')!.options[0].minutes).toBe(181);
    const back = await getChatSession(s.id);
    expect(trips(back).legs.find((l) => l.key === 'leg-lis-opo')!.options[0]).toMatchObject({ name: 'Alfa Pendular', lent: 'away' });
    expect(trips(back).stays).toEqual(board().stays);
    expect(JSON.stringify(branchSession(back!, 't2'))).not.toMatch(LENT);
  });

  it('is stored without it while the answer is still being written', async () => {
    await saveChatSessionHere(chat());
    expect(JSON.stringify(idb.rows('dreamstream_chat', 'sessions'))).not.toMatch(LENT);
  });

  it('loses it when a chat from before the rule is read, and is the same afterwards', async () => {
    // The row as an older version of the app wrote it.
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('dreamstream_chat');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('sessions', 'readwrite');
        tx.objectStore('sessions').put({ ...chat(), ownerUserId: A });
        tx.oncomplete = () => resolve();
      };
    });
    expect(JSON.stringify(idb.rows('dreamstream_chat', 'sessions'))).toMatch(LENT);
    const [read] = await listChatSessions();
    expect(JSON.stringify(read)).not.toMatch(LENT);
    await saveChatSession(read);
    await flush();
    expect(JSON.stringify([idb.rows('dreamstream_chat', 'sessions'), cloud.rows])).not.toMatch(LENT);
  });
});
