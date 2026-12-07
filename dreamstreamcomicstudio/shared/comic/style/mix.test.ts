// A Studio Original's look, alone or mixed with the person's own drawings (STY-5; style-from-drawings.md § Studio
// Originals as looks): which source each trait follows, the merged view the pages read, the bands per source, the
// words the pages are told, and the free, undoable swap. Synthetic drawings; the kit is the bundled harbor look.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc, type RefAsset, type StyleFingerprint, type StyleProfile, type StyleTrait } from '../doc';
import { applyOp, CLIENT_PATCHABLE_OPS, INVERTIBLE_OPS, SERVER_ONLY_OPS } from '../ops';
import { inverseOps, isUndoable } from '../undo';
import { ORIGINAL_STYLE_KITS, originalLookOf } from '../originalStyles';
import { STYLE_MEASURES, bandsOf, centreOf } from './fingerprint';
import { AXIS_MEASURES, MIX_DEFAULT, isLibraryLook, kitFps, kitKeyOf, kitOnly, libraryLookLed, lookProfileOf, mixedOf, originalMeasures, traitSource } from './mix';
import { samplesSpec } from './samplesSpec';
import { hasRead, profileLine } from './traits';

const KIT = ORIGINAL_STYLE_KITS.harbor;
const fp = (over: Partial<StyleFingerprint> = {}): StyleFingerprint => ({
  strokeW: 0.02, strokeVar: 0.5, lineDark: 0.9, textureHf: 0.1, shadingLf: 0.02, edgeDensity: 0.04, detail: 0.2,
  chroma: 0.2, satMean: 0.15, whiteSpace: 0.8, screentone: 0, palette: ['#202020', '#e04040'], ...over
});
const trait = (id: string, axis: StyleTrait['axis'], value: string): StyleTrait => ({ id, axis, value, alts: ['another way'], conf: 0.8 });

/** The person's drawings, measured (and read when `read`). */
const handProfile = (read = false): StyleProfile => {
  const f = fp();
  const centre = centreOf([f]);
  const bands = Object.fromEntries(STYLE_MEASURES.map((k) => [k, [f[k], f[k]]])) as StyleProfile['bands'];
  return {
    v: 1, key: 'k1', status: read ? 'read' : 'measured', at: 10, samples: ['d1.png'], bands, centre, palette: f.palette,
    ...(read
      ? {
          readKey: 'k1', readPaths: ['d1.png'], medium: 'marker_crayon', finish: 'naive', colour: 'full', summary: 'Wobbly marker drawings.', never: ['shading'],
          traits: [trait('t_lines', 'lines', 'thick wobbly marker outlines'), trait('t_faces', 'faces', 'dot eyes'), trait('t_colour', 'colour', 'bright flat fills')]
        }
      : {})
  } as StyleProfile;
};
const kitOnlyProfile = (): StyleProfile => ({ ...handProfile(), key: 'kit', samples: [], original: originalLookOf(KIT) });
const mixed = (read = false): StyleProfile => ({ ...handProfile(read), original: originalLookOf(KIT) });
const docWith = (profile: StyleProfile | undefined): ComicDoc => {
  const d = createEmptyDoc('doc_mix', 'Mix', 1);
  d.style = { ...d.style, lead: 'samples', strength: 'inspired', profile };
  return d;
};

describe('which source each trait follows', () => {
  it('no kit: the drawings; only the kit: the Original; mixed: the hand from the drawings, colour, fill and texture from the Original', () => {
    expect(traitSource(handProfile(), 'colour')).toBe('samples');
    for (const axis of ['lines', 'colour', 'faces'] as const) expect(traitSource(kitOnlyProfile(), axis)).toBe('original');
    const m = mixed();
    for (const axis of ['lines', 'faces', 'bodies', 'shapes', 'space', 'detail'] as const) expect(traitSource(m, axis)).toBe('samples');
    for (const axis of ['colour', 'fill', 'texture'] as const) expect(traitSource(m, axis)).toBe('original');
    expect(MIX_DEFAULT.colour).toBe('original');
    expect(kitOnly(kitOnlyProfile())).toBe(true);
    expect(mixedOf(m)).toBe(true);
    expect(mixedOf(handProfile())).toBe(false);
    expect(kitKeyOf(docWith(m))).toBe('harbor');
    expect(kitKeyOf(docWith(handProfile()))).toBeUndefined();
  });

  it('the Original leads exactly the measures of its axes; a swap moves them', () => {
    expect(originalMeasures(handProfile())).toEqual([]);
    expect(originalMeasures(mixed()).sort()).toEqual([...AXIS_MEASURES.colour!, ...AXIS_MEASURES.fill!, ...AXIS_MEASURES.texture!].sort());
    const swapped = { ...mixed(), original: { ...originalLookOf(KIT), mix: { colour: 'samples' as const, lines: 'original' as const } } };
    expect(originalMeasures(swapped)).toEqual(expect.arrayContaining(['strokeW', 'shadingLf']));
    expect(originalMeasures(swapped)).not.toContain('chroma');
    // Every measure is in exactly one axis.
    const all = Object.values(AXIS_MEASURES).flat();
    expect([...all].sort()).toEqual([...STYLE_MEASURES].sort());
  });
});

describe('the merged look (lookProfileOf, the one view the pages read)', () => {
  it('no kit: the profile itself, untouched', () => {
    const p = handProfile(true);
    expect(lookProfileOf(p)).toBe(p);
    expect(lookProfileOf(undefined)).toBeUndefined();
  });

  it('only the kit: its words, measures and palette, the traits tagged Original; the raw status stands', () => {
    const raw = kitOnlyProfile();
    const view = lookProfileOf(raw);
    expect(hasRead(view)).toBe(true);
    expect(view.readKey).toBe('original:harbor');
    expect(view).toMatchObject({ medium: KIT.profile.medium, finish: KIT.profile.finish, colour: KIT.profile.colour, summary: KIT.profile.summary });
    expect(view.traits!.every((t) => t.from === 'original')).toBe(true);
    expect(view.palette).toEqual(KIT.profile.palette.slice(0, 8));
    for (const m of STYLE_MEASURES) expect(view.centre[m]).toBe(KIT.fp[m]);
    expect(raw.status).toBe('measured');
    expect(profileLine(view)).not.toBe('');
  });

  it('mixed, drawings not read yet: the hand rows stay with the drawings (their measures speak), the rest from the Original', () => {
    const view = lookProfileOf(mixed());
    const axes = view.traits!.map((t) => t.axis);
    for (const hand of ['lines', 'faces', 'bodies', 'shapes'] as const) expect(axes).not.toContain(hand);
    for (const t of view.traits!) expect(t.from).toBe('original');
    expect(view.medium).toBe(KIT.profile.medium);
    expect(view.palette).toEqual(KIT.profile.palette.slice(0, 8));
    // Centre per source: colour from the Original, lines from the drawings.
    expect(view.centre.chroma).toBe(KIT.fp.chroma);
    expect(view.centre.strokeW).toBe(fp().strokeW);
  });

  it('mixed with a read: each row from its source, tagged; never is both; the summary the drawings own', () => {
    const view = lookProfileOf(mixed(true));
    const lines = view.traits!.find((t) => t.axis === 'lines')!;
    const colour = view.traits!.find((t) => t.axis === 'colour')!;
    expect(lines).toMatchObject({ id: 't_lines', value: 'thick wobbly marker outlines' });
    expect(lines.from).toBeUndefined();
    expect(colour.from).toBe('original');
    expect(colour.id).toBe('o-harbor-colour');
    expect(view.never).toEqual(expect.arrayContaining(['shading', ...KIT.profile.never.slice(0, 1)]));
    expect(view.summary).toBe('Wobbly marker drawings.');
    expect(view.readKey).toBe('k1');
  });

  it('a swap: colour back to the drawings takes the read’s row; a row only the other source has is not borrowed once chosen', () => {
    const base = mixed(true);
    const swapped: StyleProfile = { ...base, original: { ...base.original!, mix: { colour: 'samples', fill: 'samples' } } };
    const view = lookProfileOf(swapped);
    expect(view.traits!.find((t) => t.axis === 'colour')).toMatchObject({ id: 't_colour' });
    // The drawings have no fill row and the person chose the drawings for it: no row (the measures speak).
    expect(view.traits!.find((t) => t.axis === 'fill')).toBeUndefined();
    expect(view.palette).toEqual(base.palette);
  });
});

describe('bands per source', () => {
  it('the measures the Original leads take their band from its crops; the rest from the drawings', () => {
    const hand = [fp(), fp({ strokeW: 0.03, chroma: 0.25 })];
    const kit = kitFps(originalLookOf(KIT));
    expect(kit).toHaveLength(KIT.crops.length);
    const measures = originalMeasures(mixed());
    const both = bandsOf(hand, { fps: kit, measures });
    expect(both.chroma).toEqual(bandsOf(kit).chroma);
    expect(both.textureHf).toEqual(bandsOf(kit).textureHf);
    expect(both.strokeW).toEqual(bandsOf(hand).strokeW);
    expect(both.whiteSpace).toEqual(bandsOf(hand).whiteSpace);
    // No second source: exactly the drawings' bands.
    expect(bandsOf(hand, { fps: [], measures })).toEqual(bandsOf(hand));
    // A kit with no crop prints stands as its centre.
    expect(kitFps({ centre: KIT.fp, palette: ['#000000'] })).toHaveLength(1);
  });
});

describe('the words the pages are told', () => {
  it('only the kit: the STYLE SOURCES at either strength, never "the artist’s own drawings"', () => {
    const view = lookProfileOf(kitOnlyProfile());
    for (const strength of ['inspired', 'exact'] as const) {
      const s = samplesSpec(view, { strength, sourcesOnly: true });
      expect(s.spec).toContain('the STYLE SOURCES');
      expect(s.spec).not.toMatch(/ARTIST'S OWN/);
    }
    // Without the option, an exact look still speaks of the drawings (today's words, unchanged).
    expect(samplesSpec(handProfile(true), { strength: 'exact' }).spec).toContain("THE ARTIST'S OWN DRAWINGS");
  });

  it('mixed, exact: the hand is the drawings’, and the rows from the Original say so', () => {
    const s = samplesSpec(lookProfileOf(mixed(true)), { strength: 'exact' });
    expect(s.spec).toContain("THE ARTIST'S OWN DRAWINGS");
    expect(s.spec).toMatch(/colour[^.;]* as in the STYLE SOURCES/);
    expect(s.spec.split(/\s+/).length).toBeLessThanOrEqual(120);
  });
});

describe('style_mix (free, undoable)', () => {
  it('is a client op with an exact inverse', () => {
    expect(CLIENT_PATCHABLE_OPS.has('style_mix')).toBe(true);
    expect(INVERTIBLE_OPS.has('style_mix')).toBe(true);
    expect(SERVER_ONLY_OPS).not.toContain('style_mix');
  });

  it('swaps one row, sets it back to the default, answers "Mix them"; Undo puts each back exactly', () => {
    const doc = docWith(mixed(true));
    for (const op of [
      { op: 'style_mix', axis: 'colour', from: 'samples' },
      { op: 'style_mix', axis: 'lines', from: 'original' },
      { op: 'style_mix', confirmed: true, at: 50 }
    ] as const) {
      const after = applyOp(doc, op);
      expect(after).not.toBe(doc);
      expect(applyOp(after, inverseOps(doc, [op])[0])).toEqual(doc);
    }
    const swapped = applyOp(doc, { op: 'style_mix', axis: 'colour', from: 'samples' });
    expect(traitSource(swapped.style.profile, 'colour')).toBe('samples');
    const back = applyOp(swapped, { op: 'style_mix', axis: 'colour', from: null });
    expect(back.style.profile!.original!.mix).toBeUndefined();
    expect(applyOp(swapped, inverseOps(swapped, [{ op: 'style_mix', axis: 'colour', from: null }])[0])).toEqual(swapped);
    const confirmed = applyOp(doc, { op: 'style_mix', confirmed: true, at: 50 });
    expect(confirmed.style.profile!.original!.mixedAt).toBe(50);
    const cleared = applyOp(confirmed, { op: 'style_mix', confirmed: false });
    expect(applyOp(cleared, inverseOps(confirmed, [{ op: 'style_mix', confirmed: false }])[0])).toEqual(confirmed);
    // No kit: nothing to change.
    const plain = docWith(handProfile(true));
    expect(applyOp(plain, { op: 'style_mix', axis: 'colour', from: 'samples' })).toBe(plain);
  });

  it('style_trait corrects a row of the Original’s look too; Undo is exact', () => {
    const doc = docWith(mixed(true));
    const op = { op: 'style_trait', id: 'o-harbor-colour', custom: 'muted sea greens' } as const;
    const after = applyOp(doc, op);
    expect(after.style.profile!.original!.traits.find((t) => t.id === 'o-harbor-colour')!.custom).toBe('muted sea greens');
    expect(lookProfileOf(after.style.profile)!.traits!.find((t) => t.axis === 'colour')!.custom).toBe('muted sea greens');
    expect(applyOp(after, inverseOps(doc, [op])[0])).toEqual(doc);
  });
});

describe('a Library look leads (libraryLookLed)', () => {
  const ref = (path: string, provenance?: RefAsset['provenance'], extra: Partial<RefAsset> = {}): RefAsset =>
    ({ path, source: 'upload', at: 1, ...(provenance ? { provenance } : {}), ...extra }) as RefAsset;
  const kitCrop = ref('u/a/p/b/ref/k1.webp', { kind: 'original', key: 'harbor', title: KIT.title, item: 'original:harbor' }, { role: 'inspiration' });
  const presetArt = ref('u/a/p/b/ref/p1.webp', { kind: 'preset', presetId: 'noir-ink', item: 'preset:noir-ink' }, { role: 'inspiration' });
  const own = ref('u/a/p/b/img/d1.png');
  const led = (refs: RefAsset[], edit: (d: ComicDoc) => void = () => undefined) => {
    const d = createEmptyDoc('p', 'Test');
    d.style = { ...d.style, refs, lead: 'samples', strength: 'inspired' };
    edit(d);
    return d;
  };

  it('only a Studio Original’s crops or a preset’s picture, leading, on a book that is not handmade', () => {
    expect(isLibraryLook(kitCrop)).toBe(true);
    expect(isLibraryLook(presetArt)).toBe(true);
    expect(isLibraryLook(own)).toBe(false);
    expect(libraryLookLed(led([kitCrop]))).toBe(true);
    expect(libraryLookLed(led([presetArt]))).toBe(true);
    // The person's own drawing in the set: theirs leads.
    expect(libraryLookLed(led([kitCrop, own]))).toBe(false);
    // A hidden drawing of theirs does not lead.
    expect(libraryLookLed(led([kitCrop, { ...own, hidden: true }]))).toBe(true);
    expect(libraryLookLed(led([kitCrop], (d) => (d.style.lead = undefined)))).toBe(false);
    expect(libraryLookLed(led([]))).toBe(false);
    expect(libraryLookLed(led([kitCrop], (d) => (d.handmade = { photos: [], pages: [] } as unknown as ComicDoc['handmade'])))).toBe(false);
  });

  it('taking a Library look’s picture out of Style is not undone by a plain re-add (it would come back as their own drawing)', () => {
    const doc = led([kitCrop, presetArt, own]);
    for (const r of [kitCrop, presetArt]) {
      const op = { op: 'ref_remove', owner: { kind: 'style' }, path: r.path } as const;
      expect(isUndoable(doc, [op])).toBe(false);
      expect(inverseOps(doc, [op])).toEqual([]);
    }
    // The person's own drawing comes back exactly, where it was.
    const mine = { op: 'ref_remove', owner: { kind: 'style' }, path: own.path } as const;
    expect(isUndoable(doc, [mine])).toBe(true);
    expect(inverseOps(doc, [mine])).toEqual([{ op: 'ref_add', owner: { kind: 'style' }, ref: own, index: 2 }]);
  });
});
