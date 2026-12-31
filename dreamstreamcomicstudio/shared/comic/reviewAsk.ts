// "Review my comic" and "that's not right" (docs/features/comic-studio-v4.md § 6.11 In the chat). Two readings of what the
// person wrote, both in code and both English, as the studio's other free answers are:
//
//   asksForReview   the whole message asks what is wrong with the comic. The answer is the studio's own checks, free and
//                   at once, with no model call.
//   bookComplaint   the message says something in the drawn comic is wrong. The Director answers, and the same card comes
//                   with the reply.
//
// Neither is what keeps money safe: a complaint starts no drawing because replies.ts drawIntentOf says so, and a message
// these miss is an ordinary turn. A message that names a page and asks how it looks keeps its own way (lookGate.ts).

import type { NextStep } from './doc.js';
import { PAGE_NAME_RE } from './lookGate.js';

/** The chip and the words it sends: those exact words get the free answer. */
export const REVIEW_MY_COMIC: NextStep = { label: 'Review my comic', say: 'Review my comic' };

/** The message "Look closer at page N" sends: the Director's look gate reads it as a direct ask to look at that page. */
export const lookCloserText = (page: number): string => `Look closer at page ${page} and tell me what you see.`;
/** The same for the cover. */
export const LOOK_AT_COVER = 'Look closer at the cover and tell me what you see.';

const flat = (text: unknown): string =>
  (typeof text === 'string' ? text : '')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^\S\n]+/g, ' ')
    .trim();

/** The message without its marks, a greeting in front or a thank-you behind. */
const asked = (text: string): string => {
  let t = flat(text)
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (let was = ''; was !== t; ) {
    was = t;
    t = t
      .replace(/^(?:ok(?:ay)?|hey|hi|hello|so|now|well|alright|cool|great|thanks|thank you|director|please|pls|and|then|just)\s+/, '')
      .replace(/^(?:can|could|would|will) (?:you|we)(?: please)?\s+|^(?:i want you to|i'd like you to|let's|lets|i want to|i'd like to|help me)\s+/, '')
      .replace(/\s+(?:please|pls|now|for me|thanks|thank you|again|so far|yet|right now|at the moment|before i (?:share|publish) it)$/, '')
      .trim();
  }
  return t;
};

const BOOK = "(?:(?:my|the|our|this) )?(?:whole |entire |full |finished )?(?:comic(?: book)?|book|pages)";
const FAULTS = '(?:problems?|issues?|mistakes?|errors?|faults?|flaws?)';
/** Built on first use: the app takes only the chip and the two sentences from this file. */
let asks: readonly RegExp[] | undefined;
const askRes = (): readonly RegExp[] => (asks ??= [
  // "Review my comic", "check the whole book", "go over my pages", "check my comic for mistakes".
  new RegExp(`^(?:review|check|proof|inspect|examine|go (?:over|through)|look (?:over|through)|run (?:a|your) (?:review|check) (?:on|of)|do (?:a|your) (?:review|check) of|give me a review of) ${BOOK}(?: (?:for|to find|and find) (?:any |all |the )?${FAULTS})?$`),
  new RegExp(`^give ${BOOK} a (?:review|check)$`),
  /^(?:do |run |start )?(?:a |the )(?:full |whole )?review$/,
  // "Any problems with my comic?", "are there mistakes in the book?", "do you see any issues?".
  new RegExp(`^(?:(?:are|is) there |do you (?:see|have|find|notice) |did you (?:see|find|notice) |have you (?:seen|found|noticed) |has it got |does ${BOOK} have |find |show me |list |tell me )?(?:any|all|the|all the) (?:big |other |more |obvious |serious |drawing |art )?${FAULTS}(?: (?:with|in|on|of) ${BOOK})?$`),
  new RegExp(`^(?:are there|does ${BOOK} have|find) ${FAULTS}(?: (?:with|in) ${BOOK})?$`),
  // "What's wrong with my comic?", "what is wrong in the book?", "is anything wrong with my comic?".
  new RegExp(`^(?:what(?:'s| is)|whats|tell me what(?:'s| is)) (?:wrong|not right|the (?:problem|matter)) (?:with|in) ${BOOK}$`),
  new RegExp(`^(?:is there |is |do you see |did you (?:see|find) )?(?:anything|something) (?:wrong|not right|off|to fix|i should fix)(?: (?:with|in) ${BOOK})?$`),
  // "What should I fix?", "what needs fixing in my comic?".
  new RegExp(`^what (?:should|do|can|must) (?:i|we) (?:need to |have to )?fix(?: (?:in|on|with) ${BOOK})?$`),
  new RegExp(`^what (?:needs|has|is there|is left|still needs) (?:to be fixed|to fix|fixing|fixed|a fix)(?: (?:in|on|with) ${BOOK})?$`)
]);

/** The whole message asks for a review of the comic. Never a message with anything else in it. */
export const asksForReview = (text: unknown): boolean => {
  if (typeof text !== 'string' || text.length > 160 || PAGE_NAME_RE.test(text)) return false;
  const t = asked(text);
  return !!t && t.length <= 90 && askRes().some((re) => re.test(t));
};

// ── A complaint in the person's own words ────────────────────────────────────

const BAD =
  "(?:bad|wrong|ugly|weird|awful|terrible|horrible|creepy|blurry|messy|broken|random|inconsistent|strange|odd|off(?! (?:to|on|into|with|for)\\b)|mixed up|messed up|a mess|cut off|cramped|crowded|unreadable|hard to read|deformed|distorted|not right|not good|not (?:the )?same|not consistent|not matching|like (?:someone|somebody|something) else|too (?:dark|bright|light|pale|dull|small|big|large|tiny|thin|thick|plain|busy|similar))";
const VERY = "(?:(?:just|all|still|so|very|really|too|a bit|a little|kind of|kinda|pretty|quite|totally|completely) )*";
/** What is drawn, or the comic itself. Never the story, the ending, a joke or a price: those are not the checks' to answer. */
const DRAWN =
  "(?:comic|book|pages?|panels?|pictures?|images?|drawings?|art(?:work)?|cover|style|looks?|colou?rs?|shading|lines|faces?|eyes?|mouths?|noses?|hands?|fingers?|arms?|legs?|feet|body|bodies|hair|clothes|outfits?|costumes?|characters?|people|person|animals?|backgrounds?|places?|balloons?|bubbles?|speech bubbles?|words|text|letters|lettering|layouts?|everything|it|they|this|these)";
let complaints: readonly RegExp[] | undefined;
const complaintRes = (): readonly RegExp[] => (complaints ??= [
  // "the faces look weird", "page 3 is all wrong", "it looks random", "Maya looks different on every page".
  new RegExp(`\\b${DRAWN}(?: \\d+)?(?: (?:on|in|of|at|from) [^,;]{1,40}?)? (?:is|are|was|were) ${VERY}${BAD}\\b`),
  new RegExp(`\\b${DRAWN}(?: \\d+)? (?:isn't|aren't|is not|are not) ${VERY}(?:right|good|the same|consistent|matching|finished)\\b`),
  new RegExp(`\\b(?:it's|they're) ${VERY}${BAD}\\b`),
  new RegExp(`\\b(?:looks?|looked|seems?|feels?|came out|turned out) ${VERY}${BAD}\\b`),
  new RegExp(`\\b${DRAWN}(?: \\d+)?(?: (?:on|in|of) [^,;]{1,40}?)? (?:doesn't|don't|does not|do not|didn't) (?:look (?:right|good|the same|like)|match|represent|resemble|make sense|fit|line up)\\b`),
  // "something is off with the hands", "there is something wrong with the cover".
  /\b(?:something(?:'s| is| looks)?|there(?:'s| is) something) (?:is )?(?:off|wrong|weird|not right|missing)\b/,
  /\b(?:is|are) (?:\w+ )?missing\b(?! (?:you|me|her|him|them|home)\b)|\b(?:nobody|no ?one) (?:is )?(?:in|on|at)\b|\byou forgot\b|\bdisappear(?:s|ed)? (?:on|after|from|in|between) (?:page|panel|the (?:next|last)|every)\b/,
  // "the drawing style keeps changing from page to page", "her hair is different in each picture".
  /\bkeeps? (?:on )?changing\b|\bchanges? (?:(?:colou?rs?|shape|size|clothes|outfit|face|hair|looks?|style) )?(?:from|on|with|between|in) (?:page|panel|picture|every|each)\b|\bdifferent (?:on|in|from|for) (?:every|each|all|page|panel|picture|the (?:next|last|other|first))\b|\bnot the same (?:on|in|from|as)\b/,
  // "I don't like the drawings", "I hate how he looks".
  new RegExp(`\\bi (?:really )?(?:don't|do not|didn't|did not) (?:really )?(?:like|love) (?:(?:it|this|these|them)(?: at all)?$|how|the way|(?:any of )?(?:the|this|these|his|her|their|my|your) (?:\\w+ ){0,2}?${DRAWN}\\b)`),
  new RegExp(`\\bi (?:really )?hate (?:(?:it|this|these|them)$|how|the way|(?:the|this|these|his|her|their|my|your) (?:\\w+ ){0,2}?${DRAWN}\\b)`)
]);
/** A part that tells the studio what to make ("make him look weird", "add a scene where it looks wrong") is a wish. */
const WISH_RE = /^(?:i (?:want|need|would like|wish)|i'd like|imagine|suppose)\b|^(?:(?:please|also|and|then|now|just|can you|could you|let) )*(?:make|add|write|have|put|give|change|rename|set|turn|insert|draw|create|start|let|say|show|in the story)\b/;
/** How it should look, not how it does ("the dragon should look strange", "I'd love it to feel creepy"). */
const SHOULD_RE = /\b(?:to|should|must|could|would|can|might) (?:look|feel|seem|be)\b/;
/** "They don't look weird any more", "nothing looks wrong to me": the opposite of a complaint. */
let fine: RegExp | undefined;
const saysFine = (part: string): boolean =>
  (fine ??= new RegExp(`\\b(?:nothing|no longer|never|(?:does|do|did|is|are|was|were)(?:n't| not)(?: think [^,;]{1,30}?)?) (?:(?:looks?|seems?|feels?|is|are) )?${VERY}${BAD}\\b`)).test(part);
/** "Does it look wrong?" asks; "why does it keep changing?" complains. */
const YES_NO_RE = /^(?:is|are|was|were|does|do|did|will|would|can|could|should|what if)\b/;

/** The person says, in their own words, that something in the drawn comic is wrong. A longer message than `max` is a story
 *  or a brief, not a complaint to answer with the card; the guard on spending reads much longer ones (drawIntentOf). */
export const bookComplaint = (text: unknown, max = 600): boolean => {
  if (typeof text !== 'string' || text.length > max) return false;
  // What somebody says in the comic is not what the person says about it.
  const said = flat(text).replace(/["“][^"”]*["”]/g, ' ');
  return said
    .split(/[.!?;\n]+|,\s+|\s+(?:but|because)\s+/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .some((part) => !!part && !saysFine(part) && !WISH_RE.test(part) && !SHOULD_RE.test(part) && !YES_NO_RE.test(part) && complaintRes().some((re) => re.test(part)));
};
