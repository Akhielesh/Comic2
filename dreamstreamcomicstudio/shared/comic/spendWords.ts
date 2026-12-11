// Words that never ask for a spend (deterministic spend guards, director.md §3.4). Pure. One source for the server's
// draw intent (server/src/comic/replies.ts drawIntentOf) and the Director's direct ask (direct/hint.ts asksRedrawNow):
// a price question or a "don't draw / never spend" is never a reason to start paid work by itself.

/** "don't draw", "never spend", "not yet … render" (either apostrophe: phones type ’). */
export const NEGATED_DRAW_RE = /\b(?:don['’]?t|do not|dont|never|no need to|not yet|without|before you|stop)\b[^.?!]{0,24}\b(?:draw|render|generate|paint|spend)/i;

/** A question about what something costs (never a draw by itself; the plan of work answers it for the whole comic). */
export const PRICE_QUESTION_RE = /\b(how much|what would it cost|cost(?:s)?\b|price|pricing|quote|estimate)\b/i;
