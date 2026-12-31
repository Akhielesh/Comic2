// "What is wrong with my comic?" in the chat (docs/features/comic-studio-v4.md § 6.11 In the chat), in two ways:
//
//   answerWithReview  the message asks for the review and nothing else ("Review my comic"). The studio's own checks are
//                     the answer: free, at once, no model call and no picture looked at.
//   complaintOf       the message says something in the drawn comic is wrong. The Director answers it in words; the same
//                     card comes with the reply, and the Director hears what the checks noted.
//
// The card's lines, page numbers and buttons come from the stored checks (shared/comic/bookReview.ts), never from the
// model, and the card keeps note keys only. Nothing here spends or starts a drawing.

import { newId, type ComicDoc, type NextStep } from '../../../shared/comic/doc.js';
import { bookReview, cardLines, linesAbout, reviewablePages, type BookReview, type ReviewLine } from '../../../shared/comic/bookReview.js';
import { COVER_REF, REVIEW_CARD_LIMITS, type ReviewCard } from '../../../shared/comic/review/card.js';
import { asksForReview, bookComplaint, lookCloserText } from '../../../shared/comic/reviewAsk.js';
import { namedPages, namesCover } from '../../../shared/comic/lookGate.js';
import { plainCopy } from '../../../shared/comic/voice.js';
import { joinList } from './replies.js';
import { voiceFor } from './voice.js';
import type { StudioContext } from './types.js';

const things = (n: number): string => `${n} ${n === 1 ? 'thing' : 'things'} to look at`;

/** "your 12 pages", "the 5 pages drawn so far". */
const readPages = (r: BookReview): string => {
  if (r.drawn < r.pages) return r.drawn === 1 ? 'the one page drawn so far' : `the ${r.drawn} pages drawn so far`;
  return r.drawn === 1 ? 'your page' : `your ${r.drawn} pages`;
};

/** The pages nothing can be said about, or '' when every drawn page has its check. */
const uncheckedLine = (r: BookReview): string => {
  const ns = r.unchecked;
  if (!ns.length || r.drawn === ns.length) return '';
  if (ns.length > 4) return `${ns.length} pages have no check of their own, so I can't speak for those.`;
  return `${ns.length === 1 ? 'Page' : 'Pages'} ${joinList(ns.map(String))} ${ns.length === 1 ? 'has no check of its own' : 'have no check of their own'}, so I can't speak for ${ns.length === 1 ? 'it' : 'them'}.`;
};

/** What the review says. The number is the number of lines on its card. */
export const reviewText = (r: BookReview): string => {
  if (r.lines.length) {
    const more = r.lines.length > REVIEW_CARD_LIMITS.lines ? ` The card has the ${REVIEW_CARD_LIMITS.lines} most serious.` : '';
    return [`I went through ${readPages(r)}. ${things(r.lines.length)}.${more}`, uncheckedLine(r)].filter(Boolean).join(' ');
  }
  // No check was ever made (pages of the person's own, or a check that failed): "nothing found" would be a claim.
  if (r.unchecked.length === r.drawn) return `${r.drawn === 1 ? 'Your page has no check of its own' : `None of ${readPages(r)} has a check of its own`}, so I can't tell from here what is wrong. I can look at one page at a time.`;
  const where = r.drawn < r.pages ? ` on ${readPages(r)}` : '';
  const were = r.drawn === 1 ? 'the notes made when the page was drawn; I did not look at the picture again.' : 'the notes made when each page was drawn; I did not look at the pictures again.';
  return [`My checks found nothing to fix${where}. They are ${were}`, uncheckedLine(r)].filter(Boolean).join(' ');
};

/** The one page to look at when the checks have nothing: a page without a check first, else the first drawn one. */
const lookStep = (doc: ComicDoc, r: BookReview): NextStep[] => {
  const n = r.unchecked[0] ?? reviewablePages(doc)[0]?.n;
  return n ? [{ label: `Look closer at page ${n}`, say: lookCloserText(n) }] : [];
};

/**
 * The free answer to a message that asks for the review: the studio's sentence and its card. False when the message is
 * something else, or no page is drawn yet (the Director answers, from the plan). Two messages are all it adds, so an open
 * approval, a plan of work and a drawing that runs stay exactly as they are.
 */
export function answerWithReview(ctx: StudioContext, text: string): boolean {
  if (!asksForReview(text)) return false;
  const doc = ctx.session.doc;
  if (!reviewablePages(doc).length) return false;
  const review = bookReview(doc);
  const at = Date.now();
  const card: ReviewCard | null = review.lines.length ? { type: 'review', id: newId('card'), lines: cardLines(review.lines) } : null;
  const steps = card ? [] : lookStep(doc, review);
  ctx.session.commit([
    { op: 'message', msg: { id: newId('msg'), role: 'user', text, at } },
    {
      op: 'message',
      msg: {
        id: newId('msg'),
        role: 'assistant',
        text: plainCopy(reviewText(review), voiceFor(ctx, doc)),
        at: at + 1,
        ...(card ? { cards: [card] } : {}),
        ...(steps.length ? { nextSteps: steps } : {})
      }
    }
  ]);
  return true;
}

// ── A complaint ──────────────────────────────────────────────────────────────

/** What a complaint is about: `about` holds the drawn pages (and the cover) it named, none for the whole comic. */
export interface Complaint {
  about: string[];
}

const coverDrawn = (doc: ComicDoc): boolean => !!doc.cover?.render?.asset?.path && !doc.cover.render.withheld;

/**
 * The message says something in the drawn comic is wrong (or asks for the review with something else beside it). Null for
 * anything else, for a comic without a drawn page, and when it only names pages that are not drawn: the checks have
 * nothing to say there.
 */
export function complaintOf(doc: ComicDoc, text: string, focusPageId?: string): Complaint | null {
  if (!bookComplaint(text) && !asksForReview(text)) return null;
  const drawn = reviewablePages(doc);
  if (!drawn.length) return null;
  const ns = namedPages(text);
  const cover = namesCover(text);
  const about = drawn.filter((p) => ns.includes(p.n)).map((p) => p.id);
  if (cover && coverDrawn(doc)) about.push(COVER_REF);
  if ((ns.length || cover) && !about.length) return null;
  // Nothing named, and a page is open beside the chat: "this is wrong" is about that page.
  if (!about.length && focusPageId && drawn.some((p) => p.id === focusPageId) && !asksForReview(text)) about.push(focusPageId);
  return { about: about.slice(0, REVIEW_CARD_LIMITS.about) };
}

const complaintLines = (doc: ComicDoc, c: Complaint): ReviewLine[] => {
  return c.about.length ? linesAbout(bookReview(doc, { each: true }).lines, c.about) : bookReview(doc).lines;
};

/** The card under a complaint's reply, from the comic as the turn left it. It is there whatever the model wrote. */
export const complaintCard = (doc: ComicDoc, c: Complaint, looked: boolean): ReviewCard => ({
  type: 'review',
  id: newId('card'),
  lines: cardLines(complaintLines(doc, c)),
  ...(c.about.length ? { about: c.about } : {}),
  ...(looked ? { looked: true as const } : {})
});

/** "page 3 and the cover", or '' for the whole comic. */
const aboutWords = (doc: ComicDoc, c: Complaint): string => {
  const ns = doc.pages.filter((p) => c.about.includes(p.id)).map((p) => p.n).sort((a, b) => a - b);
  return joinList([ns.length ? `${ns.length === 1 ? 'page' : 'pages'} ${joinList(ns.map(String))}` : '', c.about.includes(COVER_REF) ? 'the cover' : '']);
};

/** The studio's own answer to a complaint, for a turn whose model wrote nothing. */
export const complaintLine = (doc: ComicDoc, c: Complaint): string => {
  const about = aboutWords(doc, c);
  const heard = `I hear you: something is not right${about ? ` on ${about}` : ''}.`;
  return complaintLines(doc, c).length ? `${heard} Here is what my checks noted.` : `${heard} My checks noted nothing${about ? ' there' : ''}, so tell me the panel and what you see, and I will say what the fix costs.`;
};

const FACTS = 5;
const FACT_CHARS = 140;
const placeWords = (l: ReviewLine): string =>
  l.place.kind === 'page' ? `page ${l.place.n}` : l.place.kind === 'pages' ? `${l.place.ns.length} pages` : l.place.kind === 'cover' ? 'the cover' : l.place.name;
/** A line as one fact for the model. A safety note is never handed over: it is told to the person, not worked on. */
const factOf = (l: ReviewLine): string => {
  const text = l.text.replace(/\s+/g, ' ').trim();
  return `${placeWords(l)}: ${text.length > FACT_CHARS ? `${text.slice(0, FACT_CHARS - 1).trimEnd()}…` : text}`;
};
export const reviewFacts = (lines: readonly ReviewLine[]): string[] => lines.filter((l) => !l.note?.readOnly).slice(0, FACTS).map(factOf);

/** What the Director hears on a complaint, after the person's words: an instruction, not a guard (the guards are code). */
export const complaintNote = (doc: ComicDoc, c: Complaint): string => {
  const facts = reviewFacts(complaintLines(doc, c));
  return [
    'COMPLAINT NOTE (from the studio): they say something in the drawn comic is wrong.',
    'Say that fault back in one plain clause, then the one fix you would make; a paid one with its price, waiting for their yes. No menu, no question.',
    facts.length ? `The studio's checks, stored when the pages were drawn, noted: ${facts.join(' | ')}` : "The studio's checks, stored when the pages were drawn, noted nothing there: believe the person.",
    'A card under your reply lists what they noted, with a button each: never repeat the list. Unless look_at_pages showed you a picture this turn you have not looked, so never say you did.'
  ].join(' ');
};
