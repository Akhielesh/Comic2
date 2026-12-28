// @vitest-environment node
// A question the Director asked ends when the person says "Not now" or does something else on the comic
// (shared/comic/questions.ts). Synthetic comics and the fake stores only: no network, $0.

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card, ComicDoc, Msg } from '../../../shared/comic/doc.js';
import type { StudioEvent } from '../../../shared/comic/events.js';
import { openQuestionOf } from '../../../shared/comic/questions.js';
import { needsYouOf } from '../../../shared/comic/attention.js';
import { __resetAccessCacheForTests } from '../comic/access.js';
import { __resetSessionsForTests, peekStudioSession } from '../comic/session.js';
import type { ScreenResult } from '../comic/safety/index.js';
import { KEYS, fakeAssetStore, fakeBilling, fakeDocStore, fakeImages, plannedDoc, scriptedLlm, type FakeAssetStore, type FakeDocStore } from '../comic/orchestrator.fakes.js';
import { registryPriceBook } from '../comic/models/index.js';
import { __setModelHealthForTests, type ModelHealthPort } from '../comic/models/health.js';
import { fakeModelHealth } from '../comic/models/health.fakes.js';
import { createComicRouter, parseOptionAnswer } from './comic.js';

let store: FakeDocStore;
let assets: FakeAssetStore;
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
    contextDeps: () => ({ keys: KEYS, llm: scriptedLlm(), images: fakeImages().generate, billing: fakeBilling(), prices: async () => registryPriceBook() }),
    qualityAccess: async () => ({ ok: true }),
    capsDeps: {
      billingEnabled: true,
      planFor: async () => 'free',
      isAdminFor: async () => false,
      accountCeilingFor: async () => 'PG-13',
      env: {}
    },
    requireActive: (_req, res, next) => {
      res.locals.moderationStatus = 'active';
      next();
    },
    safety: {
      cooldownFor: async () => null,
      screenTurnInput: async () => ALLOW,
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

const ME = 'user-1';
const QUESTION: Card = {
  type: 'options',
  id: 'q',
  question: 'Shall we plan the 16-page layout now?',
  allowCustom: true,
  choices: [
    { id: 'a', label: 'Plan the new layout' },
    { id: 'b', label: 'Keep it as it is' }
  ]
};
const said = (id: string, role: Msg['role'], at: number, cards?: Card[]): Msg => ({ id, role, text: 'Hello.', at, ...(cards ? { cards } : {}) });

/** A planned comic whose newest reply asks a question. */
const seed = (id: string): ComicDoc => {
  const doc = plannedDoc(id);
  doc.conversation = [said('u1', 'user', 1), said('a1', 'assistant', 2, [QUESTION])];
  store.docs.set(doc.id, { userId: ME, doc });
  return doc;
};
const act = async (projectId: string, action: unknown): Promise<StudioEvent[]> => {
  const res = await fetch(`${base}/api/comic/projects/${projectId}/stream`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user': ME },
    body: JSON.stringify({ kind: 'action', action })
  });
  return (await res.text())
    .split('\n\n')
    .filter((block) => block.trim() && !block.startsWith(':'))
    .map((block) => JSON.parse(block.split('\n')[1].slice(6)) as StudioEvent);
};
const docOf = (projectId: string) => peekStudioSession(projectId)?.doc ?? store.docs.get(projectId)!.doc;
const stampOf = (projectId: string) => docOf(projectId).conversation.find((m) => m.id === 'a1')?.closedAsks?.q;

describe('a question ends when the person does something else', () => {
  it('"Not now" closes it: free, no new message, and nothing about the comic changes', async () => {
    const doc = seed('not-now');
    const events = await act(doc.id, { type: 'close_question', cardId: 'q' });
    expect(events.filter((e) => e.type === 'error')).toEqual([]);
    expect(stampOf(doc.id)).toMatchObject({ how: 'not_now' });
    const after = docOf(doc.id);
    expect(openQuestionOf(after)).toBeNull();
    expect(needsYouOf(after)).toBeNull();
    expect(after.conversation).toHaveLength(2);
    expect(after.pages).toEqual(doc.pages);
    expect(after.spend.totalUsd).toBe(doc.spend.totalUsd);
  });

  it('an edit on the page closes it, and the edit goes in', async () => {
    const doc = seed('edited');
    await act(doc.id, { type: 'patch', ops: [{ op: 'brief', patch: { title: 'A new title' } }] });
    expect(docOf(doc.id).brief.title).toBe('A new title');
    expect(stampOf(doc.id)).toMatchObject({ how: 'acted' });
    expect(openQuestionOf(docOf(doc.id))).toBeNull();
  });

  it('something that was refused leaves it open: they did not get past it', async () => {
    const doc = seed('refused');
    await act(doc.id, { type: 'library_save' });
    expect(stampOf(doc.id)).toBeUndefined();
    expect(openQuestionOf(docOf(doc.id))?.card.id).toBe('q');
  });

  it('looking at something, or stopping work, leaves it open', async () => {
    const doc = seed('looked');
    await act(doc.id, { type: 'cancel' });
    expect(openQuestionOf(docOf(doc.id))?.card.id).toBe('q');
  });
});

describe('parseOptionAnswer', () => {
  it('keeps "reopened" only when it is exactly true', () => {
    expect(parseOptionAnswer({ id: 'q', choiceIds: ['a'], reopened: true })).toEqual({ id: 'q', choiceIds: ['a'], reopened: true });
    expect(parseOptionAnswer({ id: 'q', choiceIds: ['a'], reopened: 'yes' })).toEqual({ id: 'q', choiceIds: ['a'] });
  });
});
