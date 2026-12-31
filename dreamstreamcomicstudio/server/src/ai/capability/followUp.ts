// What a short reply answers. "Yes, do it" says nothing by itself: its meaning is the offer it accepts and the
// question that offer came from. Tools, memory look-ups, the model tier and the first-word deadline all read this one
// answer, so a turn never picks its tools for one message and its model for another.
//
// The offer is used to choose tools and nothing else. What the person ASKED decides everything that costs more or
// changes the kind of answer (research, helpers, trip and study guidance, live grounding).

import { isTrivialChat } from '../chatIntent.js';

type TurnMessage = { role: string; content?: unknown };

export interface FollowUp {
  /** The words tools are chosen for: the message, and for a follow-up the question and offer it answers. */
  routing: string;
  /** The person's own words only: the message, and for a follow-up the question it belongs to. */
  asked: string;
  /** The message accepts an offer or answers a question, so it is never treated as small talk. */
  follows: boolean;
}

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((p) => (p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string' ? (p as { text: string }).text : '')).join(' ')
      : '';

const YES = String.raw`(?:yes+|yep|yeah|yup|ya|sure(?: thing)?|ok(?:ay)?|k|absolutely|definitely|of course|certainly|please(?: do)?|sounds good|perfect|why not|all right|alright)`;
const GO = String.raw`(?:(?:please |just )?(?:do (?:it|that|this|so|them|both|all(?: of (?:it|them|that))?)|go ahead|go for it|go on|make it(?: so)?|let'?s (?:do (?:it|that|this)|go)|proceed|continue|carry on|try (?:it )?again|retry|again|keep going|both|all of (?:them|it)|the (?:first|second|third|last) one|option (?:[a-d]|\d)))`;
const ADDRESS = String.raw`(?:,? (?:please|pls|plz|thanks|thank you|now|then|and thanks))*`;

/** A bare yes: it means something only when there is an offer to accept. */
const BARE_YES = new RegExp(String.raw`^${YES}(?:[,.!\s]+${YES})*${ADDRESS}[\s.!]*$`, 'i');
/** An outright go-ahead: it points at the message before, offer or not. */
const GO_AHEAD = new RegExp(String.raw`^(?:${YES}[,.!\s]+)*${GO}${ADDRESS}[\s.!]*$`, 'i');
/** A yes that adds something: "yes, for Friday", "sure, but in blue". */
const YES_AND = new RegExp(String.raw`^${YES}(?=[,.!\s])`, 'i');
const NO = /^(?:no|nope|nah|not now|never ?mind|stop|cancel|don'?t)\b/i;
/** A reply that starts something of its own. */
const NEW_ASK =
  /\?|^(?:what|why|how|when|where|who|which|is|are|was|were|do|does|did|can|could|should|would|will|show|find|give|make|create|write|draw|plan|search|get|tell|explain|summari[sz]e|translate|convert|compare|list|play|open|help|build|design|generate|check|look|read|fix|add|remove|change|update|send|book|buy|remind|schedule|i (?:want|need|have|would|am|'m))\b/i;

const MAX_ANSWER_WORDS = 8;
const MAX_ANSWER_CHARS = 80;

const lastSentences = (text: string, n: number): string[] =>
  text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.?!])\s+/)
    .filter(Boolean)
    .slice(-n);

const OFFER_START = /^(?:(?:if you(?:'d)? (?:like|want|wish)|or|also|otherwise),? )?(?:want me to|shall i|should i|would you like|do you want|i can|i could|i'?ll|let me know if you|tell me)\b/i;

/** A polite way to end that asks nothing. */
const CLOSER = /\b(?:anything else|something else|any (?:other )?questions|how (?:can|may) i help|need more help)\b/i;

/** The offer or question an answer ended on, from its last two sentences. '' when it ended on neither. */
export const offerIn = (assistantText: string): string =>
  lastSentences(assistantText, 2)
    .filter((s) => !CLOSER.test(s))
    .filter((s) => /\?[)"'*_\s]*$/.test(s) || OFFER_START.test(s.replace(/^[-*•\s"'(]+/, '')))
    .join(' ')
    .slice(0, 400);

/** Short enough to be an answer to a question, and not a question or a request of its own. */
const isShortAnswer = (text: string): boolean => {
  const t = text.trim();
  return Boolean(t) && t.length <= MAX_ANSWER_CHARS && t.split(/\s+/).length <= MAX_ANSWER_WORDS && !NEW_ASK.test(t);
};

/** Read what the last message follows on from. Pure; `messages` is the conversation, oldest first. */
export const readFollowUp = (messages: readonly TurnMessage[]): FollowUp => {
  const turns = messages.filter((m) => m.role === 'user' || m.role === 'assistant');
  let at = turns.length - 1;
  while (at >= 0 && turns[at].role !== 'user') at -= 1;
  const last = at >= 0 ? textOf(turns[at].content).trim() : '';
  const alone: FollowUp = { routing: last, asked: last, follows: false };
  const before = turns.slice(0, Math.max(0, at));
  const answer = [...before].reverse().find((m) => m.role === 'assistant');
  if (!last || !answer || NO.test(last)) return alone;

  const offer = offerIn(textOf(answer.content));
  const goAhead = GO_AHEAD.test(last);
  const accepts = goAhead || (Boolean(offer) && (BARE_YES.test(last) || (YES_AND.test(last) && last.length <= 160)));
  const answers = !accepts && /\?/.test(offer) && isShortAnswer(last) && !isTrivialChat(last);
  if (!accepts && !answers) return alone;

  // The question behind it. A short answer before this one ("4 days") belongs to the one before that.
  const earlier: string[] = [];
  for (let i = before.length - 1; i >= 0 && earlier.length < 3; i -= 1) {
    if (before[i].role !== 'user') continue;
    const text = textOf(before[i].content).trim();
    if (!text) continue;
    earlier.push(text.slice(0, 2_000));
    if (!isShortAnswer(text) && !isTrivialChat(text) && !GO_AHEAD.test(text)) break;
  }
  const asked = [last, ...earlier].join('\n');
  return { routing: offer ? `${asked}\n${offer}` : asked, asked, follows: true };
};
