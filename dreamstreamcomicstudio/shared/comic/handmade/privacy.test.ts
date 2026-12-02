// Private by default, safe to share (synthetic book with an invented by-line, never a real child's name): the name
// matcher, "Names in this story", the cover every shared copy takes, the sharing ops and removing the photos.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, normalizeDoc, type AssetRef, type ComicDoc } from '../doc.js';
import { applyOps as applyAt, type DocOp } from '../ops.js';
import { inverseOps } from '../undo.js';
import { refsOf, totalRefs } from '../refs.js';
import { handmadeAssets, normalizeHandmade, photosRemoved, removePhotosHold } from './book.js';
import { maskByline, MASK_PAD } from './mask.js';
import { quoteHandmadeRead } from './readQuote.js';
import { readIsCurrent } from './reading.js';
import { buildSource } from './source.js';
import { bylineMatcher, bylineTokenHashes, mentionPlaceWords, nameMatcher, namesCheck } from './privacy.js';
import { nameTokensOf } from './reading.js';
import { bylineBoxOf, hidesByline, maskKeyOf, maskPlanOf, publicCoverOf, publicCoverState, withPublicCover } from './publicCover.js';
import { makeImage, YIELD_ROWS } from './image.js';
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
  return applyOps(doc, [{ op: 'handmade_public_flat', ...(plan.photo ? { photoId: plan.photo.id } : {}), key: plan.key, publicFlat }]);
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
  it('reads every part a shared copy publishes: the cast list, the descriptions, the look’s name and the translations', () => {
    const base = sharedDoc();
    const page = { ...base.pages[0], id: 'pg1', n: 1, readerAlt: 'Quillfeather waves from the hill', panels: [{ id: 'pn1', n: 1, size: 'wide', shot: 'wide', action: '', castIds: [], lines: [{ id: 'l1', kind: 'caption', text: 'The moon came up.' }] }], balloons: [], summary: '', layout: '', render: { status: 'none', history: [] } } as ComicDoc['pages'][number];
    const doc: ComicDoc = {
      ...base,
      cast: [{ id: 'c_zoe', name: 'Zoë', tier: 'lead', look: { summary: '' }, refs: [], sheet: { status: 'none', history: [] } }],
      cover: { ...base.cover, readerAlt: 'Zoe on the moon' },
      style: { ...base.style, name: 'Quillfeather crayons' },
      pages: [page],
      i18n: { editions: { es: { lang: 'es', lines: { l1: { text: 'La luna salió, dijo Zoë.', status: 'machine', sourceHash: 'x', at: 1 } }, balloons: {} } } as unknown as NonNullable<ComicDoc['i18n']>['editions'], glossary: [] }
    };
    const check = namesCheck(doc);
    expect(check.known).toBe(true);
    expect(check.byline.map((m) => [m.place, m.page ?? null, m.lang ?? null])).toEqual([
      ['cast', null, null],
      ['style', null, null],
      ['alt', null, null],
      ['alt', 1, null],
      ['lettering', 1, 'es']
    ]);
    expect(mentionPlaceWords(check.byline[0])).toBe('The cast list');
    expect(mentionPlaceWords(check.byline[3])).toBe("Page 1's description for screen readers");
    expect(mentionPlaceWords(check.byline[4])).toBe("Page 1's words, in the Spanish translation");
  });
  it('says when the cover gave no name to look for (never a green “isn’t there”)', () => {
    expect(namesCheck(sharedDoc({ byline: false })).known).toBe(false);
    expect(namesCheck(sharedDoc()).known).toBe(true);
  });
});

describe('names in any script', () => {
  it('folds letters of every script the same way on both sides', () => {
    expect(nameTokensOf('by Анна')).toEqual(['by', 'анна']);
    expect(nameTokensOf("Zoë's")).toEqual(['zoe']);
    expect(nameTokensOf('Søren')).toEqual(['søren']);
    expect(nameTokensOf('Ελένη')).toEqual(['ελενη']);
  });
  it('finds a Cyrillic, Greek or Devanagari by-line in the words, on whole words only', () => {
    for (const [byline, text, word] of [
      ['by Анна', 'Анна пошла домой.', 'Анна'],
      ['by Ελένη', 'Η ελένη γέλασε.', 'ελένη'],
      ['by अनन्या', 'अनन्या ने कहा', 'अनन्या']
    ] as const) {
      const hashes = bylineTokenHashes(byline, DOC);
      expect(hashes.length).toBeGreaterThan(0);
      expect(bylineMatcher(hashes, DOC)(text).map((h) => h.word)).toEqual([word]);
    }
    expect(bylineMatcher(bylineTokenHashes('by Анна', DOC), DOC)('Аннушка')).toEqual([]);
  });
  it('finds a name inside a run of a script written without spaces', () => {
    const match = bylineMatcher(bylineTokenHashes('作者 小明', DOC), DOC);
    expect(match('小明去公园玩').map((h) => h.word)).toEqual(['小明去公园玩']);
    expect(match('大家去公园玩')).toEqual([]);
  });
  it('never takes the words around a name on a by-line for the name ("for Grandma", "age 7")', () => {
    const hashes = bylineTokenHashes('Written by Ava for Grandma, age 7, Mrs Lee’s class', DOC);
    const match = bylineMatcher(hashes, DOC);
    expect(match('A gift for my grandma at the age of seven, from the class.')).toEqual([]);
    expect(match('Ava and Lee flew home.').map((h) => h.word)).toEqual(['Ava', 'Lee']);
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
    expect(bylineBoxOf(moved)).toEqual([280, 870, 440, 80]);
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
    expect(drawn.handmade!.share).toEqual({ hideByline: true, box: BYLINE, boxFor: 'cover', boxOn: none.cover.render.asset!.path });
    expect(publicCoverState(drawn)).toBe('pending');
    const studio = { ...createEmptyDoc('other'), cover: { ...createEmptyDoc('other').cover, render: { status: 'ready' as const, asset: { path: 'u/u1/p/other/img/c.webp', source: 'generated' as const, at: 1 }, history: [] } } };
    expect(publicCoverState(studio)).toBe('plain');
    expect(publicCoverOf(studio)?.path).toBe('u/u1/p/other/img/c.webp');
  });
  it('never uses a box drawn on another photo that was the cover', () => {
    const doc = applyOps(sharedDoc({ byline: false }), [{ op: 'handmade_share', patch: { box: BYLINE } }]);
    const other = applyOps(doc, [{ op: 'handmade_role', photoId: 'page1', role: 'cover' }]);
    expect(bylineBoxOf(other)).toBeUndefined();
  });
  it('trusts no box once the cover is turned or re-cropped: the cover is withheld until a box is drawn again', () => {
    // The reading's box, with a masked copy made for it.
    const done = masked(sharedDoc());
    const turned = applyOps(done, [{ op: 'handmade_recipe', photoId: 'cover', patch: { rotate: 180 } }]);
    expect(bylineBoxOf(turned)).toBeUndefined();
    // The new straight page lands and becomes the comic's cover: still no box, nothing goes out.
    const recipeHash = turned.handmade!.photos[0].recipeHash;
    const flatB: AssetRef = { path: `u/u1/p/${DOC}/ref/cover-turned.webp`, source: 'derived', at: 5, w: 1536, h: 2048 };
    const landed = applyOps(turned, [
      { op: 'handmade_flat', photoId: 'cover', recipeHash, flat: flatB },
      { op: 'render_use', target: { kind: 'cover' }, path: flatB.path, at: 6 }
    ]);
    expect(landed.cover.render.asset?.path).toBe(flatB.path);
    expect(publicCoverState(landed)).toBe('no_box');
    expect(maskPlanOf(landed)).toBeNull();
    expect(publicCoverOf(landed)).toBeUndefined();
    // A box drawn on the turned cover is trusted again.
    const boxed = applyOps(landed, [{ op: 'handmade_share', patch: { box: [300, 60, 400, 60] } }]);
    expect(bylineBoxOf(boxed)).toEqual([300, 60, 400, 60]);
    expect(publicCoverState(boxed)).toBe('pending');
  });
  it('drops the family’s box too when the cover image changes under it', () => {
    const drawn = applyOps(sharedDoc({ byline: false }), [{ op: 'handmade_share', patch: { box: BYLINE } }]);
    expect(bylineBoxOf(drawn)).toEqual(BYLINE);
    const flatB: AssetRef = { path: `u/u1/p/${DOC}/ref/cover-recropped.webp`, source: 'derived', at: 5, w: 1536, h: 2048 };
    const recropped = applyOps(drawn, [{ op: 'handmade_recipe', photoId: 'cover', patch: { rotate: 90 } }]);
    const landed = applyOps(recropped, [
      { op: 'handmade_flat', photoId: 'cover', recipeHash: recropped.handmade!.photos[0].recipeHash, flat: flatB },
      { op: 'render_use', target: { kind: 'cover' }, path: flatB.path, at: 6 }
    ]);
    expect(bylineBoxOf(landed)).toBeUndefined();
    expect(publicCoverState(landed)).toBe('no_box');
    expect(publicCoverOf(landed)).toBeUndefined();
  });
});

describe('There’s no name', () => {
  it('answers for this cover photo only: another photo made the cover is hidden by default again', () => {
    const none = sharedDoc({ byline: false });
    const said = applyOps(none, [{ op: 'handmade_share', patch: { hideByline: false, noNameFor: 'cover' } }]);
    expect(hidesByline(said.handmade)).toBe(false);
    expect(publicCoverState(said)).toBe('shown');
    const other = applyOps(said, [{ op: 'handmade_role', photoId: 'page1', role: 'cover' }]);
    expect(hidesByline(other.handmade)).toBe(true);
    expect(publicCoverState(other)).not.toBe('shown');
    // Undone exactly.
    const op: DocOp = { op: 'handmade_share', patch: { hideByline: false, noNameFor: 'cover' } };
    expect(applyOps(said, inverseOps(none, [op]))).toEqual(none);
  });
  it('is replaced by the switch, which answers for the whole book', () => {
    const said = applyOps(sharedDoc({ byline: false }), [{ op: 'handmade_share', patch: { hideByline: false, noNameFor: 'cover' } }]);
    const shown = applyOps(said, [{ op: 'handmade_share', patch: { hideByline: false } }]);
    expect(shown.handmade!.share.noNameFor).toBeUndefined();
    const other = applyOps(shown, [{ op: 'handmade_role', photoId: 'page1', role: 'cover' }]);
    expect(hidesByline(other.handmade)).toBe(false);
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
  it('takes a straightened page that was the cover once out of the cover’s versions too', () => {
    const before = masked(sharedDoc());
    const pageFlat = before.handmade!.photos.find((p) => p.id === 'page1')!.flat!;
    const withVersion: ComicDoc = { ...before, cover: { ...before.cover, render: { ...before.cover.render, history: [{ ...pageFlat }] } } };
    const doc = applyOps(withVersion, [{ op: 'handmade_forget', at: 1_800_000_000_000 }]);
    expect(doc.cover.render.history).toEqual([]);
    expect(doc.cover.render.asset?.path).toBe(before.cover.render.asset!.path);
  });
  it('keeps the files storage couldn’t delete yet, until a later removal deletes them', () => {
    const doc = applyOps(removed(), [{ op: 'handmade_forget', at: 1_800_000_000_000, pending: ['u/u1/p/x/ref/a.webp'] }]);
    expect(doc.handmade!.removePending).toEqual(['u/u1/p/x/ref/a.webp']);
    expect(normalizeHandmade(JSON.parse(JSON.stringify(doc.handmade)))!.removePending).toEqual(['u/u1/p/x/ref/a.webp']);
    expect(applyOps(doc, [{ op: 'handmade_forget', at: 1_800_000_000_000, pending: [] }]).handmade!.removePending).toBeUndefined();
  });
  it('waits while the photos are the only copy: the cover not straight, the words not read and confirmed', () => {
    const doc = sharedDoc();
    expect(removePhotosHold(doc.handmade!)).toMatch(/Read and confirm the words first/);
    const confirmed = { ...doc.handmade!, text: { spelling: 'as_written' as const, tags: 'keep' as const, words: 12, confirmedAt: 5 } };
    expect(removePhotosHold(confirmed)).toBeNull();
    const unread = { ...confirmed, photos: confirmed.photos.map((p) => (p.id === 'page1' ? { ...p, read: undefined } : p)) };
    expect(removePhotosHold(unread)).toMatch(/Read and confirm the words first/);
    const crooked = { ...confirmed, photos: confirmed.photos.map((p) => (p.id === 'cover' ? { ...p, flat: undefined, flatHash: undefined } : p)) };
    expect(removePhotosHold(crooked)).toMatch(/The cover isn’t straight yet/);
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

describe('the title drawn on the cover', () => {
  /** The shared doc, its cover's own lettering read as `title` (the invented by-line's name in it or not). */
  const drawn = (title: string): ComicDoc => {
    const doc = sharedDoc();
    const cover = doc.handmade!.cover!;
    return { ...doc, handmade: { ...doc.handmade!, cover: { ...cover, title: { ...cover.title!, text: title } } } };
  };
  it('counts: a name the child drew in the title goes out with the picture, whatever the typed title says', () => {
    const doc = drawn("Zoë's Moon Picnic");
    const check = namesCheck(doc);
    expect(check.byline.map((m) => [m.place, m.word])).toEqual([['cover_art', "Zoë's"]]);
    expect(mentionPlaceWords(check.byline[0])).toBe('The title drawn on the cover');
    // Changing the comic's typed title (or its credits) never changes the picture.
    const retitled = { ...doc, brief: { ...doc.brief, title: 'A Picnic' }, book: { ...doc.book, credits: [] } };
    expect(namesCheck(retitled).byline.map((m) => m.place)).toEqual(['cover_art']);
    // The family shows the name: the whole cover goes out as drawn, by their choice, so nothing is flagged for it.
    expect(namesCheck(applyOps(doc, [{ op: 'handmade_share', patch: { hideByline: false } }])).byline).toEqual([]);
    // A drawn title without the name: nothing.
    expect(namesCheck(drawn('The Moon Picnic')).byline).toEqual([]);
  });
  it('is cleared once the box over the name covers the drawn title too (and only then)', () => {
    const doc = drawn("Zoë's Moon Picnic");
    // The synthetic reading put the drawn title at [100, 80, 800, 160].
    const over = applyOps(doc, [{ op: 'handmade_share', patch: { box: [90, 70, 820, 180] } }]);
    expect(namesCheck(over).byline).toEqual([]);
    const half = applyOps(doc, [{ op: 'handmade_share', patch: { box: [90, 70, 400, 180] } }]);
    expect(namesCheck(half).byline.map((m) => m.place)).toEqual(['cover_art']);
  });
  it('still counts once the cover’s photo has left the book (its page still the cover)', () => {
    const doc = drawn("Zoë's Moon Picnic");
    const ref = doc.handmade!.photos.find((p) => p.id === doc.handmade!.coverPhotoId)!.ref!;
    const orphan = applyOps(doc, [{ op: 'ref_remove', owner: { kind: 'handmade' }, path: ref.path }]);
    expect(orphan.handmade!.coverPhotoId).toBeUndefined();
    expect(namesCheck(orphan).byline.map((m) => m.place)).toEqual(['cover_art']);
  });
});

describe('a child’s cover whose photo left the book', () => {
  /** The cover photo removed from the bench: its straight page stays the comic's cover, no photo of the book is. */
  const orphaned = (): ComicDoc => {
    const doc = sharedDoc();
    const ref = doc.handmade!.photos.find((p) => p.id === doc.handmade!.coverPhotoId)!.ref!;
    return applyOps(doc, [{ op: 'ref_remove', owner: { kind: 'handmade' }, path: ref.path }]);
  };
  it('takes a box drawn on the cover image itself, and keeps the masked copy on the share', () => {
    const doc = orphaned();
    const coverPath = doc.cover.render.asset!.path;
    expect(doc.handmade!.coverPhotoId).toBeUndefined();
    // No photo, no reading: the cover is withheld and a box is asked for (never stuck: a box can be drawn).
    expect(publicCoverState(doc)).toBe('no_box');
    const boxed = applyOps(doc, [{ op: 'handmade_share', patch: { box: BYLINE } }]);
    expect(boxed.handmade!.share).toEqual({ hideByline: true, box: BYLINE, boxOn: coverPath });
    expect(publicCoverState(boxed)).toBe('pending');
    expect(maskPlanOf(boxed)!.photo).toBeUndefined();
    const done = masked(boxed);
    expect(publicCoverState(done)).toBe('masked');
    expect(publicCoverOf(done)?.path).toBe(`u/u1/p/${DOC}/ref/cover-public.webp`);
    expect(withPublicCover(done).cover.render.asset?.path).toBe(`u/u1/p/${DOC}/ref/cover-public.webp`);
    // The copy is the book's: it is kept from clean-up, survives a save and a load, and moves with the box.
    expect(handmadeAssets(done.handmade).map((a) => a.path)).toContain(`u/u1/p/${DOC}/ref/cover-public.webp`);
    expect(normalizeHandmade(JSON.parse(JSON.stringify(done.handmade)))!.share).toEqual(done.handmade!.share);
    const moved = applyOps(done, [{ op: 'handmade_share', patch: { box: [280, 870, 440, 80] } }]);
    expect(publicCoverState(moved)).toBe('pending');
    expect(publicCoverOf(moved)).toBeUndefined();
  });
  it('is undone exactly, and a box on a cover that is not the child’s is still refused', () => {
    const doc = orphaned();
    const op = { op: 'handmade_share', patch: { box: BYLINE } } as DocOp;
    const after = applyOps(doc, [op]);
    expect(applyOps(after, inverseOps(doc, [op]))).toEqual(doc);
    const moved = applyOps(after, [{ op: 'handmade_share', patch: { box: [280, 870, 440, 80] } }]);
    expect(applyOps(moved, inverseOps(after, [{ op: 'handmade_share', patch: { box: [280, 870, 440, 80] } }]))).toEqual(after);
    const drawnCover = { ...doc, cover: { ...doc.cover, render: { status: 'ready' as const, origin: 'render' as const, asset: { path: `u/u1/p/${DOC}/img/c.webp`, source: 'generated' as const, at: 1 }, history: [] } } };
    expect(applyOps(drawnCover, [op])).toEqual(drawnCover);
  });
  it('drops a copy that names no key, and a photo made the cover again takes its own copy back', () => {
    const done = masked(applyOps(orphaned(), [{ op: 'handmade_share', patch: { box: BYLINE } }]));
    const share = done.handmade!.share;
    expect(normalizeHandmade(JSON.parse(JSON.stringify({ ...done.handmade, share: { ...share, publicFlatKey: 'not a key' } })))!.share.publicFlat).toBeUndefined();
    // Removing the copy (the server does, once it is made for a newer box) leaves the share as it was before.
    const cleared = applyOps(done, [{ op: 'handmade_public_flat', key: share.publicFlatKey!, publicFlat: null }]);
    expect(cleared.handmade!.share.publicFlat).toBeUndefined();
    expect(publicCoverState(cleared)).toBe('pending');
  });
});

describe('the mask', () => {
  it('fills the by-line box with the notebook’s ruled paper (and leaves everything else as it was)', async () => {
    const img = makeImage(300, 400, [250, 248, 240]);
    // The invented by-line: thick dark strokes inside the box.
    const [bx, by, bw, bh] = [0.3 * 300, 0.88 * 400, 0.4 * 300, 0.06 * 400].map(Math.round);
    for (let y = by + 4; y < by + bh - 4; y += 1) for (let x = bx + 4; x < bx + bw - 4; x += 1) if ((x >> 3) % 2 === 0) img.data.set([20, 20, 30, 255], (y * 300 + x) * 4);
    img.data.set([10, 10, 10, 255], (10 * 300 + 10) * 4);
    const out = await maskByline(img, BYLINE, PAPER);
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
  it('gives the event loop a turn every few dozen rows, and paints the same paper either way', async () => {
    const img = makeImage(200, 2000, [250, 248, 240]);
    let ticks = 0;
    const out = await maskByline(img, [0, 0, 1000, 1000], PAPER, { tick: async () => void (ticks += 1) });
    // The whole page is the box: 2000 rows, a turn after every YIELD_ROWS of them.
    expect(ticks).toBe(Math.floor(2000 / YIELD_ROWS));
    expect([...out.data]).toEqual([...(await maskByline(img, [0, 0, 1000, 1000], PAPER)).data]);
  });
});
