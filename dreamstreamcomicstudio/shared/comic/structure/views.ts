// Building a structure card from a plan (structure/edit.ts): the wireframes before and after, each picture carrying the
// number it had, and what happened to it. Pure; the server builds the card, the client reads the same functions to ask
// whether a proposal still fits its pages.

import type { ComicDoc, Page } from '../doc.js';
import { applyOps } from '../ops.js';
import { drawnLayoutBoxes, panelBoxesFor } from '../pageGeometry.js';
import { boxOf, STRUCTURE_CARD_LIMITS, type PageView, type PictureMark, type StructureChangeCard } from './card.js';
import type { StructurePlan } from './edit.js';
import { stampsOf } from './stamp.js';

export { stampsHold } from './stamp.js';

const pageIn = (doc: ComicDoc, id: string): Page | undefined => doc.pages.find((p) => p.id === id);

/** A page as a wireframe, its pictures numbered as they are now (an idea's or a version's "before"). */
export const plainView = (doc: ComicDoc, page: Page, opts: { asDrawn?: boolean } = {}): PageView => {
  const boxes = opts.asDrawn && page.render?.asset?.path ? panelBoxesFor(doc, page) : drawnLayoutBoxes(doc, page);
  return { id: page.id, n: page.n, pictures: page.panels.map((p, i) => ({ id: p.id, tag: String(p.n), box: boxOf(boxes[i]) })) };
};

/** The pages a plan touches, before and after. */
export function structureViews(before: ComicDoc, after: ComicDoc, plan: Pick<StructurePlan, 'before' | 'after' | 'from' | 'moved'>): { before: PageView[]; after: PageView[] } {
  const many = plan.before.length > 1;
  const tagOf = new Map<string, string>();
  const home = new Map<string, string>();
  const was = plan.before.flatMap((id) => pageIn(before, id) ?? []);
  for (const page of was) {
    for (const p of page.panels) {
      tagOf.set(p.id, many ? `${page.n}.${p.n}` : String(p.n));
      home.set(p.id, page.id);
    }
  }
  const uses = new Map<string, number>();
  for (const from of Object.values(plan.from)) if (from.length === 1) uses.set(from[0], (uses.get(from[0]) ?? 0) + 1);
  const kept = new Set(Object.values(plan.from).flat());
  const moved = new Set(plan.moved);
  const markOf = (id: string): PictureMark | undefined => {
    const from = plan.from[id] ?? [id];
    if (!from.length) return 'new';
    if (from.length > 1) return 'merged';
    if ((uses.get(from[0]) ?? 0) > 1) return 'split';
    return moved.has(id) ? 'moved' : undefined;
  };
  return {
    before: was.map((page) => {
      const view = plainView(before, page, { asDrawn: true });
      return { ...view, pictures: view.pictures.map((p) => ({ ...p, tag: tagOf.get(p.id) ?? p.tag, ...(kept.has(p.id) ? {} : { mark: 'gone' as const }) })) };
    }),
    after: plan.after.flatMap((id): PageView[] => {
      const page = pageIn(after, id);
      if (!page) return [];
      const view = plainView(after, page);
      return [
        {
          ...view,
          ...(pageIn(before, id) ? {} : { fresh: true as const }),
          pictures: view.pictures.map((p) => {
            const from = plan.from[p.id] ?? [p.id];
            const mark = markOf(p.id);
            return { ...p, tag: from.length ? from.map((f) => tagOf.get(f) ?? '').filter(Boolean).join('+') || '+' : '+', ...(mark ? { mark } : {}) };
          })
        }
      ];
    })
  };
}

/** The card of a plan: made (`doc` is the comic before it), or proposed. */
export function structureCard(id: string, doc: ComicDoc, plan: StructurePlan, state: StructureChangeCard['state']): StructureChangeCard {
  const after = applyOps(doc, plan.ops);
  const views = structureViews(doc, after, plan);
  return {
    type: 'structure_change',
    id,
    state,
    words: (state === 'done' ? plan.note : plan.ask).slice(0, STRUCTURE_CARD_LIMITS.words),
    ...(plan.notes.length ? { notes: plan.notes.slice(0, STRUCTURE_CARD_LIMITS.notes) } : {}),
    before: views.before.slice(0, STRUCTURE_CARD_LIMITS.pages),
    after: views.after.slice(0, STRUCTURE_CARD_LIMITS.pages),
    stamps: stampsOf(state === 'done' ? after : doc, state === 'done' ? plan.after : plan.before),
    ...(state === 'staged' ? { edits: plan.placed } : {})
  };
}
