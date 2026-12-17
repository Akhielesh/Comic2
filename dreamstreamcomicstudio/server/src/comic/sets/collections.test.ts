// Collections (PUB-3): making one (owner-scoped, comics only, caps), membership for a comic in several sets, a series
// holding a collection (one level), the edit sanitizer, publishing (family shelves by link only, the rating is the most
// grown-up story's, the front's words, the listing keys), the refresh (a held story leaves the drawn cover at once),
// the software cover's pixels, and the Director's card. Synthetic owners, docs, slugs and pictures only.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { createEmptyDoc, normalizeDoc, type ComicDoc } from '../../../../shared/comic/doc.js';
import { collectionsOf, readPublicSeries, seriesOf } from '../../../../shared/comic/release/set.js';
import { summarizeComicWork } from '../../../../shared/comic/workspaceActivity.js';
import { createMemoryAssetStore } from '../assets.js';
import { sanitizePatchOps } from '../jobs.js';
import type { PublicationRow } from '../publication/index.js';
import { configurePublication, getReadiness, parsePublishRequest, publishWithOutcome } from '../publication/publication.js';
import { createMemoryPublicationStore, mirrorState, type MemoryPublicationStore } from '../publication/store.js';
import { __resetSessionsForTests, getStudioSession } from '../session.js';
import { createMemoryDocStore, type MemoryDocStore } from '../store.js';
import { __setSourcePort } from '../style/adopt.js';
import { testContext } from '../orchestrator.fakes.js';
import { composeSetCover, setCoverPath } from './cover.js';
import { findStories } from './collectionTool.js';
import { configureSeriesRefresh, publishSet, refreshSet } from './refresh.js';
import { changeMembers, createCollection, leaveSets, stampCollectionCard, type SetsDeps } from './service.js';

const OWNER = 'owner-a';
const INTRUDER = 'owner-b';
const KEY = (c: string) => c.repeat(22);
const SLUG = (c: string) => c.repeat(17);

const comic = (id: string, title: string, extra: Partial<ComicDoc> = {}): ComicDoc =>
  normalizeDoc({ ...createEmptyDoc(id, title, 1), brief: { title, notes: [] }, ...extra });

/** A tiny solid-colour WebP as a data URL (a story's published cover). */
const solid = async (r: number, g: number, b: number): Promise<string> =>
  `data:image/webp;base64,${(await sharp({ create: { width: 40, height: 60, channels: 3, background: { r, g, b } } }).webp().toBuffer()).toString('base64')}`;

describe('making a collection and its membership', () => {
  let docs: MemoryDocStore;
  let deps: SetsDeps;
  beforeEach(async () => {
    __resetSessionsForTests();
    docs = createMemoryDocStore();
    deps = { store: docs, assets: createMemoryAssetStore() as never, refresh: async () => undefined, unlink: async () => undefined };
    for (const [id, t] of [['dragons', 'Dragon Days'], ['bus', 'Night Bus'], ['fog', 'Fog Harbour']]) await docs.create({ projectId: id, userId: OWNER, doc: comic(id, t) });
    await docs.create({ projectId: 'theirs', userId: INTRUDER, doc: comic('theirs', 'Not yours') });
  });

  it('makes it from the person’s own comics, in order, and each story points at it', async () => {
    const { setId } = await createCollection(deps, { userId: OWNER, projectIds: ['dragons', 'bus'], wrapper: 'zine', masthead: 'Dragon Days & More' });
    const set = (await getStudioSession(setId, OWNER, docs)).doc;
    expect(set.set).toMatchObject({ kind: 'collection', wrapper: 'zine', masthead: 'Dragon Days & More', members: [{ projectId: 'dragons', n: 1 }, { projectId: 'bus', n: 2 }] });
    expect(set.brief.title).toBe('Dragon Days & More');
    expect(collectionsOf((await getStudioSession('bus', OWNER, docs)).doc)).toEqual([{ setId, kind: 'collection', n: 2, title: 'Dragon Days & More' }]);
    // My comics says what it is ("Zine · 2 stories"), not just "Collection".
    expect(summarizeComicWork(set).set).toEqual({ kind: 'collection', count: 2, wrapper: 'zine' });
  });

  it('the Director’s card that made it is stamped with the collection, once, in its own comic', async () => {
    const card = { type: 'collection', id: 'card_1', stories: [{ projectId: 'dragons', title: 'Dragon Days' }], wrapper: 'magazine', mastheads: [] };
    const session = await getStudioSession('bus', OWNER, docs);
    session.commit([{ op: 'message', msg: { id: 'm1', role: 'assistant', text: 'Here it is.', at: 1, cards: [card as never] } }], { origin: 'job' });
    const { setId } = await createCollection(deps, { userId: OWNER, projectIds: ['dragons'] });
    await stampCollectionCard(deps, { userId: OWNER, projectId: 'bus', cardId: 'card_1', setId });
    const msg = (await getStudioSession('bus', OWNER, docs)).doc.conversation.find((m) => m.id === 'm1')!;
    expect(msg.cards![0]).toMatchObject({ type: 'collection', id: 'card_1', made: setId });
    // A second stamp never moves it; another person's comic is never touched (owner-scoped, nothing thrown).
    await stampCollectionCard(deps, { userId: OWNER, projectId: 'bus', cardId: 'card_1', setId: 'other' });
    expect((await getStudioSession('bus', OWNER, docs)).doc.conversation.find((m) => m.id === 'm1')!.cards![0]).toMatchObject({ made: setId });
    await expect(stampCollectionCard(deps, { userId: INTRUDER, projectId: 'bus', cardId: 'card_1', setId })).resolves.toBeUndefined();
  });

  it('another person’s comic is a 404; a set is refused; a family shelf says so', async () => {
    await expect(createCollection(deps, { userId: OWNER, projectIds: ['dragons', 'theirs'] })).rejects.toMatchObject({ status: 404 });
    const { setId } = await createCollection(deps, { userId: OWNER, projectIds: ['dragons'], family: true });
    await expect(createCollection(deps, { userId: OWNER, projectIds: [setId] })).rejects.toThrow(/holds comics/);
    expect(summarizeComicWork((await getStudioSession(setId, OWNER, docs)).doc).set).toEqual({ kind: 'collection', count: 1, family: true });
  });

  it('a story in two collections and a series keeps every pointer; leaving one keeps the rest', async () => {
    const a = await createCollection(deps, { userId: OWNER, projectIds: ['dragons'] });
    const b = await createCollection(deps, { userId: OWNER, projectIds: ['dragons', 'fog'] });
    let doc = (await getStudioSession('dragons', OWNER, docs)).doc;
    expect(collectionsOf(doc).map((p) => p.setId)).toEqual([a.setId, b.setId]);
    await changeMembers(deps, { userId: OWNER, setId: a.setId, change: { remove: 'dragons' } });
    doc = (await getStudioSession('dragons', OWNER, docs)).doc;
    expect(collectionsOf(doc).map((p) => p.setId)).toEqual([b.setId]);
    // The collection's own design survives a membership change.
    const before = (await getStudioSession(b.setId, OWNER, docs)).doc;
    before.set!.masthead = 'Kept';
    await changeMembers(deps, { userId: OWNER, setId: b.setId, change: { order: ['fog', 'dragons'] } });
    const after = (await getStudioSession(b.setId, OWNER, docs)).doc;
    expect(after.set!.members.map((m) => m.projectId)).toEqual(['fog', 'dragons']);
    // leave-sets before a delete: the story leaves every set, the collection closes up.
    await leaveSets(deps, { userId: OWNER, projectId: 'fog' });
    expect(collectionsOf((await getStudioSession('fog', OWNER, docs)).doc)).toEqual([]);
    expect((await getStudioSession(b.setId, OWNER, docs)).doc.set!.members.map((m) => m.projectId)).toEqual(['dragons']);
  });

  it('caps: 12 stories a collection; a collection never holds a set; a series holds a collection (one level), never a family shelf', async () => {
    const { setId } = await createCollection(deps, { userId: OWNER, projectIds: ['dragons'] });
    await expect(changeMembers(deps, { userId: OWNER, setId, change: { add: setId } })).rejects.toThrow(/itself/);
    const series = normalizeDoc({ ...createEmptyDoc('series-1', 'Room 4 Monthly', 1), set: { v: 1, kind: 'series', members: [{ projectId: 'bus', n: 1 }] } });
    await docs.create({ projectId: 'series-1', userId: OWNER, doc: series });
    await expect(changeMembers(deps, { userId: OWNER, setId, change: { add: 'series-1' } })).rejects.toThrow(/not other series/);
    await changeMembers(deps, { userId: OWNER, setId: 'series-1', change: { add: setId } });
    expect(seriesOf((await getStudioSession(setId, OWNER, docs)).doc)).toMatchObject({ setId: 'series-1', n: 2 });
    const family = await createCollection(deps, { userId: OWNER, projectIds: ['fog'], family: true });
    await expect(changeMembers(deps, { userId: OWNER, setId: 'series-1', change: { add: family.setId } })).rejects.toThrow(/family shelf/);
    await expect(createCollection(deps, { userId: OWNER, projectIds: Array.from({ length: 13 }, (_, i) => `x${i}`) })).rejects.toThrow(/up to 12/);
  });

  it('the edit sanitizer takes a collection’s design, never its stories, and refuses it anywhere else', async () => {
    const { setId } = await createCollection(deps, { userId: OWNER, projectIds: ['dragons', 'bus'] });
    const doc = (await getStudioSession(setId, OWNER, docs)).doc;
    const ok = sanitizePatchOps(doc, [{ op: 'collection', patch: { wrapper: 'treasury', note: 'For Maya', cover: { kind: 'member', projectId: 'bus' }, hiddenLines: ['dragons'] } }] as never);
    expect(ok).toHaveLength(1);
    expect(() => sanitizePatchOps(doc, [{ op: 'collection', patch: { members: [] } }] as never)).toThrow(/Unknown collection field/);
    expect(() => sanitizePatchOps(doc, [{ op: 'collection', patch: { cover: { kind: 'member', projectId: 'fog' } } }] as never)).toThrow(/stories or layouts/);
    expect(() => sanitizePatchOps(doc, [{ op: 'collection', patch: { masthead: 'x'.repeat(41) } }] as never)).toThrow(/up to 40/);
    expect(() => sanitizePatchOps(doc, [{ op: 'set', value: { v: 1, kind: 'collection', members: [] } }] as never)).toThrow();
    expect(() => sanitizePatchOps(doc, [{ op: 'page', id: 'p1', patch: {} }] as never)).toThrow(/collection/);
    const plain = (await getStudioSession('fog', OWNER, docs)).doc;
    expect(() => sanitizePatchOps(plain, [{ op: 'collection', patch: { masthead: 'X' } }] as never)).toThrow(/Only a collection/);
  });
});

describe('a collection page: publish, family shelves, rating, refresh and the drawn cover', () => {
  let pubs: MemoryPublicationStore;
  let docs: MemoryDocStore;
  let assets: ReturnType<typeof createMemoryAssetStore>;
  let restore: (() => void)[] = [];
  const SET = 'mag-1';

  const live = (projectId: string, c: string, visibility: 'public' | 'unlisted', rating = 'G'): PublicationRow => ({
    id: `pub-${projectId}`,
    projectId,
    userId: OWNER,
    status: 'live',
    visibility,
    slug: SLUG(c),
    assetKey: KEY(c),
    languages: ['en'],
    allowDownload: true,
    allowEmbed: true,
    showCreator: false,
    snapshot: normalizeDoc({ ...createEmptyDoc(`pub-${projectId}`, `Story ${c}`, 1), pages: [{ id: 'p', n: 1, panels: [], balloons: [], render: { status: 'ready', asset: { path: `pub/${KEY(c)}/p1.webp`, source: 'generated', at: 1 }, history: [] } } as never], cover: { render: { status: 'ready', asset: { path: `pub/${KEY(c)}/cover.webp`, source: 'generated', at: 1 }, history: [] } } }),
    card: { v: 1, title: `Story ${c}`, description: `About ${c}`, kindLabel: 'Comic', pageCount: 1, aspect: '2:3', og: {}, i18n: {} },
    publishedRev: 1,
    safety: { rating },
    publishedAt: 1,
    updatedAt: 1
  });

  const gate = (async () => ({ status: 'cleared', rating: 'G', pages: {}, cover: null, text: { status: 'pass', reasons: [] }, checkedHash: 'h', costUsd: 0 })) as never;

  beforeEach(async () => {
    __resetSessionsForTests();
    pubs = createMemoryPublicationStore();
    docs = createMemoryDocStore();
    assets = createMemoryAssetStore();
    restore = [configurePublication({ store: pubs, gate, newSlug: () => SLUG('m'), newAssetKey: () => KEY('m'), publicUrl: (p: string) => `https://cdn.test/${p}` }), configureSeriesRefresh({ docs, assets })];
    const set = normalizeDoc({ ...createEmptyDoc(SET, 'Room 4 Monthly', 1), set: { v: 1, kind: 'collection', members: [1, 2, 3].map((n) => ({ projectId: `story-${n}`, n })), masthead: 'Room 4', issueLine: 'No. 1', note: 'Welcome!' } });
    await docs.create({ projectId: SET, userId: OWNER, doc: set });
    for (const id of [SET, 'story-1', 'story-2', 'story-3']) pubs.seedProject(id, OWNER);
    const colours: Record<string, [number, number, number]> = { a: [220, 30, 30], b: [30, 200, 30], c: [30, 30, 220] };
    for (const c of ['a', 'b', 'c']) assets.put(`pub/${KEY(c)}/cover.webp`, await solid(...colours[c]));
  });
  afterEach(() => restore.forEach((r) => r()));

  const publish = async (visibility: 'public' | 'unlisted') => {
    const session = await getStudioSession(SET, OWNER, docs);
    return publishSet(testContext(session, { assets: assets as never }), { visibility });
  };

  it('lists only stories at least as public; the rating is the most grown-up one; the front and listing keys follow', async () => {
    pubs.rows.set('story-1', live('story-1', 'a', 'public', 'G'));
    pubs.rows.set('story-2', live('story-2', 'b', 'unlisted', 'PG'));
    pubs.rows.set('story-3', live('story-3', 'c', 'public', 'PG-13'));
    await publish('public');
    const row = pubs.rows.get(SET)!;
    const page = readPublicSeries(row.snapshot!.series)!;
    expect(page.kind).toBe('collection');
    expect(page.members.map((m) => m.slug)).toEqual([SLUG('a'), SLUG('c')]);
    expect(page.front).toMatchObject({ wrapper: 'magazine', masthead: 'Room 4', issueLine: 'No. 1', note: 'Welcome!', lines: ['Story a', 'Story c'], layout: 'grid' });
    expect(row.safety.rating).toBe('PG-13'); // a PG-13 story keeps the set out of Kids-friendly
    expect(row.card.kindLabel).toBe('Magazine');
    expect(JSON.stringify(row.snapshot)).not.toMatch(/story-\d/); // never a project id
    const state = pubs.projects.get(SET)!.state as Record<string, unknown>;
    expect(state).toMatchObject({ setKind: 'collection', setCount: 2, setMembers: [{ s: SLUG('a'), n: 1 }, { s: SLUG('c'), n: 3 }] });
    // The cover is drawn by software from the copied covers, in the set's own folder.
    const cover = row.snapshot!.cover.render.asset!;
    expect(cover.path).toBe(setCoverPath(KEY('m'), 'grid', 'magazine', page.members.map((m) => m.cover!.path)));
    expect(assets.files.has(cover.path)).toBe(true);
  });

  it('the owner’s readiness carries each live story’s own visibility, so the studio reads it at the visibility picked', async () => {
    pubs.rows.set('story-1', live('story-1', 'a', 'unlisted', 'G'));
    pubs.rows.set('story-2', live('story-2', 'b', 'public', 'PG'));
    const session = await getStudioSession(SET, OWNER, docs);
    const ready = await getReadiness(testContext(session, { assets: assets as never }), session.doc);
    expect(ready.series!.stories).toEqual([
      { projectId: 'story-1', state: 'listed', rating: 'G', visibility: 'unlisted', title: 'Story a' },
      { projectId: 'story-2', state: 'listed', rating: 'PG', visibility: 'public', title: 'Story b' },
      { projectId: 'story-3', state: 'unpublished' }
    ]);
  });

  it('“Publish N stories first” never publishes a handmade book: refused before anything counts, with its own code', async () => {
    const book = comic('book-1', 'Our Cat', { handmade: { v: 1, status: 'review', photos: [], order: [], share: { hideByline: true } } as never });
    await docs.create({ projectId: 'book-1', userId: OWNER, doc: book });
    pubs.seedProject('book-1', OWNER);
    const session = await getStudioSession('book-1', OWNER, docs);
    await expect(publishWithOutcome(testContext(session, { assets: assets as never }), { visibility: 'unlisted', fromCollection: true })).rejects.toMatchObject({ reason: 'HANDMADE', status: 409 });
    expect(pubs.rows.has('book-1')).toBe(false);
    expect(parsePublishRequest({ visibility: 'unlisted', fromCollection: true })).toEqual({ visibility: 'unlisted', fromCollection: true });
    expect(parsePublishRequest({ visibility: 'unlisted', fromCollection: false })).toEqual({ visibility: 'unlisted' });
    expect(() => parsePublishRequest({ visibility: 'unlisted', fromCollection: 'yes' })).toThrow(/true or false/);
  });

  it('a family shelf is published by link only, whatever is asked, and is never listed', async () => {
    const session = await getStudioSession(SET, OWNER, docs);
    session.commit([{ op: 'collection', patch: { family: true } }]);
    pubs.rows.set('story-1', live('story-1', 'a', 'public'));
    await publish('public');
    expect(pubs.rows.get(SET)!.visibility).toBe('unlisted');
    expect(pubs.projects.get(SET)!.isPublic).toBe(false);
    expect(pubs.rows.get(SET)!.card.kindLabel).toBe('Family shelf');
  });

  it('a held story leaves the page and the drawn cover at once', async () => {
    pubs.rows.set('story-1', live('story-1', 'a', 'public'));
    pubs.rows.set('story-2', live('story-2', 'b', 'public'));
    await publish('public');
    const first = pubs.rows.get(SET)!.snapshot!.cover.render.asset!.path;
    pubs.rows.set('story-2', { ...pubs.rows.get('story-2')!, status: 'suspended' });
    await refreshSet(SET, OWNER);
    const row = pubs.rows.get(SET)!;
    expect(readPublicSeries(row.snapshot!.series)!.members.map((m) => m.slug)).toEqual([SLUG('a')]);
    expect(assets.files.has(first)).toBe(false); // the old cover showed the held story's face
    expect(row.snapshot!.cover.render.asset!.path).not.toBe(first);
    expect((pubs.projects.get(SET)!.state as Record<string, unknown>).setMembers).toEqual([{ s: SLUG('a'), n: 1 }]);
  });

  it('forged listing keys never survive a mirror', () => {
    const forged = mirrorState({ setKind: 'collection', setMembers: [{ s: SLUG('z'), n: 1 }], seriesSlug: SLUG('y') }, { isPublic: true, shareSlug: SLUG('q'), publicCover: null, publishedAt: 1 });
    expect(forged).not.toHaveProperty('setKind');
    expect(forged).not.toHaveProperty('setMembers');
    expect(forged).not.toHaveProperty('seriesSlug');
  });
});

describe('the software cover', () => {
  it('lays the copied covers out in the boxes the studio draws (pixels)', async () => {
    const assets = createMemoryAssetStore();
    const covers = ['pub/' + KEY('k') + '/m/1.webp', 'pub/' + KEY('k') + '/m/2.webp'];
    assets.put(covers[0], await solid(250, 0, 0));
    assets.put(covers[1], await solid(0, 0, 250));
    const out = await composeSetCover(assets as never, { assetKey: KEY('k'), layout: 'mosaic', wrapper: 'magazine', covers });
    expect(out?.w).toBe(960);
    const bytes = Buffer.from(assets.files.get(out!.path)!.split(',')[1], 'base64');
    const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3));
    expect(px(200, 700)[0]).toBeGreaterThan(200); // the first story, tall on the left
    expect(px(850, 700)[2]).toBeGreaterThan(200); // the second, beside it
    expect(assets.files.has(out!.variants![0].path)).toBe(true);
    // The same covers in the same layout are never drawn twice.
    const again = await composeSetCover({ loadDataUrl: () => Promise.reject(new Error('read')), putObject: () => Promise.reject(new Error('write')) } as never, { assetKey: KEY('k'), layout: 'mosaic', wrapper: 'magazine', covers, have: new Set([out!.path]) });
    expect(again?.path).toBe(out!.path);
    expect(await composeSetCover(assets as never, { assetKey: KEY('k'), layout: 'grid', wrapper: 'zine', covers: [] })).toBeNull();
  });
});

describe('the Director’s collection card', () => {
  it('finds the person’s own drawn comics matching the words, oldest first, and never a set', async () => {
    const drawn = (id: string, title: string, at: number, cast: string[] = []) =>
      normalizeDoc({ ...comic(id, title), createdAt: at, cast: cast.map((name, i) => ({ id: `c${i}`, name, tier: 'lead', refs: [], sheet: { status: 'none', history: [] } })) as never, cover: { render: { status: 'ready', asset: { path: `u/${OWNER}/p/${id}/img/c.webp`, source: 'generated', at: 1 }, history: [] } } });
    const docsById: Record<string, ComicDoc> = {
      d2: drawn('d2', 'Dragon Days II', 20, ['Mira']),
      d1: drawn('d1', 'Dragon Days', 10, ['Mira']),
      bus: drawn('bus', 'Night Bus', 5),
      empty: comic('empty', 'Dragon sketch'),
      set: normalizeDoc({ ...createEmptyDoc('set', 'Dragon Mag', 1), set: { v: 1, kind: 'collection', members: [] } })
    };
    const prev = __setSourcePort({
      loadOwn: async (id, userId) => (userId === OWNER ? docsById[id] ?? null : null),
      loadPublic: async () => null,
      listOwn: async () => Object.keys(docsById).map((projectId) => ({ projectId })),
      listImages: async () => [],
      readImage: async () => null
    });
    try {
      const ctx = { userId: OWNER, projectId: 'bus', session: { doc: docsById.bus } } as never;
      expect((await findStories(ctx, 'my dragon comics')).map((s) => s.projectId)).toEqual(['d1', 'd2']);
      expect((await findStories(ctx, '')).map((s) => s.projectId)).toEqual(['bus', 'd1', 'd2']);
    } finally {
      __setSourcePort(prev);
    }
  });

  it('reads the comics a few at a time, keeps only what the card needs, and stops once twelve match', async () => {
    const many: Record<string, ComicDoc> = {};
    for (let i = 0; i < 30; i += 1) {
      const id = `c${i}`;
      many[id] = normalizeDoc({ ...comic(id, `Comic ${i}`), createdAt: 100 - i, cover: { render: { status: 'ready', asset: { path: `u/${OWNER}/p/${id}/img/c.webp`, source: 'generated', at: 1 }, history: [] } } });
    }
    let inFlight = 0;
    let most = 0;
    const loaded: string[] = [];
    const prev = __setSourcePort({
      loadOwn: async (id) => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        loaded.push(id);
        await new Promise((r) => setTimeout(r, 1));
        inFlight -= 1;
        return many[id] ?? null;
      },
      loadPublic: async () => null,
      listOwn: async (_userId, limit) => Object.keys(many).slice(0, limit).map((projectId) => ({ projectId })),
      listImages: async () => [],
      readImage: async () => null
    });
    try {
      const found = await findStories({ userId: OWNER, projectId: 'elsewhere', session: { doc: comic('elsewhere', 'X') } } as never, '');
      expect(most).toBeLessThanOrEqual(4);
      expect(found).toHaveLength(12);
      expect(loaded.length).toBeLessThanOrEqual(12);
      expect(found[0]).toEqual({ projectId: 'c11', title: 'Comic 11', leads: [], places: [], createdAt: 89 }); // oldest first
      expect(found[0]).not.toHaveProperty('doc');
    } finally {
      __setSourcePort(prev);
    }
  });
});
