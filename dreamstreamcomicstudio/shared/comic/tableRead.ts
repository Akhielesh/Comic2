// Table read (owner decision 23; docs/features/table-read.md): the cast reads the finished script aloud. Pure, shared by
// the server (which records it) and the client (which offers, prices and plays it).
//
// - The script: the cover's title and tagline, the Meet the cast plate when the book shows it, then every planned page
//   in page order, its panels in the visual reading order (readingOrder.ts panelReadingOrder, the order Guided View and
//   Read to me walk), each panel's lines as written. `scriptLinesOfPage` is the one per-page walk: Read to me's
//   narrationScript (immersive/narration.ts) builds on it too, so the reader and the recording never disagree.
// - The cast: a narrator for titles, captions and sound effects, and one distinct voice per speaking character, picked
//   from the provider's prebuilt voices by the character's own words (age, gender, kind) and a hash of their id, so a
//   character keeps their voice from run to run. The person's choice (TableReadState.cast) always wins.
// - Each line is acted: whispers whispered, shouts shouted, thoughts inward, the panel's mood and the character's way of
//   talking (Character.voice) folded into one short direction.
// - A recorded line is current while its hash (words, kind, voice, direction, language) still matches. Anything else is
//   "changed" and is re-recorded (only it) after the person approves the cost.
//
// Privacy: nothing here logs or sends anything; the server sends a line's words and direction to the voice provider
// only inside an approved recording.

import type { ComicDoc, Line, LineKind, Page } from './doc.js';
import { castPageShown, castPlateMembers } from './finish.js';
import { hashString, stableStringify } from './hash.js';
import { i18nOf, localizeDoc } from './i18n.js';
import { sameLanguage } from './languages.js';
import { panelBoxesFor } from './pageGeometry.js';
import { panelReadingOrder } from './readingOrder.js';

export * from './tableReadState.js';
import { NARRATOR, NARRATOR_VOICE, VOICE_CHOICES, type TableReadPatch, type TableReadRun } from './tableReadState.js';

/** How a voice sits: its range, and whether it reads young, grown or older (casting hints, never shown). */
export interface TableReadVoice {
  id: string;
  /** Two plain words the person reads ("bright, airy"). */
  words: string;
  range: 'higher' | 'lower';
  age: 'young' | 'adult' | 'older';
}

/**
 * The provider's prebuilt voices (Gemini text-to-speech, its 30 named voices), each with two plain words: the provider's
 * own one-word character first. The ids are the provider's names: they are stored on the doc, never shown.
 */
export const TABLE_READ_VOICES: readonly TableReadVoice[] = [
  { id: 'Zephyr', words: 'bright, airy', range: 'higher', age: 'young' },
  { id: 'Puck', words: 'upbeat, playful', range: 'lower', age: 'young' },
  { id: 'Charon', words: 'steady, informative', range: 'lower', age: 'older' },
  { id: 'Kore', words: 'firm, confident', range: 'higher', age: 'adult' },
  { id: 'Fenrir', words: 'excitable, quick', range: 'lower', age: 'young' },
  { id: 'Leda', words: 'youthful, light', range: 'higher', age: 'young' },
  { id: 'Orus', words: 'firm, grounded', range: 'lower', age: 'adult' },
  { id: 'Aoede', words: 'breezy, easy', range: 'higher', age: 'adult' },
  { id: 'Callirrhoe', words: 'easy-going, relaxed', range: 'higher', age: 'adult' },
  { id: 'Autonoe', words: 'bright, lively', range: 'higher', age: 'young' },
  { id: 'Enceladus', words: 'breathy, soft', range: 'lower', age: 'adult' },
  { id: 'Iapetus', words: 'clear, plain', range: 'lower', age: 'adult' },
  { id: 'Umbriel', words: 'easy-going, mellow', range: 'lower', age: 'adult' },
  { id: 'Algieba', words: 'smooth, rich', range: 'lower', age: 'adult' },
  { id: 'Despina', words: 'smooth, gentle', range: 'higher', age: 'adult' },
  { id: 'Erinome', words: 'clear, precise', range: 'higher', age: 'adult' },
  { id: 'Algenib', words: 'gravelly, rough', range: 'lower', age: 'older' },
  { id: 'Rasalgethi', words: 'measured, informative', range: 'lower', age: 'older' },
  { id: 'Laomedeia', words: 'upbeat, cheerful', range: 'higher', age: 'young' },
  { id: 'Achernar', words: 'soft, tender', range: 'higher', age: 'adult' },
  { id: 'Alnilam', words: 'firm, strong', range: 'lower', age: 'adult' },
  { id: 'Schedar', words: 'even, calm', range: 'lower', age: 'adult' },
  { id: 'Gacrux', words: 'mature, wise', range: 'higher', age: 'older' },
  { id: 'Pulcherrima', words: 'forward, bold', range: 'higher', age: 'adult' },
  { id: 'Achird', words: 'friendly, warm', range: 'lower', age: 'adult' },
  { id: 'Zubenelgenubi', words: 'casual, laid-back', range: 'lower', age: 'adult' },
  { id: 'Vindemiatrix', words: 'gentle, kind', range: 'higher', age: 'older' },
  { id: 'Sadachbia', words: 'lively, bright', range: 'lower', age: 'young' },
  { id: 'Sadaltager', words: 'knowing, thoughtful', range: 'lower', age: 'older' },
  { id: 'Sulafat', words: 'warm, calm', range: 'higher', age: 'adult' }
];

const VOICE_BY_ID = new Map(TABLE_READ_VOICES.map((v) => [v.id, v]));
export const tableReadVoice = (id: unknown): TableReadVoice | undefined => (typeof id === 'string' ? VOICE_BY_ID.get(id) : undefined);


/** Why nothing can record a table read for this person (caps.tableReadKey false; the server's refusal says the same). */
export const NO_KEY_GOVERNED = 'The voice cast isn’t available right now. Read to me still reads your comic aloud with this device’s voice, free.';
export const NO_KEY_OWN = 'A Table read needs a Gemini key: add yours in Settings → API keys. Read to me still reads your comic aloud with this device’s voice, free.';

// ── The script ───────────────────────────────────────────────────────────────────────────────────────────────────────

const clean = (t: string | undefined) => (t || '').replace(/\s+/g, ' ').trim();

/** One line of a page as it is read aloud (the shared walk behind Read to me and the Table read). */
export interface PageScriptLine {
  panelIndex: number;
  line: Line;
  text: string;
  /** Captions and sound effects belong to the narrator: no speaker. */
  speakerId?: string;
}

/** A page's lines in reading order: panels in visual reading order, each panel's lines as written; empty lines dropped. */
export const scriptLinesOfPage = (doc: ComicDoc, page: Page, opts: { skipSfx?: boolean } = {}): PageScriptLine[] => {
  const boxes = panelBoxesFor(doc, page);
  const out: PageScriptLine[] = [];
  for (const panelIndex of panelReadingOrder(boxes, page.panels.length, doc.format.readingDirection === 'rtl')) {
    const panel = page.panels[panelIndex];
    if (!panel) continue;
    for (const line of panel.lines) {
      const text = clean(line.text);
      if (!text) continue;
      if (line.kind === 'sfx' && opts.skipSfx) continue;
      const entry: PageScriptLine = { panelIndex, line, text };
      if (line.speakerId && line.kind !== 'caption' && line.kind !== 'sfx') entry.speakerId = line.speakerId;
      out.push(entry);
    }
  }
  return out;
};

export type TableReadKind = 'title' | 'tagline' | LineKind;

/** One line of the table read. */
export interface TableReadLine {
  /** The line id; 'title', 'tagline' or 'cast' for the cover and the Meet the cast plate. */
  key: string;
  kind: TableReadKind;
  text: string;
  /** Who reads it: a character id, or NARRATOR. */
  reader: string;
  /** The line's own language when it differs from the edition's (an untranslated line). */
  lang?: string;
  pageId?: string;
  pageN?: number;
  /** How it is acted (one short sentence, English: the provider reads directions in English). */
  direction: string;
}

const clip = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t);

const KIND_DIRECTION: Partial<Record<TableReadKind, string>> = {
  title: 'Announce the title of the story, warmly, like the start of a reading',
  tagline: 'Read as the storyteller, inviting',
  caption: 'Narrate as the storyteller',
  sfx: 'Perform this sound effect vividly and briefly, as a sound, not a word read out',
  speech: 'Say',
  whisper: 'Whisper, quietly and close',
  shout: 'Shout, loud and urgent',
  thought: 'Say softly, as an inner thought'
};

/** The direction of one line: its kind, the panel's mood, and how the character talks. */
export const lineDirection = (kind: TableReadKind, mood?: string, manner?: string): string => {
  const parts = [KIND_DIRECTION[kind] ?? 'Say'];
  const m = clip(clean(mood), 60);
  if (m) parts.push(`the moment feels ${m}`);
  const w = clip(clean(manner), 80);
  if (w && kind !== 'caption' && kind !== 'sfx' && kind !== 'title' && kind !== 'tagline') parts.push(`speaking ${w}`);
  return parts.join('; ');
};

/** The whole table read of an edition (the source language when `lang` is the comic's own or absent). */
export const tableReadScript = (doc: ComicDoc, lang?: string): TableReadLine[] => {
  const source = doc.format.language || 'en';
  // The comic's own language however it is written ("en" / "en-US"): its script is the source's, as the server reads it.
  const edition = lang && !sameLanguage(lang, source) ? lang : source;
  const d = edition === source ? doc : localizeDoc(doc, edition);
  const out: TableReadLine[] = [];
  const title = clean(d.cover.title) || clean(d.brief.title);
  const tagline = clean(d.cover.tagline) || clean(d.brief.logline);
  if (title) out.push({ key: 'title', kind: 'title', text: title, reader: NARRATOR, direction: lineDirection('title') });
  if (tagline) out.push({ key: 'tagline', kind: 'tagline', text: tagline, reader: NARRATOR, direction: lineDirection('tagline') });
  if (castPageShown(d)) {
    const names = castPlateMembers(d).map((m) => m.name);
    if (names.length)
      out.push({ key: 'cast', kind: 'caption', text: `Meet the cast: ${names.join(', ')}.`, reader: NARRATOR, direction: lineDirection('caption'), ...(edition === 'en' ? {} : { lang: 'en' }) });
  }
  const manner = new Map(d.cast.map((c) => [c.id, c.voice] as const));
  for (const page of [...d.pages].sort((a, b) => a.n - b.n)) {
    for (const s of scriptLinesOfPage(d, page)) {
      const reader = s.speakerId && manner.has(s.speakerId) ? s.speakerId : NARRATOR;
      // A line someone says but nobody in the cast (an unknown speaker) is read by the narrator, as Read to me does.
      const kind: TableReadKind = reader === NARRATOR && s.line.kind !== 'sfx' && s.line.kind !== 'caption' ? 'caption' : s.line.kind;
      out.push({
        key: s.line.id,
        kind: s.line.kind,
        text: s.text,
        reader,
        ...(s.line.lang && s.line.lang !== edition ? { lang: s.line.lang } : {}),
        pageId: page.id,
        pageN: page.n,
        direction: lineDirection(kind, page.panels[s.panelIndex]?.mood, reader === NARRATOR ? undefined : manner.get(reader))
      });
    }
  }
  return out;
};

// ── Casting ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A number in [0, 1) from a string, stable across sessions and devices. */
const unit = (seed: string): number => parseInt(hashString(seed), 16) / 0x1_0000_0000;

const HIGHER_RE = /\b(girl|woman|women|lady|female|she|her|mother|mum|mom|grandma|grandmother|aunt|queen|princess|sister|daughter|witch|wife)\b/i;
const LOWER_RE = /\b(boy|man|men|gentleman|male|he|his|father|dad|grandpa|grandfather|uncle|king|prince|brother|son|wizard|husband)\b/i;
const YOUNG_RE = /\b(child|kid|baby|toddler|little|young|teen|teenage|girl|boy|puppy|kitten|duckling|cub|\d{1,2}\s*(?:-|\s)?(?:year|yr)s?\s*old)\b/i;
const OLDER_RE = /\b(old|elder|elderly|grand(?:ma|pa|mother|father)|ancient|aged|senior|wise)\b/i;

/** Which way a character's own words lean (no guess when they say nothing). */
export const castHints = (c: { look?: { age?: string; gender?: string; summary?: string; species?: string }; role?: string; kind?: string }): { range?: 'higher' | 'lower'; age?: 'young' | 'adult' | 'older' } => {
  const gender = `${c.look?.gender ?? ''}`;
  const words = `${gender} ${c.look?.summary ?? ''} ${c.role ?? ''}`;
  const ageWords = `${c.look?.age ?? ''} ${c.look?.summary ?? ''} ${c.role ?? ''}`;
  const range = HIGHER_RE.test(gender) ? 'higher' : LOWER_RE.test(gender) ? 'lower' : HIGHER_RE.test(words) && !LOWER_RE.test(words) ? 'higher' : LOWER_RE.test(words) && !HIGHER_RE.test(words) ? 'lower' : undefined;
  const ageNum = /\b(\d{1,3})\b/.exec(c.look?.age ?? '');
  const age = ageNum ? (Number(ageNum[1]) < 18 ? 'young' : Number(ageNum[1]) >= 60 ? 'older' : 'adult') : YOUNG_RE.test(ageWords) ? 'young' : OLDER_RE.test(ageWords) ? 'older' : undefined;
  return { ...(range ? { range } : {}), ...(age ? { age } : {}) };
};

/** One member of the table read's cast. */
export interface TableReadCastMember {
  /** NARRATOR or a character id. */
  id: string;
  name: string;
  voice: string;
  /** The person picked this voice (or it recorded); false: auto-cast, never stored yet. */
  chosen: boolean;
  /** How many lines they read in this script. */
  lines: number;
}

/**
 * Who reads the script: the narrator first, then each character with a line, in cast order. A stored voice wins; the
 * rest are cast from the voices nobody else has, matching the character's range and age where their words say so, then
 * by a hash of their id (stable: the same comic casts the same way on every device and every run).
 */
export const tableReadCast = (doc: ComicDoc, script: readonly TableReadLine[]): TableReadCastMember[] => {
  const counts = new Map<string, number>();
  for (const l of script) counts.set(l.reader, (counts.get(l.reader) ?? 0) + 1);
  const stored = doc.tableRead?.cast ?? {};
  const speakers = doc.cast.filter((c) => counts.has(c.id));
  const used = new Set<string>();
  for (const id of [NARRATOR, ...speakers.map((c) => c.id)]) if (tableReadVoice(stored[id])) used.add(stored[id]);
  const out: TableReadCastMember[] = [];
  const pick = (id: string, hints: ReturnType<typeof castHints>): string => {
    const free = TABLE_READ_VOICES.filter((v) => !used.has(v.id));
    const pool = free.length ? free : [...TABLE_READ_VOICES];
    const both = pool.filter((v) => (!hints.range || v.range === hints.range) && (!hints.age || v.age === hints.age));
    const ranged = pool.filter((v) => !hints.range || v.range === hints.range);
    const from = both.length ? both : ranged.length ? ranged : pool;
    return from[Math.floor(unit(`${doc.id}|${id}|voice`) * from.length)].id;
  };
  const narratorVoice = tableReadVoice(stored[NARRATOR])?.id ?? (used.has(NARRATOR_VOICE) ? pick(NARRATOR, { age: 'adult' }) : NARRATOR_VOICE);
  used.add(narratorVoice);
  out.push({ id: NARRATOR, name: 'Narrator', voice: narratorVoice, chosen: !!tableReadVoice(stored[NARRATOR]), lines: counts.get(NARRATOR) ?? 0 });
  for (const c of speakers) {
    const own = tableReadVoice(stored[c.id])?.id;
    const voice = own ?? pick(c.id, castHints(c));
    used.add(voice);
    out.push({ id: c.id, name: clean(c.name) || 'Someone', voice, chosen: !!own, lines: counts.get(c.id) ?? 0 });
  }
  return out;
};

/** The short list of voices offered for one cast member: their own first, then the closest free ones. */
export const voiceChoices = (member: TableReadCastMember, cast: readonly TableReadCastMember[], hints: ReturnType<typeof castHints> = {}): TableReadVoice[] => {
  const taken = new Set(cast.filter((m) => m.id !== member.id).map((m) => m.voice));
  const own = tableReadVoice(member.voice);
  const rest = TABLE_READ_VOICES.filter((v) => v.id !== member.voice && !taken.has(v.id));
  const score = (v: TableReadVoice) => (hints.range && v.range === hints.range ? 2 : 0) + (hints.age && v.age === hints.age ? 1 : 0);
  const ranked = [...rest].sort((a, b) => score(b) - score(a) || (unit(`${member.id}|${a.id}`) < unit(`${member.id}|${b.id}`) ? -1 : 1));
  return [...(own ? [own] : []), ...ranked].slice(0, VOICE_CHOICES);
};

// ── Hashes, status ───────────────────────────────────────────────────────────────────────────────────────────────────

/** The hash a recording of this line is valid for (its words, kind, reader's voice, direction and language). */
export const lineHash = (line: TableReadLine, voice: string, editionLang: string): string =>
  hashString(stableStringify({ t: line.text, k: line.kind, v: voice, d: line.direction, l: line.lang ?? editionLang }));

/** Seconds a line takes to read (about 150 words a minute; per character in scripts without spaces). */
export const lineSeconds = (text: string): number => {
  const t = clean(text);
  if (!t) return 0;
  const dense = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u.test(t);
  return Math.max(0.8, dense ? t.length / 5 : t.length / 14) + 0.3;
};

/** Where the table read of one edition stands. */
export interface TableReadStatus {
  lang: string;
  script: TableReadLine[];
  cast: TableReadCastMember[];
  /** Line key → the hash a current recording must carry. */
  hashes: Record<string, string>;
  /** Lines with a current recording. */
  current: string[];
  /** Lines recorded before but changed since (words, voice, direction). */
  changed: string[];
  /** Lines never recorded. */
  missing: string[];
  /** Seconds of the whole read, and of what is left to record. */
  seconds: number;
  pendingSeconds: number;
  run?: TableReadRun;
}

/** The voice that reads a line (its reader's, from the cast). */
export const voiceOfLine = (line: TableReadLine, cast: readonly TableReadCastMember[]): string =>
  cast.find((m) => m.id === line.reader)?.voice ?? cast[0]?.voice ?? NARRATOR_VOICE;

export const tableReadStatus = (doc: ComicDoc, lang?: string): TableReadStatus => {
  const source = doc.format.language || 'en';
  const editionLang = lang && !sameLanguage(lang, source) ? lang : source;
  const script = tableReadScript(doc, editionLang);
  const cast = tableReadCast(doc, script);
  const edition = doc.tableRead?.editions[editionLang];
  const hashes: Record<string, string> = {};
  const current: string[] = [];
  const changed: string[] = [];
  const missing: string[] = [];
  let seconds = 0;
  let pendingSeconds = 0;
  for (const line of script) {
    const h = lineHash(line, voiceOfLine(line, cast), editionLang);
    hashes[line.key] = h;
    const s = lineSeconds(line.text);
    seconds += s;
    const c = edition?.clips[line.key];
    if (c && c.hash === h) current.push(line.key);
    else {
      pendingSeconds += s;
      (c ? changed : missing).push(line.key);
    }
  }
  return { lang: editionLang, script, cast, hashes, current, changed, missing, seconds, pendingSeconds, ...(edition?.run ? { run: edition.run } : {}) };
};

/** A recording is under way for this edition (its lease still holds). */
export const tableReadRunning = (doc: Pick<ComicDoc, 'tableRead'>, lang: string, now = Date.now()): boolean => {
  const run = doc.tableRead?.editions[lang]?.run;
  return !!run && run.leaseUntil > now;
};

/** The story is final enough to read: the page plan is approved, or a page is drawn. */
export const tableReadOffered = (doc: Pick<ComicDoc, 'planStatus' | 'pages'>): boolean =>
  doc.pages.some((p) => p.panels.some((panel) => panel.lines.some((l) => clean(l.text)))) &&
  (doc.planStatus === 'approved' || doc.pages.some((p) => !!p.render.asset));

/** "about 6 minutes" / "under a minute". */
export const lengthWords = (seconds: number): string => {
  if (seconds < 60) return 'under a minute';
  const min = Math.round(seconds / 60);
  return `about ${min} ${min === 1 ? 'minute' : 'minutes'}`;
};

/** The work a quote prices: each line's text length (with its direction) and its expected seconds. */
export const pendingWork = (status: TableReadStatus, keys?: readonly string[]): { chars: number; seconds: number }[] => {
  const want = keys ? new Set(keys) : new Set([...status.changed, ...status.missing]);
  return status.script.filter((l) => want.has(l.key)).map((l) => ({ chars: l.text.length + l.direction.length, seconds: lineSeconds(l.text) }));
};

/**
 * Recordings nothing reads any more: the clips of lines gone from an edition's script (a line deleted, a tagline
 * cleared, a line moved to another speaker keeps its key and is only "changed"), and every clip of an edition the comic
 * no longer has. Lines on trashed pages keep theirs (a restored page finds them). An edition still recording is left
 * alone. One patch per edition, and the storage paths to remove once the patches are committed (the run's end and a
 * voice pick tidy with it, tableRead/run.ts).
 */
export const staleTableReadClips = (doc: ComicDoc, now: number = Date.now()): { patches: TableReadPatch[]; paths: string[] } => {
  const patches: TableReadPatch[] = [];
  const paths: string[] = [];
  const state = doc.tableRead;
  if (!state) return { patches, paths };
  const source = doc.format.language || 'en';
  const editions = i18nOf(doc).editions;
  let trashed: Set<string> | null = null;
  for (const [lang, edition] of Object.entries(state.editions)) {
    if (edition.run && edition.run.leaseUntil > now) continue;
    const kept = sameLanguage(lang, source) || Object.prototype.hasOwnProperty.call(editions, lang);
    let live: Set<string> | null = null;
    const clips: Record<string, null> = {};
    for (const [key, clip] of Object.entries(edition.clips)) {
      if (kept) {
        live ??= new Set(tableReadScript(doc, lang).map((l) => l.key));
        if (live.has(key)) continue;
        trashed ??= new Set((doc.trash ?? []).flatMap((t) => t.page.panels.flatMap((p) => p.lines.map((l) => l.id))));
        if (trashed.has(key)) continue;
      }
      clips[key] = null;
      paths.push(clip.path);
    }
    if (Object.keys(clips).length) patches.push({ lang, clips, ...(kept ? {} : { run: null }) });
  }
  return { patches, paths };
};
