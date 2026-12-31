// The Director's own view (docs/features/comic-studio-v4.md § What the Director would change): the page doctor's ideas
// (shared/comic/ideas/doctor.ts) put into a turn, and on a card when the person asks. A plan that just landed leaves one
// chip that asks. Free: no model reads the pages, and nothing runs on a timer.

import { newId, type Card } from '../../../shared/comic/doc.js';
import { IDEA_TITLE_RE, IDEAS_ASK_RE, ideasCard, ideasFor, pageDoctor, PLAN_CARD_SAYS, type Idea } from '../../../shared/comic/ideas/doctor.js';
import { WHAT_WOULD_YOU_CHANGE } from '../../../shared/comic/chipPolicy.js';
import type { Voice } from '../../../shared/comic/voice.js';
import { logger } from '../lib/logger.js';
import type { DirectorTurn } from './tools.js';
import { runPlacedEdits, structureOptions } from './tools/structure.js';
import type { StudioContext } from './types.js';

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
    ? `YOUR VIEW OF THE PLAN (you read the pages' plan and words, not the drawings; best first): ${ideas.map(line).join(' ')} A card under your reply shows ${ideas.length === 1 ? 'it' : 'them'} with Apply and Not now. Answer in two or three sentences: one thing on these pages that works, then the first idea and why, in your own words. Don't list the others, don't make the change yourself, and never say you looked at the pictures.`
    : 'YOUR VIEW OF THE PLAN: you read the pages’ plan and words, not the drawings, and nothing there needs changing. Say so plainly, name one thing that works and why, don’t invent a problem, and never say you looked at the pictures.';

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
