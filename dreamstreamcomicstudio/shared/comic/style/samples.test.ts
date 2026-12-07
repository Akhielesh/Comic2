// "Your drawings lead" (style-from-drawings.md): the words, the sample set and the ops. Synthetic data only.
import { describe, expect, it } from 'vitest';
import { harbourComic } from '../__fixtures__/consistencyBooks';
import { coverSpecHash, isPageStale, pageSpecHash, specHashFor, type ComicDoc, type Page, type RefAsset, type StyleFingerprint, type StyleProfile, type StyleTrait } from '../doc';
import { IMAGE_MODELS } from '../models';
import { applyOp, CLIENT_PATCHABLE_OPS, INVERTIBLE_OPS, SERVER_ONLY_OPS } from '../ops';
import { inverseOps } from '../undo';
import { handmadeStyle } from '../handmade/style';
import { STYLE_MEASURES } from './fingerprint';
import { avoidFrom, DEFAULT_AVOID, fingerprintWords, markerCrayonSpec, samplesSpec, strokePercentOf, type MeasureMids } from './samplesSpec';
import { isDrawingRef, pickSamples, SAMPLES_MAX, sampleSet, samplesLed, samplesSent, sampleSlots } from './sampleSet';
import { drawnLookOf } from './drawnLook';
import { styleSamplesCapsFromEnv, styleSamplesOn } from '../capabilities';
import { EXTRA_REFS_LABEL, foldExtraRefs, quoteRenderPages } from '../plan';

const BANNED = /\b(child|children|kid|kids|toddler|years? old|aged? \d|\d+-year|professional(ly)?|published-quality|picasso|disney|pixar|marvel|ghibli)\b/i;

const fp = (over: Partial<StyleFingerprint> = {}): StyleFingerprint => ({
  strokeW: 0.01, strokeVar: 0.35, lineDark: 0.85, textureHf: 0.3, shadingLf: 0.05, edgeDensity: 0.05, detail: 0.25,
  chroma: 0.5, satMean: 0.3, whiteSpace: 0.7, screentone: 0, palette: ['#d23c3c', '#2a5bd7'], ...over
});
const profileOf = (centre: Partial<StyleFingerprint>): StyleProfile => {
  const f = fp(centre);
  const c = Object.fromEntries(STYLE_MEASURES.map((k) => [k, f[k]])) as StyleProfile['centre'];
  return { v: 1, key: 'k', status: 'measured', at: 1, samples: ['a.png'], bands: Object.fromEntries(STYLE_MEASURES.map((k) => [k, [f[k], f[k]]])) as StyleProfile['bands'], centre: c, palette: f.palette };
};
const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 1000, photo: false, ...extra });
const withDrawings = (refs: RefAsset[], style: Partial<ComicDoc['style']> = {}) =>
  harbourComic((d) => {
    d.style = { ...d.style, refs, ...style };
  });

describe('samplesSpec', () => {
  const kinds: Record<string, Partial<StyleFingerprint>> = {
    marker_crayon: {},
    ink_pen: { satMean: 0.02, chroma: 0.02, lineDark: 0.9, textureHf: 0.05 },
    pencil: { satMean: 0.02, chroma: 0.02, lineDark: 0.5, textureHf: 0.1, strokeW: 0.004 },
    watercolour: { textureHf: 0.1, shadingLf: 0.3, lineDark: 0.6 },
    digital_flat: { textureHf: 0.05, shadingLf: 0.05, strokeVar: 0.1 },
    screentone: { satMean: 0.02, chroma: 0.02, screentone: 0.5, textureHf: 0.1 }
  };

  it.each(Object.entries(kinds))('%s: ≤ 120 words, anchored on the drawings, never a maker word or the default spec', (medium, over) => {
    for (const strength of ['exact', 'inspired'] as const) {
      const s = samplesSpec(profileOf(over), { strength });
      expect(s.medium).toBe(medium);
      expect(s.spec.split(/\s+/).length).toBeLessThanOrEqual(120);
      expect(s.spec).toContain(strength === 'inspired' ? 'the STYLE SOURCES' : "THE ARTIST'S OWN DRAWINGS");
      expect(s.spec).not.toMatch(BANNED);
      expect(s.linework).not.toMatch(BANNED);
      expect(s.avoid.join(' ')).not.toMatch(/\b(child|kid|years? old)\b/i);
      expect(s.avoid).toContain('a more polished or professional finish than the drawings');
      expect(s.avoid.length).toBeLessThanOrEqual(8);
      expect(s.spec).not.toContain('Modern professional comic book art');
    }
  });

  it('with no measures yet: the same hand as the drawings, no medium claimed', () => {
    const s = samplesSpec(undefined);
    expect(s.spec).toMatch(/^Drawn in the same hand as THE ARTIST'S OWN DRAWINGS/);
    expect(s.medium).toBe('mixed');
    expect(samplesSpec(undefined, { strength: 'inspired' }).spec).toMatch(/^In the medium, palette, texture and finish of the STYLE SOURCES/);
    expect(fingerprintWords(undefined)).toBe('as drawn in the samples');
  });

  it("the never-list keeps a naive hand's simple anatomy and adds no shading on flat drawings", () => {
    const avoid = avoidFrom(profileOf({}));
    expect(avoid).not.toContain('warped anatomy or extra fingers');
    expect(avoid).toContain('shading or gradients');
    expect(avoidFrom(profileOf(kinds.ink_pen))).toContain('added colour');
    expect(avoidFrom(undefined)).toEqual([...DEFAULT_AVOID, 'a more polished or professional finish than the drawings']);
  });

  it("Handmade Books' look is the marker-and-crayon case, word for word", () => {
    const book = handmadeStyle({ strokeW: 0.01, crayonHf: 0.3, detail: 0.2 } as never).spec;
    const pct = /about (\S+%) of the page width/.exec(book)![1];
    expect(book).toBe(markerCrayonSpec({ pct, textured: true, simple: true, anchor: 'the STYLE BOARD' }));
    expect(samplesSpec(profileOf({})).spec).toBe(markerCrayonSpec({ pct: strokePercentOf(0.01), textured: true, simple: true, anchor: "THE ARTIST'S OWN DRAWINGS" }));
  });

  it('fingerprint words describe the medium only', () => {
    for (const over of Object.values(kinds)) expect(fingerprintWords(profileOf(over))).not.toMatch(BANNED);
    const m: MeasureMids = {};
    expect(fingerprintWords({ centre: m as never })).toBe('as drawn in the samples');
  });
});

describe('sampleSet', () => {
  it('is empty unless the drawings lead; hidden drawings stay out; the starred one is first', () => {
    const refs = [drawing('a.png'), drawing('b.png', { hidden: true }), drawing('c.png', { best: true }), drawing('d.png', { role: 'inspiration' })];
    expect(sampleSet(withDrawings(refs))).toEqual([]);
    const set = sampleSet(withDrawings(refs, { lead: 'samples' }));
    expect(set.map((s) => s.path)).toEqual(['c.png', 'a.png', 'd.png']);
    expect(set.map((s) => s.inspiration)).toEqual([false, false, true]);
    expect(sampleSet(withDrawings(refs, { lead: 'samples', strength: 'inspired' })).every((s) => s.inspiration)).toBe(true);
  });

  it('blocked drawings are never sent', () => {
    const doc = withDrawings([drawing('a.png', { safety: { assessed: 'X', at: 1 } }), drawing('b.png')], { lead: 'samples' });
    expect(sampleSet(doc).map((s) => s.path)).toEqual(['b.png']);
  });

  it('the flag decides: off, or no drawing left, means today', () => {
    const doc = withDrawings([drawing('a.png')], { lead: 'samples' });
    expect(samplesLed(doc, true)).toBe(true);
    expect(samplesLed(doc, false)).toBe(false);
    expect(samplesLed(withDrawings([], { lead: 'samples' }), true)).toBe(false);
  });

  it('every model keeps at least one drawing in view and never more than three', () => {
    const doc = withDrawings([drawing('a.png'), drawing('b.png'), drawing('c.png'), drawing('d.png')], { lead: 'samples' });
    for (const spec of IMAGE_MODELS) {
      const n = samplesSent(spec, doc);
      expect(n, spec.id).toBeGreaterThanOrEqual(1);
      expect(n, spec.id).toBeLessThanOrEqual(SAMPLES_MAX);
      expect(sampleSlots(spec, { total: 0, objects: 5 })).toBe(0);
    }
  });

  it('picks the first, then the most different, poor ones last', () => {
    const set = sampleSet(
      withDrawings(
        [
          drawing('a.png', { best: true, fp: fp({ strokeW: 0.01 }) }),
          drawing('b.png', { fp: fp({ strokeW: 0.011 }) }),
          drawing('c.png', { fp: fp({ strokeW: 0.03, satMean: 0.05 }) }),
          drawing('d.png', { fp: fp({ strokeW: 0.5 }), quality: { blurry: true } as never })
        ],
        { lead: 'samples' }
      )
    );
    expect(pickSamples(set, 2).map((s) => s.path)).toEqual(['a.png', 'c.png']);
    expect(pickSamples(set, 4).map((s) => s.path).at(-1)).toBe('d.png');
    expect(pickSamples(set, 0)).toEqual([]);
  });

  it('a drawing is what the upload check called artwork', () => {
    expect(isDrawingRef({ photo: false })).toBe(true);
    expect(isDrawingRef({ photo: true })).toBe(false);
    expect(isDrawingRef({})).toBe(false);
  });
});

describe('style ops', () => {
  it('are registered: two the client may send, the measured hand only the server', () => {
    expect(CLIENT_PATCHABLE_OPS.has('style_lead')).toBe(true);
    expect(CLIENT_PATCHABLE_OPS.has('style_sample')).toBe(true);
    expect(INVERTIBLE_OPS.has('style_sample')).toBe(true);
    expect(SERVER_ONLY_OPS).toContain('style_profile');
    expect(CLIENT_PATCHABLE_OPS.has('style_profile')).toBe(false);
  });

  it('style_lead leads and hands back; Undo restores the strength', () => {
    const doc = withDrawings([drawing('a.png')]);
    const led = applyOp(doc, { op: 'style_lead', lead: 'samples', strength: 'inspired' });
    expect(led.style.lead).toBe('samples');
    expect(led.style.strength).toBe('inspired');
    const undo = inverseOps(doc, [{ op: 'style_lead', lead: 'samples', strength: 'inspired' }]);
    const back = undo.reduce(applyOp, led);
    expect(back.style.lead).toBeUndefined();
    expect(back.style.strength).toBeUndefined();
    expect(back.style.refs).toEqual(doc.style.refs);
  });

  it('one star per comic; Undo stars the earlier one again', () => {
    const doc = withDrawings([drawing('a.png', { best: true }), drawing('b.png')]);
    const op = { op: 'style_sample' as const, path: 'b.png', best: true };
    const next = applyOp(doc, op);
    expect(next.style.refs!.filter((r) => r.best).map((r) => r.path)).toEqual(['b.png']);
    const back = inverseOps(doc, [op]).reduce(applyOp, next);
    expect(back.style.refs).toEqual(doc.style.refs);
  });

  it('hide and role round-trip; an unknown drawing changes nothing', () => {
    const doc = withDrawings([drawing('a.png')]);
    const op = { op: 'style_sample' as const, path: 'a.png', hidden: true, role: 'inspiration' as const };
    const next = applyOp(doc, op);
    expect(next.style.refs![0]).toMatchObject({ hidden: true, role: 'inspiration' });
    expect(inverseOps(doc, [op]).reduce(applyOp, next).style.refs).toEqual(doc.style.refs);
    expect(applyOp(doc, { op: 'style_sample', path: 'nope.png', hidden: true })).toBe(doc);
  });

  it('style_profile stores each drawing’s measure and the set’s, and clears them', () => {
    const doc = withDrawings([drawing('a.png')]);
    const profile = profileOf({});
    const next = applyOp(doc, { op: 'style_profile', fps: [{ path: 'a.png', fp: fp() }], profile });
    expect(next.style.refs![0].fp).toEqual(fp());
    expect(next.style.profile).toEqual(profile);
    const cleared = applyOp(next, { op: 'style_profile', fps: [{ path: 'a.png', fp: null }], profile: null });
    expect(cleared.style.refs![0].fp).toBeUndefined();
    expect(cleared.style.profile).toBeUndefined();
  });
});

describe('COMIC_STYLE_SAMPLES', () => {
  it('ships on for everyone; off and admins mean what they say', () => {
    expect(styleSamplesOn(styleSamplesCapsFromEnv({}, false))).toBe(true);
    expect(styleSamplesOn(styleSamplesCapsFromEnv({ COMIC_STYLE_SAMPLES: 'off' }, true))).toBe(false);
    expect(styleSamplesOn(styleSamplesCapsFromEnv({ COMIC_STYLE_SAMPLES: 'admins' }, false))).toBe(false);
    expect(styleSamplesOn(styleSamplesCapsFromEnv({ COMIC_STYLE_SAMPLES: 'admins' }, true))).toBe(true);
  });
});

describe('the quote: one "extra references" line', () => {
  it('folds every extra-references line into the first, summing counts and dollars; one or none comes back as it was', () => {
    const pages = { label: 'pages', count: 6, usd: 1.2 };
    const sheets = { label: 'place sheets', count: 3, usd: 0.3 };
    expect(foldExtraRefs([pages, sheets])).toEqual([pages, sheets]);
    const one = { label: EXTRA_REFS_LABEL, count: 8, usd: 0.0816 };
    expect(foldExtraRefs([pages, one, sheets])).toEqual([pages, one, sheets]);
    expect(foldExtraRefs([pages, one, sheets, { label: EXTRA_REFS_LABEL, count: 4, usd: 0.0408 }])).toEqual([pages, { label: EXTRA_REFS_LABEL, count: 12, usd: 0.1224 }, sheets]);
  });

  it('a run with anchors and drawings leading shows one line, the anchors\' references and the drawings\' together', () => {
    const led = withDrawings([drawing('u/x/p/c/img/a.png'), drawing('u/x/p/c/img/b.png', { best: true }), drawing('u/x/p/c/img/c.png')], { lead: 'samples', strength: 'exact', presetId: undefined });
    for (const byok of [false, true]) {
      const q = quoteRenderPages(led, { byok, tier: 'standard', anchors: { mode: 'auto', kinds: { places: true } } });
      expect(q.anchors?.extraRefs, `byok ${byok}`).toBeGreaterThan(0);
      expect(q.samples?.extraRefs, `byok ${byok}`).toBeGreaterThan(0);
      const refs = q.lines.filter((l) => l.label === EXTRA_REFS_LABEL);
      expect(refs, `byok ${byok}`).toHaveLength(1);
      expect(refs[0].count, `byok ${byok}`).toBe(q.anchors!.extraRefs + q.samples!.extraRefs);
      const anchorRefs = q.anchors!.lines.find((l) => l.kind === 'refs')!;
      expect(refs[0].usd, `byok ${byok}`).toBeCloseTo(anchorRefs.usd + q.samples!.line.usd, 4);
      expect(q.usd, `byok ${byok}`).toBe(Math.round(q.lines.reduce((s, l) => s + l.usd, 0) * 10000) / 10000);
    }
  });
});

describe('drawn pages and the lead', () => {
  it('a comic its drawings do not lead hashes as before; leading (or the other strength) reads drawn pages out of date', () => {
    const base = withDrawings([drawing('u/x/p/c/img/a.png')]);
    const page = base.pages[0];
    const before = pageSpecHash(base, page);
    // Not led: the tuple is unchanged (a hidden or starred drawing moves nothing).
    expect(pageSpecHash(withDrawings([drawing('u/x/p/c/img/a.png', { best: true })]), page)).toBe(before);
    const led = withDrawings([drawing('u/x/p/c/img/a.png')], { lead: 'samples', strength: 'exact' });
    expect(pageSpecHash(led, page)).not.toBe(before);
    const inspired = withDrawings([drawing('u/x/p/c/img/a.png')], { lead: 'samples', strength: 'inspired' });
    expect(pageSpecHash(inspired, page)).not.toBe(pageSpecHash(led, page));
    // A page drawn while they lead stays current while they lead.
    const drawn = { ...page, render: { ...page.render, status: 'ready' as const, specHash: pageSpecHash(led, page) } };
    expect(isPageStale({ ...led, pages: [drawn, ...led.pages.slice(1)] }, drawn)).toBe(false);
    expect(isPageStale({ ...base, pages: [drawn, ...base.pages.slice(1)] }, drawn)).toBe(true);
  });
});

describe('when a drawn page goes out of date while the drawings lead (style/drawnLook.ts)', () => {
  const kitCrop = (key: string, i: number, extra: Partial<RefAsset> = {}): RefAsset =>
    drawing(`u/x/p/c/ref/${key}-${i}-${extra.at ?? 1}.webp`, {
      role: 'inspiration',
      addedBy: 'library',
      dhash: `${key}-${i}`,
      provenance: { kind: 'original', key, title: key, item: `original:${key}` },
      ...extra
    } as Partial<RefAsset>);
  const presetArt = (presetId: string): RefAsset =>
    drawing(`u/x/p/c/ref/${presetId}.webp`, { role: 'inspiration', addedBy: 'library', dhash: presetId, provenance: { kind: 'preset', presetId, item: `preset:${presetId}` } } as Partial<RefAsset>);
  const trait = (id: string, axis: StyleTrait['axis'], extra: Partial<StyleTrait> = {}): StyleTrait => ({ id, axis, value: `${axis} as drawn`, alts: [`${axis} thinner`, `${axis} bolder`], conf: 0.8, ...extra });
  /** A page drawn in `doc` (its spec hash stamped then), set into `now`: is it out of date there? */
  const drawnIn = (doc: ComicDoc): Page => ({ ...doc.pages[0], render: { ...doc.pages[0].render, status: 'ready', specHash: pageSpecHash(doc, doc.pages[0]) } });
  const staleIn = (now: ComicDoc, page: Page) => isPageStale({ ...now, pages: [page, ...now.pages.slice(1)] }, page);
  const led = (refs: RefAsset[], style: Partial<ComicDoc['style']> = {}) => withDrawings(refs, { lead: 'samples', strength: 'inspired', ...style });

  it("a comic its drawings do not lead hashes exactly as before (pinned), and the cover and sheets never read the lead", () => {
    const plain = withDrawings([drawing('u/x/p/c/img/a.png')]);
    expect(pageSpecHash(plain, plain.pages[0])).toBe('fa49f100');
    expect(pageSpecHash(plain, plain.pages[1])).toBe('8ba5bc76');
    expect(pageSpecHash(harbourComic(), harbourComic().pages[0])).toBe('fa49f100');
    expect(coverSpecHash(plain)).toBe('f6f55853');
    const sheet = { kind: 'sheet' as const, id: plain.cast[0].id };
    expect(specHashFor(plain, sheet)).toBe('56383e86');
    const ledToo = led([kitCrop('glass-hills', 1)]);
    expect(coverSpecHash(ledToo)).toBe('f6f55853');
    expect(specHashFor(ledToo, sheet)).toBe('56383e86');
  });

  it('every part is a string or a list of strings (the legacy hash reads it as the canonical one does)', () => {
    const parts = drawnLookOf(led([kitCrop('glass-hills', 1), drawing('u/x/p/c/img/a.png')]));
    expect(parts).toHaveLength(3);
    expect(parts[0].every((x) => typeof x === 'string')).toBe(true);
    expect(parts[1]).toEqual(['original:glass-hills']);
    expect(typeof parts[2]).toBe('string');
    expect(drawnLookOf(withDrawings([drawing('u/x/p/c/img/a.png')]))[0]).toEqual([]);
  });

  it('switching from one Studio Original to another reads pages out of date, though spec, board and strength are the same', () => {
    const a = led([kitCrop('glass-hills', 1), kitCrop('glass-hills', 2)], { spec: 'same words', board: undefined });
    const b = led([kitCrop('night-atlas', 1), kitCrop('night-atlas', 2)], { spec: 'same words', board: undefined });
    expect([a.style.spec, a.style.board, a.style.strength]).toEqual([b.style.spec, b.style.board, b.style.strength]);
    const page = drawnIn(a);
    expect(staleIn(a, page)).toBe(false);
    expect(staleIn(b, page)).toBe(true);
    // The same look adopted again (an Undo re-adds it: new copies, the same pictures) reads current again.
    const again = led([kitCrop('glass-hills', 1, { at: 9 }), kitCrop('glass-hills', 2, { at: 9 })], { spec: 'same words', board: undefined });
    expect(again.style.refs[0].path).not.toBe(a.style.refs[0].path);
    expect(staleIn(again, page)).toBe(false);
    // A preset's look in place of the Original: out of date too.
    expect(staleIn(led([presetArt('noir-ink')], { spec: 'same words', board: undefined }), page)).toBe(true);
  });

  it('a Look card correction that reaches the words reads pages out of date; a name or "Looks right" does not', () => {
    const profile: StyleProfile = { ...profileOf({}), readKey: 'k', medium: 'marker_crayon', finish: 'naive', traits: [trait('t1', 'lines'), trait('t2', 'colour')], never: ['shading'] };
    const doc = led([drawing('u/x/p/c/img/a.png')], { strength: 'exact', profile });
    const page = drawnIn(doc);
    for (const op of [
      { op: 'style_trait', id: 't1', choice: 1 },
      { op: 'style_trait', id: 't1', custom: 'scratchy pencil lines' },
      { op: 'style_trait', id: 't2', off: true },
      { op: 'style_tune', tune: { lines: -1 } }
    ] as const) {
      expect(staleIn(applyOp(doc, op), page), JSON.stringify(op)).toBe(true);
    }
    expect(staleIn(applyOp(doc, { op: 'style_look', name: 'Crayon days' }), page)).toBe(false);
    expect(staleIn(applyOp(doc, { op: 'style_look', confirmed: true, at: 5 }), page)).toBe(false);
    // A step put back to as drawn is the look the page was drawn in.
    const tuned = applyOp(doc, { op: 'style_tune', tune: { lines: -1 } });
    expect(staleIn(applyOp(tuned, { op: 'style_tune', tune: { lines: 0 } }), page)).toBe(false);
  });

  it("a correction to a Studio Original's look (a pick, a row's source) reads pages out of date; the kit's own words arriving does not", () => {
    const kit = { key: 'glass-hills', title: 'West of the Glass Hills', medium: 'watercolour' as const, finish: 'painterly' as const, colour: 'full' as const, summary: 'Soft washes', never: ['neon'], palette: ['#334455'], centre: profileOf({}).centre, traits: [trait('k1', 'colour', { from: 'original' })] };
    const refs = [drawing('u/x/p/c/img/a.png'), kitCrop('glass-hills', 1)];
    const before = led(refs, { profile: { ...profileOf({}) } });
    const withKit = led(refs, { profile: { ...profileOf({}), original: kit } });
    const page = drawnIn(before);
    // The measure that brings the kit's words in moves nothing (its words follow from the look id already hashed).
    expect(staleIn(withKit, page)).toBe(false);
    expect(staleIn(applyOp(withKit, { op: 'style_trait', id: 'k1', choice: 0 }), page)).toBe(true);
    expect(staleIn(applyOp(withKit, { op: 'style_mix', axis: 'lines', from: 'original' }), page)).toBe(true);
    expect(staleIn(applyOp(withKit, { op: 'style_mix', confirmed: true, at: 3 }), page)).toBe(false);
  });

  it('starring another drawing changes what is sent and reads pages out of date; hiding a 4th that is never sent does not', () => {
    const four = ['a', 'b', 'c', 'd'].map((n) => drawing(`u/x/p/c/img/${n}.png`));
    const doc = led(four, { strength: 'exact' });
    const page = drawnIn(doc);
    expect(drawnLookOf(doc)[0]).toEqual(['drawing:u/x/p/c/img/a.png', 'drawing:u/x/p/c/img/b.png', 'drawing:u/x/p/c/img/c.png']);
    expect(staleIn(applyOp(doc, { op: 'style_sample', path: 'u/x/p/c/img/c.png', best: true }), page)).toBe(true);
    expect(staleIn(applyOp(doc, { op: 'style_sample', path: 'u/x/p/c/img/d.png', hidden: true }), page)).toBe(false);
    expect(staleIn(applyOp(doc, { op: 'style_sample', path: 'u/x/p/c/img/b.png', hidden: true }), page)).toBe(true);
    // A drawing turned into a source (named and instructed differently) is a change too.
    expect(staleIn(applyOp(doc, { op: 'style_sample', path: 'u/x/p/c/img/b.png', role: 'inspiration' }), page)).toBe(true);
  });

  it('when measured, the shared picker decides which are sent: hiding the one it leaves out moves nothing', () => {
    const measured = [
      drawing('u/x/p/c/img/a.png', { best: true, fp: fp({ strokeW: 0.01 }) }),
      drawing('u/x/p/c/img/b.png', { fp: fp({ strokeW: 0.011 }) }),
      drawing('u/x/p/c/img/c.png', { fp: fp({ strokeW: 0.03, satMean: 0.05 }) }),
      drawing('u/x/p/c/img/d.png', { fp: fp({ strokeW: 0.5 }) })
    ];
    const doc = led(measured, { strength: 'exact' });
    expect(drawnLookOf(doc)[0]).toEqual(pickSamples(sampleSet(doc), SAMPLES_MAX).map((s) => `drawing:${s.path}`));
    expect(drawnLookOf(doc)[0]).not.toContain('drawing:u/x/p/c/img/b.png');
    const page = drawnIn(doc);
    expect(staleIn(applyOp(doc, { op: 'style_sample', path: 'u/x/p/c/img/b.png', hidden: true }), page)).toBe(false);
    expect(staleIn(applyOp(doc, { op: 'style_sample', path: 'u/x/p/c/img/d.png', hidden: true }), page)).toBe(true);
  });

  it('what measuring and a page save write back never reads a page out of date', () => {
    const profile: StyleProfile = { ...profileOf({}), readKey: 'k', medium: 'ink_pen', traits: [trait('t1', 'lines')] };
    const refs = [drawing('u/x/p/c/img/a.png', { fp: fp() }), drawing('u/x/p/c/img/b.png', { fp: fp({ strokeW: 0.02 }) })];
    const doc = led(refs, { strength: 'exact', profile });
    const page = drawnIn(doc);
    const remeasured = led(
      refs.map((r) => ({ ...r, fp: fp({ strokeW: 0.03 }), at: 99 })),
      {
        strength: 'exact',
        profile: { ...profileOf({ strokeW: 0.4, satMean: 0.9 }), key: 'other', status: 'stale', at: 77, readKey: 'k', medium: 'ink_pen', traits: [trait('t1', 'lines', { conf: 0.2, evidence: { sample: 'u/x/p/c/img/a.png', box: [0, 0, 10, 10] } })], figures: [{ sample: 'u/x/p/c/img/a.png', box: [1, 1, 2, 2], kind: 'person' }], readAt: 5, summary: 'Other words', name: 'Mine' },
        pilot: { pageId: page.id, verdict: 'pass', at: 3, key: 'other' }
      }
    );
    expect(staleIn(remeasured, page)).toBe(false);
    // The page's own save: its QC report and the style check's measure of it.
    const checked: Page = { ...page, render: { ...page.render, qc: { checkedAt: 4, style: { fit: 0.9 } } as never } };
    expect(staleIn(remeasured, checked)).toBe(false);
    // Two drawings whose measures arrive after the page was drawn: the same two are sent.
    const unmeasured = led(refs.map(({ fp: _fp, ...r }) => r), { strength: 'exact', profile });
    expect(staleIn(doc, drawnIn(unmeasured))).toBe(false);
  });
});
