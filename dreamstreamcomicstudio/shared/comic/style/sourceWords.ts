// Use what's already yours (STY-4; docs/features/style-from-drawings.md § Reuse and refusals): the one plain sentence
// for each reason a picture can't be used, shared by the server (use_image, library_use), the chat card and the sheet
// (BlockedImageNote). Each describes the picture or the rule, never who made it: no names, no ages, no artists.

import type { SourceCode, SourceOffer } from '../doc.js';
import type { ContentRating } from '../safety.js';

/** The content check's own refusal (server/src/comic/safety: a ref that failed the upload check), word for word. */
export const CONTENT_CHECK_WORDS = "That image didn't pass the content check, so it can't be used as a reference.";

/** The sentence for a code. `limit`: this comic's rating limit (over_rating names it; PG when unknown). */
export const sourceWords = (code: SourceCode, limit?: ContentRating): string => {
  switch (code) {
    case 'other_member':
      return "That comic belongs to another member, so I can't copy its art. These have a similar feel:";
    case 'held_original':
      return "That Studio Original isn't out yet.";
    case 'over_rating':
      return `That one is rated above this comic's ${limit ?? 'PG'} limit.`;
    case 'blocked':
      return CONTENT_CHECK_WORDS;
    case 'photo_as_style':
      return "That's a photo, so it shows who someone is, not a drawing style.";
    case 'too_small':
      return 'Too small to learn from.';
    case 'writing':
      return "That's mostly writing.";
    case 'web_link':
      return "I can use images you add, ones from your comics, and the Studio Originals. Save it and add it if it's yours to use.";
    default:
      return "I can't use that one.";
  }
};

/** The offer's button words. */
export const SOURCE_OFFER_WORDS: Readonly<Record<SourceOffer, string>> = {
  likeness: 'Use it for a character',
  snap: 'Snap it closer',
  handmade: 'Make a comic from a handmade book'
};

/** Which codes offer looks, and which offer one step instead (the table in style-from-drawings.md). */
export const SOURCE_OFFER_OF: Readonly<Partial<Record<SourceCode, SourceOffer>>> = { photo_as_style: 'likeness', too_small: 'snap', writing: 'handmade' };
export const SOURCE_SHOWS_LOOKS: ReadonlySet<SourceCode> = new Set<SourceCode>(['other_member', 'held_original', 'over_rating']);
