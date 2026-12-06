// What I learned from your drawings (style-from-drawings.md § What I learned): the words, the ops, the quote and the
// read row. Synthetic data only: made-up traits on made-up drawings.
import { describe, expect, it } from 'vitest';
import { harbourComic } from '../__fixtures__/consistencyBooks';
import type { ComicDoc, RefAsset, StyleFingerprint, StyleProfile, StyleTrait } from '../doc';
import { applyOp, CLIENT_PATCHABLE_OPS, INVERTIBLE_OPS, SERVER_ONLY_OPS } from '../ops';
import { inverseOps } from '../undo';
import { PLATFORM_MARKUP } from '../models';
import { estimateStyleRead, STYLE_READ_DEFAULT_SIZE, STYLE_READ_LONG_EDGE, styleReadSizeOf } from '../priceBook';
import { STYLE_MEASURES } from './fingerprint';
import { quoteStyleReadOf, styleReadCurrent } from './readQuote';
import { samplesSpec } from './samplesSpec';
import { profileKeyOf } from './sampleSet';
import {
  bannedWords,
  carryRead,
  hasProperNoun,
  kidsTraits,
  lookName,
  personBannedWords,
  plainWords,
  PROFILE_LINE_MAX,
  profileLine,
  profileStatus,
  readCovers,
  readSamplesOf,
  STYLE_READ_SAMPLES_MAX,
  styleReadDue,
  traitValue,
  tuneWords,
  wordsAllowed
} from './traits';

const fp = (over: Partial<StyleFingerprint> = {}): StyleFingerprint => ({
  strokeW: 0.01, strokeVar: 0.35, lineDark: 0.85, textureHf: 0.3, shadingLf: 0.05, edgeDensity: 0.05, detail: 0.25,
  chroma: 0.5, satMean: 0.3, whiteSpace: 0.7, screentone: 0, palette: ['#d23c3c', '#2a5bd7'], ...over
});
const measured = (key = 'k1'): StyleProfile => {
  const f = fp();
  const centre = Object.fromEntries(STYLE_MEASURES.map((k) => [k, f[k]])) as StyleProfile['centre'];
  const bands = Object.fromEntries(STYLE_MEASURES.map((k) => [k, [f[k], f[k]]])) as StyleProfile['bands'];
  return { v: 1, key, status: 'measured', at: 1, samples: ['d1.png'], bands, centre, palette: f.palette };
};
const trait = (id: string, axis: StyleTrait['axis'], value: string, extra: Partial<StyleTrait> = {}): StyleTrait => ({ id, axis, value, alts: ['thin neat outlines', 'no outlines'], conf: 0.8, ...extra });
const read = (key = 'k1', extra: Partial<StyleProfile> = {}): StyleProfile => ({
  ...measured(key),
  status: 'read',
  readKey: key,
  readAt: 2,
  medium: 'marker_crayon',
  finish: 'naive',
  colour: 'full',
  traits: [
    trait('t_lines', 'lines', 'thick wobbly marker outlines'),
    trait('t_colour', 'colour', 'bright flat fills that go over the lines', { alts: ['soft pastel fills'] }),
    trait('t_faces', 'faces', 'dot eyes and a wide curve smile', { alts: ['big round eyes'] }),
    trait('t_space', 'space', 'lots of white paper around each figure', { alts: [] })
  ],
  never: ['shading', 'gradients'],
  ...extra
});
const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 1000, photo: false, ...extra });
const comic = (refs: RefAsset[], style: Partial<ComicDoc['style']> = {}): ComicDoc =>
  harbourComic((d) => {
    d.style = { ...d.style, refs, ...style };
  });

describe('bannedWords', () => {
  it('finds artist, studio and brand names in every spelling, and age and person words', () => {
    expect(bannedWords('like Disney films')).toEqual(['disney']);
    expect(bannedWords('in the manner of Mœbius')).toEqual(['moebius']);
    expect(bannedWords('Hergé clear line')).toEqual(['herge']);
    expect(bannedWords('a mignola-style shadow')).toEqual(['mignola']);
    expect(bannedWords('childlike shapes')).toEqual(['childlike']);
    expect(bannedWords('drawn by a 7 year old')).toEqual(['7 year old']);
    expect(bannedWords('typical of second-grade art')).toEqual(['second-grade']);
    expect(bannedWords('my daughter drew these')).toEqual(['my daughter']);
    expect(bannedWords('kids draw like this')).toEqual(['kids']);
  });

  it('lets plain medium words through, including colours named after things', () => {
    for (const ok of ['thick wobbly marker outlines', 'baby blue sky and grass green ground', 'dot eyes and a wide curve smile', 'crayon texture showing the paper', 'season colours']) {
      expect(bannedWords(ok), ok).toEqual([]);
      expect(wordsAllowed(ok), ok).toBe(true);
    }
    expect(wordsAllowed('')).toBe(false);
  });

  it('takes a caller\'s own matcher (the server\'s trademark table)', () => {
    expect(bannedWords('a Zorblax look', (t) => (/zorblax/i.test(t) ? ['zorblax'] : []))).toEqual(['zorblax']);
  });

  it('what the person typed: a name said as the maker is refused, their other capitals stay', () => {
    expect(personBannedWords('Crayon Days')).toEqual([]);
    expect(personBannedWords('thick Black outlines')).toEqual([]);
    expect(personBannedWords('It’s all bright Red')).toEqual([]);
    expect(personBannedWords('Maya’s wobbly lines')).toEqual(['Maya’s']);
    expect(personBannedWords('drawn like Sam does')).toEqual(['like Sam']);
    expect(personBannedWords('by Ana')).toEqual(['by Ana']);
    expect(personBannedWords('my daughter’s style')).toEqual(['my daughter']);
    expect(personBannedWords('like Pixar')).toContain('pixar');
  });

  it('spots a proper noun after the first word; plain words are single-line and bounded', () => {
    expect(hasProperNoun('lines like Sam draws them')).toBe(true);
    expect(hasProperNoun('Thick lines and flat fills')).toBe(false);
    expect(hasProperNoun('lines I like')).toBe(false);
    expect(plainWords('  thick\n<b>lines</b>  ', 60)).toBe('thick b lines /b');
    expect(plainWords('x'.repeat(100), 10)).toBe('x'.repeat(10));
    expect(plainWords(42, 10)).toBe('');
  });
});

describe('the read on the profile', () => {
  it('status: measured, read for this set, stale for another, reading and failed as stored', () => {
    expect(profileStatus(undefined)).toBeNull();
    expect(profileStatus(measured())).toBe('measured');
    expect(profileStatus(read())).toBe('read');
    expect(profileStatus({ ...read(), key: 'k2' })).toBe('stale');
    expect(profileStatus({ ...read(), status: 'reading' })).toBe('reading');
    expect(profileStatus({ ...measured(), status: 'failed' })).toBe('failed');
  });

  it('a re-measure keeps what was read: the same set is read again at no cost, another set is stale', () => {
    const prev = read('k1', { name: 'Marker days', confirmedAt: 5 });
    const same = carryRead(measured('k1'), prev);
    expect(same.status).toBe('read');
    expect(same.traits).toEqual(prev.traits);
    expect(same.name).toBe('Marker days');
    const other = carryRead(measured('k2'), prev);
    expect(other.status).toBe('stale');
    expect(other.readKey).toBe('k1');
    expect(carryRead(measured('k2'), measured('k1'))).toEqual(measured('k2'));
    expect(carryRead(measured('k2'), undefined)).toEqual(measured('k2'));
    // A read under way keeps its lease (it commits its own result).
    const reading = carryRead(measured('k1'), { ...measured('k1'), status: 'reading', leaseUntil: 99 });
    expect(reading).toMatchObject({ status: 'reading', leaseUntil: 99 });
  });

  it('some of the drawings it read (a style picked, one left out) stay read and free; a drawing it never saw is stale', () => {
    const paths = ['a.png', 'b.png', 'c.png'];
    const all = profileKeyOf(paths.map((path) => ({ path })));
    const prev = { ...read(all), readPaths: paths };
    expect(readCovers(prev, paths)).toBe(true);
    expect(readCovers(prev, ['a.png', 'c.png'])).toBe(true);
    expect(readCovers(prev, ['a.png', 'z.png'])).toBe(false);
    expect(readCovers(prev, [])).toBe(false);
    // An older read without its paths covers its own set only.
    expect(readCovers(read(all), ['a.png'])).toBe(false);
    expect(readCovers(read(all), paths)).toBe(true);
    // The measure of the two left keeps the read 'read'; with a new drawing it is 'stale'.
    const two = ['a.png', 'c.png'];
    const kept = carryRead({ ...measured(profileKeyOf(two.map((path) => ({ path })))), samples: two }, prev);
    expect(kept).toMatchObject({ status: 'read', readKey: all, readPaths: paths });
    expect(profileStatus(kept)).toBe('read');
    const grown = ['a.png', 'z.png'];
    const stale = carryRead({ ...measured(profileKeyOf(grown.map((path) => ({ path })))), samples: grown }, prev);
    expect(stale.status).toBe('stale');
    expect(profileStatus(stale)).toBe('stale');
    // Nothing is due for the two left; the grown set is due again.
    const refs = paths.map((p) => drawing(p));
    expect(styleReadDue(comic(refs.map((r) => (r.path === 'b.png' ? { ...r, hidden: true } : r)), { lead: 'samples', profile: kept }))).toBe(0);
    expect(styleReadDue(comic([drawing('a.png'), drawing('z.png')], { lead: 'samples', profile: stale }))).toBe(2);
  });

  it('a read is due when the drawings lead and this set has none: the same set again costs nothing', () => {
    const refs = [drawing('a.png'), drawing('b.png', { best: true }), drawing('c.png', { hidden: true }), drawing('d.png', { role: 'inspiration' })];
    const key = profileKeyOf([refs[0], refs[1]]);
    expect(styleReadDue(comic(refs))).toBe(0); // the drawings do not lead
    expect(styleReadDue(comic(refs, { lead: 'samples' }))).toBe(2);
    expect(styleReadDue(comic(refs, { lead: 'samples', profile: read(key) }))).toBe(0);
    expect(styleReadDue(comic(refs, { lead: 'samples', profile: read('another set') }))).toBe(2);
    expect(styleReadDue(comic(refs, { lead: 'samples', profile: { ...measured(key), status: 'reading', leaseUntil: 9 } }))).toBe(0);
    expect(styleReadDue(comic(refs, { lead: 'samples', profile: { ...measured(key), status: 'failed' } }))).toBe(2);
    expect(styleReadDue(comic([drawing('c.png', { hidden: true })], { lead: 'samples' }))).toBe(0);
    // The starred drawing is read first; never more than eight.
    expect(readSamplesOf(comic(refs, { lead: 'samples' })).map((r) => r.path)).toEqual(['b.png', 'a.png']);
    const many = Array.from({ length: 11 }, (_, i) => drawing(`m${i}.png`));
    expect(readSamplesOf(comic(many, { lead: 'samples' }))).toHaveLength(STYLE_READ_SAMPLES_MAX);
    expect(styleReadDue(comic(many, { lead: 'samples' }))).toBe(STYLE_READ_SAMPLES_MAX);
  });
});

describe('words', () => {
  it('a trait reads as the person corrected it: their words, else the picked alternative, else as drawn', () => {
    const t = trait('t', 'lines', 'thick wobbly outlines');
    expect(traitValue(t)).toBe('thick wobbly outlines');
    expect(traitValue({ ...t, choice: 1 })).toBe('no outlines');
    expect(traitValue({ ...t, choice: 7 })).toBe('thick wobbly outlines');
    expect(traitValue({ ...t, choice: 0, custom: 'neat brush lines' })).toBe('neat brush lines');
  });

  it('tune words say which way and how far', () => {
    expect(tuneWords(undefined)).toBe('');
    expect(tuneWords({})).toBe('');
    expect(tuneWords({ lines: 1, colour: -2 })).toBe('a little bolder lines; much softer colour than the drawings');
  });

  it('the look is named by the person, else by its medium, else "Your drawings"', () => {
    expect(lookName(undefined)).toBe('Your drawings');
    expect(lookName(measured())).toBe('Your drawings');
    expect(lookName(read())).toBe('Marker & crayon');
    expect(lookName(read('k1', { name: 'Sunday markers' }))).toBe('Sunday markers');
  });

  it('the LOOK line: empty before a read; the traits that are on, what it never does, the tune; ≤ 300 characters', () => {
    expect(profileLine(measured())).toBe('');
    const p = read('k1', { traits: [...read().traits!.slice(0, 3), trait('t_space', 'space', 'crowded corners', { off: true })] });
    const line = profileLine(p, { detail: -1 });
    expect(line).toBe(
      'Marker & crayon, naive finish, full colour; Lines: thick wobbly marker outlines; Colour: bright flat fills that go over the lines; Faces: dot eyes and a wide curve smile; never shading, gradients, crowded corners; a little simpler, fewer details than the drawings.'
    );
    const long = read('k1', { traits: Array.from({ length: 8 }, (_, i) => trait(`t${i}`, 'detail', `a long description of detail number ${i} as drawn`)) });
    const clipped = profileLine(long);
    expect(clipped.length).toBeLessThanOrEqual(PROFILE_LINE_MAX);
    expect(clipped.endsWith('…')).toBe(true);
    expect(bannedWords(line)).toEqual([]);
  });

  it('the kids card: Lines, Colours and Faces only, each in at most four words', () => {
    const rows = kidsTraits(read());
    expect(rows.map((r) => r.label)).toEqual(['Lines', 'Colours', 'Faces']);
    expect(rows.every((r) => r.value.split(' ').length <= 4)).toBe(true);
    expect(rows[0]).toEqual({ axis: 'lines', label: 'Lines', traitId: 't_lines', value: 'thick wobbly marker outlines' });
    expect(kidsTraits(measured())).toEqual([]);
  });
});

describe('the quote (one price function: the button, the plan row and the server)', () => {
  it('is free with no drawings; one call over up to eight drawings at the reading rates, with the markup', () => {
    expect(estimateStyleRead([])).toEqual({ usd: 0, imageCount: 0, model: 'the reading model', lines: [] });
    const one = estimateStyleRead([{ w: 800, h: 1000 }]);
    const three = estimateStyleRead([{ w: 800, h: 1000 }, { w: 800, h: 1000 }, { w: 800, h: 1000 }]);
    expect(one.usd).toBeGreaterThan(0);
    expect(three.usd).toBeGreaterThan(one.usd);
    expect(three.imageCount).toBe(0);
    expect(three.lines).toEqual([{ label: 'Learn the style from your 3 drawings', count: 1, usd: three.usd }]);
    expect(one.lines[0].label).toBe('Learn the style from your drawing');
    const ten = estimateStyleRead(Array.from({ length: 10 }, () => ({ w: 800, h: 1000 })));
    const eight = estimateStyleRead(Array.from({ length: 8 }, () => ({ w: 800, h: 1000 })));
    expect(ten.usd).toBe(eight.usd);
    const byok = estimateStyleRead([{ w: 800, h: 1000 }], { byok: true });
    expect(Math.abs(one.usd - byok.usd * PLATFORM_MARKUP)).toBeLessThan(0.0002);
    // A small step: well under a cent's worth per drawing, never zero.
    expect(eight.usd).toBeLessThan(0.05);
  });

  it('prices each drawing as it is sent (fitted to the long edge); an unknown size as a full sheet', () => {
    expect(styleReadSizeOf(3000, 4000)).toEqual({ w: 1152, h: STYLE_READ_LONG_EDGE });
    expect(styleReadSizeOf(400, 300)).toEqual({ w: 400, h: 300 });
    expect(styleReadSizeOf(undefined, 300)).toEqual(STYLE_READ_DEFAULT_SIZE);
    expect(estimateStyleRead([{}]).usd).toBe(estimateStyleRead([{ w: 3000, h: 4000 }]).usd);
  });

  it('quotes this comic\'s drawings as they are now: the same set read before is free, a changed set costs again', () => {
    const refs = [drawing('a.png'), drawing('b.png'), drawing('c.png', { hidden: true })];
    const key = profileKeyOf([refs[0], refs[1]]);
    const fresh = comic(refs, { lead: 'samples' });
    expect(styleReadCurrent(fresh)).toBe(false);
    expect(quoteStyleReadOf(fresh)).toEqual(estimateStyleRead([refs[0], refs[1]]));
    const same = comic(refs, { lead: 'samples', profile: read(key) });
    expect(styleReadCurrent(same)).toBe(true);
    expect(quoteStyleReadOf(same).usd).toBe(0);
    const changed = comic([...refs, drawing('d.png')], { lead: 'samples', profile: read(key) });
    expect(styleReadCurrent(changed)).toBe(false);
    expect(quoteStyleReadOf(changed).usd).toBe(estimateStyleRead([refs[0], refs[1], drawing('d.png')]).usd);
    expect(quoteStyleReadOf(fresh, { byok: true }).usd).toBeLessThan(quoteStyleReadOf(fresh).usd);
  });
});

describe('Look card ops (free, undoable)', () => {
  const base = () => comic([drawing('a.png')], { lead: 'samples', profile: read() });

  it('are client ops, each with an exact inverse', () => {
    for (const op of ['style_trait', 'style_tune', 'style_look'] as const) {
      expect(CLIENT_PATCHABLE_OPS.has(op), op).toBe(true);
      expect(INVERTIBLE_OPS.has(op), op).toBe(true);
      expect(SERVER_ONLY_OPS).not.toContain(op);
    }
  });

  it('style_trait picks an alternative, takes the person\'s words or strikes it; Undo puts it back exactly', () => {
    const doc = base();
    for (const op of [
      { op: 'style_trait', id: 't_lines', choice: 1 },
      { op: 'style_trait', id: 't_lines', custom: '  neat brush lines ' },
      { op: 'style_trait', id: 't_faces', off: true },
      { op: 'style_trait', id: 't_faces', choice: 0, custom: 'big eyes', off: true }
    ] as const) {
      const after = applyOp(doc, op);
      expect(after).not.toBe(doc);
      expect(applyOp(after, inverseOps(doc, [op])[0])).toEqual(doc);
    }
    expect(applyOp(doc, { op: 'style_trait', id: 't_lines', custom: '  neat brush lines ' }).style.profile!.traits![0].custom).toBe('neat brush lines');
    // An alternative that does not exist, or an unknown trait, changes nothing.
    expect(applyOp(doc, { op: 'style_trait', id: 't_lines', choice: 9 })).toBe(doc);
    expect(applyOp(doc, { op: 'style_trait', id: 'ghost', off: true })).toBe(doc);
  });

  it('style_tune steps -2..2, 0 or null clears; Undo restores the earlier steps', () => {
    const doc = base();
    const a = applyOp(doc, { op: 'style_tune', tune: { lines: 1, colour: -5 } });
    expect(a.style.tune).toEqual({ lines: 1, colour: -2 });
    const b = applyOp(a, { op: 'style_tune', tune: { lines: 0, colour: null } });
    expect(b.style.tune).toBeUndefined();
    expect(applyOp(b, inverseOps(a, [{ op: 'style_tune', tune: { lines: 0, colour: null } }])[0]).style.tune).toEqual({ lines: 1, colour: -2 });
    expect(applyOp(doc, { op: 'style_tune', tune: { lines: 0 } })).toBe(doc);
  });

  it('style_look names the look and confirms it; Undo is exact, the stamp included', () => {
    const doc = base();
    const named = applyOp(doc, { op: 'style_look', name: ' Sunday markers ' });
    expect(named.style.profile!.name).toBe('Sunday markers');
    expect(applyOp(named, inverseOps(doc, [{ op: 'style_look', name: 'x' }])[0])).toEqual(doc);
    const confirmed = applyOp(doc, { op: 'style_look', confirmed: true, at: 77 });
    expect(confirmed.style.profile!.confirmedAt).toBe(77);
    const cleared = applyOp(confirmed, { op: 'style_look', confirmed: false });
    expect(cleared.style.profile!.confirmedAt).toBeUndefined();
    expect(applyOp(cleared, inverseOps(confirmed, [{ op: 'style_look', confirmed: false }])[0])).toEqual(confirmed);
    expect(applyOp(comic([]), { op: 'style_look', name: 'x' }).style.profile).toBeUndefined();
  });
});

describe('samplesSpec with a read', () => {
  it('without a read or a tune: exactly the measured words', () => {
    const p = measured();
    expect(samplesSpec(p, { tune: {} })).toEqual(samplesSpec(p));
    const failed: StyleProfile = { ...p, status: 'failed' };
    expect(samplesSpec(failed)).toEqual(samplesSpec(p));
  });

  it('with a read: the read\'s words lead, as corrected; struck traits and never-lines are avoided; ≤ 120 words', () => {
    const p = read('k1', { traits: [trait('t_lines', 'lines', 'thick wobbly marker outlines', { choice: 0 }), trait('t_space', 'space', 'crowded corners', { off: true })] });
    const s = samplesSpec(p, { tune: { colour: 1 } });
    expect(s.spec.startsWith("Drawn in the same hand as THE ARTIST'S OWN DRAWINGS: thick marker lines and crayon colour, a naive finish")).toBe(true);
    expect(s.spec).toContain('lines: thin neat outlines');
    expect(s.spec).toContain('a little brighter colour than the drawings');
    expect(s.spec).not.toContain('crowded corners;');
    expect(s.avoid.slice(0, 3)).toEqual(['no crowded corners', 'shading', 'gradients']);
    expect(s.avoid.length).toBeLessThanOrEqual(8);
    expect(s.linework).toBe('thin neat outlines');
    expect(s.spec.split(/\s+/).length).toBeLessThanOrEqual(120);
    expect(bannedWords(s.spec)).toEqual([]);
  });

  it('Inspired by them keeps only colour, fill, texture and detail from the read', () => {
    const s = samplesSpec(read(), { strength: 'inspired' });
    expect(s.spec.startsWith('In the medium, palette, texture and finish of the STYLE SOURCES')).toBe(true);
    expect(s.spec).toContain('colour: bright flat fills');
    expect(s.spec).not.toContain('faces:');
    expect(s.spec).not.toContain('lines: thick');
  });
});
