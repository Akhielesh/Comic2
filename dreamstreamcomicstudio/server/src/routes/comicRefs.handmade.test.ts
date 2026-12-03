// @vitest-environment node
//
// Handmade Books through the existing refs upload route: POST /projects/:id/refs?to=handmade. The first photo starts
// the book on a comic with no pages; the photo keeps a 3072 px long edge; the phone's recipe is validated again; the
// content screen still runs before anything is stored; 24 photos per book. Synthetic images only.
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, type ComicDoc, type RefAsset } from '../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../shared/comic/ops.js';
import { defaultRecipe } from '../../../shared/comic/handmade/recipe.js';
import { handmadeStartOps } from '../../../shared/comic/handmade/start.js';
import type { Quad } from '../../../shared/comic/handmade/types.js';
import { KEYS, fakeAssetStore, fakeBilling, fakeDocStore, fakeImages, plannedDoc, scriptedLlm, type FakeAssetStore, type FakeDocStore } from '../comic/orchestrator.fakes.js';
import { __resetSessionsForTests } from '../comic/session.js';
import { __resetRefUploadsForTests, createComicRefsRouter } from './comicRefs.js';

type Screen = NonNullable<Parameters<typeof createComicRefsRouter>[0]>['screen'];

const QUAD: Quad = [
  [0.12, 0.08],
  [0.88, 0.1],
  [0.9, 0.92],
  [0.1, 0.9]
];

let png: Buffer;
beforeAll(async () => {
  png = await sharp({ create: { width: 480, height: 640, channels: 3, background: { r: 246, g: 244, b: 236 } } }).png().toBuffer();
});

interface Harness {
  base: string;
  store: FakeDocStore;
  assets: FakeAssetStore;
  encode: ReturnType<typeof vi.spyOn>;
  doc(): ComicDoc;
  close(): Promise<void>;
}
const servers: Harness[] = [];

async function harness(doc: ComicDoc, screen?: Screen): Promise<Harness> {
  const store = fakeDocStore();
  store.docs.set(doc.id, { userId: 'user-1', doc });
  const assets = fakeAssetStore();
  const encode = vi.spyOn(assets, 'encodeUploadBuffer');
  const app = express();
  app.use((req, _res, next) => {
    (req as unknown as { user: { id: string } }).user = { id: 'user-1' };
    next();
  });
  app.use(
    '/api/comic',
    createComicRefsRouter({
      store,
      screen: (screen ||
        (async () => ({ decision: 'allow' as const, verdict: { assessed: 'G' as const, by: 'upload' as const, at: 1 }, describe: { subject: 'artwork' as const, caption: 'a drawing on lined paper', multipleSubjects: false } }))) as unknown as Screen,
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
    encode,
    doc: () => store.docs.get(doc.id)!.doc,
    close: () => new Promise<void>((resolve) => server.close(() => resolve()))
  };
  servers.push(h);
  return h;
}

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

const upload = (h: Harness, projectId: string, query: string) =>
  fetch(`${h.base}/api/comic/projects/${projectId}/refs?${query}`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: png });

const recipeQuery = (extra = '') => `to=handmade&recipe=${encodeURIComponent(JSON.stringify(defaultRecipe('text', QUAD)))}&conf=0.84&flags=cut_edge,finger_on_art,bogus&rank=2${extra}`;

describe('POST /projects/:id/refs?to=handmade', () => {
  it('starts the book on a blank comic and adds the photo with what the phone found, at 3072 px', async () => {
    const h = await harness(createEmptyDoc('proj-hm'));
    const res = await upload(h, 'proj-hm', recipeQuery());
    expect(res.status).toBe(201);
    const body = (await res.json()) as { ref: RefAsset; ops: DocOp[]; photoId: string };
    expect(body.ops.map((o) => o.op)).toEqual(['handmade_status', 'format', 'brief', 'ref_add', 'handmade_photo']);
    expect(h.encode).toHaveBeenCalledWith(expect.any(Buffer), 'image/png', { maxEdge: 3072 });
    const doc = h.doc();
    expect(doc.format).toMatchObject({ pageAspect: '3:4', lettering: 'overlay' });
    expect(doc.brief.audience).toBe('kids');
    const photo = doc.handmade!.photos[0];
    expect(photo.id).toBe(body.photoId);
    expect(photo.ref.path).toBe(body.ref.path);
    expect(photo.ref.path).toMatch(/^u\/user-1\/p\/proj-hm\/ref\//);
    expect(photo.recipe.quad).toEqual(QUAD);
    expect(photo.captureRank).toBe(2);
    // The phone's word is taken for corners and cut edges only; "finger on the art" is the server's own finding.
    expect(photo.cleanup).toEqual({ confidence: 0.84, flags: ['cut_edge'] });
    expect(photo.ref.label).toBeUndefined();
    expect(doc.handmade!.order).toEqual([{ photoId: photo.id }]);
  });

  it('a second photo joins the book without starting it again', async () => {
    let doc = createEmptyDoc('proj-hm');
    doc = applyOps(doc, handmadeStartOps(doc));
    const h = await harness(doc);
    await upload(h, 'proj-hm', recipeQuery());
    const res = await upload(h, 'proj-hm', `${recipeQuery()}&hash=0123456789abcdef`);
    const body = (await res.json()) as { ops: DocOp[] };
    expect(body.ops.map((o) => o.op)).toEqual(['ref_add', 'handmade_photo']);
    expect(h.doc().handmade!.photos).toHaveLength(2);
    // The same file again (same hash): nothing stored, the tile says so.
    const dup = await upload(h, 'proj-hm', `${recipeQuery()}&hash=0123456789abcdef`);
    expect(dup.status).toBe(200);
    expect(((await dup.json()) as { duplicateOf?: string }).duplicateOf).toBeDefined();
  });

  it('refuses a comic that already has pages, and a recipe that is not a page, before storing anything', async () => {
    const h = await harness(plannedDoc('proj-pages'));
    const saveRef = vi.spyOn(h.assets, 'saveRef');
    const res = await upload(h, 'proj-pages', recipeQuery());
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { message: string } }).error.message).toMatch(/already has pages/);
    const h2 = await harness(createEmptyDoc('proj-hm2'));
    const crossed = { ...defaultRecipe('text'), quad: [QUAD[0], QUAD[2], QUAD[1], QUAD[3]] };
    const bad = await upload(h2, 'proj-hm2', `to=handmade&recipe=${encodeURIComponent(JSON.stringify(crossed))}`);
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { message: string } }).error.message).toMatch(/cross/);
    expect(saveRef).not.toHaveBeenCalled();
    expect(h2.doc().handmade).toBeUndefined();
  });

  it('the content screen still runs before storage', async () => {
    const h = await harness(createEmptyDoc('proj-hm3'), (async () => ({ decision: 'block' as const })) as unknown as Screen);
    const saveRef = vi.spyOn(h.assets, 'saveRef');
    const res = await upload(h, 'proj-hm3', recipeQuery());
    expect(res.status).toBe(422);
    expect(saveRef).not.toHaveBeenCalled();
    expect(h.doc().handmade).toBeUndefined();
  });

  it('the two pages of one photo are never taken for a page added twice; a real second photo of a page is', async () => {
    const h = await harness(createEmptyDoc('proj-spread'));
    const half = (side: 'left' | 'right') => `to=handmade&recipe=${encodeURIComponent(JSON.stringify({ ...defaultRecipe('text', QUAD), half: side }))}`;
    const left = await upload(h, 'proj-spread', `${half('left')}&hash=00112233445566aa`);
    const right = await upload(h, 'proj-spread', half('right'));
    expect(left.status).toBe(201);
    expect(right.status).toBe(201);
    expect(((await left.json()) as { notice?: unknown }).notice).toBeUndefined();
    expect(((await right.json()) as { notice?: unknown }).notice).toBeUndefined();
    expect(h.doc().handmade!.photos.map((p) => p.recipe.half)).toEqual(['left', 'right']);
    // The same spread photographed again: its left page is the left page already in the book.
    const again = await upload(h, 'proj-spread', half('left'));
    expect(((await again.json()) as { notice?: { kind: string } }).notice?.kind).toBe('near_duplicate');
  });

  it('a retake takes the old photo’s place in the story and its role, even in a full book', async () => {
    let doc = createEmptyDoc('proj-retake');
    doc = applyOps(doc, [
      ...handmadeStartOps(doc),
      ...Array.from({ length: 24 }, (_, i): DocOp => ({ op: 'ref_add', owner: { kind: 'handmade' }, ref: { path: `u/user-1/p/proj-retake/ref/p${i}.webp`, source: 'upload', at: i } }))
    ]);
    const ids = doc.handmade!.photos.map((p) => p.id);
    // Uploaded last page first, then put back in story order: upload order and story order differ.
    doc = applyOps(doc, [{ op: 'handmade_order', order: [...ids].reverse() }, { op: 'handmade_role', photoId: ids[20], role: 'cover' }]);
    const h = await harness(doc);
    const res = await upload(h, 'proj-retake', `${recipeQuery()}&replaces=${ids[20]}`);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { photoId: string; ops: DocOp[]; notice?: unknown };
    expect(body.notice).toBeUndefined();
    const book = h.doc().handmade!;
    expect(book.photos).toHaveLength(24);
    expect(book.photos.some((p) => p.id === ids[20])).toBe(false);
    const story = book.order.map((it) => ('photoId' in it ? it.photoId : ''));
    expect(story).toEqual([...ids].reverse().map((id) => (id === ids[20] ? body.photoId : id)));
    expect(book.coverPhotoId).toBe(body.photoId);
    expect(book.photos.find((p) => p.id === body.photoId)!.recipe.mode).toBe('art');
    // A new photo in the same full book is still refused.
    const more = await upload(h, 'proj-retake', recipeQuery());
    expect(more.status).toBe(409);
  });

  it('holds 24 photos, then says so', async () => {
    let doc = createEmptyDoc('proj-full');
    doc = applyOps(doc, [
      ...handmadeStartOps(doc),
      ...Array.from({ length: 24 }, (_, i): DocOp => ({ op: 'ref_add', owner: { kind: 'handmade' }, ref: { path: `u/user-1/p/proj-full/ref/p${i}.webp`, source: 'upload', at: i } }))
    ]);
    const h = await harness(doc);
    const res = await upload(h, 'proj-full', recipeQuery());
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { message: string } }).error.message).toBe("That's 24 photos, the most one book can hold.");
  });
});
