// A composition on a page (LAY-1): its layout sentence and panel sizes (row-safe entries, drawn through pageGeometry's
// row blueprint with today's margins, so the boxes are exactly today's), and its frames for any entry at a page aspect.
// Mirror swaps a span's sides; the star picture ("hero") takes the page's biggest slot. Pure.

import type { Box, CellEdge, CellShape, ComicKind, CompositionParams, Panel, PanelSize } from '../doc.js';
import { framesFromLayoutText, layoutTextOf, panelsText } from '../editor/layoutText.js';
import { estimatePanelBoxes } from '../pageGeometry.js';
import { compositionById, isCellsEntry, type CompositionEntry, type LayoutSpec, type RowSpec } from './catalog.js';

export interface SolveContext {
  rtl?: boolean;
  kind?: ComicKind;
  /** Page width / height (generated entries; row-safe boxes are page-relative and ignore it). */
  aspect?: number;
  params?: CompositionParams;
}

export interface CompositionLayout {
  /** The page's layout sentence (parseLayout's vocabulary), in the book's reading direction. */
  layout: string;
  /** Panel sizes that agree with it (harmonizePanelSizes leaves them as they are). */
  sizes: PanelSize[];
}

const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const ONE_WEIGHT = { short: 0.85, wide: 1, large: 1.6, dominant: 2.2 } as const;
const ROW_WEIGHT = { small: 0.85, equal: 1, large: 1.6 } as const;
type OneSize = keyof typeof ONE_WEIGHT;
type RowSize = keyof typeof ROW_WEIGHT;

const weightOf = (r: RowSpec): number => (r.t === 'one' ? ONE_WEIGHT[r.size ?? 'wide'] : r.t === 'row' ? ROW_WEIGHT[r.size ?? 'equal'] : 2);
const oneSizeFor = (w: number): OneSize => (w >= 2.2 ? 'dominant' : w >= 1.6 ? 'large' : w >= 1 ? 'wide' : 'short');
const rowSizeFor = (w: number): RowSize => (w >= 1.6 ? 'large' : w >= 1 ? 'equal' : 'small');
const withWeight = (r: RowSpec, w: number): RowSpec => (r.t === 'one' ? { ...r, size: oneSizeFor(w) } : r.t === 'row' ? { ...r, size: rowSizeFor(w) } : r);
const panelsOf = (r: RowSpec): number => (r.t === 'one' ? 1 : r.t === 'row' ? r.k : 1 + r.stacked);

/** The spec with the free parameters applied: mirror flips every span; the star picture takes the biggest band (rows),
 *  the tall slot of its span, or the extra-tall slot of a stack. A star the entry cannot honour changes nothing. */
export function specWith(spec: LayoutSpec, params: CompositionParams = {}): LayoutSpec {
  if (spec.mode === 'stack') return params.hero && params.hero <= spec.n ? { ...spec, tall: [params.hero] } : spec;
  if (spec.mode !== 'rows') return spec;
  let rows: RowSpec[] = spec.rows.map((r) => (params.mirror && r.t === 'span' ? { ...r, tall: r.tall === 'start' ? 'end' : 'start' } : { ...r }));
  const hero = params.hero;
  if (hero) {
    let first = 1;
    const at = rows.findIndex((r) => {
      const hit = hero >= first && hero < first + panelsOf(r);
      if (!hit) first += panelsOf(r);
      return hit;
    });
    if (at >= 0) {
      const band = rows[at];
      if (band.t === 'span') {
        const pos = hero - first;
        if (pos === 0) rows[at] = { ...band, tall: 'start' };
        else if (pos === 1) rows[at] = { ...band, tall: 'end' };
      } else {
        // Swap weights with the biggest free band (a shared row tops out at "large").
        let star = -1;
        rows.forEach((r, i) => {
          if (r.t !== 'span' && (star < 0 || weightOf(r) > weightOf(rows[star]))) star = i;
        });
        if (star >= 0 && star !== at && weightOf(rows[star]) > weightOf(band)) {
          const big = weightOf(rows[star]);
          const small = weightOf(band);
          rows = rows.map((r, i) => (i === at ? withWeight(r, big) : i === star ? withWeight(r, small) : r));
        }
      }
    }
  }
  return { mode: 'rows', rows };
}

const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

/** The sentence for a spec (rows, stack or splash) in a reading direction. */
export function sentenceOf(spec: Exclude<LayoutSpec, { mode: 'sentence' }>, rtl = false): string {
  if (spec.mode === 'splash') return 'One full-page splash panel (panel 1).';
  if (spec.mode === 'stack') {
    const n = spec.n;
    const tall = [...(spec.tall ?? [])].filter((t) => t >= 1 && t <= n).sort((a, b) => a - b);
    return `Stacked vertically: ${n} full-width panel${n === 1 ? '' : 's'} (${panelsText(range(1, n))}), top to bottom.${
      tall.length ? ` Panel${tall.length > 1 ? 's' : ''} ${tall.join(', ')} ${tall.length > 1 ? 'are' : 'is'} extra tall.` : ''
    }`;
  }
  const start = rtl ? 'right' : 'left';
  const end = rtl ? 'left' : 'right';
  const out: string[] = [];
  let row = 1;
  let p = 1;
  for (const r of spec.rows) {
    if (r.t === 'one') {
      out.push(`Row ${row}: one ${r.size ?? 'wide'} panel across the full width (panel ${p}).`);
      row += 1;
      p += 1;
    } else if (r.t === 'row') {
      out.push(`Row ${row}: ${NUM[r.k]} ${r.size ?? 'equal'} panels side by side (${panelsText(range(p, r.k))}).`);
      row += 1;
      p += r.k;
    } else {
      const s = r.stacked;
      const stack = s === 1 ? 'one panel' : `${NUM[s]} stacked panels`;
      if (r.tall === 'start') {
        out.push(`Rows ${row}–${row + 1}: one tall panel on the ${start} (panel ${p}) beside ${stack} on the ${end} (${panelsText(range(p + 1, s))}).`);
      } else {
        out.push(`Rows ${row}–${row + 1}: one tall panel on the ${end} (panel ${p + 1}) beside ${stack} on the ${start} (${panelsText([p, ...range(p + 2, s - 1)])}).`);
      }
      row += 2;
      p += 1 + s;
    }
  }
  return out.join(' ');
}

/** Panel sizes that agree with a spec (a fixed point of harmonizePanelSizes). */
export function sizesOf(spec: Exclude<LayoutSpec, { mode: 'sentence' }>): PanelSize[] {
  if (spec.mode === 'splash') return ['splash'];
  if (spec.mode === 'stack') return range(1, spec.n).map((i) => ((spec.tall ?? []).includes(i) ? 'tall' : 'wide'));
  const out: PanelSize[] = [];
  for (const r of spec.rows) {
    if (r.t === 'one') out.push(r.size === 'large' || r.size === 'dominant' ? 'large' : 'wide');
    else if (r.t === 'row') for (let i = 0; i < r.k; i++) out.push(r.size === 'small' ? 'small' : 'medium');
    else {
      const stack: PanelSize[] = range(0, r.stacked).map(() => 'medium');
      out.push(...(r.tall === 'start' ? ['tall' as const, ...stack] : [stack[0], 'tall' as const, ...stack.slice(1)]));
    }
  }
  return out;
}

const mirrorBox = (b: Box): Box => ({ ...b, x: Math.round((1 - b.x - b.w) * 10000) / 10000 });

/**
 * The sentence and sizes a row-safe composition writes on a page, or null for an entry that is not row-safe. Classic
 * entries keep their template sentence; right-to-left books read it from the mirrored frames, as the editor's
 * templates do (editor/templates.ts templateLayout).
 */
export function compositionLayout(entry: CompositionEntry, ctx: SolveContext = {}): CompositionLayout | null {
  const spec = entry.layout;
  if (!entry.rowSafe || !spec) return null;
  if (spec.mode === 'sentence') {
    if (!ctx.rtl) return { layout: spec.sentence, sizes: [...spec.sizes] };
    const frames = framesFromLayoutText(spec.sentence, entry.panels);
    if (!frames) return { layout: spec.sentence, sizes: [...spec.sizes] };
    return { layout: layoutTextOf(frames.map(mirrorBox), { rtl: true, kind: spec.webtoon ? 'webtoon' : 'comic' }), sizes: [...spec.sizes] };
  }
  const applied = specWith(spec, ctx.params) as Exclude<LayoutSpec, { mode: 'sentence' }>;
  return { layout: sentenceOf(applied, !!ctx.rtl), sizes: sizesOf(applied) };
}

/**
 * LAY-2: the sentence and sizes a cells entry writes on a page: its row-safe fallback's, so the writer, the page hash
 * and a page drawn without its guide all read one sentence (its frames are the plan the guide draws). Null for any
 * entry that is not drawn into cells.
 */
export function cellsLayout(entry: CompositionEntry, ctx: Pick<SolveContext, 'rtl' | 'kind'> = {}): CompositionLayout | null {
  if (!isCellsEntry(entry) || !entry.fallback) return null;
  const fallback = compositionById(entry.fallback);
  return fallback ? compositionLayout(fallback, { rtl: ctx.rtl, kind: ctx.kind }) : null;
}

/** The sentence and sizes a composition writes: a row-safe entry its own; with `cells`, a cells entry its fallback's. */
export const layoutFor = (entry: CompositionEntry, ctx: SolveContext = {}, cells = false): CompositionLayout | null =>
  compositionLayout(entry, ctx) ?? (cells ? cellsLayout(entry, ctx) : null);

/** A cell's shape mirrored left for right (frame units). */
const mirrorShape = (s: CellShape | undefined): CellShape | undefined =>
  s?.kind === 'poly' ? { kind: 'poly', pts: s.pts.map((v, i) => (i % 2 === 0 ? Math.round((1 - v) * 10000) / 10000 : v)) } : s ? { ...s } : undefined;

/** LAY-2: a cells entry's frames with their shapes and edges, in reading order (mirrored as compositionBoxes is). */
export function compositionCells(entry: CompositionEntry, ctx: SolveContext = {}): { boxes: Box[]; shapes: (CellShape | undefined)[]; edges: (CellEdge | undefined)[] } {
  const boxes = compositionBoxes(entry, ctx);
  const flip = !entry.rowSafe && !!ctx.rtl !== !!ctx.params?.mirror;
  const shapes = boxes.map((_, i) => (flip ? mirrorShape(entry.shapes?.[i]) : entry.shapes?.[i] ? { ...entry.shapes[i]! } as CellShape : undefined));
  const edges = boxes.map((_, i) => entry.edges?.[i]);
  return { boxes, shapes, edges };
}

const isStackSpec = (entry: CompositionEntry) => entry.layout?.mode === 'stack' || (entry.layout?.mode === 'sentence' && !!entry.layout.webtoon);

/**
 * The frames of a composition on a page, in reading order (page fractions). Row-safe: the boxes pageGeometry draws
 * from its sentence. Generated: the entry's own frames at the page aspect, mirrored for right-to-left books (and for
 * `mirror`).
 */
export function compositionBoxes(entry: CompositionEntry, ctx: SolveContext = {}): Box[] {
  const solved = compositionLayout(entry, ctx);
  if (solved) {
    const panels = solved.sizes.map((size) => ({ size })) as unknown as Panel[];
    const kind: ComicKind = isStackSpec(entry) ? 'webtoon' : ctx.kind === 'webtoon' ? 'comic' : (ctx.kind ?? 'comic');
    return estimatePanelBoxes({ panels, layout: solved.layout }, { readingDirection: ctx.rtl ? 'rtl' : 'ltr', kind });
  }
  if (!entry.boxes) return [];
  const boxes = entry.boxes(ctx.aspect ?? 2 / 3, ctx.params ?? {});
  return !!ctx.rtl !== !!ctx.params?.mirror ? boxes.map(mirrorBox) : boxes.map((b) => ({ ...b }));
}

const area = (b: Box | undefined) => (b ? b.w * b.h : 0);

/** The panels that can be the star of an entry (their slot is the page's biggest once starred), 1-based. */
export function heroChoices(entry: CompositionEntry, ctx: Omit<SolveContext, 'params'> = {}): number[] {
  if (!entry.params.hero || entry.panels < 2) return [];
  const out: number[] = [];
  for (let h = 1; h <= entry.panels; h++) {
    const boxes = compositionBoxes(entry, { ...ctx, params: { hero: h } });
    const mine = area(boxes[h - 1]);
    // The star is the biggest picture and plainly bigger than the smallest (even strips have no star).
    if (mine > 0 && boxes.every((b) => area(b) <= mine + 1e-6) && boxes.some((b) => area(b) * 1.2 < mine)) out.push(h);
  }
  return out;
}
