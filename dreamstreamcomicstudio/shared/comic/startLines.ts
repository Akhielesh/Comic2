// The start of a comic in words (docs/features/simple-creation.md § Make my comic). New comic keeps one idea: the
// person's own words, then the labelled lines its chips stand for ("Format: 8-page manga.", "Feel: Funny.", "Look: Retro
// pop."), the convention the Library and Chat already write (originalLooks.ts, chatComicLink.ts). This is the one reader
// of that idea on both sides: New comic shows the words in the box and the lines as chips, and the first turn sets the
// comic up from the same lines (server simpleStart.ts), so a chip is what the comic becomes, not a hint a model may miss.
//
// What the words themselves ask for ("a 12-page manga about …", "keep it funny", a script with PAGE 1 to PAGE 6) is read
// too, conservatively: a story about someone who reads manga asks for nothing. A line always wins over the words. The one
// thing asked instead of decided is the length: words that come to ask for another page count than the one picked
// (lengthAsks), where New comic says so and sends the words' own count unless the person answers.
// Pure: no I/O.

import { bookShapeFor, pagesWords, type BookShape } from './bookShape.js';
import { DEFAULT_FORMAT, type AspectRatio, type ComicKind } from './doc.js';
import { GROWN_LENGTHS, lengthWordOf, statedPageCount, youngAsk } from './draftLength.js';
import { splitIdea, valueOf, type StartLines } from './ideaLines.js';
import { STYLE_PRESETS, getStylePreset, isGrimForKids } from './stylePresets.js';

// ── What can be picked ──────────────────────────────────────────────────────────────────────────

export interface StartKind {
  kind: ComicKind;
  label: string;
  /** What it is, in a few words. */
  line: string;
  /** The words its Format line says. */
  words: string;
  /** The page it is drawn on. */
  aspect: AspectRatio;
  rtl?: true;
}

export const START_KINDS: readonly StartKind[] = [
  { kind: 'strip', label: 'Strip', line: 'One row, one joke', words: 'strip', aspect: '4:1' },
  { kind: 'comic', label: 'Comic', line: 'Panels and balloons', words: 'comic', aspect: DEFAULT_FORMAT.pageAspect },
  { kind: 'manga', label: 'Manga', line: 'Reads right to left', words: 'manga', aspect: DEFAULT_FORMAT.pageAspect, rtl: true },
  { kind: 'webtoon', label: 'Webtoon', line: 'One long scroll', words: 'webtoon', aspect: '9:16' },
  { kind: 'storybook', label: 'Picture book', line: 'Big pictures, few words', words: 'picture book', aspect: '3:4' }
];
export const startKind = (kind: ComicKind): StartKind => START_KINDS.find((k) => k.kind === kind) ?? START_KINDS[1];

/** The lengths New comic offers a grown-up; a kids book offers its own three (bookShape.ts). */
export const START_LENGTHS: readonly number[] = [1, 4, 6, 8, 12, 24];

export type StartFeelId = 'funny' | 'cozy' | 'exciting' | 'mysterious' | 'spooky' | 'romantic' | 'dramatic' | 'quiet';
export interface StartFeel {
  id: StartFeelId;
  label: string;
  line: string;
  /** What the brief's tone says (stylePresets.ts ranks the looks by these words). */
  tone: string;
  /** Left out of a young creator's or a kids book's choices. */
  grown?: true;
}
export const START_FEELS: readonly StartFeel[] = [
  { id: 'funny', label: 'Funny', line: 'Jokes and good timing', tone: 'Funny' },
  { id: 'cozy', label: 'Cozy', line: 'Warm and gentle', tone: 'Cozy and warm' },
  { id: 'exciting', label: 'Exciting', line: 'Big moves, big stakes', tone: 'Exciting adventure' },
  { id: 'mysterious', label: 'Mysterious', line: 'Clues and secrets', tone: 'Mystery' },
  { id: 'spooky', label: 'Spooky', line: 'Chills in the dark', tone: 'Spooky', grown: true },
  { id: 'romantic', label: 'Romantic', line: 'Two hearts, one story', tone: 'Romantic', grown: true },
  { id: 'dramatic', label: 'Dramatic', line: 'High feelings', tone: 'Dramatic', grown: true },
  { id: 'quiet', label: 'Quiet', line: 'Slow and thoughtful', tone: 'Quiet and introspective' }
];
export const startFeel = (id: StartFeelId | undefined): StartFeel | undefined => START_FEELS.find((f) => f.id === id);

// ── The lines ───────────────────────────────────────────────────────────────────────────────────

export { joinIdea, splitIdea, type StartLineKey, type StartLines } from './ideaLines.js';

// ── Reading a line ──────────────────────────────────────────────────────────────────────────────

export interface StartFormat {
  kind?: ComicKind;
  pages?: number;
  landscape?: boolean;
  /** The line names a reading direction (else the kind's own). */
  rtl?: boolean;
}
const kindNamed = (text: string): ComicKind | undefined =>
  /\b(?:picture[- ]?book|story[- ]?book)\b/i.test(text)
    ? 'storybook'
    : /\bwebtoon\b/i.test(text)
      ? 'webtoon'
      : /\bmanga\b/i.test(text)
        ? 'manga'
        : /\bstrip\b/i.test(text)
          ? 'strip'
          : /\b(?:comic|graphic novel)\b/i.test(text)
            ? 'comic'
            : undefined;

/** What a Format line says ("Format: 8-page manga, portrait, right to left.", Chat's "Format: Storybook, 6 pages"). */
export const formatOfLine = (line: string | undefined): StartFormat => {
  const text = valueOf(line);
  if (!text) return {};
  const pages = Number(/\b(\d{1,3})[- ]pages?\b/i.exec(text)?.[1]);
  const kind = kindNamed(text);
  return {
    ...(kind ? { kind } : {}),
    ...(pages > 0 ? { pages } : {}),
    ...(/\blandscape\b/i.test(text) ? { landscape: true } : /\bportrait\b/i.test(text) ? { landscape: false } : {}),
    ...(/\bright to left\b/i.test(text) ? { rtl: true } : /\bleft to right\b/i.test(text) ? { rtl: false } : {})
  };
};

/** The Format line for a pick, or undefined when it says nothing. The page's own shape words stay while the kind does. */
export const formatLine = (f: StartFormat): string | undefined => {
  if (!f.kind && !f.pages) return undefined;
  const head = f.kind ? `${f.pages ? `${f.pages}-page ` : ''}${startKind(f.kind).words}` : f.pages === 1 ? '1 page' : `${f.pages} pages`;
  const shape = f.landscape === undefined ? '' : f.landscape ? ', landscape' : ', portrait';
  const way = f.rtl === undefined ? '' : f.rtl ? ', right to left' : ', left to right';
  return `Format: ${head}${f.kind ? `${shape}${way}` : ''}.`;
};

/** The lines with another kind (undefined: You decide). A new kind brings its own page: a Library page plan goes. */
export const withKind = (lines: StartLines, kind: ComicKind | undefined): StartLines => {
  const was = formatOfLine(lines.format);
  if (was.kind === kind) return lines;
  const { format: _format, layout: _layout, shape: _shape, design: _design, ...rest } = lines;
  const format = formatLine({ kind, pages: was.pages });
  return { ...rest, ...(format ? { format } : {}) };
};
/** The lines with another page count (undefined: You decide). */
export const withPages = (lines: StartLines, pages: number | undefined): StartLines => {
  const { format: _format, ...rest } = lines;
  const { pages: _pages, ...was } = formatOfLine(lines.format);
  const format = formatLine({ ...was, ...(pages ? { pages } : {}) });
  return { ...rest, ...(format ? { format } : {}) };
};
export const withFeel = (lines: StartLines, id: StartFeelId | undefined): StartLines => {
  const { feel: _feel, ...rest } = lines;
  const feel = startFeel(id);
  return { ...rest, ...(feel ? { feel: `Feel: ${feel.label}.` } : {}) };
};
/** The lines with another look, by its preset (undefined: You decide). */
export const withLook = (lines: StartLines, presetId: string | undefined): StartLines => {
  const { look: _look, art: _art, ...rest } = lines;
  const preset = getStylePreset(presetId);
  return { ...rest, ...(preset ? { look: `Look: ${preset.name}.` } : {}) };
};

const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}+]+/gu, ' ').trim();
export const presetNamed = (name: string): string | undefined => {
  const key = plain(name);
  return key ? STYLE_PRESETS.find((p) => plain(p.name) === key)?.id : undefined;
};

export interface StartLook {
  /** One of the studio's looks. */
  presetId?: string;
  name: string;
  /** Any other look, in the line's own words. */
  spec?: string;
}
/** What a Look or Art direction line names: one of the studio's looks, or a look in words. */
export const lookOfLines = (lines: StartLines): StartLook | undefined => {
  const text = valueOf(lines.art ?? lines.look).slice(0, 1200);
  if (!text) return undefined;
  const whole = presetNamed(text);
  if (whole) return { presetId: whole, name: getStylePreset(whole)!.name };
  const [head, ...tail] = text.split(/(?<=[.!?])\s+/);
  const name = head.replace(/[.!?]+$/, '').trim().slice(0, 100);
  const rest = tail.join(' ').trim();
  const named = presetNamed(name);
  // The studio's look, spelled out (a Studio path's preset): the preset. Another look that shares its name (a Library
  // book's own ligne claire) is that look, in its own words.
  if (named && (!rest || plain(rest) === plain(getStylePreset(named)!.spec))) return { presetId: named, name: getStylePreset(named)!.name };
  return { name, spec: text };
};

// ── Reading the words ───────────────────────────────────────────────────────────────────────────

/** What the person says comes first or last; a long script's middle is story. */
const WORDS_READ = 4000;
const NOUNS: readonly [ComicKind, string][] = [
  ['storybook', '(?:picture ?book|story ?book)'],
  ['webtoon', 'webtoon'],
  ['manga', 'manga'],
  ['strip', '(?:comic strip|newspaper strip|gag strip|(?:3|4|three|four) panel (?:comic|gag|strip))'],
  ['comic', '(?:comic book|graphic novel)']
];
// Someone in the story who reads, finds or draws one asks for nothing.
const NOT_ASKED =
  /\b(?:reads?|reading|found|finds?|finding|draws|drew|drawing|loves?|likes?|buys?|bought|steals?|stole|writes|wrote|writing|inside|holding|holds?|owns?|collects?|collecting|obsessed with|about) (?:(?:a|an|his|her|their|the|some|old|new|rare|lost) )*(?:[a-z']+ )?$/;
const KIND_RES = NOUNS.map(
  ([kind, noun]) =>
    [
      kind,
      new RegExp(
        `((?:^|[.!?,;:(\\n] ?|\\b(?:a|an|as|into|my|our|one|make|this|another|page|short|long|new) )(?:[a-z0-9']+ ){0,3}?)${noun}s?\\b(?! (?:artist|artists|shop|store|cafe|club|clubs|fan|fans|editor|author|convention|collection|collector|character|hero|page|pages|panel))`,
        'g'
      )
    ] as const
);
const squash = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/"[^"\n]*\s[^"\n]*"|“[^”\n]*\s[^”\n]*”/g, ' ')
    .replace(/[-‐‑–—]/g, ' ')
    .replace(/[^\S\n]+/g, ' ');

/** The kind the words ask for ("a 12-page manga about …", "turn this into a picture book"), or undefined. */
export const kindAsked = (words: string): ComicKind | undefined => {
  const t = squash(words.slice(0, WORDS_READ));
  let hit: ComicKind | undefined;
  let at = -1;
  for (const [kind, re] of KIND_RES) {
    for (const m of t.matchAll(re)) {
      const start = (m.index ?? 0) + m[1].length;
      const end = (m.index ?? 0) + m[0].length;
      if (end > at && !NOT_ASKED.test(t.slice(Math.max(0, start - 60), start))) {
        at = end;
        hit = kind;
      }
    }
  }
  return hit;
};

const FEEL_WORDS: readonly [StartFeelId, string, string?][] = [
  ['funny', '(?:funny|silly|hilarious|goofy)', 'comedy'],
  ['cozy', '(?:cozy|cosy|heartwarming|wholesome|gentle)'],
  ['exciting', '(?:exciting|action packed|thrilling|adventurous)', 'adventure'],
  ['mysterious', '(?:mysterious)', '(?:murder )?mystery'],
  ['spooky', '(?:spooky|scary|creepy|eerie|horror)', '(?:horror|ghost story)'],
  ['romantic', '(?:romantic)', '(?:romance|love story|rom com)'],
  ['dramatic', '(?:dramatic|tragic)', '(?:drama|tragedy)'],
  ['quiet', '(?:quiet|melancholy|melancholic|wistful|reflective)']
];
const BOOK_NOUN = '(?:comics?|stor(?:y|ies)|tales?|strips?|manga|webtoons?|books?|storybooks?|graphic novel|adventures?|reads?)';
const OPENING = "(?:^|[.!?,;:(\\n] ?|\\b(?:a|an|and|very|really|super|short|long|my|this|page) )";
const FEEL_RES = FEEL_WORDS.map(
  ([id, adj, noun]) =>
    [
      id,
      new RegExp(
        [
          `${OPENING}${adj}(?:,? (?:and )?[a-z0-9']+){0,3}? ${BOOK_NOUN}\\b`,
          `\\b(?:make|keep) (?:it|this|the (?:comic|story|book)) (?:[a-z']+ ){0,2}?${adj}\\b`,
          `\\b(?:it|this|the (?:comic|story|book|tone|mood)) (?:should be|is|to be) (?:[a-z']+ ){0,2}?${adj}(?=$|[\\n.,;!?]| and\\b| but\\b)`,
          `\\bsomething (?:[a-z']+ ){0,1}?${adj}\\b`,
          ...(noun ? [`${OPENING}(?:[a-z0-9']+ ){0,2}?${noun}(?=$|[\\n.,;:!?]| (?:about|for|set|where|in|with|comic|manga|strip|webtoon|story)\\b)`] : [])
        ].join('|'),
        'g'
      )
    ] as const
);
/** How the words ask the story to feel ("a funny comic about …", "keep it spooky"), or undefined. */
export const feelAsked = (words: string): StartFeelId | undefined => {
  const t = squash(words.slice(0, WORDS_READ));
  let hit: StartFeelId | undefined;
  let at = Number.POSITIVE_INFINITY;
  // The first one said leads ("a funny, quiet story" is funny first).
  for (const [id, re] of FEEL_RES) {
    for (const m of t.matchAll(re)) {
      if ((m.index ?? 0) < at) {
        at = m.index ?? 0;
        hit = id;
      }
      break;
    }
  }
  return hit;
};

const SCRIPT_PAGE_RE = /^[ \t]*(?:[#*_]+[ \t]*)?page[ \t]+(\d{1,3})\b(?![ \t]*(?:of|\/)[ \t]*\d)/gim;
/** A pasted script's own page count: its PAGE 1, PAGE 2 … headings, counted from one with none missing. */
export const scriptPages = (words: string): number | undefined => {
  const seen = new Set<number>();
  for (const m of words.matchAll(SCRIPT_PAGE_RE)) seen.add(Number(m[1]));
  if (seen.size < 2) return undefined;
  for (let n = 1; n <= seen.size; n += 1) if (!seen.has(n)) return undefined;
  return seen.size;
};

/** A page count the words ask for. */
export interface PagesWritten {
  /** As it was written, in figures: "15 pages", "15 to 20 pages". */
  text: string;
  /** What it comes to, within the limits: the count, a range's middle, the first of two ("8 or 10 pages"). */
  pages: number;
  /** A range's two ends. */
  from?: number;
  to?: number;
  /** The most this comic can have, when the words ask for more. */
  limit?: number;
  /** Counted from a pasted script's own PAGE headings. */
  script?: true;
}

const COUNT_TOKEN = '(\\d{1,3}|(?:twenty|thirty)[ -][a-z]+|[a-z]+)';
const RANGE_RE = new RegExp(`\\b(between\\s+)?${COUNT_TOKEN}\\s*([-‐‑–—]|to|or|and)\\s*${COUNT_TOKEN}([ ‐‑-]pages?\\b)`, 'gi');
const countOf = (token: string): number | undefined => (/^\d/.test(token) ? Number(token) : statedPageCount(`make it ${token} pages`));

/**
 * The page count the words ask for, before any limit ("a 15-page comic", "15 to 20 pages", a script's own pages), or
 * undefined. A range is read by the same rules as one count (draftLength.ts statedPageCount): it asks only where a count
 * in its place would.
 */
const pagesAsked = (words: string): (Omit<PagesWritten, 'limit'> & { pages: number }) | undefined => {
  const ranges: { from: number; to: number; pages: number; way: string }[] = [];
  const flat = words.slice(0, WORDS_READ).replace(RANGE_RE, (whole: string, between: string | undefined, a: string, way: string, b: string, tail: string) => {
    if ((way.toLowerCase() === 'and') !== !!between) return whole;
    const [one, two] = [countOf(a), countOf(b)];
    if (!one || !two || one === two) return whole;
    const either = way.toLowerCase() === 'or';
    const pages = either ? one : Math.round((one + two) / 2);
    ranges.push({ from: Math.min(one, two), to: Math.max(one, two), pages, way: either ? `${one} or ${two}` : `${Math.min(one, two)} to ${Math.max(one, two)}` });
    return `${pages}${tail}`;
  });
  const pages = statedPageCount(flat);
  if (pages) {
    const range = ranges.filter((r) => r.pages === pages).pop();
    return range ? { text: `${range.way} pages`, pages, from: range.from, to: range.to } : { text: pagesWords(pages), pages };
  }
  const script = scriptPages(words);
  return script ? { text: pagesWords(script), pages: script, script: true } : undefined;
};

// ── The start, whole ────────────────────────────────────────────────────────────────────────────

export interface StartRead {
  words: string;
  lines: StartLines;
  /** What the lines choose. */
  picked: StartFormat & { feel?: StartFeelId; look?: StartLook };
  /** What the words ask for (never repeated by a pick). */
  said: { kind?: ComicKind; pages?: number; feel?: StartFeelId };
  /** The page count written in the words, when there is one (a length word, "a short story", is only in `said`). */
  wrote?: PagesWritten;
  /** The kids book this start makes, when the reader is young (null: a grown-up book). */
  shape: BookShape | null;
}

export interface StartReadOptions {
  young?: boolean;
  maxPages?: number;
}

/** The whole start: the words, the picks, what the words ask for, and the kids book when that is the reader. */
export const readStart = (idea: string, opts: StartReadOptions = {}): StartRead => {
  const { words, lines } = splitIdea(idea);
  const max = Math.max(1, opts.maxPages ?? Number.POSITIVE_INFINITY);
  const clamp = (n: number | undefined) => (n && n > 0 ? Math.min(max, youngAsk(n, opts.young)) : undefined);
  const shape = bookShapeFor({ brief: { title: '', notes: [] }, format: DEFAULT_FORMAT }, opts.young ? 'young' : undefined, words.slice(0, WORDS_READ), { young: opts.young, maxPages: opts.maxPages });
  const line = formatOfLine(lines.format);
  const feel = START_FEELS.find((f) => plain(f.label) === plain(valueOf(lines.feel)))?.id;
  const look = lookOfLines(lines);
  const pages = clamp(line.pages);
  const forReader = shape?.source === 'words' ? shape : null;
  // A kids book's own kind words are read by its shape ("a comic for my 5-year-old" is still a picture book).
  const asked = kindAsked(words);
  const kind = forReader && asked !== 'webtoon' && asked !== 'strip' ? forReader.kind : asked;
  const lengths = shape?.lengths ?? GROWN_LENGTHS;
  const word = lengthWordOf(words.slice(0, WORDS_READ));
  const asks = pagesAsked(words);
  const fits = clamp(asks?.pages);
  const wrote: PagesWritten | undefined = asks && fits ? { ...asks, pages: fits, ...(fits < asks.pages ? { limit: fits } : {}) } : undefined;
  const length = wrote?.pages ?? (word ? clamp(word === 'short' ? lengths[0] : lengths[2]) : forReader ? clamp(forReader.pages) : undefined);
  const mood = feelAsked(words);
  return {
    words,
    lines,
    picked: { ...line, ...(pages ? { pages } : {}), ...(feel ? { feel } : {}), ...(look ? { look } : {}) },
    said: { ...(kind ? { kind } : {}), ...(length ? { pages: length } : {}), ...(mood ? { feel: mood } : {}) },
    ...(wrote ? { wrote } : {}),
    shape
  };
};

/**
 * The words ask for another length than the one picked, and nobody has said which. `known` is the count the words asked
 * for (PagesWritten.text) when the length was last picked: that pick was made with it in view, so it is the answer. A pick
 * inside a written range agrees with it.
 */
export const lengthAsks = (read: Pick<StartRead, 'picked' | 'wrote'>, known?: string): boolean => {
  const { wrote } = read;
  const picked = read.picked.pages;
  if (!wrote || !picked || picked === wrote.pages || known === wrote.text) return false;
  return !(wrote.from && wrote.to && picked >= wrote.from && picked <= wrote.to);
};

/** What New comic says under the Length choice: the question (`use`: the words' count, then the pick), a limit, a range. */
export interface LengthNote {
  text: string;
  use?: readonly [number, number];
}
export const lengthNote = (read: Pick<StartRead, 'picked' | 'wrote'>, known?: string): LengthNote | null => {
  const { wrote } = read;
  if (!wrote) return null;
  const said = `${wrote.script ? 'Your script has' : 'You wrote'} ${wrote.text}.${wrote.limit ? ` Your comic can have up to ${wrote.limit}.` : ''}`;
  if (lengthAsks(read, known)) return { text: `${said} Use ${wrote.pages} or ${read.picked.pages}?`, use: [wrote.pages, read.picked.pages!] };
  if (read.picked.pages) return null;
  return wrote.limit ? { text: said } : wrote.from ? { text: `${said} We’ll make ${wrote.pages}.` } : null;
};

/** The looks offered to this reader: a kids book leaves the grim ones out (still there when named in words). */
export const startLooks = (kids: boolean): readonly { id: string; name: string }[] => STYLE_PRESETS.filter((p) => !kids || !isGrimForKids(p.id)).map((p) => ({ id: p.id, name: p.name }));
export const startFeels = (kids: boolean): readonly StartFeel[] => (kids ? START_FEELS.filter((f) => !f.grown) : START_FEELS);
/** The lengths offered: a kids book's own three, else the grown-up list, with the current one always among them. */
export const startLengths = (shape: Pick<BookShape, 'lengths'> | null, maxPages: number, current?: number): number[] =>
  [...new Set([...(shape ? shape.lengths : START_LENGTHS), ...(current ? [current] : [])])].filter((n) => n >= 1 && n <= maxPages).sort((a, b) => a - b);

// ── What this person usually makes ──────────────────────────────────────────────────────────────

/** The kind and look somebody saved with "Remember for my next comics" (creatorPrefs.ts), as picks a new comic opens with. */
export interface StartUsual {
  kind?: ComicKind;
  /** The Look line it stands for. */
  look?: string;
}
export const usualOf = (rows: readonly { content: string }[]): StartUsual => {
  const usual: StartUsual = {};
  for (const { content } of rows) {
    const [, about, rest] = /^Comic (look|format):\s*(.+)$/i.exec(content.trim()) ?? [];
    if (!rest) continue;
    if (about.toLowerCase() === 'format') {
      const kind = kindNamed(rest.split('·')[0]);
      if (kind) usual.kind = kind;
      continue;
    }
    const preset = getStylePreset(/\(preset ([a-z0-9_-]+)\)\s*$/i.exec(rest)?.[1]);
    const name = (preset?.name ?? rest.replace(/\s*\(preset [^)]*\)\s*$/i, '')).trim();
    if (name) usual.look = `Look: ${name.replace(/\.+$/, '')}.`;
  }
  return usual;
};
