// Layout mode's rules (LAY-3; docs/features/pro-edit.md § Layout mode): the one tool list and the kids' bar, handle
// sizes and key steps, the handle cycle, how the bar is presented per device, the fit words and which "Redraw … to fit"
// asks a page offers, and the bar's edits (shared pure edits, wrapped as the person's own layout). Synthetic docs only.

import { describe, expect, it } from 'vitest';
import type { Box, ComicDoc, Page } from '../../../shared/comic/doc';
import { CUSTOM_COMPOSITION } from '../../../shared/comic/doc';
import { applyOps } from '../../../shared/comic/ops';
import { baseDoc, drawnPage, pageOf, panel, undrawnPage, withPages } from '../../../shared/comic/editor/__fixtures__/editorDoc';
import { straightFramesOf } from '../../../shared/comic/editor/handLayout';
import type { EditResult } from '../../../shared/comic/editor/scene';
import {
  arrowDelta,
  barToolsFor,
  biggerEdit,
  fitViewOf,
  fitWordFor,
  FRAME_HANDLES,
  gutterKeyDelta,
  handlePx,
  joinEdit,
  keyStep,
  LAYOUT_TOOLS,
  layoutWords,
  moreItemsFor,
  nextFrameHandle,
  pillSpots,
  PAGE_MIN_SHARE,
  POPOVER_MIN_H,
  popoverSpot,
  presentationFor,
  RAIL_PX,
  redrawAsksFor,
  redrawPageLabel,
  redrawPanelLabel,
  sameSpot,
  splitDirFor,
  splitEdit,
  type PopoverSpot,
  type StageRect
} from './layoutModeModel';
import { DOCK_MAX_SHARE, dockMaxHeight } from '../board/layoutPresentation';

const tiers = (): ComicDoc => withPages(baseDoc(), [drawnPage('pg_a', 1, 'two-tiers', [panel('p1', 1), panel('p2', 2)])]);
const grid = (): ComicDoc => withPages(baseDoc(), [drawnPage('pg_a', 1, 'four-grid', [panel('p1', 1), panel('p2', 2), panel('p3', 3), panel('p4', 4)])]);
const ok = (r: EditResult) => {
  if (r.ok === false) throw new Error(`refused: ${r.reason}`);
  return r;
};
const withFrame = (page: Page, id: string, box: Box): Page => ({ ...page, panels: page.panels.map((p) => (p.id === id ? { ...p, frame: { ...p.frame!, box } } : p)) });

describe('the tools: one list, the kids’ bar', () => {
  it('Bigger · Split · Join · Edge · More, once each, in bar order (a later tool joins this list, never a second bar)', () => {
    expect(LAYOUT_TOOLS.map((t) => t.id)).toEqual(['bigger', 'split', 'join', 'edge', 'more']);
    expect(new Set(LAYOUT_TOOLS.map((t) => t.id)).size).toBe(LAYOUT_TOOLS.length);
    expect(barToolsFor(false).map((t) => t.label)).toEqual(['Bigger', 'Split', 'Join', 'Edge', 'More']);
  });

  it('kids: Bigger, Split and Join on the bar; Edges and Shadow behind More', () => {
    expect(barToolsFor(true).map((t) => t.kids)).toEqual(['Bigger', 'Split', 'Join', 'More']);
    // Only Edges and Shadow: Breathing room and Mirror stay adult tools.
    expect(moreItemsFor(true)).toEqual(['edge', 'shadow']);
    expect(moreItemsFor(false)).toEqual(['shadow', 'breathe', 'mirror']);
  });

  it('kids read plain words (no design terms, never an age or "child")', () => {
    const kid = layoutWords(true);
    const adult = layoutWords(false);
    expect(kid.bar).toBe('Picture tools');
    expect(adult.bar).toBe('Panel tools');
    // Breathing room and Mirror are adult tools only (moreItemsFor(true) leaves them out), so they keep one name.
    expect(kid.breathe).toBe(adult.breathe);
    expect(kid.mirror).toBe(adult.mirror);
    expect(kid.reach).toBe('Past this, the picture needs drawing again');
    expect(adult.reach).toBe('Beyond this needs a redraw');
    for (const w of Object.values(kid)) expect(w).not.toMatch(/\b(child|kid|age|gutter|bleed|composition)\b/i);
  });
});

describe('the lines’ grab pills keep out of each other’s way (pillSpots)', () => {
  // A big picture over two small ones: the line under the big one crosses the page, the other stands below its middle.
  const across = { axis: 'y' as const, at: 0.7, from: 0.04, to: 0.96, k: 0 };
  const between = { axis: 'x' as const, at: 0.5, from: 0.72, to: 0.96, k: 0 };
  const onScreen = (lines: (typeof across | typeof between)[], page: { width: number; height: number }) =>
    pillSpots(lines, page, 44).map((s, i) => (lines[i].axis === 'x' ? { x: lines[i].at * page.width, y: s * page.height } : { x: s * page.width, y: lines[i].at * page.height }));
  const apart = ([a, b]: { x: number; y: number }[]) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

  it('leaves every pill at its line’s middle where there is room, and before the page has a size', () => {
    const middles = [expect.closeTo(0.5, 6), expect.closeTo(0.84, 6)];
    expect(pillSpots([across, between], { width: 560, height: 840 }, 44)).toEqual(middles);
    expect(pillSpots([across, between], { width: 0, height: 0 }, 44)).toEqual(middles);
  });

  it('slides the longer line’s pill aside on a phone held sideways, and keeps it on its line', () => {
    const page = { width: 170, height: 255 };
    const middles = { a: { x: 85, y: 178.5 }, b: { x: 85, y: 214.2 } };
    expect(apart([middles.a, middles.b])).toBeLessThan(44);
    const spots = pillSpots([across, between], page, 44);
    expect(spots[1]).toBeCloseTo(0.84, 6);
    expect(apart(onScreen([across, between], page))).toBeGreaterThanOrEqual(44);
    expect(spots[0] * page.width - 16.5).toBeGreaterThanOrEqual(across.from * page.width - 0.01);
  });

  it('lets the shorter line give way where the longer one has no room to (a 90 px wide page)', () => {
    const page = { width: 90, height: 135 };
    const lines = [{ ...across, at: 0.5 }, { ...between, from: 0.52 }];
    const spots = pillSpots(lines, page, 44);
    expect(spots[0]).toBeCloseTo(0.5, 6);
    expect(spots[1]).toBeGreaterThan(0.74);
    expect(apart(onScreen(lines, page))).toBeGreaterThanOrEqual(44);
  });

  it('takes the clearest place when the page is too small for a whole handle between them', () => {
    const page = { width: 80, height: 120 };
    const was = apart([{ x: 40, y: 84 }, { x: 40, y: 100.8 }]);
    expect(apart(onScreen([across, between], page))).toBeGreaterThanOrEqual(was);
  });
});

describe('sizes, steps and the handle cycle', () => {
  it('handles are 44 px, 56 px for kids; arrows move 1 %, Shift 5 %', () => {
    expect(handlePx(false)).toBe(44);
    expect(handlePx(true)).toBe(56);
    expect(keyStep(false)).toBe(0.01);
    expect(keyStep(true)).toBe(0.05);
  });

  it('a gutter’s arrows follow its axis (Page Up / Down take 5 %)', () => {
    expect(gutterKeyDelta('ArrowRight', false, 'x')).toBe(0.01);
    expect(gutterKeyDelta('ArrowLeft', true, 'x')).toBe(-0.05);
    expect(gutterKeyDelta('ArrowDown', false, 'x')).toBeNull();
    expect(gutterKeyDelta('ArrowDown', false, 'y')).toBe(0.01);
    expect(gutterKeyDelta('ArrowUp', true, 'y')).toBe(-0.05);
    expect(gutterKeyDelta('PageDown', false, 'x')).toBe(0.05);
    expect(gutterKeyDelta('a', false, 'y')).toBeNull();
    expect(arrowDelta('ArrowLeft', false)).toEqual({ dx: -0.01, dy: 0 });
    expect(arrowDelta('ArrowDown', true)).toEqual({ dx: 0, dy: 0.05 });
    expect(arrowDelta('Enter', false)).toBeNull();
  });

  it('Enter cycles the corners, then back to the frame itself', () => {
    const seen: (string | undefined)[] = [];
    let h = nextFrameHandle(undefined);
    while (h) {
      seen.push(h);
      h = nextFrameHandle(h);
    }
    expect(seen).toEqual([...FRAME_HANDLES]);
  });
});

describe('presentation per device', () => {
  it('phones dock the bar; a landscape phone takes a 300 px rail while the page keeps ≥ 60 %; tablets and desktops float it', () => {
    expect(presentationFor({ phone: true, landscape: false, width: 390 })).toBe('dock');
    expect(presentationFor({ phone: true, landscape: true, width: 852 })).toBe('rail');
    expect(852 - RAIL_PX).toBeGreaterThanOrEqual(852 * 0.6);
    // Too narrow for a rail and 60 % beside it: the dock instead.
    expect(presentationFor({ phone: true, landscape: true, width: 640 })).toBe('dock');
    expect(presentationFor({ phone: false, landscape: false, width: 820 })).toBe('popover');
    expect(presentationFor({ phone: false, landscape: true, width: 1440 })).toBe('popover');
  });

  it('the phone dock takes at most 40 % of the stage above its foot, so the page always keeps the rest', () => {
    expect(DOCK_MAX_SHARE).toBeCloseTo(1 - PAGE_MIN_SHARE, 6);
    expect(dockMaxHeight(56)).toBe('calc((100% - 56px) * 0.40)');
    // A foot given as CSS (the collapsed tools handle on the home-indicator inset) is kept whole.
    expect(dockMaxHeight('calc(44px + var(--sa-bottom-eff, 0px))')).toBe('calc((100% - calc(44px + var(--sa-bottom-eff, 0px))) * 0.40)');
    expect(dockMaxHeight(-3)).toBe('calc((100% - 0px) * 0.40)');
  });
});

describe('where the popover goes (tablets and desktops)', () => {
  const BAR = { width: 288, height: 260 };
  const CLEAR = handlePx(false) / 2 + 8;
  /** The popover's box in the stage (null for a dock). */
  const boxOf = (spot: PopoverSpot, host: { height: number }, bar = BAR): StageRect | null => {
    if (spot.at === 'dock') return null;
    const h = Math.min(bar.height, spot.maxHeight);
    if (spot.at === 'above') return { left: spot.left, right: spot.left + bar.width, top: host.height - spot.bottom - h, bottom: host.height - spot.bottom };
    return { left: spot.left, right: spot.left + bar.width, top: spot.top, bottom: spot.top + h };
  };
  /** The panel with room for its corner handles all round. */
  const grown = (f: StageRect, by: number): StageRect => ({ left: f.left - by, top: f.top - by, right: f.right + by, bottom: f.bottom + by });
  const overlaps = (a: StageRect, b: StageRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  it('a full-width panel on a tablet: below it (the roomier side), never over the panel or its corner handles', () => {
    const host = { width: 768, height: 950 };
    const frame = { left: 40, top: 60, right: 728, bottom: 400 };
    const spot = popoverSpot(host, frame, BAR, CLEAR);
    expect(spot.at).toBe('below');
    const box = boxOf(spot, host)!;
    expect(overlaps(box, grown(frame, CLEAR))).toBe(false);
    expect(box.left).toBeGreaterThanOrEqual(8);
    expect(box.right).toBeLessThanOrEqual(host.width - 8);
    expect(box.bottom).toBeLessThanOrEqual(host.height);
  });

  it('a full-width panel at the foot of the page: above it', () => {
    const host = { width: 768, height: 950 };
    const frame = { left: 40, top: 520, right: 728, bottom: 920 };
    const spot = popoverSpot(host, frame, BAR, CLEAR);
    expect(spot.at).toBe('above');
    const box = boxOf(spot, host)!;
    expect(overlaps(box, grown(frame, CLEAR))).toBe(false);
    expect(box.top).toBeGreaterThanOrEqual(0);
  });

  it('room beside the panel: right first, then left; no panel chosen: the stage’s top right', () => {
    const host = { width: 1440, height: 900 };
    const right = popoverSpot(host, { left: 300, top: 100, right: 700, bottom: 500 }, BAR, CLEAR);
    expect(right).toMatchObject({ at: 'right', left: 700 + CLEAR });
    const left = popoverSpot(host, { left: 900, top: 100, right: 1400, bottom: 500 }, BAR, CLEAR);
    expect(left).toMatchObject({ at: 'left', left: 900 - CLEAR - BAR.width });
    expect(popoverSpot(host, null, BAR, CLEAR)).toMatchObject({ at: 'corner', left: 1440 - 288 - 8, top: 8 });
  });

  it('a panel filling the stage: docked at the foot (the editor re-fits the page above it)', () => {
    expect(popoverSpot({ width: 768, height: 950 }, { left: 40, top: 20, right: 728, bottom: 930 }, BAR, CLEAR)).toEqual({ at: 'dock' });
    // A short bar needs only its own height above or below; a tall one at least POPOVER_MIN_H.
    const frame = { left: 40, top: 20, right: 728, bottom: 830 };
    expect(popoverSpot({ width: 768, height: 950 }, frame, { width: 288, height: 80 }, CLEAR).at).toBe('below');
    expect(950 - 830 - CLEAR - 8).toBeLessThan(POPOVER_MIN_H);
    expect(popoverSpot({ width: 768, height: 950 }, frame, BAR, CLEAR).at).toBe('dock');
  });

  it('never over the chosen panel on a narrow host, wherever the panel sits', () => {
    const host = { width: 768, height: 1000 };
    for (let top = 0; top <= 800; top += 50)
      for (const h of [80, 200, 400, 600]) {
        const frame = { left: 24, top, right: 744, bottom: Math.min(1000, top + h) };
        const spot = popoverSpot(host, frame, BAR, CLEAR);
        const box = boxOf(spot, host);
        if (box) expect(overlaps(box, grown(frame, CLEAR))).toBe(false);
      }
  });

  it('the same place twice is the same spot (a re-measure that changes nothing re-renders nothing)', () => {
    const a = popoverSpot({ width: 768, height: 950 }, { left: 40, top: 60, right: 728, bottom: 400 }, BAR, CLEAR);
    const b = popoverSpot({ width: 768, height: 950 }, { left: 40, top: 60, right: 728, bottom: 400 }, BAR, CLEAR);
    expect(sameSpot(a, b)).toBe(true);
    expect(sameSpot(a, { at: 'dock' })).toBe(false);
  });
});

describe('fit words and the redraw asks', () => {
  it('a drawn frame fits its drawing; a frame reshaped past it needs a redraw (adult and kid words)', () => {
    const doc = tiers();
    const page = pageOf(doc, 'pg_a');
    const fit = fitViewOf(doc, page, 'p1', false)!;
    expect(fit).toMatchObject({ fits: true, word: 'Fits the drawing', panelN: 1 });
    const f = page.panels[0].frame!.box;
    const short = withFrame(page, 'p1', { ...f, h: f.h * 0.6 });
    const unfit = fitViewOf(doc, short, 'p1', false)!;
    expect(unfit).toMatchObject({ fits: false, word: 'Needs a redraw to fit' });
    expect(fitViewOf(doc, short, 'p1', true)!.word).toBe('Needs drawing again to fit');
    expect(fitWordFor(true, true)).toBe('The picture fits');
  });

  it('the same frame previewed live reads its own word (the stored frame decides the redraws)', () => {
    const doc = tiers();
    const page = pageOf(doc, 'pg_a');
    const f = page.panels[0].frame!.box;
    expect(fitViewOf(doc, page, 'p1', false, { ...f, h: f.h * 0.6 })!.fits).toBe(false);
  });

  it('asks: the panel’s own when it no longer fits; the page’s only where this page draws into its frames', () => {
    expect(redrawAsksFor({ drawn: true, cellsPage: false, fits: false })).toEqual({ panel: true, page: false });
    expect(redrawAsksFor({ drawn: true, cellsPage: true, fits: false })).toEqual({ panel: true, page: true });
    expect(redrawAsksFor({ drawn: true, cellsPage: true, fits: true })).toEqual({ panel: false, page: false });
    expect(redrawAsksFor({ drawn: false, cellsPage: true, fits: false })).toEqual({ panel: false, page: false });
    expect(redrawPanelLabel(2, false)).toBe('Redraw panel 2 to fit');
    expect(redrawPageLabel(3, false)).toBe('Redraw page 3 to fit');
    expect(redrawPanelLabel(2, true)).toBe('Draw picture 2 again to fit');
  });
});

describe('the bar’s edits', () => {
  it('Split cuts across the longer side; each edit marks the page as laid out by hand, with an exact Undo', () => {
    const doc = tiers();
    const page = pageOf(doc, 'pg_a');
    const wide = straightFramesOf(doc, page)[0];
    expect(splitDirFor(doc, wide)).toBe('down');
    expect(splitDirFor(doc, { x: 0, y: 0, w: 0.3, h: 0.9 })).toBe('across');
    const split = ok(splitEdit(doc, page, 'p1', { compose: true }));
    const after = applyOps(doc, split.ops);
    expect(pageOf(after, 'pg_a').panels).toHaveLength(3);
    expect(pageOf(after, 'pg_a').composition?.id).toBe(CUSTOM_COMPOSITION);
    expect(split.undo.length).toBeGreaterThan(0);
  });

  it('Bigger grows the chosen panel; Join merges a panel with its next neighbour, never two drawn apart', () => {
    const doc = grid();
    const page = pageOf(doc, 'pg_a');
    const before = straightFramesOf(doc, page)[0];
    const bigger = ok(biggerEdit(doc, page, 'p1', { compose: false }));
    const grown = straightFramesOf(applyOps(doc, bigger.ops), pageOf(applyOps(doc, bigger.ops), 'pg_a'))[0];
    expect(grown.w * grown.h).toBeGreaterThan(before.w * before.h);
    // A drawn page keeps two pictures drawn apart: Join says so (the first refusal's words).
    expect(joinEdit(doc, page, 'p1', { compose: false })).toMatchObject({ ok: false, reason: 'These two are drawn separately. Redraw them as one panel, or keep both.' });
    // Not drawn yet: Join merges the panel with its next neighbour.
    const plan = withPages(baseDoc(), [
      undrawnPage('pg_u', 1, [
        panel('p1', 1, [], { frame: { box: { x: 0, y: 0, w: 0.49, h: 1 } } }),
        panel('p2', 2, [], { frame: { box: { x: 0.51, y: 0, w: 0.49, h: 1 } } })
      ])
    ]);
    const joined = ok(joinEdit(plan, pageOf(plan, 'pg_u'), 'p1', { compose: false }));
    expect(pageOf(applyOps(plan, joined.ops), 'pg_u').panels).toHaveLength(1);
  });

  it('Join refuses in words with nothing to join', () => {
    const doc = withPages(baseDoc(), [drawnPage('pg_a', 1, 'two-tiers', [panel('p1', 1), panel('p2', 2)])]);
    const lone = { ...pageOf(doc, 'pg_a'), panels: [pageOf(doc, 'pg_a').panels[0]] };
    const r = joinEdit(doc, lone, 'p1', { compose: false });
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toBe('There is no other panel to join it with.');
    expect(joinEdit(doc, pageOf(doc, 'pg_a'), 'nope', { compose: false })).toMatchObject({ ok: false, reason: 'That panel is not on this page.' });
  });
});
