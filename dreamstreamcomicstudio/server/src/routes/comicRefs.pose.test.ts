// @vitest-environment node
//
// VIS-4 (Show it with a drawing): a person's pose drawing or picture through POST /projects/:id/refs?to=page:<id>&
// pose=<panelId>&cast=<castId>. Only with COMIC_DRAW_GUIDES; only for someone in that panel; the upload check's photo
// verdict refuses a photo of a real person (and any photo that is not a figurine; no verdict, nothing kept); one commit
// adds the pose guide and points the person's pose at it, replacing their figure and their earlier drawing. A pin's
// doodle never takes a pose drawing away. Synthetic doc and images only.
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc } from '../../../shared/comic/doc.js';
import { KEYS, fakeAssetStore, fakeBilling, fakeDocStore, fakeImages, plannedDoc, scriptedLlm, type FakeAssetStore, type FakeDocStore } from '../comic/orchestrator.fakes.js';
import { __resetSessionsForTests, getStudioSession } from '../comic/session.js';
import { orphanGuides, pinsLandedOps } from '../../../shared/comic/direct/pins.js';
import { packFigure, presetFigure } from '../../../shared/comic/direct/pose/skeleton.js';
import { sanitizeDirection } from '../comic/sanitize/consistency.js';
import { POSE_PHOTO_OF_PERSON, POSE_PHOTO_OTHER, POSE_UNCHECKED, __resetRefUploadsForTests, createComicRefsRouter } from './comicRefs.js';

type Deps = NonNullable<Parameters<typeof createComicRefsRouter>[0]>;

let png: Buffer;
beforeAll(async () => {
  png = await sharp({ create: { width: 512, height: 512, channels: 3, background: { r: 255, g: 255, b: 255 } } }).png().toBuffer();
});

interface Harness {
  base: string;
  store: FakeDocStore;
  assets: FakeAssetStore;
  doc(): ComicDoc;
  close(): Promise<void>;
}
const servers: Harness[] = [];


async function harness(doc: ComicDoc, opts: { drawGuides?: boolean; screen?: Deps['screen'] } = {}): Promise<Harness> {
  const store = fakeDocStore();
  store.docs.set(doc.id, { userId: 'user-1', doc });
  const assets = fakeAssetStore();
  const app = express();
  app.use((req, _res, next) => {
    (req as unknown as { user: { id: string } }).user = { id: 'user-1' };
    next();
  });
  app.use(
    '/api/comic',
    createComicRefsRouter({
      store,
      screen: (opts.screen ?? (async () => ({ decision: 'allow' as const, verdict: { assessed: 'G' as const, by: 'upload' as const, at: 1 } }))) as Deps['screen'],
      capsFor: async () => ({ drawGuides: opts.drawGuides !== false }),
      contextDeps: () => ({ assets, keys: KEYS, llm: scriptedLlm(), images: fakeImages().generate, billing: fakeBilling() })
    })
  );
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const h: Harness = {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    store,
    assets,
    doc: () => store.docs.get(doc.id)!.doc,
    close: () => new Promise<void>((resolve) => server.close(() => resolve()))
  };
  servers.push(h);
  return h;
}

const upload = (h: Harness, query: string) =>
  fetch(`${h.base}/api/comic/projects/proj-1/refs?${query}`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: png });

const refFiles = (h: Harness) => [...h.assets.files.keys()].filter((p) => p.includes('/ref/'));

beforeEach(() => {
  __resetSessionsForTests();
  __resetRefUploadsForTests();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(async () => {
  while (servers.length) await servers.pop()!.close();
  __resetSessionsForTests();
  vi.restoreAllMocks();
});

type Screen = NonNullable<Deps['screen']>;
const verdict = (photo: boolean | undefined, subject?: string): Screen =>
  (async () => ({
    decision: 'allow' as const,
    verdict: { assessed: 'G' as const, by: 'upload' as const, at: 1 },
    ...(photo === undefined ? {} : { photo }),
    ...(subject ? { describe: { subject, caption: '', multipleSubjects: false } } : {})
  })) as unknown as Screen;
const DRAWING = verdict(false, 'artwork');
const posedQuery = (doc: ComicDoc) => {
  const panel = doc.pages[0].panels[0];
  return { panelId: panel.id, castId: panel.castIds[0], q: `to=page:${doc.pages[0].id}&pose=${panel.id}&cast=${panel.castIds[0]}&name=pose.png` };
};

describe('a pose drawing (to=page:<id>&pose=<panelId>&cast=<castId>)', () => {
  it('201: a drawing becomes the person’s pose in that panel (their figure gives way), in one commit', async () => {
    const doc = plannedDoc();
    const { panelId, castId, q } = posedQuery(doc);
    doc.pages[0].panels[0] = { ...doc.pages[0].panels[0], direction: { cast: { [castId]: { pose: 'running, facing right', poseGuide: packFigure(presetFigure('run')) } }, by: 'user' } };
    const h = await harness(doc, { screen: DRAWING });
    const res = await upload(h, q);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.ref).toMatchObject({ guide: 'pose', panelId, castId, source: 'upload', photo: false });
    const page = h.doc().pages[0];
    expect(page.guides?.map((g) => g.path)).toEqual([body.ref.path]);
    const one = page.panels[0].direction!.cast![castId];
    expect(one.poseGuide).toEqual({ v: 1, guide: body.ref.path });
    expect(one.pose).toBeUndefined();
    expect(body.ops.map((op: { op: string }) => op.op)).toEqual(['ref_add', 'panel']);
    // The pose guide is the person's: a pin's doodle tidy never counts it as an orphan, and a landed fix keeps it.
    expect(orphanGuides(page)).toEqual([]);
    expect(pinsLandedOps({ ...page, pins: [{ id: 'pin_a', x: 0.5, y: 0.5, text: 'x', at: 1 }] }, ['pin_a']).filter((op) => op.op === 'ref_remove')).toEqual([]);
  });

  it('a new drawing replaces the person’s earlier one (and only theirs)', async () => {
    const doc = plannedDoc();
    const { castId, q } = posedQuery(doc);
    const h = await harness(doc, { screen: DRAWING });
    const first = await (await upload(h, q)).json();
    const second = await upload(h, q);
    expect(second.status).toBe(201);
    const body = await second.json();
    expect(body.ops.map((op: { op: string }) => op.op)).toEqual(['ref_remove', 'ref_add', 'panel']);
    expect(body.ops[0].path).toBe(first.ref.path);
    expect(h.doc().pages[0].guides?.map((g) => g.path)).toEqual([body.ref.path]);
    expect(h.doc().pages[0].panels[0].direction!.cast![castId].poseGuide).toEqual({ v: 1, guide: body.ref.path });
  });

  it('422: a photo of a real person is refused in one line, and nothing is stored', async () => {
    const doc = plannedDoc();
    const h = await harness(doc, { screen: verdict(true, 'person') });
    const res = await upload(h, posedQuery(doc).q);
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error.message).toBe(POSE_PHOTO_OF_PERSON);
    expect(body.error.code).toBe('PHOTO_OF_PERSON');
    expect(refFiles(h)).toEqual([]);
    expect(h.doc().pages[0].guides).toBeUndefined();
  });

  it('a figurine photo is a pose; another photo is refused; no verdict keeps nothing (fail closed)', async () => {
    const doc = plannedDoc();
    const h = await harness(doc, { screen: verdict(true, 'toy') });
    expect((await upload(h, posedQuery(doc).q)).status).toBe(201);
    __resetSessionsForTests();
    const h2 = await harness(plannedDoc(), { screen: verdict(true, 'place') });
    const r2 = await upload(h2, posedQuery(plannedDoc()).q);
    expect(r2.status).toBe(422);
    const other = (await r2.json()).error;
    expect(other.message).toBe(POSE_PHOTO_OTHER);
    // Its own code: the studio never reads another 422 (a picture too small) as "That's a photo".
    expect(other.code).toBe('PHOTO_NOT_FIGURINE');
    __resetSessionsForTests();
    const h3 = await harness(plannedDoc(), { screen: verdict(undefined) });
    const r3 = await upload(h3, posedQuery(plannedDoc()).q);
    expect(r3.status).toBe(503);
    expect((await r3.json()).error.message).toBe(POSE_UNCHECKED);
    expect(refFiles(h3)).toEqual([]);
  });

  it('403 without COMIC_DRAW_GUIDES; 409 for someone not in the panel', async () => {
    const doc = plannedDoc();
    const h = await harness(doc, { drawGuides: false, screen: DRAWING });
    const res = await upload(h, posedQuery(doc).q);
    expect(res.status).toBe(403);
    expect((await res.json()).error.message).toMatch(/Pose the figure instead/);
    __resetSessionsForTests();
    const h2 = await harness(plannedDoc(), { screen: DRAWING });
    const r2 = await upload(h2, `to=page:${doc.pages[0].id}&pose=${doc.pages[0].panels[0].id}&cast=c_nobody`);
    expect(r2.status).toBe(409);
    expect(refFiles(h2)).toEqual([]);
  });
});

describe('sanitizeDirection and the pose guide', () => {
  const ctx = { rating: 'PG', safe: false } as unknown as Parameters<typeof sanitizeDirection>[2];
  const cast = [{ id: 'c_maya' }] as ComicDoc['cast'];
  const page = { guides: [{ path: 'u/1/p/2/ref/pose.webp', source: 'upload', at: 1, guide: 'pose', panelId: 'p1', castId: 'c_maya', photo: false }] } as never;
  it('keeps a well-formed figure and this page’s pose guide; drops out-of-range joints, foreign paths and person photos', () => {
    const fig = packFigure(presetFigure('wave'));
    expect(sanitizeDirection({ cast: { c_maya: { poseGuide: fig } } }, { cast }, ctx)?.cast?.c_maya.poseGuide).toEqual(fig);
    expect(sanitizeDirection({ cast: { c_maya: { pose: 'waving', poseGuide: { ...fig, j: fig.j!.map((n, i) => (i === 3 ? 1200 : n)) } } } }, { cast }, ctx)?.cast?.c_maya).toEqual({ pose: 'waving' });
    expect(sanitizeDirection({ cast: { c_maya: { poseGuide: { v: 1, guide: 'u/1/p/2/ref/pose.webp' } } } }, { cast }, ctx, page)?.cast?.c_maya.poseGuide).toEqual({ v: 1, guide: 'u/1/p/2/ref/pose.webp' });
    expect(sanitizeDirection({ cast: { c_maya: { pose: 'x', poseGuide: { v: 1, guide: 'u/9/p/9/ref/else.webp' } } } }, { cast }, ctx, page)?.cast?.c_maya).toEqual({ pose: 'x' });
    const photo = { guides: [{ path: 'u/1/p/2/ref/pose.webp', source: 'upload', at: 1, guide: 'pose', panelId: 'p1', castId: 'c_maya', photo: true, subject: 'person' }] } as never;
    expect(sanitizeDirection({ cast: { c_maya: { pose: 'x', poseGuide: { v: 1, guide: 'u/1/p/2/ref/pose.webp' } } } }, { cast }, ctx, photo)?.cast?.c_maya).toEqual({ pose: 'x' });
  });
});
