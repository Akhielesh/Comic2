// The Director's per-page choice (LAY-1; docs/features/page-compositions.md): a 500-plan seeded property test of the
// hard rules, a golden beat map, and the custom-page metrics on six synthetic books. Synthetic data only.

import { describe, expect, it } from 'vitest';
import {
  createEmptyDoc,
  emptyRender,
  LAYOUT_BEATS,
  LAYOUT_FAMILY_IDS,
  LAYOUT_VARIETIES,
  type AspectRatio,
  type Box,
  type ComicDoc,
  type ComicKind,
  type LayoutBeat,
  type LayoutFamilyId,
  type LayoutVariety,
  type Page,
  type Panel
} from '../doc';
import { needMeter } from '../density';
import { drawnLayoutBoxes } from '../pageGeometry';
import {
  candidatesFor,
  chooseCompositions,
  compositionBoxes,
  compositionById,
  compositionFit,
  compositionLayout,
  compositionOf,
  differs,
  drawableFor,
  fillsTheView,
  inFamily,
  isStickyPage,
  kidsFamiliesFor,
  opensNewPlace,
  suitsKind,
  withChoices,
  type Candidate
} from './index';
import { COMPOSE_LIMITS } from '../limits';

const WORDS = 'the lamp went out and the harbor bells rang twice before anyone on the pier understood why the boats had turned so early'.split(' ');
const say = (n: number, seed: number) => Array.from({ length: n }, (_, i) => WORDS[(seed + i) % WORDS.length]).join(' ');

/** A small seeded generator (mulberry32). */
const rngOf = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

interface BookSpec {
  id: string;
  kind: ComicKind;
  family: LayoutFamilyId;
  variety: LayoutVariety;
  rtl?: boolean;
  aspect?: AspectRatio;
  /** Per page: panel count, words per panel, place index, and optional sticky state. */
  pages: { panels: number; words: number[]; place: number; establishing?: boolean; sticky?: 'person' | 'drawn' }[];
}

const bookOf = (spec: BookSpec): ComicDoc => {
  const doc = createEmptyDoc(spec.id, 'Synthetic', 1);
  doc.format.kind = spec.kind;
  doc.format.pageAspect = spec.aspect ?? (spec.kind === 'webtoon' ? '9:16' : '2:3');
  doc.format.readingDirection = spec.rtl ? 'rtl' : 'ltr';
  doc.format.layoutFamily = spec.family;
  doc.format.layoutVariety = spec.variety;
  doc.pages = spec.pages.map((p, i) => {
    const panels = Array.from({ length: p.panels }, (_, k) => ({
      id: `pn_${i}_${k}`,
      n: k + 1,
      size: 'medium',
      shot: k === 0 && p.establishing ? 'establishing' : 'medium',
      action: 'a',
      castIds: [],
      placeId: `pl_${p.place}`,
      lines: p.words[k] ? [{ id: `ln_${i}_${k}`, kind: 'speech', text: say(p.words[k], i * 7 + k) }] : []
    })) as unknown as Panel[];
    const page = { id: `pg_${i + 1}`, n: i + 1, summary: '', layout: '', render: emptyRender(), panels } as unknown as Page;
    return page;
  });
  // Sticky pages: a layout the person chose, or a drawn page (laid out with a Classic template).
  spec.pages.forEach((p, i) => {
    if (!p.sticky) return;
    const page = doc.pages[i];
    const pool = candidatesFor(doc, page.panels.length, {});
    const entry = pool[0]?.entry;
    if (!entry) return;
    const solved = compositionLayout(entry, { rtl: spec.rtl, kind: spec.kind })!;
    page.layout = solved.layout;
    page.panels = page.panels.map((panel, k) => ({ ...panel, size: solved.sizes[k] }));
    if (p.sticky === 'person') page.composition = { id: entry.id, v: 1, by: 'person' };
    else page.render = { ...emptyRender(), status: 'done', asset: { path: `art/${page.id}.webp` } } as unknown as Page['render'];
  });
  return doc;
};

const beatsOf = (doc: ComicDoc, beats: readonly LayoutBeat[]) => Object.fromEntries(doc.pages.map((p, i) => [p.id, { beat: beats[i % beats.length] }]));

const boxesOn = (doc: ComicDoc, page: Page): Box[] => {
  const entry = page.composition ? compositionById(page.composition.id) : undefined;
  if (entry && drawableFor(entry) && !isStickyPage(page)) {
    return compositionBoxes(entry, { rtl: doc.format.readingDirection === 'rtl', kind: doc.format.kind, params: page.composition?.params });
  }
  return drawnLayoutBoxes(doc, page);
};

const isRarePage = (page: Page): boolean =>
  page.panels.length === 1 || page.panels.some((p) => p.size === 'splash') || !!(page.composition && compositionById(page.composition.id)?.rare);

describe('chooseCompositions: the hard rules over 500 seeded plans', () => {
  it('never repeats, spaces rare pages, never overfills while a layout fits, opens new places wide, keeps sticky pages and kids caps', () => {
    const kinds: ComicKind[] = ['comic', 'manga', 'webtoon', 'storybook'];
    let repeatsChecked = 0;
    for (let seed = 1; seed <= 500; seed++) {
      const rnd = rngOf(seed);
      const kind = kinds[Math.floor(rnd() * kinds.length)];
      const family = LAYOUT_FAMILY_IDS[Math.floor(rnd() * LAYOUT_FAMILY_IDS.length)];
      const variety = LAYOUT_VARIETIES[Math.floor(rnd() * LAYOUT_VARIETIES.length)];
      const kids = rnd() < 0.2;
      const rtl = kind !== 'webtoon' && kind !== 'storybook' && rnd() < 0.3;
      const count = 3 + Math.floor(rnd() * 8);
      let place = 0;
      const pages: BookSpec['pages'] = Array.from({ length: count }, () => {
        const lo = kind === 'webtoon' ? 2 : 1;
        const hi = kind === 'storybook' ? 3 : 5;
        const panels = rnd() < 0.08 ? 1 : lo + Math.floor(rnd() * (hi - lo + 1));
        const move = rnd() < 0.25;
        if (move) place += 1;
        const words = Array.from({ length: panels }, () => (rnd() < 0.08 ? 70 : Math.floor(rnd() * 22)));
        const r = rnd();
        return { panels, words, place, establishing: move && rnd() < 0.5, sticky: r < 0.07 ? ('person' as const) : r < 0.14 ? ('drawn' as const) : undefined };
      });
      const doc = bookOf({ id: `doc_prop_${seed}`, kind, family, variety, rtl, pages });
      const hints = beatsOf(doc, Array.from({ length: count }, () => LAYOUT_BEATS[Math.floor(rnd() * LAYOUT_BEATS.length)]));
      const choices = chooseCompositions(doc, { hints, kids });
      // Deterministic for the doc.
      expect(chooseCompositions(doc, { hints, kids })).toEqual(choices);
      // Sticky pages are never touched.
      for (const c of choices) expect(isStickyPage(doc.pages.find((p) => p.id === c.pageId)!)).toBe(false);
      const after: ComicDoc = { ...doc, pages: withChoices(doc.pages, choices) };
      const meter = needMeter(after);
      const boxes = after.pages.map((p) => boxesOn(after, p));
      const candsOf = (page: Page): Candidate[] => candidatesFor(after, page.panels.length, { kids });
      const fitsOf = (page: Page, cand: Candidate) => compositionFit(after, page, cand.entry, cand.params, meter)!.worst !== 'overfull';
      /** A different, fitting, ordinary layout for page i that repeats neither neighbour: the chooser would have taken it. */
      const escape = (i: number, extra: (c: Candidate) => boolean = () => true): boolean => {
        const page = after.pages[i];
        if (isStickyPage(page)) return false;
        return candsOf(page).some(
          (c) => !c.entry.rare && fitsOf(page, c) && extra(c) && (i === 0 || differs(boxes[i - 1], c.boxes)) && (i === after.pages.length - 1 || differs(boxes[i + 1], c.boxes))
        );
      };

      after.pages.forEach((page, i) => {
        if (isStickyPage(page)) {
          expect(page).toBe(doc.pages[i]);
          return;
        }
        expect(page.composition?.by, `seed ${seed} page ${page.n}`).toBe('director');
        expect(page.composition?.beat).toBe(hints[page.id].beat);
        const entry = compositionById(page.composition!.id)!;
        expect(drawableFor(entry)).toBe(true);
        expect(suitsKind(entry, kind)).toBe(true);
        // The page's layout agrees with its composition.
        expect(compositionOf(after, page)?.id).toBe(entry.id);
        // Never overfull while some layout with the page's panel count fits.
        const chosen = { entry, params: page.composition!.params, boxes: boxes[i] } as Candidate;
        if (!fitsOf(page, chosen)) expect(candsOf(page).some((c) => fitsOf(page, c)), `seed ${seed} page ${page.n}`).toBe(false);
        // Kids: calm layouts in the kids families whenever one exists for the panel count.
        if (kids) {
          const calmFamilies = kidsFamiliesFor(kind);
          const calmExists = candsOf(page).some((c) => c.entry.energy <= COMPOSE_LIMITS.kidsEnergy && c.entry.families.some((f) => calmFamilies.includes(f)));
          if (calmExists) {
            expect(entry.energy, `seed ${seed}`).toBeLessThanOrEqual(COMPOSE_LIMITS.kidsEnergy);
            expect(entry.families.some((f) => calmFamilies.includes(f))).toBe(true);
          }
        }
        // A rare page on a page that had an ordinary choice stays rareEvery pages from any other rare page.
        if (entry.rare && page.panels.length > 1) {
          const near = after.pages.some((q, k) => k !== i && Math.abs(k - i) < COMPOSE_LIMITS.rareEvery && isRarePage(q));
          if (near) expect(escape(i), `seed ${seed} page ${page.n}`).toBe(false);
        }
        // A page that opens a new place starts on a picture that fills the view whenever one fits without a repeat.
        if (opensNewPlace(page, after.pages[i - 1]) && !fillsTheView(boxes[i][0])) {
          expect(escape(i, (c) => fillsTheView(c.boxes[0])), `seed ${seed} page ${page.n}`).toBe(false);
        }
      });
      // Never the same page twice in a row while either page had a way out.
      for (let i = 1; i < after.pages.length; i++) {
        if (differs(boxes[i - 1], boxes[i])) continue;
        repeatsChecked += 1;
        expect(escape(i) || escape(i - 1), `seed ${seed} pages ${i}-${i + 1}`).toBe(false);
      }
    }
    // The generator does produce forced repeats (one-panel runs, sticky pairs), so the escape check ran.
    expect(repeatsChecked).toBeGreaterThan(0);
  }, 240_000);

  it('changes nothing in an older comic (no family) or a handmade book', () => {
    const spec: BookSpec = { id: 'doc_legacy', kind: 'comic', family: 'cinematic', variety: 'varied', pages: [{ panels: 3, words: [5, 5, 5], place: 0 }] };
    const legacy = bookOf(spec);
    delete legacy.format.layoutFamily;
    expect(chooseCompositions(legacy)).toEqual([]);
    const handmade = { ...bookOf(spec), handmade: {} } as unknown as ComicDoc;
    expect(chooseCompositions(handmade)).toEqual([]);
  });

  it('re-picks only the pages asked for, and Shuffle avoids the current layout', () => {
    const doc = bookOf({
      id: 'doc_shuffle',
      kind: 'comic',
      family: 'cinematic',
      variety: 'varied',
      pages: [3, 4, 3, 2].map((panels, i) => ({ panels, words: Array(panels).fill(6), place: i }))
    });
    const first = { ...doc, pages: withChoices(doc.pages, chooseCompositions(doc)) };
    const page = first.pages[2];
    const again = chooseCompositions(first, { pageIds: [page.id], avoid: { [page.id]: [page.composition!.id] } });
    expect(again).toHaveLength(1);
    expect(again[0].pageId).toBe(page.id);
    expect(again[0].composition.id).not.toBe(page.composition!.id);
  });
});

const CINEMATIC_BEATS: LayoutBeat[] = ['establish', 'talk', 'build', 'reveal', 'quiet', 'action', 'climax', 'talk', 'turn', 'close'];

describe('the golden beat map', () => {
  const doc = bookOf({
    id: 'doc_golden_beats',
    kind: 'comic',
    family: 'cinematic',
    variety: 'varied',
    pages: [3, 2, 4, 3, 2, 5, 1, 3, 2, 3].map((panels, i) => ({ panels, words: Array(panels).fill(7), place: i < 5 ? 0 : 1, establishing: i === 0 || i === 5 }))
  });
  const hints = beatsOf(doc, CINEMATIC_BEATS);
  const pages = withChoices(doc.pages, chooseCompositions(doc, { hints }));
  const ids = pages.map((p) => p.composition?.id);

  it('lays each moment out for itself (pinned)', () => {
    expect(ids).toMatchInlineSnapshot(`
      [
        "big-top-two",
        "two-tiers",
        "tall-three",
        "reveal-bottom",
        "hero-inset",
        "action-strip",
        "splash",
        "tall-left-two",
        "impact-pair",
        "two-big-bottom",
      ]
    `);
  });

  it('reveals on a big picture, talks on even ones, and climaxes on a splash', () => {
    const at = (beat: LayoutBeat) => pages.filter((_, i) => CINEMATIC_BEATS[i] === beat).map((p) => compositionById(p.composition!.id)!);
    for (const e of at('reveal')) expect(['big-reveal', 'reveal-bottom', 'impact-pair', 'splash', 'letterbox']).toContain(e.id);
    for (const e of at('talk')) expect(e.beats).toContain('talk');
    for (const e of at('climax')) expect(e.energy).toBeGreaterThanOrEqual(4);
    // The opening page starts on a picture that fills the view.
    expect(fillsTheView(compositionBoxes(compositionById(ids[0]!)!, { kind: 'comic' })[0])).toBe(true);
  });
});

/** The six synthetic books (LAY spec §3.1). */
const BOOKS: (BookSpec & { beats: LayoutBeat[]; kids?: boolean; varied: boolean; nonGrid?: boolean })[] = [
  {
    id: 'doc_book_bedtime',
    kind: 'storybook',
    family: 'picturebook',
    variety: 'steady',
    kids: true,
    varied: false,
    beats: ['open', 'quiet', 'talk', 'build', 'reveal', 'quiet', 'turn', 'talk', 'climax', 'close'],
    pages: [1, 2, 2, 3, 2, 1, 2, 3, 2, 2, 1, 2].map((panels, i) => ({ panels, words: Array(panels).fill(12), place: Math.floor(i / 4) }))
  },
  {
    id: 'doc_book_action',
    kind: 'comic',
    family: 'action',
    variety: 'varied',
    varied: true,
    beats: ['establish', 'build', 'action', 'action', 'climax', 'talk', 'turn', 'action', 'reveal', 'close'],
    pages: [3, 4, 5, 4, 1, 3, 2, 5, 3, 3, 4, 2].map((panels, i) => ({ panels, words: Array(panels).fill(6), place: Math.floor(i / 5) }))
  },
  {
    id: 'doc_book_manga',
    kind: 'manga',
    family: 'manga',
    variety: 'varied',
    rtl: true,
    varied: true,
    nonGrid: true,
    beats: ['open', 'talk', 'build', 'turn', 'reveal', 'quiet', 'action', 'talk', 'climax', 'close'],
    pages: [3, 4, 3, 5, 3, 2, 4, 4, 1, 3, 5, 2].map((panels, i) => ({ panels, words: Array(panels).fill(7), place: Math.floor(i / 6) }))
  },
  {
    id: 'doc_book_webtoon',
    kind: 'webtoon',
    family: 'webtoon',
    variety: 'varied',
    varied: true,
    beats: ['open', 'build', 'reveal', 'talk', 'quiet', 'montage', 'climax', 'close'],
    pages: [3, 2, 4, 3, 5, 2, 3, 4, 3, 2].map((panels, i) => ({ panels, words: Array(panels).fill(8), place: Math.floor(i / 5) }))
  },
  {
    id: 'doc_book_strip',
    kind: 'strip',
    family: 'strip',
    variety: 'steady',
    varied: false,
    beats: ['talk', 'turn', 'close'],
    pages: [3, 4, 3, 3, 4, 4].map((panels, i) => ({ panels, words: Array(panels).fill(6), place: i }))
  },
  {
    id: 'doc_book_travel',
    kind: 'comic',
    family: 'quiet',
    variety: 'varied',
    aspect: '3:2',
    varied: true,
    beats: ['establish', 'quiet', 'talk', 'montage', 'quiet', 'establish', 'reveal', 'talk', 'quiet', 'close'],
    pages: [2, 3, 4, 4, 2, 3, 2, 3, 4, 2].map((panels, i) => ({ panels, words: Array(panels).fill(10), place: Math.floor(i / 3), establishing: i % 3 === 0 }))
  }
];

describe('custom-page metrics on six books', () => {
  for (const spec of BOOKS) {
    it(spec.id.replace('doc_book_', ''), () => {
      const doc = bookOf(spec);
      const hints = beatsOf(doc, spec.beats);
      const pages = withChoices(doc.pages, chooseCompositions(doc, { hints, kids: spec.kids }));
      const after = { ...doc, pages };
      const entries = pages.map((p) => compositionById(p.composition!.id)!);
      const boxes = pages.map((p) => boxesOn(after, p));
      // Every page's composition carries the page's beat.
      pages.forEach((p, i) => expect(p.composition?.beat).toBe(spec.beats[i % spec.beats.length]));
      // Never two consecutive pages with the same signature (a strip has one shape per panel count: exempt, as the
      // splash rule exempts it).
      if (spec.kind !== 'strip') for (let i = 1; i < pages.length; i++) expect(differs(boxes[i - 1], boxes[i]), `${spec.id} ${i}`).toBe(true);
      if (spec.varied) {
        // Distinct signatures on at least half the pages, and at least four distinct compositions.
        const distinct: Box[][] = [];
        for (const b of boxes) if (distinct.every((d) => differs(d, b))) distinct.push(b);
        expect(distinct.length / pages.length).toBeGreaterThanOrEqual(0.5);
        expect(new Set(entries.map((e) => e.id)).size).toBeGreaterThanOrEqual(4);
      } else {
        // Steady books stay in their family.
        for (const e of entries) expect(inFamily(e, spec.family), `${spec.id} ${e.id}`).toBe(true);
        if (spec.kind !== 'strip') expect(new Set(pages.map((p) => JSON.stringify(p.composition))).size).toBeGreaterThanOrEqual(4);
      }
      // Manga: non-grid (a composition from beyond the Classic templates) on at least 40% of pages.
      if (spec.nonGrid) expect(entries.filter((e) => e.families[0] !== 'classic').length / pages.length).toBeGreaterThanOrEqual(0.4);
      if (spec.kids) for (const e of entries) expect(e.energy).toBeLessThanOrEqual(COMPOSE_LIMITS.kidsEnergy);
    });
  }
});

describe('what the page is about', () => {
  it('is never tucked into a corner, however long the plain pages have run', () => {
    // Ten two-panel pages about their second picture: a big picture with a corner inset would break the grid, but the
    // inset would be the page's own moment.
    const doc = bookOf({ id: 'doc_star_corner', kind: 'comic', family: 'cinematic', variety: 'varied', pages: Array.from({ length: 10 }, () => ({ panels: 2, words: [6, 9], place: 1 })) });
    const beats: LayoutBeat[] = ['build', 'climax', 'turn', 'action', 'reveal'];
    const hints = Object.fromEntries(doc.pages.map((p, i) => [p.id, { beat: beats[i % beats.length], star: 2 }]));
    const pages = withChoices(doc.pages, chooseCompositions(doc, { hints, cells: false }));
    for (const p of pages) {
      const [first, star] = boxesOn({ ...doc, pages }, p).map((b) => b.w * b.h);
      expect(star, p.composition!.id).toBeGreaterThan(0.25 * first);
    }
  });
});
