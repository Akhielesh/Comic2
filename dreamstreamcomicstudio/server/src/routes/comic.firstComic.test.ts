// @vitest-environment node
// The first-comic coach's cap at the route (docs/features/first-comic-coach.md): a person's first comic carries
// caps.firstComic on its create answer and on the studio's load right after it; their second comic carries it on
// neither, even when it is made inside the minute the first one's answer is cached. Synthetic accounts only: no
// network, no model call, $0.

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetAccessCacheForTests } from '../comic/access.js';
import { __resetSessionsForTests } from '../comic/session.js';
import { KEYS, fakeAssetStore, fakeBilling, fakeDocStore, fakeImages, scriptedLlm, type FakeDocStore } from '../comic/orchestrator.fakes.js';
import { registryPriceBook } from '../comic/models/index.js';
import { createComicRouter } from './comic.js';

let store: FakeDocStore;

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use((req, _res, next) => {
  const user = req.header('x-test-user');
  if (user) req.user = { id: user };
  next();
});
app.use('/api/comic', (req, res, next) =>
  createComicRouter({
    store,
    assets: fakeAssetStore(),
    contextDeps: () => ({ keys: KEYS, llm: scriptedLlm(), images: fakeImages().generate, billing: fakeBilling(), prices: async () => registryPriceBook() }),
    qualityAccess: async () => ({ ok: true }),
    capsDeps: {
      billingEnabled: true,
      planFor: async () => 'free',
      isAdminFor: async () => false,
      accountCeilingFor: async () => 'PG-13',
      // The person's own comics, as the projects table would list them (up to 2).
      comicIdsFor: async (userId: string) => [...store.docs.entries()].filter(([, row]) => row.userId === userId).map(([id]) => id).slice(0, 2),
      env: {}
    },
    requireActive: (_req, res, next) => {
      res.locals.moderationStatus = 'active';
      next();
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
  __resetAccessCacheForTests();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  __resetSessionsForTests();
  vi.restoreAllMocks();
});

const ME = 'first-1';
type Caps = { firstComic?: boolean };
const create = async (title: string) => {
  const res = await fetch(`${base}/api/comic/projects`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user': ME },
    body: JSON.stringify({ title })
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { projectId: string; caps: Caps };
};
const load = async (projectId: string) => {
  const res = await fetch(`${base}/api/comic/projects/${projectId}`, { headers: { 'x-test-user': ME } });
  expect(res.status).toBe(200);
  return (await res.json()) as { caps: Caps };
};
const capsNow = async () => ((await (await fetch(`${base}/api/comic/caps`, { headers: { 'x-test-user': ME } })).json()) as { caps: Caps }).caps;

describe('caps.firstComic on create and load', () => {
  it('a first comic has it on its create answer and its load; a second comic made right after has it on neither', async () => {
    // New comic before any exists (GET /caps): the next one is a first.
    expect((await capsNow()).firstComic).toBe(true);
    const first = await create('My first');
    expect(first.caps.firstComic).toBe(true);
    expect((await load(first.projectId)).caps.firstComic).toBe(true);

    // "Make another", inside the minute the first comic's answer is cached.
    const second = await create('My second');
    expect(second.caps.firstComic).toBeUndefined();
    expect((await load(second.projectId)).caps.firstComic).toBeUndefined();
    // And the first comic, opened again, is no longer the only one either.
    expect((await load(first.projectId)).caps.firstComic).toBeUndefined();
  });
});
