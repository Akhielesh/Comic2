// Typing help's word list (docs/features/voice-dictation.md § Typing help): our own static file,
// public/lexicon/en-50.txt.gz, made from SCOWL 2020.12.07 size 50 (licence beside it in LICENSE-SCOWL.txt).
//
// Loaded once per page session, lazily: only the first time a box with typing help gets focus, never on first load and
// never from a third party. It is fetched as a plain static file and gunzipped on the device (DecompressionStream). Any
// failure (no DecompressionStream, offline, an SPA fallback page instead of the file) means no fixes, said nowhere, and
// is not retried in the same page session: typing simply works as before.
//
// The format (one text file, then gzip): '#' lines are comments; '@10' '@20' '@35' '@40' '@50' start a SCOWL size
// level (the words a speller of that size adds; lower is more common); '@known' starts names, capitalised words and
// abbreviations, lower-cased: accepted as spelled, never offered as a fix. Inside a section the words are sorted and
// front-coded: each line is one digit (how many leading letters it shares with the line before) and the rest.

/** The URL of the list: our own static file (public/_routes.json keeps it away from the Functions). */
export const LEXICON_URL = '/lexicon/en-50.txt.gz';

/** SCOWL's size levels in the file, commonest first. */
export const LEXICON_LEVELS = [10, 20, 35, 40, 50] as const;

export interface Lexicon {
  /** A word's rank: 0 for SCOWL size 10 (the commonest) up to 4 for size 50. */
  rank: ReadonlyMap<string, number>;
  /** Names, capitalised words and abbreviations, lower-cased: spelled right, never offered. */
  known: ReadonlySet<string>;
}

/**
 * The everyday "'s" contractions. The shipped list drops every "'s" form (SCOWL lists possessives and these together,
 * and the possessives would double the file), so these few are put back as the commonest words: "thats" is fixed to
 * "that's", never to "that". Our own list of English function words.
 */
const S_CONTRACTIONS = ["it's", "he's", "she's", "that's", "what's", "there's", "here's", "who's", "where's", "how's", "let's", "when's", "why's"];

/**
 * Whether the list holds this word (lower-case, straight apostrophe), as a word or a known name. A possessive is read
 * as its stem ("dragon's" is spelled right when "dragon" is).
 */
export const lexiconHas = (lex: Lexicon, word: string): boolean => {
  if (lex.rank.has(word) || lex.known.has(word)) return true;
  if (!word.endsWith("'s")) return false;
  const stem = word.slice(0, -2);
  return lex.rank.has(stem) || lex.known.has(stem);
};

/** Reads the decompressed list. Throws on a body that is not the list (an HTML page, an empty file). */
export const parseLexicon = (text: string): Lexicon => {
  if (!text.startsWith('#SCOWL')) throw new Error('not the word list');
  const rank = new Map<string, number>();
  const known = new Set<string>();
  let section: number | 'known' | null = null;
  let prev = '';
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('@')) {
      const name = line.slice(1);
      const level = LEXICON_LEVELS.indexOf(Number(name) as (typeof LEXICON_LEVELS)[number]);
      section = name === 'known' ? 'known' : level >= 0 ? level : null;
      prev = '';
      continue;
    }
    if (section === null) continue;
    const shared = line.charCodeAt(0) - 48;
    if (shared < 0 || shared > 9) continue;
    const word = prev.slice(0, shared) + line.slice(1);
    prev = word;
    if (section === 'known') known.add(word);
    else if (!rank.has(word)) rank.set(word, section);
  }
  if (!rank.size) throw new Error('empty word list');
  for (const w of S_CONTRACTIONS) rank.set(w, 0);
  return { rank, known };
};

const GZIP_MAGIC = [0x1f, 0x8b];

/** The list's bytes as text: gunzipped on the device, or as-is when a cache or proxy already decoded it. */
const decode = async (bytes: Uint8Array): Promise<string> => {
  if (bytes[0] === GZIP_MAGIC[0] && bytes[1] === GZIP_MAGIC[1]) {
    if (typeof DecompressionStream === 'undefined') throw new Error('no DecompressionStream');
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }
  return new TextDecoder().decode(bytes);
};

let pending: Promise<Lexicon | null> | null = null;
let ready: Lexicon | null = null;

/** The list once it is here (null before, or when it could not load). */
export const lexiconNow = (): Lexicon | null => ready;

/**
 * Loads the list once per page session. Resolves to null on any failure (and stays null: no retry loop). Call it only
 * from a box's first focus.
 */
export const loadLexicon = (fetchImpl: typeof fetch = (input, init) => fetch(input, init)): Promise<Lexicon | null> => {
  if (pending) return pending;
  pending = (async () => {
    try {
      const res = await fetchImpl(LEXICON_URL, { credentials: 'same-origin' });
      if (!res.ok) return null;
      const lex = parseLexicon(await decode(new Uint8Array(await res.arrayBuffer())));
      ready = lex;
      return lex;
    } catch {
      return null;
    }
  })();
  return pending;
};

/** Tests only: forget the loaded list (the next focus loads again). */
export const __resetLexiconForTests = (lex: Lexicon | null = null): void => {
  ready = lex;
  pending = lex ? Promise.resolve(lex) : null;
};
