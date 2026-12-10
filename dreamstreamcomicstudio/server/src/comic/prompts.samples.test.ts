// "Your drawings lead" (style-from-drawings.md): what the compilers send when a comic's drawings lead, on every kind of
// job, and the golden pin that with the flag off, or for a comic the drawings don't lead, every prompt and reference is
// exactly today's. Synthetic docs only (no person's drawing, no name, no age).
import { describe, expect, it } from 'vitest';
import { asset, harbourComic, readyRender } from '../../../shared/comic/__fixtures__/consistencyBooks.js';
import type { ComicDoc, RefAsset, StyleProfile } from '../../../shared/comic/doc.js';
import { SAMPLE_LABEL, SOURCE_LABEL } from '../../../shared/comic/style/sampleSet.js';
import { getStylePreset } from '../../../shared/comic/stylePresets.js';
import { cellsOf } from '../../../shared/comic/composition/cells.js';
import {
  CELLS_GUIDE_LINE,
  compileCharacterSheet,
  compileCover,
  compileEdit,
  compilePage,
  compilePlaceSheet,
  DEFAULT_STYLE_SPEC,
  LAYOUT_REFERENCE_PATH,
  paletteWords,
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

  it('a preset picked before the drawings led leaves no colour in their prompts: the measured palette speaks', () => {
    const preset = getStylePreset('modern-heroic')!;
    const presetFirst = (colorMode: 'color' | 'limited') => {
      const d = ledComic({ strength: 'exact', profile: true });
      d.style = { ...d.style, presetId: preset.id, name: preset.name, palette: [...preset.palette!], linework: preset.linework, avoid: [...preset.avoid] };
      d.format = { ...d.format, colorMode };
      return d;
    };
    const theirs = paletteWords(PROFILE.palette);
    const presets = paletteWords(preset.palette);
    expect(theirs).not.toBe(presets);
    const color = presetFirst('color');
    for (const [kind, job] of Object.entries(jobsOf(color, { styleSamples: true }))) {
      if (kind === 'edit') continue; // an edit keeps the page's own colours (no Palette line)
      expect(job.prompt, kind).toContain(`Palette: ${theirs}.`);
      expect(job.prompt, kind).not.toContain(`Palette: ${presets}.`);
    }
    const limited = presetFirst('limited');
    const page = compilePage(limited, limited.pages[1], { styleSamples: true });
    const cover = compileCover(limited, { styleSamples: true });
    for (const job of [page, cover]) {
      expect(job.prompt).toContain(`limited palette: ${theirs}`);
      expect(job.prompt).not.toContain(`limited palette: ${presets}`);
    }
    // Not led: the preset's colours, exactly as today.
    expect(compilePage(limited, limited.pages[1], {}).prompt).toContain(`limited palette: ${presets}`);
  });

  it('a route cap lower than the model keeps a drawing in view (refCap)', () => {
    const doc = ledComic({ strength: 'exact' });
    for (const refCap of [1, 2, 3]) {
      const job = compilePage(doc, doc.pages[1], { styleSamples: true, refCap, previousPage: doc.pages[0] });
      expect(job.references.length).toBeLessThanOrEqual(refCap);
      expect(job.references.some((r) => r.sample)).toBe(true);
    }
  });

  it('an edit recompiled at a route cap keeps the page and the drawing: the characters give way (refCap)', () => {
    const doc = ledComic({ strength: 'exact' });
    const edit = (refCap?: number) =>
      compileEdit(doc, doc.pages[1], { instruction: 'Make the sky orange', hasRegion: false, styleSamples: true, ...(refCap !== undefined ? { refCap } : {}) });
    const uncapped = edit();
    expect(uncapped.references.length).toBeGreaterThan(2);
    for (const refCap of [2, 3]) {
      const job = edit(refCap);
      expect(job.references.length, `cap ${refCap}`).toBeLessThanOrEqual(refCap);
      expect(job.references[0].label, `cap ${refCap}`).toBe('CURRENT PAGE');
      expect(job.references.at(-1)?.sample, `cap ${refCap}`).toBe(true);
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

describe('drawn to the layout (LAY-2): the cells guide on a page its drawings lead', () => {
  it('takes the guide slot ahead of everything, and never pushes a drawing out', () => {
    const doc = ledComic({ strength: 'exact', profile: true });
    const page = doc.pages[2];
    const plain = compilePage(doc, page, { styleSamples: true });
    const guided = compilePage(doc, page, { styleSamples: true, layoutGuide: true, cells: cellsOf(doc, page) });
    expect(guided.references[0].path).toBe(LAYOUT_REFERENCE_PATH);
    expect(guided.prompt).toContain(CELLS_GUIDE_LINE);
    const samples = (job: CompiledRenderJob) => job.references.filter((r) => r.sample).map((r) => r.path);
    expect(samples(guided)).toEqual(samples(plain));
    expect(samples(guided).length).toBeGreaterThan(0);
  });
});
