// What the creator said about the Director's notes (dr-eye; docs/features/comic-studio-v4.md § The Director's eye).
// One small record on the comic's settings, so every device and the Director read the same answer:
//
//   dismissed  key -> hash   a review note set aside on the Review screen (a QC finding uses the #311 `finding` op
//                            instead). It comes back when what it is about changes (its hash).
//   snoozed    key -> hash   "Not now" on the Director's NOTICED line: quiet until what it is about changes.
//   muted      key[]         "Don't mention again": the Director never brings that one up again.
//
// A leaf module (no runtime imports): doc.ts normalizes with it and the server's settings sanitizer reuses it.

export interface NoteQuiet {
  dismissed?: Record<string, string>;
  snoozed?: Record<string, string>;
  muted?: string[];
}

/** Bounds: a note key ("qc:page_1:f2", "proof:small_type:page_3"), its input hash, and how many of each are kept. */
export const NOTE_QUIET_LIMITS = { keyChars: 80, hashChars: 24, entries: 120 } as const;

const KEY_RE = /^[A-Za-z0-9:_.-]{1,80}$/;
/** A note hash as stored (the server's note_quiet action reads the same pattern). */
export const HASH_RE_SOURCE = '^[A-Za-z0-9_-]{1,24}$';
const HASH_RE = new RegExp(HASH_RE_SOURCE);

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** A note key as stored (letters, digits and : _ . -), or undefined. */
export const noteKeyOf = (v: unknown): string | undefined => (typeof v === 'string' && KEY_RE.test(v) ? v : undefined);

const hashMap = (v: unknown): Record<string, string> | undefined => {
  if (!isObject(v)) return undefined;
  const out: Record<string, string> = {};
  let n = 0;
  // The newest entries are the last ones written: keep the tail when a record grows past the bound.
  const entries = Object.entries(v).filter(([k, h]) => noteKeyOf(k) && typeof h === 'string' && HASH_RE.test(h));
  for (const [k, h] of entries.slice(-NOTE_QUIET_LIMITS.entries)) {
    out[k] = h as string;
    n += 1;
  }
  return n ? out : undefined;
};

/**
 * The stored record, cleaned: unknown keys, bad entries and empty parts dropped, each part bounded. Undefined when
 * nothing is left (an older comic has none).
 */
export const normalizeNoteQuiet = (v: unknown): NoteQuiet | undefined => {
  if (!isObject(v)) return undefined;
  const out: NoteQuiet = {};
  const dismissed = hashMap(v.dismissed);
  if (dismissed) out.dismissed = dismissed;
  const snoozed = hashMap(v.snoozed);
  if (snoozed) out.snoozed = snoozed;
  if (Array.isArray(v.muted)) {
    const muted = [...new Set(v.muted.map(noteKeyOf).filter((k): k is string => !!k))].slice(-NOTE_QUIET_LIMITS.entries);
    if (muted.length) out.muted = muted;
  }
  return out.dismissed || out.snoozed || out.muted ? out : undefined;
};

/** The record with one note dismissed (hash) or restored (null). */
export const withDismissed = (quiet: NoteQuiet | undefined, key: string, hash: string | null): NoteQuiet => {
  const dismissed = { ...(quiet?.dismissed ?? {}) };
  delete dismissed[key];
  if (hash) dismissed[key] = hash;
  return { ...(quiet ?? {}), dismissed };
};

/** The record with one note snoozed until its hash changes. */
export const withSnoozed = (quiet: NoteQuiet | undefined, key: string, hash: string): NoteQuiet => {
  const snoozed = { ...(quiet?.snoozed ?? {}) };
  delete snoozed[key];
  snoozed[key] = hash;
  return { ...(quiet ?? {}), snoozed };
};

/** The record with one note muted for good. */
export const withMuted = (quiet: NoteQuiet | undefined, key: string): NoteQuiet => ({
  ...(quiet ?? {}),
  muted: [...(quiet?.muted ?? []).filter((k) => k !== key), key]
});
