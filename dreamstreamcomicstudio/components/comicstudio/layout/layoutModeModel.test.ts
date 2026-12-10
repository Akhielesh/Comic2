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
  pastReach,
  presentationFor,
  RAIL_PX,
  redrawAsksFor,
  redrawPageLabel,
  redrawPanelLabel,
  splitDirFor,
  splitEdit
} from './layoutModeModel';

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
    expect(moreItemsFor(true)).toEqual(['edge', 'shadow', 'breathe', 'mirror']);
    expect(moreItemsFor(false)).toEqual(['shadow', 'breathe', 'mirror']);
  });

  it('kids read plain words (no design terms, never an age or "child")', () => {
    const kid = layoutWords(true);
    const adult = layoutWords(false);
    expect(kid.bar).toBe('Picture tools');
    expect(adult.bar).toBe('Panel tools');
    expect(kid.breathe).toBe('More space');
    expect(kid.mirror).toBe('Flip');
    expect(kid.reach).toBe('Past this, the picture needs drawing again');
    expect(adult.reach).toBe('Beyond this needs a redraw');
    for (const w of Object.values(kid)) expect(w).not.toMatch(/\b(child|kid|age|gutter|bleed|composition)\b/i);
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
    expect(pastReach({ ...f, h: f.h * 0.6, w: 2 }, unfit.reach)).toBe(true);
    expect(pastReach(f, fit.reach)).toBe(false);
  });

  it('the same frame previewed live reads its own word (the stored frame decides the redraws)', () => {
    const doc = tiers();
    const page = pageOf(doc, 'pg_a');
    const f = page.panels[0].frame!.box;
    expect(fitViewOf(doc, page, 'p1', false, { ...f, h: f.h * 0.6 })!.fits).toBe(false);
  });

  it('asks: the panel’s own when it no longer fits; the page’s only where the page draws into its frames', () => {
    expect(redrawAsksFor({ drawn: true, compose: false, fits: false })).toEqual({ panel: true, page: false });
    expect(redrawAsksFor({ drawn: true, compose: true, fits: false })).toEqual({ panel: true, page: true });
    expect(redrawAsksFor({ drawn: true, compose: true, fits: true })).toEqual({ panel: false, page: false });
    expect(redrawAsksFor({ drawn: false, compose: true, fits: false })).toEqual({ panel: false, page: false });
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
