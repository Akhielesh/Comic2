// Client-patch sanitizer "collection" (PUB-3; docs/features/series-and-collections.md): a set's own settings.
//
//   collection { patch: { wrapper?, family?, masthead?, issueLine?, note?, cover?, hiddenLines? } }   on a collection
//   collection { patch: { rhythm?, showUpcoming? } }                                                    on a series (PUB-5)
//
// Only on a collection (anything else is a 400), never its stories (membership is the server's: sets/service.ts). The
// words are capped (masthead ≤ 40, issue line ≤ 60, note ≤ 600) and go through the batch-wide safety screen like every
// published word; the publish gate checks them again (publishableText). A cover from a story, or a hidden cover line,
// must name one of the collection's own stories. Free: no spend, no render, no new asset.

import type { ComicDoc } from '../../../../shared/comic/doc.js';
import type { DocOp } from '../../../../shared/comic/ops.js';
import { COLLECTION_PATCH_KEYS, SERIES_PATCH_KEYS, type CollectionPatch } from '../../../../shared/comic/release/collection.js';
import { normalizeRhythm } from '../../../../shared/comic/release/schedule.js';
import { isCollectionDoc, isSeriesDoc, MOSAIC_LAYOUTS, SET_LIMITS, SET_WRAPPERS, setWords, type SetCoverFrom } from '../../../../shared/comic/release/set.js';
import type { OpSanitizer } from '../extensions.js';
import { StudioError } from '../types.js';

type CollectionOp = Extract<DocOp, { op: 'collection' }>;

const bad = (message: string) => new StudioError('BAD_REQUEST', message, { status: 400 });
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const chars = (s: string) => Array.from(s.trim()).length;

const words = (raw: unknown, max: number, what: string): string | null => {
  if (raw === null) return null;
  if (typeof raw !== 'string') throw bad(`${what} must be words.`);
  if (chars(raw) > max) throw bad(`${what} can be up to ${max} characters.`);
  return raw.trim() ? raw : null;
};

/** PUB-5: a series' rhythm and whether its page shows issues still to come (suggestions only; free). */
function sanitizeSeriesPatch(raw: unknown): CollectionPatch {
  if (!isObject(raw)) throw bad('Say what to change about the series.');
  for (const key of Object.keys(raw)) if (!(SERIES_PATCH_KEYS as readonly string[]).includes(key)) throw bad(`Unknown series field “${key.slice(0, 40)}”.`);
  const out: CollectionPatch = {};
  if ('rhythm' in raw) {
    if (raw.rhythm === null) out.rhythm = null;
    else {
      const rhythm = normalizeRhythm(raw.rhythm);
      if (!rhythm) throw bad('A rhythm is weekly, every 2 weeks or monthly, on a day of the week at an hour.');
      out.rhythm = rhythm;
    }
  }
  if ('showUpcoming' in raw) {
    if (raw.showUpcoming !== null && typeof raw.showUpcoming !== 'boolean') throw bad('“showUpcoming” must be true or false.');
    out.showUpcoming = raw.showUpcoming as boolean | null;
  }
  if (!Object.keys(out).length) throw bad('Nothing to change.');
  return out;
}

/** The patch a client may store for this set, or a refusal in words. */
export function sanitizeCollectionPatch(doc: ComicDoc, raw: unknown): CollectionPatch {
  if (isSeriesDoc(doc)) return sanitizeSeriesPatch(raw);
  if (!isCollectionDoc(doc)) throw bad('Only a collection has a wrapper, a masthead and an editor’s note.');
  if (!isObject(raw)) throw bad('Say what to change about the collection.');
  for (const key of Object.keys(raw)) if (!(COLLECTION_PATCH_KEYS as readonly string[]).includes(key)) throw bad(`Unknown collection field “${key.slice(0, 40)}”.`);
  const ids = new Set(doc.set!.members.map((m) => m.projectId));
  const out: CollectionPatch = {};
  if ('wrapper' in raw) {
    if (raw.wrapper !== null && !(SET_WRAPPERS as readonly unknown[]).includes(raw.wrapper)) throw bad(`A wrapper is one of: ${SET_WRAPPERS.join(', ')}.`);
    out.wrapper = raw.wrapper as CollectionPatch['wrapper'];
  }
  if ('family' in raw) {
    if (typeof raw.family !== 'boolean') throw bad('“family” must be true or false.');
    out.family = raw.family;
  }
  if ('masthead' in raw) out.masthead = words(raw.masthead, SET_LIMITS.mastheadChars, 'The masthead');
  if ('issueLine' in raw) out.issueLine = words(raw.issueLine, SET_LIMITS.issueLineChars, 'The issue line');
  if ('note' in raw) out.note = words(raw.note, SET_LIMITS.noteChars, 'The editor’s note');
  if ('cover' in raw) {
    const c = raw.cover;
    if (c === null) out.cover = null;
    else if (isObject(c) && c.kind === 'mosaic' && (MOSAIC_LAYOUTS as readonly unknown[]).includes(c.layout)) out.cover = { kind: 'mosaic', layout: c.layout } as SetCoverFrom;
    else if (isObject(c) && c.kind === 'member' && typeof c.projectId === 'string' && ids.has(c.projectId)) out.cover = { kind: 'member', projectId: c.projectId };
    else throw bad('That cover isn’t one of the collection’s stories or layouts.');
  }
  if ('hiddenLines' in raw) {
    const h = raw.hiddenLines;
    if (h === null) out.hiddenLines = null;
    else if (Array.isArray(h) && h.length <= SET_LIMITS.stories && h.every((id) => typeof id === 'string' && ids.has(id))) out.hiddenLines = [...new Set(h as string[])];
    else throw bad('Those cover lines aren’t the collection’s stories.');
  }
  if (!Object.keys(out).length) throw bad('Nothing to change.');
  return out;
}

export const sanitizeCollection: OpSanitizer<CollectionOp> = {
  op: 'collection',
  sanitize(doc, op) {
    return { op: 'collection', patch: sanitizeCollectionPatch(doc, op.patch) };
  }
};

export const COLLECTION_SANITIZERS: OpSanitizer[] = [sanitizeCollection as OpSanitizer];

/** The masthead a collection shows (its own, else its title): what the studio's preview and the reader print. */
export const mastheadOf = (doc: Pick<ComicDoc, 'set' | 'brief'>): string => setWords(doc.set?.masthead || doc.brief?.title, SET_LIMITS.mastheadChars);
