// @vitest-environment jsdom
// One chat, two devices (or two tabs): each save writes the whole chat, so a copy that does not know what the other one
// added must never take its place. Real chatStorage + chatSync over an in-memory IndexedDB and chat_sync table.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeIndexedDb } from '../tests/fakeIndexedDb';
import type { FakeChatSyncCloud } from './chatSync.testkit';

const A = '11111111-1111-4111-8111-111111111111';
const cloud = vi.hoisted(() => ({ user: null, rows: [], upserts: [], selects: [] }) as unknown as FakeChatSyncCloud);
vi.mock('./supabase', async () => {
  const { makeFakeChatSyncSupabase } = await import('./chatSync.testkit');
  return { supabase: makeFakeChatSyncSupabase(cloud) };
});
const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
afterAll(() => vi.unstubAllGlobals());

import {
  createEmptySession, deleteChatSession, getChatSession, listChatSessions, onChatRowChanged, refreshChatSession, restoreChatSession, saveChatSession, saveChatSessionHere, setChatSessionUser,
  syncFromCloud, type ChatSession, type ChatTurn
} from './chatStorage';
import { readSyncBase } from './chatSync';
import { isBodySelect } from './chatSync.testkit';
import { setLocalOwner } from './localOwner';

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};
const T0 = Date.UTC(2026, 10, 5, 12, 0, 0);
const asked = (n: number, at = T0 + n * 1000): ChatTurn[] => [
  { id: `q${n}`, role: 'user', content: `Question ${n}`, createdAt: at },
  { id: `a${n}`, role: 'assistant', content: `Answer ${n}`, createdAt: at + 1, durationMs: 10 }
];
const contents = (s: ChatSession | undefined) => s?.turns.map((t) => t.content);
const inCloud = (id: string) => cloud.rows.find((r) => r.key === `session:${id}`)?.data as unknown as ChatSession | undefined;
/** The other device saves the chat as it has it. */
const otherDevice = (s: ChatSession, at: number) => {
  cloud.rows = [...cloud.rows.filter((r) => r.key !== `session:${s.id}`), {
    key: `session:${s.id}`, user_id: A, kind: 'session', data: { ...s, updatedAt: at } as unknown as Record<string, unknown>, updated_at: new Date(at).toISOString()
  }];
};
/** Another tab of this device saves it: the shared store holds its row, under its own mark. */
const otherTab = (s: ChatSession, at: number) => idb.seed('dreamstream_chat', 'sessions', [{ ...s, updatedAt: at, rev: `page.other-${at}` } as unknown as Record<string, unknown>]);

let mine: ChatSession;
beforeEach(async () => {
  localStorage.clear();
  idb.reset();
  Object.assign(cloud, { user: A, rows: [], upserts: [], selects: [], upsertGate: undefined });
  setChatSessionUser(A);
  setLocalOwner(A);
  await listChatSessions(); // creates the database
  mine = { ...createEmptySession(), title: 'Tides', turns: asked(1), updatedAt: T0 };
  await saveChatSession(mine);
  await flush();
  cloud.upserts = [];
  cloud.selects = [];
});

describe('a chat the other device went on with', () => {
  it('a message typed here is added to it, never written over it', async () => {
    otherDevice({ ...mine, turns: [...asked(1), ...asked(2)] }, T0 + 60_000);
    const heard: ChatSession[] = [];
    const off = onChatRowChanged((c) => heard.push(c.session));
    // This device never heard of question 2.
    await saveChatSession({ ...mine, turns: [...asked(1), ...asked(3)], updatedAt: T0 + 90_000 });
    await flush();
    off();
    const all = ['Question 1', 'Answer 1', 'Question 2', 'Answer 2', 'Question 3', 'Answer 3'];
    expect(contents(inCloud(mine.id))).toEqual(all);
    // Kept here as well, and told to the page that shows the chat.
    expect(contents(await getChatSession(mine.id))).toEqual(all);
    expect(contents(heard[heard.length - 1])).toEqual(all);
    // Both sides agree now: the next mount moves nothing.
    cloud.upserts = [];
    cloud.selects = [];
    await syncFromCloud();
    await flush();
    expect(cloud.upserts).toEqual([]);
    expect(cloud.selects.filter((s) => isBodySelect(s.columns))).toEqual([]);
  });

  it('even when the other device wrote later than this one', async () => {
    otherDevice({ ...mine, turns: [...asked(1), ...asked(2)] }, T0 + 90_000);
    await saveChatSession({ ...mine, turns: [...asked(1), ...asked(3)], updatedAt: T0 + 60_000 });
    await flush();
    expect(inCloud(mine.id)?.turns).toHaveLength(6);
    expect(readSyncBase(A)[`session:${mine.id}`]).toBe(inCloud(mine.id)?.updatedAt);
  });

  it('several quick saves here still keep what the other device added', async () => {
    otherDevice({ ...mine, turns: [...asked(1), ...asked(2)] }, T0 + 60_000);
    let turns = asked(1);
    for (const n of [3, 4, 5]) {
      turns = [...turns, ...asked(n)];
      void saveChatSession({ ...mine, turns, updatedAt: T0 + 60_000 + n });
    }
    await flush();
    expect(inCloud(mine.id)?.turns.map((t) => t.id)).toEqual(['q1', 'a1', 'q2', 'a2', 'q3', 'a3', 'q4', 'a4', 'q5', 'a5']);
  });

  it('a sync that finds both sides changed joins them and sends the result', async () => {
    cloud.user = null; // written while offline
    await saveChatSession({ ...mine, turns: [...asked(1), ...asked(3)], updatedAt: T0 + 30_000 });
    await flush();
    cloud.user = A;
    otherDevice({ ...mine, turns: [...asked(1), ...asked(2)] }, T0 + 60_000);
    await syncFromCloud();
    await flush();
    expect(contents(await getChatSession(mine.id))).toHaveLength(6);
    expect(contents(inCloud(mine.id))).toHaveLength(6);
  });

  it('a chat saved while the sync was reading is joined, not replaced', async () => {
    otherDevice({ ...mine, turns: [...asked(1), ...asked(2)] }, T0 + 60_000);
    const syncing = syncFromCloud();
    await saveChatSession({ ...mine, turns: [...asked(1), ...asked(3)], updatedAt: T0 + 61_000 });
    await syncing;
    await flush();
    expect(contents(await getChatSession(mine.id))).toHaveLength(6);
    expect(contents(inCloud(mine.id))).toHaveLength(6);
  });

  it('a chat nobody else changed goes up as one write, with nothing read', async () => {
    await saveChatSession({ ...mine, turns: [...asked(1), ...asked(3)], updatedAt: T0 + 90_000 });
    await flush();
    expect(cloud.upserts).toHaveLength(1);
    expect(cloud.selects).toEqual([]);
    // The mark a stored row carries on this device is not sent.
    expect(cloud.upserts[0].data).not.toHaveProperty('rev');
  });

  it('a chat taken out on this page while its save was meeting another copy stays out', async () => {
    otherDevice({ ...mine, turns: [...asked(1), ...asked(2)] }, T0 + 60_000);
    const { deleteChatSession } = await import('./chatStorage');
    await saveChatSession({ ...mine, turns: [...asked(1), ...asked(3)], updatedAt: T0 + 90_000 });
    await deleteChatSession(mine.id);
    await flush();
    expect(inCloud(mine.id)).toBeUndefined();
    expect(await getChatSession(mine.id)).toBeUndefined();
  });
});

describe('coming back to the page', () => {
  it('brings what the other device added to the open chat: one small question, and the chat only when it changed', async () => {
    await refreshChatSession(mine.id);
    expect(cloud.selects).toEqual([{ columns: 'key, updated_at', rows: 1 }]);

    otherDevice({ ...mine, turns: [...asked(1), ...asked(2)] }, T0 + 60_000);
    const heard: { replaced?: number; session: ChatSession }[] = [];
    const off = onChatRowChanged((c) => heard.push(c));
    await refreshChatSession(mine.id);
    off();
    expect(contents(await getChatSession(mine.id))).toHaveLength(4);
    // Nothing was changed here: the page may take the row as it is.
    expect(heard).toHaveLength(1);
    expect(heard[0].replaced).toBe(T0);
    expect(cloud.upserts).toEqual([]);
  });

  it('asks nothing for a chat that is not kept yet, or without an account', async () => {
    await refreshChatSession('a-new-chat');
    setChatSessionUser(null);
    localStorage.clear();
    await refreshChatSession(mine.id);
    expect(cloud.selects).toEqual([]);
  });
});

describe('two tabs of one device', () => {
  it('a tab that never saw what the other tab saved adds to it', async () => {
    const [here] = await listChatSessions();
    otherTab({ ...here, turns: [...asked(1), ...asked(2)] }, T0 + 5_000);
    const heard: ChatSession[] = [];
    const off = onChatRowChanged((c) => heard.push(c.session));
    await saveChatSession({ ...here, turns: [...asked(1), ...asked(3)], updatedAt: T0 + 9_000 });
    await flush();
    off();
    expect(contents(await getChatSession(mine.id))).toHaveLength(6);
    expect(contents(inCloud(mine.id))).toHaveLength(6);
    expect(heard[0].turns).toHaveLength(6);
  });

  it('goes on adding until the page has taken the joined copy, then saves as before', async () => {
    const [here] = await listChatSessions();
    otherTab({ ...here, turns: [...asked(1), ...asked(2)] }, T0 + 5_000);
    // Two saves by a page that has not taken the joined copy yet (an answer growing).
    await saveChatSessionHere({ ...here, turns: [...asked(1), ...asked(3)], updatedAt: T0 + 9_000 });
    await saveChatSessionHere({ ...here, turns: [...asked(1), ...asked(3), ...asked(4)], updatedAt: T0 + 9_500 });
    const joined = (await getChatSession(mine.id))!;
    expect(joined.turns).toHaveLength(8);
    // The page has it: what it leaves out now is left out.
    await saveChatSessionHere({ ...joined, turns: joined.turns.slice(0, 2), updatedAt: T0 + 9_900 });
    expect((await getChatSession(mine.id))?.turns).toHaveLength(2);
  });
});

describe('two pages open on one chat, each saving more than once', () => {
  /** A second tab, with the code and the memory of its own page, over the same store and account. */
  const openTab = async () => {
    vi.resetModules();
    const tab = await import('./chatStorage');
    (await import('./localOwner')).setLocalOwner(A);
    tab.setChatSessionUser(A);
    return tab;
  };
  const questions = (s: ChatSession | undefined) => s?.turns.filter((t) => t.role === 'user').map((t) => t.content);
  const all = ['Question 1', 'Question 2', 'Question 3'];

  it('a tab that read the chat after the first save of the other one adds to what the later saves brought', async () => {
    const tab = await openTab();
    const [seen] = await tab.listChatSessions();
    await saveChatSession({ ...mine, turns: [...asked(1), ...asked(2)], updatedAt: T0 + 5_000 });
    await flush();
    await tab.saveChatSession({ ...seen, turns: [...asked(1), ...asked(3)], updatedAt: T0 + 9_000 });
    await flush();
    expect(questions(await getChatSession(mine.id))).toEqual(all);
    expect(questions(inCloud(mine.id))).toEqual(all);
    // Its own next save is one of a page that has them all, or is joined again: nothing goes either way.
    await tab.saveChatSessionHere({ ...seen, turns: [...asked(1), ...asked(3)], updatedAt: T0 + 9_500 });
    expect(questions(await getChatSession(mine.id))).toEqual(all);
  });

  it('and hears of them when it asks, though the same page wrote both', async () => {
    const tab = await openTab();
    const [seen] = await tab.listChatSessions();
    await saveChatSession({ ...mine, turns: [...asked(1), ...asked(2)], updatedAt: T0 + 5_000 });
    await flush();
    const heard: ChatSession[] = [];
    const off = tab.onChatRowChanged((c) => heard.push(c.session));
    await tab.refreshChatSession(mine.id);
    off();
    expect(questions(heard[0])).toEqual(all.slice(0, 2));
    // How a page tells a copy it holds already from one it does not (AIChatPlatform takeRow).
    expect(heard[0].rev).not.toBe(seen.rev);
  });

  it('deleted in the tab with the older copy, Undo brings back all of it', async () => {
    const tab = await openTab();
    const [seen] = await tab.listChatSessions();
    await saveChatSession({ ...mine, turns: [...asked(1), ...asked(2)], updatedAt: T0 + 5_000 });
    await flush();
    const taken = tab.deleteChatSession(mine.id);
    await flush();
    await tab.restoreChatSession(seen, taken);
    await flush();
    expect(questions(await getChatSession(mine.id))).toEqual(all.slice(0, 2));
    expect(questions(inCloud(mine.id))).toEqual(all.slice(0, 2));
  });
});

describe('a chat deleted on one device', () => {
  let other: ChatSession;
  beforeEach(async () => {
    other = { ...createEmptySession(), title: 'Winds', turns: asked(5), updatedAt: T0 + 10 };
    await saveChatSession(other);
    await flush();
    await syncFromCloud();
    await flush();
    cloud.upserts = [];
  });
  const deletedThere = (id: string) => { cloud.rows = cloud.rows.filter((r) => r.key !== `session:${id}`); };

  it('goes from the other one too, instead of being sent back', async () => {
    deletedThere(mine.id);
    await syncFromCloud();
    await flush();
    expect((await listChatSessions()).map((s) => s.title)).toEqual(['Winds']);
    expect(cloud.upserts).toEqual([]);
    expect(readSyncBase(A)).not.toHaveProperty(`session:${mine.id}`);
  });

  it('stays, and goes back up, when it was written in here since', async () => {
    cloud.user = null;
    await saveChatSession({ ...mine, turns: [...asked(1), ...asked(2)], updatedAt: T0 + 30_000 });
    await flush();
    cloud.user = A;
    deletedThere(mine.id);
    await syncFromCloud();
    await flush();
    expect(contents(inCloud(mine.id))).toHaveLength(4);
    expect(await listChatSessions()).toHaveLength(2);
  });

  it('is never read out of an account that holds nothing this device knows, or a chat sent while the sync was reading', async () => {
    cloud.rows = [];
    await syncFromCloud();
    await flush();
    expect(await listChatSessions()).toHaveLength(2);

    // Written and sent after the list of chats was read, so the list does not have it.
    const late = { ...createEmptySession(), title: 'Late', turns: asked(7), updatedAt: T0 + 50 };
    const before = cloud.rows.slice();
    const sync = syncFromCloud();
    await saveChatSession(late);
    await sync;
    await flush();
    expect(before.length).toBeGreaterThan(0);
    expect((await listChatSessions()).map((s) => s.title)).toContain('Late');
  });

  it('without a connection stays deleted, and the account hears of it at the next sync', async () => {
    cloud.user = null;
    await deleteChatSession(other.id);
    await flush();
    expect(inCloud(other.id)).toBeTruthy();
    // The page was closed; the next visit is online.
    vi.resetModules();
    const again = await import('./chatStorage');
    (await import('./localOwner')).setLocalOwner(A);
    again.setChatSessionUser(A);
    cloud.user = A;
    await again.syncFromCloud();
    await flush();
    expect(inCloud(other.id)).toBeUndefined();
    expect((await again.listChatSessions()).map((s) => s.title)).toEqual(['Tides']);
    // Said once: nothing is left over.
    expect(Object.values(readSyncBase(A)).filter((at) => at < 0)).toEqual([]);
  });
});

describe('Undo of a delete', () => {
  it('the chat is back here and in the account, and the next sync leaves it alone', async () => {
    void deleteChatSession(mine.id);
    await restoreChatSession(mine);
    await flush();
    expect(contents(await getChatSession(mine.id))).toEqual(['Question 1', 'Answer 1']);
    expect(contents(inCloud(mine.id))).toEqual(['Question 1', 'Answer 1']);
    await syncFromCloud();
    await flush();
    expect(contents(await getChatSession(mine.id))).toEqual(['Question 1', 'Answer 1']);
    expect(contents(inCloud(mine.id))).toEqual(['Question 1', 'Answer 1']);
  });

  it('also when the account never heard of the delete', async () => {
    cloud.user = null; // no connection
    await deleteChatSession(mine.id);
    await flush();
    await restoreChatSession(mine);
    await flush();
    cloud.user = A;
    await syncFromCloud();
    await flush();
    expect(contents(await getChatSession(mine.id))).toEqual(['Question 1', 'Answer 1']);
    expect(contents(inCloud(mine.id))).toEqual(['Question 1', 'Answer 1']);
  });

  it('deleted once more, it stays gone', async () => {
    await deleteChatSession(mine.id);
    const back = restoreChatSession(mine);
    await deleteChatSession(mine.id);
    await back;
    await flush();
    await syncFromCloud();
    await flush();
    expect(await getChatSession(mine.id)).toBeUndefined();
    expect(inCloud(mine.id)).toBeUndefined();
  });
});
