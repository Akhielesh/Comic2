// The Director's own view (docs/features/comic-studio-v4.md § What the Director would change): the page doctor's ideas
// (shared/comic/ideas/doctor.ts) put into a turn, and on a card when the person asks. A plan that just landed leaves one
// chip that asks. Free: no model reads the pages, and nothing runs on a timer.

import { newId, type Card, type ComicDoc } from '../../../shared/comic/doc.js';
import { IDEA_TITLE_RE, IDEAS_ASK_RE, ideasCard, ideasFor, pageDoctor, PLAN_CARD_SAYS, type Idea } from '../../../shared/comic/ideas/doctor.js';
import { WHAT_WOULD_YOU_CHANGE } from '../../../shared/comic/chipPolicy.js';
import type { Voice } from '../../../shared/comic/voice.js';
import { logger } from '../lib/logger.js';
import type { DirectorTurn } from './tools.js';
import { runPlacedEdits, structureOptions } from './tools/structure.js';
import type { StudioContext } from './types.js';
import { turnVoiceOf } from './voice.js';

/**
 * Today's ideas for this comic (young: one). `besidePlan`: a plan card stands right above them, so what it says itself is
 * left out. Never throws: an idea that can't be worked out is no idea.
 */
export function ideasNow(ctx: StudioContext, voice?: Voice, besidePlan = false): Idea[] {
  try {
    return ideasFor(ctx.session.doc, structureOptions(ctx), voice, besidePlan ? PLAN_CARD_SAYS : undefined);
  } catch (err) {
    logger.warn('comic_ideas_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return [];
  }
}

const line = (i: Idea): string => `"${i.title}": ${i.why}`;

/** For the model on a turn that asked for its view. */
export const askedIdeasNote = (ideas: readonly Idea[]): string =>
  ideas.length
    ? `YOUR VIEW OF THE PAGES (you read them; best first): ${ideas.map(line).join(' ')} A card under your reply shows ${ideas.length === 1 ? 'it' : 'them'} with Apply and Not now. Answer in two or three sentences: one thing on these pages that works, then the first idea and why, in your own words. Don't list the others, and don't make the change yourself.`
    : 'YOUR VIEW OF THE PAGES: you read them and nothing needs changing. Say so plainly, name one thing that works and why, and don’t invent a problem.';

/** For the model right after a plan landed, on the tool's own result: what works is its to say, the change waits behind
 *  one chip ("What would you change?"), so the reply never says it too. */
export const planIdeasNote = (ideas: readonly Idea[]): string =>
  ideas.length
    ? ` Your view of this plan: ${line(ideas[0])} The button “${WHAT_WOULD_YOU_CHANGE.label}” under your reply offers it. Say in one sentence what works in the plan. Don't offer the change in words, and don't make it yourself.`
    : '';

export const asksForIdeas = (text: string | undefined): boolean => !!text && IDEAS_ASK_RE.test(text);

const plain = (s: string): string => s.toLowerCase().replace(/[.!\s]+$/, '').trim();
/**
 * The person took one of the ideas by its name (its chip, or typed): the edits it showed are made here, free, before the
 * model says a word. A drawn page still waits on its card. Null: no such idea, or one only the Director can do in words.
 */
export async function takeIdeaByName(ctx: StudioContext, turn: DirectorTurn, text: string): Promise<string | null> {
  const said = plain(text);
  if (said.length > 120 || !IDEA_TITLE_RE.test(said)) return null;
  let idea: Idea | undefined;
  try {
    idea = pageDoctor(ctx.session.doc, { ...structureOptions(ctx), all: true }).find((i) => plain(i.title) === said);
  } catch {
    return null;
  }
  if (!idea?.edits) return idea?.say ? `THEY TOOK YOUR IDEA "${idea.title}": ${idea.why} Do it now: ${idea.say}` : null;
  const out = await runPlacedEdits(ctx, turn, idea.edits);
  return `THEY TOOK YOUR IDEA "${idea.title}", and the studio has already done it: ${out} Say that in one sentence. Don't call a tool for it.`;
}

/** The card of a turn that asked, or whose plan just landed, read again on the pages as the turn left them. */
export function ideasTurnCard(ctx: StudioContext, voice?: Voice, besidePlan = false): Card | null {
  return ideasCard(newId('card'), ideasNow(ctx, voice, besidePlan));
}

/**
 * A drawing run reached a milestone: the first page of a comic with pages still to draw (only ideas that cost no
 * drawing), or the last one. `drew`: the pages this run drew. Null otherwise, so a redraw never brings ideas.
 */
export function milestoneIdeasCard(ctx: StudioContext, drew: readonly string[]): Card | null {
  const doc: ComicDoc = ctx.session.doc;
  if (!drew.length || doc.handmade) return null;
  const pages = doc.pages.filter((p) => p.panels.length);
  const ready = pages.filter((p) => p.render.status === 'ready' && p.render.asset?.path);
  const now = new Set(drew);
  // A page with an earlier drawing was drawn before this run.
  const news = ready.filter((p) => now.has(p.id) && !p.render.history?.length);
  if (!news.length) return null;
  const all = ready.length === pages.length;
  const first = !all && news.length === ready.length;
  if (!all && !first) return null;
  const ideas = ideasNow(ctx, turnVoiceOf(ctx, doc).voice).filter((i) => all || i.cost !== 'drawing');
  return ideasCard(newId('card'), ideas);
}
