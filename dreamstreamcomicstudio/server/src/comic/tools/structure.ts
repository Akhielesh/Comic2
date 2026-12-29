// Director tool group "structure" (docs/features/comic-studio-v4.md § Change the structure): the panels and pages changed
// by saying it. One FREE tool over the pure planner (shared/comic/structure/edit.ts):
//
//   edit_structure {edits: [1–6]}   swap, move, add, remove, merge and split panels, split and join pages, one big
//                                   picture. Pages with no drawing change at once, with one Undo. A page with a drawing
//                                   is never touched: its change waits on a card with the page before and after, and
//                                   today's price to draw it again.
//
// No writer call and no spend: the words are kept as they are. Offered on every book with pages, except a handmade one.

import { newId, type ComicDoc, type ShotType } from '../../../../shared/comic/doc.js';
import { SHOTS } from '../../../../shared/comic/direct/vocab.js';
import { applyOps } from '../../../../shared/comic/ops.js';
import { composedLayoutsOn } from '../../../../shared/comic/composition/family.js';
import { cellsOn } from '../../../../shared/comic/composition/cells.js';
import { layoutAudienceOf } from '../../../../shared/comic/composition/audience.js';
import {
  MAX_STRUCTURE_EDITS,
  pagesOfEdit,
  placeEdits,
  planPlaced,
  STRUCTURE_EDIT_KINDS,
  type PlacedEdit,
  type StructureEdit,
  type StructureOptions,
  type StructureRefusal
} from '../../../../shared/comic/structure/edit.js';
import { structureCard } from '../../../../shared/comic/structure/views.js';
import { defineTool, toolArgError, type DirectorTool, type ToolGroup } from '../extensions.js';
import { estimateSpendAction, priceBookFor, spendActionIsByok } from '../jobs.js';
import { costFormatterFor } from '../costText.js';
import type { DirectorTurn } from '../tools.js';
import type { StudioContext } from '../types.js';
import { STRUCTURE_COMMIT_LABEL, structureHasUndo } from '../receipts.js';
import { commitGuarded } from './lettering.js';

export const STRUCTURE_RULE =
  "CHANGE THE STRUCTURE: swap, move, add, remove, merge or split panels, split or join pages, and one big picture all go through edit_structure. It is free, instant and keeps every word. Use revise_pages only when the story itself must change. A page that is drawn waits on a card for their OK: say so, and don't call render_pages for it.";

const SHOT_IDS = SHOTS.map((s) => s.id) as readonly string[];

const int = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) ? n : undefined;
};
const ints = (v: unknown): number[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]).map(int).filter((n): n is number => n !== undefined);
const words = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** One edit as the model wrote it, or what is missing from it. */
export function readEdit(doc: ComicDoc, raw: unknown, i: number): StructureEdit {
  const e = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const at = `Edit ${i + 1}`;
  const kind = String(e.do ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_') as StructureEdit['do'];
  if (!(STRUCTURE_EDIT_KINDS as readonly string[]).includes(kind)) throw toolArgError(`${at}: "do" is one of ${STRUCTURE_EDIT_KINDS.join(', ')}.`);
  const need = (key: string): number => {
    // A one-page comic never needs its page named.
    const n = int(e[key]) ?? (key === 'page' && doc.pages.length === 1 ? doc.pages[0].n : undefined);
    if (n === undefined) throw toolArgError(`${at} (${kind}): pass ${key}.`);
    return n;
  };
  const panels = ints(e.panels);
  const cast = Array.isArray(e.cast) ? e.cast.map(words).filter(Boolean).slice(0, 12) : [];
  const action = words(e.action);
  const needAction = (what: string): string => {
    if (!action) throw toolArgError(`${at} (${kind}): pass action, ${what}.`);
    return action;
  };
  switch (kind) {
    case 'swap_panels':
      if (panels.length !== 2) throw toolArgError(`${at} (swap_panels): pass panels, the two numbers to swap.`);
      return { do: kind, page: need('page'), a: panels[0], b: panels[1] };
    case 'move_panel': {
      const toPage = int(e.to_page);
      return { do: kind, page: need('page'), panel: need('panel'), ...(toPage === undefined ? {} : { toPage }), to: need('to') };
    }
    case 'add_panel': {
      const page = need('page');
      const shot = String(e.shot ?? '') as ShotType;
      return {
        do: kind,
        page,
        after: int(e.after) ?? doc.pages.find((p) => p.n === page)?.panels.length ?? 0,
        action: needAction('what the new panel shows'),
        ...(SHOT_IDS.includes(shot) ? { shot } : {}),
        ...(cast.length ? { cast } : {})
      };
    }
    case 'remove_panel':
      return { do: kind, page: need('page'), panel: need('panel'), lines: e.lines === 'delete' ? 'delete' : 'move' };
    case 'merge_panels':
      if (panels.length < 2) throw toolArgError(`${at} (merge_panels): pass panels, the numbers to merge.`);
      return { do: kind, page: need('page'), panels };
    case 'split_panel':
      return { do: kind, page: need('page'), panel: need('panel'), second: needAction('what the second half shows') };
    case 'split_page':
      return { do: kind, page: need('page'), at: need('panel') };
    case 'join_pages': {
      const pages = ints(e.pages);
      if (pages.length !== 2) throw toolArgError(`${at} (join_pages): pass pages, the two page numbers.`);
      return { do: kind, pages: [pages[0], pages[1]] };
    }
    case 'make_splash':
      return { do: kind, page: need('page'), panel: need('panel'), rest: e.rest === 'merge' ? 'merge' : 'new_page' };
    case 'insert_splash':
      return { do: kind, after: int(e.after) ?? doc.pages.length, action: needAction('what the big picture shows'), ...(cast.length ? { cast } : {}) };
  }
}

/** The planner's options for this person and this book. */
export const structureOptions = (ctx: StudioContext): StructureOptions => ({
  composed: composedLayoutsOn(ctx.caps),
  cells: cellsOn(ctx.session.doc, ctx.caps),
  kids: layoutAudienceOf(ctx.session.doc, ctx.caps),
  ...(ctx.caps?.maxPages ? { maxPages: ctx.caps.maxPages } : {}),
  now: Date.now(),
  newId
});

/** The edits that never meet a drawing, and the ones whose pages (or a page another of them shares) have one. */
export function splitByDrawing(doc: ComicDoc, placed: readonly PlacedEdit[]): { free: PlacedEdit[]; drawn: PlacedEdit[] } {
  const hot = new Set(doc.pages.filter((p) => !!p.render?.asset?.path).map((p) => p.id));
  for (let grew = true; grew; ) {
    grew = false;
    for (const e of placed) {
      const ids = pagesOfEdit(e);
      if (ids.some((id) => hot.has(id)) && ids.some((id) => !hot.has(id))) {
        ids.forEach((id) => hot.add(id));
        grew = true;
      }
    }
  }
  const isDrawn = (e: PlacedEdit) => pagesOfEdit(e).some((id) => hot.has(id));
  return { free: placed.filter((e) => !isDrawn(e)), drawn: placed.filter(isDrawn) };
}

const refusal = (r: StructureRefusal): string => `${r.reason}${r.suggestion ? ` You could offer this instead: ${JSON.stringify(r.suggestion)}.` : ''} Nothing changed.`;

/** Make the edits: free pages now (one commit, one Undo), drawn pages as a proposal with its price. */
export async function runStructureEdits(ctx: StudioContext, turn: DirectorTurn, edits: readonly StructureEdit[]): Promise<string> {
  const read = placeEdits(ctx.session.doc, edits);
  if (read.ok === false) return refusal(read);
  return runPlacedEdits(ctx, turn, read.placed);
}

export async function runPlacedEdits(ctx: StudioContext, turn: DirectorTurn, placed: readonly PlacedEdit[]): Promise<string> {
  const { free, drawn } = splitByDrawing(ctx.session.doc, placed);
  const said: string[] = [];
  if (free.length) {
    const before = ctx.session.doc;
    const plan = planPlaced(before, free, structureOptions(ctx));
    if (plan.ok === false) return refusal(plan);
    // The pages of one change only make sense together, so they are made together or not at all.
    const g = commitGuarded(ctx, turn, plan.ops, `${STRUCTURE_COMMIT_LABEL}: ${plan.note}`, { unitOf: () => 'structure' });
    if (g.allowed.length) {
      turn.cards.push(structureCard(newId('card'), before, plan, 'done'));
      const undo = structureHasUndo({ before, ops: g.allowed, structure: plan.note }, ctx.session.doc) ? 'Undo is on the card.' : 'It has no Undo: to go back, they ask for the change the other way round.';
      // Loaded here: tools.ts loads this file (by way of jobs.ts) before its own exports exist.
      const { repricedPlan } = await import('../tools.js');
      said.push(`${plan.note} Free, nothing drawn. ${undo}`, ...plan.notes, await repricedPlan(ctx, turn, before));
    }
    if (g.note) said.push(g.note);
  }
  if (drawn.length) {
    const doc = ctx.session.doc;
    const plan = planPlaced(doc, drawn, structureOptions(ctx));
    if (plan.ok === false) return [...said, refusal(plan)].join(' ');
    // Only the newest proposal can be approved (settle.ts), so this turn keeps one.
    turn.cards = turn.cards.filter((c) => !(c.type === 'structure_change' && c.state === 'staged'));
    turn.cards.push(structureCard(newId('card'), doc, plan, 'staged'));
    const after = applyOps(doc, plan.ops);
    const action = { type: 'render_pages' as const, pageIds: plan.draw, force: true };
    const usd = plan.draw.length ? estimateSpendAction(after, action, spendActionIsByok(after, action, ctx.keys), await priceBookFor(ctx)).usd : 0;
    const ns = plan.art.map((id) => doc.pages.find((p) => p.id === id)!.n);
    const pages = ns.length === 1 ? `Page ${ns[0]} is` : `Pages ${ns.join(' and ')} are`;
    said.push(
      `${pages} drawn, so nothing changed there yet. The card shows "${plan.ask}" before and after, with ${usd ? `the price to draw it again (${costFormatterFor(ctx).approx(usd)})` : 'the change ready to make'}. Tell them it waits for their Approve on the card. Don't call render_pages for it.`,
      ...plan.notes
    );
  }
  return said.filter(Boolean).join(' ');
}

export function editStructureTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'edit_structure',
    'free',
    'Change how pages are built: swap, move, add, remove, merge or split panels; split or join pages; give one panel the whole page; insert a splash. Free, instant, one Undo, keeps the words. Use this for any such ask. Use revise_pages only when the story itself must change.',
    {
      type: 'object',
      properties: {
        edits: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_STRUCTURE_EDITS,
          description: 'Numbers are the book as it is now, before any of these edits.',
          items: {
            type: 'object',
            properties: {
              do: { type: 'string', enum: [...STRUCTURE_EDIT_KINDS] },
              page: { type: 'integer' },
              panel: { type: 'integer', description: 'split_page: the panel that starts the new page. make_splash: the one that gets the page.' },
              panels: { type: 'array', items: { type: 'integer' }, description: 'swap_panels: the two. merge_panels: neighbours to merge.' },
              pages: { type: 'array', items: { type: 'integer' }, description: 'join_pages: the two pages.' },
              to: { type: 'integer', description: 'move_panel: its new place on the page.' },
              to_page: { type: 'integer', description: 'move_panel: only when it goes to another page.' },
              after: { type: 'integer', description: 'add_panel: the panel it follows (0 = first). insert_splash: the page it follows.' },
              action: { type: 'string', description: 'What the new picture shows (add_panel, insert_splash, or the second half of split_panel).' },
              shot: { type: 'string', enum: [...SHOT_IDS] },
              cast: { type: 'array', items: { type: 'string' }, description: 'Names in the new picture.' },
              lines: { type: 'string', enum: ['move', 'delete'], description: "remove_panel: 'move' keeps its lines in the next panel (default); 'delete' only when they said the words go too." },
              rest: { type: 'string', enum: ['new_page', 'merge'], description: 'make_splash: the other panels go to a new page (default) or merge into the big picture.' }
            },
            required: ['do']
          }
        }
      },
      required: ['edits']
    },
    (args) => {
      const doc = ctx.session.doc;
      const raw = Array.isArray(args.edits) ? args.edits : args.do ? [args] : [];
      if (!raw.length) throw toolArgError(`Pass edits: 1 to ${MAX_STRUCTURE_EDITS} changes.`);
      if (raw.length > MAX_STRUCTURE_EDITS) throw toolArgError(`That is ${raw.length} changes. Pass up to ${MAX_STRUCTURE_EDITS} at a time.`);
      return runStructureEdits(ctx, turn, raw.map((e, i) => readEdit(doc, e, i)));
    }
  );
}

/** A book whose structure can be changed in words. */
export const structurable = (doc: ComicDoc): boolean => !doc.handmade && doc.pages.some((p) => p.panels.length > 0);

export const structureToolGroup: ToolGroup = {
  id: 'structure',
  // Right after the core: how the pages are built is what people ask about most once there are pages.
  priority: 5,
  when: (ctx) => structurable(ctx.session.doc),
  tools: (ctx, turn) => [editStructureTool(ctx, turn)],
  promptRules: () => STRUCTURE_RULE,
  activity: { edit_structure: 'Changing the pages' }
};
