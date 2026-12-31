// @vitest-environment node
// "Review my comic" through the real stream route (docs/features/comic-studio-v4.md § 6.11 In the chat): the studio's own
// checks answer it with no model call and nothing spent, behind the same safety screen as every message.

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioEvent } from '../../../shared/comic/events.js';
import { pageSpecHash, type ComicDoc, type Page } from '../../../shared/comic/doc.js';
import { REVIEW_MY_COMIC } from '../../../shared/comic/reviewAsk.js';
import { __resetAccessCacheForTests } from '../comic/access.js';
import { __resetSessionsForTests, peekStudioSession } from '../comic/session.js';
import type { ScreenResult } from '../comic/safety/index.js';
import { KEYS, fakeAssetStore, fakeBilling, fakeDocStore, fakeImages, plannedDoc, scriptedLlm, type FakeBilling, type FakeDocStore, type FakeImages, type ScriptedLlm } from '../comic/orchestrator.fakes.js';
import { sixPageDrawnDoc } from '../comic/golden/fixtures.js';
import { registryPriceBook } from '../comic/models/index.js';
import { __setModelHealthForTests, type ModelHealthPort } from '../comic/models/health.js';
import { fakeModelHealth } from '../comic/models/health.fakes.js';
import { createComicRouter } from './comic.js';

const ALLOW: ScreenResult = { decision: 'allow', categories: [], strike: 0, blockedAttachmentPaths: [] };
let store: FakeDocStore;
let llm: ScriptedLlm;
let billing: FakeBilling;
let images: FakeImages;
let screen: ScreenResult;
let realHealth: ModelHealthPort;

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
    assets: fakeAssetStore(),
    contextDeps: () => ({ keys: KEYS, llm, images: images.generate, billing, prices: async () => registryPriceBook() }),
    qualityAccess: async () => ({ ok: true }),
    capsDeps: { billingEnabled: true, planFor: async () => 'free', isAdminFor: async () => false, accountCeilingFor: async () => 'PG-13', env: {} },
    requireActive: (_req, res, next) => {
      res.locals.moderationStatus = 'active';
      next();
    },
    safety: { cooldownFor: async () => null, screenTurnInput: async () => screen, respondBlocked: async () => undefined },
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
  llm = scriptedLlm();
  billing = fakeBilling();
  images = fakeImages();
  screen = ALLOW;
  __resetAccessCacheForTests();
  realHealth = __setModelHealthForTests(fakeModelHealth());
  for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => {
  __resetSessionsForTests();
  __setModelHealthForTests(realHealth);
  vi.restoreAllMocks();
});

const finished = (): ComicDoc => {
  const doc = { ...sixPageDrawnDoc(), id: 'proj-6' };
  for (const p of doc.pages) {
    const findings = p.n === 2 ? [{ id: 'f1', kind: 'identity' as const, panel: 1, severity: 'major' as const, note: 'the parcel is in the wrong hand' }] : [];
    p.render = { ...p.render, specHash: pageSpecHash(doc, p), qc: { score: 0.9, issues: [], checkedAt: 1_700_000_000_000, findings } } as Page['render'];
  }
  return doc;
};
const send = async (doc: ComicDoc, body: Record<string, unknown>) => {
  store.docs.set(doc.id, { userId: 'user-1', doc });
  const res = await fetch(`${base}/api/comic/projects/${doc.id}/stream`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user': 'user-1' },
    body: JSON.stringify({ kind: 'message', ...body })
  });
  const events = (await res.text())
    .split('\n\n')
    .filter((b) => b.trim() && !b.startsWith(':'))
    .map((b) => JSON.parse(b.split('\n')[1].slice(6)) as StudioEvent);
  expect(events.filter((e) => e.type === 'error')).toEqual([]);
  return peekStudioSession(doc.id)!;
};

describe('the stream route answers a review for free', () => {
  it.each([REVIEW_MY_COMIC.say!, 'any problems with my comic?', "what's wrong with my comic?"])('%s', async (text) => {
    const doc = finished();
    const session = await send(doc, { text });
    const [user, reply] = session.doc.conversation.slice(-2);
    expect(user).toMatchObject({ role: 'user', text });
    expect(reply.text).toBe('I went through your 6 pages. 1 thing to look at.');
    expect(reply.cards).toEqual([{ type: 'review', id: expect.any(String), lines: [`qc:${doc.pages[1].id}:f1`] }]);
    expect(llm.calls).toHaveLength(0);
    expect(images.calls).toHaveLength(0);
    expect(billing.reserves).toHaveLength(0);
    expect(session.turnRunning).toBe(false);
  });

  it('also with a page open beside the chat', async () => {
    const doc = finished();
    const session = await send(doc, { text: 'Review my comic', focus: { pageId: doc.pages[3].id } });
    expect(session.doc.conversation.at(-1)?.cards?.[0]).toMatchObject({ type: 'review' });
    expect(llm.calls).toHaveLength(0);
  });

  it('nothing is drawn yet: the Director answers', async () => {
    llm.script.director = [{ text: 'Nothing is drawn yet, so I read the plan.' }];
    const session = await send(plannedDoc(), { text: 'Review my comic' });
    expect(llm.calls.some((c) => c.role === 'director')).toBe(true);
    expect(session.doc.conversation.at(-1)?.cards?.some((c) => c.type === 'review') ?? false).toBe(false);
  });

  it('a message the safety screen left a note on goes to the Director, and still carries the card', async () => {
    screen = { ...ALLOW, decision: 'adapt', note: 'CARE NOTE: keep it gentle.' } as ScreenResult;
    llm.script.director = [{ text: 'Page 2 is the one I would look at.' }];
    const session = await send(finished(), { text: 'Review my comic' });
    expect(llm.calls.some((c) => c.role === 'director')).toBe(true);
    expect(session.doc.conversation.at(-1)?.cards?.some((c) => c.type === 'review')).toBe(true);
  });
});
