// Client-patch sanitizers "reader" (contract §5.4 / §12.1, reader.md §7). Owner: P1-READER.
//
//   reader   how the published comic presents in the reader (creator's choice; viewers override locally)
//
// The page-turn style is one of flip (the default), paper, slide or fade. `turnChosen: true` marks a creator's pick:
// comics saved before the flip came back stored 'paper' as the old default, and without the mark that reads as the flip
// (shared/comic/doc.ts creatorTurnOf).
//
// The op is FREE (no spend, no render). The sanitizer rebuilds the patch from known keys only:
// enums and booleans are checked, credits/dedication are trimmed, stripped of control characters and
// capped at DOC_LIMITS.readerTextChars (longer text is rejected, never silently cut). `null` (or an
// empty string) clears a text key — `reader` is a deep-merge op (contract R4). Anything else rejects
// the whole batch with a 400 that says what to fix. Free text then goes through the batch-wide safety
// pre-filter (sanitize/safety.ts patch screen), which covers reader credits/dedication.
//
// Older reader patches may carry guidedOverview in undo history. The reader ignores that field.
//
// Read to me (fn-readaloud): `readAloud` true/false is the creator's choice whether the reader opens with Read to me
// ready; null clears it (storybooks on, others off). Reading aloud happens on the reader's device; nothing here speaks.
//
// Readers hear the cast (TR-1): `castAudio` true lets shared and public readers hear the cast's Table read recording
// (copied into the publication at its next publish); false or null turns it off.
//
// Pro Edit (master plan §2.3, §2.5; PE-SERVER; PROGRAM3 bug B19): `motion` is the creator's choice whether readers play
// the comic's animation, 'on' | 'off' (null clears it: the reader's default). A client may set it only while
// PRO_EDIT_OPS_PATCHABLE (shared/comic/ops.ts) is on; off, it is "an unknown reader setting" as before, except that a
// client may always re-send the value the doc holds. The inverse of every reader change carries the stored settings
// whole (undo.ts restoreFull), so without that an undo of a page-turn change on a comic with reader motion would be
// refused. RD-1's `design` key is not built in S2 (RD-1 is unscheduled).

import { PAGE_TURN_STYLES, readerOf, type ComicDoc, type ReaderSettings } from '../../../../shared/comic/doc.js';
import { PRO_EDIT_OPS_PATCHABLE, type DocOp } from '../../../../shared/comic/ops.js';
import { DOC_LIMITS } from '../../../../shared/comic/limits.js';
import type { OpSanitizer } from '../extensions.js';
import { StudioError } from '../types.js';
import { storableText } from './text.js';

type ReaderOp = Extract<DocOp, { op: 'reader' }>;

/** The page-turn styles, the flip first (shared/comic/doc.ts PAGE_TURN_STYLES). */
export const READER_TURN_STYLES = PAGE_TURN_STYLES;
const BOOLEAN_KEYS = ['guidedOverview', 'paperTexture', 'ambient'] as const;
const TEXT_KEYS = ['credits', 'dedication'] as const;
const KNOWN_KEYS: ReadonlySet<string> = new Set<string>(['turn', 'turnChosen', 'readAloud', 'castAudio', ...BOOLEAN_KEYS, ...TEXT_KEYS]);
/** Reader motion values (Pro Edit): null clears the creator's choice. */
export const READER_MOTION_VALUES = ['on', 'off'] as const;
/** Wire value that clears a deep-merge key (contract R4). */
const CLEAR = null as unknown as undefined;

const bad = (message: string) => new StudioError('BAD_REQUEST', message, { status: 400 });
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Trim, drop control characters and lone surrogates (jsonb), collapse runs of spaces (line breaks become spaces). */
export const cleanReaderText = (v: string): string =>
  storableText(
    v
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();

/** Options of sanitizeReaderPatch. */
export interface ReaderPatchOptions {
  /** The reader settings the doc holds (the client-patch sanitizer passes them): re-sending its `motion` is accepted
   *  whatever PRO_EDIT_OPS_PATCHABLE says. */
  stored?: Partial<ReaderSettings>;
}

/** Whether a reader patch may carry `motion`: the switch is on, or it re-sends the stored value (absent = null). */
const motionAllowed = (v: unknown, opts?: ReaderPatchOptions): boolean => PRO_EDIT_OPS_PATCHABLE || (!!opts?.stored && v === (opts.stored.motion ?? null));

/**
 * Validate a reader patch (shared by the client-patch sanitizer and the director tool).
 * Returns only the keys that were sent, with clean values; throws StudioError 400 otherwise.
 */
export function sanitizeReaderPatch(raw: unknown, opts?: ReaderPatchOptions): Partial<ReaderSettings> {
  if (!isObject(raw)) throw bad('Invalid reader settings change.');
  if ('guidedDefault' in raw) {
    throw bad('Guided View has been removed. Readers can turn pages or scroll.');
  }
  const withMotion = 'motion' in raw && motionAllowed(raw.motion, opts);
  const unknown = Object.keys(raw).filter((k) => !KNOWN_KEYS.has(k) && !(k === 'motion' && withMotion));
  if (unknown.length) throw bad(`Unknown reader setting: ${unknown.slice(0, 3).join(', ')}.`);
  const patch: Partial<ReaderSettings> = {};
  if (raw.turn !== undefined) {
    if (!(READER_TURN_STYLES as readonly unknown[]).includes(raw.turn)) throw bad(`Page-turn style must be one of: ${READER_TURN_STYLES.join(', ')}.`);
    patch.turn = raw.turn as ReaderSettings['turn'];
  }
  // The creator's pick of `turn` (the board picker and the director send it with the style); null clears it, as the undo
  // of a pick on a comic saved before the flip came back does (its stored 'paper' then reads as the flip again).
  if (raw.turnChosen !== undefined) {
    if (raw.turnChosen !== true && raw.turnChosen !== null) throw bad('turnChosen must be true (or null to clear it).');
    patch.turnChosen = raw.turnChosen === null ? CLEAR : true;
  }
  for (const key of BOOLEAN_KEYS) {
    if (raw[key] === undefined) continue;
    if (typeof raw[key] !== 'boolean') throw bad(`${key} must be true or false.`);
    patch[key] = raw[key] as boolean;
  }
  for (const key of TEXT_KEYS) {
    const v = raw[key];
    if (v === undefined) continue;
    if (v === null) {
      patch[key] = CLEAR;
      continue;
    }
    if (typeof v !== 'string') throw bad(`The ${key === 'credits' ? 'credits line' : 'dedication'} must be text.`);
    const text = cleanReaderText(v);
    if (text.length > DOC_LIMITS.readerTextChars) {
      throw bad(`Keep the ${key === 'credits' ? 'credits line' : 'dedication'} to ${DOC_LIMITS.readerTextChars} characters (it has ${text.length}).`);
    }
    patch[key] = text ? text : CLEAR;
  }
  // Read to me (fn-readaloud): true or false is the creator's choice; null clears it (the book's kind decides again,
  // shared/comic/doc.ts readAloudOf), as the undo of a first choice does.
  if (raw.readAloud !== undefined) {
    if (raw.readAloud !== true && raw.readAloud !== false && raw.readAloud !== null) throw bad('readAloud must be true or false (or null to clear it).');
    patch.readAloud = raw.readAloud === null ? CLEAR : (raw.readAloud as boolean);
  }
  // Readers hear the cast (TR-1): true turns it on; false or null turns it off (absent: shared and public readers keep
  // the device's voice). Only the owner edits the doc; it reaches readers only through a publish.
  if (raw.castAudio !== undefined) {
    if (raw.castAudio !== true && raw.castAudio !== false && raw.castAudio !== null) throw bad('castAudio must be true or false (or null to clear it).');
    patch.castAudio = raw.castAudio === true ? true : CLEAR;
  }
  if (withMotion && raw.motion !== undefined) {
    if (raw.motion !== null && !(READER_MOTION_VALUES as readonly unknown[]).includes(raw.motion)) throw bad('Reader motion must be on or off.');
    patch.motion = raw.motion === null ? CLEAR : (raw.motion as ReaderSettings['motion']);
  }
  if (!Object.keys(patch).length) throw bad('Nothing to change in the reader settings.');
  return patch;
}

const readerSanitizer: OpSanitizer<ReaderOp> = {
  op: 'reader',
  sanitize(doc: ComicDoc, op: ReaderOp): ReaderOp {
    if (!isObject(op)) throw bad('Invalid reader settings change.');
    return { op: 'reader', patch: sanitizeReaderPatch(op.patch, { stored: readerOf(doc) }) };
  }
};

export const READER_SANITIZERS: OpSanitizer[] = [readerSanitizer as OpSanitizer];
