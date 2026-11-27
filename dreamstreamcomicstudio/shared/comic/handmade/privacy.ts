// The artist's name and the names in the story, before a handmade book is shared (product spec §3 step 9, §9). Pure.
//
// The by-line's words are never stored: the cover's reading keeps only salted token hashes (the comic's id is the salt),
// made by bylineTokenHashes here and nowhere else. A word of the comic's text matches the by-line when one of its name
// tokens hashes to one of them: the same folding on every side (nameTokensOf: lowercase, accents taken off, a
// possessive "'s" left off), on whole words only (a name is never found inside a longer word).
//
// namesCheck(doc) is the share sheet's "Names in this story": where the by-line's name appears in the words a shared copy
// shows (the title, the logline, the cover's tagline, the blurb, the credits, the dedication, the chapter titles and the
// lettered lines), and the names the reading found in the story. It runs on the family's own device over the family's
// own doc and is never logged.

import type { ComicDoc } from '../doc.js';
import { hash16, nameTokensOf } from './reading.js';
import type { HandmadeBook } from './types.js';

/** The most token hashes one by-line keeps (reading.ts READ_LIMITS.bylineHashes). */
const MAX_HASHES = 8;
/** Words around a name that are never the name ("by Ada", "written and drawn by …"). */
const BYLINE_STOP = new Set(['by', 'and', 'the', 'written', 'illustrated', 'drawn', 'made', 'story', 'pictures', 'author', 'illustrator']);

/** The salted hash of one name token. */
export const nameTokenHash = (salt: string, token: string): string => hash16(`${salt}|${token}`);

/** The by-line's name tokens, hashed with the comic's id as salt (its words never leave this function). */
export const bylineTokenHashes = (byline: string, salt: string): string[] =>
  [...new Set(nameTokensOf(byline).filter((t) => t.length >= 2 && !BYLINE_STOP.has(t)))].map((t) => nameTokenHash(salt, t)).slice(0, MAX_HASHES);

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
      if (tokens.some((t) => set.has(nameTokenHash(salt, t)))) out.push({ word: m[0], start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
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

/** Where in the shared copy a word is. */
export type MentionPlace = 'title' | 'logline' | 'tagline' | 'blurb' | 'credits' | 'dedication' | 'chapter' | 'lettering';

export interface BylineMention {
  place: MentionPlace;
  /** The comic page (lettering and chapter titles). */
  page?: number;
  /** The words around the name (the family's own text, shown only to them). */
  text: string;
  /** The name as it is written there. */
  word: string;
}

/** The texts a shared copy shows, each with its place (the same parts the publish gate reads, safety.ts publishableText). */
export const sharedTexts = (doc: Pick<ComicDoc, 'brief' | 'cover' | 'book' | 'reader' | 'pages'>): { place: MentionPlace; page?: number; text: string }[] => {
  const out: { place: MentionPlace; page?: number; text: string }[] = [];
  const add = (place: MentionPlace, text: unknown, page?: number) => {
    if (typeof text === 'string' && text.trim()) out.push({ place, text, ...(page !== undefined ? { page } : {}) });
  };
  add('title', doc.brief?.title);
  if (doc.cover?.title && doc.cover.title !== doc.brief?.title) add('title', doc.cover.title);
  add('logline', doc.brief?.logline);
  add('tagline', doc.cover?.tagline);
  add('blurb', doc.book?.blurb);
  for (const c of doc.book?.credits ?? []) add('credits', c);
  add('credits', doc.reader?.credits);
  add('dedication', doc.reader?.dedication);
  for (const p of doc.pages ?? []) {
    add('chapter', p.chapterTitle, p.n);
    for (const panel of p.panels ?? []) for (const l of panel.lines ?? []) add('lettering', l.text, p.n);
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

/** Where the artist's name (the cover's by-line, by its salted hashes) appears in what a shared copy shows. */
export const bylineMentions = (doc: Pick<ComicDoc, 'id' | 'handmade' | 'brief' | 'cover' | 'book' | 'reader' | 'pages'>): BylineMention[] => {
  const hashes = doc.handmade?.cover?.byline?.tokenHashes ?? [];
  if (!hashes.length) return [];
  const match = bylineMatcher(hashes, doc.id);
  const out: BylineMention[] = [];
  for (const t of sharedTexts(doc)) {
    for (const hit of match(t.text)) out.push({ place: t.place, ...(t.page !== undefined ? { page: t.page } : {}), text: around(t.text, hit), word: hit.word });
  }
  return out;
};

/** The names the reading found in the story's words (the people a reader of the link meets by name), A to Z. */
export const storyNamesOf = (book: Pick<HandmadeBook, 'names'> | undefined): string[] =>
  [...new Set((book?.names ?? []).map((n) => n.name.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));

export interface NamesCheck {
  /** Where the artist's name appears in the shared copy. */
  byline: BylineMention[];
  /** The names in the story. */
  names: string[];
}

/** "Names in this story": the share sheet's check before any share of a handmade book. */
export const namesCheck = (doc: Pick<ComicDoc, 'id' | 'handmade' | 'brief' | 'cover' | 'book' | 'reader' | 'pages'>): NamesCheck => ({
  byline: bylineMentions(doc),
  names: storyNamesOf(doc.handmade)
});

/** The place, in the family's words ("the title", "page 3's words"). */
export const mentionPlaceWords = (m: Pick<BylineMention, 'place' | 'page'>): string => {
  switch (m.place) {
    case 'title':
      return 'The title';
    case 'logline':
      return 'The one-line story';
    case 'tagline':
      return "The cover's line";
    case 'blurb':
      return 'The back-cover blurb';
    case 'credits':
      return 'The credits';
    case 'dedication':
      return 'The dedication';
    case 'chapter':
      return `Page ${m.page}'s chapter title`;
    default:
      return `Page ${m.page}'s words`;
  }
};
