// reshape_book (docs/features/comic-studio-v4.md § Reshape the book): the whole comic in another format, or another
// length. The format is free and applies at once with Undo: the panels keep their words and their order and only move
// between pages. A new length asks the writer for the new pages alone. A drawn page is never touched by either.
import { isPageStale, isTargetStale, newId, type AspectRatio, type ComicDoc, type ComicKind } from '../../../../shared/comic/doc.js';
import { youngCreatorOf } from '../../../../shared/comic/capabilities.js';
import { youngAsk } from '../../../../shared/comic/draftLength.js';
import { reflowBook, reflowOps, type ReshapeTo } from '../../../../shared/comic/reshape.js';
import { RESHAPE_HINT_RE } from '../../../../shared/comic/reshapeHint.js';
import { STORY_SHAPES } from '../../../../shared/comic/storyShape.js';
import { costFormatterFor } from '../costText.js';
import { defineTool, toolArgError, type DirectorTool, type ToolGroup } from '../extensions.js';
import { ASPECT_RATIOS, COMIC_KINDS, planPages } from '../jobs.js';
import { planFlagOn } from '../planFlags.js';
import { STRUCTURE_COMMIT_LABEL, structureHasUndo } from '../receipts.js';
import { JUST_WRITTEN, askedToReplace, guardPaidText, planReviewOf, planned, priceOf, repricedPlan, type DirectorTurn } from '../tools.js';
import type { StudioContext } from '../types.js';

const MAX_PAGES = 40;
const pagesText = (n: number) => `${n} page${n === 1 ? '' : 's'}`;
const list = (ns: number[]) => (ns.length === 1 ? `page ${ns[0]}` : ns.length <= 4 ? `pages ${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]}` : `${ns.length} pages`);
const KIND_WORDS: Record<ComicKind, string> = { comic: 'a comic', manga: 'a manga', webtoon: 'a webtoon', strip: 'a strip', storybook: 'a storybook' };

const oneOf = <T extends string>(v: unknown, all: readonly T[], what: string): T | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  if (!(all as readonly unknown[]).includes(v)) throw toolArgError(`${what} is one of ${all.join(', ')}.`);
  return v as T;
};

function reshapeBookTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  const lengthOn = planFlagOn('length', ctx.caps?.admin === true);
  return defineTool(
    'reshape_book',
    'free',
    `Change the whole comic: its format (free, Undo; panels keep their words and order and are regrouped)${lengthOn ? ', or its length when it already has pages (TEXT: the writer writes only the new pages)' : ''}. Drawn pages are never changed.`,
    {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: COMIC_KINDS },
        aspect: { type: 'string', enum: ASPECT_RATIOS, description: 'Page shape; leave out for the usual one.' },
        readingDirection: { type: 'string', enum: ['ltr', 'rtl'] },
        ...(lengthOn
          ? {
              pages: { type: 'integer', minimum: 1, description: 'The new total number of pages.' },
              length: { type: 'string', enum: ['longer', 'shorter'], description: 'When the user gave no number.' },
              after: { type: 'integer', minimum: 0, description: 'New pages go after this page; leave out to go on from the last one.' },
              what: { type: 'string', description: 'What the user wants in the new pages.' }
            }
          : {}),
        confirm: { type: 'boolean', description: 'The user agreed that drawn pages will need redrawing.' }
      },
      additionalProperties: false
    },
    async (args) => {
      const doc = ctx.session.doc;
      if (doc.handmade) throw toolArgError("A handmade book keeps the child's own pages: arrange it from its storyboard instead.");
      const to: ReshapeTo = {};
      const kind = oneOf<ComicKind>(args.kind, COMIC_KINDS, 'kind');
      const aspect = oneOf<AspectRatio>(args.aspect, ASPECT_RATIOS, 'aspect');
      const readingDirection = oneOf(args.readingDirection, ['ltr', 'rtl'] as const, 'readingDirection');
      if (kind) to.kind = kind;
      if (aspect) to.aspect = aspect;
      if (readingDirection) to.readingDirection = readingDirection;
      const wantsLength = lengthOn && (args.pages !== undefined || args.length !== undefined);
      if (!Object.keys(to).length && !wantsLength) throw toolArgError(`Pass a format (kind, aspect or readingDirection)${lengthOn ? ' or a length (pages, or longer / shorter)' : ''}.`);
      if (doc.pages.some((p) => p.render.status === 'queued' || p.render.status === 'rendering')) throw toolArgError('Pages are being drawn right now. Reshape the comic when they are done.');

      const said: string[] = [];
      if (Object.keys(to).length) {
        const reply = reformat(ctx, doc, to, args.confirm === true, wantsLength);
        if (reply.waiting) return reply.text;
        said.push(reply.text);
      }
      // A new length quotes its own card; another format can also change how many pages there are.
      if (wantsLength) said.push(await relength(ctx, turn, args));
      else said.push(await repricedPlan(ctx, turn, doc));
      return said.filter(Boolean).join(' ');
    }
  );
}

function reformat(ctx: StudioContext, doc: ComicDoc, to: ReshapeTo, confirmed: boolean, lengthNext: boolean): { text: string; waiting?: true } {
  const most = Math.max(doc.pages.length, Math.min(MAX_PAGES, ctx.caps?.maxPages ?? MAX_PAGES));
  const flow = reflowBook(doc, { ...to, caps: ctx.caps }, () => newId('pg'), most);
  if (!flow) return { text: `Already ${KIND_WORDS[doc.format.kind]} at ${doc.format.pageAspect}, read ${doc.format.readingDirection === 'rtl' ? 'right to left' : 'left to right'}: nothing to change.` };
  if (flow.pages.length > most) return { text: `As ${KIND_WORDS[to.kind ?? doc.format.kind]} this would come to ${pagesText(flow.pages.length)} and comics here go up to ${most}, so nothing was changed.` };
  // What a redraw would cost is said before drawn pictures go out of date (director.md §3.8.4). They are kept either way.
  const next: ComicDoc = { ...doc, format: { ...doc.format, ...flow.format }, pages: flow.pages };
  const stale = flow.pages.filter((p) => p.render.status === 'ready' && !!doc.pages.find((d) => d.id === p.id && !isPageStale(doc, d)) && isPageStale(next, p));
  const cover = doc.cover.render.status === 'ready' && !isTargetStale(doc, { kind: 'cover' }) && isTargetStale(next, { kind: 'cover' });
  const cost = costFormatterFor(ctx);
  const redraw = () => cost.approx((stale.length ? priceOf(ctx, 'page', stale.length) : 0) + (cover ? priceOf(ctx, 'cover') : 0));
  const staleWords = [stale.length ? list(stale.map((p) => p.n)) : '', cover ? 'the cover' : ''].filter(Boolean).join(' and ');
  if (staleWords && !confirmed)
    return { waiting: true, text: `Not changed yet. ${capital(staleWords)} would keep the picture but no longer match the format (redrawing ${redraw()}). Tell the user and ask; call again with confirm:true to go ahead.` };
  const { forward, inverse } = reflowOps(doc, flow);
  const label = to.kind && to.kind !== doc.format.kind ? `Made ${KIND_WORDS[to.kind]}` : 'New format';
  // One row on the reply's receipt with one Undo: the format and its pages only make sense together.
  ctx.session.commit(forward, { origin: 'director', label: `${STRUCTURE_COMMIT_LABEL}: ${label}`, undo: { forward, inverse } });
  const now = ctx.session.doc;
  if (now.format.kind === doc.format.kind && now.format.pageAspect === doc.format.pageAspect && now.format.readingDirection === doc.format.readingDirection)
    return { text: 'Nothing was changed: the pages of this comic could not be regrouped safely.' };
  // A new length in the same request writes or takes out pages after this, and then the old pages can't come back alone.
  const undo = structureHasUndo({ before: doc, ops: forward, structure: label }, now) ? (lengthNext ? 'with Undo until the length changes' : 'with Undo') : 'it has no Undo: they can ask for the old format again';
  const parts = [`Done: ${KIND_WORDS[now.format.kind]} at ${now.format.pageAspect}, read ${now.format.readingDirection === 'rtl' ? 'right to left' : 'left to right'} ($0, ${undo}).`];
  const { from, to: became } = flow.regrouped;
  if (from) parts.push(`${from === became ? `The panels of ${pagesText(from)} were regrouped` : `The panels of ${pagesText(from)} are ${pagesText(became)} now`}${now.format.kind === 'webtoon' ? ', stacked for scrolling' : ''}; every panel kept its words and its place in the story.`);
  if (flow.format.storyShape) parts.push(`The next plan is paced as: ${STORY_SHAPES[flow.format.storyShape].label}.`);
  if (staleWords) parts.push(`${capital(staleWords)} kept the picture and ${stale.length + (cover ? 1 : 0) === 1 ? 'is' : 'are'} out of date (redraw ${redraw()}, only when the user asks).`);
  return { text: parts.join(' ') };
}

async function relength(ctx: StudioContext, turn: DirectorTurn, args: Record<string, unknown>): Promise<string> {
  const doc = ctx.session.doc;
  const count = doc.pages.length;
  const young = youngCreatorOf(ctx.caps);
  const most = Math.min(MAX_PAGES, ctx.caps?.maxPages ?? MAX_PAGES);
  const asked = args.pages === undefined ? undefined : Math.round(Number(args.pages));
  if (asked !== undefined && !(asked >= 1)) throw toolArgError('pages is a whole number of pages.');
  const step = Math.max(args.length === 'shorter' ? 1 : 2, Math.round((count || doc.format.pageCount) * 0.3));
  const base = count || doc.format.pageCount;
  const wanted = Math.max(1, asked ?? (args.length === 'shorter' ? base - step : base + step));
  const pages = Math.min(most, youngAsk(wanted, young));
  const capped = pages < wanted ? `Comics here go up to ${pages} pages, so I set ${pages}. ` : '';
  if (!count) {
    ctx.session.commit([{ op: 'format', patch: { pageCount: pages, ...(asked !== undefined ? { pageCountBy: 'person' as const } : {}) } }], { origin: 'director', label: 'Length' });
    return `${capped}The comic is set to ${pagesText(pages)} ($0). Nothing is planned yet: plan_pages writes it.`;
  }
  if (pages === count) return `${capped}The comic already has ${pagesText(count)}: nothing to change.`;
  if (turn.wrotePlan && pages < count) return JUST_WRITTEN;
  guardPaidText(ctx, turn);
  const what = typeof args.what === 'string' ? args.what.trim().slice(0, 2000) : '';
  const after = args.after === undefined ? undefined : Math.min(count, Math.max(0, Math.round(Number(args.after) || 0)));
  const outcome = await planPages(ctx, { ...(what ? { instructions: what } : {}), resize: { pages, ...(after !== undefined ? { after } : {}) } }, { collectCard: (c) => turn.cards.push(c), origin: 'director', ...planReviewOf(turn) });
  if (outcome.status === 'done') planned(turn, outcome);
  // A shorter comic that writes every page again waits on its one button, like any other rewrite.
  else askedToReplace(turn, outcome);
  return `${capped}${outcome.message}`;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const reshapeToolGroup: ToolGroup = {
  id: 'reshape',
  priority: 12,
  when: (ctx, turn) => RESHAPE_HINT_RE.test(turn.userText || '') && !ctx.session.doc.handmade,
  tools: (ctx, turn) => [reshapeBookTool(ctx, turn)],
  promptRules: () =>
    'Another format or length for the whole comic is reshape_book, not set_format with plan_pages: it regroups the panels and keeps what is drawn. Say in one line what moved and what now needs redrawing.',
  activity: { reshape_book: 'Reshaping the comic' }
};
