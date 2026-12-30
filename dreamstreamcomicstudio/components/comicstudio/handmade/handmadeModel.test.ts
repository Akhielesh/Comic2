// The Book bench's view model: tile states and their words, the one problem a tile shows, the cover choice, the
// bottom bar's line and the keyboard moves. Synthetic photos only.

import { describe, expect, it } from 'vitest';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { createEmptyDoc, type ComicDoc, type RefAsset } from '../../../shared/comic/doc';
import { defaultRecipe } from '../../../shared/comic/handmade/recipe';
import { handmadeStartOps } from '../../../shared/comic/handmade/start';
import type { Quad } from '../../../shared/comic/handmade/types';
import {
  MESSAGES,
  chooseCover,
  coverHint,
  failedFlats,
  flattenTryKey,
  cornerLabel,
  cutSidesOf,
  movedOrder,
  needsFlatten,
  nudged,
  problemOf,
  roomLeft,
  snapped,
  summaryOf,
  tilesOf,
  type LocalPhoto
} from './handmadeModel';

const QUAD: Quad = [
  [0.1, 0.1],
  [0.9, 0.1],
  [0.9, 0.9],
  [0.1, 0.9]
];
const ref = (n: number, extra: Partial<RefAsset> = {}): RefAsset => ({ path: `u/u1/p/d1/ref/photo-${n}.webp`, source: 'upload', at: n, ...extra });
const none = new Set<string>();

const book = (n: number, extra: (doc: ComicDoc) => DocOp[] = () => []): ComicDoc => {
  let doc = createEmptyDoc('d1');
  doc = applyOps(doc, [...handmadeStartOps(doc), ...Array.from({ length: n }, (_, i): DocOp => ({ op: 'ref_add', owner: { kind: 'handmade' }, ref: ref(i + 1) }))]);
  return applyOps(doc, extra(doc));
};
const flatOps = (doc: ComicDoc, i: number): DocOp => {
  const p = doc.handmade!.photos[i];
  return { op: 'handmade_flat', photoId: p.id, recipeHash: p.recipeHash, flat: { path: `u/u1/p/d1/ref/flat-${i}.webp`, source: 'derived', at: 1 } };
};
const local = (extra: Partial<LocalPhoto> = {}): LocalPhoto => ({ key: `k${Math.random()}`, name: 'IMG.jpg', stage: 'preparing', progress: 0, addedAt: 1, ...extra });

describe('tiles', () => {
  it('walk Preparing → Uploading → Straightening → Ready, with the cover first and pages numbered after it', () => {
    let doc = book(3);
    const [a, b, c] = doc.handmade!.photos;
    // The cover is cleaned as art, so its flat is made for that recipe.
    doc = applyOps(doc, [{ op: 'handmade_role', photoId: c.id, role: 'cover' }]);
    doc = applyOps(doc, [flatOps(doc, 2), flatOps(doc, 0)]);
    const locals = [local({ stage: 'uploading', progress: 0.45, addedAt: 5 }), local({ stage: 'preparing', addedAt: 6 })];
    const tiles = tilesOf({ book: doc.handmade, locals, flattening: new Set([b.id]), failed: none, dismissed: none });
    expect(tiles.map((t) => [t.pageLabel, t.status, t.statusLabel])).toEqual([
      ['Cover', 'ready', 'Ready'],
      ['Page 1', 'ready', 'Ready'],
      ['Page 2', 'straightening', 'Straightening'],
      ['New photo', 'uploading', 'Uploading 45%'],
      ['New photo', 'preparing', 'Preparing']
    ]);
    expect(tiles[0].photoId).toBe(c.id);
    expect(tiles[1].photoId).toBe(a.id);
    expect(tiles[3].progress).toBe(0.45);
  });

  it('a photo sent from this device shows as its book photo (with the local preview) once the book has it', () => {
    const doc = book(1);
    const p = doc.handmade!.photos[0];
    const mine = local({ stage: 'sent', photoId: p.id, previewUrl: 'blob:preview' });
    const tiles = tilesOf({ book: doc.handmade, locals: [mine], flattening: none, failed: none, dismissed: none });
    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toMatchObject({ key: mine.key, photoId: p.id, status: 'straightening', statusLabel: 'Waiting to straighten' });
    expect(tiles[0].local?.previewUrl).toBe('blob:preview');
  });

  it('a failed flatten says so in words with a way out', () => {
    const doc = book(1);
    const p = doc.handmade!.photos[0];
    const [tile] = tilesOf({ book: doc.handmade, locals: [], flattening: none, failed: new Set([p.id]), dismissed: none });
    expect(tile.status).toBe('failed');
    expect(tile.problem).toMatchObject({ kind: 'flatten_failed', message: MESSAGES.flattenFailed });
    expect(tile.problem!.actions.map((a) => a.label)).toEqual(['Use as it is', 'Retake']);
  });
});

describe('problems, in words, one at a time', () => {
  const photoWith = (flags: string[], extra: Partial<RefAsset> = {}, confidence = 0.9) => {
    const doc = book(1, (d) => [{ op: 'handmade_photo', photoId: d.handmade!.photos[0].id, patch: { recipe: defaultRecipe('text', QUAD), cleanup: { confidence, flags: flags as never } } }]);
    const p = doc.handmade!.photos[0];
    return { ...p, ref: { ...p.ref, ...extra } };
  };

  it('names each problem from the spec with its choices', () => {
    expect(problemOf(photoWith(['finger_on_art']), undefined, { dismissed: none, flattenFailed: false })).toMatchObject({ kind: 'finger', message: MESSAGES.finger });
    expect(problemOf(photoWith(['dark']), undefined, { dismissed: none, flattenFailed: false })?.message).toBe('Too dark to read well.');
    expect(problemOf(photoWith([], { quality: { blurry: true } }), undefined, { dismissed: none, flattenFailed: false })?.kind).toBe('blurry');
    const cut = photoWith(['cut_edge']);
    cut.recipe = defaultRecipe('text', [[0.1, 0.1], [1, 0.1], [1, 0.9], [0.1, 0.9]]);
    expect(problemOf(cut, undefined, { dismissed: none, flattenFailed: false })).toMatchObject({ kind: 'cut_edge', message: 'Words run off the right side.' });
    // A page that fills its picture lies on all four edges: without this device's own finding no side is named.
    cut.recipe = defaultRecipe('text', [[0, 0], [1, 0], [1, 1], [0, 1]]);
    expect(problemOf(cut, undefined, { dismissed: none, flattenFailed: false })).toMatchObject({ kind: 'cut_edge', message: 'Some words may be cut off at the edge.' });
    const found = local({ analysis: { recipe: cut.recipe, confidence: 0.9, flags: ['cut_edge'], cutSides: ['left'], coverScore: 0, quad: cut.recipe.quad } });
    expect(problemOf(cut, found, { dismissed: none, flattenFailed: false })?.message).toBe('Words run off the left side.');
    expect(problemOf(photoWith(['corners'], {}, 0.4), undefined, { dismissed: none, flattenFailed: false })).toMatchObject({ kind: 'corners', message: 'Check the corners' });
    expect(problemOf(undefined, local({ half: 'left' }), { dismissed: none, flattenFailed: false })).toMatchObject({ kind: 'two_pages', message: 'Two pages in this photo. Keep both?' });
    expect(problemOf(undefined, local({ duplicateOf: 'x' }), { dismissed: none, flattenFailed: false })).toMatchObject({ kind: 'duplicate', message: 'You already added this page.' });
    expect(problemOf(undefined, local({ error: { kind: 'not_sent', message: MESSAGES.notSent } }), { dismissed: none, flattenFailed: false })).toMatchObject({ kind: 'not_sent', actions: [{ label: 'Try again' }] });
    expect(problemOf(undefined, local({ error: { kind: 'limit', message: '' } }), { dismissed: none, flattenFailed: false })?.message).toBe("That's 24 photos, the most one book can hold.");
  });

  it('"Keep it" stays answered; a photo used as it is or with corners placed by hand shows no corner question', () => {
    const p = photoWith(['dark', 'corners'], {}, 0.4);
    expect(problemOf(p, undefined, { dismissed: new Set([`${p.id}:dark`]), flattenFailed: false })?.kind).toBe('corners');
    expect(problemOf({ ...p, recipe: { ...p.recipe, quadSource: 'manual' } }, undefined, { dismissed: new Set([`${p.id}:dark`]), flattenFailed: false })).toBeNull();
    expect(problemOf({ ...p, recipe: { ...p.recipe, asIs: true } }, undefined, { dismissed: none, flattenFailed: false })).toBeNull();
  });

  it('knows which side a page runs off', () => {
    expect(cutSidesOf([[0.1, 0.1], [1.02, 0.1], [1.0, 0.9], [0.1, 0.9]])).toEqual(['right']);
    expect(cutSidesOf([[0, 0.2], [0.8, 0.2], [0.8, 1], [0, 1]])).toEqual(['left', 'bottom']);
  });
});

describe('the cover', () => {
  it('waits for the photos picked together, never overrides a choice, and needs a cover-like photo', () => {
    const doc = book(3);
    const [a, b, c] = doc.handmade!.photos.map((p) => p.id);
    // Photographed last page first: the cover comes in last and still wins.
    const scores = new Map([
      [a, 0.05],
      [b, 0.1],
      [c, 0.72]
    ]);
    expect(chooseCover(doc.handmade, scores, true)).toBeNull();
    expect(chooseCover(doc.handmade, scores, false)).toBe(c);
    expect(chooseCover(doc.handmade, new Map([[a, 0.1]]), false)).toBeNull();
    const chosen = applyOps(doc, [{ op: 'handmade_role', photoId: a, role: 'cover' }]);
    expect(chooseCover(chosen.handmade, scores, false)).toBeNull();
  });
});

describe('the bench', () => {
  it('asks for flats one photo at a time and never twice', () => {
    let doc = book(3);
    doc = applyOps(doc, [flatOps(doc, 0)]);
    const [, b, c] = doc.handmade!.photos.map((p) => p.id);
    expect(needsFlatten(doc.handmade, none, none)).toEqual([b, c]);
    expect(needsFlatten(doc.handmade, new Set([b]), new Set([c]))).toEqual([]);
  });

  it('straightens the cover first, whatever order the photos were sent in', () => {
    let doc = book(4);
    const ids = doc.handmade!.photos.map((p) => p.id);
    doc = applyOps(doc, [{ op: 'handmade_role', photoId: ids[3], role: 'cover' }]);
    expect(needsFlatten(doc.handmade, none, none)).toEqual([ids[3], ids[0], ids[1], ids[2]]);
    expect(needsFlatten(doc.handmade, new Set([ids[3]]), none)).toEqual([ids[0], ids[1], ids[2]]);
  });

  it('a try that left no flat is a failed one until the recipe changes; a flat that landed is never failed', () => {
    let doc = book(2);
    const [a, b] = doc.handmade!.photos;
    const tried = new Set([flattenTryKey(a), flattenTryKey(b)]);
    doc = applyOps(doc, [flatOps(doc, 1)]);
    expect([...failedFlats(doc.handmade, tried, none)]).toEqual([a.id]);
    // Still running: not failed yet.
    expect([...failedFlats(doc.handmade, tried, new Set([a.id]))]).toEqual([]);
    // A new recipe is a new try.
    doc = applyOps(doc, [{ op: 'handmade_recipe', photoId: a.id, patch: { asIs: true } }]);
    expect([...failedFlats(doc.handmade, tried, none)]).toEqual([]);
    expect(needsFlatten(doc.handmade, none, failedFlats(doc.handmade, tried, none))).toEqual([a.id]);
  });

  it('a photo used as it is waits for its own flat (the original is never the page)', () => {
    let doc = book(1);
    const id = doc.handmade!.photos[0].id;
    doc = applyOps(doc, [{ op: 'handmade_recipe', photoId: id, patch: { asIs: true } }]);
    const [tile] = tilesOf({ book: doc.handmade, locals: [], flattening: none, failed: none, dismissed: none });
    expect(tile.status).toBe('straightening');
    expect(needsFlatten(doc.handmade, none, none)).toEqual([id]);
    doc = applyOps(doc, [flatOps(doc, 0)]);
    expect(tilesOf({ book: doc.handmade, locals: [], flattening: none, failed: none, dismissed: none })[0].status).toBe('ready');
  });

  it('says "No cover?" once nothing is on its way and no photo is the cover', () => {
    const doc = book(2, (d) => [flatOps(d, 0), flatOps(d, 1)]);
    const idle = tilesOf({ book: doc.handmade, locals: [], flattening: none, failed: none, dismissed: none });
    expect(coverHint(doc.handmade, idle)).toBe(MESSAGES.noCover);
    expect(MESSAGES.noCover).toBe('No cover? Use a drawing from a page, or leave it for later.');
    const busy = tilesOf({ book: doc.handmade, locals: [local({ stage: 'uploading', progress: 0.5 })], flattening: none, failed: none, dismissed: none });
    expect(coverHint(doc.handmade, busy)).toBeNull();
    const covered = applyOps(doc, [{ op: 'handmade_role', photoId: doc.handmade!.photos[0].id, role: 'cover' }]);
    expect(coverHint(covered.handmade, idle)).toBeNull();
    expect(coverHint(book(0).handmade, [])).toBeNull();
  });

  it('says what it is waiting for, and how much room is left', () => {
    const doc = book(22);
    const tiles = tilesOf({ book: doc.handmade, locals: [local({ stage: 'uploading', progress: 0.2 })], flattening: none, failed: none, dismissed: none });
    expect(summaryOf(tiles)).toBe('Waiting for 1 photo');
    expect(summaryOf([])).toBe('No photos yet');
    expect(roomLeft(doc.handmade, [local()])).toBe(1);
    const ready = book(2, (d) => [flatOps(d, 0), flatOps(d, 1)]);
    expect(summaryOf(tilesOf({ book: ready.handmade, locals: [], flattening: none, failed: none, dismissed: none }))).toBe('All 2 photos ready');
  });

  it('moves a page by one place with the keys, and not past either end', () => {
    const doc = book(3);
    const ids = doc.handmade!.photos.map((p) => p.id);
    expect(movedOrder(doc.handmade!, ids[1], -1)).toEqual([ids[1], ids[0], ids[2]]);
    expect(movedOrder(doc.handmade!, ids[0], -1)).toBeNull();
    expect(movedOrder(doc.handmade!, ids[2], 1)).toBeNull();
  });

  it('names and nudges corners, and snaps them onto the corner found', () => {
    expect(cornerLabel(0, [0.123, 0.08])).toBe('Top-left corner, 12% from the left, 8% from the top');
    const q = nudged(QUAD, 2, 10, -1, 500, 1000);
    expect(q[2][0]).toBeCloseTo(0.92, 5);
    expect(q[2][1]).toBeCloseTo(0.899, 5);
    expect(nudged(QUAD, 0, -500, 0, 500, 500)[0][0]).toBe(-0.05);
    expect(snapped([0.105, 0.11], [0.1, 0.1])).toEqual([0.1, 0.1]);
    expect(snapped([0.2, 0.2], [0.1, 0.1])).toEqual([0.2, 0.2]);
  });
});
