// "Your drawings lead" (style-from-drawings.md): the words, the sample set and the ops. Synthetic data only.
import { describe, expect, it } from 'vitest';
import { harbourComic } from '../__fixtures__/consistencyBooks';
import { isPageStale, pageSpecHash, type ComicDoc, type RefAsset, type StyleFingerprint, type StyleProfile } from '../doc';
import { IMAGE_MODELS } from '../models';
import { applyOp, CLIENT_PATCHABLE_OPS, INVERTIBLE_OPS, SERVER_ONLY_OPS } from '../ops';
import { inverseOps } from '../undo';
import { handmadeStyle } from '../handmade/style';
import { STYLE_MEASURES } from './fingerprint';
import { avoidFrom, DEFAULT_AVOID, fingerprintWords, markerCrayonSpec, samplesSpec, strokePercentOf, type MeasureMids } from './samplesSpec';
import { isDrawingRef, pickSamples, SAMPLES_MAX, sampleSet, samplesLed, samplesSent, sampleSlots } from './sampleSet';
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
