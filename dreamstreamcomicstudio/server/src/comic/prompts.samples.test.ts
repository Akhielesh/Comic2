// "Your drawings lead" (style-from-drawings.md): what the compilers send when a comic's drawings lead, on every kind of
// job, and the golden pin that with the flag off, or for a comic the drawings don't lead, every prompt and reference is
// exactly today's. Synthetic docs only (no person's drawing, no name, no age).
import { describe, expect, it } from 'vitest';
import { asset, harbourComic, readyRender } from '../../../shared/comic/__fixtures__/consistencyBooks.js';
import type { ComicDoc, RefAsset, StyleProfile } from '../../../shared/comic/doc.js';
import { SAMPLE_LABEL, SOURCE_LABEL } from '../../../shared/comic/style/sampleSet.js';
import {
  compileCharacterSheet,
  compileCover,
  compileEdit,
  compilePage,
  compilePlaceSheet,
  DEFAULT_STYLE_SPEC,
  SAMPLES_CRAFT,
  SOURCES_CRAFT,
  type CompiledRenderJob,
  type CompileOptions
} from './prompts.js';

const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ ...asset(path), source: 'upload', photo: false, ...extra });

/** A measured set: bold, dark, flat bright colour (no person, no age: numbers only). */
const CENTRE: StyleProfile['centre'] = { strokeW: 0.011, strokeVar: 0.35, lineDark: 0.85, textureHf: 0.3, shadingLf: 0.05, edgeDensity: 0.2, detail: 0.25, chroma: 0.4, satMean: 0.45, whiteSpace: 0.62, screentone: 0 };
const PROFILE: StyleProfile = {
  v: 1,
  key: 'k1',
  status: 'measured',
  at: 1,
  samples: ['u/o/s/d2.png', 'u/o/s/d1.png', 'u/o/s/d3.png'],
  bands: Object.fromEntries(Object.entries(CENTRE).map(([k, v]) => [k, [v * 0.9, v * 1.1]])) as StyleProfile['bands'],
  centre: CENTRE,
  palette: ['#d93a2b', '#2b6fd9', '#f2c230']
};

const ledComic = (o: { strength?: 'exact' | 'inspired'; profile?: boolean; lead?: boolean } = {}): ComicDoc =>
  harbourComic((d) => {
    d.style = {
      ...d.style,
      spec: '',
      presetId: undefined,
      ...(o.lead === false ? {} : { lead: 'samples' as const }),
      ...(o.strength ? { strength: o.strength } : {}),
      ...(o.profile ? { profile: PROFILE } : {}),
      refs: [drawing('u/o/s/d1.png'), drawing('u/o/s/d2.png', { best: true }), drawing('u/o/s/d3.png')]
    };
    d.cast = d.cast.map((c) => (c.id === 'c_ravi' ? { ...c, sheet: readyRender('u/o/s/ravi.webp') } : c));
    d.places = d.places.map((p, i) => (i === 0 ? { ...p, sheet: readyRender('u/o/s/gate.webp') } : p));
    d.pages = d.pages.map((p) => ({ ...p, render: readyRender(`u/o/s/p${p.n}.webp`) }));
  });

/** Every kind of job the studio draws, compiled with `opts`. */
const jobsOf = (doc: ComicDoc, opts: CompileOptions): Record<string, CompiledRenderJob> => ({
  page: compilePage(doc, doc.pages[1], { ...opts, previousPage: doc.pages[0] }),
  page_guide: compilePage(doc, doc.pages[2], { ...opts, layoutGuide: true }),
  sheet: compileCharacterSheet(doc, doc.cast[0], opts),
  place: compilePlaceSheet(doc, doc.places[1], opts),
  cover: compileCover(doc, opts),
  edit: compileEdit(doc, doc.pages[1], { instruction: 'Make the sky orange', hasRegion: false, ...opts })
});

const BANNED = [/professionally/i, /published-quality/i, /\bchild(ren)?\b/i, /\bkids?\b/i, /\btoddler/i, /year-old/i, /years old/i, /\baged? \d/i];

describe('a comic its drawings lead (flag on)', () => {
  for (const profile of [false, true]) {
    it(`Exactly like mine${profile ? ', measured' : ', not measured yet'}: every job sends a drawing, labels it and asks for the same hand, never a polish`, () => {
      const jobs = jobsOf(ledComic({ strength: 'exact', profile }), { styleSamples: true });
      for (const [kind, job] of Object.entries(jobs)) {
        const samples = job.references.filter((r) => r.sample);
        expect(samples.length, kind).toBeGreaterThan(0);
        // The starred drawing first, named in the legend.
        expect(samples[0].path, kind).toBe('u/o/s/d2.png');
        expect(samples[0].label, kind).toBe(`${SAMPLE_LABEL} 1`);
        expect(job.prompt, kind).toContain(`${SAMPLE_LABEL} 1`);
        for (const re of BANNED) expect(job.prompt, `${kind} ${re}`).not.toMatch(re);
        expect(job.prompt, kind).not.toContain(DEFAULT_STYLE_SPEC);
        // Never the board while the drawings lead.
        expect(job.references.map((r) => r.path), kind).not.toContain('u/o/h/board.webp');
      }
      expect(jobs.page.prompt).toContain(SAMPLES_CRAFT);
      expect(jobs.page.prompt).toContain("ART STYLE — THE ARTIST'S OWN DRAWINGS lead");
      expect(jobs.cover.prompt).toContain(SAMPLES_CRAFT.replace(/\bpage\b/, 'cover'));
    });
  }

  it('Inspired by them: STYLE SOURCE legends and the medium-only craft line', () => {
    const jobs = jobsOf(ledComic({ strength: 'inspired', profile: true }), { styleSamples: true });
    for (const [kind, job] of Object.entries(jobs)) {
      const samples = job.references.filter((r) => r.sample);
      expect(samples.length, kind).toBeGreaterThan(0);
      expect(samples.every((r) => r.label.startsWith(SOURCE_LABEL)), kind).toBe(true);
      for (const re of BANNED) expect(job.prompt, `${kind} ${re}`).not.toMatch(re);
    }
    expect(jobs.page.prompt).toContain(SOURCES_CRAFT);
    expect(jobs.page.prompt).toContain('ART STYLE — taken from the STYLE SOURCES');
    expect(jobs.page.prompt).not.toContain(SAMPLES_CRAFT);
  });

  it('the measured words lead the style paragraph (never a preset), palette included', () => {
    const page = compilePage(ledComic({ strength: 'exact', profile: true }), ledComic().pages[1], { styleSamples: true });
    expect(page.prompt).toMatch(/same hand as THE ARTIST'S OWN DRAWINGS/);
    // The measured colours, named (hex only with the story fixes).
    expect(page.prompt).toMatch(/Palette: [a-z]/);
    expect(page.prompt).toMatch(/Linework: bold, uneven, hand-wobbly, dark marker about 1\.1% of the page width/);
  });

  it('a route cap lower than the model keeps a drawing in view (refCap)', () => {
    const doc = ledComic({ strength: 'exact' });
    for (const refCap of [1, 2, 3]) {
      const job = compilePage(doc, doc.pages[1], { styleSamples: true, refCap, previousPage: doc.pages[0] });
      expect(job.references.length).toBeLessThanOrEqual(refCap);
      expect(job.references.some((r) => r.sample)).toBe(true);
    }
  });
});

describe('golden: flag off, or not led — exactly today', () => {
  const pin = (jobs: Record<string, CompiledRenderJob>) => JSON.stringify(Object.fromEntries(Object.entries(jobs).map(([k, j]) => [k, { prompt: j.prompt, references: j.references, aspect: j.aspect, resolution: j.resolution }])));

  it('a led comic with the flag off compiles byte for byte as the same comic with no lead', () => {
    const today = pin(jobsOf(ledComic({ lead: false }), {}));
    expect(pin(jobsOf(ledComic({ strength: 'exact', profile: true }), {}))).toBe(today);
    expect(pin(jobsOf(ledComic({ strength: 'inspired' }), {}))).toBe(today);
  });

  it('the flag on changes nothing for a comic its drawings do not lead', () => {
    const today = pin(jobsOf(ledComic({ lead: false }), {}));
    expect(pin(jobsOf(ledComic({ lead: false }), { styleSamples: true }))).toBe(today);
    // Every drawing hidden: nothing to send, so not led either.
    const hidden = ledComic({ strength: 'exact' });
    hidden.style.refs = (hidden.style.refs ?? []).map((r) => ({ ...r, hidden: true }));
    const hiddenToday = ledComic({ lead: false });
    hiddenToday.style.refs = (hiddenToday.style.refs ?? []).map((r) => ({ ...r, hidden: true }));
    expect(pin(jobsOf(hidden, { styleSamples: true }))).toBe(pin(jobsOf(hiddenToday, {})));
  });

  it('no job carries a sample flag when the drawings do not lead', () => {
    for (const job of Object.values(jobsOf(ledComic({ lead: false }), { styleSamples: true }))) expect(job.references.some((r) => r.sample)).toBe(false);
  });
});
