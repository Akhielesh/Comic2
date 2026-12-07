// @vitest-environment node
// "Start a comic like this" at the route (STY-5, docs/features/style-from-drawings.md § Studio Originals as looks): a
// new comic made with `styleSource: {kind:'original', key}` exists with that Studio Original's real look before its
// first message: the kit's crops in its own ref lane as STYLE SOURCES (provenance kept), the look leading at Inspired,
// the kit's words in the page prompt, free. A held book or an unknown key is a bad request; with the flag off nothing is
// adopted; a comic whose limit is below the book's is still created and the answer says why the look was not added.
// Synthetic comics and the fake stores only (the kits' pages are the bundled files, read only): no network, $0.

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc } from '../../../shared/comic/doc.js';
import type { ContentRating } from '../../../shared/comic/safety.js';
import { ORIGINAL_STYLE_KITS } from '../../../shared/comic/originalStyles.js';
import { kitOnly } from '../../../shared/comic/style/mix.js';
import { SOURCE_LABEL } from '../../../shared/comic/style/sampleSet.js';
import { __resetAccessCacheForTests } from '../comic/access.js';
import { __resetSessionsForTests, peekStudioSession } from '../comic/session.js';
import type { ScreenResult } from '../comic/safety/index.js';
import { KEYS, fakeAssetStore, fakeBilling, fakeDocStore, fakeImages, plannedDoc, scriptedLlm, type FakeAssetStore, type FakeDocStore } from '../comic/orchestrator.fakes.js';
import { registryPriceBook } from '../comic/models/index.js';
import { __setModelHealthForTests, type ModelHealthPort } from '../comic/models/health.js';
import { fakeModelHealth } from '../comic/models/health.fakes.js';
import { compilePage } from '../comic/prompts.js';
import { createComicRouter } from './comic.js';

let store: FakeDocStore;
let assets: FakeAssetStore;
let billing: ReturnType<typeof fakeBilling>;
let realHealth: ModelHealthPort;
let samples = 'all';
let ceiling: ContentRating = 'PG-13';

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
    contextDeps: () => ({ keys: KEYS, llm: scriptedLlm(), images: fakeImages().generate, billing, prices: async () => registryPriceBook() }),
    qualityAccess: async () => ({ ok: true }),
    capsDeps: {
      billingEnabled: true,
      planFor: async () => 'free',
      isAdminFor: async () => false,
      accountCeilingFor: async () => ceiling,
      env: { COMIC_STYLE_SAMPLES: samples }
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
  billing = fakeBilling();
  samples = 'all';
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

const ME = 'user-1';
const create = async (body: Record<string, unknown>) => {
  const res = await fetch(`${base}/api/comic/projects`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user': ME },
    body: JSON.stringify(body)
  });
  return { status: res.status, json: (await res.json()) as { projectId: string; doc: ComicDoc; look?: { ok: boolean; title?: string; words?: string }; error?: { message: string } } };
};
/** The comic as the server holds it now (the live session; the store's copy is written behind it). */
const saved = (projectId: string): ComicDoc => peekStudioSession(projectId)?.doc ?? store.docs.get(projectId)!.doc;

describe('POST /projects with styleSource (Start a comic like this)', () => {
  it('the new comic has the Original’s real look: its crops as STYLE SOURCES, led at Inspired, free (golden)', async () => {
    const kit = ORIGINAL_STYLE_KITS['glass-hills'];
    const { status, json } = await create({ title: 'Over the hills', styleSource: { kind: 'original', key: 'glass-hills' } });
    expect(status).toBe(201);
    expect(json.look).toEqual({ ok: true, title: kit.title });
    const doc = saved(json.projectId);
    // What the client got is what was stored.
    expect(json.doc.style.refs.map((r) => r.path)).toEqual(doc.style.refs.map((r) => r.path));
    expect(doc.style).toMatchObject({ lead: 'samples', strength: 'inspired', status: 'drafted' });
    expect(doc.style.refs).toHaveLength(kit.crops.length);
    doc.style.refs.forEach((ref, i) => {
      expect(ref.path.startsWith(`u/${ME}/p/${json.projectId}/ref/`)).toBe(true);
      expect(ref).toMatchObject({
        role: 'inspiration',
        addedBy: 'library',
        caption: kit.crops[i]!.alt,
        provenance: { kind: 'original', key: 'glass-hills', title: kit.title, item: 'original:glass-hills' }
      });
    });
    expect(doc.style.profile?.original).toMatchObject({ key: 'glass-hills', title: kit.title });
    expect(kitOnly(doc.style.profile)).toBe(true);
    // Free: no reservation for the look.
    expect(billing.reserves).toEqual([]);

    // The first page of this comic is drawn from the kit: its crops travel as STYLE SOURCES, the kit's words lead.
    const planned = plannedDoc(json.projectId);
    planned.style = doc.style;
    const page = compilePage(planned, planned.pages[0]!, { styleSamples: true });
    expect(page.prompt).toContain('ART STYLE — taken from the STYLE SOURCES');
    const sources = page.references.filter((r) => r.sample);
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.every((r) => r.label.startsWith(SOURCE_LABEL))).toBe(true);
    for (const r of sources) expect(doc.style.refs.map((x) => x.path)).toContain(r.path);
    // A title or a book never reaches the image model's words.
    expect(page.prompt).not.toContain(kit.title);
    expect(page.prompt).not.toMatch(/Studio Original/i);
  });

  it('a held book, an unknown key or a stray field is a bad request; nothing is created', async () => {
    for (const styleSource of [
      { kind: 'original', key: 'tide' },
      { kind: 'original', key: 'bubble' },
      { kind: 'original', key: 'nope' },
      { kind: 'comic', key: 'harbor' },
      { kind: 'original', key: 'harbor', extra: 1 },
      'harbor'
    ]) {
      const { status, json } = await create({ title: 'X', styleSource });
      expect(status, JSON.stringify(styleSource)).toBe(400);
      expect(json.error?.message).toBe('Invalid creation request. Open the new comic form again.');
    }
    expect(store.docs.size).toBe(0);
    // Not with a handmade start either (that look is the person's own crayons).
    expect((await create({ title: 'X', start: 'handmade', styleSource: { kind: 'original', key: 'harbor' } })).status).toBe(400);
  });

  it('with the flag off the comic is made as before: no look, no answer about one', async () => {
    samples = 'off';
    const { status, json } = await create({ title: 'Plain', styleSource: { kind: 'original', key: 'harbor' } });
    expect(status).toBe(201);
    expect(json.look).toBeUndefined();
    expect(saved(json.projectId).style).toMatchObject({ status: 'empty', refs: [] });
    expect(saved(json.projectId).style.lead).toBeUndefined();
  });

  it('a G account still gets its comic; the answer says why the look was not added', async () => {
    ceiling = 'G';
    const { status, json } = await create({ title: 'Small', styleSource: { kind: 'original', key: 'fox' } });
    expect(status).toBe(201);
    expect(json.look).toEqual({ ok: false, words: "That one is rated above this comic's G limit." });
    expect(saved(json.projectId).style.refs).toEqual([]);
  });

  it('a retry with the same creation id adopts nothing twice', async () => {
    const creationId = 'deadcafe-aaaa-4bbb-8ddd-0123456789ab';
    const directorIdea = 'A lighthouse keeper hears the sea answer back.';
    const first = await create({ title: 'Once', creationId, directorIdea, styleSource: { kind: 'original', key: 'harbor' } });
    expect(first.status).toBe(201);
    const refs = saved(creationId).style.refs.map((r) => r.path);
    expect(refs).toHaveLength(ORIGINAL_STYLE_KITS.harbor.crops.length);
    const again = await create({ title: 'Once', creationId, directorIdea, styleSource: { kind: 'original', key: 'harbor' } });
    expect(again.status).toBe(201);
    expect(again.json.look).toBeUndefined();
    expect(saved(creationId).style.refs.map((r) => r.path)).toEqual(refs);
  });
});
