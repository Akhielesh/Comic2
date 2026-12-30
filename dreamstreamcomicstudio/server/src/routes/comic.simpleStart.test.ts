// @vitest-environment node
// Make my comic (KID-4, docs/features/simple-creation.md § Make my comic) at the route: GET /caps answers the signed-in
// person's own caps (New comic opens in Simple for a young creator, owner decision 1), and a young creator's "make the
// comic for me" on a new comic is a Simple start (the Book card is the offer), never the grown-up's Director-draft offer.
// Synthetic accounts and scripted model replies only: no network, $0.

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, type Card, type ComicDoc } from '../../../shared/comic/doc.js';
import type { StudioEvent } from '../../../shared/comic/events.js';
import { __resetAccessCacheForTests } from '../comic/access.js';
import { __resetSessionsForTests, peekStudioSession } from '../comic/session.js';
import type { ScreenResult } from '../comic/safety/index.js';
import { KEYS, fakeAssetStore, fakeBilling, fakeDocStore, fakeImages, scriptedLlm, type FakeAssetStore, type FakeDocStore, type ScriptedLlm } from '../comic/orchestrator.fakes.js';
import { registryPriceBook } from '../comic/models/index.js';
import { __setModelHealthForTests, type ModelHealthPort } from '../comic/models/health.js';
import { fakeModelHealth } from '../comic/models/health.fakes.js';
import { createComicRouter } from './comic.js';

let store: FakeDocStore;
let assets: FakeAssetStore;
let llm: ScriptedLlm;
/** The account's rating ceiling the caps read ('PG' is an under-13 account: a young creator). */
let ceiling: 'PG' | 'PG-13';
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
    contextDeps: () => ({ keys: KEYS, llm, images: fakeImages().generate, billing: fakeBilling(), prices: async () => registryPriceBook() }),
    qualityAccess: async () => ({ ok: true }),
    capsDeps: {
      billingEnabled: true,
      planFor: async () => 'free',
      isAdminFor: async () => false,
      accountCeilingFor: async () => ceiling,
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
  llm = scriptedLlm();
  ceiling = 'PG-13';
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

const seed = (doc: ComicDoc) => {
  store.docs.set(doc.id, { userId: 'user-1', doc });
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
    headers: { 'content-type': 'application/json', 'x-test-user': 'user-1' },
    body: JSON.stringify(body)
  });
  return res.headers.get('content-type')?.includes('text/event-stream') ? parseSse(await res.text()) : [];
};
const docOf = (projectId: string) => peekStudioSession(projectId)?.doc ?? store.docs.get(projectId)!.doc;
const cardsOf = (doc: ComicDoc): Card[] => doc.conversation.flatMap((m) => m.cards || []);
const call = (name: string, args: unknown, i = 0) => ({ text: '', toolCalls: [{ id: `t${i}`, name, arguments: JSON.stringify(args) }] });

describe('GET /caps (the signed-in person’s own caps, before any comic is open)', () => {
  it('needs a signed-in person', async () => {
    const res = await fetch(`${base}/api/comic/caps`);
    expect(res.status).toBe(401);
  });

  it('a young creator reads youngCreator and the voices on; a grown-up does not; never cached by a shared cache', async () => {
    ceiling = 'PG';
    const young = await fetch(`${base}/api/comic/caps`, { headers: { 'x-test-user': 'kid-1' } });
    expect(young.status).toBe(200);
    expect(young.headers.get('cache-control')).toBe('private, no-store');
    const body = (await young.json()) as { caps: Record<string, unknown> };
    expect(body.caps).toMatchObject({ youngCreator: true, simple: true });
    // Caps only: no account details travel with them.
    expect(Object.keys(body)).toEqual(['caps']);
    expect(JSON.stringify(body)).not.toContain('kid-1');

    ceiling = 'PG-13';
    __resetAccessCacheForTests();
    const grown = await fetch(`${base}/api/comic/caps`, { headers: { 'x-test-user': 'grown-1' } });
    expect(((await grown.json()) as { caps: Record<string, unknown> }).caps.youngCreator).not.toBe(true);
  });
});

describe('“make the comic for me” on a new comic', () => {
  it('is a Simple start: the Director sets the book up and the reply ends on the Book card, with no draft offer', async () => {
    ceiling = 'PG';
    const doc = seed(createEmptyDoc('simple-delegation'));
    llm.script.director = [call('update_brief', { premise: 'A small dragon learns to make pancakes.' }), { text: 'Here is your book!' }];
    const events = await stream(doc.id, { kind: 'message', text: 'make the comic for me' });
    expect(events.filter((e) => e.type === 'error')).toEqual([]);
    const director = llm.calls.filter((c) => c.role === 'director');
    expect(director.length).toBeGreaterThan(0);
    expect(JSON.stringify(director[0].messages)).toContain('SIMPLE START');
    const after = docOf(doc.id);
    const cards = cardsOf(after);
    expect(cards.some((c) => c.type === 'draft_offer')).toBe(false);
    const book = cards.find((c) => c.type === 'work_plan');
    expect(book).toMatchObject({ type: 'work_plan', kind: 'book' });
    expect(after.workPlan).toMatchObject({ kind: 'book', status: 'proposed' });
    // Nothing was drawn or written before Make it!.
    expect(after.pages).toEqual([]);
  });

  it('a grown-up’s same words end on the same one card, never on a second offer of its own', async () => {
    const doc = seed(createEmptyDoc('grown-delegation'));
    llm.script.director = [call('update_brief', { premise: 'A retired diver teaches a robot to swim.' }), { text: 'Ines is a retired diver. One day a robot asks her for lessons.' }];
    const events = await stream(doc.id, { kind: 'message', text: 'make the comic for me' });
    expect(events.filter((e) => e.type === 'error')).toEqual([]);
    const cards = cardsOf(docOf(doc.id));
    expect(cards.some((c) => c.type === 'draft_offer')).toBe(false);
    expect(cards.filter((c) => c.type === 'work_plan')).toHaveLength(1);
    expect(docOf(doc.id).workPlan).toMatchObject({ kind: 'book', status: 'proposed' });
    expect(docOf(doc.id).pages).toEqual([]);
  });

  it('a draft offer an older chat still shows is the one that is answered: no Book card beside it', async () => {
    const start = createEmptyDoc('older-offer');
    const doc = seed({ ...start, conversation: [{ id: 'm1', role: 'user', text: 'A kite that is afraid of heights.', at: 1 }, { id: 'm2', role: 'assistant', text: 'Draft the whole comic for you?', at: 2, cards: [{ type: 'draft_offer', id: 'do_1', idea: 'A kite that is afraid of heights.' }] }] });
    const events = await stream(doc.id, { kind: 'message', text: 'you decide' });
    expect(events.filter((e) => e.type === 'error')).toEqual([]);
    expect(docOf(doc.id).workPlan).toBeUndefined();
    expect(cardsOf(docOf(doc.id)).filter((c) => c.type === 'draft_offer')).toHaveLength(2);
    expect(llm.calls.filter((c) => c.role === 'director')).toHaveLength(0);
  });
});

describe('an offered Book card after a Director turn', () => {
  it('moves into the reply, priced for the book as it is now, when the person changes it in words ("make it 6 pages")', async () => {
    const start = createEmptyDoc('book-said');
    const doc = seed({
      ...start,
      brief: { ...start.brief, premise: 'Bo builds a kite that flies to the moon.' },
      format: { ...start.format, pageCount: 4 },
      conversation: [{ id: 'm_book', role: 'assistant', text: 'Here is your book.', at: 1, cards: [{ type: 'work_plan', id: 'card_said', planId: 'wp_said', kind: 'book', steps: [] }] }],
      workPlan: {
        id: 'wp_said',
        kind: 'book',
        status: 'proposed',
        createdAt: 1,
        steps: [
          { id: 'st_plan', kind: 'plan', label: 'Write the story', count: 4, usd: 0.02, status: 'todo' },
          { id: 'st_pages', kind: 'pages', label: 'Draw 4 pages', count: 4, usd: 0.32, status: 'todo' },
          { id: 'st_cover', kind: 'cover', label: 'Cover', usd: 0.08, status: 'todo' }
        ]
      }
    });
    llm.script.director = [call('set_format', { pageCount: 6 }), { text: 'Six pages it is.' }];
    const events = await stream(doc.id, { kind: 'message', text: 'make it 6 pages' });
    expect(events.filter((e) => e.type === 'error')).toEqual([]);
    const after = docOf(doc.id);
    expect(after.format.pageCount).toBe(6);
    // The one card moved into this reply under an id of its own: the old card's button is over, and it says so.
    expect(after.workPlan).toMatchObject({ kind: 'book', status: 'proposed', was: { reason: 'pages', n: 6 } });
    expect(after.workPlan!.id).not.toBe('wp_said');
    const books = cardsOf(after).filter((c) => c.type === 'work_plan');
    expect(books).toMatchObject([{ planId: 'wp_said', closed: 'replaced' }, { planId: after.workPlan!.id }]);
    expect(after.conversation.at(-1)!.cards?.at(-1)).toMatchObject({ type: 'work_plan', planId: after.workPlan!.id });
    const pages = after.workPlan!.steps.find((s) => s.kind === 'pages')!;
    expect(pages).toMatchObject({ count: 6, label: 'Draw 6 pages' });
    expect(after.workPlan!.steps.find((s) => s.kind === 'plan')).toMatchObject({ count: 6 });
    expect(pages.usd).toBeGreaterThan(0);
  });
});
