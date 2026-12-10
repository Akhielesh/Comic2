// Director tool group "layout" (pro plan §4.7; docs/features/pro-edit.md § Fix one panel; docs/features/
// page-compositions.md § In chat). One group with one `when`: a turn that names one panel of a drawn page ("fix panel 2
// on page 3"; shared PANEL_FIX_HINT_RE) or talks about page layouts ("lay out page 3 as one big picture", "shuffle page
// 2", "make the pages more cinematic"; shared LAYOUT_HINT_RE). GROUP_HINTS.layout orders by the same two lists. Every
// other turn's toolset and prompt are exactly what they were without it.
//
//   fix_panel {page, panel, instruction?, mode?, safe?}
//                       PAID — one panel drawn again in the same hand and pasted into a copy of the page (a new
//                       version; Undo puts the earlier take back). Through the Director's one spend (tools.ts
//                       directorSpend), so it always waits for Approve (gate 'redraw'): the person sees the quote in
//                       their own money words first. A tap on a quick-fix chip is the direct ask (studio.act).
//   set_page_layout {pages, layout?, feel?}
//                       FREE — undrawn pages laid out in a named catalog layout, or the best one for a feel (a beat).
//   shuffle_layout {page}
//                       FREE — the next best layout for an undrawn page.
//   arrange_book {family?, variety?}
//                       FREE — the book's page family and variety; every page the Director laid out follows.
// Each free tool commits page_composition (and a format op) with origin 'director' through the conflict guard, posts
// one layout_change card (before/after, one Undo) and answers with the layout's name and why. A page drawing now, a drawn
// page or one with hand-cut frames is refused in words; a named layout must suit the book's kind and page shape (a
// webtoon stacks, a strip is one row); kids keep calm layouts (layoutAudienceOf, kidsFamiliesFor, COMPOSE_LIMITS).

import { PANEL_FIX_HINT_RE } from '../../../../shared/comic/panelFix.js';
import { LAYOUT_BEATS, LAYOUT_FAMILY_IDS, LAYOUT_VARIETIES, newId, type ComicDoc, type LayoutFamilyId, type LayoutVariety, type Page } from '../../../../shared/comic/doc.js';
import type { DocOp } from '../../../../shared/comic/ops.js';
import { COMPOSITIONS, drawableFor, type CompositionEntry } from '../../../../shared/comic/composition/catalog.js';
import { candidatesFor, compositionOf, suitsBook } from '../../../../shared/comic/composition/choose.js';
import { cellsOn } from '../../../../shared/comic/composition/cells.js';
import {
  beatOf,
  entryByWords,
  familyAllowed,
  familyChangeOps,
  keptPages,
  layoutChangeCardFor,
  layoutLockOf,
  layoutLockWords,
  pickComposition,
  rechoosePages
} from '../../../../shared/comic/composition/change.js';
import { familyWords, kidsFamiliesFor, LAYOUT_FAMILIES, VARIETY_WORDS } from '../../../../shared/comic/composition/family.js';
import { COMPOSE_LIMITS } from '../../../../shared/comic/limits.js';
import { compositionFit, fitWord } from '../../../../shared/comic/composition/fit.js';
import { isLayoutTurn } from '../../../../shared/comic/composition/hint.js';
import { layoutAudienceOf } from '../../../../shared/comic/composition/audience.js';
import { compositionName, whyLine } from '../../../../shared/comic/composition/why.js';
import { defineTool, toolArgError, type DirectorTool, type ToolGroup } from '../extensions.js';
import { directorSpend, type DirectorTurn } from '../tools.js';
import { commitGuarded } from './lettering.js';
import type { StudioContext } from '../types.js';
import { FIX_PANEL_INSTRUCTION_MAX } from '../actions/panelFix.js';

/** The fix_panel prompt rule (only while the group is offered). */
export const FIX_PANEL_RULE =
  "FIX ONE PANEL: When the person names one panel of a drawn page to fix (hands, a character who doesn't match the sheet, closer, brighter, an expression, anything wrong in it), call fix_panel with that page and panel. mode 'fix' keeps the drawing and changes what they asked; mode 'redraw' draws the same moment again (\"closer shot\", \"try that panel again\"). It waits for their Approve: say the price it quotes and stop. Lettering never changes with it. A change across the whole page stays edit_page.";

const intArg = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) ? n : undefined;
};

const textArg = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, FIX_PANEL_INSTRUCTION_MAX) : '');

/** A doc with at least one drawn page (nothing to fix before that). */
const hasDrawnPage = (doc: ComicDoc): boolean => doc.pages.some((p) => p.render.status === 'ready' && !!p.render.asset?.path);

/** fix_panel: the page and panel by number, then the core spend (gate 'redraw': a Director fix always waits for Approve). */
export function fixPanelTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'fix_panel',
    'paid',
    "Fix ONE panel of a DRAWN page in the same hand (hands, match a character's sheet, closer, brighter, an expression, what's wrong). Lettering stays. Waits for Approve.",
    {
      type: 'object',
      properties: {
        page: { type: 'integer', description: 'The page number.' },
        panel: { type: 'integer', description: 'The panel number on that page.' },
        instruction: { type: 'string', description: "What to fix, concretely (needed for mode 'fix')." },
        mode: { type: 'string', enum: ['fix', 'redraw', 'fit'], description: "'fix' (default) keeps the drawing; 'redraw' draws the same moment again; 'fit' draws it again to fill a frame the person reshaped." },
        safe: { type: 'boolean', description: 'A tamer take.' }
      },
      required: ['page', 'panel']
    },
    (args) => {
      const doc = ctx.session.doc;
      const pageN = intArg(args.page);
      const page = pageN === undefined ? undefined : doc.pages.find((p) => p.n === pageN);
      if (!page) throw toolArgError(doc.pages.length ? `Pass a page number from 1 to ${doc.pages.length}.` : 'This comic has no pages yet.');
      if (page.render.status !== 'ready' || !page.render.asset?.path) throw toolArgError(`Page ${page.n} isn't drawn yet. Draw it first, then fix a panel.`);
      const panelN = intArg(args.panel);
      const panel = panelN === undefined ? undefined : page.panels.find((p) => p.n === panelN);
      if (!panel) throw toolArgError(`Page ${page.n} has panels 1–${page.panels.length}.`);
      const instruction = textArg(args.instruction);
      // 'fit' (LAY-3): "Redraw panel N to fit" a frame reshaped by hand (fix_panel 'extend'); it waits for Approve too.
      const mode = args.mode === 'redraw' ? 'redraw' : args.mode === 'fit' ? 'extend' : 'fix';
      if (mode === 'fix' && !instruction) throw toolArgError(`Say what to fix in panel ${panel.n}, or use mode 'redraw'.`);
      return directorSpend(
        ctx,
        turn,
        { type: 'fix_panel', pageId: page.id, panelId: panel.id, mode, ...(instruction ? { instruction } : {}), ...(args.safe === true ? { safe: true } : {}) },
        'redraw'
      );
    }
  );
}

// ── Page layouts (LAY-1) ─────────────────────────────────────────────────────

/** The layout tools' rule (only while the group is offered on a book with pages). */
export const LAYOUT_RULE =
  "PAGE LAYOUTS: You lay out every page for its moment; never ask the person about layouts. When they ask for one, change it with the free layout tools: set_page_layout (a page or pages in a named layout, or a feel: action, quiet, reveal, talk…), shuffle_layout (another layout for one page), arrange_book (the book's page family: Classic, Editorial, Manga, Cinematic, Action, Quiet, Picture book, Webtoon, Strip; variety steady, varied or bold). Say the layout's name and why in one clause; Undo is on the card. A drawn page keeps its layout until it is redrawn: say so and point to Layout on its tile.";

/** A book whose pages can be laid out here (not a handmade book, and something to lay out). */
const layoutable = (doc: ComicDoc): boolean => !doc.handmade && doc.pages.some((p) => p.panels.length > 0);

const pageByN = (doc: ComicDoc, n: number | undefined): Page | undefined => (n === undefined ? undefined : doc.pages.find((p) => p.n === n));

/** The page numbers a call names: `pages` (a list or one number) or `page`. */
const pageNumbers = (args: Record<string, unknown>): number[] => {
  const raw = Array.isArray(args.pages) ? args.pages : args.pages !== undefined ? [args.pages] : args.page !== undefined ? [args.page] : [];
  return [...new Set(raw.map(intArg).filter((n): n is number => n !== undefined))].slice(0, 40);
};

const listOf = (items: string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** The layouts a page could take, by name, for an error the model can act on. */
const optionsFor = (doc: ComicDoc, page: Page, kids: boolean): string => {
  const seen = new Set<string>();
  const names = candidatesFor(doc, page.panels.length, { kids })
    .map((c) => c.entry)
    .filter((e) => !seen.has(e.id) && seen.add(e.id))
    .slice(0, 8)
    .map((e) => `"${compositionName(e, kids)}"`);
  return names.length ? `Layouts with ${page.panels.length} panels: ${names.join(', ')}.` : `No catalog layout has ${page.panels.length} panels.`;
};

/** "Page 3 is now Big reveal: one big picture, two small reactions, for the reveal". */
const nowLine = (doc: ComicDoc, page: Page, kids: boolean): string => {
  const entry = compositionOf(doc, page);
  if (!entry) return `Page ${page.n} has a new layout`;
  const fit = compositionFit(doc, page, entry, page.composition?.params);
  const tight = fit && fit.worst !== 'roomy' && fit.worst !== 'fits' ? ` (${fitWord(fit.worst).toLowerCase()} for its words)` : '';
  return `Page ${page.n} is now ${whyLine(entry, page.composition?.beat, kids)}${tight}`;
};

/** Commit the change through the conflict guard, post its card, and say what happened. */
function commitLayoutChange(
  ctx: StudioContext,
  turn: DirectorTurn,
  ops: DocOp[],
  label: string,
  pageIds: readonly string[],
  family?: { before?: LayoutFamilyId; after: LayoutFamilyId; variety?: LayoutVariety; beforeVariety?: LayoutVariety }
): { after: ComicDoc; note: string; changed: string[] } {
  const before = ctx.session.doc;
  const g = commitGuarded(ctx, turn, ops, label);
  const committed = new Set(g.allowed.flatMap((op) => (op.op === 'page_composition' ? [op.pageId] : [])));
  const familyCommitted = !!family && g.allowed.some((op) => op.op === 'format');
  const changed = pageIds.filter((id) => committed.has(id));
  const card = layoutChangeCardFor(newId('card'), before, g.after, changed, familyCommitted ? family : undefined);
  if (card) turn.cards.push(card);
  return { after: g.after, note: g.note, changed };
}

/** set_page_layout: pages by number, then a catalog layout by name or id, or a feel (a beat) the chooser fills. */
export function setPageLayoutTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'set_page_layout',
    'free',
    'Lay out UNDRAWN pages: a named layout (one the book offers for that panel count) or a feel the Director fills (action, quiet, reveal, talk…). Instant, with Undo.',
    {
      type: 'object',
      properties: {
        pages: { type: 'array', items: { type: 'integer' }, description: 'Page numbers.' },
        layout: { type: 'string', description: 'A layout name or id, e.g. "Big reveal". Omit to let the feel choose.' },
        feel: { type: 'string', enum: [...LAYOUT_BEATS], description: "The page's moment, when no layout is named." }
      },
      required: ['pages']
    },
    (args) => {
      const doc = ctx.session.doc;
      const kids = layoutAudienceOf(doc, ctx.caps);
      const ns = pageNumbers(args);
      if (!ns.length) throw toolArgError(doc.pages.length ? `Pass page numbers from 1 to ${doc.pages.length}.` : 'This comic has no pages yet.');
      const pages = ns.map((n) => pageByN(doc, n));
      const missing = ns.filter((_, i) => !pages[i]);
      if (missing.length) throw toolArgError(`There is no page ${listOf(missing.map(String))}. Pages go from 1 to ${doc.pages.length}.`);
      const refused: string[] = [];
      const open = (pages as Page[]).filter((p) => {
        const lock = layoutLockOf(p);
        if (lock) refused.push(layoutLockWords(lock, p.n));
        return !lock;
      });
      if (!open.length) return refused.join(' ');
      const named = typeof args.layout === 'string' && args.layout.trim() ? args.layout : undefined;
      const feel = beatOf(args.feel);
      if (!named && !feel) throw toolArgError('Name a layout, or pass a feel (action, quiet, reveal, talk…).');
      const ops: DocOp[] = [];
      if (named) {
        const entry = entryByWords(named, COMPOSITIONS);
        if (!entry || !drawableFor(entry, cellsOn(doc, ctx.caps))) throw toolArgError(`"${named}" isn't a layout I can draw. ${optionsFor(doc, open[0], kids)}`);
        // The same pool the chooser and the Layout sheet use: the book's kind and page shape, and calm families for kids.
        if (!suitsBook(doc, entry)) throw toolArgError(`"${compositionName(entry, kids)}" isn't a layout for this ${doc.format.kind === 'webtoon' ? 'webtoon' : doc.format.kind === 'strip' ? 'strip' : 'page shape'}. ${optionsFor(doc, open[0], kids)}`);
        const calmFamilies = kidsFamiliesFor(doc.format.kind);
        if (kids && (entry.energy > COMPOSE_LIMITS.kidsEnergy || !entry.families.some((f) => calmFamilies.includes(f)))) throw toolArgError(`This book keeps calm layouts. ${optionsFor(doc, open[0], kids)}`);
        for (const page of open) {
          if (entry.panels !== page.panels.length) {
            refused.push(`${compositionName(entry, kids)} has ${entry.panels} panel${entry.panels === 1 ? '' : 's'}; page ${page.n} has ${page.panels.length}. ${optionsFor(doc, page, kids)}`);
            continue;
          }
          const op = pickComposition(doc, page, entry, page.composition?.id === entry.id ? page.composition.params : undefined, cellsOn(doc, ctx.caps));
          if (op) ops.push(feel && op.op === 'page_composition' && op.composition ? { ...op, composition: { ...op.composition, beat: feel } } : op);
        }
      } else {
        for (const c of rechoosePages(doc, open.map((p) => p.id), { kids, beat: feel, cells: cellsOn(doc, ctx.caps) })) ops.push({ op: 'page_composition', pageId: c.pageId, composition: c.composition });
      }
      if (!ops.length) return [refused.join(' '), named ? '' : `Those pages already have the best layout for ${feel}.`].filter(Boolean).join(' ').trim();
      const { after, note, changed } = commitLayoutChange(ctx, turn, ops, 'Page layout', open.map((p) => p.id));
      const lines = changed.map((id) => nowLine(after, after.pages.find((p) => p.id === id)!, kids));
      const said = lines.length ? `${lines.join('. ')}. Free; Undo is on the card.` : '';
      return [said, refused.join(' '), note].filter(Boolean).join(' ').trim();
    }
  );
}

/** shuffle_layout: the next best layout for one undrawn page. */
export function shuffleLayoutTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'shuffle_layout',
    'free',
    'Another layout for ONE undrawn page (the next best for its moment). Instant, with Undo.',
    { type: 'object', properties: { page: { type: 'integer', description: 'The page number.' } }, required: ['page'] },
    (args) => {
      const doc = ctx.session.doc;
      const kids = layoutAudienceOf(doc, ctx.caps);
      const page = pageByN(doc, intArg(args.page));
      if (!page) throw toolArgError(doc.pages.length ? `Pass a page number from 1 to ${doc.pages.length}.` : 'This comic has no pages yet.');
      const lock = layoutLockOf(page);
      if (lock) return layoutLockWords(lock, page.n);
      const choice = rechoosePages(doc, [page.id], { kids, shuffle: true, cells: cellsOn(doc, ctx.caps) })[0];
      if (!choice) return `Page ${page.n} has only one layout for ${page.panels.length} panel${page.panels.length === 1 ? '' : 's'} in this book. Add or merge a panel, or ask for another page family.`;
      const { after, note, changed } = commitLayoutChange(ctx, turn, [{ op: 'page_composition', pageId: page.id, composition: choice.composition }], 'Shuffle layout', [page.id]);
      const now = changed.length ? `${nowLine(after, after.pages.find((p) => p.id === page.id)!, kids)}. Free; Undo is on the card.` : '';
      return [now, note].filter(Boolean).join(' ').trim();
    }
  );
}

/** arrange_book: the book's family and variety; the Director's pages follow. */
export function arrangeBookTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'arrange_book',
    'free',
    "Set the book's page family and variety; every undrawn page the Director laid out is laid out again in it (pages the person chose or laid out by hand, drawn pages and pages drawing now keep theirs). Instant, with Undo.",
    {
      type: 'object',
      properties: {
        family: { type: 'string', enum: [...LAYOUT_FAMILY_IDS], description: 'The page family.' },
        variety: { type: 'string', enum: [...LAYOUT_VARIETIES], description: 'steady (one family), varied (with Classic) or bold (any family that fits).' }
      }
    },
    (args) => {
      const doc = ctx.session.doc;
      const kids = layoutAudienceOf(doc, ctx.caps);
      const family = (LAYOUT_FAMILY_IDS as readonly string[]).includes(String(args.family)) ? (args.family as LayoutFamilyId) : undefined;
      const variety = (LAYOUT_VARIETIES as readonly string[]).includes(String(args.variety)) ? (args.variety as LayoutVariety) : undefined;
      if (!family && !variety) throw toolArgError(`Pass a family (${LAYOUT_FAMILY_IDS.join(', ')}) or a variety (${LAYOUT_VARIETIES.join(', ')}).`);
      const nextFamily = family ?? doc.format.layoutFamily ?? 'classic';
      const nextVariety = variety ?? doc.format.layoutVariety ?? 'varied';
      // Kids pick among calm families; a change of variety alone keeps the book's own family (the chooser keeps kids'
      // pages calm whatever it is).
      if (family && !familyAllowed(family, kids, doc.format.kind))
        return `This book keeps calm pages: pick ${listOf(kidsFamiliesFor(doc.format.kind).map((f) => LAYOUT_FAMILIES[f].name))}.`;
      const kidsVariety = kids && nextVariety === 'bold' ? 'varied' : nextVariety;
      const { ops, choices } = familyChangeOps(doc, nextFamily, kidsVariety, kids, cellsOn(doc, ctx.caps));
      const familyCard = {
        ...(doc.format.layoutFamily ? { before: doc.format.layoutFamily } : {}),
        after: nextFamily,
        variety: kidsVariety,
        ...(doc.format.layoutVariety ? { beforeVariety: doc.format.layoutVariety } : {})
      };
      const { after, note, changed } = commitLayoutChange(ctx, turn, ops, 'Page family', choices.map((c) => c.pageId), familyCard);
      const words = familyWords(after.format) ?? LAYOUT_FAMILIES[nextFamily].name;
      const kept = keptPages(after);
      const keeps = [
        kept.drawn ? `${kept.drawn} drawn page${kept.drawn === 1 ? '' : 's'}` : '',
        kept.chosen ? `${kept.chosen} page${kept.chosen === 1 ? '' : 's'} the person chose` : '',
        kept.frames ? `${kept.frames} page${kept.frames === 1 ? '' : 's'} with hand-placed frames` : '',
        kept.drawing ? `${kept.drawing} page${kept.drawing === 1 ? '' : 's'} drawing now` : ''
      ].filter(Boolean);
      const relaid = changed.length ? `${changed.length} page${changed.length === 1 ? '' : 's'} laid out again` : 'no page needed a new layout';
      const bold = kids && nextVariety === 'bold' ? ' (kept varied, so the pages stay calm)' : '';
      return [`Pages are now ${words}${bold}: ${relaid}${keeps.length ? `; ${listOf(keeps)} keep their layouts` : ''}. ${LAYOUT_FAMILIES[nextFamily].blurb} Free; Undo is on the card.`, note]
        .filter(Boolean)
        .join(' ')
        .trim();
    }
  );
}

/** A turn that names one panel of a drawn page. */
const panelFixTurn = (doc: ComicDoc, text: string): boolean => hasDrawnPage(doc) && PANEL_FIX_HINT_RE.test(text);
/** A turn about page layouts on a book that has some. */
const layoutTurn = (doc: ComicDoc, text: string): boolean => layoutable(doc) && isLayoutTurn(text);

/** The book's family and each page's layout by name (the summary line while the group is offered). */
export const layoutSummaryLines = (doc: ComicDoc): string[] => {
  if (!layoutable(doc)) return [];
  const pages = [...doc.pages].sort((a, b) => a.n - b.n).slice(0, 24);
  const named = pages.flatMap((p) => {
    const e: CompositionEntry | undefined = compositionOf(doc, p);
    return e ? [`p${p.n} ${e.name}${p.composition?.by === 'person' ? ' (theirs)' : ''}`] : [];
  });
  const fam = familyWords(doc.format);
  const head = fam ? `Page family: ${fam} (${VARIETY_WORDS[doc.format.layoutVariety ?? 'varied'].blurb.toLowerCase()})` : 'Page family: none yet (rows as written)';
  return [named.length ? `${head}. Layouts: ${named.join(', ')}` : head];
};

/**
 * Which half of the group a turn gets. "fix panel 2 on page 3" gets fix_panel alone and "shuffle page 2" the three layout
 * tools, so neither ask spends the other's seats under MAX_TOOLS_PER_TURN (a fix-panel turn trims nothing it did not
 * trim before LAY-1). A turn that names neither (the group seated some other way) gets every half the book can use.
 */
const groupHalves = (doc: ComicDoc, text: string): { fix: boolean; layout: boolean } => {
  const fix = panelFixTurn(doc, text);
  const layout = layoutTurn(doc, text);
  return fix || layout ? { fix, layout } : { fix: hasDrawnPage(doc), layout: layoutable(doc) };
};
/** The halves offered on the context's current turn, so the prompt rules name only tools the turn carries. */
const offeredHalves = new WeakMap<StudioContext, { fix: boolean; layout: boolean }>();

export const layoutToolGroup: ToolGroup = {
  id: 'layout',
  priority: 40,
  when: (ctx, turn) => panelFixTurn(ctx.session.doc, turn.userText || '') || layoutTurn(ctx.session.doc, turn.userText || ''),
  tools: (ctx, turn) => {
    const halves = groupHalves(ctx.session.doc, turn.userText || '');
    offeredHalves.set(ctx, halves);
    return [
      ...(halves.fix ? [fixPanelTool(ctx, turn)] : []),
      ...(halves.layout ? [setPageLayoutTool(ctx, turn), shuffleLayoutTool(ctx, turn), arrangeBookTool(ctx, turn)] : [])
    ];
  },
  promptRules: (doc, ctx) => {
    const halves = (ctx ? offeredHalves.get(ctx) : undefined) ?? { fix: hasDrawnPage(doc), layout: layoutable(doc) };
    return [halves.fix ? FIX_PANEL_RULE : '', halves.layout ? LAYOUT_RULE : ''].filter(Boolean).join('\n') || undefined;
  },
  summaryLines: (doc, turn) => (groupHalves(doc, turn?.userText || '').layout ? layoutSummaryLines(doc) : []),
  activity: { fix_panel: 'Fixing a panel', set_page_layout: 'Laying out the page', shuffle_layout: 'Trying another layout', arrange_book: 'Arranging the pages' }
};
