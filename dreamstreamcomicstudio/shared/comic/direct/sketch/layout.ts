// Draw my own layout (VIS-4; docs/features/page-compositions.md § Draw it): the frames a layout sketch drew, put on
// the page as one hand edit. Pure.
//
// VIS adds no layout op: the edit is LAY-3's (editor/handLayout.ts handEdit), so the frames go through `page_frames`,
// a panel the sketch adds or removes through `panel_add` / `panel_remove` (and `panels_order` when the drawing reads in
// another order), and the page's composition becomes the person's own (`page_composition` with keep: {id 'custom', by
// 'person'}) where composed pages are on. One Undo puts it all back.
//
// Every panel stays with its own frame (framesFromSketch says which page frame each sketch frame keeps): a panel whose
// frame was scribbled out is removed ("Remove panel 2"), its lines moving to the panel before it (or after it, for the
// first); a frame drawn new is a new, empty panel at its place in reading order ("Add a panel"). A drawing that keeps
// none of the page's frames (Start over, or every frame scribbled out) is a new layout for the same panels: panel 1
// takes the first frame. Without `fit`, a change in panels is refused in words so the person chooses. "Same as page
// 2" (LAY's signature.differs) is a soft note.

import { DOC_LIMITS, EDITOR_LIMITS } from '../../limits.js';
import { frameStyleOf, type Box, type ComicDoc, type Page, type Panel, type PanelFrame } from '../../doc.js';
import type { DocOp } from '../../ops.js';
import { differs } from '../../composition/signature.js';
import { framePlanFollowups } from '../../editor/frames.js';
import { handEdit, straightFramesOf } from '../../editor/handLayout.js';
import { defaultIds, editOf, freshId, refuse, roundBox, takenIds, withNamedCuts, type EditResult, type IdFactory } from '../../editor/scene.js';
import type { SketchFrame, SketchPage } from './strokes.js';

/** The sketch's page: its shape, reading direction, margin and gutter, and the caps. */
export const sketchPageOf = (doc: Pick<ComicDoc, 'format' | 'pageDesign' | 'handmade' | 'style'>, page: Page, aspect: number): SketchPage => {
  const style = frameStyleOf(page, doc);
  return {
    aspect: Number.isFinite(aspect) && aspect > 0 ? aspect : 2 / 3,
    rtl: doc.format?.readingDirection === 'rtl',
    margin: style.margin,
    gutter: style.gutter,
    frameMin: EDITOR_LIMITS.frameMin,
    maxFrames: DOC_LIMITS.panelsPerPage
  };
};

const byN = (page: Page): Panel[] => [...page.panels].sort((a, b) => a.n - b.n);

/** What the change in panels means, in the words the Use button says (numbers are the page's panels as they are). */
export type SketchFit =
  | { kind: 'same' }
  | { kind: 'add'; n: number; label: string }
  | { kind: 'remove'; panels: number[]; label: string }
  | { kind: 'change'; n: number; panels: number[]; label: string };

const list = (ns: number[]): string => (ns.length === 1 ? `panel ${ns[0]}` : `panels ${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]}`);
const panelsWord = (n: number): string => (n === 1 ? 'a panel' : `${n} panels`);

/** Which panel each sketch frame is (reading order; null: a new, empty panel), and the panels no frame keeps. */
export interface SketchPlan {
  ids: (string | null)[];
  gone: Panel[];
  added: number;
}

/**
 * Each frame's panel: the page panel whose frame it keeps (SketchFrame.from indexes the page's own frames, sketchBaseOf,
 * in `page.panels` order). A drawing that keeps none of them is a new layout for the same panels, in order.
 */
export const sketchPlanOf = (page: Page, frames: readonly SketchFrame[]): SketchPlan => {
  const order = byN(page);
  const sourced = frames.some((f) => typeof f.from === 'number' && !!page.panels[f.from]);
  const used = new Set<string>();
  const ids = frames.map((f, i) => {
    const panel = sourced ? (typeof f.from === 'number' ? page.panels[f.from] : undefined) : order[i];
    if (!panel || used.has(panel.id)) return null;
    used.add(panel.id);
    return panel.id;
  });
  return { ids, gone: order.filter((p) => !used.has(p.id)), added: ids.filter((id) => id === null).length };
};

export const sketchFitOf = (page: Page, frames: readonly SketchFrame[]): SketchFit => {
  if (!frames.length) return { kind: 'same' };
  const plan = sketchPlanOf(page, frames);
  const gone = plan.gone.map((p) => p.n);
  if (!gone.length && !plan.added) return { kind: 'same' };
  if (!gone.length) return { kind: 'add', n: plan.added, label: `Add ${panelsWord(plan.added)}` };
  if (!plan.added) return { kind: 'remove', panels: gone, label: `Remove ${list(gone)}` };
  return { kind: 'change', n: plan.added, panels: gone, label: `Remove ${list(gone)}, add ${panelsWord(plan.added)}` };
};

/** The page's own frames as the sketch starts from them (straight, page fractions). */
export const sketchBaseOf = (doc: ComicDoc, page: Page): Box[] => straightFramesOf(doc, page).map((b) => roundBox(b));

/** "Same as page 2": another page laid out the same way by the owner's rule (soft; the person always wins). */
export const sameAsPage = (doc: ComicDoc, page: Page, frames: readonly Box[]): number | null => {
  if (!frames.length) return null;
  for (const other of doc.pages) {
    if (other.id === page.id || other.panels.length !== frames.length) continue;
    try {
      if (!differs(straightFramesOf(doc, other), frames)) return other.n;
    } catch {
      /* a page that can't be read as frames is never "the same" */
    }
  }
  return null;
};

/**
 * Put the sketch's frames on the page (one hand edit): each panel into the frame that kept it, the panels whose frames
 * went removed (their lines to the panel before them), new frames as new panels at their place in reading order. `fit`
 * allows adding or removing panels; without it any change in panels is refused. `compose` is Layout mode's (the page
 * becomes the person's own 'custom' composition). Pure.
 */
export function sketchLayoutEdit(
  doc: ComicDoc,
  page: Page,
  frames: readonly SketchFrame[],
  opts: { fit?: boolean; compose?: boolean; ids?: IdFactory } = {}
): EditResult {
  if (!frames.length) return refuse('Draw at least one panel first.');
  if (frames.length > DOC_LIMITS.panelsPerPage) return refuse(`A page holds at most ${DOC_LIMITS.panelsPerPage} panels.`);
  const fit = sketchFitOf(page, frames);
  if (fit.kind !== 'same' && !opts.fit) {
    const why =
      frames.length !== page.panels.length
        ? `has ${frames.length} ${frames.length === 1 ? 'panel' : 'panels'} and page ${page.n} has ${page.panels.length}`
        : fit.kind === 'change'
          ? `takes out ${list(fit.panels)} and draws ${fit.n === 1 ? 'a new one' : `${fit.n} new ones`}`
          : 'changes the panels';
    return refuse(`Your drawing ${why}. ${fit.label}, or draw it again.`);
  }
  const plan = sketchPlanOf(page, frames);
  const keeps = new Set(plan.ids.filter((id): id is string => !!id));
  const build = (d: ComicDoc, p: Page): EditResult => {
    const byId = new Map(p.panels.map((x) => [x.id, x]));
    const ops: DocOp[] = [];
    const set: { panelId: string; frame: PanelFrame }[] = [];
    plan.ids.forEach((id, i) => {
      const panel = id ? byId.get(id) : undefined;
      if (!panel) return;
      const box = roundBox(frames[i]);
      const was = panel.frame?.box;
      if (!was || Math.abs(was.x - box.x) > 1e-5 || Math.abs(was.y - box.y) > 1e-5 || Math.abs(was.w - box.w) > 1e-5 || Math.abs(was.h - box.h) > 1e-5) {
        set.push({ panelId: panel.id, frame: { ...(panel.frame ?? {}), box } as PanelFrame });
      }
    });
    if (set.length) ops.push({ op: 'page_frames', pageId: p.id, frames: set });
    // The panels no frame kept go; their lines move to the nearest kept panel before them (after them, for the first).
    const kept = byN(p).filter((x) => keeps.has(x.id));
    const load = new Map(kept.map((x) => [x.id, x.lines.length]));
    const moved = new Map<string, { before: boolean; ns: number[] }>();
    for (const panel of byN(p)) {
      if (keeps.has(panel.id)) continue;
      const before = [...kept].reverse().find((k) => k.n < panel.n);
      const to = before ?? kept.find((k) => k.n > panel.n);
      if (panel.lines.length && to) {
        const total = (load.get(to.id) ?? 0) + panel.lines.length;
        if (total > DOC_LIMITS.linesPerPanel) return refuse(`Panel ${to.n} would hold more than ${DOC_LIMITS.linesPerPanel} lines. Move some of panel ${panel.n}'s lines first.`);
        load.set(to.id, total);
        const key = `${to.id}:${before ? 'b' : 'a'}`;
        moved.set(key, { before: !!before, ns: [...(moved.get(key)?.ns ?? []), panel.n] });
      }
      ops.push({ op: 'panel_remove', pageId: p.id, id: panel.id, ...(to && panel.lines.length ? { linesTo: to.id } : {}) });
    }
    // New frames come in as new panels at their place in reading order; the panels then read as the drawing does.
    const taken = takenIds(d, p);
    const order = p.panels.filter((x) => keeps.has(x.id)).map((x) => x.id);
    const want: string[] = [];
    const added: number[] = [];
    plan.ids.forEach((id, i) => {
      if (id) {
        want.push(id);
        return;
      }
      const fresh = freshId('panel', taken, opts.ids ?? defaultIds);
      taken.add(fresh);
      const panel: Panel = { id: fresh, n: 0, size: 'medium', shot: 'medium', action: '', castIds: [], lines: [], frame: { box: roundBox(frames[i]) } };
      const index = Math.min(i, order.length);
      ops.push({ op: 'panel_add', pageId: p.id, panel, index });
      order.splice(index, 0, fresh);
      want.push(fresh);
      added.push(i + 1);
    });
    if (order.join('\n') !== want.join('\n')) ops.push({ op: 'panels_order', pageId: p.id, order: want });
    if (!ops.length) return refuse('The page already has these panels.');
    const followups = framePlanFollowups(d, p, ops);
    const notes: string[] = [];
    if (added.length && p.render.asset?.path) notes.push(added.length === 1 ? `Panel ${added[0]} is new and empty: say what happens in it.` : `Panels ${added.join(', ')} are new and empty: say what happens in them.`);
    for (const m of moved.values()) {
      const them = m.ns.length === 1 ? 'it' : 'them';
      notes.push(`The lines of ${list(m.ns)} moved to the panel ${m.before ? 'before' : 'after'} ${them}.`);
    }
    return editOf(d, withNamedCuts(p, [...ops, ...followups]), `Your layout on page ${p.n}`, notes);
  };
  return handEdit(doc, page, build, { compose: !!opts.compose });
}
