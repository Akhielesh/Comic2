// @vitest-environment jsdom
// Whole journeys through the chat page, from the request to what is left afterwards. Everything of the client is real
// (chat view, chatApi, turnStream, the compactor, storage over an in-memory IndexedDB, balances): only the network, the
// sign-in and the drawing of the messages are faked. A reload drops every module, as a browser does.
import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';
import type { ChatSession, ChatTurn } from '../../services/chatStorage';

const A = '66666666-6666-4666-8666-666666666666';
const B = '77777777-7777-4777-8777-777777777777';
const who = vi.hoisted(() => ({
  id: '66666666-6666-4666-8666-666666666666' as string,
  heard: [] as ((event: string, session: unknown) => void)[],
  cloud: null as null | { user: string | null; rows: { user_id: string; data: { id?: unknown } }[] }
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: who.id, email: 'u@example.com', user_metadata: { display_name: 'U' } } })
}));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => ({
  ...(await orig<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: vi.fn(async () => ({ models: [] }))
}));
vi.mock('../../services/clientContext', () => ({ gatherClientContext: vi.fn(async () => undefined) }));
vi.mock('../../services/telemetry', () => ({ captureError: vi.fn(), captureEvent: vi.fn() }));
vi.mock('./AllowanceBanner', () => ({ AllowanceBanner: () => null }));
vi.mock('../usage/UsageMeter', () => ({ UsageMeter: () => null }));
vi.mock('../../services/supabase', async () => {
  const { createFakeChatSyncCloud, makeFakeChatSyncSupabase } = await import('../../services/chatSync.testkit');
  const cloud = createFakeChatSyncCloud();
  who.cloud = cloud;
  const fake = makeFakeChatSyncSupabase(cloud);
  const session = () => (who.id ? { access_token: `token-of-${who.id}`, user: { id: who.id } } : null);
  return {
    isStoredSession: () => true,
    supabase: {
      ...fake,
      auth: { ...fake.auth, getSession: async () => ({ data: { session: session() } }), onAuthStateChange: (fn: (event: string, session: unknown) => void) => { who.heard.push(fn); return { data: { subscription: { unsubscribe: () => {} } } }; } }
    }
  };
});
vi.mock('./ChatConversation', () => ({
  ChatConversation: (props: { session: ChatSession; busy: boolean; onSend: (t: string, a: never[]) => void }) => (
    <div>
      <p data-testid="state">{props.busy ? 'busy' : 'idle'}</p>
      <p data-testid="last">{props.session.turns.at(-1)?.content}</p>
      <button onClick={() => props.onSend('Which stones of the wall are loose?', [])}>ask</button>
    </div>
  )
}));

// ── The server, as the page sees it ─────────────────────────────────────────────────────────

interface Call { path: string; method: string; token?: string; body?: Record<string, unknown> }
type Live = { send: (event: string, data: unknown) => void; drop: () => void; close: () => void };
const net = { calls: [] as Call[], live: [] as Live[], compactWaits: null as Promise<void> | null };
const to = (path: string | RegExp) => net.calls.filter((c) => (typeof path === 'string' ? c.path === path : path.test(c.path)));
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const stream = (stop?: AbortSignal | null): Response => {
  const words = new TextEncoder();
  let at!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => { at = c; } });
  stop?.addEventListener('abort', () => at.error(new DOMException('Stopped', 'AbortError')), { once: true });
  net.live.push({
    send: (event, data) => at.enqueue(words.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)),
    drop: () => at.error(new TypeError('network error')),
    close: () => at.close()
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
};
const fetched = vi.fn(async (url: string | URL, init: RequestInit = {}) => {
  const path = new URL(String(url), 'http://localhost').pathname;
  const signed = (init.headers as Record<string, string> | undefined)?.Authorization;
  net.calls.push({ path, method: init.method ?? 'GET', ...(signed ? { token: signed.replace('Bearer ', '') } : {}), ...(typeof init.body === 'string' ? { body: JSON.parse(init.body) } : {}) });
  if (path === '/api/chat/stream' || path.endsWith('/resume')) return stream(init.signal);
  if (path === '/api/chat/compact' && net.compactWaits) await net.compactWaits;
  if (path === '/api/chat/compact') return json({ text: '- The wall has forty stones.', madeBy: 'model', model: 'fixture/small' });
  if (path === '/api/usage/allowance') return json({ enabled: true, governed: true, pctUsed: 10, pctLeft: 90 });
  if (path === '/api/chat/followups') return json({ suggestions: ['And the gate?'] });
  if (path === '/api/chat/memory') return json({ memory: '' });
  return json({});
});

const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
vi.stubGlobal('fetch', fetched);
afterAll(() => vi.unstubAllGlobals());

/** What the page listens to: a page that is gone hears nothing any more. */
const heard: [EventTarget, string, EventListenerOrEventListenerObject, AddEventListenerOptions | boolean | undefined][] = [];
for (const target of [window, document]) {
  const add = target.addEventListener.bind(target);
  target.addEventListener = ((type: string, fn: EventListenerOrEventListenerObject, how?: AddEventListenerOptions | boolean) => {
    heard.push([target, type, fn, how]);
    add(type, fn, how);
  }) as typeof target.addEventListener;
}

vi.setConfig({ testTimeout: 60_000 });
const LATER = { timeout: 30_000 };
const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, 'onLine', { value: on, configurable: true });
  act(() => { window.dispatchEvent(new Event(on ? 'online' : 'offline')); });
};
const ms = (n: number) => act(async () => { await new Promise((r) => setTimeout(r, n)); });
const storage = () => import('../../services/chatStorage');
const stored = async (id = 'wall') => (await (await storage()).listChatSessions()).find((s) => s.id === id);
const talk = (n: number): ChatTurn[] => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, role: i % 2 ? 'assistant' as const : 'user' as const, content: `Line ${i} about the wall.`, createdAt: 1_000 + i }));

/** A new page: nothing in memory survives, what is stored does. */
const newPage = async () => {
  cleanup();
  for (const [target, type, fn, how] of heard.splice(0)) target.removeEventListener(type, fn, how);
  who.heard = [];
  vi.resetModules();
  const { setChatSessionUser, listChatSessions } = await storage();
  const { setLocalOwner } = await import('../../services/localOwner');
  setLocalOwner(who.id);
  setChatSessionUser(who.id);
  await listChatSessions();
};
const open = async () => {
  const { AIChatPlatform } = await import('./AIChatPlatform');
  const page = () => <AIChatPlatform key={who.id || 'signed-out'} onBack={() => {}} projects={[]} />;
  const { rerender } = render(page());
  await screen.findByRole('button', { name: 'ask' }, LATER);
  return { show: () => rerender(page()) };
};
/** Another account takes over this page, in the order contexts/AuthContext does it; App.tsx then shows the chat anew. */
const signInAs = async (id: string, page: { show: () => void }) => {
  const { stopAllStreams } = await import('../../services/chatStreams');
  const { setChatSessionUser } = await storage();
  const { setLocalOwner } = await import('../../services/localOwner');
  await act(async () => {
    who.id = id;
    if (who.cloud) who.cloud.user = id;
    who.heard.forEach((hear) => hear('SIGNED_IN', { access_token: `token-of-${id}`, user: { id } }));
    stopAllStreams();
    setChatSessionUser(id);
    setLocalOwner(id);
    page.show();
  });
  await screen.findByRole('button', { name: 'ask' }, LATER);
};

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  idb.reset();
  fetched.mockClear();
  net.calls = [];
  net.live = [];
  net.compactWaits = null;
  who.id = A;
  if (who.cloud) Object.assign(who.cloud, { user: A, rows: [] });
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  await newPage();
});
afterEach(() => cleanup());

const RECEIPT = { model: 'fixture/large', source: 'openrouter', usage: { providerCostUsd: 0.02 }, billing: { governed: true, byokBypass: false, settled: { providerCostUsd: 0.02 } } };

describe('a long chat, a dropped connection, a reload', () => {
  it('the answer comes back once, the summary and the chips are made for it, and usage is read again once', async () => {
    const { createEmptySession, saveChatSession } = await storage();
    await saveChatSession({ ...createEmptySession({ id: 'wall', title: 'Wall', titleAuto: false }), turns: talk(42), updatedAt: Date.now() });
    await open();
    await waitFor(() => expect(screen.getByTestId('last').textContent).toBe('Line 41 about the wall.'), LATER);
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    await waitFor(() => expect(to('/api/chat/stream')).toHaveLength(1), LATER);
    const { runId, turnId } = to('/api/chat/stream')[0].body as { runId: string; turnId: string };
    await act(async () => {
      net.live[0].send('meta', { model: 'fixture/large', source: 'openrouter' });
      net.live[0].send('delta', { content: 'The seventh' });
    });
    await waitFor(() => expect(screen.getByTestId('last').textContent).toBe('The seventh'), LATER);
    setOnline(false);
    await act(async () => net.live[0].drop());
    await ms(50);
    expect(to(/\/resume$/)).toHaveLength(0);

    await newPage();
    setOnline(true);
    await open();
    await waitFor(() => expect(to(/\/resume$/)).toHaveLength(1), LATER);
    expect(to(/\/resume$/)[0].path).toBe(`/api/chat/turns/${runId}/resume`);
    await waitFor(() => expect(to('/api/usage/allowance').length).toBeGreaterThan(0), LATER);
    const readBefore = to('/api/usage/allowance').length;
    await act(async () => {
      const server = net.live[1];
      server.send('resumed', { running: true });
      server.send('meta', { model: 'fixture/large', source: 'openrouter' });
      server.send('delta', { content: 'The seventh and the ninth.' });
      server.send('final', { ...RECEIPT, text: 'The seventh and the ninth.' });
      server.close();
    });
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('idle'), LATER);

    // The summary of the older messages, made for the next question, although the page that asked is gone.
    await waitFor(() => expect(to('/api/chat/compact')).toHaveLength(1), LATER);
    await waitFor(async () => expect((await stored())?.context?.summary?.text).toBe('- The wall has forty stones.'), LATER);
    await waitFor(async () => expect((await stored())?.turns.at(-1)?.followUps).toEqual(['And the gate?']), LATER);
    await ms(2_000);
    const chat = (await stored())!;
    expect(chat.turns).toHaveLength(44);
    expect(chat.turns.at(-1)).toMatchObject({ id: turnId, content: 'The seventh and the ninth.' });
    expect(chat.turns.at(-1)!.variants).toHaveLength(1);
    expect(chat.turns.some((t) => t.pendingAnswer)).toBe(false);
    // One question, one answer paid for; what it used is read back once, and no key's balance was touched.
    expect(to('/api/chat/stream')).toHaveLength(1);
    expect(to(/\/(resume|stop)$/)).toHaveLength(1);
    expect(to('/api/chat/followups')).toHaveLength(1);
    expect(to('/api/usage/allowance')).toHaveLength(readBefore + 1);
    expect(net.calls.filter((c) => /balance/.test(c.path))).toEqual([]);
  });

  it('an answer that another device asked for is shown here, and that device makes the summary and the chips', async () => {
    const { createEmptySession, saveChatSession } = await storage();
    const run = { turnId: 'a-there', runId: 'asked-on-another-device', startedAt: Date.now() - 2_000 };
    await saveChatSession({
      ...createEmptySession({ id: 'wall', title: 'Wall', titleAuto: false }),
      turns: [...talk(42), { id: 'q-there', role: 'user', content: 'Which stones?', createdAt: Date.now() - 2_000, pendingAnswer: run }],
      updatedAt: Date.now()
    });
    await open();
    await waitFor(() => expect(to(/\/resume$/)).toHaveLength(1), LATER);
    await act(async () => {
      net.live[0].send('resumed', { running: false });
      net.live[0].send('final', { ...RECEIPT, text: 'The seventh.' });
      net.live[0].close();
    });
    await waitFor(async () => expect((await stored())?.turns.at(-1)?.content).toBe('The seventh.'), LATER);
    await ms(200);
    expect(to('/api/chat/compact')).toEqual([]);
    expect(to('/api/chat/followups')).toEqual([]);
    expect(to('/api/chat/stream')).toEqual([]);
  });
});

describe('another account takes over in the middle of it', () => {
  const words = async () => JSON.stringify(net.calls.filter((c) => c.token === `token-of-${B}`));

  it('the answer ends, the next person sees and sends nothing of it, and its owner finds the part that came', async () => {
    const { createEmptySession, saveChatSession } = await storage();
    await saveChatSession({ ...createEmptySession({ id: 'wall', title: 'Wall', titleAuto: false }), turns: talk(4), updatedAt: Date.now() });
    const page = await open();
    await waitFor(() => expect(screen.getByTestId('last').textContent).toBe('Line 3 about the wall.'), LATER);
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    await waitFor(() => expect(net.live).toHaveLength(1), LATER);
    await act(async () => {
      net.live[0].send('meta', { model: 'fixture/large', source: 'openrouter' });
      net.live[0].send('delta', { content: 'The seventh' });
    });
    await waitFor(() => expect(screen.getByTestId('last').textContent).toBe('The seventh'), LATER);

    await signInAs(B, page);
    await ms(200);
    expect(screen.getByTestId('last').textContent).toBe('');
    expect(await (await storage()).listChatSessions()).toEqual([]);
    expect(who.cloud!.rows.filter((r) => r.user_id === B)).toEqual([]);
    expect(await words()).not.toMatch(/wall|seventh/i);

    await signInAs(A, page);
    await waitFor(async () => expect((await stored())?.turns.at(-1)).toMatchObject({ content: 'The seventh', stopped: true }), LATER);
    expect((await stored())!.turns.some((t) => t.pendingAnswer)).toBe(false);
    expect(to('/api/chat/stream')).toHaveLength(1);
  });

  it('a summary still being written stops there: no older message goes out as the next person', async () => {
    const { createEmptySession, saveChatSession } = await storage();
    let heard = () => {};
    net.compactWaits = new Promise<void>((r) => { heard = r; });
    // So long that it is summed up in several steps.
    await saveChatSession({ ...createEmptySession({ id: 'wall', title: 'Wall', titleAuto: false }), turns: talk(2_200), updatedAt: Date.now() });
    const page = await open();
    await waitFor(() => expect(screen.getByTestId('last').textContent).toBe('Line 2199 about the wall.'), LATER);
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    await waitFor(() => expect(net.live).toHaveLength(1), LATER);
    await act(async () => {
      net.live[0].send('meta', { model: 'fixture/large', source: 'openrouter' });
      net.live[0].send('final', { ...RECEIPT, text: 'The seventh.' });
      net.live[0].close();
    });
    await waitFor(() => expect(to('/api/chat/compact')).toHaveLength(1), LATER);
    expect(to('/api/chat/compact')[0].body!.messages).toHaveLength(1_000);
    await signInAs(B, page);
    await act(async () => heard());
    await ms(300);
    expect(to('/api/chat/compact').map((c) => c.token)).toEqual([`token-of-${A}`]);
    expect(await words()).not.toMatch(/wall|seventh/i);
    // What was already made for the first person is kept with their chat.
    await signInAs(A, page);
    await waitFor(async () => expect((await stored())?.context?.summary).toMatchObject({ turns: 1_000 }), LATER);
  });
});
