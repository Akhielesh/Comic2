// @vitest-environment node
// One-tap adoption at the route (STY-4, docs/features/style-from-drawings.md § Reuse and refusals): a picture a rule
// refuses ends its stream with `done.refused` (its one sentence and code), never an `error` event, so the tap reports no
// success and no error banner shows; the note card is in the chat. An adoption that works carries no `refused`, and a
// pick on a card the chat moved past says why the same way. Synthetic comics and the fake stores only: no network, $0.

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc, RefAsset } from '../../../shared/comic/doc.js';
import type { StudioEvent } from '../../../shared/comic/events.js';
import { itemIdOf } from '../../../shared/comic/style/sourceRules.js';
import { __resetAccessCacheForTests } from '../comic/access.js';
import { __resetSessionsForTests, peekStudioSession } from '../comic/session.js';
import type { ScreenResult } from '../comic/safety/index.js';
import { KEYS, fakeAssetStore, fakeBilling, fakeDocStore, fakeImages, plannedDoc, scriptedLlm, type FakeAssetStore, type FakeDocStore } from '../comic/orchestrator.fakes.js';
import { registryPriceBook } from '../comic/models/index.js';
import { __setModelHealthForTests, type ModelHealthPort } from '../comic/models/health.js';
import { fakeModelHealth } from '../comic/models/health.fakes.js';
import { createComicRouter } from './comic.js';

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
      env: { COMIC_STYLE_SAMPLES: 'all' }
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
const G = { assessed: 'G' as const, at: 1 };
const picture = (id: string, name: string, extra: Partial<RefAsset> = {}): RefAsset => ({
  path: `u/${ME}/p/${id}/ref/${name}.webp`,
  source: 'upload',
  at: 1,
  w: 900,
  h: 900,
  photo: false,
  safety: G,
  ...extra
});

/** A comic whose hero holds a drawing and a photo (this comic's own pictures, adoptable into the look). */
const seed = (id: string): ComicDoc => {
  const doc = plannedDoc(id);
  doc.style = { status: 'empty', refs: [], options: [] };
  doc.cast[0]!.refs = [picture(id, 'drawing'), picture(id, 'beach', { photo: true, caption: 'A photo of a beach' })];
  store.docs.set(doc.id, { userId: ME, doc });
  return doc;
};
const parseSse = (body: string): StudioEvent[] =>
  body
    .split('\n\n')
    .filter((block) => block.trim() && !block.startsWith(':'))
    .map((block) => JSON.parse(block.split('\n')[1].slice(6)) as StudioEvent);
const stream = async (projectId: string, body: unknown) => {
  const res = await fetch(`${base}/api/comic/projects/${projectId}/stream`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user': ME },
    body: JSON.stringify(body)
  });
  return res.headers.get('content-type')?.includes('text/event-stream') ? parseSse(await res.text()) : [];
};
const docOf = (projectId: string) => peekStudioSession(projectId)?.doc ?? store.docs.get(projectId)!.doc;
const doneOf = (events: StudioEvent[]) => events.find((e): e is Extract<StudioEvent, { type: 'done' }> => e.type === 'done');

describe('library_use from a tap: a refusal ends on done.refused, never an error event', () => {
  it('a photo as the look: one sentence and its code on done, the note card in the chat, nothing added', async () => {
    const doc = seed('adopt-refused');
    const itemId = itemIdOf({ kind: 'comic', projectId: doc.id, path: picture(doc.id, 'beach').path });
    const events = await stream(doc.id, { kind: 'action', action: { type: 'library_use', itemId } });
    expect(events.filter((e) => e.type === 'error')).toEqual([]);
    expect(doneOf(events)?.refused).toEqual({ message: "That's a photo, so it shows who someone is, not a drawing style.", code: 'CONTENT_POLICY' });
    const after = docOf(doc.id);
    expect(after.style.refs).toEqual([]);
    expect(after.conversation.flatMap((m) => m.cards || []).some((c) => c.type === 'source_note' && c.code === 'photo_as_style')).toBe(true);
  });

  it('an adoption that works carries no refused', async () => {
    const doc = seed('adopt-ok');
    const itemId = itemIdOf({ kind: 'comic', projectId: doc.id, path: picture(doc.id, 'drawing').path });
    const events = await stream(doc.id, { kind: 'action', action: { type: 'library_use', itemId } });
    expect(events.filter((e) => e.type === 'error')).toEqual([]);
    const done = doneOf(events);
    expect(done).toBeDefined();
    expect(done?.refused).toBeUndefined();
    expect(docOf(doc.id).style.refs).toHaveLength(1);
  });

  it('a pick on a card that is no longer there says why the same way', async () => {
    const doc = seed('pick-gone');
    const events = await stream(doc.id, { kind: 'action', action: { type: 'pick_option', msgId: 'msg_gone', cardId: 'card_gone', optionId: 'o1' } });
    expect(events.filter((e) => e.type === 'error')).toEqual([]);
    expect(doneOf(events)?.refused).toEqual({ message: 'That choice is no longer on screen.', code: 'CONFLICT' });
  });

  it('any other action’s blocked outcome is unchanged: no refused on its done', async () => {
    const doc = seed('other-blocked');
    const events = await stream(doc.id, { kind: 'action', action: { type: 'library_save' } });
    expect(doneOf(events)?.refused).toBeUndefined();
  });
});
