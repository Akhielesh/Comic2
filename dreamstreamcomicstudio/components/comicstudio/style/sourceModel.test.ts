// "Use a look from…" (STY-4): the sheet's pure half. The person's other comics (v4 only, this one left out, newest
// first), a comic's and Images' tiles (ids the server adopts; alt text is the caption), the toast's words, the Undo read
// when it is tapped (only the copies the adoption added, and the lead it took), "From:", the refusal note by message
// index, and the grid's columns and arrow keys (mirrored right to left). Synthetic data only.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc, type Msg, type RefAsset, type SourceNoteCard } from '../../../shared/comic/doc';
import { applyOps } from '../../../shared/comic/ops';
import type { Project } from '../../../types';
import { formFactorFor } from '../mobile/useFormFactor';
import {
  adoptToastWords,
  adoptUndoLeadAfter,
  adoptUndoOf,
  adoptUndoOps,
  adoptUndoReadopt,
  alreadyThereWords,
  comicTiles,
  comicsForSheet,
  fromLineOf,
  gridStep,
  imageTiles,
  kitAdoptItem,
  latestSourceNote,
  MAX_COMIC_TILES,
  ownerOf,
  replacedLookOf,
  sheetColumnsFor,
  targetsOf
} from './sourceModel';

const project = (id: string, name: string, updatedAt: number, v4 = true): Project =>
  ({ id, name, updatedAt, state: v4 ? { studioVersion: 4 } : { pages: [] } }) as unknown as Project;

const ref = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, ...extra });

const doc = (edit?: (d: ComicDoc) => void): ComicDoc => {
  const d = createEmptyDoc('this-comic', 'The harbour cat', 1);
  edit?.(d);
  return d;
};

describe('comicsForSheet', () => {
  it('lists the other v4 comics newest first, leaves this one and classic projects out', () => {
    const list = comicsForSheet([project('a', 'Old one', 1), project('this-comic', 'Here', 9), project('b', '  ', 5), project('c', 'Classic', 7, false), project('d', 'Sky Lanterns', 8)], 'this-comic');
    expect(list.map((c) => [c.id, c.title])).toEqual([
      ['d', 'Sky Lanterns'],
      ['b', 'Untitled comic'],
      ['a', 'Old one']
    ]);
  });

  it('is empty without a list', () => {
    expect(comicsForSheet(null, 'x')).toEqual([]);
    expect(comicsForSheet(undefined, undefined)).toEqual([]);
  });
});

describe('tiles', () => {
  const lane = (f: string) => `u/owner1/p/sky/${f}`;

  it("a comic's tiles carry the id the server adopts, and the caption as alt text", () => {
    const sky = doc((d) => {
      d.style.refs = [ref(lane('refs/lantern.webp'), { caption: 'A red paper lantern' }), ref(lane('refs/plain.webp'))];
    });
    const tiles = comicTiles(sky, 'sky');
    expect(tiles.map((t) => [t.itemId, t.alt, t.kind])).toEqual([
      [`comic:sky:${lane('refs/lantern.webp')}`, 'A red paper lantern', 'upload'],
      [`comic:sky:${lane('refs/plain.webp')}`, 'Style picture', 'upload']
    ]);
  });

  it('caps a comic at MAX_COMIC_TILES', () => {
    const many = doc((d) => {
      d.style.refs = Array.from({ length: MAX_COMIC_TILES + 5 }, (_, i) => ref(lane(`refs/r${i}.webp`)));
    });
    expect(comicTiles(many, 'sky')).toHaveLength(MAX_COMIC_TILES);
  });

  it('Images tiles name only the file; anything else is left out', () => {
    const file = '0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e.webp';
    const tiles = imageTiles([
      { imageId: `u/owner1/standalone/${file}`, imageUrl: 'https://cdn.test/one' },
      { imageId: 'https://elsewhere.test/picture.png', imageUrl: 'https://cdn.test/two' },
      { imageId: `u/owner1/standalone/${file}`, imageUrl: '' }
    ]);
    expect(tiles).toEqual([{ itemId: `image:${file}`, url: 'https://cdn.test/one', label: 'Image 1', alt: 'Your saved image 1', kind: 'image' }]);
  });
});

describe('targets and words', () => {
  it('lists named characters and places only', () => {
    const d = doc((x) => {
      x.cast = [{ id: 'c1', name: ' Pip ' }, { id: 'c2', name: '' }] as unknown as ComicDoc['cast'];
      x.places = [{ id: 'p1', name: 'Harbour steps' }] as unknown as ComicDoc['places'];
    });
    expect(targetsOf(d)).toEqual({ characters: [{ kind: 'character', id: 'c1', name: 'Pip' }], places: [{ kind: 'place', id: 'p1', name: 'Harbour steps' }] });
    expect(ownerOf({ kind: 'character', id: 'c1', name: 'Pip' })).toEqual({ kind: 'character', id: 'c1' });
    expect(ownerOf({ kind: 'style' })).toEqual({ kind: 'style' });
  });

  it('the toast says what was added, from where, and that it was free', () => {
    expect(adoptToastWords('your dragon', { kind: 'comic', title: 'Sky Lanterns' })).toBe('Added your dragon from “Sky Lanterns” · free');
    expect(adoptToastWords('Image 2', { kind: 'image' })).toBe('Added Image 2 from Images · free');
    expect(adoptToastWords('  ', { kind: 'this' })).toBe('Added your picture · free');
    expect(adoptToastWords('Page 2', { kind: 'this' })).toBe('Added page 2 · free');
    expect(adoptToastWords('An orange dragon', { kind: 'this' })).toBe('Added an orange dragon · free');
    expect(adoptToastWords('Ember’s sheet', { kind: 'this' })).toBe('Added Ember’s sheet · free');
  });

  it('"From:" names the source comic or Images, never an upload', () => {
    expect(fromLineOf(ref('x', { provenance: { kind: 'comic', projectId: 'sky', title: 'Sky Lanterns', item: 'comic:sky:u/a/p/sky/x' } }))).toBe('From: Sky Lanterns');
    expect(fromLineOf(ref('x', { provenance: { kind: 'image', item: 'image:f.webp' } }))).toBe('From: Images');
    expect(fromLineOf(ref('x', { provenance: { kind: 'upload' } }))).toBeNull();
    expect(fromLineOf(ref('x'))).toBeNull();
  });

  it('a Studio Original\'s crop says the book it came from; a preset\'s preview says Studio look (STY-5)', () => {
    expect(fromLineOf(ref('x', { provenance: { kind: 'original', key: 'glass-hills', title: 'West of the Glass Hills', item: 'original:glass-hills' } }))).toBe('From: West of the Glass Hills');
    // The kit's own title wins over whatever a stored copy says.
    expect(fromLineOf(ref('x', { provenance: { kind: 'original', key: 'harbor', title: 'Old words', item: 'original:harbor' } }))).toBe('From: The Harbor That Listened');
    expect(fromLineOf(ref('x', { provenance: { kind: 'preset', presetId: 'ligne-claire', item: 'preset:ligne-claire' } }))).toBe('From: Studio look');
  });

  it("a Studio Original's look: its item id and the toast's words; held books and unknown keys are not one", () => {
    expect(kitAdoptItem('glass-hills')).toEqual({ itemId: 'original:glass-hills', label: 'the look of West of the Glass Hills', key: 'glass-hills', title: 'West of the Glass Hills' });
    expect(kitAdoptItem('original:night-atlas')?.title).toBe('The Night Garden Atlas');
    expect(kitAdoptItem('tide')).toBeNull();
    expect(kitAdoptItem('original:bubble')).toBeNull();
    expect(kitAdoptItem('nope')).toBeNull();
    const kit = kitAdoptItem('glass-hills')!;
    expect(adoptToastWords(kit.label, { kind: 'this' })).toBe('Added the look of West of the Glass Hills · free');
    expect(alreadyThereWords(kit)).toBe('The look of West of the Glass Hills is already there.');
    expect(alreadyThereWords({ itemId: 'image:f.webp', label: 'A cat' })).toBe('That picture is already there.');
  });
});

describe('the Undo', () => {
  const item = 'comic:sky:u/owner1/p/sky/refs/lantern.webp';
  const adoptedCopy = ref('u/owner1/p/this-comic/refs/adopted.webp', { provenance: { kind: 'comic', projectId: 'sky', title: 'Sky Lanterns', item } });

  it('removes only the copies the adoption added, and gives the lead back', () => {
    const before = doc((d) => {
      d.style.refs = [ref('u/owner1/p/this-comic/refs/mine.webp')];
    });
    const undo = adoptUndoOf(before, item, { kind: 'style' });
    const after = { ...before, style: { ...before.style, lead: 'samples' as const, refs: [...before.style.refs, adoptedCopy, ref('u/owner1/p/this-comic/refs/later.webp')] } };
    expect(adoptUndoOps(after, undo)).toEqual([
      { op: 'ref_remove', owner: { kind: 'style' }, path: adoptedCopy.path },
      { op: 'style_lead', lead: null, strength: null }
    ]);
  });

  it('puts the look back as it was: no Exactly/Inspired it did not have, and an empty look empty again', () => {
    const before = doc((d) => {
      d.style.status = 'empty';
      delete d.style.strength;
    });
    const undo = adoptUndoOf(before, item, { kind: 'style' });
    const after = { ...before, style: { ...before.style, status: 'drafted' as const, lead: 'samples' as const, strength: 'exact' as const, refs: [adoptedCopy] } };
    expect(adoptUndoOps(after, undo)).toEqual([
      { op: 'ref_remove', owner: { kind: 'style' }, path: adoptedCopy.path },
      { op: 'style_lead', lead: null, strength: null },
      { op: 'style', patch: { status: 'empty' } }
    ]);
  });

  it('keeps the strength it had before, and a look locked since', () => {
    const before = doc((d) => {
      d.style.status = 'drafted';
      d.style.strength = 'inspired';
    });
    const undo = adoptUndoOf(before, item, { kind: 'style' });
    const after = { ...before, style: { ...before.style, status: 'locked' as const, lead: 'samples' as const, strength: 'exact' as const, refs: [adoptedCopy] } };
    expect(adoptUndoOps(after, undo)).toEqual([
      { op: 'ref_remove', owner: { kind: 'style' }, path: adoptedCopy.path },
      { op: 'style_lead', lead: null, strength: 'inspired' }
    ]);
  });

  it('leaves a lead that was there before, and a copy that was already there', () => {
    const before = doc((d) => {
      d.style.lead = 'samples';
      d.style.refs = [adoptedCopy];
    });
    const undo = adoptUndoOf(before, item, { kind: 'style' });
    expect(adoptUndoOps(before, undo)).toEqual([]);
  });

  it('on a character removes its copy only', () => {
    const before = doc((d) => {
      d.cast = [{ id: 'c1', name: 'Pip', refs: [] }] as unknown as ComicDoc['cast'];
    });
    const owner = { kind: 'character' as const, id: 'c1' };
    const undo = adoptUndoOf(before, item, owner);
    const after = doc((d) => {
      d.cast = [{ id: 'c1', name: 'Pip', refs: [adoptedCopy] }] as unknown as ComicDoc['cast'];
      d.style.lead = 'samples';
    });
    expect(adoptUndoOps(after, undo)).toEqual([{ op: 'ref_remove', owner, path: adoptedCopy.path }]);
    expect(adoptUndoOps(null, undo)).toEqual([]);
  });
});

describe("the Undo of a Studio Original's look (STY-5)", () => {
  it('takes back exactly its crops, the lead, the Inspired it set and the empty look; the server re-measures', () => {
    const before = doc((d) => {
      d.style.status = 'empty';
      d.style.refs = [ref('u/owner1/p/this-comic/refs/mine.webp')];
    });
    const undo = adoptUndoOf(before, 'original:harbor', { kind: 'style' });
    const crop = (i: number) => ref(`u/owner1/p/this-comic/ref/kit-${i}.webp`, { provenance: { kind: 'original', key: 'harbor', title: 'The Harbor That Listened', item: 'original:harbor' } });
    const after = { ...before, style: { ...before.style, status: 'drafted' as const, lead: 'samples' as const, strength: 'inspired' as const, refs: [...before.style.refs, crop(1), crop(2)] } };
    expect(adoptUndoOps(after, undo)).toEqual([
      { op: 'ref_remove', owner: { kind: 'style' }, path: crop(1).path },
      { op: 'ref_remove', owner: { kind: 'style' }, path: crop(2).path },
      { op: 'style_lead', lead: null, strength: null },
      { op: 'style', patch: { status: 'empty' } }
    ]);
  });
});

describe('the Undo of a look that replaced another (one Library look at a time)', () => {
  const STYLE = { kind: 'style' } as const;
  let n = 0;
  /** A Studio Original's crop as the server saves it (a new path each adoption). */
  const crop = (key: string, title: string) =>
    ref(`u/owner1/p/this-comic/ref/${key}-${++n}.webp`, { role: 'inspiration', addedBy: 'library', provenance: { kind: 'original', key, title, item: `original:${key}` } });
  const presetArt = (presetId: string) => ref(`u/owner1/p/this-comic/ref/${presetId}-${++n}.webp`, { role: 'inspiration', addedBy: 'library', provenance: { kind: 'preset', presetId, item: `preset:${presetId}` } });
  const mine = ref('u/owner1/p/this-comic/refs/mine.webp');
  /** What the server does on library_use of a look: the other Library look's pictures make way, this one's join. */
  const adopted = (d: ComicDoc, added: RefAsset[], lead = d.style.lead === 'samples' ? {} : { lead: 'samples' as const, strength: 'inspired' as const }): ComicDoc => ({
    ...d,
    style: { ...d.style, ...lead, refs: [...d.style.refs.filter((r) => r.provenance?.kind !== 'original' && r.provenance?.kind !== 'preset'), ...added] }
  });

  it('A then B: the Undo takes B away, leaves the lead to A, and names A to adopt again', () => {
    const a = [crop('harbor', 'The Harbor That Listened'), crop('harbor', 'The Harbor That Listened')];
    const withA = doc((d) => {
      d.style = { ...d.style, status: 'drafted', lead: 'samples', strength: 'inspired', refs: a };
    });
    expect(replacedLookOf(withA, 'original:fox')).toEqual({ itemId: 'original:harbor', title: 'The Harbor That Listened' });
    const undo = adoptUndoOf(withA, 'original:fox', STYLE);
    expect(undo).toMatchObject({ replaced: 'original:harbor', replacedTitle: 'The Harbor That Listened', ledBefore: true });
    const b = [crop('fox', 'The Fox Who Borrowed Tomorrow'), crop('fox', 'The Fox Who Borrowed Tomorrow')];
    const withB = adopted(withA, b);
    expect(adoptUndoOps(withB, undo)).toEqual(b.map((r) => ({ op: 'ref_remove', owner: STYLE, path: r.path })));
    expect(adoptUndoReadopt(withB, undo)).toBe('original:harbor');
    // Adopting A again keeps a lead that is on, and led at Inspired before: nothing more to put back.
    expect(adoptUndoLeadAfter(undo)).toEqual([]);
  });

  it('a preset then a Studio Original: the Undo names the preset to adopt again; Exactly comes back after it', () => {
    const withPreset = doc((d) => {
      d.style = { ...d.style, status: 'drafted', presetId: 'noir-ink', lead: 'samples', strength: 'exact', refs: [presetArt('noir-ink')] };
    });
    const undo = adoptUndoOf(withPreset, 'original:fox', STYLE);
    expect(undo).toMatchObject({ replaced: 'preset:noir-ink', replacedTitle: 'Noir ink', strengthBefore: 'exact' });
    const withB = adopted(withPreset, [crop('fox', 'The Fox Who Borrowed Tomorrow')]);
    expect(adoptUndoReadopt(withB, undo)).toBe('preset:noir-ink');
    // The preset's picture leads at Inspired when it is adopted again: the person's Exactly goes back.
    expect(adoptUndoLeadAfter(undo)).toEqual([{ op: 'style_lead', lead: 'samples', strength: 'exact' }]);
  });

  it('a look that was in Style without leading: the lead goes back off after it is adopted again', () => {
    const withA = doc((d) => {
      d.style = { ...d.style, status: 'drafted', strength: 'exact', refs: [crop('harbor', 'The Harbor That Listened')] };
    });
    const undo = adoptUndoOf(withA, 'original:fox', STYLE);
    const b = crop('fox', 'The Fox Who Borrowed Tomorrow');
    const withB = adopted(withA, [b]);
    expect(adoptUndoOps(withB, undo)).toEqual([
      { op: 'ref_remove', owner: STYLE, path: b.path },
      { op: 'style_lead', lead: null, strength: 'exact' }
    ]);
    expect(adoptUndoReadopt(withB, undo)).toBe('original:harbor');
    expect(adoptUndoLeadAfter(undo)).toEqual([{ op: 'style_lead', lead: null, strength: 'exact' }]);
  });

  it('the Undo carries how A sat in Style, and the lead after it is read as it is when Undo is tapped', () => {
    const a = crop('harbor', 'The Harbor That Listened');
    const withA = doc((d) => {
      d.style = { ...d.style, status: 'drafted', lead: 'samples', strength: 'exact', refs: [mine, { ...a, dhash: 'abcd', best: true }] };
    });
    const undo = adoptUndoOf(withA, 'original:fox', STYLE);
    expect(undo.restore).toEqual({ pictures: [{ dhash: 'abcd', at: 1, best: true }] });
    const withB = adopted(withA, [crop('fox', 'The Fox Who Borrowed Tomorrow')]);
    // Still leading: Exactly again (a preset's picture would have made it Inspired; that is the adoption's to give back).
    expect(adoptUndoLeadAfter(undo, withB)).toEqual([{ op: 'style_lead', lead: 'samples', strength: 'exact' }]);
    expect(adoptUndoLeadAfter(undo, { ...withB, style: { ...withB.style, strength: 'inspired' } })).toEqual([{ op: 'style_lead', lead: 'samples', strength: 'exact' }]);
    // Turned off since (in Style, or by the Director): it stays off, at the strength it had before the adoption.
    const { lead: _lead, ...unled } = withB.style;
    expect(adoptUndoLeadAfter(undo, { ...withB, style: { ...unled, strength: 'inspired' } })).toEqual([{ op: 'style_lead', lead: null, strength: 'exact' }]);
    // No Library look replaced: nothing to carry.
    expect(adoptUndoOf(doc((d) => (d.style = { ...d.style, refs: [mine] })), 'original:fox', STYLE).restore).toBeUndefined();
  });

  it('no Library look before: nothing to adopt again, and the drawings and the lead are exactly as they were', () => {
    const before = doc((d) => {
      d.style = { ...d.style, status: 'drafted', lead: 'samples', strength: 'exact', refs: [mine] };
    });
    expect(replacedLookOf(before, 'original:fox')).toBeUndefined();
    const undo = adoptUndoOf(before, 'original:fox', STYLE);
    expect(undo.replaced).toBeUndefined();
    const b = crop('fox', 'The Fox Who Borrowed Tomorrow');
    const withB = adopted(before, [b]);
    const ops = adoptUndoOps(withB, undo);
    expect(ops).toEqual([{ op: 'ref_remove', owner: STYLE, path: b.path }]);
    expect(adoptUndoReadopt(withB, undo)).toBeUndefined();
    expect(applyOps(withB, ops).style).toEqual(before.style);
  });

  it('nothing is adopted again once the person moved on: B already gone, or A back some other way', () => {
    const withA = doc((d) => {
      d.style = { ...d.style, status: 'drafted', lead: 'samples', strength: 'inspired', refs: [crop('harbor', 'The Harbor That Listened')] };
    });
    const undo = adoptUndoOf(withA, 'original:fox', STYLE);
    const withB = adopted(withA, [crop('fox', 'The Fox Who Borrowed Tomorrow')]);
    expect(adoptUndoReadopt({ ...withB, style: { ...withB.style, refs: [] } }, undo)).toBeUndefined();
    expect(adoptUndoReadopt({ ...withB, style: { ...withB.style, refs: [...withB.style.refs, crop('harbor', 'The Harbor That Listened')] } }, undo)).toBeUndefined();
    expect(adoptUndoReadopt(null, undo)).toBeUndefined();
  });

  it('only a Library look makes way: a picture from another comic, the same look again, or a character replaces nothing', () => {
    const withA = doc((d) => {
      d.style = { ...d.style, status: 'drafted', lead: 'samples', refs: [crop('harbor', 'The Harbor That Listened')] };
    });
    expect(adoptUndoOf(withA, 'comic:sky:u/owner1/p/sky/refs/lantern.webp', STYLE).replaced).toBeUndefined();
    expect(adoptUndoOf(withA, 'original:harbor', STYLE).replaced).toBeUndefined();
    expect(adoptUndoOf(withA, 'original:fox', { kind: 'character', id: 'c1' }).replaced).toBeUndefined();
    expect(adoptUndoLeadAfter(adoptUndoOf(withA, 'original:fox', { kind: 'character', id: 'c1' }))).toEqual([]);
  });
});

describe('latestSourceNote', () => {
  const note = (id: string, itemId: string): SourceNoteCard => ({ type: 'source_note', id, code: 'photo_as_style', offer: 'likeness', itemId });
  const msg = (id: string, cards: SourceNoteCard[]): Msg => ({ id, role: 'assistant', text: 'x', at: 1, cards });

  it('finds the newest note about this picture from the message index the tap went out at', () => {
    const d = doc((x) => {
      x.conversation = [msg('m1', [note('n_old', 'image:a.webp')]), msg('m2', [note('n_other', 'image:b.webp')]), msg('m3', [note('n_new', 'image:a.webp')])];
    });
    expect(latestSourceNote(d, 'image:a.webp')?.id).toBe('n_new');
    expect(latestSourceNote(d, 'image:a.webp', 3)).toBeNull();
    expect(latestSourceNote(d, 'image:b.webp', 1)?.id).toBe('n_other');
    expect(latestSourceNote(null, 'image:a.webp')).toBeNull();
  });
});

describe('the grid', () => {
  it('2 columns on a phone, 3 held sideways or on a tablet, 4 on a desktop', () => {
    expect(sheetColumnsFor(formFactorFor({ w: 320, h: 640, coarse: true }))).toBe(2);
    expect(sheetColumnsFor(formFactorFor({ w: 852, h: 393, coarse: true }))).toBe(3);
    expect(sheetColumnsFor(formFactorFor({ w: 768, h: 1024, coarse: true }))).toBe(3);
    expect(sheetColumnsFor(formFactorFor({ w: 1440, h: 900 }))).toBe(4);
  });

  it('arrow keys move by one and by a row, stop at the ends, and mirror right to left', () => {
    expect(gridStep('ArrowRight', 0, 5, 2, false)).toBe(1);
    expect(gridStep('ArrowRight', 0, 5, 2, true)).toBe(0);
    expect(gridStep('ArrowLeft', 1, 5, 2, true)).toBe(2);
    expect(gridStep('ArrowDown', 3, 5, 2, false)).toBe(4);
    expect(gridStep('ArrowUp', 1, 5, 2, false)).toBe(0);
    expect(gridStep('End', 0, 5, 2, false)).toBe(4);
    expect(gridStep('Home', 4, 5, 2, false)).toBe(0);
    expect(gridStep('a', 0, 5, 2, false)).toBeNull();
    expect(gridStep('ArrowRight', 0, 0, 2, false)).toBeNull();
  });
});
