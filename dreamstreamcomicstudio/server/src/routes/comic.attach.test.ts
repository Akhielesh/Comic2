// @vitest-environment node
// Live work without polling (fx-sleep; docs/features/live-agent.md §11), through the real router: GET /projects/:id
// says what runs (`live`), and POST /projects/:id/stream {kind:'attach'} hears it until it settles, running nothing.

import { EventEmitter } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioEvent } from '../../../shared/comic/events.js';
import { __resetAccessCacheForTests } from '../comic/access.js';
import { __resetSessionsForTests, peekStudioSession } from '../comic/session.js';
import { streamLiveWork } from '../comic/liveAttach.js';
import { planReporter } from '../comic/planProgress.js';
import type { ScreenResult } from '../comic/safety/index.js';
import {
  KEYS,
  fakeAssetStore,
  fakeBilling,
  fakeDocStore,
  fakeImages,
  plannedDoc,
  scriptedLlm,
  type FakeAssetStore,
  type FakeBilling,
  type FakeDocStore,
  type FakeImages,
  type ScriptedLlm
} from '../comic/orchestrator.fakes.js';
import { registryPriceBook } from '../comic/models/index.js';
import { __setModelHealthForTests, type ModelHealthPort } from '../comic/models/health.js';
import { fakeModelHealth } from '../comic/models/health.fakes.js';
import { createComicRouter } from './comic.js';

let store: FakeDocStore;
let assets: FakeAssetStore;
let llm: ScriptedLlm;
let images: FakeImages;
/** The billing a request gets (a test may make it raise an allowance notice on the request, as the real one does). */
let billingFor: (req: express.Request) => FakeBilling;
let moderation: 'active' | 'suspended';
let screenCalls: string[];
let realHealth: ModelHealthPort;

const ALLOW: ScreenResult = { decision: 'allow', categories: [], strike: 0, blockedAttachmentPaths: [] };

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use((req, _res, next) => {
  const user = req.header('x-test-user');
  if (user) req.user = { id: user };
  next();
});
app.use('/api/comic', (req, res, next) =>
  createComicRouter({
    store,
    assets,
    contextDeps: (req) => ({ keys: KEYS, llm, images: images.generate, billing: billingFor(req), prices: async () => registryPriceBook() }),
    qualityAccess: async () => ({ ok: true }),
    capsDeps: { billingEnabled: true, planFor: async () => 'free', isAdminFor: async () => false, accountCeilingFor: async () => 'PG-13' },
    requireActive: (_req, res, next) => {
      if (moderation === 'suspended') {
        res.status(403).json({ error: { message: 'This account is suspended.', code: 'FORBIDDEN' } });
        return;
      }
      res.locals.moderationStatus = 'active';
      next();
    },
    safety: {
      cooldownFor: async () => null,
      screenTurnInput: async (_ctx, input) => {
        screenCalls.push(input.text);
        return ALLOW;
      },
      respondBlocked: async () => undefined
    },
    usageFor: async () => undefined,
    fastIntents: false,
    backfillVariants: false,
    heartbeatMs: 20
  })(req, res, next)
);

let server: http.Server;
let base: string;
beforeAll(async () => {
  server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

beforeEach(() => {
  store = fakeDocStore();
  assets = fakeAssetStore();
  llm = scriptedLlm();
  images = fakeImages();
  billingFor = () => fakeBilling();
  moderation = 'active';
  screenCalls = [];
  __resetAccessCacheForTests();
  realHealth = __setModelHealthForTests(fakeModelHealth());
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  __resetSessionsForTests();
  __setModelHealthForTests(realHealth);
  vi.restoreAllMocks();
});

const seed = () => {
  const doc = plannedDoc();
  store.docs.set(doc.id, { userId: 'user-1', doc });
  return doc;
};
const headers = (user: string) => ({ 'content-type': 'application/json', 'x-test-user': user });
const getProject = async (projectId: string, user = 'user-1') => {
  const res = await fetch(`${base}/api/comic/projects/${projectId}`, { headers: headers(user) });
  return { status: res.status, json: (await res.json()) as { live?: unknown; doc?: { rev: number } } };
};
const deferred = <T>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};
const until = async (check: () => boolean) => {
  for (let i = 0; i < 500 && !check(); i += 1) await new Promise((r) => setTimeout(r, 2));
  expect(check()).toBe(true);
};

/** An open attach: the events so far, and the end (resolves when the server closes the stream). */
const openAttach = async (projectId: string, user = 'user-1') => {
  const res = await fetch(`${base}/api/comic/projects/${projectId}/stream`, { method: 'POST', headers: headers(user), body: JSON.stringify({ kind: 'attach' }) });
  const events: StudioEvent[] = [];
  if (!res.headers.get('content-type')?.includes('text/event-stream')) return { res, events, closed: Promise.resolve() };
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const closed = (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let cut: number;
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        if (!block.trim() || block.startsWith(':')) continue;
        events.push(JSON.parse(block.split('\n')[1].slice(6)) as StudioEvent);
      }
    }
  })();
  return { res, events, closed };
};

describe('GET /projects/:id says what runs on the comic (live)', () => {
  it('nothing running: turn false, no jobs', async () => {
    const doc = seed();
    const { status, json } = await getProject(doc.id);
    expect(status).toBe(200);
    expect(json.live).toEqual({ turn: false, jobs: 0 });
  });

  it('a job in flight counts; the variant backfill (upkeep) and a stream request’s tail never do', async () => {
    const doc = seed();
    await getProject(doc.id);
    const session = peekStudioSession(doc.id)!;
    const job = session.retain();
    const upkeep = session.retain('upkeep');
    const request = session.retain('request');
    expect((await getProject(doc.id)).json.live).toEqual({ turn: false, jobs: 1 });
    job();
    job(); // a release is idempotent
    expect((await getProject(doc.id)).json.live).toEqual({ turn: false, jobs: 0 });
    // Settling waits for the request (its closing notice), not for upkeep.
    let settled = false;
    void session.whenSettled().then(() => (settled = true));
    await new Promise((r) => setTimeout(r, 5));
    expect(settled).toBe(false);
    request();
    await until(() => settled);
    upkeep();
  });
});

describe('POST /projects/:id/stream {kind:"attach"}', () => {
  it('with nothing running it closes at once: hello, then done, and nothing is run, screened or spent', async () => {
    const doc = seed();
    const attach = await openAttach(doc.id);
    await attach.closed;
    expect(attach.events.map((e) => e.type)).toEqual(['hello', 'done']);
    expect(attach.events[0]).toMatchObject({ type: 'hello', rev: doc.rev });
    expect(attach.events[1]).toMatchObject({ type: 'done', rev: doc.rev, spentUsd: 0 });
    expect(screenCalls).toEqual([]);
    expect(llm.calls).toEqual([]);
    expect(peekStudioSession(doc.id)!.turnRunning).toBe(false);
  });

  it('stays open while a job runs, hears what it commits, and closes when it settles', async () => {
    const doc = seed();
    await getProject(doc.id);
    const session = peekStudioSession(doc.id)!;
    const release = session.retain();
    const attach = await openAttach(doc.id);
    await until(() => attach.events.length >= 1 && session.subscriberCount === 1);
    session.commit([{ op: 'brief', patch: { title: 'Drawn elsewhere' } }], { origin: 'job' });
    session.emit({ type: 'urls', urls: { 'u/user-1/p/proj-1/img/pg_1.webp': 'https://cdn.test/pg_1' } });
    await until(() => attach.events.some((e) => e.type === 'urls'));
    let closed = false;
    void attach.closed.then(() => (closed = true));
    await new Promise((r) => setTimeout(r, 60)); // heartbeats pass; still open
    expect(closed).toBe(false);
    release();
    await attach.closed;
    expect(attach.events.map((e) => e.type)).toEqual(['hello', 'ops', 'urls', 'done']);
    expect(attach.events[1]).toMatchObject({ type: 'ops', rev: doc.rev + 1, origin: 'job' });
    expect(attach.events.at(-1)).toMatchObject({ type: 'done', rev: doc.rev + 1 });
    expect(session.subscriberCount).toBe(0);
  });

  it('hears a director turn started by another tab (its steps, its reply) and closes once that turn is over', async () => {
    const doc = seed();
    const gate = deferred<void>();
    const out = deferred<void>();
    llm.script.director = [
      async () => {
        out.resolve();
        await gate.promise;
        return { text: 'Busier it is.' };
      }
    ];
    const turn = fetch(`${base}/api/comic/projects/${doc.id}/stream`, { method: 'POST', headers: headers('user-1'), body: JSON.stringify({ kind: 'message', text: 'Make the market busier' }) }).then((r) => r.text());
    await out.promise;
    expect((await getProject(doc.id)).json.live).toEqual({ turn: true, jobs: 0 });
    const attach = await openAttach(doc.id);
    await until(() => attach.events.length >= 1);
    gate.resolve();
    await attach.closed;
    await turn;
    const types = attach.events.map((e) => e.type);
    expect(types[0]).toBe('hello');
    expect(types.at(-1)).toBe('done');
    const reply = attach.events.find((e) => e.type === 'ops' && e.ops.some((op) => op.op === 'message' && op.msg.role === 'assistant'));
    expect(reply).toBeTruthy();
    // The attach ran nothing of its own: one screen and one director call, both the message's.
    expect(screenCalls).toEqual(['Make the market busier']);
    expect(llm.calls.filter((c) => c.role === 'director')).toHaveLength(1);
    expect((await getProject(doc.id)).json.live).toEqual({ turn: false, jobs: 0 });
  });

  it('a tab that joins mid-reply gets the reply so far in its hello, then only the words written after', async () => {
    const doc = seed();
    const gate = deferred<void>();
    const out = deferred<void>();
    llm.script.director = [
      async (req) => {
        req.onDelta?.('Busier ');
        req.onDelta?.('it ');
        out.resolve();
        await gate.promise;
        return { text: 'is.' };
      }
    ];
    const turn = fetch(`${base}/api/comic/projects/${doc.id}/stream`, { method: 'POST', headers: headers('user-1'), body: JSON.stringify({ kind: 'message', text: 'Make the market busier' }) }).then((r) => r.text());
    await out.promise;
    const attach = await openAttach(doc.id);
    await until(() => attach.events.length >= 1);
    const hello = attach.events[0] as Extract<StudioEvent, { type: 'hello' }>;
    const msgId = Object.keys(hello.drafts ?? {})[0];
    expect(msgId).toBeTruthy();
    expect(hello.drafts).toEqual({ [msgId]: 'Busier it ' });
    gate.resolve();
    await attach.closed;
    await turn;
    expect(attach.events.filter((e) => e.type === 'delta')).toEqual([{ type: 'delta', msgId, text: 'is.' }]);
    expect(attach.events.some((e) => e.type === 'ops' && e.ops.some((op) => op.op === 'message' && op.msg.id === msgId))).toBe(true);
    // The turn is over: nothing is kept, and a later attach carries no drafts.
    expect(peekStudioSession(doc.id)!.replyDrafts).toBeUndefined();
    const later = await openAttach(doc.id);
    await later.closed;
    expect(later.events[0]).toMatchObject({ type: 'hello' });
    expect(later.events[0]).not.toHaveProperty('drafts');
  });

  it('keeps a reply only while its turn holds the lock, and drops it once it commits with its text', async () => {
    const doc = seed();
    await getProject(doc.id);
    const session = peekStudioSession(doc.id)!;
    session.emit({ type: 'delta', msgId: 'msg_outside', text: 'no turn' });
    expect(session.replyDrafts).toBeUndefined();
    const gate = deferred<void>();
    const inTurn = deferred<void>();
    const running = session.runExclusive(async () => {
      session.emit({ type: 'delta', msgId: 'msg_a', text: 'Hello ' });
      session.emit({ type: 'delta', msgId: 'msg_a', text: 'there' });
      session.emit({ type: 'delta', msgId: 'msg_b', text: 'Second' });
      inTurn.resolve();
      await gate.promise;
    });
    await inTurn.promise;
    expect(session.replyDrafts).toEqual({ msg_a: 'Hello there', msg_b: 'Second' });
    session.commit([{ op: 'message', msg: { id: 'msg_a', role: 'assistant', text: 'Hello there', at: 1 } }]);
    expect(session.replyDrafts).toEqual({ msg_b: 'Second' });
    gate.resolve();
    await running;
    expect(session.replyDrafts).toBeUndefined();
  });

  /** A cover drawn from the board (a UI action), held at the image call until `gate` opens. */
  const drawCoverHeld = (doc: ReturnType<typeof seed>) => {
    doc.settings.confirm = 'always';
    const gate = deferred<void>();
    const drawing = deferred<void>();
    images = fakeImages(async () => {
      drawing.resolve();
      await gate.promise;
      return undefined;
    });
    const action = fetch(`${base}/api/comic/projects/${doc.id}/stream`, { method: 'POST', headers: headers('user-1'), body: JSON.stringify({ kind: 'action', action: { type: 'render_cover' } }) }).then((r) => r.text());
    return { gate, drawing: drawing.promise, action };
  };

  it('a cover drawn from the board (a UI action, not the director) is live work: a reload attaches, hears it and closes when it is drawn', async () => {
    const doc = seed();
    const held = drawCoverHeld(doc);
    await held.drawing;
    const seen = await getProject(doc.id);
    expect(seen.json.live).toEqual({ turn: false, jobs: 1 });
    const attach = await openAttach(doc.id);
    await until(() => attach.events.length >= 1);
    let closed = false;
    void attach.closed.then(() => (closed = true));
    await new Promise((r) => setTimeout(r, 60)); // heartbeats pass; the cover is still drawing
    expect(closed).toBe(false);
    held.gate.resolve();
    await attach.closed;
    await held.action;
    const types = attach.events.map((e) => e.type);
    expect(types[0]).toBe('hello');
    expect(types.at(-1)).toBe('done');
    expect(types).toContain('urls');
    const final = peekStudioSession(doc.id)!.doc;
    expect(final.cover.render.status).toBe('ready');
    expect(attach.events.at(-1)).toMatchObject({ type: 'done', rev: final.rev });
    expect(attach.events.at(-1)).not.toHaveProperty('live');
    expect((await getProject(doc.id)).json.live).toEqual({ turn: false, jobs: 0 });
  });

  it('an attach ends only after the request it watches has said its last word (the closing allowance notice)', async () => {
    const doc = seed();
    const notice = 'You have used 90% of this month’s included allowance.';
    billingFor = (req) => {
      const billing = fakeBilling();
      const reserve = billing.reserve.bind(billing);
      billing.reserve = async (args) => {
        // As the real billing does once a reserve crosses a threshold: the route drains these at the end of the request.
        (req as express.Request & { allowanceNotices?: { level: 'info'; message: string }[] }).allowanceNotices = [{ level: 'info', message: notice }];
        return reserve(args);
      };
      return billing;
    };
    const held = drawCoverHeld(doc);
    await held.drawing;
    const attach = await openAttach(doc.id);
    await until(() => attach.events.length >= 1);
    held.gate.resolve();
    await attach.closed;
    await held.action;
    const said = attach.events.findIndex((e) => e.type === 'ops' && e.ops.some((op) => op.op === 'message' && op.msg.text === notice));
    expect(said).toBeGreaterThan(0);
    expect(said).toBeLessThan(attach.events.length - 1);
    expect(attach.events.at(-1)).toMatchObject({ type: 'done', rev: peekStudioSession(doc.id)!.doc.rev });
  });

  it('an attach that stops on its backstop while work still runs says so (`live`), so the tab attaches again', async () => {
    const doc = seed();
    await getProject(doc.id);
    const session = peekStudioSession(doc.id)!;
    const release = session.retain();
    const written: string[] = [];
    const fakeRes = Object.assign(new EventEmitter(), {
      writableEnded: false,
      destroyed: false,
      writeHead: () => undefined,
      write: (chunk: string) => void written.push(chunk),
      end() {
        this.writableEnded = true;
      }
    });
    await streamLiveWork(session, fakeRes as unknown as express.Response, { heartbeatMs: 1_000, maxMs: 20 });
    const events = written.filter((c) => c.startsWith('event:')).map((c) => JSON.parse(c.split('\n')[1].slice(6)) as StudioEvent);
    expect(events.map((e) => e.type)).toEqual(['hello', 'done']);
    expect(events[1]).toMatchObject({ type: 'done', live: { turn: false, jobs: 1 } });
    expect(session.subscriberCount).toBe(0);
    release();
  });

  it('a tab that joins while a page plan is being written gets every page written so far, right after hello', async () => {
    const doc = seed();
    await getProject(doc.id);
    const session = peekStudioSession(doc.id)!;
    const release = session.retain();
    const report = planReporter(session, 3, { outlined: false });
    report.onPages([{ ...plannedDoc().pages[0], n: 1 }], 1, 3);
    const written: string[] = [];
    const fakeRes = Object.assign(new EventEmitter(), {
      writableEnded: false, destroyed: false, writeHead: () => undefined, write: (chunk: string) => void written.push(chunk),
      end() { this.writableEnded = true; }
    });
    await streamLiveWork(session, fakeRes as unknown as express.Response, { heartbeatMs: 1_000, maxMs: 20 });
    const events = written.filter((c) => c.startsWith('event:')).map((c) => JSON.parse(c.split('\n')[1].slice(6)) as StudioEvent);
    expect(events[0].type).toBe('hello');
    expect(events[1]).toMatchObject({ type: 'plan_progress', phase: 'pages', done: 1, total: 3, pages: [{ n: 1 }] });
    report.end(false);
    release();
  });

  it('a browser that went while the route was still loading the comic is not waited for (its close came first)', async () => {
    const doc = seed();
    await getProject(doc.id);
    const session = peekStudioSession(doc.id)!;
    const release = session.retain();
    const gone = Object.assign(new EventEmitter(), {
      writableEnded: false,
      destroyed: true,
      writeHead: () => undefined,
      write: () => true,
      end() {
        this.writableEnded = true;
      }
    });
    // Without the check this would wait for the work (or the 60 s backstop) with a listener and timers held.
    await streamLiveWork(session, gone as unknown as express.Response, { heartbeatMs: 1_000, maxMs: 60_000 });
    expect(session.subscriberCount).toBe(0);
    release();
  });

  it('a browser that goes stops the wait: the session keeps no listener or waiter for it', async () => {
    const doc = seed();
    await getProject(doc.id);
    const session = peekStudioSession(doc.id)!;
    const release = session.retain();
    const ctrl = new AbortController();
    const res = await fetch(`${base}/api/comic/projects/${doc.id}/stream`, { method: 'POST', headers: headers('user-1'), body: JSON.stringify({ kind: 'attach' }), signal: ctrl.signal });
    expect(res.status).toBe(200);
    await until(() => session.subscriberCount === 1);
    ctrl.abort();
    await until(() => session.subscriberCount === 0);
    release();
  });

  it('keeps the route’s gates: a suspended account is refused (403) and another account’s comic is not found (404)', async () => {
    const doc = seed();
    moderation = 'suspended';
    expect((await openAttach(doc.id)).res.status).toBe(403);
    moderation = 'active';
    expect((await openAttach(doc.id, 'user-2')).res.status).toBe(404);
    expect((await fetch(`${base}/api/comic/projects/${doc.id}/stream`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'attach' }) })).status).toBe(401);
  });
});
