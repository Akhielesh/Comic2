// The composition catalog (LAY-1; docs/features/page-compositions.md): about fifty page layouts in nine families, each
// with the beats it serves, its energy, the formats it suits and the reason the Director gives for it. Pure data plus
// the row specs that become layout sentences (solve.ts). The Classic family is the editor's fifteen page templates
// (editor/templates.ts is now a view over it, same ids, same sentences). Row-safe entries are drawn today through
// pageGeometry's row blueprint, so their boxes are exactly today's; the rest (the Originals' editorial pages, the
// stagger pair) carry a row-safe `fallback` and their own geometry. LAY-2: where composed pages are drawn into cells
// (composition/cells.ts cellsMode), every generated entry without word zones is drawn to its own frames, shapes and
// edges; the editorial entries that need word zones wait for LAY-4 and are drawn as their fallback.

import type { Box, CellEdge, CellShadow, CellShape, ComicKind, CompositionParams, LayoutBeat, LayoutFamilyId, PanelSize } from '../doc.js';
import { GRAMMAR } from './grammar.js';

/** One band of a row-safe page, in parseLayout's vocabulary. `tall: 'start'` puts a span's tall panel on the reading
 *  start side (left, or right in right-to-left books); `size` picks the row-weight word. */
export type RowSpec =
  | { t: 'one'; size?: 'wide' | 'short' | 'large' | 'dominant' }
  | { t: 'row'; k: 2 | 3 | 4; size?: 'equal' | 'small' | 'large' }
  | { t: 'span'; tall: 'start' | 'end'; stacked: 1 | 2 | 3 };

/** How a row-safe entry is written: bands of rows, a webtoon stack, a splash, or (Classic) its exact template sentence. */
export type LayoutSpec =
  | { mode: 'rows'; rows: readonly RowSpec[] }
  | { mode: 'stack'; n: number; tall?: readonly number[] }
  | { mode: 'splash' }
  | { mode: 'sentence'; sentence: string; sizes: readonly PanelSize[]; webtoon?: true };

export type CompositionAspect = 'any' | 'portrait' | 'landscape';

export interface CompositionEntry {
  id: string;
  /** Its families, home first (a shape a family shares is one entry, so a page never repeats under two names). */
  families: readonly LayoutFamilyId[];
  /** Plain-words name shown in the sheet and the why line. */
  name: string;
  /** The name kids see (no jargon); absent: `name` is already plain. */
  kidName?: string;
  panels: number;
  /** The moments it serves, best first. */
  beats: readonly LayoutBeat[];
  /** 1 calm … 5 explosive. */
  energy: 1 | 2 | 3 | 4 | 5;
  kinds: readonly ComicKind[];
  aspects: CompositionAspect;
  /** Expressible as a row sentence: drawn today, offered in the sheet, picked by the Director. */
  rowSafe: boolean;
  /** Row-safe entries: the sentence and sizes. */
  layout?: LayoutSpec;
  /** Generated entries: frames for a page aspect (width / height), left to right; solve.ts mirrors them. */
  boxes?: (aspect: number, params: CompositionParams) => Box[];
  /** Generated entries: the row-safe entry drawn in their place (and whose sentence and sizes the page carries). */
  fallback?: string;
  /** LAY-2: the page needs word zones (LAY-4): drawn as its fallback until then, even in cells mode. */
  zones?: true;
  /** LAY-2 cells: per slot, a convex polygon in the slot's frame units or an ellipse (absent: the rectangle). */
  shapes?: readonly (CellShape | undefined)[];
  /** LAY-2 cells: per slot, how its sides meet the page (absent: straight). */
  edges?: readonly (CellEdge | undefined)[];
  /** LAY-2 cells: per slot, its place in the drawing order when reading order is not it (a look read before the big
   *  picture it sits on is painted after it). Absent: reading order. */
  z?: readonly (number | undefined)[];
  /** Its `fallback` is this same page drawn in plain rows: where both could be drawn, only this one is offered. */
  twin?: true;
  /** Kept out of the Director's picks (a layout the eval says models draw badly); a person can still choose it. None is
   *  held now. */
  hold?: true;
  /** LAY-2 cells: an offset shadow under every picture of the page. */
  shadow?: CellShadow;
  /** A splash or a burst: at most once in COMPOSE_LIMITS.rareEvery pages. */
  rare?: true;
  /** Which free parameters apply. */
  params: { mirror?: true; hero?: true; split?: true };
  /** The reason, in a few words ("one big picture, two small reactions"). */
  why: string;
  /** The reason kids read. */
  kidWhy?: string;
  /** A caution shown with it (Classic templates' notes). */
  note?: string;
}

const PAGE_BOOKS: readonly ComicKind[] = ['comic', 'manga', 'storybook'];
const PAGES_AND_STRIPS: readonly ComicKind[] = ['comic', 'manga', 'storybook', 'strip'];
const WEBTOON: readonly ComicKind[] = ['webtoon'];
const STRIP: readonly ComicKind[] = ['strip'];

const W = 'Row 1: one wide panel across the full width (panel 1).';
const classic = (
  id: string,
  name: string,
  panels: number,
  sentence: string,
  sizes: PanelSize[],
  more: Partial<CompositionEntry> & Pick<CompositionEntry, 'beats' | 'energy' | 'why'>
): CompositionEntry => ({
  id,
  families: ['classic'],
  name,
  panels,
  kinds: PAGE_BOOKS,
  aspects: 'any',
  rowSafe: true,
  layout: { mode: 'sentence', sentence, sizes },
  params: {},
  ...more
});

const rows = (...r: RowSpec[]): LayoutSpec => ({ mode: 'rows', rows: r });

/** Tiers of full-width strips (the Originals' editorial pages): side margin, tops and heights in page units. */
const tiers = (x: number, w: number, bands: [number, number][]): Box[] => bands.map(([y, h]) => ({ x, y, w, h }));
const splitOf = (p: CompositionParams, fallback: number) => (typeof p.split === 'number' ? p.split : fallback);

const r4 = (v: number) => Math.round(v * 10000) / 10000;
/**
 * LAY-2: `n` full-width bands cut apart by slanted lines (each falls `tilt` of the page from the reading start side to
 * the far side), COMPOSE_LIMITS.guideGapMin-ish white between them. Each band's frame is its bounding box and its shape
 * the four-sided cell inside it (frame units), so neighbouring frames overlap only where the white gap runs.
 */
const slantBands = (n: number, tilt: number): { boxes: Box[]; shapes: CellShape[] } => {
  const top = 0.03;
  const bottom = 0.97;
  const gap = 0.018;
  const lines = Array.from({ length: n + 1 }, (_, k) => {
    if (k === 0) return { l: top, r: top };
    if (k === n) return { l: bottom, r: bottom };
    const y = top + (k * (bottom - top)) / n;
    return { l: y + tilt / 2, r: y - tilt / 2 };
  });
  const boxes: Box[] = [];
  const shapes: CellShape[] = [];
  for (let i = 0; i < n; i++) {
    const up = i === 0 ? lines[0] : { l: lines[i].l + gap / 2, r: lines[i].r + gap / 2 };
    const down = i === n - 1 ? lines[n] : { l: lines[i + 1].l - gap / 2, r: lines[i + 1].r - gap / 2 };
    const y = Math.min(up.l, up.r);
    const h = Math.max(down.l, down.r) - y;
    boxes.push({ x: 0.04, y: r4(y), w: 0.92, h: r4(h) });
    const fy = (v: number) => r4((v - y) / h);
    shapes.push({ kind: 'poly', pts: [0, fy(up.l), 1, fy(up.r), 1, fy(down.r), 0, fy(down.l)] });
  }
  return { boxes, shapes };
};
const SLANT_PAIR = slantBands(2, 0.1);
const SLANT_TRIO = slantBands(3, 0.08);

export const COMPOSITIONS: readonly CompositionEntry[] = [
  // ── Classic: the fifteen page templates (editor/templates.ts), sentences and sizes unchanged ────────────────
  classic('splash', 'Splash', 1, 'One full-page splash panel (panel 1).', ['splash'], {
    families: ['classic', 'cinematic', 'action'],
    kidName: 'One big picture',
    kinds: PAGES_AND_STRIPS,
    beats: ['reveal', 'climax', 'open'],
    energy: 4,
    rare: true,
    why: 'one picture fills the page',
    note: 'Use a splash at most once every 4 pages.'
  }),
  classic('two-tiers', 'Two tiers', 2, `${W} Row 2: one wide panel across the full width (panel 2).`, ['wide', 'wide'], {
    families: ['classic', 'quiet', 'picturebook', 'editorial'],
    kidName: 'Two pictures, top and bottom',
    beats: ['talk', 'quiet', 'establish', 'close'],
    energy: 2,
    why: 'two wide pictures, one above the other'
  }),
  classic(
    'hero-inset',
    'Hero + inset',
    2,
    'Row 1: one dominant splash panel across the full page (panel 1) with a small inset panel in its lower right corner (panel 2).',
    ['wide', 'small'],
    { families: ['classic', 'cinematic'], kidName: 'Big picture, little corner', beats: ['reveal', 'turn'], energy: 3, why: 'one big picture with a small reaction in its corner', note: 'The inset is for a silent reaction.' }
  ),
  classic('big-top-two', 'Big top + two', 3, `${W} Row 2: two equal panels side by side (panels 2–3).`, ['wide', 'medium', 'medium'], {
    families: ['classic', 'picturebook', 'strip'],
    kidName: 'Big picture, two small',
    kinds: PAGES_AND_STRIPS,
    beats: ['establish', 'talk', 'open'],
    energy: 2,
    why: 'a wide view, then two pictures side by side'
  }),
  classic(
    'two-big-bottom',
    'Two + big bottom',
    3,
    'Row 1: two equal panels side by side (panels 1–2). Row 2: one wide panel across the full width (panel 3).',
    ['medium', 'medium', 'wide'],
    { families: ['classic', 'strip'], kidName: 'Two small, then a big one', kinds: PAGES_AND_STRIPS, beats: ['build', 'turn', 'close'], energy: 2, why: 'two pictures lead into a wide one' }
  ),
  classic(
    'tall-left-two',
    'Tall left + two',
    3,
    'Rows 1–2: one tall panel on the left (panel 1) beside two stacked panels on the right (panels 2–3).',
    ['tall', 'medium', 'medium'],
    { families: ['classic', 'strip'], kinds: PAGES_AND_STRIPS, beats: ['action', 'build', 'talk'], energy: 3, why: 'one tall picture beside two small ones' }
  ),
  classic(
    'tall-right-two',
    'Tall right + two',
    3,
    'Rows 1–2: one tall panel on the right (panel 2) beside two stacked panels on the left (panels 1 and 3).',
    ['medium', 'tall', 'medium'],
    { beats: ['turn', 'build', 'talk'], energy: 3, why: 'two small pictures beside one tall one' }
  ),
  classic(
    'three-tiers',
    'Three tiers',
    3,
    `${W} Row 2: one wide panel across the full width (panel 2). Row 3: one wide panel across the full width (panel 3).`,
    ['wide', 'wide', 'wide'],
    { families: ['classic', 'editorial'], kidName: 'Three pictures, top to bottom', beats: ['talk', 'build', 'quiet'], energy: 2, why: 'three wide pictures, top to bottom' }
  ),
  classic(
    'four-grid',
    'Four grid',
    4,
    'Row 1: two equal panels side by side (panels 1–2). Row 2: two equal panels side by side (panels 3–4).',
    ['medium', 'medium', 'medium', 'medium'],
    { families: ['classic', 'strip'], kinds: PAGES_AND_STRIPS, beats: ['talk', 'montage'], energy: 2, why: 'four even pictures' }
  ),
  classic(
    'wide-tall-left-two',
    'Wide + tall left + two',
    4,
    `${W} Rows 2–3: one tall panel on the left (panel 2) beside two stacked panels on the right (panels 3–4).`,
    ['wide', 'tall', 'medium', 'medium'],
    { beats: ['establish', 'build'], energy: 3, why: 'a wide view, then a tall picture beside two small ones' }
  ),
  classic(
    'wide-two-wide',
    'Wide / two / wide',
    4,
    `${W} Row 2: two equal panels side by side (panels 2–3). Row 3: one wide panel across the full width (panel 4).`,
    ['wide', 'medium', 'medium', 'wide'],
    { beats: ['establish', 'talk', 'close'], energy: 2, why: 'wide views around two small pictures', note: 'Two small panels: keep them nearly silent.' }
  ),
  classic(
    'fast-five',
    'Fast five',
    5,
    `${W} Row 2: two equal panels side by side (panels 2–3). Row 3: two equal panels side by side (panels 4–5).`,
    ['wide', 'medium', 'medium', 'medium', 'medium'],
    { families: ['classic', 'action'], beats: ['action', 'montage'], energy: 4, why: 'a wide view, then four quick pictures', note: 'For fast action with few words.' }
  ),
  {
    ...classic('stack-2', 'Two stacked', 2, 'Stacked vertically: 2 full-width panels (panels 1–2), top to bottom.', ['wide', 'wide'], {
      families: ['classic', 'webtoon'],
      kinds: WEBTOON,
      beats: ['talk', 'quiet'],
      energy: 2,
      why: 'two even beats down the scroll',
      kidWhy: 'two pictures, one under the other'
    }),
    layout: { mode: 'sentence', sentence: 'Stacked vertically: 2 full-width panels (panels 1–2), top to bottom.', sizes: ['wide', 'wide'], webtoon: true }
  },
  {
    ...classic('stack-3', 'Three stacked', 3, 'Stacked vertically: 3 full-width panels (panels 1–3), top to bottom.', ['wide', 'wide', 'wide'], {
      families: ['classic', 'webtoon'],
      kinds: WEBTOON,
      beats: ['talk', 'build'],
      energy: 2,
      why: 'three even beats down the scroll',
      kidWhy: 'three pictures, one under the other'
    }),
    layout: { mode: 'sentence', sentence: 'Stacked vertically: 3 full-width panels (panels 1–3), top to bottom.', sizes: ['wide', 'wide', 'wide'], webtoon: true }
  },
  {
    ...classic('stack-4', 'Four stacked', 4, 'Stacked vertically: 4 full-width panels (panels 1–4), top to bottom.', ['wide', 'wide', 'wide', 'wide'], {
      families: ['classic', 'webtoon'],
      kinds: WEBTOON,
      beats: ['talk', 'montage'],
      energy: 2,
      why: 'four even beats down the scroll',
      kidWhy: 'four pictures, one under the other'
    }),
    layout: { mode: 'sentence', sentence: 'Stacked vertically: 4 full-width panels (panels 1–4), top to bottom.', sizes: ['wide', 'wide', 'wide', 'wide'], webtoon: true }
  },

  // ── Cinematic ──────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'establish-wide',
    families: ['cinematic', 'picturebook', 'quiet'],
    name: 'Wide view + strip',
    kidName: 'Big picture, small strip',
    panels: 2,
    beats: ['establish', 'open', 'quiet'],
    energy: 2,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'one', size: 'large' }, { t: 'one', size: 'short' }),
    params: { hero: true },
    why: 'a big wide view, then a thin strip',
    kidWhy: 'a big picture, then a small one'
  },
  {
    id: 'letterbox',
    families: ['cinematic', 'quiet'],
    name: 'Letterbox',
    kidName: 'Thin, big, thin',
    panels: 3,
    beats: ['establish', 'reveal', 'quiet'],
    energy: 3,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'one', size: 'short' }, { t: 'one', size: 'dominant' }, { t: 'one', size: 'short' }),
    params: { hero: true },
    why: 'thin strips around one big moment',
    kidWhy: 'a big picture in the middle'
  },
  {
    id: 'big-reveal',
    families: ['cinematic', 'action'],
    name: 'Big reveal',
    panels: 3,
    beats: ['reveal', 'climax', 'open'],
    energy: 4,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'one', size: 'dominant' }, { t: 'row', k: 2, size: 'equal' }),
    params: { hero: true },
    why: 'one big picture, two small reactions'
  },
  {
    id: 'reveal-bottom',
    families: ['cinematic', 'action', 'manga'],
    name: 'Reveal below',
    panels: 3,
    beats: ['reveal', 'turn', 'climax'],
    energy: 4,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'row', k: 2, size: 'small' }, { t: 'one', size: 'dominant' }),
    params: { hero: true },
    why: 'two small beats, then the big picture',
    kidWhy: 'two small pictures, then a big one'
  },
  {
    id: 'film-strip',
    families: ['cinematic', 'quiet'],
    name: 'Film strip',
    kidName: 'Four strips',
    panels: 4,
    beats: ['montage', 'build', 'quiet'],
    energy: 3,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'one', size: 'short' }, { t: 'one', size: 'short' }, { t: 'one', size: 'short' }, { t: 'one', size: 'short' }),
    params: {},
    why: 'four wide strips, like frames of film'
  },
  {
    id: 'cine-five',
    families: ['cinematic', 'manga'],
    name: 'Wide + four',
    panels: 5,
    beats: ['establish', 'montage'],
    energy: 4,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'one', size: 'large' }, { t: 'row', k: 2, size: 'small' }, { t: 'row', k: 2, size: 'small' }),
    params: { hero: true },
    why: 'a big wide view, then four small beats',
    kidWhy: 'a big picture, then four small ones'
  },
  {
    id: 'side-by-side',
    families: ['cinematic', 'picturebook', 'quiet', 'manga', 'editorial'],
    name: 'Side by side',
    kidName: 'Two pictures, side by side',
    panels: 2,
    beats: ['talk', 'turn', 'quiet'],
    energy: 2,
    kinds: PAGES_AND_STRIPS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'row', k: 2, size: 'equal' }),
    params: {},
    why: 'two tall pictures side by side',
    kidWhy: 'two pictures next to each other'
  },

  // ── Manga ──────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'slice-beat',
    families: ['manga', 'cinematic'],
    name: 'Slice + two',
    panels: 3,
    beats: ['talk', 'build'],
    energy: 3,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'one', size: 'short' }, { t: 'row', k: 2, size: 'large' }),
    params: { hero: true },
    why: 'a thin slice, then two big pictures'
  },
  {
    id: 'manga-span-four',
    families: ['manga', 'action'],
    name: 'Tall + two + slice',
    panels: 4,
    beats: ['action', 'turn'],
    energy: 4,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'span', tall: 'start', stacked: 2 }, { t: 'one', size: 'short' }),
    params: { mirror: true, hero: true },
    why: 'a tall picture beside two, then a thin slice'
  },
  {
    id: 'tall-three',
    families: ['manga', 'cinematic'],
    name: 'Tall + three',
    panels: 4,
    beats: ['build', 'talk'],
    energy: 3,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'span', tall: 'start', stacked: 3 }),
    params: { mirror: true },
    why: 'one tall picture beside three small ones'
  },
  {
    id: 'wide-three-small',
    families: ['manga', 'cinematic'],
    name: 'Wide + three small',
    panels: 4,
    beats: ['establish', 'montage'],
    energy: 3,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'one', size: 'large' }, { t: 'row', k: 3, size: 'small' }),
    params: { hero: true },
    why: 'a big wide view, then three quick beats',
    kidWhy: 'a big picture, then three small ones'
  },
  {
    id: 'manga-five',
    families: ['manga'],
    name: 'Two + tall + two',
    panels: 5,
    beats: ['build', 'action'],
    energy: 4,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'row', k: 2, size: 'equal' }, { t: 'span', tall: 'end', stacked: 2 }),
    params: { mirror: true, hero: true },
    why: 'two beats, then a tall picture beside two',
    kidWhy: 'two pictures, then a tall one beside two more'
  },
  {
    id: 'stagger-pair',
    families: ['manga', 'editorial'],
    name: 'Stagger pair',
    panels: 2,
    beats: ['turn', 'talk', 'quiet'],
    energy: 3,
    kinds: PAGE_BOOKS,
    aspects: 'portrait',
    rowSafe: false,
    fallback: 'side-by-side',
    boxes: (_a, p) => {
      const h = Math.min(0.84, 0.81 + 0.5 * (splitOf(p, 0.5) - 0.5));
      return [
        { x: 0.05, y: 0.04, w: 0.44, h },
        { x: 0.51, y: 0.14, w: 0.44, h }
      ];
    },
    params: { split: true },
    why: 'two tall pictures, the second set lower'
  },
  {
    id: 'offset-trio',
    families: ['manga', 'editorial'],
    name: 'Offset two + wide',
    panels: 3,
    beats: ['talk', 'build'],
    energy: 3,
    kinds: PAGE_BOOKS,
    aspects: 'portrait',
    rowSafe: false,
    fallback: 'two-big-bottom',
    boxes: (_a, p) => {
      const h = Math.min(0.47, 0.8 * splitOf(p, 0.47));
      return [
        { x: 0.05, y: 0.04, w: 0.44, h: 0.39 },
        { x: 0.51, y: 0.07, w: 0.44, h: 0.38 },
        { x: 0.05, y: 0.95 - h, w: 0.88, h }
      ];
    },
    params: { split: true },
    why: 'two pictures set off from each other over a wide one'
  },

  // ── Action ─────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'impact-pair',
    families: ['action', 'cinematic'],
    name: 'Wind-up + hit',
    panels: 2,
    beats: ['action', 'climax', 'reveal', 'turn', 'build'],
    energy: 5,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'one', size: 'short' }, { t: 'one', size: 'dominant' }),
    params: { hero: true },
    why: 'a thin wind-up, then the big hit'
  },
  {
    id: 'tall-impact',
    families: ['action', 'manga'],
    name: 'Two + tall hit',
    panels: 4,
    beats: ['action', 'climax'],
    energy: 4,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'row', k: 2, size: 'small' }, { t: 'span', tall: 'end', stacked: 1 }),
    params: { mirror: true },
    why: 'two quick beats, then the hit and its aftermath, tall and side by side',
    kidWhy: 'two quick pictures, then two tall ones side by side'
  },
  {
    id: 'quick-cuts',
    families: ['action', 'manga'],
    name: 'Quick cuts',
    panels: 4,
    beats: ['action', 'build'],
    energy: 5,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'row', k: 3, size: 'small' }, { t: 'one', size: 'large' }),
    params: { hero: true },
    why: 'three fast cuts, then the impact'
  },
  {
    id: 'burst-five',
    families: ['action'],
    name: 'Montage burst',
    kidName: 'Lots of little moments',
    panels: 5,
    beats: ['action', 'climax', 'montage'],
    energy: 5,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    rare: true,
    layout: rows({ t: 'row', k: 2, size: 'small' }, { t: 'one', size: 'dominant' }, { t: 'row', k: 2, size: 'small' }),
    params: { hero: true },
    why: 'small beats around one huge moment',
    kidWhy: 'small pictures around one huge one'
  },
  {
    id: 'action-strip',
    families: ['action', 'cinematic'],
    name: 'Strip, three, impact',
    panels: 5,
    beats: ['action', 'montage'],
    energy: 5,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'one', size: 'short' }, { t: 'row', k: 3, size: 'small' }, { t: 'one', size: 'large' }),
    params: { hero: true },
    why: 'a wind-up, three quick cuts and a big landing'
  },

  // ── Quiet ──────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'breath-three',
    families: ['quiet', 'picturebook'],
    name: 'Wide + two strips',
    kidName: 'Big picture, two small strips',
    panels: 3,
    beats: ['quiet', 'close', 'establish'],
    energy: 1,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'one', size: 'large' }, { t: 'one', size: 'short' }, { t: 'one', size: 'short' }),
    params: { hero: true },
    why: 'a wide picture, then two quiet strips',
    kidWhy: 'a big picture, then two small ones'
  },
  {
    id: 'low-wide',
    families: ['quiet', 'picturebook'],
    name: 'Wide + long look',
    kidName: 'A picture, then a big one',
    panels: 2,
    beats: ['quiet', 'close', 'turn'],
    energy: 1,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    // A short first band would sit within 8% of the wind-up + hit page (decision 14); a wide one keeps them apart.
    layout: rows({ t: 'one' }, { t: 'one', size: 'large' }),
    params: { hero: true },
    why: 'a wide picture, then a longer look',
    kidWhy: 'a picture, then a big one'
  },
  {
    id: 'lone-panel',
    families: ['quiet', 'editorial'],
    name: 'Lone picture',
    panels: 1,
    beats: ['quiet', 'close'],
    energy: 1,
    kinds: PAGE_BOOKS,
    aspects: 'portrait',
    rowSafe: false,
    fallback: 'splash',
    boxes: (_a, p) => {
      const h = 0.8 * splitOf(p, 0.4);
      return [{ x: 0.04, y: Math.min(0.52, 0.97 - h), w: 0.92, h }];
    },
    params: { split: true },
    why: 'one picture with white around it'
  },

  // ── Drawn into cells (LAY-2; composed pages with cells on, else their fallback) ────────────────────────────────
  {
    id: 'slant-pair',
    families: ['action', 'cinematic'],
    name: 'Slanted pair',
    kidName: 'Two pictures with a tilted edge',
    panels: 2,
    beats: ['action', 'turn', 'climax'],
    energy: 4,
    kinds: PAGE_BOOKS,
    aspects: 'portrait',
    rowSafe: false,
    fallback: 'two-tiers',
    boxes: () => SLANT_PAIR.boxes.map((b) => ({ ...b })),
    shapes: SLANT_PAIR.shapes,
    edges: ['slant', 'slant'],
    params: {},
    why: 'two pictures cut apart on a slant, for a sudden turn',
    kidWhy: 'two pictures with a tilted line between them, for something sudden'
  },
  {
    id: 'slant-trio',
    families: ['action', 'manga'],
    name: 'Slanted three',
    kidName: 'Three pictures with tilted edges',
    panels: 3,
    beats: ['action', 'build', 'montage'],
    energy: 5,
    kinds: PAGE_BOOKS,
    aspects: 'portrait',
    rowSafe: false,
    fallback: 'three-tiers',
    boxes: () => SLANT_TRIO.boxes.map((b) => ({ ...b })),
    shapes: SLANT_TRIO.shapes,
    edges: ['slant', 'slant', 'slant'],
    params: {},
    why: 'three bands cut on a slant, the page tips forward',
    kidWhy: 'three pictures with tilted lines, so the page feels fast'
  },
  {
    id: 'bleed-reveal',
    families: ['cinematic', 'quiet'],
    name: 'Edge to edge + corner',
    kidName: 'A picture to the edges, a little one in the corner',
    panels: 2,
    beats: ['reveal', 'establish', 'climax'],
    energy: 3,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: false,
    fallback: 'hero-inset',
    boxes: () => [
      { x: 0, y: 0, w: 1, h: 1 },
      { x: 0.6, y: 0.68, w: 0.34, h: 0.26 }
    ],
    edges: ['bleed', undefined],
    params: {},
    why: 'one picture runs off every edge, a small one sits in its corner',
    kidWhy: 'one picture fills the whole page, with a little one in the corner'
  },
  {
    id: 'round-window',
    families: ['picturebook', 'quiet'],
    name: 'Wide + round window',
    kidName: 'A picture and a round window',
    panels: 2,
    beats: ['quiet', 'close', 'reveal'],
    energy: 2,
    kinds: PAGE_BOOKS,
    aspects: 'portrait',
    rowSafe: false,
    fallback: 'two-tiers',
    boxes: () => [
      { x: 0.04, y: 0.03, w: 0.92, h: 0.5 },
      { x: 0.16, y: 0.56, w: 0.68, h: 0.4 }
    ],
    shapes: [undefined, { kind: 'ellipse' }],
    params: {},
    why: 'a wide picture, then a close look through a round window',
    kidWhy: 'a wide picture, then a close look in a round window'
  },
  {
    id: 'shadow-lone',
    families: ['quiet', 'picturebook'],
    name: 'One picture, lifted',
    kidName: 'One picture with a shadow',
    panels: 1,
    beats: ['quiet', 'close', 'open'],
    energy: 1,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: false,
    fallback: 'full-picture',
    boxes: () => [{ x: 0.07, y: 0.06, w: 0.84, h: 0.84 }],
    shadow: { dx: 0.012, dy: 0.014, color: '#1f1f1f' },
    params: {},
    why: 'one picture lifted off the paper by its shadow',
    kidWhy: 'one picture that seems to float above the paper'
  },
  {
    id: 'open-memory',
    families: ['quiet', 'picturebook'],
    name: 'Open memories',
    kidName: 'Two dreamy pictures',
    panels: 2,
    beats: ['quiet', 'close', 'turn'],
    energy: 1,
    kinds: PAGE_BOOKS,
    aspects: 'portrait',
    rowSafe: false,
    fallback: 'two-tiers',
    boxes: () => [
      { x: 0.04, y: 0.04, w: 0.6, h: 0.44 },
      { x: 0.36, y: 0.52, w: 0.6, h: 0.44 }
    ],
    edges: ['open', 'open'],
    params: {},
    why: 'two pictures with soft open edges, like a memory',
    kidWhy: 'two soft pictures without lines, like a dream'
  },

  // ── Editorial (measured from the Studio Originals; drawn as their row-safe fallback for now) ───────────────────
  {
    id: 'shop-window',
    families: ['editorial'],
    name: 'Shop window',
    panels: 2,
    beats: ['talk', 'establish', 'quiet'],
    energy: 2,
    kinds: PAGE_BOOKS,
    aspects: 'portrait',
    rowSafe: false,
    zones: true,
    fallback: 'two-tiers',
    boxes: (_a, p) => {
      const h = Math.min(0.47, 0.8 * splitOf(p, 0.5));
      return tiers(0.04, 0.92, [
        [0.02, h],
        [0.51, h]
      ]);
    },
    params: { split: true },
    why: 'two wide windows with room for words'
  },
  {
    id: 'field-notes',
    families: ['editorial'],
    name: 'Field notes',
    panels: 2,
    beats: ['quiet', 'talk', 'establish'],
    energy: 1,
    kinds: PAGE_BOOKS,
    aspects: 'portrait',
    rowSafe: false,
    zones: true,
    fallback: 'two-tiers',
    boxes: (_a, p) => {
      const h = Math.min(0.47, 0.8 * splitOf(p, 0.47));
      return tiers(0.09, 0.82, [
        [0.015, h],
        [0.5, h]
      ]);
    },
    params: { split: true },
    why: 'two centred pictures with the story beneath each'
  },
  {
    id: 'tier-strips',
    families: ['editorial'],
    name: 'Tiers with words',
    kidName: 'Three pictures with words',
    panels: 3,
    beats: ['talk', 'build'],
    energy: 2,
    kinds: PAGE_BOOKS,
    aspects: 'portrait',
    rowSafe: false,
    zones: true,
    fallback: 'three-tiers',
    boxes: () =>
      tiers(0.04, 0.92, [
        [0.035, 0.28],
        [0.35, 0.28],
        [0.665, 0.28]
      ]),
    params: {},
    why: 'three tiers, each with its words',
    kidWhy: 'three pictures, each with its words'
  },
  {
    id: 'tier-split',
    families: ['editorial'],
    name: 'Tiers, middle split',
    kidName: 'Pictures with words',
    panels: 4,
    beats: ['talk', 'turn'],
    energy: 2,
    kinds: PAGE_BOOKS,
    aspects: 'portrait',
    rowSafe: false,
    zones: true,
    fallback: 'wide-two-wide',
    boxes: () => [
      { x: 0.025, y: 0.025, w: 0.95, h: 0.27 },
      { x: 0.025, y: 0.35, w: 0.475, h: 0.25 },
      { x: 0.508, y: 0.35, w: 0.467, h: 0.25 },
      { x: 0.025, y: 0.625, w: 0.95, h: 0.305 }
    ],
    params: {},
    why: 'tiers with words, the middle one split in two',
    kidWhy: 'wide pictures with words, the middle one in two'
  },
  {
    id: 'twin-portraits',
    families: ['editorial'],
    name: 'Twin portraits',
    panels: 2,
    beats: ['talk', 'turn', 'quiet'],
    energy: 2,
    kinds: PAGE_BOOKS,
    aspects: 'landscape',
    rowSafe: false,
    zones: true,
    fallback: 'side-by-side',
    boxes: () => [
      { x: 0.056, y: 0.025, w: 0.411, h: 0.829 },
      { x: 0.533, y: 0.025, w: 0.411, h: 0.829 }
    ],
    params: {},
    why: 'two tall portraits with room below'
  },
  {
    id: 'twin-squares',
    families: ['editorial'],
    name: 'Twin squares',
    panels: 2,
    beats: ['talk', 'quiet', 'establish'],
    energy: 2,
    kinds: PAGE_BOOKS,
    aspects: 'landscape',
    rowSafe: false,
    zones: true,
    fallback: 'side-by-side',
    boxes: (aspect) => {
      const w = 0.466;
      const h = Math.min(0.9, w * aspect);
      return [
        { x: 0.031, y: 0.071, w, h },
        { x: 0.505, y: 0.071, w, h }
      ];
    },
    params: {},
    why: 'two square pictures over a band of words'
  },

  {
    id: 'full-picture',
    families: ['picturebook', 'quiet'],
    name: 'Full-page picture',
    kidName: 'One big picture',
    panels: 1,
    beats: ['quiet', 'open', 'reveal', 'close'],
    energy: 2,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    // The picture book's ordinary page (not the comic's rare splash): the same full page, calm.
    layout: { mode: 'splash' },
    params: {},
    why: 'one picture fills the page, with room for the words'
  },

  // ── Webtoon ────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'long-panel',
    families: ['webtoon'],
    name: 'One long look',
    kidName: 'One long picture',
    panels: 1,
    beats: ['reveal', 'quiet', 'climax'],
    energy: 3,
    kinds: WEBTOON,
    aspects: 'any',
    rowSafe: true,
    layout: { mode: 'stack', n: 1 },
    params: {},
    why: 'one long picture down the scroll'
  },
  {
    id: 'drop',
    families: ['webtoon'],
    name: 'Drop',
    panels: 2,
    beats: ['reveal', 'turn'],
    energy: 3,
    kinds: WEBTOON,
    aspects: 'any',
    rowSafe: true,
    layout: { mode: 'stack', n: 2, tall: [2] },
    params: { hero: true },
    why: 'a beat, then a long drop to the reveal',
    kidWhy: 'a picture, then a long one for the surprise'
  },
  {
    id: 'tall-open',
    families: ['webtoon'],
    name: 'Long look + beat',
    kidName: 'A long picture, then one more',
    panels: 2,
    beats: ['establish', 'open'],
    energy: 2,
    kinds: WEBTOON,
    aspects: 'any',
    rowSafe: true,
    layout: { mode: 'stack', n: 2, tall: [1] },
    params: { hero: true },
    why: 'a long look, then one beat',
    kidWhy: 'a long picture, then a short one'
  },
  {
    id: 'long-look-three',
    families: ['webtoon'],
    name: 'Long look + two',
    panels: 3,
    beats: ['establish', 'open', 'quiet'],
    energy: 2,
    kinds: WEBTOON,
    aspects: 'any',
    rowSafe: true,
    // One extra-tall middle panel moves no edge by 8% from three even ones (decision 14), so the long look leads.
    layout: { mode: 'stack', n: 3, tall: [1] },
    params: { hero: true },
    why: 'a long look to settle in, then two beats',
    kidWhy: 'a long picture, then two short ones'
  },
  {
    id: 'tall-end',
    families: ['webtoon'],
    name: 'Build to the end',
    panels: 3,
    beats: ['build', 'climax'],
    energy: 3,
    kinds: WEBTOON,
    aspects: 'any',
    rowSafe: true,
    layout: { mode: 'stack', n: 3, tall: [3] },
    params: { hero: true },
    why: 'two beats build to a long last one',
    kidWhy: 'two pictures, then a long last one'
  },
  {
    id: 'webtoon-hold',
    families: ['webtoon'],
    name: 'Three + long hold',
    panels: 4,
    beats: ['build', 'reveal'],
    energy: 3,
    kinds: WEBTOON,
    aspects: 'any',
    rowSafe: true,
    layout: { mode: 'stack', n: 4, tall: [4] },
    params: { hero: true },
    why: 'three quick beats and a long hold',
    kidWhy: 'three quick pictures and a long one'
  },
  {
    id: 'webtoon-five',
    families: ['webtoon'],
    name: 'Five beats',
    kidName: 'Five pictures',
    panels: 5,
    beats: ['montage', 'action'],
    energy: 3,
    kinds: WEBTOON,
    aspects: 'any',
    rowSafe: true,
    layout: { mode: 'stack', n: 5, tall: [3] },
    params: { hero: true },
    why: 'five beats with a long one in the middle',
    kidWhy: 'five pictures with a long one in the middle'
  },

  // ── Strip ──────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'strip-3',
    families: ['strip'],
    name: 'Three beats',
    kidName: 'Three pictures in a row',
    panels: 3,
    beats: ['talk', 'turn', 'close'],
    energy: 2,
    kinds: STRIP,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'row', k: 3, size: 'equal' }),
    params: {},
    why: 'set-up, beat, punchline',
    kidWhy: 'a start, a middle and a funny ending'
  },
  {
    id: 'strip-4',
    families: ['strip'],
    name: 'Four beats',
    kidName: 'Four pictures in a row',
    panels: 4,
    beats: ['talk', 'build', 'close'],
    energy: 2,
    kinds: STRIP,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'row', k: 4, size: 'equal' }),
    params: {},
    why: 'four beats in a row, punchline last',
    kidWhy: 'four pictures in a row, the funny one last'
  },

  // ── Pages that land: each saves its biggest picture for the last panel ───────────────────────────────────────
  {
    id: 'rising-three',
    families: ['cinematic', 'action', 'manga', 'classic'],
    name: 'Short, wide, big',
    kidName: 'A strip, a wide one, a big one',
    panels: 3,
    beats: ['build', 'action', 'turn', 'climax'],
    energy: 4,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'one', size: 'short' }, { t: 'one' }, { t: 'one', size: 'dominant' }),
    params: { hero: true },
    why: 'each picture is bigger than the last, up to the landing',
    kidWhy: 'each picture is bigger than the one before'
  },
  {
    id: 'landing-four',
    families: ['cinematic', 'action', 'manga', 'classic'],
    name: 'Strip, two, big finish',
    kidName: 'A strip, two small, a big one',
    panels: 4,
    beats: ['build', 'climax', 'reveal', 'turn', 'action'],
    energy: 4,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'one', size: 'short' }, { t: 'row', k: 2, size: 'equal' }, { t: 'one', size: 'dominant' }),
    params: { hero: true },
    why: 'a strip, two quick beats, then the big picture',
    kidWhy: 'a strip, two small pictures, then a big one'
  },
  {
    id: 'landing-five',
    families: ['cinematic', 'action', 'manga', 'classic'],
    name: 'Two, two, big finish',
    kidName: 'Four small, then a big one',
    panels: 5,
    beats: ['build', 'reveal', 'climax', 'turn'],
    energy: 4,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'row', k: 2, size: 'small' }, { t: 'row', k: 2, size: 'equal' }, { t: 'one', size: 'dominant' }),
    params: { hero: true },
    why: 'four beats that gather, then the big picture',
    kidWhy: 'four small pictures, then a big one'
  },
  {
    id: 'landing-six',
    families: ['cinematic', 'action', 'manga', 'classic'],
    name: 'Two, three, big finish',
    kidName: 'Five small, then a big one',
    panels: 6,
    beats: ['action', 'build', 'climax', 'reveal'],
    energy: 4,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'row', k: 2, size: 'equal' }, { t: 'row', k: 3, size: 'small' }, { t: 'one', size: 'dominant' }),
    params: { hero: true },
    why: 'five quick beats, then the landing',
    kidWhy: 'five small pictures, then a big one'
  },
  {
    id: 'two-one-two',
    families: ['cinematic', 'classic', 'manga', 'quiet', 'picturebook'],
    name: 'Two, one, two',
    kidName: 'Two, a wide one, two',
    panels: 5,
    beats: ['talk', 'build', 'montage', 'quiet'],
    energy: 2,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'row', k: 2, size: 'equal' }, { t: 'one' }, { t: 'row', k: 2, size: 'equal' }),
    params: {},
    why: 'two beats, one wide hold, two beats back',
    kidWhy: 'two pictures, a wide one, then two more'
  },

  // ── Six to nine pictures: three tiers, so a full page still has a biggest moment ─────────────────────────────
  {
    id: 'six-grid',
    families: ['manga', 'classic', 'action'],
    name: 'Three rows of two',
    kidName: 'Six even pictures',
    panels: 6,
    beats: ['talk', 'montage'],
    energy: 2,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'row', k: 2, size: 'equal' }, { t: 'row', k: 2, size: 'equal' }, { t: 'row', k: 2, size: 'equal' }),
    params: {},
    why: 'six even pictures, a steady rhythm',
    kidWhy: 'six even pictures'
  },
  {
    id: 'six-peak',
    families: ['manga', 'classic', 'action'],
    name: 'One wide, two, three',
    kidName: 'A wide one, two, then three',
    panels: 6,
    beats: ['establish', 'open', 'montage', 'build'],
    energy: 3,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'one', size: 'large' }, { t: 'row', k: 2, size: 'equal' }, { t: 'row', k: 3, size: 'small' }),
    params: {},
    why: 'one wide picture, then the pace picks up in twos and threes',
    kidWhy: 'a wide picture, then two, then three little ones'
  },
  {
    id: 'seven-tiers',
    families: ['manga', 'classic', 'action'],
    name: 'Two, three, two',
    kidName: 'Seven pictures in three rows',
    panels: 7,
    beats: ['talk', 'montage', 'build', 'action'],
    energy: 3,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'row', k: 2, size: 'equal' }, { t: 'row', k: 3, size: 'small' }, { t: 'row', k: 2, size: 'large' }),
    params: {},
    why: 'two pictures, three quick ones, then two with more room',
    kidWhy: 'two pictures, three small ones, then two bigger ones'
  },
  {
    id: 'eight-tiers',
    families: ['manga', 'classic', 'action'],
    name: 'Three, two, three',
    kidName: 'Eight pictures in three rows',
    panels: 8,
    beats: ['montage', 'talk', 'action', 'build'],
    energy: 3,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'row', k: 3, size: 'small' }, { t: 'row', k: 2, size: 'large' }, { t: 'row', k: 3, size: 'small' }),
    params: {},
    why: 'three quick pictures, two with room, three quick ones back',
    kidWhy: 'three small pictures, two bigger ones, then three small ones'
  },
  {
    id: 'nine-tiers',
    families: ['manga', 'classic', 'action'],
    name: 'Three rows of three',
    kidName: 'Nine pictures in three rows',
    panels: 9,
    beats: ['montage', 'talk', 'action', 'build'],
    energy: 3,
    kinds: PAGE_BOOKS,
    aspects: 'any',
    rowSafe: true,
    layout: rows({ t: 'row', k: 3, size: 'small' }, { t: 'row', k: 3, size: 'large' }, { t: 'row', k: 3, size: 'small' }),
    params: {},
    why: 'nine quick pictures, the middle row the tallest',
    kidWhy: 'nine small pictures, the middle ones a bit taller'
  },

  // ── The page grammar: drawn into their own cells (grammar.ts) ─────────────────────────────────────────────────
  ...GRAMMAR
];

const BY_ID = new Map(COMPOSITIONS.map((c) => [c.id, c]));
export const compositionById = (id: unknown): CompositionEntry | undefined => (typeof id === 'string' ? BY_ID.get(id) : undefined);
export const isCompositionId = (id: unknown): id is string => typeof id === 'string' && BY_ID.has(id);
/** The ids of the Classic family, in the editor's template order. */
export const CLASSIC_IDS: readonly string[] = COMPOSITIONS.filter((c) => c.families[0] === 'classic').map((c) => c.id);
/** The home family of an entry. */
export const homeFamily = (c: CompositionEntry): LayoutFamilyId => c.families[0];
export const inFamily = (c: CompositionEntry, f: LayoutFamilyId): boolean => c.families.includes(f);
/**
 * LAY-2: families withdrawn from cells drawing (back to their row-safe fallback) when the layout eval says a family's
 * pages do not follow their cells (server/scripts/layoutEval.ts). Empty: every family is drawn into cells.
 */
export const CELLS_WITHDRAWN: readonly LayoutFamilyId[] = [];
/** A generated entry drawn into its own cells (LAY-2): not row-safe, no word zones (LAY-4), its family not withdrawn. */
export const isCellsEntry = (c: CompositionEntry): boolean => !c.rowSafe && !!c.boxes && !c.zones && !CELLS_WITHDRAWN.includes(homeFamily(c));
/** A composition the studio can draw: row-safe entries always; with `cells` (composition/cells.ts cellsOn) the cells
 *  entries too. */
export const drawableFor = (c: CompositionEntry, cells = false): boolean => c.rowSafe || (cells && isCellsEntry(c));
/** Kinds whose pages are a webtoon stack. */
export const suitsKind = (c: CompositionEntry, kind: ComicKind): boolean => c.kinds.includes(kind);
export const suitsAspect = (c: CompositionEntry, aspect: number): boolean =>
  c.aspects === 'any' || (c.aspects === 'portrait' ? aspect <= 1 : aspect > 1);
