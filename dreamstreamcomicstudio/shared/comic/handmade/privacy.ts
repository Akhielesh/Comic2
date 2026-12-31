// The artist's name and the names in the story, before a handmade book is shared (product spec §3 step 9, §9). Pure.
//
// The by-line's words are never stored: the cover's reading keeps only salted token hashes (the comic's id is the salt),
// made by bylineTokenHashes here and nowhere else. A word of the comic's text matches the by-line when one of its name
// tokens hashes to one of them: the same folding on every side (nameTokensOf: lowercase, accents taken off, a
// possessive "'s" left off), on whole words only (a name is never found inside a longer word).
//
// namesCheck(doc) is the share sheet's "Names in this story": where the by-line's name appears in the words a shared copy
// shows (every part the publish gate reads, safety.ts publishableText: the title, the logline, the cover's tagline, the
// cast list, the blurb, the credits, the dedication, the style's name, the descriptions readers hear, the chapter titles,
// the lettered lines, and the same parts of every translation), and the names the reading found in the story. It runs on
// the family's own device over the family's own doc and is never logged. When the cover gave no name to look for (no
// by-line read, a box the family drew, a name too short to match), it says so instead of saying the name isn't there.
//
// The cover's own lettering counts too: a shared copy shows the child's cover as drawn, with only the box over the
// by-line filled with paper, so a name in the title the child drew on it ("Zoë's Moon Picnic") goes out with the picture.
// Changing the comic's typed title never changes that; the box covering it too does (or the family shares it as it is).
//
// Scripts written without spaces between words (Chinese, Japanese, Thai, …) have no word boundaries to match on: a run
// of their letters matches when any stretch of it hashes to a by-line token.

import type { ComicDoc } from '../doc.js';
import { languageName } from '../../appLanguage.js';
import { currentFlat, isHandmadeCover, photoById } from './book.js';
import { bylineBoxOf, hidesByline, maskedBoxOf, orphanCover } from './publicCover.js';
import { coverReadIsCurrent, nameTokenHash, nameTokensOf, READ_LIMITS } from './reading.js';
import type { Box1000, HandmadeBook } from './types.js';

export { nameTokenHash };

/**
 * Words around a name on a by-line that are never the name ("by Ada", "written and drawn by …", "for Grandma", "age 7",
 * "Mrs Lee's class"): left out before hashing, so the story's own "for" and "my" are never flagged as the artist's name.
 */
const BYLINE_STOP = new Set([
  'by', 'and', 'the', 'a', 'an', 'of', 'in', 'at', 'is', 'am', 'i', 'me', 'my', 'our', 'to', 'for', 'with', 'from', 'love',
  'written', 'illustrated', 'drawn', 'made', 'created', 'story', 'stories', 'pictures', 'picture', 'words', 'art', 'book',
  'author', 'illustrator', 'artist', 'copyright',
  'mom', 'mum', 'mommy', 'mummy', 'mama', 'dad', 'daddy', 'papa', 'grandma', 'grandpa', 'granny', 'grandad', 'granddad',
  'nana', 'nan', 'grandmother', 'grandfather', 'auntie', 'aunt', 'uncle', 'sister', 'brother', 'friend', 'friends',
  'mr', 'mrs', 'ms', 'miss', 'teacher',
  'age', 'aged', 'years', 'year', 'yrs', 'yr', 'old', 'grade', 'class', 'room'
]);

/** The by-line's name tokens, hashed with the comic's id as salt (its words never leave this function). */
export const bylineTokenHashes = (byline: string, salt: string): string[] =>
  [...new Set(nameTokensOf(byline).filter((t) => t.length >= 2 && !BYLINE_STOP.has(t)))].map((t) => nameTokenHash(salt, t)).slice(0, READ_LIMITS.bylineHashes);

/** Letters of scripts written without spaces between words: a name sits inside a longer run of them. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u;
/** The longest stretch of an unspaced run tried against the by-line (a name is a few characters). */
const UNSPACED_SPAN = 6;

/** The token, or (an unspaced script) every stretch of it two to UNSPACED_SPAN characters long. */
const candidatesOf = (token: string): string[] => {
  if (!UNSPACED.test(token)) return [token];
  const chars = [...token];
  const out: string[] = [];
  for (let i = 0; i < chars.length; i += 1) for (let n = 2; n <= UNSPACED_SPAN && i + n <= chars.length; n += 1) out.push(chars.slice(i, i + n).join(''));
  return out;
};

/** Whole words of a text with where they start (letters, marks and an inner apostrophe: "Zoë's", "O'Neil"). */
const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;

export interface NameHit {
  /** The word as it is written in the text. */
  word: string;
  start: number;
  end: number;
}

/**
 * A matcher for the by-line's name: the words of a text whose name tokens hash to the by-line's. Case, accents and a
 * possessive fold away; a token shorter than two letters never matches.
 */
export const bylineMatcher = (hashes: readonly string[], salt: string): ((text: string) => NameHit[]) => {
  const set = new Set(hashes);
  return (text: string) => {
    if (!set.size || !text) return [];
    const out: NameHit[] = [];
    for (const m of text.matchAll(WORD)) {
      const tokens = nameTokensOf(m[0]).filter((t) => t.length >= 2);
      if (tokens.some((t) => candidatesOf(t).some((c) => set.has(nameTokenHash(salt, c))))) out.push({ word: m[0], start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
    }
    return out;
  };
};

/** A matcher for plain names (the names found in the story): whole words, folded the same way. */
export const nameMatcher = (names: readonly string[]): ((text: string) => NameHit[]) => {
  const wanted = names.map((n) => nameTokensOf(n).filter((t) => t.length >= 2)).filter((t) => t.length);
  return (text: string) => {
    if (!wanted.length || !text) return [];
    const words = [...text.matchAll(WORD)].map((m) => ({ word: m[0], start: m.index ?? 0, tokens: nameTokensOf(m[0]) }));
    const out: NameHit[] = [];
    for (let i = 0; i < words.length; i += 1) {
      for (const name of wanted) {
        // A name of several words matches the same words in a row.
        const run = words.slice(i, i + name.length);
        if (run.length === name.length && run.every((w, k) => w.tokens.includes(name[k]))) {
          const last = run[run.length - 1];
          out.push({ word: text.slice(run[0].start, last.start + last.word.length), start: run[0].start, end: last.start + last.word.length });
          break;
        }
      }
    }
    return out;
  };
};

/** Where in the shared copy a word is ('cover_art': the title the child drew on the cover, part of the picture). */
export type MentionPlace = 'cover_art' | 'title' | 'logline' | 'tagline' | 'kicker' | 'badge' | 'byline' | 'card_line' | 'cast' | 'blurb' | 'credits' | 'dedication' | 'style' | 'alt' | 'chapter' | 'lettering';

export interface BylineMention {
  place: MentionPlace;
  /** The comic page (lettering, chapter titles, a page's description). */
  page?: number;
  /** The translation it is in (a language code), when it is not the comic's own words. */
  lang?: string;
  /** The words around the name (the family's own text, shown only to them). */
  text: string;
  /** The name as it is written there. */
  word: string;
}

type SharedDoc = Pick<ComicDoc, 'brief' | 'cover' | 'book' | 'reader' | 'pages' | 'cast' | 'style' | 'i18n'> & Partial<Pick<ComicDoc, 'release'>>;
type SharedText = { place: MentionPlace; page?: number; lang?: string; text: string };

/** The texts a shared copy shows, each with its place: every part the publish gate reads (safety.ts publishableText),
 *  with every translation (the family may add one to the link later). */
export const sharedTexts = (doc: SharedDoc): SharedText[] => {
  const out: SharedText[] = [];
  const add = (place: MentionPlace, text: unknown, page?: number, lang?: string) => {
    if (typeof text === 'string' && text.trim()) out.push({ place, text, ...(page !== undefined ? { page } : {}), ...(lang ? { lang } : {}) });
  };
  add('title', doc.brief?.title);
  if (doc.cover?.title && doc.cover.title !== doc.brief?.title) add('title', doc.cover.title);
  add('logline', doc.brief?.logline);
  add('tagline', doc.cover?.tagline);
  // PUB-1: the words drawn over the cover (kicker, badge) and the link card's line, drawn on the public preview image.
  add('kicker', doc.cover?.kicker);
  add('badge', doc.cover?.badge?.kind === 'text' ? doc.cover.badge.text : undefined);
  add('byline', doc.cover?.byline);
  add('card_line', doc.release?.card?.line);
  for (const c of doc.cast ?? []) add('cast', c.name);
  add('blurb', doc.book?.blurb);
  for (const c of doc.book?.credits ?? []) add('credits', c);
  add('credits', doc.book?.author);
  add('credits', doc.reader?.credits);
  add('dedication', doc.reader?.dedication);
  add('style', doc.style?.name);
  add('alt', doc.cover?.readerAlt);
  const pageOfLine = new Map<string, number>();
  for (const p of doc.pages ?? []) {
    add('chapter', p.chapterTitle, p.n);
    add('alt', p.readerAlt, p.n);
    for (const panel of p.panels ?? []) {
      for (const l of panel.lines ?? []) {
        pageOfLine.set(l.id, p.n);
        add('lettering', l.text, p.n);
      }
    }
  }
  for (const [lang, e] of Object.entries(doc.i18n?.editions ?? {})) {
    if (!e) continue;
    add('title', e.brief?.title?.text, undefined, lang);
    add('title', e.cover?.title?.text, undefined, lang);
    add('logline', e.brief?.logline?.text, undefined, lang);
    add('tagline', e.cover?.tagline?.text, undefined, lang);
    for (const [id, t] of Object.entries(e.lines ?? {})) if (pageOfLine.has(id)) add('lettering', t?.text, pageOfLine.get(id), lang);
  }
  return out;
};

/** The words around a hit, at most `span` characters each side, on word boundaries. */
const around = (text: string, hit: NameHit, span = 36): string => {
  const from = Math.max(0, hit.start - span);
  const to = Math.min(text.length, hit.end + span);
  const head = from > 0 ? `…${text.slice(from, hit.start).replace(/^\S*\s/, '')}` : text.slice(0, hit.start);
  const tail = to < text.length ? `${text.slice(hit.end, to).replace(/\s\S*$/, '')}…` : text.slice(hit.end);
  return `${head}${text.slice(hit.start, hit.end)}${tail}`.replace(/\s+/g, ' ').trim();
};

/** The cover gave a name to look for: the by-line's salted hashes (none when no by-line was read). */
export const bylineKnown = (doc: Pick<ComicDoc, 'handmade'>): boolean => (doc.handmade?.cover?.byline?.tokenHashes?.length ?? 0) > 0;

type CheckDoc = Pick<ComicDoc, 'id' | 'handmade'> & SharedDoc;

/** `inner` lies wholly inside `outer` (per mille boxes). */
const holds = (outer: Box1000, inner: Box1000): boolean =>
  inner[0] >= outer[0] && inner[1] >= outer[1] && inner[0] + inner[2] <= outer[0] + outer[2] && inner[1] + inner[3] <= outer[1] + outer[3];

/**
 * The title the child drew on the cover, as shared copies show it: while the comic's cover is the child's, the artist's
 * name is hidden on it (the family's choice otherwise covers the whole cover), and the cover's reading is current (or
 * the photo it read left the book, its page still the cover). Left out only when the paper over the by-line covers the
 * drawn title too (on the cover image that was read).
 */
const coverArtTitleOf = (doc: CheckDoc): string | undefined => {
  const book = doc.handmade;
  const title = book?.cover?.title;
  if (!book || !title?.text?.trim() || !isHandmadeCover(doc) || !hidesByline(book)) return undefined;
  const orphan = orphanCover(doc) && !book.cover!.failed && !photoById(book, book.cover!.photoId);
  if (!orphan && !coverReadIsCurrent(book)) return undefined;
  const box = bylineBoxOf(doc);
  const coverPath = doc.cover?.render?.asset?.path;
  const readImage = orphan ? coverPath : currentFlat(photoById(book, book.coverPhotoId))?.path;
  if (box && readImage && readImage === coverPath && holds(maskedBoxOf(box), title.box)) return undefined;
  return title.text;
};

/** Where the artist's name (the cover's by-line, by its salted hashes) appears in what a shared copy shows. */
export const bylineMentions = (doc: CheckDoc): BylineMention[] => {
  const hashes = doc.handmade?.cover?.byline?.tokenHashes ?? [];
  if (!hashes.length) return [];
  const match = bylineMatcher(hashes, doc.id);
  const out: BylineMention[] = [];
  // The cover's own lettering first: it is the first thing a reader of the link sees, and only the box hides anything.
  const drawn = coverArtTitleOf(doc);
  if (drawn) for (const hit of match(drawn)) out.push({ place: 'cover_art', text: around(drawn, hit), word: hit.word });
  for (const t of sharedTexts(doc)) {
    for (const hit of match(t.text)) out.push({ place: t.place, ...(t.page !== undefined ? { page: t.page } : {}), ...(t.lang ? { lang: t.lang } : {}), text: around(t.text, hit), word: hit.word });
  }
  return out;
};

/** The names the reading found in the story's words (the people a reader of the link meets by name), A to Z. */
export const storyNamesOf = (book: Pick<HandmadeBook, 'names'> | undefined): string[] =>
  [...new Set((book?.names ?? []).map((n) => n.name.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));

export interface NamesCheck {
  /** The cover gave a name to look for (else nothing below about it can be trusted: the family looks themselves). */
  known: boolean;
  /** Where the artist's name appears in the shared copy. */
  byline: BylineMention[];
  /** The names in the story. */
  names: string[];
}

/** "Names in this story": the share sheet's check before any share of a handmade book. */
export const namesCheck = (doc: CheckDoc): NamesCheck => ({
  known: bylineKnown(doc),
  byline: bylineMentions(doc),
  names: storyNamesOf(doc.handmade)
});

/** The place, in the family's words ("The title", "Page 3's words", "The title, in the Spanish translation"). */
export const mentionPlaceWords = (m: Pick<BylineMention, 'place' | 'page' | 'lang'>): string => {
  const base = ((): string => {
    switch (m.place) {
      case 'cover_art':
        return 'The title drawn on the cover';
      case 'title':
        return 'The title';
      case 'logline':
        return 'The one-line story';
      case 'tagline':
        return "The cover's line";
      case 'kicker':
        return 'The line above the title';
      case 'badge':
        return "The cover's badge";
      case 'byline':
        return 'The name line on the cover';
      case 'card_line':
        return "The link card's line";
      case 'cast':
        return 'The cast list';
      case 'blurb':
        return 'The back-cover blurb';
      case 'credits':
        return 'The credits';
      case 'dedication':
        return 'The dedication';
      case 'style':
        return "The look's name";
      case 'alt':
        return m.page !== undefined ? `Page ${m.page}'s description for screen readers` : "The cover's description for screen readers";
      case 'chapter':
        return `Page ${m.page}'s chapter title`;
      default:
        return `Page ${m.page}'s words`;
    }
  })();
  return m.lang ? `${base}, in the ${languageName(m.lang)} translation` : base;
};
