// @vitest-environment jsdom
// A deleted chat stays deleted, and Undo brings back all of it, over a connection that is slow, breaks or refuses. Real
// chatStorage + chatSync over an in-memory IndexedDB and chat_sync table; each test decides what becomes of a request.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeIndexedDb } from '../tests/fakeIndexedDb';
import type { FakeAnswer, FakeChatSyncCloud } from './chatSync.testkit';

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
  createChatProject, createEmptySession, deleteChatProject, deleteChatSession, getChatSession, listChatSessions, restoreChatSession, saveChatProject, saveChatSession,
  setChatSessionUser, syncFromCloud, type ChatSession, type ChatTurn
} from './chatStorage';
import { readSyncBase } from './chatSync';
import { isBodySelect, LOST } from './chatSync.testkit';
import { setLocalOwner } from './localOwner';

const flush = async () => {
  for (let i = 0; i < 25; i++) await new Promise((r) => setTimeout(r, 0));
};
/** Something a test holds back until it says so. */
const gate = () => {
  let open!: () => void;
  const shut = new Promise<void>((r) => { open = r; });
  return { shut, open };
};
const T0 = Date.UTC(2026, 10, 5, 12, 0, 0);
const asked = (...ns: number[]): ChatTurn[] => ns.flatMap((n): ChatTurn[] => [
  { id: `q${n}`, role: 'user', content: `Question ${n}`, createdAt: T0 + n * 1000 },
  { id: `a${n}`, role: 'assistant', content: `Answer ${n}`, createdAt: T0 + n * 1000 + 1, durationMs: 10 }
]);
const questions = (s: ChatSession | undefined) => s?.turns.filter((t) => t.role === 'user').map((t) => t.content.replace('Question ', '')).join(' ');
const inCloud = (id: string) => cloud.rows.find((r) => r.key === `session:${id}`)?.data as unknown as ChatSession | undefined;
/** The other device saves the chat as it has it. */
const otherDevice = (s: ChatSession, at: number) => {
  cloud.rows = [...cloud.rows.filter((r) => r.key !== `session:${s.id}`), {
    key: `session:${s.id}`, user_id: A, kind: 'session', data: { ...s, updatedAt: at } as unknown as Record<string, unknown>, updated_at: new Date(at).toISOString()
  }];
};
/** The page is closed, and opened again with a good connection: what the list shows then. */
const nextVisit = async (): Promise<string[]> => {
  cloud.on = undefined;
  cloud.user = A;
  vi.resetModules();
  const again = await import('./chatStorage');
  (await import('./localOwner')).setLocalOwner(A);
  again.setChatSessionUser(A);
  await again.syncFromCloud();
  await flush();
  return (await again.listChatSessions()).map((s) => s.title).sort();
};
const undo = async (taken?: ReturnType<typeof deleteChatSession>) => {
  await restoreChatSession(tides, taken);
  await flush();
};
/** Question 1 and the phone's question 2, in both places. */
const wholeAgain = async () => {
  expect(questions(inCloud(tides.id))).toBe('1 2');
  expect(questions(await getChatSession(tides.id))).toBe('1 2');
};

let tides: ChatSession;
let keep: ChatSession;
beforeEach(async () => {
  localStorage.clear();
  idb.reset();
  Object.assign(cloud, { user: A, rows: [], upserts: [], selects: [], upsertGate: undefined, selectGate: undefined, on: undefined });
  setChatSessionUser(A);
  setLocalOwner(A);
  await listChatSessions(); // creates the database
  keep = { ...createEmptySession(), title: 'Keep', turns: asked(9), updatedAt: T0 };
  tides = { ...createEmptySession(), title: 'Tides', turns: asked(1), updatedAt: T0 };
  await saveChatSession(keep);
  await saveChatSession(tides);
  await flush();
});

describe('a deleted chat stays deleted', () => {
  it('when the account could not be told while a sync was still reading', async () => {
    // Another chat changed on the phone, so the sync has a body to fetch after the list of chats.
    otherDevice({ ...keep, turns: asked(9, 10) }, T0 + 60_000);
    const body = gate();
    let broken = false;
    cloud.on = async ({ columns }, run) => {
      if (broken) return LOST;
      if (!isBodySelect(columns)) return run();
      await body.shut;
      return LOST;
    };
    const syncing = syncFromCloud();
    await flush();
    broken = true;
    await deleteChatSession(tides.id);
    await flush();
    body.open();
    await syncing;
    await flush();
    expect(await nextVisit()).toEqual(['Keep']);
    expect(inCloud(tides.id)).toBeUndefined();
  });

  it('when its first save arrives in the account after the delete was pressed', async () => {
    const photo = gate();
    cloud.on = async ({ op }, run) => {
      if (op === 'upsert') await photo.shut;
      return run();
    };
    const fresh = { ...createEmptySession(), title: 'With a photo', turns: asked(3), updatedAt: T0 + 5_000 };
    await saveChatSession(fresh);
    await flush();
    await deleteChatSession(fresh.id);
    await flush();
    photo.open();
    await flush();
    expect(inCloud(fresh.id)).toBeUndefined();
    expect(await nextVisit()).toEqual(['Keep', 'Tides']);
  });

  it('when the page is closed before that save has arrived', async () => {
    const photo = gate();
    const heard: string[] = [];
    cloud.on = async ({ op }, run) => {
      heard.push(op);
      if (op === 'upsert' || op === 'update') await photo.shut;
      return run();
    };
    await saveChatSession({ ...tides, turns: asked(1, 2), updatedAt: T0 + 5_000 });
    await flush();
    await deleteChatSession(tides.id);
    await flush();
    // Nothing of the delete went ahead of the save it has to take out as well.
    expect(heard).toEqual(['update']);
    cloud.rows = [];
    otherDevice(keep, T0);
    otherDevice({ ...tides, turns: asked(1, 2) }, T0 + 5_000); // the save arrived, and nobody was there to hear it
    expect(await nextVisit()).toEqual(['Keep']);
    expect(inCloud(tides.id)).toBeUndefined();
  });

  it('when a save is answered after the delete, and the delete itself is not', async () => {
    const reply = gate();
    cloud.on = async ({ op }, run) => {
      if (op === 'delete') return LOST;
      const answer = await run();
      if (op === 'update') await reply.shut;
      return answer;
    };
    await saveChatSession({ ...tides, turns: asked(1, 2), updatedAt: T0 + 5_000 });
    await flush();
    await deleteChatSession(tides.id);
    await flush();
    reply.open();
    await flush();
    expect(await nextVisit()).toEqual(['Keep']);
  });

  it('when the table took nothing out and did not say so', async () => {
    cloud.on = async ({ op }, run) => (op === 'delete' ? { data: [], error: null } : run());
    await deleteChatSession(tides.id);
    const project = createChatProject('Lisbon', 'Folder', 'sky');
    await saveChatProject(project);
    await flush();
    await deleteChatProject(project.id);
    await flush();
    // Not taken for done, so the next visit says it again.
    expect(await nextVisit()).toEqual(['Keep']);
    expect(cloud.rows.map((r) => r.key)).toEqual([`session:${keep.id}`]);
  });

  it('is told with one request when nobody else wrote in it, and leaves nothing behind', async () => {
    const heard: string[] = [];
    cloud.on = async ({ op }, run) => {
      heard.push(op);
      return run();
    };
    await deleteChatSession(tides.id);
    await flush();
    expect(heard).toEqual(['delete']);
    expect(Object.keys(readSyncBase(A))).toEqual([`session:${keep.id}`]);
  });
});

describe('a chat deleted without a connection', () => {
  const deletedOffline = async () => {
    cloud.user = null;
    await deleteChatSession(tides.id);
    await flush();
  };

  it('that was written in on another device since comes back with those words, like one deleted there and written in here', async () => {
    await deletedOffline();
    otherDevice({ ...tides, turns: asked(1, 2) }, T0 + 86_400_000);
    expect(await nextVisit()).toEqual(['Keep', 'Tides']);
    expect(questions(inCloud(tides.id))).toBe('1 2');
    // It is a chat like any other again.
    expect(await nextVisit()).toEqual(['Keep', 'Tides']);
    expect(Object.values(readSyncBase(A)).every((at) => at > 0)).toBe(true);
  });

  it('is not shown again on the page that deleted it, and Undo there has the other words too', async () => {
    const taken = deleteChatSession(tides.id);
    cloud.user = null;
    await flush();
    cloud.user = A;
    otherDevice({ ...tides, turns: asked(1, 2) }, T0 + 60_000);
    await syncFromCloud();
    await flush();
    expect((await listChatSessions()).map((s) => s.title)).toEqual(['Keep']);
    await undo(taken);
    await wholeAgain();
  });
});

describe('Undo has what another device added', () => {
  beforeEach(() => otherDevice({ ...tides, turns: asked(1, 2) }, T0 + 60_000));

  it('when a sync that was running found the delete as well', async () => {
    const list = gate();
    const first = gate();
    cloud.on = async ({ op, columns }, run) => {
      const answer = await run();
      if (columns === 'key, updated_at') await list.shut;
      if (op === 'delete' && !answer.data?.length) await first.shut;
      return answer;
    };
    const syncing = syncFromCloud();
    await flush();
    const taken = deleteChatSession(tides.id);
    await flush();
    list.open();
    await syncing;
    await flush();
    first.open();
    await flush();
    await undo(taken);
    await wholeAgain();
  });

  it('when the answer to the delete was lost', async () => {
    let lost = 0;
    cloud.on = async ({ op }, run) => {
      const answer: FakeAnswer = await run();
      if (op !== 'delete' || !answer.data?.length || lost) return answer;
      lost += 1;
      return LOST;
    };
    const taken = deleteChatSession(tides.id);
    await flush();
    expect(lost).toBe(1);
    expect(inCloud(tides.id)).toBeUndefined();
    await undo(taken);
    await wholeAgain();
  });

  it('when it was deleted once more while the first delete was still being told', async () => {
    const reply = gate();
    cloud.on = async ({ op }, run) => {
      const answer = await run();
      if (op === 'delete' && answer.data?.length) await reply.shut;
      return answer;
    };
    const once = deleteChatSession(tides.id);
    await flush();
    const back = restoreChatSession(tides, once);
    await flush();
    const twice = deleteChatSession(tides.id);
    await flush();
    reply.open();
    await back;
    await flush();
    expect(await getChatSession(tides.id)).toBeUndefined();
    expect(inCloud(tides.id)).toBeUndefined();
    await undo(twice);
    await wholeAgain();
  });

  it('when a save that met those words lands as the chat is deleted', async () => {
    const reply = gate();
    cloud.on = async ({ op }, run) => {
      const answer = await run();
      if (op === 'update' && answer.data?.length) await reply.shut;
      return answer;
    };
    await saveChatSession({ ...tides, turns: asked(1), updatedAt: T0 + 90_000 });
    await flush();
    expect(questions(inCloud(tides.id))).toBe('1 2');
    reply.open();
    const taken = deleteChatSession(tides.id);
    await flush();
    expect(inCloud(tides.id)).toBeUndefined();
    await undo(taken);
    await wholeAgain();
  });
});
