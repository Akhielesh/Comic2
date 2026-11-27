// Private by default, safe to share (synthetic book with an invented by-line, never a real child's name): the name
// matcher, "Names in this story", the cover every shared copy takes, the sharing ops and removing the photos.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, normalizeDoc, type AssetRef, type ComicDoc } from '../doc.js';
import { applyOps as applyAt, type DocOp } from '../ops.js';
import { inverseOps } from '../undo.js';
import { refsOf, totalRefs } from '../refs.js';
import { handmadeAssets, normalizeHandmade, photosRemoved } from './book.js';
import { maskByline, MASK_PAD } from './mask.js';
import { quoteHandmadeRead } from './readQuote.js';
import { readIsCurrent } from './reading.js';
import { buildSource } from './source.js';
import { bylineMatcher, bylineTokenHashes, mentionPlaceWords, nameMatcher, namesCheck } from './privacy.js';
import { bylineBoxOf, maskKeyOf, maskPlanOf, publicCoverOf, publicCoverState, withPublicCover } from './publicCover.js';
import { makeImage } from './image.js';
import { synthBook } from './__fixtures__/synthBook.js';
import type { Box1000, PaperSpec } from './types.js';

const DOC = 'doc-privacy';
/** The ops applied at the doc's own clock (so an op that changes nothing leaves the doc deep-equal). */
const applyOps = (doc: ComicDoc, ops: DocOp[]): ComicDoc => applyAt(doc, ops, doc.updatedAt);
/** An invented artist's name, written on the synthetic cover's by-line. */
const ARTIST = 'Zoë Quillfeather';
const BYLINE: Box1000 = [300, 880, 400, 60];
const PAPER: PaperSpec = { base: '#f4f1e6', rule: { color: '#8fb0d8', pitch: 0.04, first: 0.12, width: 0.002 }, margin: { color: '#d88f8f', x: 0.12 }, aspect: 0.75 };

/** A started handmade comic: a read book, its cover adopted as the comic's cover, the by-line hashed with the doc id. */
const sharedDoc = (opts: { byline?: boolean } = {}): ComicDoc => {
  const book = synthBook({ docId: DOC, cover: 'The Moon Picnic' });
  book.paper = PAPER;
  book.cover = { ...book.cover!, ...(opts.byline !== false ? { byline: { box: BYLINE, tokenHashes: bylineTokenHashes(`by ${ARTIST}`, DOC) } } : {}) };
  book.names = [
    { id: 'n_pip', name: 'Pip' },
    { id: 'n_tam', name: 'Tam' }
  ];
  const doc = normalizeDoc({ ...createEmptyDoc(DOC, 'The Moon Picnic', 1), handmade: book });
  const flat = book.photos[0].flat!;
  return { ...doc, cover: { ...doc.cover, lettering: 'in_art', render: { status: 'ready', origin: 'adopted', asset: flat, history: [] } } };
};

const masked = (doc: ComicDoc): ComicDoc => {
  const plan = maskPlanOf(doc)!;
  const publicFlat: AssetRef = { path: `u/u1/p/${DOC}/ref/cover-public.webp`, source: 'derived', at: 2, w: 1536, h: 2048, derivedFrom: plan.cover.path };
  return applyOps(doc, [{ op: 'handmade_public_flat', photoId: plan.photo.id, key: plan.key, publicFlat }]);
};

describe('the by-line matcher', () => {
  const match = bylineMatcher(bylineTokenHashes(`by ${ARTIST}`, DOC), DOC);
  it('finds the name whatever its case, accents or possessive, on whole words only', () => {
    expect(match('A story for zoe and friends').map((h) => h.word)).toEqual(['zoe']);
    expect(match("ZOË'S big day").map((h) => h.word)).toEqual(["ZOË'S"]);
    expect(match('Quillfeather went home.').map((h) => h.word)).toEqual(['Quillfeather']);
    // Never inside a longer word, never "by".
    expect(match('The zoetrope spun by itself')).toEqual([]);
  });
  it('is salted with the comic: the same name under another comic’s id never matches', () => {
    expect(bylineMatcher(bylineTokenHashes(`by ${ARTIST}`, 'another-doc'), DOC)('Zoë')).toEqual([]);
  });
  it('keeps hashes only: no token of the name is in them', () => {
    const json = JSON.stringify(bylineTokenHashes(`by ${ARTIST}`, DOC));
    expect(json).not.toMatch(/zo|quill/i);
  });
  it('matches story names of several words, folded the same way', () => {
    expect(nameMatcher(['Captain Pip'])('then captain PIP flew').map((h) => h.word)).toEqual(['captain PIP']);
    expect(nameMatcher(['Pip'])('pipes and Pip’s jam').map((h) => h.word)).toEqual(['Pip’s']);
  });
});

describe('Names in this story', () => {
  it('finds the invented by-line in the title, the credits and the lettering, and lists the story’s names', () => {
    let doc = sharedDoc();
    doc = {
      ...doc,
      brief: { ...doc.brief, title: "Zoe's Moon Picnic" },
      book: { ...doc.book, credits: ['Story and pictures by Zoë Quillfeather'] },
      pages: [
        { ...doc.pages[0], id: 'pg1', n: 1, panels: [{ id: 'pn1', n: 1, size: 'wide', shot: 'wide', action: '', castIds: [], lines: [{ id: 'l1', kind: 'speech', text: '"Wait for me!" called zoe.' }] }], balloons: [], summary: '', layout: '', render: { status: 'none', history: [] } } as ComicDoc['pages'][number]
      ]
    };
    const check = namesCheck(doc);
    expect(check.byline.map((m) => [m.place, m.page ?? null, m.word])).toEqual([
      ['title', null, "Zoe's"],
      ['credits', null, 'Zoë'],
      ['credits', null, 'Quillfeather'],
      ['lettering', 1, 'zoe']
    ]);
    expect(mentionPlaceWords(check.byline[3])).toBe("Page 1's words");
    expect(check.names).toEqual(['Pip', 'Tam']);
  });
  it('finds nothing when the name appears nowhere, and nothing without a by-line', () => {
    expect(namesCheck(sharedDoc()).byline).toEqual([]);
    const plain = sharedDoc({ byline: false });
    expect(namesCheck({ ...plain, brief: { ...plain.brief, title: 'Zoe' } }).byline).toEqual([]);
  });
  it('holds the name in plain text nowhere in the doc', () => {
    const json = JSON.stringify(sharedDoc());
    expect(json).not.toMatch(/zo[eë]|quillfeather/i);
  });
});

describe('the cover every shared copy takes', () => {
  it('is withheld until the masked copy is made, then the masked copy; the plain cover only when the family shows the name', () => {
    const doc = sharedDoc();
    expect(publicCoverState(doc)).toBe('pending');
    expect(publicCoverOf(doc)).toBeUndefined();
    expect(withPublicCover(doc).cover.render).toEqual({ status: 'none', history: [] });
    const done = masked(doc);
    expect(publicCoverState(done)).toBe('masked');
    expect(publicCoverOf(done)?.path).toBe(`u/u1/p/${DOC}/ref/cover-public.webp`);
    expect(withPublicCover(done).cover.render.asset?.path).toBe(`u/u1/p/${DOC}/ref/cover-public.webp`);
    // Idempotent: the doc as readers get it masks to itself.
    expect(publicCoverOf(withPublicCover(done))?.path).toBe(`u/u1/p/${DOC}/ref/cover-public.webp`);
    const shown = applyOps(done, [{ op: 'handmade_share', patch: { hideByline: false } }]);
    expect(publicCoverState(shown)).toBe('shown');
    expect(publicCoverOf(shown)?.path).toBe(doc.cover.render.asset!.path);
  });
  it('is out of date the moment the box moves (and a stale masked copy is never kept)', () => {
    const done = masked(sharedDoc());
    const moved = applyOps(done, [{ op: 'handmade_share', patch: { box: [280, 870, 440, 80] } }]);
    expect(bylineBoxOf(moved.handmade)).toEqual([280, 870, 440, 80]);
    expect(publicCoverState(moved)).toBe('pending');
    expect(publicCoverOf(moved)).toBeUndefined();
    // A copy made for the old box lands too late: dropped.
    const old = maskKeyOf(done.cover.render.asset!, BYLINE, PAPER);
    expect(applyOps(moved, [{ op: 'handmade_public_flat', photoId: 'cover', key: old, publicFlat: { path: 'u/u1/p/x/ref/late.webp', source: 'derived', at: 3 } }])).toEqual(moved);
  });
  it('waits for a box when none was found, and leaves any other cover as it is', () => {
    const none = sharedDoc({ byline: false });
    expect(publicCoverState(none)).toBe('no_box');
    expect(publicCoverOf(none)).toBeUndefined();
    const drawn = applyOps(none, [{ op: 'handmade_share', patch: { box: BYLINE } }]);
    expect(drawn.handmade!.share).toEqual({ hideByline: true, box: BYLINE, boxFor: 'cover' });
    expect(publicCoverState(drawn)).toBe('pending');
    const studio = { ...createEmptyDoc('other'), cover: { ...createEmptyDoc('other').cover, render: { status: 'ready' as const, asset: { path: 'u/u1/p/other/img/c.webp', source: 'generated' as const, at: 1 }, history: [] } } };
    expect(publicCoverState(studio)).toBe('plain');
    expect(publicCoverOf(studio)?.path).toBe('u/u1/p/other/img/c.webp');
  });
  it('never uses a box drawn on another photo that was the cover', () => {
    const doc = applyOps(sharedDoc({ byline: false }), [{ op: 'handmade_share', patch: { box: BYLINE } }]);
    const other = applyOps(doc, [{ op: 'handmade_role', photoId: 'page1', role: 'cover' }]);
    expect(bylineBoxOf(other.handmade)).toBeUndefined();
  });
});

describe('handmade_share', () => {
  it('is undone exactly, the switch and the box alike', () => {
    const doc = sharedDoc();
    for (const op of [
      { op: 'handmade_share', patch: { hideByline: false } },
      { op: 'handmade_share', patch: { box: [200, 850, 500, 100] } },
      { op: 'handmade_share', patch: { hideByline: false, box: null } }
    ] as DocOp[]) {
      const after = applyOps(doc, [op]);
      expect(applyOps(after, inverseOps(doc, [op]))).toEqual(doc);
    }
  });
  it('ignores a malformed patch', () => {
    const doc = sharedDoc();
    expect(applyOps(doc, [{ op: 'handmade_share', patch: { hideByline: 'yes' as unknown as boolean } }])).toEqual(doc);
    expect(applyOps(doc, [{ op: 'handmade_share', patch: { box: [1, 2] as unknown as Box1000 } }])).toEqual(doc);
  });
});

describe('removing the photos of the book', () => {
  const removed = () => applyOps(masked(sharedDoc()), [{ op: 'handmade_forget', at: 1_800_000_000_000 }]);
  it('takes every original and every page flat out of the book, and keeps the cover, its masked copy and every word', () => {
    const before = masked(sharedDoc());
    const doc = removed();
    const book = doc.handmade!;
    expect(photosRemoved(book)).toBe(true);
    expect(book.photos.every((p) => !p.ref)).toBe(true);
    expect(book.photos.filter((p) => p.flat).map((p) => p.id)).toEqual(['cover']);
    expect(book.photos[0].publicFlat).toEqual(before.handmade!.photos[0].publicFlat);
    expect(handmadeAssets(book).map((a) => a.path)).toEqual([before.handmade!.photos[0].flat!.path, `u/u1/p/${DOC}/ref/cover-public.webp`]);
    expect(refsOf(doc, { kind: 'handmade' })).toEqual([]);
    expect(totalRefs(doc)).toBe(0);
    // The words are all still there, and current.
    expect(buildSource(book).words).toBe(buildSource(before.handmade!).words);
    expect(book.photos.filter((p) => p.read).every(readIsCurrent)).toBe(true);
    expect(publicCoverState(doc)).toBe('masked');
    // A read never asks for a removed page.
    const quote = quoteHandmadeRead(book, { byok: false });
    expect([quote.pageIds, quote.waiting, quote.cover]).toEqual([[], [], false]);
  });
  it('survives a save and a load (photos without their original stay in the book)', () => {
    const doc = removed();
    expect(normalizeHandmade(JSON.parse(JSON.stringify(doc.handmade)))).toEqual(doc.handmade);
    // Without the removal stamp, a photo with no original is not a photo.
    const { photosRemovedAt: _at, ...rest } = doc.handmade!;
    void _at;
    expect(normalizeHandmade(JSON.parse(JSON.stringify(rest)))!.photos).toEqual([]);
  });
  it('refuses what would need a removed original: new corners, a new role, a new flat or reading, a pick on a page', () => {
    const doc = removed();
    const recipe = doc.handmade!.photos[1].recipeHash;
    for (const op of [
      { op: 'handmade_recipe', photoId: 'page1', patch: { rotate: 90 } },
      { op: 'handmade_role', photoId: 'page1', role: 'cover' },
      { op: 'handmade_flat', photoId: 'page1', recipeHash: recipe, flat: { path: 'u/u1/p/x/ref/new.webp', source: 'derived', at: 9 } },
      { op: 'handmade_pick', id: 'pk1', pick: { id: 'pk1', photoId: 'page2', box: [100, 100, 300, 300], kind: 'figure' } }
    ] as DocOp[]) {
      expect(applyOps(doc, [op])).toEqual(doc);
    }
    // A box on the cover (its flat is kept) still works.
    const picked = applyOps(doc, [{ op: 'handmade_pick', id: 'pk1', pick: { id: 'pk1', photoId: 'cover', box: [100, 100, 300, 300], kind: 'figure' } }]);
    expect(picked.handmade!.picks).toHaveLength(1);
  });
  it('keeps a photo’s slot when the ref list changes (an upload after the removal)', () => {
    const doc = removed();
    const ref = { path: `u/u1/p/${DOC}/ref/0b0b0b0b-0000-4000-8000-0000000000aa.webp`, source: 'upload' as const, at: 5 };
    const after = applyOps(doc, [{ op: 'ref_add', owner: { kind: 'handmade' }, ref }]);
    expect(after.handmade!.photos).toHaveLength(doc.handmade!.photos.length + 1);
    expect(after.handmade!.photos.slice(0, -1)).toEqual(doc.handmade!.photos);
    expect(refsOf(after, { kind: 'handmade' })).toEqual([ref]);
  });
});

describe('the mask', () => {
  it('fills the by-line box with the notebook’s ruled paper (and leaves everything else as it was)', () => {
    const img = makeImage(300, 400, [250, 248, 240]);
    // The invented by-line: thick dark strokes inside the box.
    const [bx, by, bw, bh] = [0.3 * 300, 0.88 * 400, 0.4 * 300, 0.06 * 400].map(Math.round);
    for (let y = by + 4; y < by + bh - 4; y += 1) for (let x = bx + 4; x < bx + bw - 4; x += 1) if ((x >> 3) % 2 === 0) img.data.set([20, 20, 30, 255], (y * 300 + x) * 4);
    img.data.set([10, 10, 10, 255], (10 * 300 + 10) * 4);
    const out = maskByline(img, BYLINE, PAPER);
    let dark = 0;
    for (let y = by; y < by + bh; y += 1) for (let x = bx; x < bx + bw; x += 1) if (out.data[(y * 300 + x) * 4] < 120) dark += 1;
    expect(dark).toBe(0);
    // A rule crosses the patch at the paper's own pitch (blue-ish rows inside it).
    const blueRows = new Set<number>();
    for (let y = by - 4; y < by + bh + 4; y += 1) {
      const p = (y * 300 + bx + 10) * 4;
      if (out.data[p + 2] - (out.data[p] + out.data[p + 1]) / 2 > 12) blueRows.add(y);
    }
    expect(blueRows.size).toBeGreaterThan(0);
    // Outside the grown box nothing moved.
    expect([...out.data.slice((10 * 300 + 10) * 4, (10 * 300 + 10) * 4 + 4)]).toEqual([10, 10, 10, 255]);
    expect(MASK_PAD).toBeGreaterThan(0);
  });
});
