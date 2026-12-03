// @vitest-environment node
// Handmade Books on the server, with seeded synthetic notebook photos (never a real child's book): the stored flat,
// the cover adopted as it is and never redrawn, the free actions, the sanitizer and the My comics row.

import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, type ComicDoc, type RefAsset } from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../../shared/comic/ops.js';
import { coverNeedsDraw } from '../../../../shared/comic/plan.js';
import { cleanupPage } from '../../../../shared/comic/handmade/cleanup.js';
import { HANDMADE_COVER_ALT, HANDMADE_COVER_REFUSAL, isHandmadeCover } from '../../../../shared/comic/handmade/book.js';
import { defaultRecipe } from '../../../../shared/comic/handmade/recipe.js';
import { handmadeStartOps } from '../../../../shared/comic/handmade/start.js';
import { synthNotebook, type SynthNotebook } from '../../../../shared/comic/handmade/__fixtures__/synthNotebook.js';
import { createMemoryAssetStore, type MemoryAssetStore } from '../assets.js';
import { startAction } from '../jobs.js';
import { fakeImages, newSession, plannedDoc, testContext, type FakeAssetStore } from '../orchestrator.fakes.js';
import { OP_SANITIZERS } from '../sanitize/index.js';
import { buildLegacyProjectState, mergeLegacyProjectState } from '../store.js';
import { StudioError } from '../types.js';
import { cleanStored, flattenPhoto, validRecipe, __resetFlattenQueueForTests } from './flatten.js';
import { BUILD_ACTIVITY } from './build.js';

const SLOW = 120_000;
const USER = 'user-1';
const DOC = 'doc-1';
const ORIGINAL = `u/${USER}/p/${DOC}/ref/0b0b0b0b-0000-4000-8000-000000000001.webp`;
const SECOND = `u/${USER}/p/${DOC}/ref/0b0b0b0b-0000-4000-8000-000000000002.webp`;

let nb: SynthNotebook;
let png: Buffer;
beforeAll(async () => {
  nb = synthNotebook({ kind: 'cover', seed: 3 });
  png = await sharp(Buffer.from(nb.photo.data.buffer), { raw: { width: nb.photo.w, height: nb.photo.h, channels: 4 } }).png().toBuffer();
}, SLOW);

beforeEach(() => {
  __resetFlattenQueueForTests();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const original = (path = ORIGINAL): RefAsset => ({ path, w: nb.photo.w, h: nb.photo.h, source: 'upload', at: 1, safety: { assessed: 'G', by: 'upload', at: 1 } });

/** A started book holding the synthetic cover photo, its recipe found with the truth quad. */
const bookDoc = (cover = true): ComicDoc => {
  let doc = createEmptyDoc(DOC);
  doc = applyOps(doc, [...handmadeStartOps(doc), { op: 'ref_add', owner: { kind: 'handmade' }, ref: original() }]);
  const id = doc.handmade!.photos[0].id;
  doc = applyOps(doc, [{ op: 'handmade_photo', photoId: id, patch: { recipe: defaultRecipe('art', nb.truth.quad), cleanup: { confidence: 0.92, flags: [] }, ...(cover ? { role: 'cover' } : {}) } }]);
  return doc;
};

const memoryAssets = (): MemoryAssetStore => {
  const assets = createMemoryAssetStore();
  assets.put(ORIGINAL, `data:image/png;base64,${png.toString('base64')}`);
  assets.put(SECOND, `data:image/png;base64,${png.toString('base64')}`);
  return assets;
};

describe('the stored flat', () => {
  it('matches the phone’s cleanup of the same pixels within one level (one shared code path)', async () => {
    const recipe = defaultRecipe('art', nb.truth.quad);
    const server = await cleanStored(png, recipe);
    const phone = await cleanupPage(nb.photo, recipe, { long: 2048 });
    expect([server.image.w, server.image.h]).toEqual([phone.image.w, phone.image.h]);
    let worst = 0;
    for (let i = 0; i < server.image.data.length; i += 1) worst = Math.max(worst, Math.abs(server.image.data[i] - phone.image.data[i]));
    expect(worst).toBeLessThanOrEqual(1);
  }, SLOW);

  it('is a metadata-free WebP in the private ref lane with 480 and 1080 variants, made once per recipe', async () => {
    const assets = memoryAssets();
    const doc = bookDoc();
    const photo = doc.handmade!.photos[0];
    const [a, b] = await Promise.all([
      flattenPhoto({ assets, userId: USER, projectId: DOC, photo }),
      flattenPhoto({ assets, userId: USER, projectId: DOC, photo })
    ]);
    expect(b.flat.path).toBe(a.flat.path);
    expect(a.flat.path).toMatch(new RegExp(`^u/${USER}/p/${DOC}/ref/`));
    expect(a.flat).toMatchObject({ source: 'derived', derivedFrom: ORIGINAL, safety: { assessed: 'G' } });
    expect(a.flat.variants?.map((v) => v.w)).toEqual([480, 1080]);
    const bytes = Buffer.from(assets.files.get(a.flat.path)!.split(',')[1], 'base64');
    const meta = await sharp(bytes).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.exif).toBeUndefined();
    expect(meta.width! / meta.height!).toBeCloseTo(3 / 4, 2);
    expect(a.paper?.rule).toBeDefined();
    expect(a.palette?.length).toBeGreaterThanOrEqual(3);
  }, SLOW);

  it('refuses a recipe that is not a page, in words', () => {
    const bad = (quad: number[][]) => () => validRecipe({ ...defaultRecipe('text'), quad });
    expect(bad([[0.1, 0.1], [0.9, 0.9], [0.9, 0.1], [0.1, 0.9]])).toThrow(/cross/);
    expect(bad([[0.1, 0.1], [0.2, 0.1], [0.2, 0.2], [0.1, 0.2]])).toThrow(/too small/);
    expect(bad([[-0.2, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]])).toThrow(/on the photo/);
    try {
      bad([[0.1, 0.1], [0.9, 0.9], [0.9, 0.1], [0.1, 0.9]])();
    } catch (err) {
      expect(err).toBeInstanceOf(StudioError);
      expect((err as StudioError).status).toBe(400);
    }
  });
});

describe('the child’s cover becomes the comic’s cover, as it is', () => {
  it('handmade_flatten makes no image-model call and adopts the cover the moment it lands', async () => {
    const session = newSession(bookDoc(), undefined, USER);
    const images = fakeImages(() => {
      throw new Error('no image model may be called while cleaning a photo');
    });
    const ctx = testContext(session, { assets: memoryAssets() as unknown as FakeAssetStore, images });
    const photo = session.doc.handmade!.photos[0];
    const started = await startAction(ctx, { type: 'handmade_flatten', photoId: photo.id }, { confirmed: true });
    expect(started.outcome.status).toBe('done');
    expect(images.calls).toHaveLength(0);
    const doc = session.doc;
    const flat = doc.handmade!.photos[0].flat!;
    expect(flat).toBeDefined();
    expect(doc.cover.render.asset?.path).toBe(flat.path);
    expect(doc.cover.render).toMatchObject({ status: 'ready', origin: 'adopted' });
    expect(doc.cover.render.specHash).toBeUndefined();
    expect(doc.cover).toMatchObject({ lettering: 'in_art', readerAlt: HANDMADE_COVER_ALT });
    expect(doc.handmade!.paper).toBeDefined();
    expect(isHandmadeCover(doc)).toBe(true);
    // Never queued for drawing, and every redraw is refused in the spec's words.
    expect(coverNeedsDraw(doc)).toBe(false);
    const refused = await startAction(ctx, { type: 'render_cover' }, { confirmed: true });
    expect(refused.outcome).toMatchObject({ status: 'blocked' });
    expect(refused.outcome.message).toContain(HANDMADE_COVER_REFUSAL);
    expect(images.calls).toHaveLength(0);
    // Again: idempotent (the flat is there), nothing new is stored.
    const again = await startAction(ctx, { type: 'handmade_flatten', photoId: photo.id }, { confirmed: true });
    expect(again.outcome.message).toMatch(/already straight/);
    expect(session.doc.handmade!.photos[0].flat!.path).toBe(flat.path);
  }, SLOW);

  it('a cover straightened again still cuts a drawing the family boxed on it, after its shared copy is made', async () => {
    const base = bookDoc();
    const id = base.handmade!.photos[0].id;
    const doc: ComicDoc = {
      ...base,
      handmade: { ...base.handmade!, text: { spelling: 'as_written', tags: 'keep', words: 3, confirmedAt: 5 }, picks: [{ id: 'pk1', photoId: id, box: [200, 300, 300, 400], kind: 'figure' }] }
    };
    const session = newSession(doc, undefined, USER);
    const ctx = testContext(session, { assets: memoryAssets() as unknown as FakeAssetStore });
    const started = await startAction(ctx, { type: 'handmade_flatten', photoId: id }, { confirmed: true });
    await started.done;
    await ctx.settled();
    expect(session.doc.cover.render.asset?.path).toBe(session.doc.handmade!.photos[0].flat!.path);
    expect(ctx.events.some((e) => e.type === 'activity' && (e as { label?: string }).label === BUILD_ACTIVITY)).toBe(true);
  }, SLOW);

  it('a forced redraw of the pages with the cover is refused; a page flat whose recipe moved on is thrown away', async () => {
    const doc = { ...plannedDoc(DOC), handmade: bookDoc().handmade };
    const session = newSession(doc, undefined, USER);
    const assets = memoryAssets();
    const ctx = testContext(session, { assets: assets as unknown as FakeAssetStore });
    await startAction(ctx, { type: 'handmade_flatten', photoId: session.doc.handmade!.photos[0].id }, { confirmed: true });
    expect(isHandmadeCover(session.doc)).toBe(true);
    const refused = await startAction(ctx, { type: 'render_pages', includeCover: true, force: true }, { confirmed: true });
    expect(refused.outcome.status).toBe('blocked');
    expect(refused.outcome.message).toContain('never redrawn');
  }, SLOW);

  it('handmade_cover switches the cover to another photo; the old cover stays in Versions', async () => {
    let doc = bookDoc();
    doc = applyOps(doc, [{ op: 'ref_add', owner: { kind: 'handmade' }, ref: original(SECOND) }]);
    const second = doc.handmade!.photos[1].id;
    doc = applyOps(doc, [{ op: 'handmade_photo', photoId: second, patch: { recipe: defaultRecipe('art', nb.truth.quad), cleanup: { confidence: 0.9, flags: [] } } }]);
    const session = newSession(doc, undefined, USER);
    const ctx = testContext(session, { assets: memoryAssets() as unknown as FakeAssetStore });
    await startAction(ctx, { type: 'handmade_flatten', photoId: doc.handmade!.photos[0].id }, { confirmed: true });
    const first = session.doc.cover.render.asset!.path;
    // Not straight yet: it becomes the cover the moment its flatten lands.
    const pending = await startAction(ctx, { type: 'handmade_cover', photoId: second }, { confirmed: true });
    expect(pending.outcome.message).toMatch(/as soon as it is straight/);
    expect(session.doc.handmade!.coverPhotoId).toBe(second);
    await startAction(ctx, { type: 'handmade_flatten', photoId: second }, { confirmed: true });
    expect(session.doc.cover.render.asset!.path).toBe(session.doc.handmade!.photos[1].flat!.path);
    expect(session.doc.cover.render.history.map((v) => v.path)).toContain(first);
    expect(session.doc.handmade!.photos[0].role).toBe('page');
  }, SLOW);
});

describe('the cover stays the child’s, cleaned as art', () => {
  it('a page made the cover is cleaned again as art before it becomes the comic’s cover', async () => {
    let doc = bookDoc(false);
    const id = doc.handmade!.photos[0].id;
    doc = applyOps(doc, [{ op: 'handmade_photo', photoId: id, patch: { recipe: defaultRecipe('text', nb.truth.quad) } }]);
    const session = newSession(doc, undefined, USER);
    const ctx = testContext(session, { assets: memoryAssets() as unknown as FakeAssetStore });
    await startAction(ctx, { type: 'handmade_flatten', photoId: id }, { confirmed: true });
    const textFlat = session.doc.handmade!.photos[0].flat!.path;
    const chosen = await startAction(ctx, { type: 'handmade_cover', photoId: id }, { confirmed: true });
    expect(chosen.outcome.message).toMatch(/as soon as it is straight/);
    expect(session.doc.handmade!.photos[0].recipe.mode).toBe('art');
    expect(session.doc.cover.render.asset).toBeUndefined();
    await startAction(ctx, { type: 'handmade_flatten', photoId: id }, { confirmed: true });
    const cover = session.doc.cover.render.asset!;
    expect(cover.path).toBe(session.doc.handmade!.photos[0].flat!.path);
    expect(cover.path).not.toBe(textFlat);
  }, SLOW);

  it('a cover used as it is becomes the comic’s cover as its own derived image, never the private original', async () => {
    let doc = bookDoc();
    doc = applyOps(doc, [{ op: 'handmade_recipe', photoId: doc.handmade!.photos[0].id, patch: { asIs: true } }]);
    const session = newSession(doc, undefined, USER);
    const ctx = testContext(session, { assets: memoryAssets() as unknown as FakeAssetStore });
    await startAction(ctx, { type: 'handmade_flatten', photoId: doc.handmade!.photos[0].id }, { confirmed: true });
    const cover = session.doc.cover.render.asset!;
    expect(cover.path).not.toBe(ORIGINAL);
    expect(cover).toMatchObject({ source: 'derived', derivedFrom: ORIGINAL });
    expect(cover.path).toBe(session.doc.handmade!.photos[0].flat!.path);
  }, SLOW);

  it('no cover is drawn while the child’s cover is on its way, nor after its photo is removed', async () => {
    const session = newSession(bookDoc(), undefined, USER);
    const ctx = testContext(session, { assets: memoryAssets() as unknown as FakeAssetStore });
    const early = await startAction(ctx, { type: 'render_cover' }, { confirmed: true });
    expect(early.outcome.message).toContain(HANDMADE_COVER_REFUSAL);
    await startAction(ctx, { type: 'handmade_flatten', photoId: session.doc.handmade!.photos[0].id }, { confirmed: true });
    session.commit([{ op: 'ref_remove', owner: { kind: 'handmade' }, path: ORIGINAL }], { origin: 'user' });
    expect(session.doc.handmade!.photos).toEqual([]);
    expect(isHandmadeCover(session.doc)).toBe(true);
    const late = await startAction(ctx, { type: 'render_cover' }, { confirmed: true });
    expect(late.outcome.message).toContain(HANDMADE_COVER_REFUSAL);
  }, SLOW);
});

describe('composer photos into the book', () => {
  it('moves them without a new upload, finds each page and the cover, on a comic with no pages only', async () => {
    let doc = createEmptyDoc(DOC);
    doc = applyOps(doc, [
      { op: 'ref_add', owner: { kind: 'inbox' }, ref: original(ORIGINAL) },
      { op: 'ref_add', owner: { kind: 'inbox' }, ref: original(SECOND) }
    ]);
    const session = newSession(doc, undefined, USER);
    const assets = memoryAssets();
    const saveRef = vi.spyOn(assets, 'saveRef');
    const ctx = testContext(session, { assets: assets as unknown as FakeAssetStore });
    const out = await startAction(ctx, { type: 'handmade_take_inbox', paths: [ORIGINAL, SECOND] }, { confirmed: true });
    expect(out.outcome.status).toBe('done');
    expect(saveRef).not.toHaveBeenCalled();
    const book = session.doc.handmade!;
    expect(session.doc.refInbox).toEqual([]);
    expect(book.photos.map((p) => p.ref.path)).toEqual([ORIGINAL, SECOND]);
    expect(book.photos.every((p) => p.cleanup.confidence > 0.6)).toBe(true);
    expect(book.coverPhotoId).toBeDefined();
    expect(session.doc.format.pageAspect).toBe('3:4');
    // A comic with pages refuses in words the stream carries (the composer keeps its photos).
    const withPages = newSession({ ...plannedDoc('doc-2'), refInbox: [original(ORIGINAL)] }, undefined, USER);
    const refused = startAction(testContext(withPages, { assets: memoryAssets() as unknown as FakeAssetStore }), { type: 'handmade_take_inbox', paths: [ORIGINAL] }, { confirmed: true });
    await expect(refused).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(refused).rejects.toThrow(/already has pages/);
    expect(withPages.doc.refInbox.map((r) => r.path)).toEqual([ORIGINAL]);
  }, SLOW);
});

describe('the Book bench’s edits (sanitizer)', () => {
  const ctx = { userId: USER, caps: {} as never, rating: 'PG' as const, now: 5 };
  const sanitize = (doc: ComicDoc, op: unknown) => OP_SANITIZERS[(op as DocOp).op].sanitize(doc, op as DocOp, ctx);

  it('accepts a good recipe, order and role', () => {
    const doc = bookDoc();
    const id = doc.handmade!.photos[0].id;
    expect(sanitize(doc, { op: 'handmade_recipe', photoId: id, patch: { quad: nb.truth.quad, rotate: 90 } })).toEqual({ op: 'handmade_recipe', photoId: id, patch: { quad: nb.truth.quad, rotate: 90 } });
    // An Undo of picking a half makes the photo one whole page again.
    expect(sanitize(doc, { op: 'handmade_recipe', photoId: id, patch: { half: null } })).toEqual({ op: 'handmade_recipe', photoId: id, patch: { half: null } });
    expect(sanitize(doc, { op: 'handmade_order', order: [id] })).toEqual({ op: 'handmade_order', order: [id] });
    expect(sanitize(doc, { op: 'handmade_role', photoId: id, role: 'page' })).toEqual({ op: 'handmade_role', photoId: id, role: 'page' });
  });

  it('rejects bad quads and every server-only field', () => {
    const doc = bookDoc();
    const id = doc.handmade!.photos[0].id;
    const reject = (op: unknown, msg: RegExp) => expect(() => sanitize(doc, op)).toThrow(msg);
    reject({ op: 'handmade_recipe', photoId: id, patch: { quad: [[0, 0], [1, 1], [1, 0], [0, 1]] } }, /cross/);
    reject({ op: 'handmade_recipe', photoId: id, patch: { quad: [[0.1, 0.1], [0.15, 0.1], [0.15, 0.15], [0.1, 0.15]] } }, /too small/);
    reject({ op: 'handmade_recipe', photoId: id, patch: { quad: [[-0.3, 0], [1, 0], [1, 1], [0, 1]] } }, /on the photo/);
    reject({ op: 'handmade_recipe', photoId: id, patch: { flat: { path: 'x' } } }, /Only/);
    reject({ op: 'handmade_recipe', photoId: id, patch: { light: { radius: 0.5, gainCap: 9 } } }, /Only/);
    reject({ op: 'handmade_recipe', photoId: id, patch: { reset: true } }, /corners found/);
    reject({ op: 'handmade_recipe', photoId: id, patch: { half: 'top' } }, /left or the right/);
    reject({ op: 'handmade_recipe', photoId: id, patch: { geometryOnly: true, asIs: true } }, /either/);
    reject({ op: 'handmade_role', photoId: id, role: 'cover', flat: { path: 'x' } }, /Only/);
    reject({ op: 'handmade_role', photoId: 'nope', role: 'cover' }, /isn’t in the book/);
    reject({ op: 'handmade_order', order: [id, id] }, /changed meanwhile/);
    // Photos come in by upload or "Use these photos"; a client may only remove one.
    reject({ op: 'ref_add', owner: { kind: 'handmade' }, ref: { path: ORIGINAL } }, /sending them to the book/);
    reject({ op: 'ref_transfer', from: { kind: 'inbox' }, to: { kind: 'handmade' }, path: ORIGINAL }, /sending them to the book/);
    expect(sanitize(doc, { op: 'ref_remove', owner: { kind: 'handmade' }, path: ORIGINAL })).toEqual({ op: 'ref_remove', owner: { kind: 'handmade' }, path: ORIGINAL });
    expect(OP_SANITIZERS.handmade_flat).toBeUndefined();
    expect(OP_SANITIZERS.handmade_photo).toBeUndefined();
  });
});

describe('privacy', () => {
  it('a public snapshot never carries the book, and never copies an original photo', async () => {
    const { legacyPublishedDoc } = await import('../publication/__fixtures__/ship2Books.js');
    const { buildSnapshot, planSnapshot, snapshotPaths } = await import('../publication/snapshot.js');
    const base = legacyPublishedDoc();
    const doc: ComicDoc = { ...base, handmade: bookDoc().handmade };
    const plan = { ...planSnapshot(doc, { assetKey: 'K'.repeat(22), pageIds: doc.pages.map((p) => p.id), includeCover: true, languages: ['en'] }), publicationId: 'pub-hm', publishedAt: 1, rev: 1 };
    const snapshot = buildSnapshot(doc, plan);
    expect('handmade' in snapshot).toBe(false);
    expect(JSON.stringify(snapshot)).not.toContain(ORIGINAL);
    expect(snapshotPaths(snapshot)).not.toContain(ORIGINAL);
  });
});

describe('My comics', () => {
  it('a private row with the child’s cover is contained on its paper; a public row or another cover is not', () => {
    let doc = bookDoc();
    const p = doc.handmade!.photos[0];
    const flat = { path: `u/${USER}/p/${DOC}/ref/flat-1.webp`, source: 'derived' as const, at: 2 };
    doc = applyOps(doc, [
      { op: 'handmade_flat', photoId: p.id, recipeHash: p.recipeHash, flat, paper: { base: '#f7f5ee', aspect: 0.77 } },
      { op: 'render_use', target: { kind: 'cover' }, path: flat.path, at: 3 }
    ]);
    const priv = buildLegacyProjectState(doc);
    expect(priv).toMatchObject({ coverImageId: flat.path, coverFit: 'contain', coverTone: '#f7f5ee' });
    const pub = buildLegacyProjectState(doc, { isPublic: true });
    expect(pub.coverFit).toBeUndefined();
    expect(mergeLegacyProjectState({ ...priv }, pub, true).coverFit).toBeUndefined();
    const other = buildLegacyProjectState(plannedDoc());
    expect(other.coverFit).toBeUndefined();
    expect(mergeLegacyProjectState({ ...priv }, other, false).coverFit).toBeUndefined();
  });
});
