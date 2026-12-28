// The page grammar (LAY-1, LAY-2; docs/features/page-compositions.md): the pages a comic reader expects beyond rows of
// equal boxes. Uneven tiers, pictures that run off the paper, a tall page-high picture, a close look set inside a big
// picture, leaning cuts and six-panel pages. Every entry is drawn into its own cells (cells.ts) and carries a row-safe
// `fallback` for books that are drawn from a sentence. Pure data; frames are left to right, solve.ts mirrors them.

import type { Box, CellEdge, CellShape, ComicKind, LayoutBeat, LayoutFamilyId } from '../doc.js';
import type { CompositionEntry } from './catalog.js';

const PAGE_BOOKS: readonly ComicKind[] = ['comic', 'manga', 'storybook'];
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** White between cells and at the page's edge (page units), wide enough for the layout guide (COMPOSE_LIMITS.guideGapMin). */
const GAP_X = 0.018;
const GAP_Y = 0.015;
const MARGIN_X = 0.04;
const MARGIN_Y = 0.03;

interface Shape {
  boxes: Box[];
  edges?: readonly (CellEdge | undefined)[];
  shapes?: readonly (CellShape | undefined)[];
  z?: readonly (number | undefined)[];
}

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });

/** Tiers whose columns need not match: `h` and `c` are weights, and a `bleed` tier runs off the paper's sides (and off
 *  the top or the bottom when it is the first or the last). */
const bands = (tiers: readonly { h: number; c: readonly number[]; bleed?: true }[]): Shape => {
  const boxes: Box[] = [];
  const edges: (CellEdge | undefined)[] = [];
  const top = tiers[0].bleed ? 0 : MARGIN_Y;
  const bottom = tiers[tiers.length - 1].bleed ? 1 : 1 - MARGIN_Y;
  const room = bottom - top - GAP_Y * (tiers.length - 1);
  const total = tiers.reduce((sum, t) => sum + t.h, 0);
  let y = top;
  for (const tier of tiers) {
    const h = (room * tier.h) / total;
    const side = tier.bleed ? 0 : MARGIN_X;
    const width = 1 - 2 * side - GAP_X * (tier.c.length - 1);
    const parts = tier.c.reduce((sum, v) => sum + v, 0);
    let x = side;
    for (const part of tier.c) {
      const w = (width * part) / parts;
      boxes.push(box(r4(x), r4(y), r4(w), r4(h)));
      edges.push(tier.bleed ? 'bleed' : undefined);
      x += w + GAP_X;
    }
    y += h + GAP_Y;
  }
  return { boxes, edges };
};

/** One tier cut by leaning lines at `cuts` (page units): each cut's foot sits `lean` nearer the reading start than its
 *  top, so the eye is pushed forward. Each cell's frame is its bounding box and its shape the four-sided cell inside. */
const leanCuts = (y: number, h: number, cuts: readonly number[], lean: number, side = MARGIN_X): { boxes: Box[]; shapes: CellShape[] } => {
  const lines = [{ top: side, foot: side }, ...cuts.map((c) => ({ top: c + lean / 2, foot: c - lean / 2 })), { top: 1 - side, foot: 1 - side }];
  const boxes: Box[] = [];
  const shapes: CellShape[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const inner = i ? GAP_X / 2 : 0;
    const outer = i < lines.length - 2 ? GAP_X / 2 : 0;
    const left = { top: lines[i].top + inner, foot: lines[i].foot + inner };
    const right = { top: lines[i + 1].top - outer, foot: lines[i + 1].foot - outer };
    const x = Math.min(left.top, left.foot);
    const w = Math.max(right.top, right.foot) - x;
    const at = (v: number) => r4(Math.max(0, Math.min(1, (v - x) / w)));
    boxes.push(box(r4(x), r4(y), r4(w), r4(h)));
    shapes.push({ kind: 'poly', pts: [at(left.top), 0, at(right.top), 0, at(right.foot), 1, at(left.foot), 1] });
  }
  return { boxes, shapes };
};

interface Words {
  id: string;
  families: readonly LayoutFamilyId[];
  name: string;
  kidName: string;
  /** The row-safe page drawn where cells can't be. */
  fallback: string;
  beats: readonly LayoutBeat[];
  energy: CompositionEntry['energy'];
  why: string;
  kidWhy: string;
  twin?: true;
  rare?: true;
  hold?: true;
}

const page = (words: Words, shape: Shape): CompositionEntry => ({
  ...words,
  panels: shape.boxes.length,
  kinds: PAGE_BOOKS,
  aspects: 'portrait',
  rowSafe: false,
  boxes: () => shape.boxes.map((b) => ({ ...b })),
  ...(shape.shapes ? { shapes: shape.shapes } : {}),
  ...(shape.edges?.some(Boolean) ? { edges: shape.edges } : {}),
  ...(shape.z ? { z: shape.z } : {}),
  params: {}
});

const DROP = leanCuts(0.03, 0.33, [0.55], 0.1);
const CUTS_TOP = leanCuts(0.03, 0.36, [0.36, 0.66], 0.08);
const CUTS_LOW = leanCuts(0.63, 0.34, [0.36, 0.66], 0.08);
const CUTS_MID = leanCuts(0.23, 0.215, [0.36, 0.66], 0.07);
const SHATTER_TOP = leanCuts(0.03, 0.455, [0.56], 0.1);
const SHATTER_LOW = leanCuts(0.5, 0.47, [0.42], 0.1);

export const GRAMMAR: readonly CompositionEntry[] = [
  // One picture
  page(
    {
      id: 'bleed-splash', families: ['cinematic', 'action', 'manga'], name: 'Edge to edge', kidName: 'One picture to the edges', fallback: 'splash',
      beats: ['climax', 'reveal', 'open'], energy: 5, why: 'one picture runs off every edge of the page', kidWhy: 'one picture fills the page to its edges', rare: true
    },
    { boxes: [box(0, 0, 1, 1)], edges: ['bleed'] }
  ),
  page(
    {
      id: 'title-open', families: ['cinematic', 'quiet', 'manga', 'picturebook'], name: 'Opening picture', kidName: 'Opening picture', fallback: 'splash',
      beats: ['open', 'establish', 'close'], energy: 2, why: 'the picture runs off the top, white below for the first words', kidWhy: 'a big picture with white under it for the first words', rare: true
    },
    { boxes: [box(0, 0, 1, 0.78)], edges: ['bleed'] }
  ),
  // Two pictures
  page(
    {
      id: 'inset-first', families: ['cinematic', 'action', 'manga'], name: 'Look, then the reveal', kidName: 'A small look, then a big picture', fallback: 'impact-pair',
      beats: ['reveal', 'turn', 'climax'], energy: 4, why: 'a small look in the corner, then the whole page opens', kidWhy: 'a small picture, then one that fills the page'
    },
    { boxes: [box(0.05, 0.035, 0.4, 0.21), box(0, 0, 1, 1)], edges: [undefined, 'bleed'], z: [1, undefined] }
  ),
  page(
    {
      id: 'low-bleed', families: ['cinematic', 'action', 'quiet'], name: 'Strip + big finish', kidName: 'A strip, then a big picture', fallback: 'impact-pair', twin: true,
      beats: ['turn', 'climax', 'reveal'], energy: 4, why: 'a wide strip, then a picture that runs off the bottom of the page', kidWhy: 'a wide picture, then a big one to the edges'
    },
    bands([{ h: 0.27, c: [1] }, { h: 0.73, c: [1], bleed: true }])
  ),
  page(
    {
      id: 'high-bleed', families: ['cinematic', 'quiet', 'picturebook'], name: 'Big view + strip', kidName: 'A big view, then a strip', fallback: 'establish-wide', twin: true,
      beats: ['establish', 'open', 'quiet'], energy: 2, why: 'a view that runs off the top of the page, then one quiet strip', kidWhy: 'a big view to the edges, then a wide picture'
    },
    bands([{ h: 0.7, c: [1], bleed: true }, { h: 0.3, c: [1] }])
  ),
  page(
    {
      id: 'face-off', families: ['action', 'manga', 'cinematic'], name: 'Face-off', kidName: 'Two leaning pictures', fallback: 'side-by-side',
      beats: ['turn', 'action', 'talk'], energy: 4, why: 'two tall pictures lean against each other, for a stand-off', kidWhy: 'two tall pictures with a leaning line between them'
    },
    { ...leanCuts(0.04, 0.92, [0.5], 0.14, 0.07), edges: ['slant', 'slant'] }
  ),
  page(
    {
      id: 'uneven-pair', families: ['quiet', 'cinematic', 'manga'], name: 'Narrow + broad', kidName: 'A thin picture and a broad one', fallback: 'side-by-side',
      beats: ['talk', 'turn', 'quiet'], energy: 2, why: 'a narrow picture beside a broad one', kidWhy: 'a thin picture next to a broad one'
    },
    bands([{ h: 1, c: [0.42, 0.58] }])
  ),
  // Three pictures
  page(
    {
      id: 'drop-reveal', families: ['cinematic', 'action', 'manga'], name: 'Two beats, then it opens', kidName: 'Two small, then a huge one', fallback: 'reveal-bottom', twin: true,
      beats: ['reveal', 'turn', 'climax', 'build'], energy: 4, why: 'two uneven beats, then a picture that runs off the page', kidWhy: 'two small pictures, then a big one to the edges'
    },
    bands([{ h: 0.3, c: [0.4, 0.6] }, { h: 0.7, c: [1], bleed: true }])
  ),
  page(
    {
      id: 'sky-two', families: ['cinematic', 'quiet', 'picturebook'], name: 'Open sky + two', kidName: 'A big view, then two', fallback: 'big-top-two',
      beats: ['establish', 'open', 'talk'], energy: 2, why: 'a view off the top of the page, then two uneven beats', kidWhy: 'a big view to the edges, then two pictures'
    },
    bands([{ h: 0.6, c: [1], bleed: true }, { h: 0.4, c: [0.6, 0.4] }])
  ),
  page(
    {
      id: 'column-hero', families: ['cinematic', 'manga', 'quiet'], name: 'Tall view + two', kidName: 'A tall picture and two small', fallback: 'tall-left-two',
      beats: ['establish', 'build', 'talk', 'open'], energy: 3, why: 'one tall picture off the edge of the page, two beats beside it', kidWhy: 'a tall picture to the edge, two small ones beside it'
    },
    { boxes: [box(0, 0, 0.56, 1), box(0.585, 0.09, 0.375, 0.385), box(0.585, 0.49, 0.375, 0.42)], edges: ['bleed', undefined, undefined] }
  ),
  page(
    {
      id: 'insets-down', families: ['cinematic', 'manga', 'action'], name: 'Big view, two looks', kidName: 'A big picture with two little ones', fallback: 'big-top-two',
      beats: ['reveal', 'climax', 'montage', 'establish'], energy: 3, why: 'one picture fills the page, two close looks sit inside it', kidWhy: 'one picture fills the page with two little ones inside'
    },
    { boxes: [box(0, 0, 1, 1), box(0.05, 0.665, 0.42, 0.2), box(0.53, 0.745, 0.42, 0.2)], edges: ['bleed', undefined, undefined] }
  ),
  page(
    {
      id: 'crescendo-three', families: ['cinematic', 'action', 'manga'], name: 'Growing', kidName: 'Small, bigger, biggest', fallback: 'rising-three', twin: true,
      beats: ['build', 'turn', 'action'], energy: 4, why: 'each picture is bigger than the last', kidWhy: 'each picture is bigger than the one before'
    },
    bands([{ h: 0.205, c: [1] }, { h: 0.285, c: [1] }, { h: 0.51, c: [1] }])
  ),
  page(
    {
      id: 'fade-three', families: ['quiet', 'picturebook', 'cinematic'], name: 'Fading', kidName: 'Big, smaller, smallest', fallback: 'breath-three', twin: true,
      beats: ['close', 'quiet'], energy: 1, why: 'each picture is smaller than the last, the scene falls quiet', kidWhy: 'each picture is smaller than the one before'
    },
    bands([{ h: 0.5, c: [1] }, { h: 0.295, c: [1] }, { h: 0.205, c: [1] }])
  ),
  page(
    {
      id: 'brick-three', families: ['cinematic', 'manga', 'quiet', 'editorial'], name: 'Two + close', kidName: 'Two, then a wide one', fallback: 'two-big-bottom',
      beats: ['talk', 'build', 'turn'], energy: 2, why: 'two uneven pictures over a wide one', kidWhy: 'two pictures, one broader, then a wide one'
    },
    bands([{ h: 0.55, c: [0.62, 0.38] }, { h: 0.45, c: [1] }])
  ),
  page(
    {
      id: 'slant-drop', families: ['action', 'cinematic', 'manga'], name: 'Leaning hit', kidName: 'Two leaning, then a big one', fallback: 'two-big-bottom',
      beats: ['action', 'climax'], energy: 5, why: 'two pictures lean into the hit below', kidWhy: 'two leaning pictures, then a big one'
    },
    { boxes: [...DROP.boxes, box(0, 0.375, 1, 0.625)], shapes: [...DROP.shapes, undefined], edges: ['slant', 'slant', 'bleed'] }
  ),
  // Four pictures
  page(
    {
      id: 'brick-four', families: ['cinematic', 'manga', 'quiet', 'editorial'], name: 'Brick', kidName: 'Four uneven pictures', fallback: 'four-grid',
      beats: ['talk', 'build', 'montage'], energy: 2, why: 'four pictures set like bricks, so the talk moves', kidWhy: 'four pictures, wide and thin by turns'
    },
    bands([{ h: 0.5, c: [0.62, 0.38] }, { h: 0.5, c: [0.38, 0.62] }])
  ),
  page(
    {
      id: 'crescendo-four', families: ['cinematic', 'action', 'manga'], name: 'Three beats + landing', kidName: 'Three quick, then a big one', fallback: 'landing-four', twin: true,
      beats: ['build', 'action', 'climax', 'reveal'], energy: 4, why: 'a strip, two quick beats, then a picture off the page', kidWhy: 'a strip, two small ones, then a big one to the edges'
    },
    bands([{ h: 0.2, c: [1] }, { h: 0.25, c: [0.42, 0.58] }, { h: 0.55, c: [1], bleed: true }])
  ),
  page(
    {
      id: 'hero-corner', families: ['cinematic', 'manga'], name: 'Big corner', kidName: 'A big one, two small, a wide one', fallback: 'tall-three',
      beats: ['build', 'talk', 'turn'], energy: 3, why: 'one big picture with two beats beside it, then a wide close', kidWhy: 'a big picture, two small ones, then a wide one'
    },
    { boxes: [box(0.04, 0.03, 0.56, 0.58), box(0.618, 0.03, 0.342, 0.2825), box(0.618, 0.3275, 0.342, 0.2825), box(0.04, 0.625, 0.92, 0.345)] }
  ),
  page(
    {
      id: 'blade-cuts', families: ['action', 'manga', 'cinematic'], name: 'Three cuts + impact', kidName: 'Three leaning, then a big one', fallback: 'quick-cuts',
      beats: ['action', 'climax', 'build'], energy: 5, why: 'three leaning cuts, then the impact off the page', kidWhy: 'three leaning pictures, then a big one', hold: true
    },
    { boxes: [...CUTS_TOP.boxes, box(0, 0.405, 1, 0.595)], shapes: [...CUTS_TOP.shapes, undefined], edges: ['slant', 'slant', 'slant', 'bleed'] }
  ),
  page(
    {
      id: 'impact-then-cuts', families: ['action', 'manga', 'cinematic'], name: 'Impact + aftermath', kidName: 'A big one, then three leaning', fallback: 'wide-three-small',
      beats: ['climax', 'action', 'reveal'], energy: 5, why: 'the hit first, then three quick looks at what it did', kidWhy: 'a big picture, then three leaning ones', hold: true
    },
    { boxes: [box(0, 0, 1, 0.615), ...CUTS_LOW.boxes], shapes: [undefined, ...CUTS_LOW.shapes], edges: ['bleed', 'slant', 'slant', 'slant'] }
  ),
  page(
    {
      id: 'shatter-four', families: ['action', 'manga'], name: 'Shatter', kidName: 'Four tilted pictures', fallback: 'four-grid',
      beats: ['action', 'climax', 'montage'], energy: 5, why: 'four pictures split by leaning lines, everything at once', kidWhy: 'four pictures with leaning lines'
    },
    { boxes: [...SHATTER_TOP.boxes, ...SHATTER_LOW.boxes], shapes: [...SHATTER_TOP.shapes, ...SHATTER_LOW.shapes], edges: ['slant', 'slant', 'slant', 'slant'] }
  ),
  page(
    {
      id: 'montage-row', families: ['cinematic', 'quiet', 'manga', 'action'], name: 'Big view, three looks', kidName: 'A big picture with three little ones', fallback: 'wide-three-small',
      beats: ['montage', 'establish', 'reveal'], energy: 3, why: 'one picture fills the page, three small looks sit along its foot', kidWhy: 'one picture fills the page with three little ones inside'
    },
    {
      boxes: [box(0, 0, 1, 1), box(0.045, 0.655, 0.29, 0.28), box(0.355, 0.655, 0.29, 0.28), box(0.665, 0.655, 0.29, 0.28)],
      edges: ['bleed', undefined, undefined, undefined]
    }
  ),
  page(
    {
      id: 'quiet-steps', families: ['quiet', 'cinematic', 'picturebook'], name: 'Steps', kidName: 'Four pictures going down', fallback: 'four-grid',
      beats: ['quiet', 'close', 'talk'], energy: 2, why: 'four small pictures step down the page with white around them', kidWhy: 'four pictures step down the page'
    },
    { boxes: [box(0.04, 0.03, 0.5, 0.215), box(0.18, 0.2675, 0.5, 0.215), box(0.32, 0.505, 0.5, 0.215), box(0.46, 0.7425, 0.5, 0.215)] }
  ),
  // Five pictures
  page(
    {
      id: 'cross-five', families: ['cinematic', 'manga', 'quiet'], name: 'Cross-talk', kidName: 'Two, a wide one, two', fallback: 'two-one-two', twin: true,
      beats: ['talk', 'build', 'montage'], energy: 3, why: 'two beats, a wide hold, two beats back', kidWhy: 'two pictures, a wide one, then two more'
    },
    bands([{ h: 0.33, c: [0.6, 0.4] }, { h: 0.34, c: [1] }, { h: 0.33, c: [0.4, 0.6] }])
  ),
  page(
    {
      id: 'blade-five', families: ['action', 'manga', 'cinematic'], name: 'Strip, cuts, landing', kidName: 'A strip, three leaning, a big one', fallback: 'action-strip',
      beats: ['action', 'climax', 'montage'], energy: 5, why: 'a wind-up, three leaning cuts and a landing off the page', kidWhy: 'a strip, three leaning ones, then a big one', hold: true
    },
    {
      boxes: [box(0.04, 0.03, 0.92, 0.185), ...CUTS_MID.boxes, box(0, 0.46, 1, 0.54)],
      shapes: [undefined, ...CUTS_MID.shapes, undefined],
      edges: [undefined, 'slant', 'slant', 'slant', 'bleed']
    }
  ),
  // Six pictures
  page(
    {
      id: 'six-brick', families: ['cinematic', 'manga', 'classic', 'quiet'], name: 'Six bricks', kidName: 'Six uneven pictures', fallback: 'six-grid',
      beats: ['talk', 'montage', 'build'], energy: 3, why: 'six pictures, wide and narrow by turns', kidWhy: 'six pictures, wide and thin by turns'
    },
    bands([{ h: 1, c: [0.6, 0.4] }, { h: 1, c: [0.4, 0.6] }, { h: 1, c: [0.55, 0.45] }])
  ),
  page(
    {
      id: 'six-landing', families: ['cinematic', 'action', 'manga'], name: 'Five beats + landing', kidName: 'Five quick, then a big one', fallback: 'landing-six', twin: true,
      beats: ['action', 'build', 'climax', 'reveal'], energy: 5, why: 'five quick beats, then the landing off the page', kidWhy: 'five small pictures, then a big one'
    },
    bands([{ h: 0.25, c: [0.55, 0.45] }, { h: 0.27, c: [0.34, 0.33, 0.33] }, { h: 0.48, c: [1], bleed: true }])
  )
];
