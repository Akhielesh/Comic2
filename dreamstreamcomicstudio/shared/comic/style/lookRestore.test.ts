// An Undo putting back a Library look another one replaced (style-from-drawings.md § Undo when one look replaced
// another): the snapshot it carries (lookRestoreOf) and the ops that put the new pictures where the old ones were
// (restorePlacementOps), on synthetic docs.
import { describe, expect, it } from 'vitest';
import type { ComicDoc, RefAsset, StyleOriginalLook, StyleTrait } from '../doc';
import { applyOps, type DocOp } from '../ops';
import { LOOK_RESTORE_MAX, lookRestoreOf, restorePlacementOps } from './lookRestore';

const own = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 100, h: 100, photo: false, addedBy: 'user', ...extra });
const crop = (path: string, dhash: string, extra: Partial<RefAsset> = {}): RefAsset => ({
  ...own(path, extra),
  dhash,
  addedBy: 'library',
  role: 'inspiration',
  provenance: { kind: 'original', key: 'harbor', title: 'Harbor', item: 'original:harbor' }
});
const preview = (path: string, dhash: string, extra: Partial<RefAsset> = {}): RefAsset => ({
  ...own(path, extra),
  dhash,
  addedBy: 'library',
  role: 'inspiration',
  provenance: { kind: 'preset', presetId: 'noir-ink' }
});

const docOf = (refs: RefAsset[], original?: Partial<StyleOriginalLook>): Pick<ComicDoc, 'style'> =>
  ({
    style: {
      status: 'drafted',
      refs,
      options: [],
      lead: 'samples',
      strength: 'exact',
      ...(original ? { profile: { v: 1, key: 'k', status: 'measured', at: 1, samples: [], bands: {}, centre: {}, palette: [], original } } : {})
    }
  }) as unknown as Pick<ComicDoc, 'style'>;

const harborLook = (traits: StyleOriginalLook['traits'], extra: Partial<StyleOriginalLook> = {}): Partial<StyleOriginalLook> => ({ key: 'harbor', title: 'Harbor', traits, ...extra });

describe('lookRestoreOf (read before the tap that replaces the look)', () => {
  it('each picture of the look: its index in Style, its bytes, its star and hide; the person’s own drawings are not part of it', () => {
    const doc = docOf([crop('c2', 'bbbb', { best: true }), own('d1'), crop('c1', 'aaaa', { hidden: true }), own('d2')]);
    expect(lookRestoreOf(doc, 'original:harbor')).toEqual({
      pictures: [
        { dhash: 'bbbb', at: 0, best: true },
        { dhash: 'aaaa', at: 2, hidden: true }
      ]
    });
    expect(lookRestoreOf(doc, 'original:fox')).toBeUndefined();
    expect(lookRestoreOf(docOf([own('d1')]), 'original:harbor')).toBeUndefined();
  });

  it('a preset’s picture is known by its item id too', () => {
    expect(lookRestoreOf(docOf([own('d1'), preview('p1', 'cccc')]), 'preset:noir-ink')).toEqual({ pictures: [{ dhash: 'cccc', at: 1 }] });
  });

  it('a Studio Original’s Look card corrections and mix ride along, only for the same kit; rows left as read do not', () => {
    const traits: StyleTrait[] = [
      { id: 'o-harbor-lines', axis: 'lines', value: 'thin ink', alts: ['a', 'b', 'c'], conf: 1, choice: 1, from: 'original' },
      { id: 'o-harbor-colour', axis: 'colour', value: 'teal', alts: [], conf: 1, custom: '  soft grey washes ', from: 'original' },
      { id: 'o-harbor-fill', axis: 'fill', value: 'flat', alts: [], conf: 1, off: true, from: 'original' },
      { id: 'o-harbor-faces', axis: 'faces', value: 'round', alts: [], conf: 1, from: 'original' }
    ];
    const doc = docOf([crop('c1', 'aaaa')], harborLook(traits, { mix: { colour: 'samples' }, mixedAt: 42 }));
    expect(lookRestoreOf(doc, 'original:harbor')).toEqual({
      pictures: [{ dhash: 'aaaa', at: 0 }],
      traits: [
        { axis: 'lines', choice: 1 },
        { axis: 'colour', custom: 'soft grey washes' },
        { axis: 'fill', off: true }
      ],
      mix: { colour: 'samples' },
      mixedAt: 42
    });
    // Another kit's look on the profile: nothing of it is carried.
    const other = docOf([crop('c1', 'aaaa')], { ...harborLook(traits, { mix: { colour: 'samples' } }), key: 'fox' });
    expect(lookRestoreOf(other, 'original:harbor')).toEqual({ pictures: [{ dhash: 'aaaa', at: 0 }] });
  });

  it('carries at most LOOK_RESTORE_MAX pictures', () => {
    const many = Array.from({ length: LOOK_RESTORE_MAX.pictures + 3 }, (_, i) => crop(`c${i}`, `a${i}aa`));
    expect(lookRestoreOf(docOf(many), 'original:harbor')?.pictures).toHaveLength(LOOK_RESTORE_MAX.pictures);
  });
});

describe('restorePlacementOps (the server places the new pictures)', () => {
  const order = (doc: Pick<ComicDoc, 'style'>) => doc.style.refs.map((r) => r.path);

  it('the new pictures (added at the end) go back to where the old ones were, matched by their bytes, starred and hidden again', () => {
    const was = docOf([crop('c2', 'bbbb', { best: true }), own('d1'), crop('c1', 'aaaa', { hidden: true }), own('d2')]);
    const restore = lookRestoreOf(was, 'original:harbor')!;
    // After another look replaced it and its Undo took that one away: the person's drawings, then the new files at the end
    // (cut in the kit's order: the bytes of c1 first).
    const added = [crop('n1', 'aaaa'), crop('n2', 'bbbb')];
    const now = docOf([own('d1'), own('d2'), ...added]);
    const ops = restorePlacementOps(now, restore, added);
    const after = applyOps(now as ComicDoc, ops);
    expect(order(after)).toEqual(['n2', 'd1', 'n1', 'd2']);
    expect(after.style.refs.find((r) => r.path === 'n2')?.best).toBe(true);
    expect(after.style.refs.find((r) => r.path === 'n1')?.hidden).toBe(true);
  });

  it('a star given to another picture since stays: the look’s picture is not starred over it', () => {
    const restore = lookRestoreOf(docOf([own('d1'), crop('c1', 'aaaa', { best: true })]), 'original:harbor')!;
    const added = [crop('n1', 'aaaa')];
    const now = docOf([own('d1', { best: true }), ...added]);
    const ops = restorePlacementOps(now, restore, added);
    expect(ops.some((op) => op.op === 'style_sample' && 'best' in op)).toBe(false);
    expect(ops).toEqual([]);
  });

  it('pictures whose bytes no longer match are placed in order; an index past the end lands last; nothing moves that is in place', () => {
    const restore = { pictures: [{ dhash: 'zzzz', at: 0 }, { at: 9 }] };
    const added = [crop('n1', 'aaaa'), crop('n2', 'bbbb')];
    const now = docOf([own('d1'), ...added]);
    const ops: DocOp[] = restorePlacementOps(now, restore, added);
    expect(order(applyOps(now as ComicDoc, ops))).toEqual(['n1', 'd1', 'n2']);
    expect(restorePlacementOps(docOf([...added]), { pictures: [{ dhash: 'aaaa', at: 0 }, { dhash: 'bbbb', at: 1 }] }, added)).toEqual([]);
  });

  it('a picture not in Style (the add was refused) is not moved', () => {
    const added = [crop('n1', 'aaaa')];
    expect(restorePlacementOps(docOf([own('d1')]), { pictures: [{ dhash: 'aaaa', at: 0 }] }, added)).toEqual([]);
  });
});
