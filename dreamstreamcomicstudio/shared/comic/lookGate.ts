// When the Director may look at drawn pages (dr-eye; docs/features/comic-studio-v4.md § The Director's eye). It never
// looks on its own: the look tool exists only on a turn where the person names a page or the cover (or is looking at a
// page in the studio) AND asks about how it looks. Pure and cheap: one pass of two regexes over the message.

/** Words about how a page looks: an ask to look, or something visibly wrong. */
export const LOOK_HINT_RE =
  /\b(?:look(?:s|ing)?(?:\s+at)?|see|check|review|inspect|examine|(?:how|what)(?:\s+(?:do|does|did))?\s+(?:it|this|that|they|page\s*\d+|the cover)\s+look|ugly|wrong|off|weird|odd|strange|messy|blurry|blurred|fuzzy|cramped|crowded|cluttered|cut\s+off|hard\s+to\s+read|readable|legible|hands?|fingers?|faces?|eyes|expression|colou?rs?|lighting|too\s+(?:dark|bright)|balloons?|bubbles?|consistent|on[- ]model|mistakes?|errors?|glitch(?:es)?|artifacts?|problems?|issues?)\b/i;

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
  if (!t.trim() || !LOOK_HINT_RE.test(t)) return false;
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
