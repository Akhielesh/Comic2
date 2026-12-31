// The Director's voice (docs/features/simple-creation.md). Pure, shared by the server (the VOICE block, the studio's
// own lines, how a reply folds behind More) and the client (useVoice mirrors the same derivation; the live draft folds
// the same way). Nothing here is stored: the voice is derived every turn, except the per-comic choice a person makes
// (doc.settings.voice), and the rating is never touched here (statedYoungAge feeds a separate clamp).

import { isVoiceChoice, type VoiceChoice } from './voiceChoice.js';

// What a person can choose lives in its own small module (the first load validates it); re-exported here.
export { VOICE_CHOICES, isVoiceChoice, type VoiceChoice } from './voiceChoice.js';
export type Voice = 'young' | VoiceChoice;
export const VOICES: readonly Voice[] = ['young', 'simple', 'balanced', 'detailed'];
export type Surface = 'phone' | 'tablet' | 'desktop';
export const SURFACES: readonly Surface[] = ['phone', 'tablet', 'desktop'];

export const isVoice = (v: unknown): v is Voice => typeof v === 'string' && (VOICES as readonly string[]).includes(v);

// ── Profile ─────────────────────────────────────────────────────────────────

export interface VoiceProfile {
  voice: Voice;
  surface: Surface;
  /** Sentences a reply shows before More (prices, failures and safety changes always show). */
  shown: number;
  /** Word budget when the turn acts (edits, draws, plans). */
  actWords: number;
  /** Word budget when the person asked to talk something through. */
  discussWords: number;
  /** The first answer of a comic retells the story it heard: how many sentences and words it may take (firstAnswerOf). */
  storySentences: number;
  storyWords: number;
  /** Next-step chips under a reply (chipPolicy): one main step and one quiet other, for every voice. */
  chips: number;
  /** Options a question may offer. */
  options: number;
  /** Questions before an Approve: 0 = the Director chooses and says so. */
  questions: 0 | 1;
  /** The recap line that opens an early reply. */
  recap: boolean;
  /** The words the Director may use. */
  words: 'kid' | 'plain' | 'craft';
}

/** Lengths by voice and screen (ag-ask's surface lengths are the balanced row). */
export const voiceProfile = (voice: Voice, surface: Surface = 'desktop'): VoiceProfile => {
  const phone = surface === 'phone';
  const chips = 2;
  switch (voice) {
    case 'young':
      return { voice, surface, shown: 2, actWords: 25, discussWords: 40, storySentences: 2, storyWords: 40, chips, options: 3, questions: 0, recap: false, words: 'kid' };
    case 'simple':
      return { voice, surface, shown: 2, actWords: 35, discussWords: 60, storySentences: 2, storyWords: 40, chips, options: 3, questions: 0, recap: false, words: 'plain' };
    case 'detailed':
      return { voice, surface, shown: phone ? 2 : 3, actWords: 100, discussWords: phone ? 120 : 220, storySentences: 3, storyWords: 100, chips, options: phone ? 4 : 5, questions: 1, recap: true, words: 'craft' };
    default:
      return {
        voice: 'balanced',
        surface,
        shown: phone ? 2 : 3,
        actWords: 80,
        discussWords: phone ? 80 : surface === 'tablet' ? 150 : 220,
        storySentences: 3,
        storyWords: 80,
        chips,
        options: phone ? 4 : 5,
        questions: 1,
        recap: true,
        words: 'plain'
      };
  }
};

/**
 * The limits a comic's first answer takes: it says back the story it heard, so those sentences are never folded behind
 * More (docs/features/simple-creation.md § The first answer). `userTurns` counts the person's messages, this one
 * included, so the reply still streaming folds exactly as the committed one will.
 */
export const shownFor = (profile: VoiceProfile, userTurns: number): number => (userTurns <= 1 ? Math.max(profile.shown, profile.storySentences + 1) : profile.shown);
export const firstAnswerOf = (profile: VoiceProfile): VoiceProfile => ({ ...profile, shown: profile.storySentences, actWords: Math.max(profile.actWords, profile.storyWords) });

/**
 * Three sample replies per voice: how it sounds, never a price (a governed person never reads dollars). The VOICE block
 * shows the model all three; Preferences shows the first beside each choice.
 */
export const VOICE_SAMPLES: Readonly<Record<Voice, readonly [string, string, string]>> = {
  young: ['Done! Mia has a red cape now.', 'I made the dragon green. You can change it!', 'Your 2 pages are planned. Say draw when you are ready.'],
  simple: ['Mia’s cape is red now.', 'I picked a bright cartoon look. Say if you want another.', 'Two pages are planned. Say draw when ready.'],
  balanced: ['Mia’s cape is red now, so she stands out at night.', 'Page 2 is planned: the chase, then the rescue.', 'Want softer colors for the night scenes?'],
  detailed: ['Ink wash it is, heavier on the leads.', 'Page 2 opens wide, then cuts close on Mia.', 'Put the reveal on a page turn? It lands harder.']
};

// ── Precedence ──────────────────────────────────────────────────────────────

/** Which way the person's own writing leans (one step from balanced at most; never young). */
export type SignalLean = 'simple' | 'detailed' | null;

export interface VoiceInputs {
  /** COMIC_SIMPLE admits this person (caps.simple). Off: balanced, always. */
  simpleOn: boolean;
  /** The comic's own choice (doc.settings.voice). */
  choice?: VoiceChoice;
  /** The account preference (Preferences, sent as hint.voice). */
  preference?: VoiceChoice;
  /** An under-13 account (caps.youngCreator). */
  youngCreator?: boolean;
  /** A young age said in this comic ("I'm 8", "3rd grade"). */
  statedYoung?: boolean;
  /** writingSignals over this comic's typed messages. */
  lean?: SignalLean;
}

/**
 * The voice this turn speaks in:
 *  1. the comic's choice — balanced / detailed win outright; simple stays young for a young creator;
 *  2. the account preference, the same way;
 *  3. an under-13 account → young (owner decision #1);
 *  4. a young age said in this comic → young (owner decision #2);
 *  5. the person's writing, one step from balanced (never young);
 *  6. balanced.
 * The kill switch off means balanced.
 */
export const deriveVoice = (i: VoiceInputs): Voice => {
  if (!i.simpleOn) return 'balanced';
  const young = i.youngCreator === true || i.statedYoung === true;
  for (const pick of [i.choice, i.preference]) {
    if (!isVoiceChoice(pick)) continue;
    if (pick === 'simple') return young ? 'young' : 'simple';
    return pick;
  }
  if (young) return 'young';
  return i.lean ?? 'balanced';
};

// ── Writing signals ─────────────────────────────────────────────────────────

export interface SignalText {
  text: string;
  /** The message answered a question's option (its words are the studio's, not the person's). */
  option?: boolean;
  /**
   * How many words typing help fixed in it (KID-5, hint.fixed): only ever on the message this turn answers (the count
   * is never stored), so it leans that one turn.
   */
  fixed?: number;
}

/** Past this a message is a paste (a script, notes): its words are not how the person talks. */
const PASTE_CHARS = 600;
/** A pasted script or notes (long, or four or more lines): read for neither writing signals nor a stated age. */
export const isPaste = (text: string): boolean => text.length > PASTE_CHARS || (text.match(/\n/g)?.length ?? 0) >= 4;

const CRAFT_RE =
  /\b(?:splash(?: page)?|gutters?|establishing shot|close[- ]?ups?|beats?|pacing|tiers?|inks?|inking|inker|colou?rists?|letterers?|thumbnails?|captions?|bleed|double[- ]page|spreads?|foreshadow\w*|arcs?|subtext|dutch angle|over[- ]the[- ]shoulder|page[- ]turns?|crosshatch\w*|halftones?|silhouettes?|framing|composition|staging|blocking|negative space|line weight|panel flow|reading flow)\b/gi;
const WHY_RE = /(?:^|[.!?]\s*)why\b[^.!?]*\?|\bwhy (?:did|do|does|is|are|would|not|this|that)\b/gi;
/** Typing help fixed at least this many words, and at least this share of the message's words: one "easy" signal. */
export const FIXED_EASY_MIN = 3;
export const FIXED_EASY_SHARE = 0.2;
/** Whether typing help's count on a message reads as the words being hard to type (KID-5). */
export const fixedLeansEasy = (m: Pick<SignalText, 'text' | 'fixed'>): boolean => {
  const fixed = typeof m.fixed === 'number' && Number.isFinite(m.fixed) ? m.fixed : 0;
  if (fixed < FIXED_EASY_MIN) return false;
  const words = m.text.split(/\s+/).filter(Boolean).length;
  return words > 0 && fixed / words >= FIXED_EASY_SHARE;
};
const EASY_RE =
  /\b(?:easy words|simple words|simpler|plain words|keep it simple|too long|too many words|shorter please|i don['’]?t understand|confus(?:ed|ing)|what does (?:that|this|\w+) mean)\b/i;

/**
 * How the person's own typing leans, from their recent messages (pastes and option replies skipped). A message typing
 * help had to fix a lot of (KID-5) counts as one ask for easy words; craft words still cancel it out (never young).
 */
export const writingSignals = (msgs: readonly SignalText[], recent = 8): SignalLean => {
  const own = msgs.filter((m) => !m.option && typeof m.text === 'string' && m.text.trim() && !isPaste(m.text)).slice(-recent);
  let craft = 0;
  let why = 0;
  let easy = 0;
  for (const m of own) {
    craft += m.text.match(CRAFT_RE)?.length ?? 0;
    why += m.text.match(WHY_RE)?.length ?? 0;
    if (EASY_RE.test(m.text) || fixedLeansEasy(m)) easy += 1;
  }
  const detailed = craft >= 2 || why >= 2;
  const simple = easy >= 1;
  if (detailed === simple) return null;
  return detailed ? 'detailed' : 'simple';
};

// ── Stated age ──────────────────────────────────────────────────────────────

const NUMBER_WORDS: Record<string, number> = {
  three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18
};
const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8 };
/** "I'm 8 pages in", "I'm 3 chapters deep": a number that counts something is not an age. */
const NOT_AGE_AFTER =
  /^\s*(?:pages?|panels?|chapters?|issues?|episodes?|scenes?|books?|comics?|characters?|words?|lines?|drafts?|tries|times|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|steps?|%|percent|x\b|dollars?|cents?|bucks|in\b|out\b|of\b|on\b|into\b|deep|ft|feet|foot|inches|cm|kg|lbs?|am\b|pm\b|o['’]clock|th\b|st\b|nd\b|rd\b|\.\d|,\d|:\d)/i;
/** "I'm ten years into drawing", "I'm 30 years in": years that count time spent, not an age. */
const NOT_AGE_AFTER_YEARS = /^\s*(?:into|in|of|since|ago|on|at|now|deep|behind|ahead|away|older|younger|running|straight|experience)\b/i;
/** Every age form names the speaker ("I'm 8", "my age is 8"): a character's age ("Mia, age 8") is story, not the person. */
const ME = String.raw`(?:i['’]?m|i am|im)`;
const AGE_RE = new RegExp(String.raw`\b(?:${ME}|my age is)\s+(\d{1,2}|[a-z]+)\b(\s*(?:years?|yrs?)(\s*old)?)?`, 'gi');
const ORDINAL = String.raw`(?:(\d{1,2})(?:st|nd|rd|th)|(first|second|third|fourth|fifth|sixth|seventh|eighth))`;
/** "I'm in 3rd grade", "I am a third grader", "I'm in grade 3", "I'm in kindergarten", "I go to kindergarten". */
const GRADE_RE = new RegExp(
  String.raw`\b${ME}\s+(?:in\s+(?:the\s+)?|a\s+)?${ORDINAL}[\s-]+grader?\b|\b${ME}\s+in\s+grade\s+(\d{1,2})\b|\b(?:${ME}\s+(?:in|at)\s+|i\s+go\s+to\s+)(kindergarten)\b`,
  'gi'
);
/** A message that is only a grade ("3rd grade", "grade 3", "third grader here", "kindergarten!"): about the person. */
const GRADE_ONLY_RE = new RegExp(String.raw`^\s*(?:${ORDINAL}[\s-]+grader?|grade\s+(\d{1,2})|(kindergarten))(?:\s+here)?\s*[.!]*\s*$`, 'i');

/**
 * The person's own words in a message: quoted speech and script lines ("Panel 2: Mia: …", "MIA: I'm 9!") are the story
 * talking, never the person, so a stated age is never read from them.
 */
const SCRIPT_SLOT_RE = /^\s*(?:panel|page|scene|chapter|caption)\s*\d*\s*[:.)-]/i;
/** "Mia: …", "MIA (whispering): …", "Old Tom: …": a speaker label (capitalised words, then a colon). */
const SPEAKER_RE = /^\s*[A-Z][\w'’.-]*(?:\s+[A-Z][\w'’.-]*){0,2}\s*(?:\([^)\n]*\))?\s*:\s/;
const SPEAKS_FOR_SELF_RE = /^\s*(?:i['’]?m|i am|im|my)\b/i;
const ownWords = (text: string): string =>
  text
    .replace(/"[^"\n]*"|“[^”\n]*”|„[^“”\n]*[“”]|«[^»\n]*»/g, ' ')
    .split('\n')
    .filter((line) => SPEAKS_FOR_SELF_RE.test(line) || !(SCRIPT_SLOT_RE.test(line) || SPEAKER_RE.test(line)))
    .join('\n');

const gradeAge = (m: RegExpMatchArray, at: { num: number; word: number; grade: number; kinder: number }): number | null => {
  const grade = m[at.kinder] ? 0 : m[at.num] ? Number(m[at.num]) : m[at.word] ? ORDINALS[m[at.word].toLowerCase()] : Number(m[at.grade]);
  return Number.isFinite(grade) && grade >= 0 && grade <= 12 ? grade + 5 : null;
};

/** The age a message states, if any (any age: an older age said later replaces a younger one). */
export const statedAge = (text: string): number | null => {
  if (typeof text !== 'string' || !text) return null;
  const own = ownWords(text);
  let found: number | null = null;
  for (const m of own.matchAll(AGE_RE)) {
    const raw = m[1].toLowerCase();
    const n = /^\d+$/.test(raw) ? Number(raw) : NUMBER_WORDS[raw];
    if (n === undefined || n < 3 || n > 99) continue;
    const rest = own.slice((m.index ?? 0) + m[0].length);
    // "I'm 8 pages in": a count. "I'm ten years into drawing": time spent. "I'm 8", "I am eight years old": an age.
    if (!m[2] && NOT_AGE_AFTER.test(rest)) continue;
    if (m[2] && !m[3] && NOT_AGE_AFTER_YEARS.test(rest)) continue;
    found = n;
  }
  for (const m of own.matchAll(GRADE_RE)) {
    const age = gradeAge(m, { num: 1, word: 2, grade: 3, kinder: 4 });
    if (age !== null) found = age;
  }
  const only = GRADE_ONLY_RE.exec(own);
  if (only) {
    const age = gradeAge(only, { num: 1, word: 2, grade: 3, kinder: 4 });
    if (age !== null) found = age;
  }
  return found;
};

/** A young age (under 13) a message states, else null. "I'm 8" and "3rd grade" match; "I'm 8 pages in" and
 *  "chapter 3" do not. */
export const statedYoungAge = (text: string): number | null => {
  const age = statedAge(text);
  return age !== null && age < 13 ? age : null;
};

/** The latest age said across a comic's messages (newest wins), young or not. */
export const latestStatedAge = (texts: readonly string[]): number | null => {
  for (let i = texts.length - 1; i >= 0; i -= 1) {
    const age = statedAge(texts[i]);
    if (age !== null) return age;
  }
  return null;
};

// ── Reading grade (English only) ────────────────────────────────────────────

const syllables = (word: string): number => {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const trimmed = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
};

/** Flesch-Kincaid grade of English text (≥ 0). Other languages are not graded (callers skip them). */
export const readingGrade = (text: string): number => {
  const sentences = sentencesOf(text).filter((s) => /[A-Za-z]/.test(s));
  const words = (text.match(/[A-Za-z][A-Za-z'’-]*/g) || []).map((w) => w.replace(/['’].*$/, ''));
  if (!words.length || !sentences.length) return 0;
  const syl = words.reduce((n, w) => n + syllables(w), 0);
  const grade = 0.39 * (words.length / sentences.length) + 11.8 * (syl / words.length) - 15.59;
  return Math.max(0, Math.round(grade * 10) / 10);
};

// ── Sentences and More ──────────────────────────────────────────────────────

/** [start, end) of each sentence, the end taking the space after it, so slices rebuild the text exactly. */
const sentenceEnds = (text: string): number[] => {
  const ends: number[] = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    const c = text[i];
    if (c === '\n') {
      let j = i;
      while (j < n && /\s/.test(text[j])) j += 1;
      ends.push(j);
      i = j;
      continue;
    }
    if (c === '.' || c === '!' || c === '?' || c === '…') {
      let j = i + 1;
      while (j < n && /[.!?…"”’')\]]/.test(text[j])) j += 1;
      if (j >= n || /\s/.test(text[j])) {
        while (j < n && /[ \t]/.test(text[j])) j += 1;
        // "Tap Make it! when you are ready.": a mark inside a name is not the end of the sentence.
        if ((c === '!' || c === '?') && j < n && /\p{Ll}/u.test(text[j])) {
          i = j;
          continue;
        }
        if (j < n && text[j] === '\n') {
          while (j < n && /\s/.test(text[j])) j += 1;
        }
        ends.push(j);
        i = j;
        continue;
      }
      i = j;
      continue;
    }
    i += 1;
  }
  if (!ends.length || ends[ends.length - 1] < n) ends.push(n);
  return ends;
};

/** The sentences of a text, trimmed (empty ones dropped). */
export const sentencesOf = (text: string): string[] => {
  if (typeof text !== 'string' || !text.trim()) return [];
  const out: string[] = [];
  let start = 0;
  for (const end of sentenceEnds(text)) {
    const s = text.slice(start, end).trim();
    if (s) out.push(s);
    start = end;
  }
  return out;
};

/** A price, a share of usage, a charge — never folded behind More. */
const MONEY_RE =
  /[$€£¥]\s?\d|\d\s?¢|\b\d+(?:\.\d+)?\s?(?:cents?|%)|\bcosts?\b|\bcharged?\b|\bspen[dt]\b|\bprice\b|\bbudget\b|\busage\b|\ballowance\b|\bnothing was (?:spent|charged)\b|\bfor free\b|\bis free\b|\bApprove\b/i;
/** Something did not work. */
const FAILURE_RE =
  /\b(?:fail(?:ed|s|ure)?|couldn['’]t|could not|didn['’]t (?:work|finish|start)|did not (?:work|finish|start)|unable|error|went wrong|stopped|paused|(?:is|are)n['’]t available|not available|unavailable|ran out|run out|blocked)\b/i;
/** The studio changed or kept something for safety. */
const SAFETY_RE =
  /\b(?:safety|safer|kept (?:it|this|them) (?:gentle|kind|friendly|safe)|toned (?:it |this )?down|softened|PG(?:-13)?|rating|not allowed|for (?:all|young) (?:ages|readers))\b/i;

/** A question put to the person: they cannot answer what they cannot see. */
const ASK_RE = /\?[\s"”’')\]]*$/;

/** What the person can do next ("Tap Make it!", "Say draw when you are ready."): useless behind More. */
const TELL_RE = /^["“'‘*_(\s]*(?:tap|press|say|approve|pick)\b/i;

/** A sentence that must stay in the shown part: a price, a failure, a safety change, a question or what to do next. */
export const mustShow = (sentence: string): boolean =>
  MONEY_RE.test(sentence) || FAILURE_RE.test(sentence) || SAFETY_RE.test(sentence) || ASK_RE.test(sentence.trim()) || TELL_RE.test(sentence);

/** More hides at least this many words: a shorter rest is shown (a tap for one more sentence is not worth it). */
export const MORE_MIN_WORDS = 20;
/** Scripts written without spaces: two characters count as a word. */
const UNSPACED_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/gu;
export const wordCount = (text: string): number => {
  const unspaced = text.match(UNSPACED_RE)?.length ?? 0;
  const spaced = text.replace(UNSPACED_RE, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return spaced + Math.ceil(unspaced / 2);
};

export interface ShapedReply {
  /** What the reply shows. */
  text: string;
  /** The rest, behind More (absent: nothing folded). */
  more?: string;
}

/**
 * Fold a reply after its first `shown` sentences. Every sentence that holds a price, a failure, a safety change, a
 * question to the person or what to do next stays shown (the shown part runs through the last of them), so
 * `text + ' ' + more` is the reply, in order. Short replies, and a rest of fewer than MORE_MIN_WORDS words, are whole.
 */
export const shapeReply = (reply: string, shown: number): ShapedReply => {
  const text = typeof reply === 'string' ? reply : '';
  if (!text.trim()) return { text: text.trim() };
  const ends = sentenceEnds(text);
  const spans: Array<[number, number]> = [];
  let start = 0;
  for (const end of ends) {
    if (text.slice(start, end).trim()) spans.push([start, end]);
    start = end;
  }
  const keep = Math.max(1, Math.floor(shown));
  if (spans.length <= keep) return { text: text.trim() };
  let last = keep - 1;
  for (let i = keep; i < spans.length; i += 1) if (mustShow(text.slice(spans[i][0], spans[i][1]))) last = i;
  if (last >= spans.length - 1) return { text: text.trim() };
  const cut = spans[last][1];
  const head = text.slice(0, cut).trim();
  const tail = text.slice(cut).trim();
  return tail && wordCount(tail) >= MORE_MIN_WORDS ? { text: head, more: tail } : { text: text.trim() };
};

/**
 * How every read-back of dictated words opens (the `heard` line in each voice, server/src/comic/voice/lines; voice.test.ts
 * holds every variant to this list). The read-back is its own first paragraph and never counts toward the shown
 * sentences, on the server or in a reply the client is still folding.
 */
export const HEARD_LEADS: readonly string[] = ['I heard you say:', 'You told me:', 'I heard:', 'Heard you:', 'You said:', 'Transcribed:'];

/** The read-back paragraph a reply opens with, its blank line included ("I heard: “…”\n\n"), else ''. */
export const readBackOf = (text: string): string => {
  if (typeof text !== 'string' || !HEARD_LEADS.some((lead) => text.startsWith(`${lead} “`))) return '';
  const end = text.indexOf('\n\n');
  if (end < 0 || text.slice(0, end).includes('\n')) return '';
  let cut = end;
  while (cut < text.length && /\s/.test(text[cut])) cut += 1;
  return text.slice(0, cut);
};

/** A side answer's closing "Source: <link>" line, split from the words before it (never folded behind More). */
export const sourceTailOf = (text: string): { body: string; source: string } => {
  const tail = typeof text === 'string' ? /\n*[ \t]*Source:[ \t]*(\S+)[ \t]*$/i.exec(text) : null;
  return tail ? { body: text.slice(0, tail.index).trim(), source: tail[1] } : { body: typeof text === 'string' ? text : '', source: '' };
};

/** The whole reply a message holds (shown + More). */
export const fullReplyText = (m: { text?: string; more?: string }): string => [m.text || '', m.more || ''].filter((s) => s.trim()).join(' ');

// ── Words ───────────────────────────────────────────────────────────────────

/** Words a young creator never reads from the studio (the young-line guard checks them too). */
export const KID_BANNED: readonly string[] = ['render', 'panel', 'preset', 'model', 'spec', 'aspect', 'lettering', 'queue'];
const BANNED_RE = /\b(?:render(?:s|ed|ing)?|panels?|presets?|models?|specs?|aspect(?: ratios?)?|lettering|queue[ds]?)\b/gi;
/** Model and provider names a young creator never reads. */
export const MODEL_NAME_RE = /\b(?:gpt[-\s]?\w*|gemini|claude|flux|imagen|dall[-·\s]?e|nano banana|sdxl|stable diffusion|midjourney|seedream|ideogram|recraft|openai|openrouter|anthropic|google ai)\b/i;

/** The banned words a text uses (lower case, in order, once each). */
export const jargonIn = (text: string): string[] => {
  const seen = new Set<string>();
  for (const m of (typeof text === 'string' ? text : '').matchAll(BANNED_RE)) seen.add(m[0].toLowerCase());
  return [...seen];
};

/** The glossary for a young creator (studio text only: the model is told the same in VOICE). Longest first. */
export const KID_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bcharacter sheets\b/gi, 'character pictures'],
  [/\bcharacter sheet\b/gi, 'character picture'],
  [/\bcast sheets\b/gi, 'character pictures'],
  [/\bcast sheet\b/gi, 'character picture'],
  [/\baspect ratios?\b/gi, 'shape'],
  [/\baspects?\b/gi, 'shape'],
  [/\brendering\b/gi, 'drawing'],
  [/\brendered\b/gi, 'drawn'],
  [/\brenders\b/gi, 'drawings'],
  [/\brender\b/gi, 'draw'],
  [/\bpanels\b/gi, 'pictures'],
  [/\bpanel\b/gi, 'picture'],
  [/\bpresets\b/gi, 'styles'],
  [/\bpreset\b/gi, 'style'],
  [/\bimage models\b/gi, 'art helpers'],
  [/\bimage model\b/gi, 'art helper'],
  [/\bmodels\b/gi, 'art helpers'],
  [/\bmodel\b/gi, 'art helper'],
  [/\bspecs\b/gi, 'plans'],
  [/\bspec\b/gi, 'plan'],
  [/\blettering\b/gi, 'words'],
  [/\bqueued\b/gi, 'waiting'],
  [/\bqueues?\b/gi, 'line']
];

const keepCase = (from: string, to: string) => (from[0] && from[0] === from[0].toUpperCase() && from[0] !== from[0].toLowerCase() ? to[0].toUpperCase() + to.slice(1) : to);

/**
 * Studio-written text in the voice's words: a young creator reads everyday words (KID_WORDS); everyone else reads it
 * as written. Prices, names and numbers are never touched (only whole glossary words change).
 */
export const plainCopy = (text: string, voice: Voice): string => {
  if (voice !== 'young' || typeof text !== 'string' || !text) return text;
  let out = text;
  for (const [re, to] of KID_WORDS) out = out.replace(re, (m) => keepCase(m, to));
  return out;
};

// ── What a turn is ──────────────────────────────────────────────────────────

/**
 * "talk simpler" and friends: the choice a short message asks for ('auto' clears it), else null. Only phrasings that
 * name the way of talking count: a bare "simpler", "keep it simple", "more detail" or "details" is about the art (or
 * answers an option of that name), and "tell me more" or "go deeper" asks about the last answer, so all of those reach
 * the Director as an ordinary turn.
 */
export const voicePhraseChoice = (text: string): VoiceChoice | 'auto' | null => {
  const t = (typeof text === 'string' ? text : '')
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^a-z' ]+/g, ' ')
    .replace(/\b(?:please|pls|can you|could you|would you|just|now|ok|okay|hey|director)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t || t.split(' ').length > 6) return null;
  if (
    /^(?:talk|speak|write|explain|say it|answer)(?: to me)?(?: things)? (?:simpler|more simply|simply|in (?:easy|easier|simple|simpler|plain) words|like i'm (?:a kid|five|5))$|^(?:use )?(?:easy|easier|simple|simpler|plain) words$|^(?:keep|make) (?:your )?(?:answers|replies) (?:simple|simpler|short|shorter)$/.test(
      t
    )
  )
    return 'simple';
  if (
    /^explain more$|^(?:talk|explain|answer|reply) (?:to me )?in more detail$|^(?:more detailed|longer) (?:answers|replies)$|^(?:talk|speak|write) like a pro$|^be more detailed$/.test(t)
  )
    return 'detailed';
  if (/^(?:talk|speak|write) normally$|^(?:use )?normal words$|^(?:talk|speak) like (?:a )?grown ?ups?$/.test(t)) return 'balanced';
  if (/^(?:talk |voice )?(?:automatic(?:ally)?|auto)$|^(?:talk|speak) (?:the )?usual way$/.test(t)) return 'auto';
  return null;
};

export type TurnIntent = 'voice' | 'side' | 'discuss' | 'act';

/** Words that make a question about this comic (never a side question). */
const STUDIO_RE =
  /\b(?:comic|comics|page|pages|panel|panels|cover|story|stories|character|characters|cast|draw|drawing|drawn|style|chapter|scene|plan|book|art|picture|pictures|colou?r|colou?rs|dialogue|bubble|title|font|make|change|add|remove|delete|redraw|my|our|we|us|you|your|this|that|these|those|here|it|him|her|them|they|he|she|publish|share|price|cost)\b/i;
/**
 * The shapes a real-world question takes: "what is a narwhal", "who invented the telescope", "when did dinosaurs live",
 * "where do penguins live", "how tall is a giraffe", "how do volcanoes work", "what do owls eat". Anything else ("what
 * happens next?", "how about a purple dragon?", "can the cat wear a hat?") is about the comic.
 */
const FACT_QUESTION_RE =
  /^(?:(?:who|what) (?:is|are|was|were) (?:a |an |the )?[a-z]|(?:who|what) (?:invented|discovered|wrote|painted|built|founded|first)\b|when (?:did|was|were|is|are|do|does)\b|(?:what|which) (?:year|century|country|planet|continent|ocean) (?:did|was|were|is|are|do|does)\b|where (?:is|are|was|were|do|does|did)\b|how (?:tall|big|small|long|old|far|fast|many|much|heavy|deep|high|hot|cold|wide|loud|strong)\b|how (?:do|does|did) (?!i\b|we\b|you\b)[a-z]+(?: [a-z]+){0,3} (?:work|live|fly|grow|eat|sleep|swim|breathe|move|hunt|survive|form|see|hear)\b|what (?:do|does|did) (?!i\b|we\b|you\b)(?:a |an |the )?[a-z]+ (?:eat|weigh|look like|sound like|mean)\b)/;
/** Story and opinion words: "who is the villain?", "what is a good name for the cat?" ask about this comic. */
const STORY_QUESTION_RE =
  /\b(?:villains?|heroe?s?|heroine|sidekicks?|endings?|end|next|happens?|happened|plot|twist|names?|called|named|should|could|would|might|best|better|good|cool|fun|funny|nice|scary|cute|idea|ideas|i|me|mine)\b/;
const DISCUSS_RE =
  /\b(?:explain|why|what do you think|your thoughts|thoughts on|ideas? for|suggest|tell me (?:about|more)|how (?:does|do|should|would|can|could) (?:i|we|it|this)|what if|discuss|talk (?:about|through|me through)|brainstorm|compare|difference between|advice|help me (?:think|decide|understand|choose)|which (?:is|would be) better|pros and cons)\b/i;

/**
 * What a message asks for: 'voice' (talk simpler…), 'side' (a real-world question with nothing about this comic in
 * it: answered in place, the doc untouched), 'discuss' (talk it through: the longer budget), else 'act'.
 *
 * 'side' takes all of: a real-world question shape (FACT_QUESTION_RE), 3-30 words on one line, no studio word, no story
 * or opinion word and none of this comic's names (`names`: cast, places, title, cast kinds). In doubt it is never side:
 * a side turn cannot change the comic, while an ordinary turn can still answer a fact.
 */
export const turnIntentOf = (text: string, opts: { names?: readonly string[] } = {}): TurnIntent => {
  const t = (typeof text === 'string' ? text : '').trim();
  if (!t) return 'act';
  if (voicePhraseChoice(t)) return 'voice';
  const words = t.split(/\s+/).length;
  const q = t.toLowerCase().replace(/[’]/g, "'").replace(/\b(what|who|where|how|when)'s\b/g, '$1 is').replace(/\s+/g, ' ');
  const named = (opts.names || []).some((n) => {
    const name = typeof n === 'string' ? n.trim() : '';
    return name.length >= 2 && new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:e?s)?\\b`, 'i').test(t);
  });
  const factual = FACT_QUESTION_RE.test(q) && !STORY_QUESTION_RE.test(q);
  if (factual && words >= 3 && words <= 30 && !t.includes('\n') && !STUDIO_RE.test(t) && !named && !DISCUSS_RE.test(t)) return 'side';
  if (DISCUSS_RE.test(t)) return 'discuss';
  return 'act';
};
