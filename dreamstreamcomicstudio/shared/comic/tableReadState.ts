// Table read state (owner decision 23; docs/features/table-read.md): the voice catalog, ComicDoc.tableRead, its server
// op and its storage paths. Imports types only from doc.ts, so doc.ts and ops.ts can import it at runtime without a
// cycle (shared/comic/tableRead.ts, the script and the cast, re-exports all of it).

import type { ComicDoc } from './doc.js';

// ── Voices ───────────────────────────────────────────────────────────────────────────────────────────────────────────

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

/** The narrator's voice unless the person picks another: warm and calm. */
export const NARRATOR_VOICE = 'Sulafat';
/** The cast key of the narrator (character ids are `ch_…`, so it never collides). */
export const NARRATOR = 'narrator';
/** How many other voices the sheet offers for one cast member (the short list). */
export const VOICE_CHOICES = 6;

// ── State on the doc ─────────────────────────────────────────────────────────────────────────────────────────────────

/** One recorded line: the hash it was recorded for, where its audio is, how long it plays. */
export interface TableReadClip {
  hash: string;
  path: string;
  ms: number;
  at: number;
}

/** A recording under way for an edition (its lease: a restart after it ends marks it over, session.ts). */
export interface TableReadRun {
  total: number;
  done: number;
  failed: number;
  leaseUntil: number;
}

export interface TableReadEdition {
  /** Line key (a line id, 'title', 'tagline', 'cast') → its recording. */
  clips: Record<string, TableReadClip>;
  run?: TableReadRun;
}

/** ComicDoc.tableRead: who reads whom, and each edition's recording. Owner-only (never in a public snapshot). */
export interface TableReadState {
  /** 'narrator' or a character id → a voice id from TABLE_READ_VOICES (the person's choice, or the cast that recorded). */
  cast: Record<string, string>;
  /** Edition language → its recording. */
  editions: Record<string, TableReadEdition>;
}

/** The server op that writes it (ops.ts `table_read`). null clears a key. */
export interface TableReadPatch {
  cast?: Record<string, string | null>;
  lang?: string;
  clips?: Record<string, TableReadClip | null>;
  run?: TableReadRun | null;
}

/** Storage paths of recorded lines: the private audio lane of this project. */
export const TABLE_READ_AUDIO_RE = /^u\/[A-Za-z0-9_-]+\/p\/[A-Za-z0-9_-]+\/audio\/[A-Za-z0-9_-]{1,80}\.wav$/;
const LANG_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/;
const KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
const HASH_RE = /^[0-9a-f]{6,16}$/;
/** At most this many lines are kept per edition (a very long book still fits). */
export const TABLE_READ_MAX_LINES = 2000;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const normalizeClip = (v: unknown): TableReadClip | null => {
  if (!isObject(v)) return null;
  const { hash, path, ms, at } = v;
  if (typeof hash !== 'string' || !HASH_RE.test(hash) || typeof path !== 'string' || !TABLE_READ_AUDIO_RE.test(path)) return null;
  if (!finite(ms) || ms <= 0 || ms > 10 * 60_000 || !finite(at)) return null;
  return { hash, path, ms: Math.round(ms), at };
};

const normalizeRun = (v: unknown): TableReadRun | null => {
  if (!isObject(v) || !finite(v.total) || !finite(v.done) || !finite(v.leaseUntil)) return null;
  const total = Math.max(0, Math.floor(v.total));
  return { total, done: Math.min(total, Math.max(0, Math.floor(v.done))), failed: finite(v.failed) ? Math.max(0, Math.floor(v.failed)) : 0, leaseUntil: v.leaseUntil };
};

/** A stored state, kept only when well formed (absent or malformed: undefined, so older comics are unchanged). */
export const normalizeTableRead = (v: unknown): TableReadState | undefined => {
  if (!isObject(v)) return undefined;
  const cast: Record<string, string> = {};
  if (isObject(v.cast)) for (const [id, voice] of Object.entries(v.cast)) if (KEY_RE.test(id) && tableReadVoice(voice)) cast[id] = voice as string;
  const editions: Record<string, TableReadEdition> = {};
  if (isObject(v.editions)) {
    for (const [lang, e] of Object.entries(v.editions)) {
      if (!LANG_RE.test(lang) || !isObject(e)) continue;
      const clips: Record<string, TableReadClip> = {};
      let n = 0;
      if (isObject(e.clips))
        for (const [key, c] of Object.entries(e.clips)) {
          if (n >= TABLE_READ_MAX_LINES || !KEY_RE.test(key)) continue;
          const clip = normalizeClip(c);
          if (clip) {
            clips[key] = clip;
            n += 1;
          }
        }
      const run = normalizeRun(e.run);
      if (!n && !run) continue;
      editions[lang] = { clips, ...(run ? { run } : {}) };
    }
  }
  if (!Object.keys(cast).length && !Object.keys(editions).length) return undefined;
  return { cast, editions };
};

/** Apply the server op. A malformed patch changes nothing. */
export const applyTableReadPatch = (doc: ComicDoc, patch: TableReadPatch): ComicDoc => {
  if (!isObject(patch)) return doc;
  const was = doc.tableRead ?? { cast: {}, editions: {} };
  const cast = { ...was.cast };
  if (isObject(patch.cast))
    for (const [id, voice] of Object.entries(patch.cast)) {
      if (!KEY_RE.test(id)) continue;
      if (voice === null) delete cast[id];
      else if (tableReadVoice(voice)) cast[id] = voice as string;
    }
  const editions = { ...was.editions };
  if (typeof patch.lang === 'string' && LANG_RE.test(patch.lang) && (isObject(patch.clips) || patch.run !== undefined)) {
    const ed = editions[patch.lang] ?? { clips: {} };
    const clips = { ...ed.clips };
    if (isObject(patch.clips))
      for (const [key, c] of Object.entries(patch.clips)) {
        if (!KEY_RE.test(key)) continue;
        if (c === null) delete clips[key];
        else {
          const clip = normalizeClip(c);
          if (clip) clips[key] = clip;
        }
      }
    const next: TableReadEdition = { clips };
    const run = patch.run === undefined ? ed.run : patch.run === null ? undefined : normalizeRun(patch.run) ?? ed.run;
    if (run) next.run = run;
    if (Object.keys(clips).length || next.run) editions[patch.lang] = next;
    else delete editions[patch.lang];
  }
  const state = normalizeTableRead({ cast, editions });
  if (!state) {
    if (!doc.tableRead) return doc;
    const out = { ...doc };
    delete out.tableRead;
    return out;
  }
  return { ...doc, tableRead: state };
};

/** Every stored recording (GC keeps them; the owner's /urls signs them). */
export const tableReadPaths = (doc: Pick<ComicDoc, 'tableRead'>): string[] =>
  Object.values(doc.tableRead?.editions ?? {}).flatMap((e) => Object.values(e.clips).map((c) => c.path));

