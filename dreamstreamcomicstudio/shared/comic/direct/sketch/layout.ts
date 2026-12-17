// Draw my own layout (VIS-4; docs/features/page-compositions.md § Draw it): the frames a layout sketch drew, put on
// the page as one hand edit. Pure.
//
// VIS adds no layout op: the edit is LAY-3's (editor/handLayout.ts handEdit), so the frames go through `page_frames`,
// a panel the sketch adds or removes through `panel_add` / `panel_remove`, and the page's composition becomes the
// person's own (`page_composition` with keep: {id 'custom', by 'person'}) where composed pages are on. One Undo puts
// it all back. The sketch's frames are in reading order; the page's panels keep theirs (panel 1 takes the first frame).
//
// When the sketch has more frames than the page has panels the edit adds empty ones at the end ("Add a panel"); with
// fewer it removes the last ones, their lines moving to the panel before ("Remove panel 4"). Without `fit`, a count
// that differs is refused in words so the person chooses. "Same as page 2" (LAY's signature.differs) is a soft note.

import { DOC_LIMITS, EDITOR_LIMITS } from '../../limits.js';
import { frameStyleOf, type Box, type ComicDoc, type Page, type Panel, type PanelFrame } from '../../doc.js';
import type { DocOp } from '../../ops.js';
import { differs } from '../../composition/signature.js';
import { framePlanFollowups } from '../../editor/frames.js';
import { handEdit, straightFramesOf } from '../../editor/handLayout.js';
import { defaultIds, editOf, freshId, refuse, roundBox, takenIds, withNamedCuts, type EditResult, type IdFactory } from '../../editor/scene.js';
import type { SketchPage } from './strokes.js';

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

/** What the count difference means, in the words the Use button says. */
export type SketchFit = { kind: 'same' } | { kind: 'add'; n: number; label: string } | { kind: 'remove'; panels: number[]; label: string };

const list = (ns: number[]): string => (ns.length === 1 ? `panel ${ns[0]}` : `panels ${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]}`);

export const sketchFitOf = (page: Page, frames: number): SketchFit => {
  const k = page.panels.length;
  if (frames === k || frames === 0) return { kind: 'same' };
  if (frames > k) return { kind: 'add', n: frames - k, label: frames - k === 1 ? 'Add a panel' : `Add ${frames - k} panels` };
  const gone = byN(page).slice(frames).map((p) => p.n);
  const words = list(gone);
  return { kind: 'remove', panels: gone, label: `Remove ${words}` };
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
 * Put the sketch's frames on the page (one hand edit). `fit` allows adding or removing panels to match the count;
 * without it a different count is refused. `compose` is Layout mode's (the page becomes the person's own 'custom'
 * composition). Pure.
 */
export function sketchLayoutEdit(
  doc: ComicDoc,
  page: Page,
  frames: readonly Box[],
  opts: { fit?: boolean; compose?: boolean; ids?: IdFactory } = {}
): EditResult {
  if (!frames.length) return refuse('Draw at least one panel first.');
  if (frames.length > DOC_LIMITS.panelsPerPage) return refuse(`A page holds at most ${DOC_LIMITS.panelsPerPage} panels.`);
  const fit = sketchFitOf(page, frames.length);
  if (fit.kind !== 'same' && !opts.fit) return refuse(`Your drawing has ${frames.length} ${frames.length === 1 ? 'panel' : 'panels'} and page ${page.n} has ${page.panels.length}. ${fit.label}, or draw it again.`);
  const build = (d: ComicDoc, p: Page): EditResult => {
    const panels = byN(p);
    const keep = panels.slice(0, Math.min(panels.length, frames.length));
    const gone = panels.slice(frames.length);
    const ops: DocOp[] = [];
    const set: { panelId: string; frame: PanelFrame }[] = [];
    keep.forEach((panel, i) => {
      const box = roundBox(frames[i]);
      const was = panel.frame?.box;
      if (!was || Math.abs(was.x - box.x) > 1e-5 || Math.abs(was.y - box.y) > 1e-5 || Math.abs(was.w - box.w) > 1e-5 || Math.abs(was.h - box.h) > 1e-5) {
        set.push({ panelId: panel.id, frame: { ...(panel.frame ?? {}), box } as PanelFrame });
      }
    });
    if (set.length) ops.push({ op: 'page_frames', pageId: p.id, frames: set });
    const last = keep[keep.length - 1];
    for (const panel of gone) {
      const room = last && last.lines.length + panel.lines.length <= DOC_LIMITS.linesPerPanel;
      if (panel.lines.length && !room) return refuse(`Panel ${last?.n ?? 1} would hold more than ${DOC_LIMITS.linesPerPanel} lines. Move some of panel ${panel.n}'s lines first.`);
      ops.push({ op: 'panel_remove', pageId: p.id, id: panel.id, ...(last && panel.lines.length ? { linesTo: last.id } : {}) });
    }
    const taken = takenIds(d, p);
    const added: number[] = [];
    for (let i = panels.length; i < frames.length; i += 1) {
      const id = freshId('panel', taken, opts.ids ?? defaultIds);
      taken.add(id);
      const panel: Panel = { id, n: 0, size: 'medium', shot: 'medium', action: '', castIds: [], lines: [], frame: { box: roundBox(frames[i]) } };
      ops.push({ op: 'panel_add', pageId: p.id, panel, index: i });
      added.push(i + 1);
    }
    if (!ops.length) return refuse('The page already has these panels.');
    const followups = framePlanFollowups(d, p, ops);
    const notes: string[] = [];
    if (added.length && p.render.asset?.path) notes.push(added.length === 1 ? `Panel ${added[0]} is new and empty: say what happens in it.` : `Panels ${added.join(', ')} are new and empty: say what happens in them.`);
    if (gone.some((x) => x.lines.length)) notes.push(`The lines of ${list(gone.map((x) => x.n))} moved to panel ${last?.n ?? 1}.`);
    return editOf(d, withNamedCuts(p, [...ops, ...followups]), `Your layout on page ${p.n}`, notes);
  };
  return handEdit(doc, page, build, { compose: !!opts.compose });
}
