// Director tool group "look" (dr-eye; docs/features/comic-studio-v4.md § The Director's eye). The Director looks at
// drawn pages only when asked: the group is offered on a turn whose words are about how a named page or the cover looks
// (or how the page the person has open looks; shared/comic/lookGate.ts). It never looks on its own and never on a timer.
//
//   look_at_pages {pages?, cover?}
//                 Up to LOOK_LIMIT drawn pages (or the cover) per turn as 768 px previews. The pictures join the
//                 Director's next call (turn.lookImages, sent by director.ts right after the round's tool results), so
//                 they ride the Director's own billed call and its balance check. The answer carries what the studio
//                 already knows about each page: its page check notes, who wears and holds what there (the continuity
//                 ledger), and its phone proof. The person asked directly, so it starts at once; the reply ends with
//                 one line saying what the look cost (lookCostLine), in their own money words.
//   set_continuity {page, who, field, value}
//                 FREE — what someone wears, carries or is marked with from that page on (the ledger the next drawings
//                 follow), with a receipt and its Undo.
//   fix_panel     PAID — the layout group's tool (quoted, waits for Approve), when that group isn't offering it.
//
// Free fixes come first (the rule says which): words with set_line / edit_panel_text, balloons with arrange_balloons
// (lettering group), a misfit drawing with fit_render (timeline group), the ledger with set_continuity. Paid fixes
// (fix_panel, edit_page) are quoted and wait for the Approve or the plan.

import type { MessagePart } from '../../ai/providers/types.js';
import type { ComicDoc, Page, RenderState } from '../../../../shared/comic/doc.js';
import { canServeToOwner } from '../../../../shared/comic/safety.js';
import { isLookTurn, namedPages, namesCover } from '../../../../shared/comic/lookGate.js';
import { savedReviewNotes } from '../../../../shared/comic/reviewNotes.js';
import { castNameOf, resolveContinuity } from '../../../../shared/comic/continuity.js';
import { pageProof } from '../../../../shared/comic/deviceProof.js';
import { CORRECTION_FIELDS, correctionOp, type CorrectionField } from '../../../../shared/comic/pageCorrection.js';
import { formatUsd, imageTokensFor, PLATFORM_MARKUP } from '../../../../shared/comic/models.js';
import { defineTool, toolArgError, type DirectorTool, type ToolGroup } from '../extensions.js';
import { costFormatter, type CostView } from '../costText.js';
import { estimateTextCostUsd, resolveTextRoute, roleModelChain } from '../textModels.js';
import { spendIsByok } from '../jobs.js';
import type { DirectorTurn } from '../tools.js';
import type { StudioContext } from '../types.js';
import { commitGuarded } from './lettering.js';
import { fixPanelTool } from './layout.js';
import { PANEL_FIX_HINT_RE } from '../../../../shared/comic/panelFix.js';
import { logger } from '../../lib/logger.js';

/** At most this many drawn pages (the cover counts as one) are looked at in one turn. */
export const LOOK_LIMIT = 2;
/** The preview edge the pictures are sent at (the same as the turn's attachments). */
export const LOOK_EDGE = 768;
/** The look's pictures stay in the turn's later calls: it is priced as this many calls. */
export const LOOK_CALLS = 2;

export const LOOK_RULE =
  "LOOK: look_at_pages shows you a drawn page (at most 2 a turn) because the person asked how it looks. Look only at what they named (or the page they have open); never look again on your own. Say what you see in plain words, then fix: free first (set_line / edit_panel_text for words, arrange_balloons for balloons, fit_render for a drawing that doesn't fit its frame, set_continuity for what someone wears or carries), each with its receipt. A fix that redraws (fix_panel for one panel, edit_page for the page) is quoted and waits for their Approve: say its price and stop. Never claim you saw something the picture doesn't show.";

// ── What a look costs ────────────────────────────────────────────────────────

/** The Director's model for this person (their own key routes it), for the look's price. */
const directorModel = (ctx: StudioContext): string => {
  try {
    return resolveTextRoute('director', ctx.keys)?.model || roleModelChain('director')[0] || '';
  } catch {
    return roleModelChain('director')[0] || '';
  }
};

/**
 * What looking at `count` pages costs, charged (the platform markup unless it is their own key): each picture's input
 * tokens at the Director model's input price, for LOOK_CALLS calls. Unknown prices fall back to the flash model's.
 */
export const estimateLookUsd = (count: number, opts: { model: string; byok: boolean; aspect?: number }): number => {
  if (!(count > 0)) return 0;
  const aspect = opts.aspect && opts.aspect > 0 ? opts.aspect : 2 / 3;
  const w = aspect >= 1 ? LOOK_EDGE : Math.round(LOOK_EDGE * aspect);
  const h = aspect >= 1 ? Math.round(LOOK_EDGE / aspect) : LOOK_EDGE;
  const tokens = imageTokensFor(opts.model, w, h) * LOOK_CALLS * count;
  const provider = estimateTextCostUsd(opts.model, tokens, 0) ?? estimateTextCostUsd('google/gemini-3.8-flash', tokens, 0) ?? 0;
  return provider * (opts.byok ? 1 : PLATFORM_MARKUP);
};

/** The look's price in the person's own money words: a share of the usage when governed (never $ or ¢), else "<1¢". */
export const lookCostWords = (usd: number, view: CostView): string => {
  if (view.governed) {
    const words = costFormatter(view)(usd);
    return words === 'free' ? 'a tiny share of your usage' : words;
  }
  return usd < 0.01 ? '<1¢' : formatUsd(usd);
};

/** "Looking at page 3 cost <1¢." / "Looking at pages 2 and 4 used <0.1% of your usage." */
export const lookCostLine = (labels: readonly string[], usd: number, view: CostView): string => {
  if (!labels.length) return '';
  const what = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
  const pagesOnly = labels.every((l) => /^page \d+$/.test(l));
  const subject = pagesOnly && labels.length > 1 ? `pages ${labels.map((l) => l.replace('page ', '')).join(' and ')}` : what;
  const words = lookCostWords(usd, view);
  return view.governed ? `Looking at ${subject} used ${words}.` : `Looking at ${subject} cost ${words}.`;
};

// ── The tool ─────────────────────────────────────────────────────────────────

/** What this turn looked at (labels for the cost line) and what it cost. */
export interface TurnLook {
  labels: string[];
  usd: number;
}
const looks = new WeakMap<DirectorTurn, TurnLook>();
/** The turn's look, read by director.ts for the reply's cost line. */
export const turnLookOf = (turn: DirectorTurn): TurnLook | undefined => looks.get(turn);

/** Drawn art the owner may be shown (never a held-back or blocked drawing). */
const seeable = (render: RenderState | undefined): boolean =>
  !!render?.asset?.path && (render.status === 'ready' || render.status === 'stale') && !render.withheld && canServeToOwner(render.asset);

const intArg = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) ? n : undefined;
};

/** What the studio already knows about a page, as short lines for the Director. */
export const pageFacts = (doc: ComicDoc, page: Page): string[] => {
  const out: string[] = [];
  const notes = savedReviewNotes(doc, page).filter((n) => !n.dismissed);
  if (notes.length) out.push(`page check: ${notes.slice(0, 6).map((n) => n.text).join('; ')}`);
  const state = resolveContinuity(doc, page);
  if (state) {
    const who = Object.entries(state.cast)
      .filter(([id]) => page.panels.some((p) => p.castIds.includes(id)))
      .slice(0, 6)
      .map(([id, s]) => {
        const bits = [s.outfit ? `wears ${s.outfit}` : '', s.holding?.length ? `holds ${s.holding.join(', ')}` : '', s.marks?.length ? `marked ${s.marks.join(', ')}` : ''].filter(Boolean);
        return bits.length ? `${castNameOf(doc, id)} ${bits.join(', ')}` : '';
      })
      .filter(Boolean);
    if (who.length) out.push(`continuity: ${who.join('; ')}`);
  }
  const proof = pageProof(doc, page).map((n) => n.text.replace(/^Page \d+:\s*/, ''));
  if (proof.length) out.push(`phone proof: ${proof.slice(0, 4).join(' ')}`);
  return out;
};

export function lookAtPagesTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'look_at_pages',
    'text',
    `See drawn pages (or the cover) the person asked about, at most ${LOOK_LIMIT} a turn. Costs a little; the studio states it.`,
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        pages: { type: 'array', items: { type: 'integer' }, description: 'Page numbers to look at.' },
        cover: { type: 'boolean', description: 'Look at the cover.' }
      }
    },
    async (args) => {
      const doc = ctx.session.doc;
      const so = looks.get(turn) ?? { labels: [], usd: 0 };
      const left = LOOK_LIMIT - so.labels.length;
      if (left <= 0) return `Refused: you already looked at ${LOOK_LIMIT} this turn (${so.labels.join(', ')}). Answer from what you saw.`;
      const asked = (Array.isArray(args.pages) ? args.pages : args.pages !== undefined ? [args.pages] : []).map(intArg).filter((n): n is number => n !== undefined);
      const wanted: ({ kind: 'page'; page: Page } | { kind: 'cover' })[] = [];
      const skipped: string[] = [];
      for (const n of [...new Set(asked)]) {
        const page = doc.pages.find((p) => p.n === n);
        if (!page) skipped.push(`page ${n} doesn't exist`);
        else if (!seeable(page.render)) skipped.push(`page ${n} isn't drawn${page.render.withheld ? ' (held back)' : ''}`);
        else if (!so.labels.includes(`page ${n}`)) wanted.push({ kind: 'page', page });
      }
      if (args.cover === true) {
        if (seeable(doc.cover.render)) {
          if (!so.labels.includes('the cover')) wanted.push({ kind: 'cover' });
        } else skipped.push("the cover isn't drawn");
      }
      if (!wanted.length) {
        if (!asked.length && args.cover !== true) throw toolArgError('Name the drawn pages to look at (pages: [3]) or cover: true.');
        return `Nothing to look at: ${skipped.join('; ')}.`;
      }
      const taken = wanted.slice(0, left);
      const over = wanted.slice(left);
      const parts: MessagePart[] = [];
      const facts: string[] = [];
      const seen: string[] = [];
      for (const w of taken) {
        const render = w.kind === 'page' ? w.page.render : doc.cover.render;
        const label = w.kind === 'page' ? `page ${w.page.n}` : 'the cover';
        try {
          const url = await ctx.assets.previewDataUrl(render.asset!.path, LOOK_EDGE);
          parts.push({ type: 'text', text: `${label[0].toUpperCase()}${label.slice(1)} as drawn (${LOOK_EDGE} px preview):` });
          parts.push({ type: 'image_url', image_url: { url } });
          seen.push(label);
          if (w.kind === 'page') {
            const lines = pageFacts(doc, w.page);
            facts.push(`PAGE ${w.page.n}${render.status === 'stale' ? ' (drawn, out of date with its script)' : ''}: ${lines.length ? lines.join(' | ') : 'no stored notes'}`);
          } else facts.push('COVER: no stored notes');
        } catch (err) {
          skipped.push(`${label} could not be loaded`);
          logger.warn('comic_look_load_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
        }
      }
      if (!seen.length) return `Nothing to look at: ${skipped.join('; ')}.`;
      const byok = spendIsByok(ctx.keys);
      const usd = estimateLookUsd(seen.length, { model: directorModel(ctx), byok });
      looks.set(turn, { labels: [...so.labels, ...seen], usd: so.usd + usd });
      turn.lookImages = [...(turn.lookImages ?? []), ...parts];
      logger.info('comic_director_look', { projectId: ctx.projectId, count: seen.length });
      return [
        `Looking at ${seen.join(' and ')}: the picture${seen.length === 1 ? '' : 's'} follow${seen.length === 1 ? 's' : ''} this result.`,
        ...facts,
        skipped.length ? `Not looked at: ${skipped.join('; ')}.` : '',
        over.length ? `Over the limit of ${LOOK_LIMIT} a turn: ${over.map((o) => (o.kind === 'page' ? `page ${o.page.n}` : 'the cover')).join(', ')}.` : '',
        'The studio adds what this look cost to your reply; do not state a price for it yourself.'
      ]
        .filter(Boolean)
        .join('\n');
    }
  );
}

const FIELD_NAMES = Object.keys(CORRECTION_FIELDS) as CorrectionField[];

/** set_continuity: what someone wears, carries or is marked with from a page on (free; the ledger the drawings follow). */
export function setContinuityTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'set_continuity',
    'free',
    'From a page on: what someone WEARS (outfit), CARRIES (holding, one per line) or is MARKED with (marks). The next drawings follow it. Instant, with Undo.',
    {
      type: 'object',
      additionalProperties: false,
      required: ['page', 'who', 'field'],
      properties: {
        page: { type: 'integer' },
        who: { type: 'string', description: 'The character, by name or id.' },
        field: { type: 'string', enum: FIELD_NAMES },
        value: { type: 'string', description: 'The new state; empty clears what this page set.' }
      }
    },
    (args) => {
      const doc = ctx.session.doc;
      const n = intArg(args.page);
      const page = n === undefined ? undefined : doc.pages.find((p) => p.n === n);
      if (!page) throw toolArgError(doc.pages.length ? `Pass a page number from 1 to ${doc.pages.length}.` : 'This comic has no pages yet.');
      const who = typeof args.who === 'string' ? args.who.trim().toLowerCase() : '';
      const person = doc.cast.find((c) => c.id === args.who || (c.name || '').trim().toLowerCase() === who);
      if (!person) throw toolArgError(`No one called "${String(args.who ?? '')}" in the cast.`);
      const field = FIELD_NAMES.find((f) => f === args.field);
      if (!field) throw toolArgError(`field is one of ${FIELD_NAMES.join(', ')}.`);
      const value = typeof args.value === 'string' ? args.value.slice(0, 400) : '';
      const made = correctionOp(page, { kind: 'cast', id: person.id, field }, value.trim() ? value : null);
      if (made.error || !made.op) throw toolArgError(made.error || 'Nothing to change.');
      const g = commitGuarded(ctx, turn, [made.op], `Continuity, page ${page.n}`);
      if (!g.allowed.length) return g.note || 'Nothing changed.';
      const what = CORRECTION_FIELDS[field].toLowerCase();
      return [`${castNameOf(doc, person.id)}'s ${what} from page ${page.n} on: ${value.trim() || 'cleared'}. Free; Undo is on the receipt. Drawn pages keep their art until redrawn.`, g.note].filter(Boolean).join(' ');
    }
  );
}

/** A turn the Director may look on (a drawn page or cover exists, and the words ask how it looks). */
const lookTurn = (ctx: StudioContext, turn: DirectorTurn): boolean => {
  const doc = ctx.session.doc;
  const drawn = doc.pages.some((p) => seeable(p.render)) || seeable(doc.cover?.render);
  return drawn && isLookTurn(turn.userText || '', { focusPage: !!turn.focus?.pageId });
};

export const lookToolGroup: ToolGroup = {
  id: 'look',
  priority: 12,
  when: (ctx, turn) => lookTurn(ctx, turn),
  tools: (ctx, turn) => [
    lookAtPagesTool(ctx, turn),
    setContinuityTool(ctx, turn),
    // The layout group offers fix_panel itself on a turn that names one panel; otherwise the look brings it.
    ...(PANEL_FIX_HINT_RE.test(turn.userText || '') ? [] : [fixPanelTool(ctx, turn)])
  ],
  promptRules: () => LOOK_RULE,
  summaryLines: (doc, turn) => {
    const named = namedPages(turn?.userText || '').filter((n) => doc.pages.some((p) => p.n === n && seeable(p.render)));
    const cover = namesCover(turn?.userText || '') && seeable(doc.cover?.render);
    const open = turn?.focus?.pageId ? doc.pages.find((p) => p.id === turn.focus!.pageId) : undefined;
    const bits = [...named.map((n) => `page ${n}`), ...(cover ? ['the cover'] : []), ...(open && !named.includes(open.n) && seeable(open.render) ? [`page ${open.n} (open)`] : [])];
    return bits.length ? [`Asked to look at: ${bits.join(', ')} (look_at_pages; at most ${LOOK_LIMIT})`] : [];
  },
  activity: {
    look_at_pages: 'Looking at the page',
    fix_panel: 'Fixing a panel',
    set_continuity: 'Updating who wears and carries what'
  }
};
