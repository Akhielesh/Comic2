// The Look card's model (style-from-drawings.md § The Look card), on synthetic comics and made-up traits: off unless the
// flag is on and the drawings lead; each state (measured, studying, read, failed, stale); the kids rows (Lines, Colours,
// Faces in a few words, no tune, no words); the crop of the drawing a trait was seen in; and the ops a tap writes.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc, RefAsset, StyleProfile, StyleTrait } from '../../../shared/comic/doc';
import { STYLE_MEASURES } from '../../../shared/comic/style/fingerprint';
import { quoteStyleReadOf } from '../../../shared/comic/style/readQuote';
import { profileKeyOf } from '../../../shared/comic/style/sampleSet';
import { makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { chipOp, cropOf, customWordsOf, groupLeadOps, kidsSpeech, LOOK_COPY, lookView, tuneOp } from './lookModel';

const ON: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true };
const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 1000, photo: false, ...extra });
const FOUR = ['u/style/d1.png', 'u/style/d2.png', 'u/style/d3.png', 'u/style/d4.png'].map((p) => drawing(p));
const KEY = profileKeyOf(FOUR);

const trait = (id: string, axis: StyleTrait['axis'], value: string, extra: Partial<StyleTrait> = {}): StyleTrait => ({ id, axis, value, alts: ['thin neat outlines', 'no outlines'], conf: 0.8, ...extra });
const measured = (key = KEY, extra: Partial<StyleProfile> = {}): StyleProfile => {
  const centre = Object.fromEntries(STYLE_MEASURES.map((k) => [k, 0.4])) as StyleProfile['centre'];
  const bands = Object.fromEntries(STYLE_MEASURES.map((k) => [k, [0.3, 0.5]])) as StyleProfile['bands'];
  return { v: 1, key, status: 'measured', at: 1, samples: FOUR.map((r) => r.path), bands, centre, palette: ['#d23c3c', '#2a5bd7', '#f6c344'], ...extra };
};
const read = (extra: Partial<StyleProfile> = {}): StyleProfile => ({
  ...measured(),
  status: 'read',
  readKey: KEY,
  readAt: 2,
  medium: 'marker_crayon',
  finish: 'naive',
  colour: 'full',
  traits: [
    trait('t_lines', 'lines', 'thick wobbly marker outlines', { evidence: { sample: 'u/style/d2.png', box: [100, 200, 300, 400] } }),
    trait('t_colour', 'colour', 'bright flat fills that go over the lines', { alts: ['soft pastel fills'] }),
    trait('t_faces', 'faces', 'dot eyes and a wide curve smile', { alts: ['big round eyes'] }),
    trait('t_space', 'space', 'lots of white paper around each figure', { alts: [] })
  ],
  never: ['shading', 'gradients'],
  ...extra
});
const comic = (style: Partial<ComicDoc['style']> = {}): ComicDoc =>
  makeSampleDoc((d) => {
    d.style = { ...d.style, status: 'drafted', refs: FOUR, lead: 'samples', ...style };
    d.pages = [];
  });
const view = (doc: ComicDoc, caps: StudioCaps = ON, kids = false) => lookView(doc, caps, { kids });

describe('lookView: when the card shows', () => {
  it('off with the flag off, with the words leading, on a handmade book or with no drawing of the hand', () => {
    expect(view(comic({ profile: read() }), DEFAULT_CAPS).on).toBe(false);
    expect(view(comic({ profile: read(), lead: undefined })).on).toBe(false);
    expect(view(comic({ profile: read(), refs: FOUR.map((r) => ({ ...r, role: 'inspiration' as const })) })).on).toBe(false);
    expect(view(comic({ profile: read() })).on).toBe(true);
  });
});

describe('lookView: the states', () => {
  it('measured: the price to read, "Measured from 4 drawings", no rows, titled "Your look" (never a second "Your drawings")', () => {
    const doc = comic({ profile: measured() });
    const v = view(doc);
    expect(v.state).toBe('measured');
    expect(v.from).toBe('Measured from 4 drawings');
    expect(v.name).toBe(LOOK_COPY.unnamed);
    expect(v.rows).toEqual([]);
    expect(v.words).toBe('');
    expect(v.readUsd).toBeGreaterThan(0);
    expect(v.readUsd).toBe(quoteStyleReadOf(doc).usd);
    expect(v.canRead).toBe(true);
    expect(v.palette).toEqual(['#d23c3c', '#2a5bd7', '#f6c344']);
  });

  it('no profile yet (the drawings just took the lead): not studied yet, and Read is offered', () => {
    const v = view(comic({ profile: undefined }));
    expect(v).toMatchObject({ state: 'measured', fresh: true, from: '4 drawings, not studied yet', palette: [], canRead: true });
    expect(view(comic({ profile: measured() })).fresh).toBe(false);
  });

  it('studying: the read is running; no Read button', () => {
    const v = view(comic({ profile: { ...measured(), status: 'reading' } }));
    expect(v.state).toBe('studying');
    expect(v.canRead).toBe(false);
  });

  it('read: rows in the read\'s order with the chips, the tune steps and the crop; free to see again', () => {
    const v = view(comic({ profile: read() }));
    expect(v.state).toBe('read');
    expect(v.readUsd).toBe(0);
    expect(v.canRead).toBe(false);
    expect(v.name).toBe('Marker & crayon');
    expect(v.from).toBe('Learned from 4 drawings');
    expect(v.rows.map((r) => r.label)).toEqual(['Lines', 'Colour', 'Faces', 'Space']);
    const lines = v.rows[0];
    expect(lines.chips).toEqual([
      { id: 'drawn', label: 'As drawn' },
      { id: 'alt0', label: 'thin neat outlines' },
      { id: 'alt1', label: 'no outlines' }
    ]);
    expect(lines.selected).toBe('drawn');
    expect(lines.tune).toEqual({ key: 'lines', less: 'Thinner', more: 'Bolder', value: 'same' });
    expect(lines.evidence?.n).toBe(2);
    expect(lines.evidence?.alt).toBe('Lines: thick wobbly marker outlines. From drawing 2');
    expect(v.rows[2].tune).toBeUndefined();
    expect(v.never).toEqual(['shading', 'gradients']);
    expect(v.words).toMatch(/^Marker & crayon/);
    expect(v.confirmed).toBe(false);
    expect(v.strength).toBe('exact');
  });

  it('read with corrections: the alternative picked, the person\'s own words and a struck trait', () => {
    const p = read();
    p.traits = [
      trait('t_lines', 'lines', 'thick wobbly marker outlines', { choice: 1 }),
      trait('t_colour', 'colour', 'bright flat fills', { custom: 'sunny felt-tip colour', alts: ['soft pastel fills'] }),
      trait('t_faces', 'faces', 'dot eyes', { off: true })
    ];
    const v = view(comic({ profile: p, tune: { lines: 1 } }));
    expect(v.rows[0]).toMatchObject({ selected: 'alt1', shown: 'no outlines', tune: { value: 'more' } });
    expect(v.rows[1]).toMatchObject({ selected: 'custom', shown: 'sunny felt-tip colour', custom: 'sunny felt-tip colour' });
    expect(v.rows[1].chips.at(-1)).toEqual({ id: 'custom', label: 'Your words: sunny felt-tip colour' });
    expect(v.rows[2].off).toBe(true);
  });

  it('a name the person gave wins; a confirmed read says so', () => {
    const v = view(comic({ profile: read({ name: 'Sunday markers', confirmedAt: 9 }) }));
    expect(v.name).toBe('Sunday markers');
    expect(v.nameEdited).toBe(true);
    expect(v.confirmed).toBe(true);
  });

  it('failed: measured words only, and Read again is offered at the price', () => {
    const v = view(comic({ profile: { ...measured(), status: 'failed' } }));
    expect(v.state).toBe('failed');
    expect(v.rows).toEqual([]);
    expect(v.canRead).toBe(true);
  });

  it('stale: the drawings changed since the read (a drawing added), the old words stay and Read again costs', () => {
    const doc = comic({ profile: read(), refs: [...FOUR, drawing('u/style/d5.png')] });
    const v = view(doc);
    expect(v.state).toBe('stale');
    expect(v.rows.length).toBe(4);
    expect(v.readUsd).toBeGreaterThan(0);
    expect(v.canRead).toBe(true);
    // The same set again (the new one hidden): read, and free.
    const back = comic({ profile: read(), refs: [...FOUR, drawing('u/style/d5.png', { hidden: true })] });
    expect(view(back).state).toBe('read');
  });

  it('few drawings: thin; two styles: the groups to pick from; published art: locked to inspired; photos or writing listed', () => {
    const two = [drawing('u/style/d1.png'), drawing('u/style/d2.png')];
    expect(view(comic({ refs: two, profile: measured(profileKeyOf(two)) })).thin).toBe(true);
    expect(view(comic({ profile: read() })).thin).toBe(false);

    const mixed = view(comic({ profile: read({ groups: [['u/style/d1.png', 'u/style/d2.png'], ['u/style/d3.png', 'u/style/d4.png']] }) })).mixed;
    expect(mixed?.map((g) => [g.index, g.paths.length, g.cover?.path])).toEqual([
      [1, 2, 'u/style/d1.png'],
      [2, 2, 'u/style/d3.png']
    ]);
    expect(view(comic({ profile: read({ groups: [['u/style/d1.png'], ['u/style/d2.png']], confirmedAt: 3 }) })).mixed).toBeNull();

    const pub = view(comic({ profile: read({ published: true }), strength: 'exact' }));
    expect(pub).toMatchObject({ published: true, strength: 'inspired', strengthLocked: true });

    const blocked = view(comic({ profile: read({ notDrawings: ['u/style/d3.png', 'u/style/gone.png'] }) })).blocked;
    expect(blocked.map((b) => [b.ref.path, b.n])).toEqual([['u/style/d3.png', 3]]);
  });
});

describe('lookView: after a pick, a leave-out or a failed read again', () => {
  const D = FOUR.map((r) => r.path);
  const twoStyles = () => read({ groups: [[D[0], D[1]], [D[2], D[3]]], readPaths: D });

  it('picking a style keeps the read: no question left, nothing to buy again, before and after the measure', () => {
    const picked = FOUR.map((r, i) => (i >= 2 ? { ...r, hidden: true as const } : r));
    const before = view(comic({ refs: picked, profile: twoStyles() }));
    expect(before).toMatchObject({ state: 'read', mixed: null, readUsd: 0, canRead: false, learned: true });
    // The measure that follows: the profile is of the two left, and what was read of them stays.
    const kept = profileKeyOf(picked.filter((r) => !r.hidden));
    const after = view(comic({ refs: picked, profile: { ...twoStyles(), key: kept, samples: [D[0], D[1]] } }));
    expect(after).toMatchObject({ state: 'read', mixed: null, readUsd: 0 });
    expect(after.rows).toHaveLength(4);
  });

  it('one drawing left out is free too; a drawing the read never saw still costs', () => {
    const out = view(comic({ refs: FOUR.map((r, i) => (i === 3 ? { ...r, hidden: true as const } : r)), profile: read({ readPaths: D }) }));
    expect(out).toMatchObject({ state: 'read', readUsd: 0 });
    const added = view(comic({ refs: [...FOUR, drawing('u/style/d5.png')], profile: read({ readPaths: D }) }));
    expect(added.state).toBe('stale');
    expect(added.readUsd).toBeGreaterThan(0);
  });

  it('a failed read after an earlier one keeps showing what was learned, and offers Read again', () => {
    // A drawing was added, and reading the new set did not finish: the earlier read's words still lead the pages.
    const five = [...FOUR, drawing('u/style/d5.png')];
    const v = view(comic({ refs: five, profile: read({ status: 'failed', key: profileKeyOf(five), samples: five.map((r) => r.path) }) }));
    expect(v).toMatchObject({ state: 'failed', learned: true, canRead: true });
    expect(v.readUsd).toBeGreaterThan(0);
    expect(v.rows.map((r) => r.axis)).toEqual(['lines', 'colour', 'faces', 'space']);
    expect(view(comic({ profile: { ...measured(), status: 'failed' } })).learned).toBe(false);
  });

  it('published art shows Inspired, locked, whatever the comic says', () => {
    expect(view(comic({ profile: read({ published: true, status: 'failed' }), strength: undefined }))).toMatchObject({ strength: 'inspired', strengthLocked: true });
  });
});

describe('lookView: the kids card', () => {
  it('Lines, Colours, Faces in four words at most; no tune, no words, no never-line; titled "Your style"', () => {
    const v = view(comic({ profile: read() }), ON, true);
    expect(v.kids).toBe(true);
    expect(v.name).toBe('Your style');
    expect(v.rows.map((r) => r.label)).toEqual(['Lines', 'Colours', 'Faces']);
    expect(v.rows.every((r) => r.shown.split(' ').length <= 4)).toBe(true);
    expect(v.rows.every((r) => !r.tune)).toBe(true);
    expect(v.rows[0].chips[0]).toEqual({ id: 'drawn', label: 'thick wobbly marker outlines' });
    expect(v.words).toBe('');
    expect(v.never).toEqual([]);
    expect(kidsSpeech(v)).toEqual(['Lines: thick wobbly marker outlines', 'Colours: bright flat fills that', 'Faces: dot eyes and a']);
  });
});

describe('the ops a tap writes', () => {
  it('a chip picks an alternative (or as drawn) and clears the person\'s own words', () => {
    expect(chipOp('t_lines', 'alt1')).toEqual({ op: 'style_trait', id: 't_lines', choice: 1, custom: null });
    expect(chipOp('t_lines', 'drawn')).toEqual({ op: 'style_trait', id: 't_lines', choice: null, custom: null });
  });

  it('a step writes the shared tune; Same clears it', () => {
    expect(tuneOp('lines', 'more')).toEqual({ op: 'style_tune', tune: { lines: 1 } });
    expect(tuneOp('colour', 'less')).toEqual({ op: 'style_tune', tune: { colour: -1 } });
    expect(tuneOp('detail', 'same')).toEqual({ op: 'style_tune', tune: { detail: null } });
  });

  it('the person\'s words are plain and checked: names, ages and brands come back', () => {
    expect(customWordsOf('  sunny <b>felt-tip</b> colour ')).toEqual({ words: 'sunny b felt-tip /b colour', banned: null });
    expect(customWordsOf('like Disney films').banned).toBe('disney');
    expect(customWordsOf('').words).toBe('');
    // A name said as the maker comes back; the person's own capitals otherwise stay (the server checks the same way).
    expect(customWordsOf('lines like Sam draws').banned).toBe('like Sam');
    expect(customWordsOf('Maya’s wobbly lines').banned).toBe('Maya’s');
    expect(customWordsOf('thick Black outlines')).toEqual({ words: 'thick Black outlines', banned: null });
    expect(customWordsOf('It’s all thick lines').banned).toBeNull();
  });

  it('picking a style hides the other style\'s drawings (kept in Style, not sent)', () => {
    const doc = comic({ profile: read() });
    const groups = [
      { index: 1, paths: ['u/style/d1.png', 'u/style/d2.png'] },
      { index: 2, paths: ['u/style/d3.png', 'u/style/d4.png'] }
    ];
    expect(groupLeadOps(doc, groups, 1)).toEqual([
      { op: 'style_sample', path: 'u/style/d3.png', hidden: true },
      { op: 'style_sample', path: 'u/style/d4.png', hidden: true }
    ]);
    expect(groupLeadOps(doc, groups, 2).map((o) => (o as { path: string }).path)).toEqual(['u/style/d1.png', 'u/style/d2.png']);
  });
});

describe('cropOf', () => {
  it('a square around the box, inside the picture, as CSS percents', () => {
    // A square picture, the box its top-left quarter: the image is twice the box and sits at 0,0.
    expect(cropOf([0, 0, 500, 500], 1000, 1000)).toEqual({ width: '200%', height: '200%', left: '0%', top: '0%' });
    // The bottom-right quarter: shifted by the box.
    expect(cropOf([500, 500, 1000, 1000], 1000, 1000)).toEqual({ width: '200%', height: '200%', left: '-100%', top: '-100%' });
  });

  it('a tiny or reversed box still shows at least a tenth of the short side, never outside the picture', () => {
    const c = cropOf([990, 990, 980, 985], 800, 1000);
    expect(c.width).toBe('1000%');
    expect(Number.parseFloat(c.left)).toBeGreaterThanOrEqual(-900);
    expect(Number.parseFloat(c.left)).toBeLessThanOrEqual(0);
    expect(cropOf([0, 0, 1000, 1000])).toEqual({ width: '100%', height: '100%', left: '0%', top: '0%' });
  });
});
