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
//   set_page_layout {pages, layout?, feel?, panels?}
//                       FREE — pages laid out in a named catalog layout, or the best one for a feel (a beat). When the
//                       words ask for one big picture or a number of pictures, neighbouring panels merge to fit it, with
//                       every word kept. A drawn page waits on a card with its price (structure.ts).
//   try_variations {page, n?}
//                       FREE — two to four versions of one page's layout on a card; a tap picks one.
//   shuffle_layout {page}
//                       FREE — the next best layout for a page.
//   arrange_book {family?, variety?}
//                       FREE — the book's page family and variety; every page the Director laid out follows.
//   set_page_design {original? | design?, paper?, words?, type?, frames?, folio?, head?, layouts?}
//                       FREE (LAY-5) — the page design: a Studio Original's ("laid out like Hat Shop", the same page_design
//                       op as the Page design sheet's "From the Library" row) or a Studio design, with tweaks; `layouts`
//                       also gives the book the Original's page family. Offered with composed pages on, on a book that
//                       can wear a design, on a turn about the page design or naming an Original (DESIGN_HINT_RE,
//                       kitTitleIn). Owner-only through the existing auth: the Director acts only in the owner's own
//                       studio session. A held title answers "isn't out yet" with the closest published one; a book that
//                       isn't ours answers in one sentence with the closest Studio design, never repeating its name.
// Each free tool commits page_composition (and a format op) with origin 'director' through the conflict guard, posts
// one layout_change card (before/after, one Undo) and answers with the layout's name and why. A page drawing now, a drawn
// page or one with hand-cut frames is refused in words; a named layout must suit the book's kind and page shape (a
// webtoon stacks, a strip is one row); kids keep calm layouts (layoutAudienceOf, kidsFamiliesFor, COMPOSE_LIMITS).

import { PANEL_FIX_HINT_RE } from '../../../../shared/comic/panelFix.js';
import {
  DESIGN_FOLIOS,
  DESIGN_FRAMES,
  DESIGN_HEADS,
  DESIGN_TYPES,
  DESIGN_WORDS,
  LAYOUT_BEATS,
  LAYOUT_FAMILY_IDS,
  LAYOUT_VARIETIES,
  newId,
  PAGE_DESIGN_IDS,
  PAPER_IDS,
  type ComicDoc,
  type LayoutFamilyId,
  type LayoutVariety,
  type Page,
  type PageDesignId
} from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../../shared/comic/ops.js';
import { designable, designEntry, KIDS_DESIGN_IDS, wordsCanMove } from '../../../../shared/comic/composition/designs.js';
import { currentDesignId, designChangeOf, designPhrase, designPickOps, folioSwitchOps, type DesignPickTweaks } from '../../../../shared/comic/composition/designPick.js';
import { isLibraryDesign, ORIGINAL_DESIGNS } from '../../../../shared/comic/composition/originalDesigns.js';
import { HELD_TITLES, kitTitleIn } from '../../../../shared/comic/originalStyles.js';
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
import { composedLayoutsOn, composedPagesOn, familyWords, kidsFamiliesFor, LAYOUT_FAMILIES, VARIETY_WORDS } from '../../../../shared/comic/composition/family.js';
import { COMPOSE_LIMITS } from '../../../../shared/comic/limits.js';
import { compositionFit, fitWord } from '../../../../shared/comic/composition/fit.js';
import { isDesignTurn, isLayoutTurn } from '../../../../shared/comic/composition/hint.js';
import { layoutAudienceOf } from '../../../../shared/comic/composition/audience.js';
import { compositionName, whyLine } from '../../../../shared/comic/composition/why.js';
import type { PlacedEdit } from '../../../../shared/comic/structure/edit.js';
import { fitEdits, layoutFor, layoutTakes, picturesAsked } from '../../../../shared/comic/structure/layouts.js';
import { plainView } from '../../../../shared/comic/structure/views.js';
import { defineTool, toolArgError, type DirectorTool, type ToolGroup } from '../extensions.js';
import { directorSpend, type DirectorTurn } from '../tools.js';
import { commitGuarded } from './lettering.js';
import { runPlacedEdits, structureOptions } from './structure.js';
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
/** The layout rule (only while the group is offered), naming only the tools the turn carries. `shuffle`: a turn about
 *  layouts; `family`: arrange_book too (page layouts on). */
export const layoutRule = (o: { shuffle: boolean; family: boolean }): string =>
  [
    "PAGE LAYOUTS: You lay out every page for its moment; never ask the person about layouts. When they ask for one, change it: set_page_layout (a named layout, one big picture or a number of pictures, or a feel: action, quiet, reveal, talk…; fewer pictures merges panels and keeps the words); try_variations (two to four versions of one page to pick from, when they ask to see some or don't like a page and say nothing more)",
    o.shuffle ? '; shuffle_layout (another layout for one page)' : '',
    o.family ? "; arrange_book (the book's page family: Classic, Editorial, Manga, Cinematic, Action, Quiet, Picture book, Webtoon, Strip; variety steady, varied or bold)" : '',
    ". Say the layout's name and why in one clause; Undo is on the card. A drawn page's new layout waits on a card with its price: say so, and don't call render_pages for it."
  ].join('');

/** A book whose pages can be laid out here (not a handmade book, and something to lay out). */
const layoutable = (doc: ComicDoc): boolean => !doc.handmade && doc.pages.some((p) => p.panels.length > 0);

/**
 * arrange_book's answer with page layouts off, and set_page_design's with composed pages off. The group never offers them then; this is the
 * second lock, because the tools commit through the conflict guard, which does not ask the sanitizer, and a family set
 * that way would leave a book whose Change button the person's own sanitizer refuses. (One page's layout needs no family:
 * with page layouts off it is the page's own rows and sizes, structure/edit.ts.)
 */
export const LAYOUTS_OFF = "Page layouts and page designs aren't on for this account yet, so the pages stay as they are.";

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

/** How many panels a page must gain for a layout, as something the model can do next. */
const needsMore = (page: Page, want: number): string =>
  `Page ${page.n} has ${page.panels.length} ${page.panels.length === 1 ? 'picture' : 'pictures'} and that needs ${want}. Add ${want - page.panels.length} first with edit_structure add_panel, each showing a moment that is already in the story, then lay it out.`;

/** Drawn pages one ask may put on a card (each is drawn again once it is approved). */
const DRAWN_PAGES_PER_ASK = 6;

/** set_page_layout: pages by number, then a catalog layout by name or id, or a feel (a beat) the chooser fills. */
export function setPageLayoutTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'set_page_layout',
    'free',
    'Lay out pages: a named layout, a number of pictures ("one big picture", "three panels"), or a feel the Director fills (action, quiet, reveal, talk…). Free, instant, with Undo; a drawn page waits on a card for their OK.',
    {
      type: 'object',
      properties: {
        pages: { type: 'array', items: { type: 'integer' }, description: 'Page numbers.' },
        layout: { type: 'string', description: 'A layout name or id, e.g. "Big reveal", or a number of pictures ("one big picture"), also when you pass a feel. Omit to let the feel choose.' },
        feel: { type: 'string', enum: [...LAYOUT_BEATS], description: "The page's moment, when no layout is named." },
        panels: { type: 'string', enum: ['keep', 'fit'], description: "'fit' merges neighbouring panels, words kept, when the layout has fewer pictures (the default when they asked for a number, but not with only a feel). 'keep' never changes the panels." }
      },
      required: ['pages']
    },
    (args) => {
      const doc = ctx.session.doc;
      const kids = layoutAudienceOf(doc, ctx.caps);
      const cells = cellsOn(doc, ctx.caps);
      const ns = pageNumbers(args);
      if (!ns.length) throw toolArgError(doc.pages.length ? `Pass page numbers from 1 to ${doc.pages.length}.` : 'This comic has no pages yet.');
      const pages = ns.map((n) => pageByN(doc, n));
      const missing = ns.filter((_, i) => !pages[i]);
      if (missing.length) throw toolArgError(`There is no page ${listOf(missing.map(String))}. Pages go from 1 to ${doc.pages.length}.`);
      const refused: string[] = [];
      const open = (pages as Page[]).filter((p) => {
        // A drawn page can still get another layout: it waits on a card for their OK (structure.ts).
        const lock = layoutLockOf(p);
        if (lock && lock !== 'drawn') refused.push(layoutLockWords(lock, p.n));
        return !lock || (lock === 'drawn' && p.panels.length > 0);
      });
      if (!open.length) return refused.join(' ');
      const drawn = open.filter((p) => !!p.render.asset?.path);
      if (drawn.length > DRAWN_PAGES_PER_ASK) throw toolArgError(`${drawn.length} of those pages are drawn. Pass up to ${DRAWN_PAGES_PER_ASK} drawn pages at a time.`);
      const named = typeof args.layout === 'string' && args.layout.trim() ? args.layout : undefined;
      const feel = beatOf(args.feel);
      // "One big picture", "three panels": a number of pictures, in the call or in the person's own words. A call with only
      // a feel keeps the panels: the number they said may be about another page. 'fit' says it is about this one.
      const asked = picturesAsked(named) ?? (feel && !named && args.panels !== 'fit' ? undefined : picturesAsked(turn.userText));
      const entry = named ? entryByWords(named, COMPOSITIONS) : undefined;
      if (!named && !feel && asked === undefined) throw toolArgError('Name a layout, or pass a feel (action, quiet, reveal, talk…).');
      if (named && !entry && picturesAsked(named) === undefined) throw toolArgError(`"${named}" isn't a layout I can draw. ${optionsFor(doc, open[0], kids)}`);
      if (entry) {
        if (!drawableFor(entry, cells)) throw toolArgError(`"${named}" isn't a layout I can draw. ${optionsFor(doc, open[0], kids)}`);
        // The same pool the chooser and the Layout sheet use: the book's kind and page shape, and calm families for kids.
        if (!suitsBook(doc, entry)) throw toolArgError(`"${compositionName(entry, kids)}" isn't a layout for this ${doc.format.kind === 'webtoon' ? 'webtoon' : doc.format.kind === 'strip' ? 'strip' : 'page shape'}. ${optionsFor(doc, open[0], kids)}`);
        const calmFamilies = kidsFamiliesFor(doc.format.kind);
        if (kids && (entry.energy > COMPOSE_LIMITS.kidsEnergy || !entry.families.some((f) => calmFamilies.includes(f)))) throw toolArgError(`This book keeps calm layouts. ${optionsFor(doc, open[0], kids)}`);
      }
      const want = entry?.panels ?? asked;
      const fits = args.panels === 'fit' || (args.panels !== 'keep' && asked !== undefined && asked === want);
      const opts = structureOptions(ctx);
      const ops: DocOp[] = [];
      const placed: PlacedEdit[] = [];
      const composed = composedLayoutsOn(ctx.caps);
      for (const page of open) {
        const plain = composed && !page.render.asset?.path;
        if (want !== undefined && want !== page.panels.length) {
          if (!fits) {
            refused.push(`${entry ? compositionName(entry, kids) : 'That'} has ${want} panel${want === 1 ? '' : 's'}; page ${page.n} has ${page.panels.length}. ${want < page.panels.length ? "Pass panels 'fit' to merge down to it, words kept. " : ''}${optionsFor(doc, page, kids)}`);
            continue;
          }
          const fit = fitEdits(doc, page, want, opts);
          if (!fit) {
            refused.push(want > page.panels.length ? needsMore(page, want) : `Page ${page.n} has too many words to fit in ${want} pictures. Cut a line or two, or split the page.`);
            continue;
          }
          placed.push(...fit);
          // One picture is one layout already; its panel may be on a page of its own now.
          if (want > 1 && entry) placed.push({ do: 'set_layout', pageId: page.id, layout: entry.id, ...(feel ? { beat: feel } : {}), by: 'person' });
          continue;
        }
        if (entry) {
          if (!plain) {
            placed.push({ do: 'set_layout', pageId: page.id, layout: entry.id, ...(feel ? { beat: feel } : {}), by: 'person' });
            continue;
          }
          const op = pickComposition(doc, page, entry, page.composition?.id === entry.id ? page.composition.params : undefined, cells);
          if (op) ops.push(feel && op.op === 'page_composition' && op.composition ? { ...op, composition: { ...op.composition, beat: feel } } : op);
          continue;
        }
        if (!feel) {
          // The count it has already is the count they asked for.
          refused.push(page.panels.length === 1 ? `Page ${page.n} is already one big picture.` : `Page ${page.n} already has ${page.panels.length} pictures.`);
          continue;
        }
        if (plain) for (const c of rechoosePages(doc, [page.id], { kids, beat: feel, cells })) ops.push({ op: 'page_composition', pageId: c.pageId, composition: c.composition });
        else {
          const edit = layoutFor(doc, page, { ...opts, beat: feel });
          if (edit) placed.push(edit);
        }
      }
      if (!ops.length && !placed.length) return [refused.join(' '), named || !feel ? '' : `Those pages already have the best layout for ${feel}.`].filter(Boolean).join(' ').trim();
      const said: string[] = [];
      if (ops.length) {
        const { after, note, changed } = commitLayoutChange(ctx, turn, ops, 'Page layout', open.map((p) => p.id));
        const lines = changed.map((id) => nowLine(after, after.pages.find((p) => p.id === id)!, kids));
        said.push(lines.length ? `${lines.join('. ')}. Free; Undo is on the card.` : '', note);
      }
      if (!placed.length) return [...said, refused.join(' ')].filter(Boolean).join(' ').trim();
      return runPlacedEdits(ctx, turn, placed).then((out) => [...said, out, refused.join(' ')].filter(Boolean).join(' ').trim());
    }
  );
}

/** try_variations: a few free ways to lay one page out, on a card. */
export function tryVariationsTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'try_variations',
    'free',
    'Show 2 to 4 versions of ONE page\'s layout side by side to pick from ("show me three versions of page 1", "I don\'t like this page"). Free; nothing is drawn.',
    {
      type: 'object',
      properties: { page: { type: 'integer', description: 'The page number.' }, n: { type: 'integer', description: '2 to 4 (default 3).' } },
      required: ['page']
    },
    (args) => {
      const doc = ctx.session.doc;
      const page = pageByN(doc, intArg(args.page)) ?? (doc.pages.length === 1 ? doc.pages[0] : undefined);
      if (!page) throw toolArgError(doc.pages.length ? `Pass a page number from 1 to ${doc.pages.length}.` : 'This comic has no pages yet.');
      const lock = layoutLockOf(page);
      if (lock && lock !== 'drawn') return layoutLockWords(lock, page.n);
      const takes = layoutTakes(doc, page, Math.min(4, Math.max(2, intArg(args.n) ?? 3)), structureOptions(ctx));
      if (!takes.length) return `Page ${page.n} has only one layout for ${page.panels.length} panel${page.panels.length === 1 ? '' : 's'} in this book. Adding or merging a panel opens up more.`;
      // Asked twice in a turn, the newer card replaces the older one for the same page.
      turn.cards = turn.cards.filter((c) => !(c.type === 'variations' && c.pageId === page.id));
      turn.cards.push({ type: 'variations', id: newId('card'), pageId: page.id, n: page.n, before: plainView(doc, page, { asDrawn: true }), takes });
      const names = listOf(takes.map((t) => t.name));
      return `${takes.length === 1 ? 'One other version' : `${takes.length} versions`} of page ${page.n} ${takes.length === 1 ? 'is' : 'are'} on a card to pick from: ${names}. Nothing changed yet. Say in one sentence which one you would pick and why. A tap picks one${page.render.asset?.path ? ', with the price to draw the page again beside it' : ', free'}.`;
    }
  );
}

/** shuffle_layout: the next best layout for one page. */
export function shuffleLayoutTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'shuffle_layout',
    'free',
    'Another layout for ONE page (the next best for its moment). Free, instant, with Undo; a drawn page waits on a card for their OK.',
    { type: 'object', properties: { page: { type: 'integer', description: 'The page number.' } }, required: ['page'] },
    (args) => {
      const doc = ctx.session.doc;
      const kids = layoutAudienceOf(doc, ctx.caps);
      const page = pageByN(doc, intArg(args.page));
      if (!page) throw toolArgError(doc.pages.length ? `Pass a page number from 1 to ${doc.pages.length}.` : 'This comic has no pages yet.');
      const lock = layoutLockOf(page);
      if (lock && lock !== 'drawn') return layoutLockWords(lock, page.n);
      const only = `Page ${page.n} has only one layout for ${page.panels.length} panel${page.panels.length === 1 ? '' : 's'} in this book. Add or merge a panel${composedLayoutsOn(ctx.caps) ? ', or ask for another page family' : ''}.`;
      if (lock === 'drawn' || !composedLayoutsOn(ctx.caps)) {
        const [take] = layoutTakes(doc, page, 1, structureOptions(ctx));
        return take ? runPlacedEdits(ctx, turn, take.edits) : only;
      }
      const choice = rechoosePages(doc, [page.id], { kids, shuffle: true, cells: cellsOn(doc, ctx.caps) })[0];
      if (!choice) return only;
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
      if (!composedLayoutsOn(ctx.caps)) return LAYOUTS_OFF;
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

// ── Page designs (LAY-5) ─────────────────────────────────────────────────────

/** The set_page_design rule (only while the design half is offered). */
export const PAGE_DESIGN_RULE =
  "PAGE DESIGN: The paper, margins, where the words sit, the type and the page numbers are the page design. When the person asks for the pages to look like, or be laid out like, a Studio Original (\"laid out like Hat Shop\", \"make the pages look like The Fox Who Borrowed Tomorrow\") or for a page design by name, call set_page_design: original (the title as they said it) or design (an id), plus any tweaks; layouts:true when they also want its page layouts. Free; say it in one line, Undo is on the card. An Original's drawing style is use_image {original} (\"like Harbor\" alone, or its style or look); the page design never changes the drawings. A book that is not one of ours: still call set_page_design with original as said; it answers with the closest Studio design. Never repeat that book's name.";

type TweakKey = keyof DesignPickTweaks;
const TWEAK_ENUMS: ReadonlyArray<readonly [TweakKey, readonly string[]]> = [
  ['paper', PAPER_IDS],
  ['words', DESIGN_WORDS],
  ['type', DESIGN_TYPES],
  ['frames', DESIGN_FRAMES],
  ['folio', DESIGN_FOLIOS],
  ['head', DESIGN_HEADS]
];

/** The tweaks a call names (catalog ids only; words stay in balloons when they are drawn into the art). */
const tweaksOf = (args: Record<string, unknown>, doc: ComicDoc): DesignPickTweaks => {
  const out: Record<string, unknown> = {};
  for (const [key, ids] of TWEAK_ENUMS) if (typeof args[key] === 'string' && ids.includes(args[key] as string)) out[key] = args[key];
  if (typeof args.grain === 'boolean') out.grain = args.grain;
  if (!wordsCanMove(doc)) delete out.words;
  return out as DesignPickTweaks;
};

/** The Original a call names: its key, or its title (short forms read as "like <words>"); held books apart. */
const originalOf = (raw: string): ReturnType<typeof kitTitleIn> => {
  const key = raw.trim().toLowerCase().replace(/\s+/g, '-');
  if (isLibraryDesign(key)) return { key };
  return kitTitleIn(raw) ?? kitTitleIn(`like ${raw}`);
};

/** The Studio design nearest a book that is not ours, from words about it (never its name). */
const closestStudioDesign = (words: string, kids: boolean): PageDesignId => {
  const pick: PageDesignId = /\b(?:manga|anime|sh[oō]nen|sh[oō]jo|right[- ]to[- ]left)\b/i.test(words)
    ? 'manga_margin'
    : /\b(?:picture ?books?|story ?books?|bedtime|fairy ?tales?|kids?)\b/i.test(words)
      ? 'picturebook'
      : /\b(?:newspaper|magazine|editorial|journal)\b/i.test(words)
        ? 'editorial'
        : /\b(?:poster|graphic|bold)\b/i.test(words)
          ? 'poster'
          : /\b(?:novels?|prose|illustrated)\b/i.test(words)
            ? 'story_under'
            : kids
              ? 'picturebook'
              : 'studio';
  return kids && !KIDS_DESIGN_IDS.includes(pick) ? 'picturebook' : pick;
};

/** set_page_design: an Original's or a Studio design, with tweaks and (for an Original) its layouts. */
export function setPageDesignTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'set_page_design',
    'free',
    "Set the PAGE DESIGN (paper, margins, where the words sit, type, page numbers): a Studio Original's by title (\"laid out like Hat Shop\") or a Studio design by id, with optional tweaks; layouts:true also lays the pages out like the Original. Never changes the drawings. Instant, with Undo.",
    {
      type: 'object',
      properties: {
        original: { type: 'string', description: 'A Studio Original by its title as the person said it (or its key).' },
        design: { type: 'string', enum: [...PAGE_DESIGN_IDS], description: 'A page design by id, when no Original is named.' },
        paper: { type: 'string', enum: [...PAPER_IDS] },
        words: { type: 'string', enum: [...DESIGN_WORDS], description: 'Where the words sit.' },
        type: { type: 'string', enum: [...DESIGN_TYPES] },
        frames: { type: 'string', enum: [...DESIGN_FRAMES] },
        folio: { type: 'string', enum: [...DESIGN_FOLIOS], description: 'Page numbers.' },
        head: { type: 'string', enum: [...DESIGN_HEADS], description: 'The running head.' },
        layouts: { type: 'boolean', description: "Also lay the pages out like the Original (its page family)." }
      }
    },
    (args) => {
      if (!composedPagesOn(ctx.caps)) return LAYOUTS_OFF;
      const doc = ctx.session.doc;
      if (!designable(doc))
        return doc.handmade ? 'This book is drawn by hand, page by page, so its pages keep their own design.' : 'A webtoon scrolls as one long strip, so it has no page design.';
      const kids = layoutAudienceOf(doc, ctx.caps);
      const said = typeof args.original === 'string' ? args.original.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
      let id: PageDesignId | undefined;
      if (said) {
        const hit = originalOf(said);
        if (hit?.held) {
          const closest = HELD_TITLES[hit.key].closest;
          return `That Studio Original isn't out yet. The closest is the page design of ${ORIGINAL_DESIGNS[closest].title}: say if you'd like it.`;
        }
        if (!hit || !isLibraryDesign(hit.key)) {
          const near = closestStudioDesign(`${said} ${turn.userText || ''}`, kids);
          return `That book isn't one of ours, so the closest I can offer is the Studio design ${designEntry(near).label}: say if you'd like it.`;
        }
        id = hit.key;
      } else if ((PAGE_DESIGN_IDS as readonly string[]).includes(String(args.design))) id = args.design as PageDesignId;
      const tweaks = tweaksOf(args, doc);
      const target = id ?? currentDesignId(doc);
      if (!id && !Object.keys(tweaks).length) throw toolArgError(`Name an Original (original) or a design (${PAGE_DESIGN_IDS.join(', ')}), or a tweak.`);
      // Page numbers named beside a design: the book's own switch follows (none in a comic that never had it), and "none"
      // is that switch alone, so the design keeps the place for when they come back on.
      const numbers = folioSwitchOps(doc, tweaks.folio);
      const numbersSaid = numbers.length ? `Page numbers are ${tweaks.folio === 'none' ? 'off' : 'on'}.` : '';
      if (doc.book?.pageNumbers !== undefined && tweaks.folio === 'none') delete tweaks.folio;
      if (!id && !Object.keys(tweaks).length) {
        if (!numbers.length) return 'The page numbers are off already.';
        const n = commitGuarded(ctx, turn, numbers, 'Page numbers');
        return [n.allowed.length ? `${numbersSaid} Free, with Undo.` : '', n.note].filter(Boolean).join(' ') || 'Nothing changed.';
      }
      if (target === 'classic' && Object.keys(tweaks).length) throw toolArgError('Classic is the page as drawn: pick a design first, then tweak it.');
      let ops = designPickOps(doc, target, tweaks);
      // "Use its layouts too": the Original's page family (calm families only for young voices), same batch, one Undo.
      const o = isLibraryDesign(target) ? ORIGINAL_DESIGNS[target] : undefined;
      const variety = o && kids && o.variety === 'bold' ? 'varied' : o?.variety;
      const familyOk = !!o && familyAllowed(o.family, kids, doc.format.kind);
      const sameFamily = !!o && doc.format.layoutFamily === o.family && (doc.format.layoutVariety ?? 'varied') === variety;
      let pageIds: string[] = [];
      let familyCard: Parameters<typeof layoutChangeCardFor>[4];
      if (args.layouts === true && o && variety && familyOk && !sameFamily) {
        const fam = familyChangeOps(applyOps(doc, ops), o.family, variety, kids, cellsOn(doc, ctx.caps));
        ops = [...ops, ...fam.ops];
        pageIds = fam.choices.map((c) => c.pageId);
        familyCard = {
          ...(doc.format.layoutFamily ? { before: doc.format.layoutFamily } : {}),
          after: o.family,
          variety,
          ...(doc.format.layoutVariety ? { beforeVariety: doc.format.layoutVariety } : {})
        };
      }
      if (!ops.length && !numbers.length) return `The pages already wear ${designPhrase(target)}.`;
      const before = doc;
      // The design and the lettering its Type brings stand or fall together (one Undo).
      const g = commitGuarded(ctx, turn, [...ops, ...numbers], 'Page design', { unitOf: (op) => (op.op === 'page_design' || op.op === 'letter_style' ? 'design' : undefined) });
      const designDone = g.allowed.some((op) => op.op === 'page_design');
      const familyDone = !!familyCard && g.allowed.some((op) => op.op === 'format');
      const committed = new Set(g.allowed.flatMap((op) => (op.op === 'page_composition' ? [op.pageId] : [])));
      const card = layoutChangeCardFor(newId('card'), before, g.after, pageIds.filter((p) => committed.has(p)), familyDone ? familyCard : undefined, designDone ? designChangeOf(before, g.after) : undefined);
      if (card) turn.cards.push(card);
      const numbersDone = g.allowed.some((op) => op.op === 'book') ? numbersSaid : '';
      if (!designDone && !familyDone) return [numbersDone, g.note].filter(Boolean).join(' ') || 'Nothing changed.';
      const now = target === 'classic' ? 'The pages are back to Classic, the page as drawn' : `The pages now wear ${designPhrase(target)}: ${designEntry(target).summary.replace(/\.$/, '')}`;
      const layouts = familyDone && o ? `, laid out ${LAYOUT_FAMILIES[o.family].name}` : '';
      const offer =
        o && !familyDone && familyOk && !sameFamily && args.layouts !== true ? ` Its pages are laid out ${LAYOUT_FAMILIES[o.family].name}: say "use its layouts too" for those.` : '';
      const noLayouts = o && args.layouts === true && !familyOk ? ` Its ${LAYOUT_FAMILIES[o.family].name} layouts aren't for this book, so the pages keep theirs.` : '';
      return [`${now}${layouts}. Free; Undo is on the card.${numbersDone ? ` ${numbersDone}` : ''}${offer}${noLayouts}`, g.note].filter(Boolean).join(' ').trim();
    }
  );
}

/** A turn that names one panel of a drawn page. */
const panelFixTurn = (doc: ComicDoc, text: string): boolean => hasDrawnPage(doc) && PANEL_FIX_HINT_RE.test(text);
/** A turn about page layouts on a book that has some. */
const layoutTurn = (ctx: StudioContext, text: string): boolean => layoutable(ctx.session.doc) && isLayoutTurn(text);
/** A turn about the page design (or naming a Studio Original) on a book that can wear one, with composed pages on. */
const designTurn = (ctx: StudioContext, text: string): boolean =>
  composedPagesOn(ctx.caps) && designable(ctx.session.doc) && (isDesignTurn(text) || !!kitTitleIn(text));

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
 * Which parts of the group a turn gets. Every book with pages keeps set_page_layout and try_variations, whatever the
 * words are ("I hate this page" names no layout). The rest follow the words, so no ask spends another's seats under
 * MAX_TOOLS_PER_TURN: shuffle_layout and arrange_book on a turn about layouts, fix_panel on one that names a drawn panel,
 * set_page_design on one about the design. Loaded with more_tools: every part this book can use.
 */
type Halves = { base: boolean; fix: boolean; layout: boolean; family: boolean; design: boolean };
const groupHalves = (ctx: StudioContext, turn: Pick<DirectorTurn, 'userText' | 'loadedGroups'>): Halves => {
  const doc = ctx.session.doc;
  const text = turn.userText || '';
  const loaded = !!turn.loadedGroups?.includes('layout');
  const base = layoutable(doc);
  const layout = base && (loaded || layoutTurn(ctx, text));
  return {
    base,
    fix: panelFixTurn(doc, text) || (loaded && hasDrawnPage(doc)),
    layout,
    family: layout && composedLayoutsOn(ctx.caps),
    design: designTurn(ctx, text) || (loaded && composedPagesOn(ctx.caps) && designable(doc))
  };
};
/** The halves offered on the context's current turn, so the prompt rules name only tools the turn carries. */
const offeredHalves = new WeakMap<StudioContext, Halves>();
/** The same halves by turn, for the summary lines (they see the doc and the turn, not the caps): the design line rides
 *  only on a turn that was offered set_page_design (composed pages on). */
const turnHalves = new WeakMap<DirectorTurn, Halves>();

/** The page design the pages wear (the summary line while the design half is offered). */
const designSummaryLine = (doc: ComicDoc): string => {
  const id = currentDesignId(doc);
  return `Page design: ${designEntry(id).label}${id === 'classic' ? ' (the page as drawn)' : ''}`;
};

export const layoutToolGroup: ToolGroup = {
  id: 'layout',
  // With the structure tools, right after the core: a page people don't like is the ask after "swap these".
  priority: 7,
  when: (ctx, turn) => layoutable(ctx.session.doc) || panelFixTurn(ctx.session.doc, turn.userText || '') || designTurn(ctx, turn.userText || ''),
  tools: (ctx, turn) => {
    const halves = groupHalves(ctx, turn);
    offeredHalves.set(ctx, halves);
    turnHalves.set(turn, halves);
    return [
      ...(halves.fix ? [fixPanelTool(ctx, turn)] : []),
      ...(halves.base ? [setPageLayoutTool(ctx, turn), tryVariationsTool(ctx, turn)] : []),
      ...(halves.layout ? [shuffleLayoutTool(ctx, turn)] : []),
      ...(halves.family ? [arrangeBookTool(ctx, turn)] : []),
      ...(halves.design ? [setPageDesignTool(ctx, turn)] : [])
    ];
  },
  promptRules: (doc, ctx) => {
    const halves = ctx ? offeredHalves.get(ctx) : undefined;
    if (!halves) return undefined;
    return [halves.fix ? FIX_PANEL_RULE : '', halves.base ? layoutRule({ shuffle: halves.layout, family: halves.family }) : '', halves.design ? PAGE_DESIGN_RULE : ''].filter(Boolean).join('\n') || undefined;
  },
  // The lines follow the halves tools() offered this turn (the toolset asks for the tools first): the family and each
  // page's layout by name only on a turn about layouts, the design line only with set_page_design. A turn the group was
  // never asked about (a lone summary, which sees no caps) names neither.
  summaryLines: (doc, turn) => {
    const offered = turn ? turnHalves.get(turn) : undefined;
    if (!offered) return [];
    return [...(offered.family ? layoutSummaryLines(doc) : []), ...(offered.design ? [designSummaryLine(doc)] : [])];
  },
  activity: {
    fix_panel: 'Fixing a panel',
    set_page_layout: 'Laying out the page',
    try_variations: 'Laying out versions',
    shuffle_layout: 'Trying another layout',
    arrange_book: 'Arranging the pages',
    set_page_design: 'Setting the page design'
  }
};
