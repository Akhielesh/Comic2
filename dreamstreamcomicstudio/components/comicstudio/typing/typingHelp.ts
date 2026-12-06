// Typing help (docs/features/voice-dictation.md § Typing help): which finished words to fix, and to what. Pure: no
// DOM, no network, no timers. The word list is SCOWL's (./lexicon.ts); its size levels act as how common a word is.
//
// The rules, in order:
// - nothing at all for a comic that is not in English, for text with letters outside the Latin script, or for text
//   that does not read as English (fewer than half its words in the list);
// - only finished words before the caret: a word the caret touches is still being typed;
// - never: a protected word (the comic's cast and places, a word the person changed back), text that was not typed in
//   the box (`keep`: a paste, a drop, the system's own replacement, a dictation, a prefill), a capitalised word in mid
//   sentence (a name; it protects the same word everywhere in the box), ALL CAPS, mixed case, words of one or two
//   letters, a word with a number next to it, anything in a URL, an email, an @handle, a #hashtag or next to an emoji,
//   anything inside quotes, an unknown word the person typed twice (their own word), text-speak ("pls", "thx", "idk",
//   any word with no a, e, i, o or u), a stretched word ("soooo") or a laugh ("hahaha");
// - a word is fixed only when it is not in the list and its best candidate (Damerau distance at most 2, cheaper for a
//   key next to the one meant, a swapped pair, a doubled letter or a missed apostrophe; a little for how rare the word
//   is) clearly beats the next one. A tie is left alone: two words as close as each other are never decided by how
//   common they are alone ("lettring" could be "letting" or "lettering"). A fix never drops a final "s" ("flys" is not
//   "fly") and a three-letter word takes only a swapped pair or an everyday word one near slip away ("teh" is "the",
//   "thx" stays). The word list never offers a rude word (the build keeps them in @known: accepted, never offered).
// - The slower distance-2 look runs only for words of 5 to 12 letters, at most once a pause, and every answer (a miss
//   too) is remembered per word list, so a word left alone costs nothing at the next pause.

import { isEnglish } from '../../../services/dictation/autoSend';
import { lexiconHas, type Lexicon } from './lexicon';

export interface Fix {
  /** Where the typed word is in the text (UTF-16 offsets, end exclusive). */
  start: number;
  end: number;
  from: string;
  to: string;
}

export interface SuggestOptions {
  lexicon: Lexicon;
  /** Lower-cased words never to touch: the comic's cast and places, and words the person changed back. */
  protect: ReadonlySet<string>;
  /** The comic's language (format.language); anything but English makes no fixes. */
  lang: string;
  /**
   * [start, end) spans of the text that did not come from typing in the box (a paste, a drop, the system's own
   * replacement, a dictation, a prefill): a word that touches one is left as it came.
   */
  keep?: ReadonlyArray<readonly [number, number]>;
}

/** How much better the best candidate must score than the next (lower is better). */
export const CLEAR_WIN = 0.45;
/** The worst score a fix may have. */
export const MAX_SCORE = 2;
/** How much a rarer word costs per SCOWL size level (it widens a win; on its own it never makes one: see `choose`). */
const RANK_WEIGHT = 0.25;
/** How much closer (edit cost, first letter and everyday words, without rank) the winner must be than the runner-up. */
const CLOSER = 0.1;
/** At most this many words are looked at per pause (the newest first), and this many get the slower distance-2 look. */
const MAX_WORDS = 24;
const MAX_FAR = 1;
/** The distance-2 look is for words this long (shorter ones have too many neighbours; longer ones cost too much). */
const FAR_MIN = 5;
const FAR_MAX = 12;

// ── Words ─────────────────────────────────────────────────────────────────────

const TOKEN = /[A-Za-zÀ-ɏ]+(?:['’][A-Za-zÀ-ɏ]+)*/g;
/** A letter from any script but Latin (Cyrillic, Greek, Arabic, Devanagari, CJK…). */
const NON_LATIN = /(?=\p{L})\P{Script=Latin}/u;
const EMOJI = /\p{Extended_Pictographic}/u;
const DIGIT = /\d/;
/** A whitespace-delimited chunk that is (part of) a URL, an email, an @handle or a #hashtag. */
const LINKISH = /[@#]|:\/\/|^\(?www\.|\.[a-z]{2,}(?:[/?#:]|$)|\.(?:com|org|net|io|co|uk|edu|gov|app|dev|ly|me)\b/i;
const SENTENCE_END = /[.!?\n]/;
const OPENERS = /[\s"'“‘(\[{*_-]/;

/** The lower-cased words of these names, for `protect` ("Captain Bo" protects "captain" and "bo"). */
export const protectedWordsOf = (names: Iterable<string | undefined | null>): Set<string> => {
  const out = new Set<string>();
  for (const name of names) {
    if (typeof name !== 'string') continue;
    for (const m of name.matchAll(TOKEN)) out.add(normal(m[0]));
  }
  return out;
};

const normal = (w: string): string => w.toLowerCase().replace(/’/g, "'");

/** [start, end) ranges inside quotes; an unclosed quote runs to the end (the person is still typing it). */
const quoteRanges = (text: string): Array<[number, number]> => {
  const out: Array<[number, number]> = [];
  const isLetter = (c: string | undefined) => !!c && /\p{L}/u.test(c);
  let open: { at: number; close: string } | null = null;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (open) {
      const closes =
        open.close === '"' ? c === '"' : open.close === '”' ? c === '”' || c === '"' : (c === open.close || c === "'") && !isLetter(text[i + 1]);
      if (closes) {
        out.push([open.at, i + 1]);
        open = null;
      }
      continue;
    }
    if (c === '"') open = { at: i, close: '"' };
    else if (c === '“') open = { at: i, close: '”' };
    else if (c === '‘') open = { at: i, close: '’' };
    // A straight single quote opens only before a letter and after a space or the start ("'hi'", never "don't").
    else if (c === "'" && isLetter(text[i + 1]) && (i === 0 || /[\s(]/.test(text[i - 1]))) open = { at: i, close: "'" };
  }
  if (open) out.push([open.at, text.length]);
  return out;
};

/** The whitespace-delimited chunk around [start, end). */
const chunkAt = (text: string, start: number, end: number): string => {
  let a = start;
  let b = end;
  while (a > 0 && !/\s/.test(text[a - 1])) a -= 1;
  while (b < text.length && !/\s/.test(text[b])) b += 1;
  return text.slice(a, b);
};

/** Whether the word at `start` begins a sentence (the start of the box, or after . ! ? or a new line). */
const startsSentence = (text: string, start: number): boolean => {
  let i = start - 1;
  while (i >= 0 && OPENERS.test(text[i]) && text[i] !== '\n') i -= 1;
  return i < 0 || SENTENCE_END.test(text[i]);
};

type Shape = 'lower' | 'title' | 'other';
const shapeOf = (w: string): Shape => {
  if (w === w.toLowerCase()) return 'lower';
  const rest = w.slice(1);
  if (w[0] === w[0].toUpperCase() && rest === rest.toLowerCase()) return 'title';
  return 'other';
};

// ── Candidates ───────────────────────────────────────────────────────────────

const ALPHA = 'abcdefghijklmnopqrstuvwxyz';
const VOWELS = new Set('aeiouy');
const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
/** Keys that touch on a QWERTY keyboard (each pair both ways). */
const NEAR: ReadonlySet<string> = (() => {
  const pairs = new Set<string>();
  const add = (a: string | undefined, b: string | undefined) => {
    if (!a || !b) return;
    pairs.add(a + b);
    pairs.add(b + a);
  };
  ROWS.forEach((row, r) => {
    for (let k = 0; k < row.length; k += 1) {
      add(row[k], row[k + 1]);
      // The row below sits half a key to the right: its key k touches this row's k and k+1.
      if (r < ROWS.length - 1) {
        add(ROWS[r + 1][k], row[k]);
        add(ROWS[r + 1][k], row[k + 1]);
      }
    }
  });
  return pairs;
})();

/**
 * The words people type most, so a slip lands on them before a rarer neighbour ("teh" is "the", not "ten"). Our own
 * short list of English function words and everyday verbs (no third-party data).
 */
const COMMON: ReadonlySet<string> = new Set(
  (
    'the be to of and a in that have it for not on with he as you do at this but his by from they we say her she or an ' +
    'will my one all would there their what so up out if about who get which go me when make can like time no just him ' +
    'know take people into year your good some could them see other than then now look only come its over think also ' +
    'back after use two how our work first well way even new want because any these give day most us was were said went ' +
    'are is has had did does very little big friend friends where saw too again around every once upon ' +
    "they're there's don't can't didn't won't it's i'm i'll let's that's what's isn't wasn't doesn't really thought through though"
  ).split(/\s+/)
);

/**
 * Text-speak young creators type on purpose, never a slip: left as typed ("make it more silly pls" never becomes
 * "plus"). Words with no a, e, i, o or u ("thx", "ppl", "srsly") are left alone by rule; these are the ones with one.
 * Our own short list.
 */
const TEXT_SPEAK: ReadonlySet<string> = new Set(
  (
    'idk tho cuz coz cos bcuz bcoz lol lols omg btw ur ure tmrw tmr tmrrw bday luv wat wut ok okay oki okie ya yah yea ' +
    'yeh yup yep nope nah naw gonna wanna gotta kinda sorta lemme gimme dunno prolly obvi totes ofc ikr imo irl tbh ' +
    'ngl jk np ty tysm ily bro bros sis fav fave favs faves pic pics lil kiddo mum mom mommy mummy dad daddy grandma ' +
    'grandpa nana papa hai hiya heya yay yey wow ooh oooh aww awww ugh oof meh eww uwu owo xoxo lmao lmfao rofl haha ' +
    'hehe hihi lolz pls plz thx ppl sry'
  ).split(/\s+/)
);
/** No a, e, i, o or u: an abbreviation or text-speak ("thx", "plz", "ppl"), never a slip worth guessing at. */
const NO_VOWEL = /^[^aeiou]+$/;
/** A letter three times in a row ("soooo", "nooo"): stretched on purpose. */
const STRETCHED = /(.)\1\1/;
/** A laugh or a sound: one or two letters said again and again ("hahaha", "lololol", "brrr"). */
const REPEATED = /^(.{1,2})\1{2,}.?$/;

/** One edit away (deletes, swaps, replaces, inserts; an inserted apostrophe too). */
function forEachEdit1(w: string, visit: (e: string) => void): void {
  for (let i = 0; i <= w.length; i += 1) {
    const a = w.slice(0, i);
    const b = w.slice(i);
    if (b) visit(a + b.slice(1));
    if (b.length > 1) visit(a + b[1] + b[0] + b.slice(2));
    for (const c of ALPHA) {
      if (b && c !== b[0]) visit(a + c + b.slice(1));
      visit(a + c + b);
    }
    if (i > 0 && i < w.length) visit(`${a}'${b}`);
  }
}

/** The cost of changing `typed` into `word`: one per edit, less for a near key, a swap, a doubled letter, an apostrophe. */
export const editCost = (typed: string, word: string): number => {
  const n = typed.length;
  const m = word.length;
  const d: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  const del = (i: number) => (i >= 2 && typed[i - 1] === typed[i - 2] ? 0.8 : 1);
  const ins = (j: number) => (word[j - 1] === "'" ? 0.5 : j >= 2 && word[j - 1] === word[j - 2] ? 0.8 : 1);
  const sub = (a: string, b: string) => (NEAR.has(a + b) ? 0.6 : VOWELS.has(a) && VOWELS.has(b) ? 0.8 : 1);
  for (let i = 1; i <= n; i += 1) d[i][0] = d[i - 1][0] + del(i);
  for (let j = 1; j <= m; j += 1) d[0][j] = d[0][j - 1] + ins(j);
  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      const same = typed[i - 1] === word[j - 1];
      let best = Math.min(d[i - 1][j] + del(i), d[i][j - 1] + ins(j), d[i - 1][j - 1] + (same ? 0 : sub(typed[i - 1], word[j - 1])));
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1] && !same) best = Math.min(best, d[i - 2][j - 2] + 0.5);
      d[i][j] = best;
    }
  }
  return d[n][m];
};

interface Scored {
  word: string;
  cost: number;
  /** cost + rank + first letter − everyday word: lower is better. */
  score: number;
  /** The score without rank: how close the word is to what was typed. */
  near: number;
}

const scoreOf = (typed: string, word: string, rank: number): Scored => {
  const cost = editCost(typed, word);
  const near = cost + (typed[0] !== word[0] ? 0.5 : 0) - (COMMON.has(word) ? 0.6 : 0);
  return { word, cost, score: near + RANK_WEIGHT * rank, near };
};

/** "flys" → "fly", "superheros" → "superhero": only the final "s" dropped changes the word's number, never a slip. */
const dropsFinalS = (typed: string, word: string): boolean => typed.length === word.length + 1 && typed.endsWith('s') && typed.startsWith(word) && !word.endsWith('s');

/** Picks the clear winner among the candidates (null on a tie, or when the best is still too far). */
const choose = (typed: string, found: ReadonlyMap<string, number>): Scored | null => {
  const ranked = [...found]
    .filter(([w]) => !dropsFinalS(typed, w))
    .map(([w, r]) => scoreOf(typed, w, r))
    .sort((a, b) => a.score - b.score || a.word.localeCompare(b.word));
  const [best, next] = ranked;
  if (!best || best.score > MAX_SCORE) return null;
  if (next && next.score - best.score < CLEAR_WIN - 1e-9) return null;
  // How common a word is widens a win but never makes one: "lettring" is as close to "letting" as to "lettering", so
  // it is left alone even though "letting" is commoner.
  if (next && next.near - best.near < CLOSER - 1e-9) return null;
  // Three letters have many neighbours: only a swapped pair ("teh"), or an everyday word one near slip away ("tje").
  if (typed.length === 3 && !(best.cost <= 0.5 || (COMMON.has(best.word) && best.cost <= 0.8))) return null;
  return best;
};

/** Every answer per word list, misses too (a word left alone is never searched twice). */
const answers = new WeakMap<Lexicon, Map<string, Scored | null>>();
const MAX_ANSWERS = 4000;

/**
 * The fix for one unknown lower-case word: `best` (null when none clearly wins), and `far` when this call ran the
 * slower distance-2 look. With `allowFar` false a word that needs that look gets null now and is not remembered, so a
 * later pause can look.
 */
const lookUp = (typed: string, lex: Lexicon, allowFar: boolean): { best: Scored | null; far: boolean } => {
  let memo = answers.get(lex);
  if (!memo) {
    memo = new Map();
    answers.set(lex, memo);
  }
  const known = memo.get(typed);
  if (known !== undefined) return { best: known, far: false };
  const found = new Map<string, number>();
  const take = (e: string) => {
    const r = lex.rank.get(e);
    if (r !== undefined) found.set(e, r);
  };
  forEachEdit1(typed, take);
  const needsFar = !found.size && typed.length >= FAR_MIN && typed.length <= FAR_MAX;
  if (needsFar && !allowFar) return { best: null, far: false };
  if (needsFar) forEachEdit1(typed, (e) => forEachEdit1(e, take));
  const best = found.size ? choose(typed, found) : null;
  if (memo.size >= MAX_ANSWERS) memo.clear();
  memo.set(typed, best);
  return { best, far: needsFar };
};

/** The best fix for one unknown lower-case word, or null when none clearly wins (`far`: the distance-2 look may run). */
export const bestFix = (typed: string, lex: Lexicon, far: boolean): Scored | null => lookUp(typed, lex, far).best;

/** The fix in the typed word's own shape: "Teh" → "The", "dont" → "don't" (or "don’t" when the box uses ’). */
const shaped = (typed: string, word: string, curly: boolean): string => {
  let out = curly ? word.replace(/'/g, '’') : word;
  if (shapeOf(typed) === 'title') out = out[0].toUpperCase() + out.slice(1);
  return out;
};

// ── The fixes ─────────────────────────────────────────────────────────────────

/**
 * Whether the text reads as English: with four words or more (two letters or more), at least half are in the list and
 * at least one is an everyday English word ("la casa es muy bonita" has words in the list, and none of those).
 */
const readsEnglish = (words: readonly string[], lex: Lexicon): boolean => {
  const long = words.filter((w) => w.length >= 2);
  if (long.length < 4) return true;
  const known = long.filter((w) => lexiconHas(lex, w)).length;
  return known / long.length >= 0.5 && long.some((w) => COMMON.has(w));
};

/**
 * The fixes to make now in `text` with the caret at `caret`: finished words before the caret only, never overlapping,
 * in order. Empty when there is nothing to fix or the text is not one to fix.
 */
export function suggestFixes(text: string, caret: number, opts: SuggestOptions): Fix[] {
  const { lexicon: lex, protect, lang, keep = [] } = opts;
  if (!text || !isEnglish(lang) || NON_LATIN.test(text)) return [];
  const tokens = [...text.matchAll(TOKEN)].map((m) => ({ word: m[0], start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
  const lowers = tokens.map((t) => normal(t.word));
  if (!readsEnglish(lowers, lex)) return [];

  // Names: a capitalised word in mid sentence protects that word everywhere in the box.
  const names = new Set<string>();
  tokens.forEach((t, i) => {
    if (shapeOf(t.word) !== 'lower' && !startsSentence(text, t.start)) names.add(lowers[i]);
  });
  const counts = new Map<string, number>();
  for (const w of lowers) counts.set(w, (counts.get(w) ?? 0) + 1);
  const quotes = quoteRanges(text);
  const inQuotes = (s: number, e: number) => quotes.some(([a, b]) => s >= a && e <= b);
  const curly = text.includes('’');

  const fixes: Fix[] = [];
  let looked = 0;
  let farLooks = 0;
  for (let i = tokens.length - 1; i >= 0 && looked < MAX_WORDS; i -= 1) {
    const t = tokens[i];
    const lower = lowers[i];
    // Finished: the caret is past the word and something (a space, a mark) follows it.
    if (t.end >= caret) continue;
    if (lower.length < 3 || protect.has(lower) || names.has(lower) || lexiconHas(lex, lower)) continue;
    // Not typed here (a paste, a drop, a dictation, a prefill): left as it came.
    if (keep.some(([a, b]) => t.start < b && t.end > a)) continue;
    if (TEXT_SPEAK.has(lower) || NO_VOWEL.test(lower) || STRETCHED.test(lower) || REPEATED.test(lower)) continue;
    const shape = shapeOf(t.word);
    if (shape === 'other') continue;
    const sentenceStart = startsSentence(text, t.start);
    if (shape === 'title' && !sentenceStart) continue;
    if ((counts.get(lower) ?? 0) > 1) continue;
    if (inQuotes(t.start, t.end)) continue;
    const chunk = chunkAt(text, t.start, t.end);
    if (DIGIT.test(chunk) || EMOJI.test(chunk) || LINKISH.test(chunk)) continue;
    looked += 1;
    const { best, far } = lookUp(lower, lex, farLooks < MAX_FAR);
    if (far) farLooks += 1;
    if (!best) continue;
    // A capitalised first word may be a name: only a one-slip fix.
    if (shape === 'title' && best.cost > 1) continue;
    fixes.push({ start: t.start, end: t.end, from: t.word, to: shaped(t.word, best.word, curly) });
  }
  return fixes.sort((a, b) => a.start - b.start);
}

/** The text with these fixes made (they must not overlap). */
export const applyFixes = (text: string, fixes: readonly Fix[]): string => {
  let out = text;
  for (const f of [...fixes].sort((a, b) => b.start - a.start)) out = out.slice(0, f.start) + f.to + out.slice(f.end);
  return out;
};
