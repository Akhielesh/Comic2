// The book's words as the comic's source: every word the child wrote, in story order, split into scenes, with who says
// what. Pure and deterministic: the Check step shows it, Confirm commits it, the storyboard plans from it.
//
//   Quotes      a state machine over the whole book reads handwritten marks (" '' ,, “ ” „ ‘ ’ and a lone '), several
//               quotes on one line, a quote that runs on across a line or a page, and the quotes children leave open
//               (closed at the quote's first full stop when a new one starts, or at a page turn) or never open (opened
//               at the start of the sentence that closes them). Apostrophes (don't, it's) are never quote marks.
//   Tags        a short narration sentence beside a quote with a speech verb in it ("said Mia.", "Mia asked,") is a
//               speech tag: kept unless the family chooses to leave tags out, and it suggests the quote's speaker.
//   Scenes      a line of three or more *, ✻ or x is a page turn; so is one the family added, and a gap the family
//               chose to "Continue without". The first page's title line (the cover's title again) is the title page's,
//               outside the story's words. "The End" is the child's words too.
//   Spelling    "as_written" keeps every word exactly; "tidy" uses a line's tidied spelling only when it passes the
//               guard: the same number of words, each changed by an edit distance of 2 or less.

import { hash16, NARRATOR_ID, storyPhotos } from './reading.js';
import type { BookText, HandmadeBook, HandmadePhoto, ReadLine } from './types.js';

export interface SourceSrc {
  photoId: string;
  lineId: string;
}

export interface SourceSegment {
  id: string;
  kind: 'narration' | 'speech';
  /** speech: who says it (a name id, or "narrator"). */
  speakerId?: string;
  /** speech: the speaker is a guess nobody confirmed. */
  unsure?: boolean;
  /** narration: only says who is talking ("she said"). */
  tag?: boolean;
  /** Token range [from, to). */
  from: number;
  to: number;
  src: SourceSrc[];
}

export interface SourceScene {
  segments: SourceSegment[];
}

/** One quote of the book (it may run over several lines or pages). */
export interface SourceQuote {
  id: number;
  /** Where it starts (the speaker chip sits there). */
  at: SourceSrc & { start: number };
  speakerId?: string;
  unsure?: boolean;
  /** The speaker a speech tag beside it names (a suggestion). */
  suggested?: string;
  /** Opened or closed by the machine, not by a mark the child wrote. */
  unclosed?: boolean;
}

/** What one line shows: the chars inside a quote (marks excluded), by quote id. */
export interface LineMarks {
  spans: { start: number; end: number; quote: number }[];
  /** The line is a page turn (a mark line, or one the family added after it). */
  breakLine: boolean;
  title: boolean;
  theEnd: boolean;
}

export interface SourceBook {
  title?: string;
  tokens: string[];
  /** Token ranges of sentences. */
  sentences: { from: number; to: number }[];
  scenes: SourceScene[];
  /** Segment ids that are speech tags. */
  tags: string[];
  /** Words kept (title and left-out tags excluded). */
  words: number;
  quotes: SourceQuote[];
  /** `${photoId}:${lineId}` → what the line shows. */
  lines: Record<string, LineMarks>;
}

export type SourceChoices = Pick<BookText, 'spelling' | 'tags' | 'narratorId'>;

// ── Words ────────────────────────────────────────────────────────────────────

const WORDY = /[\p{L}\p{N}]/u;
/** Whitespace-separated words that hold a letter or a digit. */
export const wordsOf = (text: string): string[] => text.split(/\s+/).filter((w) => WORDY.test(w));
export const wordCount = (text: string): number => wordsOf(text).length;

/** Levenshtein distance (small words; early exit above `cap`). */
export const editDistance = (a: string, b: string, cap = 99): number => {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length];
};

/** Two readings agree: normalized edit distance ≤ 0.1 (case and spacing aside). */
export const readingsAgree = (a: string, b: string): boolean => {
  const x = a.toLowerCase().replace(/\s+/g, ' ').trim();
  const y = b.toLowerCase().replace(/\s+/g, ' ').trim();
  const n = Math.max(x.length, y.length);
  return n === 0 || editDistance(x, y, Math.ceil(n * 0.1)) / n <= 0.1;
};

const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** The tidy-spelling guard: the same number of words, each changed by an edit distance of 2 or less. */
export const tidyPasses = (text: string, tidy: string | undefined): boolean => {
  if (!tidy || tidy === text) return false;
  const a = wordsOf(text);
  const b = wordsOf(tidy);
  if (a.length !== b.length) return false;
  return a.every((w, i) => editDistance(bare(w), bare(b[i]), 2) <= 2);
};

/** The words of a line the tidy would change, before → after (the Check step lists every one). */
export const tidyChanges = (text: string, tidy: string | undefined): { before: string; after: string }[] => {
  if (!tidyPasses(text, tidy)) return [];
  const a = wordsOf(text);
  const b = wordsOf(tidy!);
  return a.map((w, i) => ({ before: w, after: b[i] })).filter((p) => bare(p.before) !== bare(p.after));
};

/** The text a line contributes under the spelling choice (an edited line is always the family's own words). */
export const lineTextFor = (line: ReadLine, spelling: BookText['spelling']): string =>
  spelling === 'tidy' && !line.edited && tidyPasses(line.text, line.tidy) ? line.tidy! : line.text;

// ── Marks ────────────────────────────────────────────────────────────────────

const BREAK_LINE = /^\s*(?:(?:[*✻✱✲✳✴❋⁂•]\s*){3,}|(?:[xX]\s*){3,})\s*$/u;
const THE_END = /^\s*the\s+end\s*[.!]*\s*$/i;
export const isBreakText = (text: string): boolean => BREAK_LINE.test(text);
export const isTheEnd = (text: string): boolean => THE_END.test(text);

const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c);
const isLetter = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
const isStop = (c: string | undefined) => c === '.' || c === '!' || c === '?';

type MarkKind = 'open' | 'close' | 'toggle' | 'sopen' | 'sclose' | 'stoggle';
interface Mark {
  kind: MarkKind;
  len: number;
}

/** The quote mark at `i` of `s` (null for an apostrophe or no mark). */
const markAt = (s: string, i: number): Mark | null => {
  const c = s[i];
  const two = s.slice(i, i + 2);
  if (two === "''") return { kind: 'toggle', len: 2 };
  if (two === ',,') return { kind: 'open', len: 2 };
  if (c === '“' || c === '„' || c === '«') return { kind: 'open', len: 1 };
  if (c === '”' || c === '»') return { kind: 'close', len: 1 };
  if (c === '"') return { kind: 'toggle', len: 1 };
  if (c === '‘') return { kind: 'sopen', len: 1 };
  if (c === '’' || c === "'") {
    // Between letters it is an apostrophe (don't, it's, Mia's).
    if (isLetter(s[i - 1]) && isLetter(s[i + 1])) return null;
    if (c === '’') return isSpace(s[i - 1]) ? null : { kind: 'sclose', len: 1 };
    return { kind: 'stoggle', len: 1 };
  }
  return null;
};

/** A position in the book's text stream. */
interface Pos {
  line: number;
  ch: number;
}
interface QuoteRange {
  start: Pos;
  end: Pos;
  single: boolean;
  unclosed?: boolean;
}

/** Quote ranges over lines (one scene's lines): [start, end) of the words inside the marks, and the mark chars. */
const findQuotes = (texts: string[]): { ranges: QuoteRange[]; markChars: Set<string> } => {
  const ranges: QuoteRange[] = [];
  const markChars = new Set<string>();
  let open: { start: Pos; single: boolean; firstStop?: Pos } | null = null;
  const closeOpen = (end: Pos, unclosed: boolean) => {
    if (!open) return;
    const at = unclosed && open.firstStop ? open.firstStop : end;
    ranges.push({ start: open.start, end: at, single: open.single, ...(unclosed ? { unclosed: true } : {}) });
    open = null;
  };
  texts.forEach((s, li) => {
    for (let i = 0; i < s.length; ) {
      const m = markAt(s, i);
      if (!m) {
        if (open && !open.firstStop && isStop(s[i]) && !isStop(s[i + 1])) open.firstStop = { line: li, ch: i + 1 };
        i += 1;
        continue;
      }
      const prev = s[i - 1];
      const next = s[i + m.len];
      const opening = isSpace(prev) || prev === '(' || prev === '—' ? !isSpace(next) : false;
      const closing = !isSpace(prev) && (isSpace(next) || /[.,!?;:)—-]/.test(next ?? ''));
      let dir: 'open' | 'close' | null;
      if (m.kind === 'open' || m.kind === 'sopen') dir = 'open';
      else if (m.kind === 'close') dir = 'close';
      else if (m.kind === 'sclose') dir = open?.single ? 'close' : null;
      else if (m.kind === 'stoggle') dir = opening && isLetter(next) && !open ? 'open' : closing && open?.single ? 'close' : null;
      else dir = opening && !closing ? 'open' : closing && !opening ? 'close' : open ? 'close' : 'open';
      if (dir === null) {
        i += 1;
        continue;
      }
      const single = m.kind === 'sopen' || m.kind === 'sclose' || m.kind === 'stoggle';
      for (let k = 0; k < m.len; k += 1) markChars.add(`${li}:${i + k}`);
      if (dir === 'open') {
        // A new quote while one is open: the open one was never closed.
        if (open) closeOpen({ line: li, ch: i }, true);
        open = { start: { line: li, ch: i + m.len }, single };
      } else if (open) {
        closeOpen({ line: li, ch: i }, false);
      } else {
        // A close with no open: the quote starts where its sentence starts.
        // The quote's own closing punctuation ("…star!") is inside it: the sentence before ends at an earlier stop.
        let st = i - 1;
        while (st >= 0 && /[.!?,;:]/.test(s[st])) st -= 1;
        while (st >= 0 && !isStop(s[st])) st -= 1;
        let from = st + 1;
        while (from < i && isSpace(s[from])) from += 1;
        ranges.push({ start: { line: li, ch: from }, end: { line: li, ch: i }, single, unclosed: true });
      }
      i += m.len;
    }
  });
  if (open) {
    const last = texts.length - 1;
    closeOpen({ line: last, ch: texts[last]?.length ?? 0 }, true);
  }
  return { ranges, markChars };
};

const before = (a: Pos, b: Pos) => a.line < b.line || (a.line === b.line && a.ch < b.ch);

// ── Speech tags ──────────────────────────────────────────────────────────────

const SPEECH_VERBS = new Set(
  'said says say asked asks ask shouted shouts yelled yells cried cries whispered whispers replied replies called calls screamed screams answered answers told tells added adds exclaimed laughed giggled sighed sang sings groaned muttered mumbled squealed roared begged explained agreed thought'.split(' ')
);
const TAG_MAX_WORDS = 8;
const PRONOUN_I = new Set(['i']);

// ── Build ────────────────────────────────────────────────────────────────────

interface StreamLine {
  photo: HandmadePhoto;
  line: ReadLine;
  text: string;
}

/** A title compared by its letters and digits alone (case, spaces and marks aside). */
export const normTitle = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Every line of the story in order, split into scenes at page turns. */
const streamOf = (book: HandmadeBook, spelling: BookText['spelling']): { scenes: StreamLine[][]; title?: string; titleKeys: Set<string> } => {
  const scenes: StreamLine[][] = [[]];
  const titleKeys = new Set<string>();
  let title: string | undefined;
  const coverTitle = book.cover?.title?.text ? normTitle(book.cover.title.text) : '';
  const photos = storyPhotos(book);
  const pageIds = new Set(photos.map((p) => p.id));
  const byId = new Map(photos.map((p) => [p.id, p]));
  let firstPage = true;
  const turn = () => {
    if (scenes[scenes.length - 1].length) scenes.push([]);
  };
  for (const it of book.order) {
    if ('gapId' in it) {
      if (it.state === 'continue') turn();
      continue;
    }
    if (!pageIds.has(it.photoId)) continue;
    const photo = byId.get(it.photoId)!;
    const lines = photo.read?.status === 'ready' ? photo.read.lines : [];
    let firstLine = true;
    for (const line of lines) {
      const text = lineTextFor(line, spelling);
      const key = `${photo.id}:${line.id}`;
      // The cover's title written again on the first line is the title page's, unless the family said it is the story's.
      const looksTitle = firstPage && firstLine && !!coverTitle && line.kind === 'text' && !line.story && normTitle(text) === coverTitle && !!text.trim();
      if (text.trim()) firstLine = false;
      if (line.kind === 'title' || looksTitle) {
        titleKeys.add(key);
        if (!title && text.trim()) title = text.trim();
        continue;
      }
      // A page turn is a line of marks the reader (or the family) marked as one; a mark line the family took the turn
      // off says nothing.
      if (line.kind === 'break' || isBreakText(text)) {
        if (line.kind === 'break' || line.breakAfter) turn();
        continue;
      }
      scenes[scenes.length - 1].push({ photo, line, text });
      if (line.breakAfter) turn();
    }
    if (lines.length) firstPage = false;
  }
  if (!scenes[scenes.length - 1].length && scenes.length > 1) scenes.pop();
  return { scenes, title, titleKeys };
};

/**
 * The source book: its tokens, sentences, scenes of segments (each pointing back at the lines it came from), its
 * quotes with their speakers, and what each line shows. `choices` default to the book's own (as written, every word).
 */
export function buildSource(book: HandmadeBook, choices?: Partial<SourceChoices>): SourceBook {
  const spelling = choices?.spelling ?? book.text?.spelling ?? 'as_written';
  const tagsChoice = choices?.tags ?? book.text?.tags ?? 'keep';
  const narratorId = choices?.narratorId ?? book.text?.narratorId;
  const names = book.names ?? [];
  const nameIdOfWord = new Map(names.map((n) => [bare(n.name), n.id]));
  const { scenes: stream, title, titleKeys } = streamOf(book, spelling);
  const tokens: string[] = [];
  const sentences: { from: number; to: number }[] = [];
  const scenes: SourceScene[] = [];
  const tags: string[] = [];
  const quotes: SourceQuote[] = [];
  const lines: Record<string, LineMarks> = {};
  let words = 0;
  let sentenceFrom = 0;

  // Every line of the book has its marks, even page turns and titles (the Check step shows them all).
  for (const p of storyPhotos(book)) {
    for (const line of p.read?.status === 'ready' ? p.read.lines : []) {
      const key = `${p.id}:${line.id}`;
      const text = lineTextFor(line, spelling);
      lines[key] = { spans: [], breakLine: line.kind === 'break', title: titleKeys.has(key), theEnd: line.kind === 'the_end' || isTheEnd(text) };
    }
  }

  stream.forEach((sceneLines, si) => {
    const texts = sceneLines.map((l) => l.text);
    const { ranges, markChars } = findQuotes(texts);
    // Chars → quote index.
    const quoteOf = (li: number, ch: number): number => {
      const p = { line: li, ch };
      for (let q = 0; q < ranges.length; q += 1) if (!before(p, ranges[q].start) && before(p, ranges[q].end)) return q;
      return -1;
    };
    const baseQuote = quotes.length;
    ranges.forEach((r, q) => {
      const sl = sceneLines[r.start.line];
      // The speaker stored on the line: a stored quote that overlaps where this one starts on that line.
      const lineEnd = r.end.line === r.start.line ? r.end.ch : sl.text.length;
      const stored = (sl.line.quotes ?? []).find((sq) => sq.start < Math.max(lineEnd, r.start.ch + 1) && sq.end > r.start.ch - 1);
      quotes.push({
        id: baseQuote + q,
        at: { photoId: sl.photo.id, lineId: sl.line.id, start: r.start.ch },
        ...(stored?.speakerId ? { speakerId: stored.speakerId } : {}),
        ...(stored?.unsure ? { unsure: true } : {}),
        ...(r.unclosed ? { unclosed: true } : {})
      });
    });
    // Tokens: split at spaces and where a quote starts or ends; marks are not words.
    interface Tok {
      text: string;
      quote: number;
      src: SourceSrc;
    }
    const toks: Tok[] = [];
    sceneLines.forEach((sl, li) => {
      const key = `${sl.photo.id}:${sl.line.id}`;
      const spans = lines[key]?.spans ?? [];
      let cur = '';
      let curQ = -2;
      let spanStart = -1;
      let spanQ = -1;
      const flush = () => {
        if (cur) toks.push({ text: cur, quote: curQ, src: { photoId: sl.photo.id, lineId: sl.line.id } });
        cur = '';
      };
      for (let ch = 0; ch <= sl.text.length; ch += 1) {
        const c = sl.text[ch];
        const q = ch < sl.text.length ? quoteOf(li, ch) : -1;
        // Line spans (the displayed text, marks excluded).
        const inSpan = ch < sl.text.length && q >= 0 && !markChars.has(`${li}:${ch}`);
        if (inSpan && (spanStart < 0 || spanQ !== q)) {
          if (spanStart >= 0) spans.push({ start: spanStart, end: ch, quote: baseQuote + spanQ });
          spanStart = ch;
          spanQ = q;
        } else if (!inSpan && spanStart >= 0) {
          spans.push({ start: spanStart, end: ch, quote: baseQuote + spanQ });
          spanStart = -1;
        }
        if (ch === sl.text.length) break;
        if (markChars.has(`${li}:${ch}`)) {
          flush();
          continue;
        }
        if (isSpace(c)) {
          flush();
          continue;
        }
        if (q !== curQ && cur) flush();
        curQ = q;
        cur += c;
      }
      flush();
      if (spanStart >= 0) spans.push({ start: spanStart, end: sl.text.length, quote: baseQuote + spanQ });
      if (lines[key]) lines[key].spans = spans;
    });

    // Segments: runs of the same quote; narration split at sentence ends.
    interface Seg {
      quote: number;
      toks: Tok[];
    }
    const segs: Seg[] = [];
    for (const t of toks) {
      const last = segs[segs.length - 1];
      const endsSentence = !!last && last.quote < 0 && /[.!?]["'”’)]*$/.test(last.toks[last.toks.length - 1].text);
      if (last && last.quote === t.quote && !endsSentence) last.toks.push(t);
      else segs.push({ quote: t.quote, toks: [t] });
    }
    const isTag = (i: number): boolean => {
      const s = segs[i];
      if (s.quote >= 0) return false;
      const ws = s.toks.filter((t) => WORDY.test(t.text));
      if (!ws.length || ws.length > TAG_MAX_WORDS) return false;
      const besideSpeech = (segs[i - 1]?.quote ?? -1) >= 0 || (segs[i + 1]?.quote ?? -1) >= 0;
      return besideSpeech && ws.slice(0, 6).concat(ws.slice(-6)).some((t) => SPEECH_VERBS.has(bare(t.text)));
    };
    const scene: SourceScene = { segments: [] };
    // Speech tags first: a tag after its quote ("Yes," said Mia.) names that quote's speaker before the quote's segment
    // is made ("said Mia." → Mia; "I said" → the narrator).
    const tagAt = segs.map((_, i) => isTag(i));
    segs.forEach((s, i) => {
      if (!tagAt[i]) return;
      const named = s.toks.map((t) => nameIdOfWord.get(bare(t.text))).find(Boolean) ?? (s.toks.some((t) => PRONOUN_I.has(bare(t.text))) ? narratorId ?? NARRATOR_ID : undefined);
      const target = (segs[i - 1]?.quote ?? -1) >= 0 ? segs[i - 1].quote : segs[i + 1]?.quote;
      if (named && target !== undefined && target >= 0) {
        const q = quotes[baseQuote + target];
        if (q && !q.suggested) q.suggested = named;
      }
    });
    segs.forEach((s, i) => {
      const tag = tagAt[i];
      const id = `s${si + 1}_${i + 1}`;
      const src: SourceSrc[] = [];
      for (const t of s.toks) if (!src.some((x) => x.photoId === t.src.photoId && x.lineId === t.src.lineId)) src.push(t.src);
      if (tag) {
        tags.push(id);
        if (tagsChoice === 'drop') return;
      }
      const from = tokens.length;
      for (const t of s.toks) {
        tokens.push(t.text);
        if (WORDY.test(t.text)) words += 1;
        if (/[.!?]["'”’)]*$/.test(t.text)) {
          sentences.push({ from: sentenceFrom, to: tokens.length });
          sentenceFrom = tokens.length;
        }
      }
      const q = s.quote >= 0 ? quotes[baseQuote + s.quote] : undefined;
      const speakerId = q ? q.speakerId ?? q.suggested : undefined;
      scene.segments.push({
        id,
        kind: s.quote >= 0 ? 'speech' : 'narration',
        ...(speakerId ? { speakerId } : {}),
        ...(q && (q.unsure || (!q.speakerId && q.suggested)) ? { unsure: true } : {}),
        ...(tag ? { tag: true } : {}),
        from,
        to: tokens.length,
        src
      });
    });
    if (sentenceFrom < tokens.length) {
      sentences.push({ from: sentenceFrom, to: tokens.length });
      sentenceFrom = tokens.length;
    }
    if (scene.segments.length) scenes.push(scene);
  });

  return { ...(title ? { title } : {}), tokens, sentences, scenes, tags, words, quotes, lines };
}

/** The source as plain text: each scene's words, speech in straight quotes, scenes apart with "* * *". */
export const sourceScript = (src: SourceBook): string =>
  src.scenes
    .map((s) =>
      s.segments
        .map((g) => {
          const text = src.tokens.slice(g.from, g.to).join(' ');
          return g.kind === 'speech' ? `"${text}"` : text;
        })
        .join(' ')
    )
    .join('\n\n* * *\n\n');

/** The source's identity (its words, scenes and speakers): an edit after Confirm changes it. */
export const sourceHashOf = (src: SourceBook): string =>
  hash16(`${src.title ?? ''}\u0000${sourceScript(src)}\u0000${src.scenes.map((s) => s.segments.map((g) => g.speakerId ?? '').join(',')).join('|')}`);

// ── What is left to check ────────────────────────────────────────────────────

/** One word the family still has to look at (an unclear or cut-off word on a line nobody checked). */
export interface WordToCheck {
  photoId: string;
  lineId: string;
  /** Index into the line's unclear words; -1 for a cut-off line with no unclear word. */
  index: number;
  why: 'cut_off' | 'faint' | 'smudged';
}

/** Every word left to check, in story order. */
export const wordsToCheck = (book: HandmadeBook): WordToCheck[] => {
  const out: WordToCheck[] = [];
  for (const p of storyPhotos(book)) {
    if (p.read?.status !== 'ready') continue;
    for (const line of p.read.lines) {
      if (line.checked || line.kind === 'break') continue;
      const unclear = line.unclear ?? [];
      unclear.forEach((u, index) => out.push({ photoId: p.id, lineId: line.id, index, why: u.why }));
      if (line.cut && !unclear.some((u) => u.why === 'cut_off')) out.push({ photoId: p.id, lineId: line.id, index: -1, why: 'cut_off' });
    }
  }
  return out;
};

/** Speech tags in the book (what "Keep every word" off would leave out). */
export const tagCount = (book: HandmadeBook): number => buildSource(book, { tags: 'keep' }).tags.length;

/** Every spelling the tidy would change, in story order. */
export const tidyList = (book: HandmadeBook): { photoId: string; lineId: string; before: string; after: string }[] => {
  const out: { photoId: string; lineId: string; before: string; after: string }[] = [];
  for (const p of storyPhotos(book)) {
    for (const line of p.read?.status === 'ready' ? p.read.lines : []) {
      if (line.edited) continue;
      for (const c of tidyChanges(line.text, line.tidy)) out.push({ photoId: p.id, lineId: line.id, ...c });
    }
  }
  return out;
};

/** Each story page's words as the comic will use them (title and page-turn lines left out), in story order. */
export const pageTextsOf = (book: HandmadeBook, spelling: BookText['spelling'] = book.text?.spelling ?? 'as_written'): { photoId: string; page: number; text: string }[] => {
  const titles = new Set<string>();
  const src = buildSource(book, { spelling });
  for (const [key, m] of Object.entries(src.lines)) if (m.title) titles.add(key);
  return storyPhotos(book).map((p, i) => ({
    photoId: p.id,
    page: i + 1,
    text: (p.read?.status === 'ready' ? p.read.lines : [])
      .filter((l) => l.kind !== 'break' && !titles.has(`${p.id}:${l.id}`) && !isBreakText(l.text))
      .map((l) => lineTextFor(l, spelling))
      .join('\n')
  }));
};
