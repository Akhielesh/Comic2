// Director tool group "layout" (pro plan §4.7; docs/features/pro-edit.md § Fix one panel). One group with one `when`
// regex: it is offered only on a turn that names one panel of a drawn page ("fix panel 2 on page 3", "the hands in the
// last panel"; shared PANEL_FIX_HINT_RE, which GROUP_HINTS.layout orders by too). Every other turn's toolset and prompt
// are exactly what they were without it.
//
//   fix_panel {page, panel, instruction?, mode?, safe?}
//                       PAID — one panel drawn again in the same hand and pasted into a copy of the page (a new
//                       version; Undo puts the earlier take back). Through the Director's one spend (tools.ts
//                       directorSpend), so it always waits for Approve (gate 'redraw'): the person sees the quote in
//                       their own money words first. A tap on a quick-fix chip is the direct ask (studio.act).
//
// Later layout tools (check, fix, split, arrange, panelize) join this group; its `when` stays the one regex.

import { PANEL_FIX_HINT_RE } from '../../../../shared/comic/panelFix.js';
import type { ComicDoc } from '../../../../shared/comic/doc.js';
import { defineTool, toolArgError, type DirectorTool, type ToolGroup } from '../extensions.js';
import { directorSpend, type DirectorTurn } from '../tools.js';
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
        mode: { type: 'string', enum: ['fix', 'redraw'], description: "'fix' (default) keeps the drawing; 'redraw' draws the same moment again." },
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
      const mode = args.mode === 'redraw' ? 'redraw' : 'fix';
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

export const layoutToolGroup: ToolGroup = {
  id: 'layout',
  priority: 40,
  when: (ctx, turn) => hasDrawnPage(ctx.session.doc) && PANEL_FIX_HINT_RE.test(turn.userText || ''),
  tools: (ctx, turn) => [fixPanelTool(ctx, turn)],
  promptRules: () => FIX_PANEL_RULE,
  activity: { fix_panel: 'Fixing a panel' }
};
