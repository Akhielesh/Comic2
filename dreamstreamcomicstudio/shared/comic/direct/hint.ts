// When the Director's direct tools are offered, and when a turn asked for a redraw now (VIS-5; docs/features/direct.md
// § The Director in pictures). Pure; read by the server only (the tool group's `when`, GROUP_HINTS and the tools).
//
// DIRECT_HINT_RE: a turn about a panel's camera, light, pose or face ("make panel 2 a low-angle close-up at night",
// "try a closer shot on page 3", "have Maya smile", "redraw everything I changed").
//
// asksRedrawNow: the person's own words ask for the picture to change now ("make", "change", "redraw", "show"…) and
// do not ask to stage it ("try", "plan", "later", "don't redraw yet", "just save it"). The server reads it from the
// turn's text, never the model's say-so: a redraw a direct_panel call starts at once has to be the person's ask.

/** A turn about directing a panel, or redrawing what changed. */
export const DIRECT_HINT_RE =
  /\b(?:camera|angles?|close-?ups?|closer|wider|farther|zoom(?:ed)?(?:\s+(?:in|out))?|shots?|lens|low[- ]angle|high[- ]angle|bird'?s[- ]eye|worm'?s[- ]eye|from (?:above|below)|light(?:ing)?|lit|night(?:time)?|daylight|sunset|sunrise|golden hour|dusk|moon(?:light|lit)|neon|mood|poses?|posing|faces?|expressions?|smil(?:e|es|ing)|laugh(?:s|ing)?|frown(?:s|ing)?|look(?:s|ing)? at|stand(?:s|ing)?)\b|\bredraw (?:everything|it all|all (?:of )?(?:my|the) changes|(?:my|the) changes|what i changed)\b/i;

/** Words that ask to stage a change (save it to the plan) rather than draw it now. */
const STAGE_RE = /\b(?:try|trying|preview|stage|staged|plan it|later|for now|just (?:save|plan|mark|set)|(?:don['’]?t|do not|no need to|without) (?:re)?draw(?:ing)?|not (?:re)?draw|hold off|what if|how would)\b/i;
/** Words that ask for the picture to change. */
const NOW_RE = /\b(?:make|change|redraw|re-draw|draw|turn|set|give|switch|put|show|do|move|have|let)\b/i;

/** The person's words ask for the picture to change now (and not to stage it). */
export const asksRedrawNow = (text: string | undefined): boolean => {
  const t = typeof text === 'string' ? text.slice(0, 2000) : '';
  return !!t && NOW_RE.test(t) && !STAGE_RE.test(t);
};

/** The person's words ask only to stage the change ("try a closer shot"). */
export const asksToStage = (text: string | undefined): boolean => typeof text === 'string' && STAGE_RE.test(text.slice(0, 2000));
