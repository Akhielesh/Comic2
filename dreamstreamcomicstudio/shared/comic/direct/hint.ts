// When the Director's direct tools are offered, and when a turn asked for a redraw now (VIS-5; docs/features/direct.md
// § The Director in pictures). Pure; read by the server only (the tool group's `when`, GROUP_HINTS and the tools).
//
// DIRECT_HINT_RE: a turn about a panel's camera, light, pose or face ("make panel 2 a low-angle close-up at night",
// "try a closer shot on page 3", "have Maya smile", "redraw everything I changed").
//
// asksRedrawNow: the person's own words ask for the picture to change now ("make", "change", "redraw", "show"…; "can
// you …?" and "could you …?" are asks too) and do not ask to stage it ("try", "plan", "later", "don't redraw yet",
// "just save it"), ask about it ("how much would it cost to redraw…", "should I redraw…?") or rule a spend out ("don't
// spend anything yet", "never redraw without asking"). The server reads it from the turn's text, never the model's
// say-so: a redraw a direct_panel or redraw_changes call starts at once has to be the person's ask.

import { NEGATED_DRAW_RE, PRICE_QUESTION_RE } from '../spendWords.js';

/** A turn about directing a panel, or redrawing what changed. */
export const DIRECT_HINT_RE =
  /\b(?:camera|angles?|close-?ups?|closer|wider|farther|zoom(?:ed)?(?:\s+(?:in|out))?|shots?|lens|low[- ]angle|high[- ]angle|bird'?s[- ]eye|worm'?s[- ]eye|from (?:above|below)|light(?:ing)?|lit|night(?:time)?|daylight|sunset|sunrise|golden hour|dusk|moon(?:light|lit)|neon|mood|poses?|posing|faces?|expressions?|smil(?:e|es|ing)|laugh(?:s|ing)?|frown(?:s|ing)?|look(?:s|ing)? at|stand(?:s|ing)?)\b|\bredraw (?:everything|it all|all (?:of )?(?:my|the) changes|(?:my|the) changes|what i changed)\b/i;

/** Words that ask to stage a change (save it to the plan) rather than draw it now. */
const STAGE_RE = /\b(?:try|trying|preview|stage|staged|plan it|later|for now|just (?:save|plan|mark|set)|(?:don['’]?t|do not|no need to|without) (?:re)?draw(?:ing)?|not (?:re)?draw|hold off|what if|how would)\b/i;
/** Words that ask for the picture to change. */
const NOW_RE = /\b(?:make|change|redraw|re-draw|draw|turn|set|give|switch|put|show|do|move|have|let)\b/i;
/** "never redraw …", "don't redo it", "stop redrawing" (NEGATED_DRAW_RE reads draw, render, paint and spend). */
const NEGATED_REDRAW_RE = /\b(?:don['’]?t|do not|dont|never|no need to|not yet|without|before you|stop)\b[^.?!]{0,24}\b(?:re-?draw|re-?do)/i;
/** A sentence that asks about the change rather than for it ("Should I…", "Is it worth…", "Would it look…"); a polite
 *  ask ("Can you…?", "Could you…?", "Would you…?", "Will you…?") is not one of these. */
const QUESTION_START_RE =
  /^(?:(?:so|ok(?:ay)?|hmm+|um+|and|but|also|well|hey|then)[,\s]+)*(?:should|shall|do (?:i|we|you think)|does|did|is|are|was|were|am i|has|have (?:i|we)|would (?:it|that|this|a|an|the)|will (?:it|that|this|a|an|the)|how|what|why|when|which|who|where|whether|need)\b/i;

const textOf = (text: string | undefined): string => (typeof text === 'string' ? text.slice(0, 2000) : '');
const sentencesOf = (t: string): string[] => t.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);

/** The words ask about the change, not for it: what it costs, or a question that names the change. */
export const asksAbout = (text: string | undefined): boolean => {
  const t = textOf(text);
  return !!t && (PRICE_QUESTION_RE.test(t) || sentencesOf(t).some((s) => QUESTION_START_RE.test(s) && NOW_RE.test(s)));
};

/** The words rule a drawing or a spend out ("don't spend anything yet", "never redraw without asking me"). */
const declines = (t: string): boolean => NEGATED_DRAW_RE.test(t) || NEGATED_REDRAW_RE.test(t);

/** The person's words ask for the picture to change now (and not to stage it, ask about it or rule a spend out). */
export const asksRedrawNow = (text: string | undefined): boolean => {
  const t = textOf(text);
  return !!t && NOW_RE.test(t) && !STAGE_RE.test(t) && !declines(t) && !asksAbout(t);
};

/** The person's words ask only to stage the change ("try a closer shot", "don't spend anything yet"). */
export const asksToStage = (text: string | undefined): boolean => {
  const t = textOf(text);
  return !!t && (STAGE_RE.test(t) || declines(t));
};
