// "Your drawings lead" (style-from-drawings.md): the client's anchor card and the quote (shared/comic/anchors.ts
// planAnchors with `samples`) attach exactly what the server's page compile sends (prompts.ts planPageReferences with
// `styleSamples`), on every registered model, for 0-4 characters, 0-3 places, with and without the layout guide and a
// previous page; a drawing always rides when the model has a slot for one; nothing is sent twice. With the flag off, or
// a comic the drawings don't lead, both plan exactly as today. Synthetic docs only.
import { describe, expect, it } from 'vitest';
import { asset, harbourComic, pageOf, readyRender, type PanelSpec } from '../../../shared/comic/__fixtures__/consistencyBooks.js';
import { planAnchors, type PlannedAnchor } from '../../../shared/comic/anchors.js';
import type { ComicDoc, Page, RefAsset } from '../../../shared/comic/doc.js';
import { IMAGE_MODELS } from '../../../shared/comic/models.js';
import { SAMPLE_LABEL, SOURCE_LABEL } from '../../../shared/comic/style/sampleSet.js';
import { LAYOUT_REFERENCE_PATH, planPageReferences, type PlannedReference } from './prompts.js';

const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ ...asset(path), source: 'upload', photo: false, ...extra });
const photo = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ ...asset(path), source: 'upload', photo: true, ...extra });

const kindOf = (a: PlannedAnchor): PlannedReference['kind'] => {
  switch (a.role) {
    case 'layout':
      return 'layout';
    case 'character':
      return a.source === 'sheet' ? 'character' : 'author';
    case 'likeness':
    case 'photo2':
      return 'author';
    case 'place':
      return 'place';
    case 'previous':
      return 'previous_page';
    default:
      return 'style';
  }
};

const CAST = ['c_meera', 'c_ravi', 'c_guard', 'c_kid'];
const PLACES = ['pl_gate', 'pl_market', 'pl_temple'];

/** A comic its drawings lead: four drawings in Style (one starred, one hidden), cast with sheets, drawings and photos. */
const ledComic = (strength: 'exact' | 'inspired' = 'exact', mutate?: (d: ComicDoc) => void): ComicDoc =>
  harbourComic((d) => {
    d.style = {
      ...d.style,
      lead: 'samples',
      strength,
      refs: [drawing('u/o/s/d1.png'), drawing('u/o/s/d2.png', { best: true }), drawing('u/o/s/d3.png', { hidden: true }), drawing('u/o/s/d4.png', { role: 'inspiration' })]
    };
    d.cast = d.cast.map((c) => {
      if (c.id === 'c_ravi') return { ...c, refs: [drawing('u/o/s/ravi.png')] };
      if (c.id === 'c_guard') return { ...c, refs: [photo('u/o/s/guard1.jpg', { subject: 'person' }), photo('u/o/s/guard2.jpg')] };
      return c;
    });
    d.cast.push({ id: 'c_kid', name: 'Kid', tier: 'lead', look: { summary: 'A kid in a red coat' }, refs: [photo('u/o/s/kid.jpg', { subject: 'person' })], sheet: readyRender('u/o/s/kid.webp') });
    d.places = d.places.map((p, i) => (i === 0 ? { ...p, sheet: readyRender('u/o/s/gate.webp') } : i === 1 ? { ...p, refs: [photo('u/o/s/market.jpg')] } : { ...p, sheet: readyRender('u/o/s/temple.webp') }));
    d.pages = d.pages.map((p) => ({ ...p, render: readyRender(`u/o/s/p${p.n}.webp`) }));
    mutate?.(d);
  });

/** Page 2 with the first `chars` cast members and the first `places` places across its three panels. */
const pageWith = (chars: number, places: number): Page => {
  const cast = CAST.slice(0, chars);
  const panels: PanelSpec[] = [0, 1, 2].map((i) => ({ cast: cast.filter((_, k) => k % 3 === i || k === 0), ...(places ? { place: PLACES[i % places] } : {}) }));
  return pageOf(2, panels);
};

const planBoth = (doc: ComicDoc, page: Page, spec: (typeof IMAGE_MODELS)[number], o: { guide: boolean; prev: Page | undefined; flag: boolean }) => {
  const server = planPageReferences(doc, page, spec, o.prev, { ...(o.guide ? { layoutGuide: true } : {}), ...(o.flag ? { styleSamples: true } : {}) });
  const shared = planAnchors(doc, page, spec, null, { layoutGuide: o.guide, previousPage: o.prev ?? null, ...(o.flag ? { samples: true } : {}) });
  return { server, shared };
};

const shapeOf = (attached: PlannedAnchor[]) => attached.map((a) => ({ path: a.path ?? LAYOUT_REFERENCE_PATH, kind: kindOf(a), slot: a.slot }));
const serverShape = (refs: PlannedReference[]) => refs.map((r) => ({ path: r.path, kind: r.kind, slot: r.slot }));

describe('planAnchors({samples}) === planPageReferences({styleSamples}) for every model × cast × places × guide × previous', () => {
  for (const strength of ['exact', 'inspired'] as const) {
    it(`${strength}: the same images in the same order and slots, a drawing always kept in view, none twice`, () => {
      const doc = ledComic(strength);
      const page1 = doc.pages[0];
      let compared = 0;
      let withSample = 0;
      for (const spec of IMAGE_MODELS) {
        for (let chars = 0; chars <= 4; chars += 1) {
          for (let places = 0; places <= 3; places += 1) {
            const page = pageWith(chars, places);
            for (const guide of [false, true]) {
              for (const prev of [undefined, page1]) {
                const { server, shared } = planBoth(doc, page, spec, { guide, prev, flag: true });
                const at = `${spec.id} chars=${chars} places=${places} guide=${guide} prev=${!!prev}`;
                expect(shapeOf(shared.attached), at).toEqual(serverShape(server));
                // The legend names match too: the drawings are numbered per kind on both sides.
                for (const [i, a] of shared.attached.entries()) if (a.source === 'sample') expect(server[i].label, at).toBe(a.name);
                // A drawing rides whenever the model has a slot it can take (a style slot, else an object slot).
                const canHold = spec.refs.total > (guide && server[0]?.kind === 'layout' ? 1 : 0) && (spec.refs.style > 0 || spec.refs.objects > (guide && server[0]?.kind === 'layout' ? 1 : 0));
                const samples = server.filter((r) => r.sample);
                if (canHold) {
                  expect(samples.length, at).toBeGreaterThan(0);
                  withSample += 1;
                }
                // The hidden drawing never rides; the starred one rides first; nothing is attached twice.
                expect(samples.map((r) => r.path), at).not.toContain('u/o/s/d3.png');
                if (samples.length) expect(samples[0].path, at).toBe('u/o/s/d2.png');
                const paths = server.map((r) => r.path);
                expect(new Set(paths).size, at).toBe(paths.length);
                // Never the board while the drawings lead.
                expect(paths, at).not.toContain('u/o/h/board.webp');
                compared += 1;
              }
            }
          }
        }
      }
      expect(compared).toBe(IMAGE_MODELS.length * 5 * 4 * 2 * 2);
      expect(withSample).toBeGreaterThan(0);
    });
  }

  it('labels: Exactly like mine names the drawings THE ARTIST\'S OWN DRAWING n, and an inspiration-only one STYLE SOURCE n', () => {
    const spec = IMAGE_MODELS.reduce((a, b) => (b.refs.style > a.refs.style ? b : a));
    const exact = planAnchors(ledComic('exact'), pageWith(1, 1), spec, null, { samples: true }).attached.filter((a) => a.source === 'sample');
    expect(exact.map((a) => a.name)).toEqual([`${SAMPLE_LABEL} 1`, `${SAMPLE_LABEL} 2`, `${SOURCE_LABEL} 1`].slice(0, exact.length));
    const inspired = planAnchors(ledComic('inspired'), pageWith(1, 1), spec, null, { samples: true }).attached.filter((a) => a.source === 'sample');
    expect(inspired.every((a) => a.name.startsWith(SOURCE_LABEL))).toBe(true);
  });
});

describe('flag off, or a comic the drawings do not lead: exactly today', () => {
  it('the same plan as the same comic with no lead, on both sides', () => {
    const led = ledComic('exact');
    const notLed = ledComic('exact', (d) => {
      delete d.style.lead;
      delete d.style.strength;
    });
    const page1 = led.pages[0];
    for (const spec of IMAGE_MODELS) {
      for (const chars of [0, 2, 4]) {
        for (const places of [0, 3]) {
          const page = pageWith(chars, places);
          for (const guide of [false, true]) {
            const off = planBoth(led, page, spec, { guide, prev: page1, flag: false });
            const today = planBoth(notLed, page, spec, { guide, prev: page1, flag: false });
            const flagOnNotLed = planBoth(notLed, page, spec, { guide, prev: page1, flag: true });
            expect(off.server).toEqual(today.server);
            expect(off.shared).toEqual(today.shared);
            expect(flagOnNotLed.server).toEqual(today.server);
            expect(flagOnNotLed.shared).toEqual(today.shared);
            expect(off.server.some((r) => r.sample)).toBe(false);
          }
        }
      }
    }
  });

  it('every drawing hidden: not led, so today\'s style block (the board) rides', () => {
    const doc = ledComic('exact', (d) => {
      d.style.refs = (d.style.refs ?? []).map((r) => ({ ...r, hidden: true }));
    });
    const spec = IMAGE_MODELS.find((m) => m.refs.objects >= 2)!;
    const refs = planPageReferences(doc, pageWith(1, 0), spec, undefined, { styleSamples: true });
    expect(refs.some((r) => r.sample)).toBe(false);
    expect(refs.map((r) => r.path)).toContain('u/o/h/board.webp');
  });
});
