// @vitest-environment node
// The handmade book in the doc: normalization, the photo ops (on both sides of the wire), undo, asset traversal and
// the start ops. Synthetic paths only.

import { describe, expect, it } from 'vitest';
import { collectAssetPaths, createEmptyDoc, displayAssetPaths, mapAssetRefs, normalizeDoc, type ComicDoc, type RefAsset } from '../doc';
import { applyOp, applyOps, CLIENT_PATCHABLE_OPS, KNOWN_DOC_OPS, SERVER_ONLY_OPS, type DocOp } from '../ops';
import { capFor, parseRefOwnerKey, refOwnerKey, refsOf, totalRefs, REF_LIMITS } from '../refs';
import { effectiveRating } from '../safety';
import { inverseOps, isUndoable } from '../undo';
import { TOP_LEVEL_SECTIONS } from '../history/sections';
import { currentFlat, emptyBook, HANDMADE_COVER_REFUSAL, handmadeCoverLocked, isHandmadeCover, normalizeHandmade, orderedPhotos, photoIdOf, shownAssetOf } from './book';
import { defaultRecipe, recipeHashOf } from './recipe';
import { handmadeStartOps, handmadeStartProblem } from './start';
import type { Quad } from './types';

const ref = (n: number): RefAsset => ({ path: `u/user-1/p/doc-1/ref/aaaaaaaa-0000-4000-8000-00000000000${n}.webp`, w: 3000, h: 4000, source: 'upload', at: n });
const started = (): ComicDoc => applyOps(createEmptyDoc('doc-1'), handmadeStartOps(createEmptyDoc('doc-1')));
const withPhotos = (n: number): ComicDoc => applyOps(started(), Array.from({ length: n }, (_, i) => ({ op: 'ref_add', owner: { kind: 'handmade' }, ref: ref(i + 1) }) as DocOp));
const QUAD: Quad = [
  [0.1, 0.1],
  [0.9, 0.12],
  [0.88, 0.9],
  [0.12, 0.88]
];

describe('starting a handmade book', () => {
  it('makes a private, 3:4, overlay-lettered kids comic that collects photos', () => {
    const doc = started();
    expect(doc.handmade).toEqual(emptyBook());
    expect(doc.format.pageAspect).toBe('3:4');
    expect(doc.format.lettering).toBe('overlay');
    expect(doc.brief.audience).toBe('kids');
    expect(effectiveRating(doc).rating).toBe('PG');
    expect(doc.publication).toBeUndefined();
    expect(handmadeStartOps(doc)).toEqual([]);
  });

  it('refuses a comic that already has pages', () => {
    const doc = { ...createEmptyDoc('d'), pages: [{} as never] };
    expect(handmadeStartProblem(doc)).toMatch(/already has pages/);
    expect(handmadeStartProblem(started())).toBeNull();
  });
});

describe('photos as the handmade ref owner', () => {
  it('round-trips the owner key and counts toward the project cap', () => {
    expect(refOwnerKey({ kind: 'handmade' })).toBe('handmade');
    expect(parseRefOwnerKey('handmade')).toEqual({ kind: 'handmade' });
    expect(capFor({ kind: 'handmade' })).toBe(24);
    expect(REF_LIMITS.handmade).toBe(24);
    const doc = withPhotos(3);
    expect(refsOf(doc, { kind: 'handmade' })).toHaveLength(3);
    expect(totalRefs(doc)).toBe(3);
    expect(refsOf(createEmptyDoc('x'), { kind: 'handmade' })).toBeUndefined();
  });

  it('a stored original becomes a page photo named after its file, in story order', () => {
    const doc = withPhotos(2);
    const [a, b] = doc.handmade!.photos;
    expect(a.id).toBe(photoIdOf(ref(1).path));
    expect(a.id).toBe('aaaaaaaa-0000-4000-8000-000000000001');
    expect(a.role).toBe('page');
    expect(a.recipeHash).toBe(recipeHashOf(a.recipe));
    expect(doc.handmade!.order).toEqual([{ photoId: a.id }, { photoId: b.id }]);
  });

  it('stops at 24 photos', () => {
    const doc = withPhotos(24);
    const more = applyOps(doc, [{ op: 'ref_add', owner: { kind: 'handmade' }, ref: { ...ref(1), path: 'u/user-1/p/doc-1/ref/extra.webp' } }]);
    expect(more.handmade!.photos).toHaveLength(24);
  });

  it('a retake slots in where the old photo was, and removing the cover takes the cover off', () => {
    let doc = withPhotos(3);
    const ids = doc.handmade!.photos.map((p) => p.id);
    doc = applyOps(doc, [{ op: 'handmade_role', photoId: ids[1], role: 'cover' }]);
    expect(doc.handmade!.coverPhotoId).toBe(ids[1]);
    const retake: RefAsset = { ...ref(9), path: 'u/user-1/p/doc-1/ref/retake-1.webp' };
    doc = applyOps(doc, [
      { op: 'ref_add', owner: { kind: 'handmade' }, ref: retake, index: 1 },
      { op: 'ref_remove', owner: { kind: 'handmade' }, path: ref(2).path }
    ]);
    expect(orderedPhotos(doc.handmade!).map((p) => p.id)).toEqual([ids[0], 'retake-1', ids[2]]);
    expect(doc.handmade!.coverPhotoId).toBeUndefined();
  });

  it('composer photos move into the book without a new upload', () => {
    let doc = applyOps(started(), [{ op: 'ref_add', owner: { kind: 'inbox' }, ref: ref(4) }]);
    doc = applyOps(doc, [{ op: 'ref_transfer', from: { kind: 'inbox' }, to: { kind: 'handmade' }, path: ref(4).path }]);
    expect(doc.refInbox).toEqual([]);
    expect(doc.handmade!.photos.map((p) => p.ref.path)).toEqual([ref(4).path]);
  });
});

describe('handmade ops', () => {
  it('a flat only lands for the recipe it was made from; a new recipe leaves it waiting and an Undo makes it current again', () => {
    let doc = withPhotos(1);
    const id = doc.handmade!.photos[0].id;
    const recipe = defaultRecipe('text', QUAD);
    doc = applyOps(doc, [{ op: 'handmade_photo', photoId: id, patch: { recipe, cleanup: { confidence: 0.9, flags: ['cut_edge'] }, captureRank: 3 } }]);
    const hash = recipeHashOf(recipe);
    expect(doc.handmade!.photos[0]).toMatchObject({ recipeHash: hash, cleanup: { confidence: 0.9, flags: ['cut_edge'] }, captureRank: 3 });
    const flat = { path: 'u/user-1/p/doc-1/ref/flat-1.webp', w: 1536, h: 2048, source: 'derived' as const, at: 5 };
    // Stale (another recipe): unchanged.
    expect(applyOp(doc, { op: 'handmade_flat', photoId: id, recipeHash: 'nope', flat })).toBe(doc);
    doc = applyOps(doc, [{ op: 'handmade_flat', photoId: id, recipeHash: hash, flat, paper: { base: '#f6f4ef', aspect: 0.77 }, palette: ['#d43a48'] }]);
    expect(doc.handmade!.photos[0].flat).toEqual(flat);
    expect(doc.handmade!.paper?.base).toBe('#f6f4ef');
    expect(doc.handmade!.hand?.palette).toEqual(['#d43a48']);
    expect(currentFlat(doc.handmade!.photos[0])).toEqual(flat);
    const straight = doc;
    const turn: DocOp = { op: 'handmade_recipe', photoId: id, patch: { rotate: 90 } };
    doc = applyOps(doc, [turn]);
    const turned = doc.handmade!.photos[0];
    expect(turned.recipe.rotate).toBe(90);
    // The old flat is kept with its own recipe's hash, but it is not this recipe's page.
    expect(turned).toMatchObject({ flat, flatHash: hash });
    expect(currentFlat(turned)).toBeUndefined();
    expect(shownAssetOf(turned)).toBeUndefined();
    // Undo: the straightened page is back at once (no new flatten), exactly as it was.
    const undone = applyOps(doc, inverseOps(straight, [turn]));
    expect(undone.handmade).toEqual(straight.handmade);
    expect(currentFlat(undone.handmade!.photos[0])).toEqual(flat);
    // A flat for the new recipe replaces the waiting one.
    const flat2 = { ...flat, path: 'u/user-1/p/doc-1/ref/flat-2.webp' };
    doc = applyOps(doc, [{ op: 'handmade_flat', photoId: id, recipeHash: turned.recipeHash, flat: flat2 }]);
    expect(doc.handmade!.photos[0]).toMatchObject({ flat: flat2, flatHash: turned.recipeHash });
  });

  it('moving a corner makes the quad manual; Reset puts the detected corners back', () => {
    let doc = withPhotos(1);
    const id = doc.handmade!.photos[0].id;
    doc = applyOps(doc, [{ op: 'handmade_recipe', photoId: id, patch: { quad: QUAD } }]);
    expect(doc.handmade!.photos[0].recipe).toMatchObject({ quadSource: 'manual', quad: QUAD });
    doc = applyOps(doc, [{ op: 'handmade_recipe', photoId: id, patch: { geometryOnly: true } }]);
    expect(doc.handmade!.photos[0].recipe.geometryOnly).toBe(true);
    doc = applyOps(doc, [{ op: 'handmade_recipe', photoId: id, patch: { reset: true, quad: QUAD } }]);
    expect(doc.handmade!.photos[0].recipe.quadSource).toBe('auto');
    expect(doc.handmade!.photos[0].recipe.geometryOnly).toBeUndefined();
    // A crossed quad is refused (unchanged).
    const crossed: Quad = [QUAD[0], QUAD[2], QUAD[1], QUAD[3]];
    expect(applyOp(doc, { op: 'handmade_recipe', photoId: id, patch: { quad: crossed } })).toBe(doc);
  });

  it('reorders only by a full permutation (gaps kept)', () => {
    let doc = withPhotos(3);
    doc = { ...doc, handmade: { ...doc.handmade!, order: [...doc.handmade!.order, { gapId: 'g1', state: 'suspected' }] } };
    const ids = doc.handmade!.photos.map((p) => p.id);
    const next = applyOps(doc, [{ op: 'handmade_order', order: [ids[2], 'gap:g1', ids[0], ids[1]] }]);
    expect(next.handmade!.order).toEqual([{ photoId: ids[2] }, { gapId: 'g1', state: 'suspected' }, { photoId: ids[0] }, { photoId: ids[1] }]);
    expect(applyOp(doc, { op: 'handmade_order', order: [ids[0], ids[1]] })).toBe(doc);
  });

  it('client ops undo exactly; removing a photo is not undoable', () => {
    let before = withPhotos(3);
    const ids = before.handmade!.photos.map((p) => p.id);
    before = applyOps(before, [{ op: 'handmade_role', photoId: ids[0], role: 'cover' }]);
    for (const ops of [
      [{ op: 'handmade_role', photoId: ids[2], role: 'cover' }],
      [{ op: 'handmade_order', order: [ids[1], ids[0], ids[2]] }],
      [{ op: 'handmade_recipe', photoId: ids[1], patch: { quad: QUAD, rotate: 180 } }]
    ] as DocOp[][]) {
      expect(isUndoable(before, ops)).toBe(true);
      const after = applyOps(before, ops);
      const undone = applyOps(after, inverseOps(before, ops));
      expect(undone.handmade!.order).toEqual(before.handmade!.order);
      expect(undone.handmade!.coverPhotoId).toBe(before.handmade!.coverPhotoId);
      expect(undone.handmade!.photos.map((p) => [p.role, p.recipeHash])).toEqual(before.handmade!.photos.map((p) => [p.role, p.recipeHash]));
    }
    expect(isUndoable(before, [{ op: 'ref_remove', owner: { kind: 'handmade' }, path: ref(1).path }])).toBe(false);
  });

  it('the client may send only order, role and recipe; the rest is the server’s', () => {
    for (const op of ['handmade_order', 'handmade_role', 'handmade_recipe'] as const) expect(CLIENT_PATCHABLE_OPS.has(op)).toBe(true);
    for (const op of ['handmade_status', 'handmade_photo', 'handmade_flat'] as const) {
      expect(CLIENT_PATCHABLE_OPS.has(op)).toBe(false);
      expect(SERVER_ONLY_OPS).toContain(op);
      expect(KNOWN_DOC_OPS.has(op)).toBe(true);
    }
  });
});

describe('the book in the doc', () => {
  it('older docs have no book; a malformed one is dropped; a stored one round-trips', () => {
    expect('handmade' in normalizeDoc({ id: 'old' })).toBe(false);
    expect('handmade' in normalizeDoc({ id: 'bad', handmade: { v: 2 } as never })).toBe(false);
    const doc = withPhotos(2);
    const again = normalizeDoc(JSON.parse(JSON.stringify(doc)));
    expect(again.handmade).toEqual(doc.handmade);
  });

  it('keeps a newer build’s keys, drops a flat made from another recipe and a cover that is gone', () => {
    const doc = withPhotos(1);
    const p = doc.handmade!.photos[0];
    const raw = {
      ...doc.handmade!,
      // A key this build does not know (NB-2 made `text` a known one: its defaults read as no choices at all).
      futureKey: { spelling: 'as_written' },
      text: { spelling: 'as_written' },
      coverPhotoId: 'missing',
      photos: [{ ...p, flat: { path: 'x/flat.webp', source: 'derived', at: 1 }, recipeHash: 'old' }]
    };
    const out = normalizeHandmade(raw)!;
    expect((out as unknown as { futureKey: unknown }).futureKey).toEqual({ spelling: 'as_written' });
    expect(out.text).toBeUndefined();
    expect(out.photos[0].flat).toBeUndefined();
    expect(out.coverPhotoId).toBeUndefined();
    // A flat stored with the hash it was made from survives a later recipe, waiting.
    const kept = normalizeHandmade({ ...raw, photos: [{ ...p, flat: { path: 'x/flat.webp', source: 'derived', at: 1 }, flatHash: 'old' }] })!;
    expect(kept.photos[0]).toMatchObject({ flat: { path: 'x/flat.webp' }, flatHash: 'old' });
    expect(currentFlat(kept.photos[0])).toBeUndefined();
  });

  it('every image of the book is protected, shown and rewritable; History never rewinds the book', () => {
    let doc = withPhotos(1);
    const id = doc.handmade!.photos[0].id;
    const hash = doc.handmade!.photos[0].recipeHash;
    const flat = { path: 'u/user-1/p/doc-1/ref/flat-9.webp', source: 'derived' as const, at: 2, variants: [{ path: 'u/user-1/p/doc-1/ref/flat-9_w480.webp', w: 480, h: 640 }] };
    doc = applyOps(doc, [{ op: 'handmade_flat', photoId: id, recipeHash: hash, flat }]);
    const all = collectAssetPaths(doc);
    expect(all).toEqual(expect.arrayContaining([ref(1).path, flat.path, flat.variants[0].path]));
    expect(displayAssetPaths(doc)).toEqual(expect.arrayContaining([ref(1).path, flat.path]));
    const mapped = mapAssetRefs(doc, (a) => (a.path === flat.path ? { ...a, w: 1536 } : a));
    expect(mapped.handmade!.photos[0].flat!.w).toBe(1536);
    expect(TOP_LEVEL_SECTIONS.handmade).toBe('excluded');
  });

  it('knows when the comic’s cover is the child’s own', () => {
    let doc = withPhotos(1);
    const p = doc.handmade!.photos[0];
    const flat = { path: 'u/user-1/p/doc-1/ref/flat-c.webp', source: 'derived' as const, at: 2 };
    doc = applyOps(doc, [{ op: 'handmade_flat', photoId: p.id, recipeHash: p.recipeHash, flat }]);
    expect(isHandmadeCover(doc)).toBe(false);
    doc = applyOps(doc, [{ op: 'render_use', target: { kind: 'cover' }, path: flat.path, at: 3 }]);
    expect(doc.cover.render.asset?.path).toBe(flat.path);
    expect(doc.cover.render.origin).toBe('adopted');
    expect(doc.cover.render.specHash).toBeUndefined();
    expect(isHandmadeCover(doc)).toBe(true);
    expect(HANDMADE_COVER_REFUSAL).toMatch(/never redrawn/);
  });
});

describe('the cover, and a page used as it is', () => {
  const flatOf = (n: number, from: string) => ({ path: `u/user-1/p/doc-1/ref/flat-${n}.webp`, source: 'derived' as const, at: n, derivedFrom: from });

  it('a photo made the cover is cleaned as art; Undo gives it its own mode, and its earlier flat, back', () => {
    let doc = withPhotos(2);
    const [a, b] = doc.handmade!.photos;
    doc = applyOps(doc, [{ op: 'handmade_flat', photoId: b.id, recipeHash: b.recipeHash, flat: flatOf(1, b.ref.path) }]);
    expect(doc.handmade!.photos[1].recipe.mode).toBe('text');
    const op: DocOp = { op: 'handmade_role', photoId: b.id, role: 'cover' };
    const after = applyOps(doc, [op]);
    const cover = after.handmade!.photos[1];
    expect(cover.recipe.mode).toBe('art');
    // The text flat is not the cover's: it is made again, as art.
    expect(currentFlat(cover)).toBeUndefined();
    const undone = applyOps(after, inverseOps(doc, [op]));
    expect(undone.handmade).toEqual(doc.handmade);
    expect(currentFlat(undone.handmade!.photos[1])?.path).toBe(flatOf(1, b.ref.path).path);
    // The server's role patch (take_inbox, the adopt path) does the same.
    const server = applyOps(doc, [{ op: 'handmade_photo', photoId: a.id, patch: { role: 'cover' } }]);
    expect(server.handmade!.photos[0].recipe.mode).toBe('art');
  });

  it('corners placed on a photo used as it is straighten it again; "Just crop it" and Done say which cleanup they want', () => {
    let doc = withPhotos(1);
    const id = doc.handmade!.photos[0].id;
    doc = applyOps(doc, [{ op: 'handmade_recipe', photoId: id, patch: { asIs: true } }]);
    expect(doc.handmade!.photos[0].recipe.asIs).toBe(true);
    const corners: DocOp = { op: 'handmade_recipe', photoId: id, patch: { quad: QUAD } };
    const moved = applyOps(doc, [corners]);
    expect(moved.handmade!.photos[0].recipe).toMatchObject({ quadSource: 'manual', quad: QUAD });
    expect(moved.handmade!.photos[0].recipe.asIs).toBeUndefined();
    // Undo puts "as it is" back exactly.
    expect(applyOps(moved, inverseOps(doc, [corners])).handmade).toEqual(doc.handmade);
    const cropped = applyOps(doc, [{ op: 'handmade_recipe', photoId: id, patch: { quad: QUAD, geometryOnly: true } }]);
    expect(cropped.handmade!.photos[0].recipe).toMatchObject({ geometryOnly: true });
    const done = applyOps(cropped, [{ op: 'handmade_recipe', photoId: id, patch: { quad: QUAD, geometryOnly: false } }]);
    expect(done.handmade!.photos[0].recipe.geometryOnly).toBeUndefined();
    expect(done.handmade!.photos[0].recipe.asIs).toBeUndefined();
  });

  it('a page used as it is shows its own flat, never the private original', () => {
    let doc = withPhotos(1);
    const id = doc.handmade!.photos[0].id;
    doc = applyOps(doc, [{ op: 'handmade_recipe', photoId: id, patch: { asIs: true } }]);
    const p = doc.handmade!.photos[0];
    expect(shownAssetOf(p)).toBeUndefined();
    doc = applyOps(doc, [{ op: 'handmade_flat', photoId: id, recipeHash: p.recipeHash, flat: flatOf(2, p.ref.path) }]);
    expect(shownAssetOf(doc.handmade!.photos[0])?.path).toBe(flatOf(2, p.ref.path).path);
  });

  it('the child’s cover stays protected while it is on its way, after an earlier flat is picked again, and after its photo is removed', () => {
    let doc = withPhotos(1);
    const id = doc.handmade!.photos[0].id;
    doc = applyOps(doc, [{ op: 'handmade_role', photoId: id, role: 'cover' }]);
    // Marked as the cover, its flat not there yet: nothing may draw a cover meanwhile.
    expect(isHandmadeCover(doc)).toBe(false);
    expect(handmadeCoverLocked(doc)).toBe(true);
    const p1 = doc.handmade!.photos[0];
    const first = flatOf(3, p1.ref.path);
    doc = applyOps(doc, [{ op: 'handmade_flat', photoId: id, recipeHash: p1.recipeHash, flat: first }, { op: 'render_use', target: { kind: 'cover' }, path: first.path, at: 3 }]);
    expect(isHandmadeCover(doc)).toBe(true);
    // Fix corners makes a second flat; the first is picked again in Versions.
    doc = applyOps(doc, [{ op: 'handmade_recipe', photoId: id, patch: { quad: QUAD } }]);
    const second = flatOf(4, p1.ref.path);
    doc = applyOps(doc, [{ op: 'handmade_flat', photoId: id, recipeHash: doc.handmade!.photos[0].recipeHash, flat: second }, { op: 'render_use', target: { kind: 'cover' }, path: second.path, at: 4 }]);
    doc = applyOps(doc, [{ op: 'render_use', target: { kind: 'cover' }, path: first.path, at: 5 }]);
    expect(doc.cover.render.asset?.path).toBe(first.path);
    expect(isHandmadeCover(doc)).toBe(true);
    // The cover photo removed (the family's privacy step): the comic's cover is still the child's own.
    doc = applyOps(doc, [{ op: 'ref_remove', owner: { kind: 'handmade' }, path: p1.ref.path }]);
    expect(doc.handmade!.photos).toEqual([]);
    expect(doc.handmade!.coverPhotoId).toBeUndefined();
    expect(isHandmadeCover(doc)).toBe(true);
    expect(handmadeCoverLocked(doc)).toBe(true);
    // A comic that is not a handmade book has nothing to protect.
    expect(handmadeCoverLocked({ ...doc, handmade: undefined })).toBe(false);
  });
});
