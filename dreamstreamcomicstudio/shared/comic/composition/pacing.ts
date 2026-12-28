// How a run of pages reads (LAY-1; docs/features/page-compositions.md § Choosing): the shape a page has at a glance, the
// picture a page is about (its star), and whether a page's first picture is big enough to open a new place. The chooser
// (choose.ts), the plan check (pagePlanCheck.ts) and the book strip read these, so they never disagree. Pure and light.

import type { Box, CellEdge, CellShape, LayoutBeat, Page, PanelSize } from '../doc.js';

/** What the eye sees first about a page: two pages can have different frames and still feel like the same page. */
export type PageShape = 'splash' | 'tiers' | 'rows' | 'span' | 'inset' | 'bleed' | 'slant' | 'offset' | 'soft';

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const areaOf = (b: Box): number => b.w * b.h;

/** A row that leaves more than a quarter of the page's width white. */
const leavesWhite = (boxes: readonly Box[]): boolean =>
  boxes.some((b) => {
    const y = b.y + b.h / 2;
    return boxes.reduce((sum, o) => (o.y <= y && o.y + o.h >= y ? sum + o.w : sum), 0) < 0.75;
  });

export const shapeOf = (boxes: readonly Box[], look: { edges?: readonly (CellEdge | undefined)[]; shapes?: readonly (CellShape | undefined)[] } = {}): PageShape => {
  if (boxes.length <= 1) return 'splash';
  if (look.edges?.includes('slant')) return 'slant';
  if (boxes.some((b, i) => boxes.some((o, k) => k !== i && areaOf(o) > areaOf(b) && overlap(o, b) > 0.9 * areaOf(b)))) return 'inset';
  if (look.edges?.includes('bleed')) return 'bleed';
  if (look.edges?.includes('open') || look.shapes?.some((s) => s?.kind === 'ellipse')) return 'soft';
  if (boxes.every((b) => b.w > 0.85)) return 'tiers';
  const spans = (b: Box) => boxes.filter((o) => o !== b && o.y >= b.y - 0.005 && o.y + o.h <= b.y + b.h + 0.005 && o.h < b.h * 0.7).length >= 2;
  if (boxes.some(spans)) return 'span';
  return leavesWhite(boxes) ? 'offset' : 'rows';
};

/** The page leaves the plain grid: a bleed, an inset, a slant, white space, a soft edge or one big picture. */
export const breaksGrid = (s: PageShape): boolean => s !== 'tiers' && s !== 'rows' && s !== 'span';

/** Beats that land at the end of the page, and beats that start with the view. */
const LANDS: ReadonlySet<LayoutBeat> = new Set(['reveal', 'turn', 'climax', 'action', 'build']);
const OPENS: ReadonlySet<LayoutBeat> = new Set(['open', 'establish']);
const SIZE_WEIGHT: Readonly<Record<PanelSize, number>> = { splash: 3, large: 2.2, wide: 1.8, tall: 1.8, medium: 1, small: 0.6 };

/** The star a beat alone asks for: the last picture where it lands, the first where it opens, -1 for the rest. */
export const starFor = (beat: LayoutBeat | undefined, panels: number): number => (beat && LANDS.has(beat) ? panels - 1 : beat && OPENS.has(beat) ? 0 : -1);

/**
 * The picture the page is about (0-based), -1 when nothing leads: the plan's one biggest panel; when the plan sizes
 * them alike, the last picture for a beat that lands and the first for one that opens. `laid` are the frames the page
 * already has: a page that was laid out keeps the picture its layout made the star.
 */
export const starOf = (page: Pick<Page, 'panels'>, beat: LayoutBeat | undefined, laid?: readonly Box[]): number => {
  if (laid?.length === page.panels.length && laid.length > 1) {
    const areas = laid.map(areaOf);
    const top = Math.max(...areas);
    if (areas.filter((a) => a * 1.15 > top).length === 1) return areas.indexOf(top);
  }
  const weights = page.panels.map((p) => SIZE_WEIGHT[p.size] ?? 1);
  const top = Math.max(...weights);
  if (weights.filter((w) => w === top).length === 1 && page.panels.length > 1) return weights.indexOf(top);
  return starFor(beat, page.panels.length);
};

/** The page's first picture is a view: across the page, or nearly half of it (a tall picture off the page's edge). */
export const fillsTheView = (first: Box | undefined): boolean => !!first && (first.w >= 0.9 || areaOf(first) >= 0.45);

/** How badly the pictures' shapes suit their shots, 0 (well) and up. `aspect` is the page's width over its height. */
export const shotMismatch = (page: Pick<Page, 'panels'>, boxes: readonly Box[], aspect: number): number => {
  let total = 0;
  page.panels.forEach((panel, i) => {
    const b = boxes[i];
    if (!b) return;
    const wide = (b.w * aspect) / b.h;
    const area = areaOf(b);
    if ((panel.shot === 'establishing' || panel.shot === 'wide') && wide < 1 && area < 0.4) total += 1;
    if (panel.size === 'tall' && wide > 1.1) total += 1;
    if (panel.shot === 'full' && wide > 2.2) total += 0.7;
    if ((panel.shot === 'close_up' || panel.shot === 'extreme_close_up' || panel.shot === 'insert') && area > 0.5 && page.panels.length > 1) total += 0.8;
    // A letterbox strip has no room for a conversation above the heads.
    if (wide > 2.9 && panel.lines.length > 1) total += 0.5;
  });
  return total / Math.max(1, page.panels.length);
};
