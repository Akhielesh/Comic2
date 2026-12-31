// What a message says about something the comic already has (docs/features/comic-studio-v4.md § Writing again). Words are
// only ever read to be kind: to send a request for looks to the looks tool, to answer a question without rewriting the
// story, and to take somebody out at once when the person clearly said so. None of it is what keeps the pages safe: a
// missed word costs one more tap, in any language. The one guard on written pages is in jobs.ts planPages, and its yes is
// a button. Pure: no I/O.

import type { Card, ComicDoc } from './doc.js';
import { statedPageCount } from './draftLength.js';
import type { StudioAction } from './ops.js';

const flat = (text: string): string => (typeof text === 'string' ? text : '').toLowerCase().replace(/[’]/g, "'").replace(/[^\S\n]+/g, ' ').trim();

// ── Is it about the pages, or only about looks? ─────────────────────────────

const PAGES_RE =
  /\b(?:re-?plan|re-?write|write (?:it|them|the|my|this|all|new|more)\b|new (?:plan|script|story|pages)|another (?:plan|script|story)|(?:page|story) ?plan|plan (?:it|the|my|this|again)|script|outline|storyboard|shorter|longer|(?:more|fewer|less|extra) pages|page count|how many pages|length)\b/;

/** The message asks for the pages themselves (a plan, the words, a length), whatever else it asks for. */
export const asksForPages = (text: string): boolean => PAGES_RE.test(flat(text)) || statedPageCount(text) !== undefined;

// ── A question changes nothing ───────────────────────────────────────────────

const LEAD_IN = "(?:(?:and|so|ok|okay|but|well|hey|hi|hello|um|wait|hmm|wow|nice|cool|great|thanks|please|director)[ ,]+)*";
// A word that opens a question, whole: "Isla is brave", "Dora has red hair" and "However" are not "is", "do" and "how".
const END = "(?![\\p{L}\\p{N}'-])";
const HELPER = '(?:is|are|was|were|do|does|did|will|would|can|could|should|has|have|had)';
/**
 * The ways a message asks to be told something. "When the bell rings, Tam runs", "Do not make it scary" and "Have Tam find
 * the map" open like a question and are none: those words count only with what makes them ask.
 */
const ASKS_RE = new RegExp(
  `^${LEAD_IN}(?:${[
    '(?:can|could|would|will) you (?:please )?(?:tell|explain|describe|remind|read|say|sum|show me what)',
    "(?:what|who|where|when|how)'?s",
    'what|who|whose|whom|why|which',
    `(?:when|where|how) ${HELPER}`,
    'how (?:about|come|many|much|long|old|big|far)',
    'is|are|was|were|does|did|has|had',
    '(?:do|have) (?:you|we|they|i)',
    "(?:i|we)(?:'d| would)? (?:want|like|love|need|wish) (?:you )?to (?:know|hear|understand|read|be told|tell|explain|describe)",
    'tell me|explain|describe|summari[sz]e|sum (?:it |this )?up|recap|remind me|read (?:me|it)|say more|go on'
  ].join('|')})${END}`,
  'u'
);
const DO = '(?:make|change|set|call|rename|turn|switch|move|add|put|give|remove|delete|take|drop|replace|swap|update|fix|rewrite|write|let|keep|use)';
/** Something in the message asks for a change, politely or not. */
const CHANGE_RE = new RegExp(
  [
    `^${LEAD_IN}${DO}\\b`,
    `(?:[,;:]| and| then| but| so| please) ${DO}\\b`,
    `\\b(?:can|could|would|will|may) (?:you|we) (?:please )?(?!please |tell|explain|describe|remind|read|say|sum|show)[a-z]`,
    '^(?:can|could|may|shall) (?:it|he|she|they|i|this|that|the|his|her|their|our|my)\\b',
    "\\bwhy (?:don't|not|doesn't|can't)\\b",
    "\\b(?:what if|how about|what about|let's|let us|instead|rather than|should be|must be|has to be|have to be|needs to|need to)\\b",
    // "I want to know the story" asks; "I want a dragon" and "I want to see more robots" do not.
    "\\b(?:i|we)(?:'d| would)? (?:want|like|love|wish|prefer|need|think)\\b(?! (?:you )?to (?:know|hear|understand|read|be told|tell|explain|describe)\\b)"
  ].join('|')
);
const FILLER_RE = /^(?:(?:i|we) (?:really )?(?:love|like) (?:it|this|that)|(?:thank you|thanks|good|great|nice|cool|wow|ok|okay|yes|yeah|sure|hi|hello|hey)(?: [a-z']+){0,2})$/;

/**
 * The message only asks ("What is the story?", "Tell me more about Tam"): what the comic has already is told, not written
 * over. In doubt it is read as a question only when it ends like one, and the tools that use this take a clear yes from
 * the model for the rest, so a request in any language still goes through.
 */
export const onlyAsks = (text: string): boolean => {
  const said = flat(text);
  if (!said) return false;
  let asks = false;
  for (const raw of said.split(/(?<=[.!?？؟।\n])\s*/)) {
    const question = /[?？؟]\s*$/.test(raw);
    const s = raw.replace(/[.!?？؟।]+\s*$/, '').trim();
    if (!s || FILLER_RE.test(s)) continue;
    if (CHANGE_RE.test(s)) return false;
    if (question || ASKS_RE.test(s)) asks = true;
    // Something is told ("Tam lives in a lighthouse."): that is new, and it is saved.
    else if (s.split(' ').length >= 3) return false;
  }
  return asks;
};

// ── Taking somebody or somewhere out ─────────────────────────────────────────

const REMOVE_RE =
  /\b(?:remove|delete|erase|scrap|ditch|cut|drop|lose|kick|get rid of|without|no more|replace|swap|instead of|merge|combine|write out|(?:take|leave) (?:\S+ ){0,5}?(?:out|off|away)|(?:don't|do not|doesn't|does not) (?:want|need)|(?:shouldn't|should not) be (?:in|there|here)|not in (?:the|this|my|our) (?:story|comic|book))\b/;
const KEEP_RE = /\b(?:don't|do not|never|not) (?:\w+ )?(?:remove|delete|erase|scrap|cut|drop|lose|replace|take)\b|\bwithout (?:losing|removing|deleting|cutting|dropping|changing|touching)\b/;
// Somebody without a name: "remove him", "delete both of them", "take it out". "Cut it to 8 pages" and "remove her hat"
// are about something else.
const ANYONE_RE =
  /\b(?:him|her|them)(?=\s*(?:$|[.!?,;]|(?:out|off|away|from|please|too|and|completely|entirely|now)\b))|\b(?:both|everyone|everybody|characters?|person|people|places?|locations?|extras|others)\b|\b(?:remove|delete|erase|ditch|drop|get rid of) (?:it|this|that|these|those)(?: one| ones)?(?=\s*(?:$|[.!?,;]|(?:please|too|now)\b))|\btake (?:it|this|that|these|those)(?: one| ones)? (?:out|away)\b/;

const wordsIn = (text: string): string[] => flat(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** The message clearly says to take `name` out ("remove Bo", "without the giant", "take him out"). Whole words only: "Bo"
 *  is not in "book". */
export const asksToTakeOut = (text: string, name: string): boolean => {
  const said = flat(text);
  if (!said || KEEP_RE.test(said) || !REMOVE_RE.test(said)) return false;
  const words = wordsIn(name).filter((w) => w.length >= 2 && !/^(?:the|an|of|and)$/.test(w));
  const heard = wordsIn(said);
  // "Keep Bo, but lose the others."
  if (words.some((w) => new RegExp(`\\bkeep (?:\\S+ ){0,3}?${w}`).test(said))) return false;
  return words.some((w) => heard.some((h) => h === w || h === `${w}s` || (w.length > 3 && h.startsWith(w)))) || ANYONE_RE.test(said);
};

// ── The question asked before written pages are written again ────────────────

export type WriteAgainAction = Extract<StudioAction, { type: 'plan_pages' }>;

/** The button a card offers for writing the pages again, or null. */
export const writeAgainOf = (card: Card | null | undefined): WriteAgainAction | null => {
  if (card?.type !== 'notice') return null;
  const action = card.fixes?.find((f) => f?.action?.type === 'plan_pages' && f.action.replaces === true)?.action;
  return (action as WriteAgainAction | undefined) ?? null;
};

/**
 * A button about a plan the comic does not have any more: "Bring back the 12-page plan" once it is back (or another one
 * took its place), and "Write the pages again" once they were written again. It is not offered.
 */
export const planButtonPassed = (doc: Pick<ComicDoc, 'keptPlan'>, action: StudioAction | undefined): boolean => {
  if (action?.type === 'restore_plan') return doc.keptPlan?.id !== action.id;
  return action?.type === 'plan_pages' && action.replaces === true && action.of !== undefined && action.of !== (doc.keptPlan?.id ?? '');
};

/** The pages were replaced (or an older plan came back) after that question was put: its button is about pages that are gone. */
export const writeAgainPassed = (doc: Pick<ComicDoc, 'keptPlan'>, askedAt: number): boolean => (doc.keptPlan?.at ?? 0) > askedAt;

/** The question about writing the pages again still waits: nothing was said since, and no plan landed. */
export const writeAgainWaits = (doc: Pick<ComicDoc, 'conversation' | 'keptPlan'>): boolean => {
  for (let i = doc.conversation.length - 1; i >= 0; i -= 1) {
    const m = doc.conversation[i];
    if (m.role === 'user') return false;
    if (m.cards?.some((c) => writeAgainOf(c))) return !writeAgainPassed(doc, m.at);
  }
  return false;
};
