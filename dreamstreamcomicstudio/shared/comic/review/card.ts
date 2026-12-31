// The review card in the chat (docs/features/comic-studio-v4.md § 6.11 In the chat): what the studio's own checks noted
// on the drawn comic, with one button each. The card keeps note keys and page ids only. Its words, its page numbers and
// its buttons are read from the comic as it is now (bookReview.ts), so a fault that is gone leaves the card by itself.
//
// Pure. Types only from doc.ts, so doc.ts can normalize the card without an import cycle.

export interface ReviewCard {
  type: 'review';
  id: string;
  /** The keys of the lines it listed when it was posted (bookReview.ts ReviewLine.key), the most serious first. */
  lines: string[];
  /** The pages the person's complaint named (ids, and COVER_REF for the cover): the card is about these alone. */
  about?: string[];
  /** The Director looked at the drawing in this very reply: the card does not offer the same look again. */
  looked?: true;
}

/** The cover in `about` (page ids are "pg_…"). */
export const COVER_REF = 'cover';
export const REVIEW_CARD_LIMITS = { lines: 60, about: 12 } as const;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const KEY_RE = /^[A-Za-z0-9:_.-]{1,80}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,120}$/;
const strings = (v: unknown, re: RegExp, max: number): string[] => [...new Set((Array.isArray(v) ? v : []).filter((s): s is string => typeof s === 'string' && re.test(s)))].slice(0, max);

/** A stored review card, or undefined when it has no id (dropped). A line that is not a note key is left out. */
export const normalizeReviewCard = (v: unknown): ReviewCard | undefined => {
  if (!isRec(v) || v.type !== 'review' || typeof v.id !== 'string' || !ID_RE.test(v.id)) return undefined;
  const about = strings(v.about, ID_RE, REVIEW_CARD_LIMITS.about);
  return {
    type: 'review',
    id: v.id,
    lines: strings(v.lines, KEY_RE, REVIEW_CARD_LIMITS.lines),
    ...(about.length ? { about } : {}),
    ...(v.looked === true ? { looked: true as const } : {})
  };
};
