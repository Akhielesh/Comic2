// When the Director may look at drawn pages (dr-eye; docs/features/comic-studio-v4.md § The Director's eye). It never
// looks on its own: the look tool exists only on a turn where the person names a page or the cover (or is looking at a
// page in the studio) AND asks about how it looks: an ask to look ("how does page 3 look?", "check the cover"), or
// something visibly wrong ("the hands on page 4 look wrong"). A change asked in look words ("make page 3 look
// scarier"), a check of the words ("check the spelling on page 4") or a bare "I see" is not one. Pure and cheap: a few
// regexes over the message.

/**
 * An ask to look: "look at", "take a look", "how does … look", "does … look right?", "what do you think of page 3",
 * "can you see", "any problems with …". A bare "look" (the look of a page), "make it look …" and "I see" are not asks.
 */
const ASK_RE =
  /\b(?:look(?:ing)?\s+(?:at|over|closer|again)\b|(?:take|have|get)\s+a\s+(?:\w+\s+)?look\b|how(?:\s+(?:does|do|did|is|are|was|were|will|would)\b|['’]s)[^.?!\n]{0,80}?\blook(?:s|ing)?\b|what\s+do\s+you\s+think\s+(?:of|about)\s+(?:page|p\.?\s?\d|the\s+cover|this\s+page|it\b|how)|thoughts\s+on\s+(?:page|the\s+cover|this\s+page)|(?:can|could|do|did)\s+you\s+see\b|see\s+(?:how|what|if|whether)\b|any\s+(?:\w+\s+)?(?:problems?|issues?|mistakes?|errors?)\b)/i;
/** A yes/no question about how it looks ("does page 3 look right?", "is the cover looking too busy?"). */
const QUESTION_RE = /\b(?:does|do|did|is|are|was|were|would|will|should)\b[^.?!\n]{0,60}?\blook(?:s|ing)?\b/i;
/** An ask to go over it: "check page 3", "review the cover". Not when the object is the words (spelling, typos). */
const CHECK_RE = /\b(?:check(?:\s+out)?|review|inspect|examine)\b/i;
const TEXT_CHECK_RE = /\b(?:spell(?:ing|ed|s)?|typos?|grammar|punctuation|proof-?read(?:ing)?)\b/i;
/** A change asked in "look" words ("make page 3 look scarier", "let it look older"): a change, not an ask to look. */
const CHANGE_RE = /\b(?:make|makes|making|let|turn|change|redraw|draw|give)\b[^.?!\n]{0,40}?\blook(?:s|ing)?\b/i;
/** Something visibly wrong: words about how the picture or its lettering looks. */
const PROBLEM_RE =
  /\b(?:ugly|wrong|weird|odd|strange|messy|blurry|blurred|fuzzy|pixelated|cramped|crowded|cluttered|cut\s+off|hard\s+to\s+read|unreadable|illegible|legible|readable|too\s+(?:dark|bright|busy|small|faint)|off[- ]model|on[- ]model|glitch(?:es|y)?|artifacts?|deformed|distorted|smudged|garbled|(?:looks?|seems?)\s+off|something(?:['’]s|\s+is)?\s+off)\b/i;

/** Words about how a page looks: an ask to look at it, or something visibly wrong with it. */
export const looksAsked = (text: string): boolean =>
  ASK_RE.test(text) || PROBLEM_RE.test(text) || (QUESTION_RE.test(text) && !CHANGE_RE.test(text)) || (CHECK_RE.test(text) && !TEXT_CHECK_RE.test(text));

/** The message names a page or the cover ("page 3", "p.3", "pages 2 and 4", "this page", "the cover"). */
export const PAGE_NAME_RE = /\b(?:pages?\s*#?\d+|p\.?\s?\d+|(?:this|that|the\s+(?:first|last|next|previous))\s+page|the\s+cover|cover\s+(?:art|page|image))\b/i;

export interface LookTurnInput {
  /** The person is looking at a page in the studio (the editor or a page tile's focus). */
  focusPage?: boolean;
}

/** A turn the Director may look on: the words are about how it looks, and a page or the cover is named or in focus. */
export const isLookTurn = (text: unknown, input: LookTurnInput = {}): boolean => {
  if (typeof text !== 'string') return false;
  const t = text.slice(0, 2000);
  if (!t.trim() || !looksAsked(t)) return false;
  return PAGE_NAME_RE.test(t) || input.focusPage === true;
};

/** The page numbers a message names, in order, without repeats ("pages 2 and 4" → [2, 4]). */
export const namedPages = (text: unknown): number[] => {
  if (typeof text !== 'string') return [];
  const out: number[] = [];
  const push = (n: number) => {
    if (Number.isInteger(n) && n > 0 && n < 1000 && !out.includes(n)) out.push(n);
  };
  for (const m of text.matchAll(/\b(?:pages?\s*#?|p\.?\s?)(\d+)((?:\s*(?:,|and|&|-|to)\s*\d+)*)/gi)) {
    push(Number(m[1]));
    const rest = m[2] || '';
    const range = /^\s*(?:-|to)\s*(\d+)/i.exec(rest);
    if (range) for (let n = Number(m[1]) + 1; n <= Math.min(Number(range[1]), Number(m[1]) + 40); n += 1) push(n);
    else for (const extra of rest.matchAll(/\d+/g)) push(Number(extra[0]));
  }
  return out;
};

/** The message names the cover. */
export const namesCover = (text: unknown): boolean => typeof text === 'string' && /\b(?:the\s+cover|cover\s+(?:art|page|image))\b/i.test(text);
