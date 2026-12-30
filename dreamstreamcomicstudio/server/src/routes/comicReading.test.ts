// @vitest-environment node
// GET /api/comic/projects/:id/reading, behind the real mounts (comicMounts.ts): owner only, one 404 for everything that is
// not this person's comic, nothing written, links only over this answer, and the two headers on every answer the path
// gives, the ones before the route included. Invented comics only.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express, { Router } from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyRender, type ComicDoc } from '../../../shared/comic/doc.js';
import { SIGNED_TTL_SEC, signedLinkReuseMs } from '../../../shared/comic/imagePaths.js';
import { tableReadStatus } from '../../../shared/comic/tableRead.js';
import { fakeAssetStore, type FakeAssetStore } from '../comic/orchestrator.fakes.js';
import { fxAsset, legacyPublishedDoc } from '../comic/publication/__fixtures__/ship2Books.js';
import { installSafetyFakes, resetSafety, type SafetyFakes } from '../comic/safety/testkit.js';
import { __resetSessionsForTests, getStudioSession, peekStudioSession } from '../comic/session.js';
import { COLLECTION_DOC_REFUSAL, SET_DOC_REFUSAL } from '../comic/sets/guard.js';
import { createMemoryDocStore, type MemoryDocStore } from '../comic/store.js';
import { StudioError, type DocStore } from '../comic/types.js';
import { logger } from '../lib/logger.js';
import { createComicReadingRouter, LINKS_LAST_SEC, READING_PATHS } from './comicReading.js';
import { mountComicOwnerRoutes } from './comicMounts.js';

const OWNER = 'owner-1';
const OTHER = 'reader-2';
const NOT_FOUND = { error: { code: 'NOT_FOUND', message: "This comic doesn't exist or you don't have access to it." } };
const COULD_NOT_OPEN = { error: { code: 'INTERNAL', message: "Couldn't open your comic right now. Please try again." } };

let store: MemoryDocStore;
let assets: FakeAssetStore;
let fakes: SafetyFakes;
let calls: { op: string; opts?: unknown }[];
let failing: Partial<Record<'load' | 'exists', unknown>>;
let withoutExists: boolean;
/** What the route is given: the memory store with its calls noted and failures on request. */
const storeForRoute = (): DocStore => {
  const note = (op: string, opts?: unknown) => {
    calls.push({ op, ...(opts !== undefined ? { opts } : {}) });
    if (op in failing) throw failing[op as 'load' | 'exists'];
  };
  return {
    load: async (id, user, opts) => (note('load', opts), store.load(id, user, opts)),
    ...(withoutExists ? {} : { exists: async (id: string, user: string) => (note('exists'), store.exists!(id, user)) }),
    create: async (args) => (note('create'), store.create(args)),
    save: async (args) => (note('save'), store.save(args)),
    loadPublic: async (id) => (note('loadPublic'), store.loadPublic(id)),
    loadLegacyState: async (id, user) => (note('loadLegacyState'), store.loadLegacyState(id, user))
  };
};

let limited: string[];
let router: Router;
let server: http.Server;
let base: string;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', (req, res, next) => {
    const user = req.header('x-user');
    if (!user) return void res.status(401).json({ error: { message: 'Sign in first.' } });
    (req as unknown as { user: { id: string } }).user = { id: user };
    next();
  });
  const pass: express.RequestHandler = (_req, _res, next) => next();
  const studio = Router();
  studio.all('*', (_req, res) => res.json({ route: 'studio' }));
  mountComicOwnerRoutes(app, {
    textRateLimit: (req, res, next) => {
      limited.push(`${req.method} ${req.originalUrl}`);
      if (req.header('x-limit')) return void res.status(429).set('Retry-After', '7').json({ error: { code: 'RATE_LIMITED', message: 'Slow down.' } });
      next();
    },
    adminRateLimit: pass,
    moderationRateLimit: pass,
    requireAdmin: pass,
    requireModerator: pass,
    limits: { upload: [], publish: [], translateQuote: [] },
    comicRouter: studio,
    featureRouters: [(req, res, next) => router(req, res, next)]
  });
  server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

/** One comic of this person under its own id: its pictures lie in that person's own lane, as the studio stores them. */
const comicOf = (id: string, over: (doc: ComicDoc) => ComicDoc = (d) => d): ComicDoc =>
  JSON.parse(JSON.stringify(over(legacyPublishedDoc())).replaceAll('user-fx', OWNER).replaceAll('proj-fx', id)) as ComicDoc;
const addComic = async (id: string, over?: (doc: ComicDoc) => ComicDoc): Promise<ComicDoc> => {
  const doc = comicOf(id, over);
  await store.create({ projectId: id, userId: OWNER, doc });
  return doc;
};

beforeEach(async () => {
  for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
  store = createMemoryDocStore();
  assets = fakeAssetStore();
  fakes = installSafetyFakes({ assets });
  calls = [];
  failing = {};
  limited = [];
  withoutExists = false;
  router = createComicReadingRouter({ store: storeForRoute(), assets });
  await addComic('spice-run');
});
afterEach(() => {
  __resetSessionsForTests();
  resetSafety();
  vi.restoreAllMocks();
});

type Reading = { v: number; version: string; comic: Record<string, unknown>; doc: ComicDoc; urls: Record<string, string>; linksLastSec: number; reports: boolean };
const ask = async (path: string, opts: { user?: string | null; method?: string; headers?: Record<string, string> } = {}) => {
  const user = opts.user === undefined ? OWNER : opts.user;
  const res = await fetch(`${base}/api/comic/projects/${path}`, { method: opts.method ?? 'GET', headers: { ...(user ? { 'x-user': user } : {}), ...opts.headers } });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, body: (text ? JSON.parse(text) : null) as Reading & { error?: { code?: string; message: string } } };
};
const expectPrivate = (headers: Headers) => {
  expect(headers.get('cache-control')).toBe('private, no-store');
  expect(headers.get('vary')).toMatch(/(^|, )Authorization($|,)/);
};
/** The comic as the store holds it, to show a reading leaves it alone. */
const stored = () => JSON.stringify([...store.rows.entries()]);

describe('the owner’s reading', () => {
  it('answers with the comic, its doc and a link for every picture the doc names', async () => {
    expect(READING_PATHS).toEqual(['/projects/:id/reading']);
    const { status, headers, body, text } = await ask('spice-run/reading');
    expect(status).toBe(200);
    expectPrivate(headers);
    expect(headers.get('content-type')).toMatch(/^application\/json/);
    expect(headers.get('etag')).toBeNull(); // the body holds fresh links
    expect(Object.keys(body)).toEqual(['v', 'version', 'comic', 'doc', 'urls', 'linksLastSec', 'reports']);
    expect(body.reports).toBe(true); // a reader may offer Report this picture
    expect(body.comic).toMatchObject({ id: 'spice-run', title: 'Spice Run', pageCount: 2, drawnPages: 2, languages: ['en'], webOnly: false });
    const pictures = [body.doc.cover, ...body.doc.pages].flatMap((p) => [p.render.asset!.path, ...p.render.asset!.variants!.map((v) => v.path)]);
    expect(Object.keys(body.urls).sort()).toEqual([...pictures].sort());
    expect(body.urls[body.doc.pages[0].render.asset!.path]).toBe(`https://signed.test/u/${OWNER}/p/spice-run/img/p1.webp`);
    // The storage place is in the links alone.
    expect(JSON.stringify(body.doc)).not.toMatch(/u\/|owner-1|spice-run/);
    expect(text).not.toContain('PRIVATE');
    expect(limited).toEqual(['GET /api/comic/projects/spice-run/reading']);
  });

  it('says how long its links last as the signer keeps them, not as a number typed in', async () => {
    expect(LINKS_LAST_SEC).toBe(signedLinkReuseMs(SIGNED_TTL_SEC.private) / 1000);
    expect((await ask('spice-run/reading')).body.linksLastSec).toBe(150);
  });

  it('audio= adds the links of that edition’s recordings and changes nothing else', async () => {
    const doc = { ...comicOf('heard'), id: 'heard' };
    const status = tableReadStatus(doc);
    const clips = Object.fromEntries(status.script.map((l) => [l.key, { hash: status.hashes[l.key], path: `u/${OWNER}/p/heard/audio/${l.key}.wav`, ms: 900, at: 1 }]));
    await store.create({ projectId: 'heard', userId: OWNER, doc: { ...doc, tableRead: { cast: {}, editions: { en: { clips } } } } });
    const plain = (await ask('heard/reading')).body;
    const voiced = (await ask('heard/reading?audio=en')).body;
    const wavs = (urls: Record<string, string>) => Object.keys(urls).filter((name) => name.endsWith('.wav'));
    expect(wavs(plain.urls)).toEqual([]);
    expect(wavs(voiced.urls).sort()).toEqual(Object.values(voiced.doc.castAudio!.editions.en).map((c) => c.path).sort());
    expect({ ...voiced, urls: null }).toEqual({ ...plain, urls: null });
    for (const audio of ['hi', 'x'.repeat(40), '', 'en&audio=hi']) expect(wavs((await ask(`heard/reading?audio=${audio}`)).body.urls)).toEqual([]);
  });

  it('a comic with nothing drawn is an answer, not an error', async () => {
    await addComic('planned', (doc) => ({ ...doc, cover: { ...doc.cover, render: emptyRender() }, pages: doc.pages.map((p) => ({ ...p, render: emptyRender() })) }));
    const { status, body } = await ask('planned/reading');
    expect(status).toBe(200);
    expect(body.doc.pages).toEqual([]);
    expect(body.urls).toEqual({});
    expect(body.comic).toMatchObject({ pageCount: 2, drawnPages: 0 });
    expect(assets.signed).toEqual([]);
  });
});

describe('who may read', () => {
  it('signed out: the sign-in refusal, as everywhere', async () => {
    expect((await ask('spice-run/reading', { user: null })).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('gives one and the same 404 for a malformed id, an unknown comic, a deleted one and somebody else’s', async () => {
    await addComic('deleted');
    store.rows.delete('deleted');
    const answers = [
      await ask('spice-run/reading', { user: OTHER }),
      await ask('no-such-comic/reading'),
      await ask('deleted/reading'),
      await ask('bad%20id!/reading'),
      await ask(`${'a'.repeat(65)}/reading`),
      // Not percent-encoding at all: the framework refuses these while it matches a path with an id in it.
      await ask('%zz/reading'),
      await ask('%E0%A4%A/reading?audio=en')
    ];
    for (const a of answers) {
      expect([a.status, a.body]).toEqual([404, NOT_FOUND]);
      expectPrivate(a.headers);
      expect(a.headers.get('etag')).toBeNull();
    }
    expect(new Set(answers.map((a) => a.text)).size).toBe(1);
  });

  it('takes the id in capitals too, as an iPhone writes one: the same comic, its pictures and its unsaved edits', async () => {
    const id = 'abcdef33-3333-4333-8333-3333333333ab';
    await addComic(id);
    const plain = await ask(`${id}/reading`);
    const capitals = await ask(`${id.toUpperCase()}/reading`);
    expect([plain.status, Object.keys(plain.body.urls).length]).toEqual([200, 9]);
    expect([capitals.status, capitals.body]).toEqual([200, plain.body]);
    const session = await getStudioSession(id, OWNER, store, { saveDebounceMs: 60_000 });
    session.commit([{ op: 'brief', patch: { title: 'Spice Rush' } }]);
    expect((await ask(`${id.toUpperCase()}/reading`)).body.comic).toMatchObject({ id, title: 'Spice Rush' });
  });

  it('a restricted account reads; a suspended one does not', async () => {
    fakes.store.statuses.set(OWNER, 'restricted');
    expect((await ask('spice-run/reading')).status).toBe(200);
    fakes.store.statuses.set('suspended-3', 'suspended');
    const refused = await ask('spice-run/reading', { user: 'suspended-3' });
    expect([refused.status, refused.body.error!.code]).toEqual([403, 'FORBIDDEN']);
    expectPrivate(refused.headers);
  });

  it('a series and a collection say what they are', async () => {
    await addComic('a-series', (doc) => ({ ...doc, pages: [], set: { v: 1, kind: 'series', members: [] } }) as unknown as ComicDoc);
    await addComic('a-collection', (doc) => ({ ...doc, pages: [], set: { v: 1, kind: 'collection', members: [] } }) as unknown as ComicDoc);
    const series = await ask('a-series/reading');
    expect([series.status, series.body]).toEqual([400, { error: { code: 'BAD_REQUEST', message: SET_DOC_REFUSAL } }]);
    expectPrivate(series.headers);
    expect((await ask('a-collection/reading')).body.error!.message).toBe(COLLECTION_DOC_REFUSAL);
  });
});

describe('what it reads', () => {
  const open = (id = 'spice-run') => getStudioSession(id, OWNER, store, { saveDebounceMs: 60_000 });

  it('a comic open in the studio answers with its edits, saved or not', async () => {
    const session = await open();
    session.commit([{ op: 'brief', patch: { title: 'Spice Rush' } }]);
    expect(JSON.stringify(store.rows.get('spice-run')!.doc)).not.toContain('Spice Rush');
    calls = [];
    const { status, body } = await ask('spice-run/reading');
    expect([status, body.comic.title]).toEqual([200, 'Spice Rush']);
    expect(calls).toEqual([{ op: 'exists' }]);
  });

  it('a comic deleted while it is open is gone at once', async () => {
    await open();
    store.rows.delete('spice-run'); // the app and the web delete it at the database
    const { status, body } = await ask('spice-run/reading');
    expect([status, body]).toEqual([404, NOT_FOUND]);
  });

  it('a store that cannot say whether it is still there is a 503, never a 404', async () => {
    await open();
    failing.exists = new StudioError('INTERNAL', "Couldn't load your comic right now. Please try again.", { status: 503 });
    const { status, body, headers } = await ask('spice-run/reading');
    expect([status, body]).toEqual([503, COULD_NOT_OPEN]);
    expectPrivate(headers);
  });

  it('a store without exists is asked with a load that writes nothing', async () => {
    withoutExists = true;
    router = createComicReadingRouter({ store: storeForRoute(), assets });
    await open();
    expect((await ask('spice-run/reading')).status).toBe(200);
    expect(calls).toEqual([{ op: 'load', opts: { fillListing: false } }]);
    store.rows.delete('spice-run');
    expect((await ask('spice-run/reading')).status).toBe(404);
  });

  it('another person’s open comic is never used: they get the 404, and its new owner the stored comic', async () => {
    const session = await open();
    session.commit([{ op: 'brief', patch: { title: 'Not theirs to see' } }]);
    expect((await ask('spice-run/reading', { user: OTHER })).body).toEqual(NOT_FOUND);
    store.rows.get('spice-run')!.userId = OTHER;
    calls = [];
    const moved = await ask('spice-run/reading', { user: OTHER });
    expect([moved.status, moved.body.comic.title]).toEqual([200, 'Spice Run']);
    expect(calls).toEqual([{ op: 'load', opts: { fillListing: false } }]);
  });

  it('writes nothing: no save, no listing fill, no session, no copy, whatever the comic lacks', async () => {
    // Saved before comics had a stage: an ordinary open would fill it in.
    (store.rows.get('spice-run')!.doc as unknown as Record<string, unknown>).workspaceActivity = { v: 1, attention: null, working: false, finished: [] };
    const before = stored();
    expect((await ask('spice-run/reading')).status).toBe(200);
    expect((await ask('spice-run/reading?audio=en')).status).toBe(200);
    expect(calls).toEqual([{ op: 'load', opts: { fillListing: false } }, { op: 'load', opts: { fillListing: false } }]);
    expect(stored()).toBe(before);
    expect(store.saveCount).toBe(0);
    expect(peekStudioSession('spice-run')).toBeUndefined();
    expect([assets.files.size, assets.copies]).toEqual([0, []]);
    // Reading an open comic leaves its session as it was.
    const session = await open();
    const rev = session.doc.rev;
    await ask('spice-run/reading');
    expect(session.doc.rev).toBe(rev);
  });
});

describe('when something fails', () => {
  const failures = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.filter(([event]) => String(event).startsWith('comic_reading_'));

  it('a store failure is a 503 in the route’s own words, with one line that names no comic', async () => {
    const error = vi.spyOn(logger, 'error');
    for (const cause of [new StudioError('INTERNAL', 'storage detail', { status: 503 }), new TypeError('fetch failed')]) {
      failing.load = cause;
      const { status, body, headers } = await ask('spice-run/reading');
      expect([status, body]).toEqual([503, COULD_NOT_OPEN]);
      expectPrivate(headers);
    }
    expect(failures(error)).toEqual(Array(2).fill(['comic_reading_failed', { projectId: 'spice-run', status: 503, unsigned: 0 }]));
  });

  it('a picture that could not be signed is absent, and the rest is still an answer', async () => {
    const warn = vi.spyOn(logger, 'warn');
    assets.signUrls = async (paths) => Object.fromEntries(paths.filter((path) => !path.endsWith('/p2.webp')).map((path) => [path, `https://signed.test/${path}`]));
    const { status, body } = await ask('spice-run/reading');
    expect(status).toBe(200);
    const page2 = body.doc.pages[1].render.asset!;
    expect(body.urls[page2.path]).toBeUndefined();
    expect(page2.variants!.every((v) => !!body.urls[v.path])).toBe(true);
    expect(failures(warn)).toEqual([['comic_reading_links_missing', { projectId: 'spice-run', status: 200, unsigned: 1 }]]);
  });

  it('nothing signed at all is a 503', async () => {
    const error = vi.spyOn(logger, 'error');
    assets.signUrls = async () => {
      throw new Error('signing is down');
    };
    const { status, body, headers } = await ask('spice-run/reading');
    expect([status, body]).toEqual([503, COULD_NOT_OPEN]);
    expectPrivate(headers);
    expect(failures(error)).toEqual([['comic_reading_failed', { projectId: 'spice-run', status: 503, unsigned: 9 }]]);
  });

  it('a comic that cannot be put together is a 500, and the line says nothing of it', async () => {
    const error = vi.spyOn(logger, 'error');
    vi.spyOn(store, 'load').mockResolvedValue({ brief: { title: 'A secret title' } } as unknown as ComicDoc);
    const { status, body, headers } = await ask('spice-run/reading');
    expect([status, body]).toEqual([500, COULD_NOT_OPEN]);
    expectPrivate(headers);
    expect(failures(error)).toEqual([['comic_reading_failed', { projectId: 'spice-run', status: 500, unsigned: 0 }]]);
  });

  it('over the limit: 429 before anything is read, with the headers', async () => {
    const { status, headers } = await ask('spice-run/reading', { headers: { 'x-limit': '1' } });
    expect([status, headers.get('retry-after')]).toEqual([429, '7']);
    expectPrivate(headers);
    expect(calls).toEqual([]);
  });

  it('only reads: any other method ends here, counted once, and never reaches the studio', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      limited = [];
      const { status, headers, body } = await ask('spice-run/reading', { method });
      expect([status, headers.get('allow'), body.error!.code], method).toEqual([405, 'GET, HEAD', 'METHOD_NOT_ALLOWED']);
      expectPrivate(headers);
      expect(limited).toHaveLength(1);
    }
    expect(calls).toEqual([]);
    const head = await ask('spice-run/reading', { method: 'HEAD' });
    expect([head.status, head.text]).toEqual([200, '']);
  });
});

it('a page the owner may not be served is never signed', async () => {
  await addComic('held-back', (doc) => ({ ...doc, pages: doc.pages.map((p, i) => (i ? { ...p, render: { ...p.render, asset: fxAsset('p2', { safety: { quarantined: true, at: 1, by: 'check' } }) } } : p)) }));
  const { body } = await ask('held-back/reading');
  expect(body.doc.pages.map((p) => [p.n, p.render.withheld])).toEqual([[1, undefined], [2, 'safety']]);
  expect(assets.signed.flat().some((path) => path.includes('/p2'))).toBe(false);
});
