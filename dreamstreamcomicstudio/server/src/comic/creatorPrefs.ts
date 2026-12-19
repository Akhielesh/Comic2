// "Remember for my next comics" (dr-chatlink): the routes' logic, kept here so it is tested without a server. The rows
// are built on the server from the owner's own doc (shared/comic/creatorPrefs.ts: the look and the format only), never
// from client text, and never for a young creator (owner decision 6: an under-13 account, or a young age said in this
// comic). Free: no model, no embedding, nothing drawn.

import type { ComicDoc } from '../../../shared/comic/doc.js';
import { youngCreatorOf, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { creatorPreferenceItems, isCreatorPrefRow, type CreatorPrefItem } from '../../../shared/comic/creatorPrefs.js';
import { isMemoryEnabled, listCreatorPreferences, rememberCreatorPreferences } from '../services/userMemory.js';
import { youngCreatorFor } from './voice.js';
import { StudioError } from './types.js';

export interface CreatorPrefDeps {
  remember?: typeof rememberCreatorPreferences;
  list?: typeof listCreatorPreferences;
  /** Whether the person's memory is on (default: user_memory_prefs, the check the Director's read makes too). */
  enabled?: typeof isMemoryEnabled;
}

/** Save this comic's look and format as the person's defaults. Throws a StudioError the route answers with. */
export async function rememberComicDefaults(
  args: { userId: string; doc: ComicDoc; caps?: StudioCaps },
  deps: CreatorPrefDeps = {}
): Promise<{ saved: number; items: CreatorPrefItem[] }> {
  if (youngCreatorFor({ caps: args.caps }, args.doc)) {
    throw new StudioError('FORBIDDEN', 'Saving defaults for next comics isn’t offered here.', { status: 403 });
  }
  const items = creatorPreferenceItems(args.doc);
  if (!items.length) throw new StudioError('BAD_REQUEST', 'Choose a look or a format first, then remember them.', { status: 400 });
  let result: { saved: number; enabled: boolean };
  try {
    result = await (deps.remember ?? rememberCreatorPreferences)(args.userId, items);
  } catch {
    throw new StudioError('NOT_AVAILABLE', 'Couldn’t save your defaults right now. Try again in a moment.', { status: 503, retryable: true });
  }
  if (!result.enabled) {
    throw new StudioError('CONFLICT', 'Memory is off for your account, so your defaults weren’t saved.', { status: 409 });
  }
  return { saved: result.saved, items };
}

/**
 * The person's saved defaults for New comic's "Starts with" line: exactly what the Director will read
 * (creatorPreferencesForTurn), so none for a young creator or while memory is off, and [] when unreadable.
 */
export async function savedComicDefaults(args: { userId: string; caps?: StudioCaps }, deps: CreatorPrefDeps = {}): Promise<CreatorPrefItem[]> {
  if (youngCreatorOf(args.caps)) return [];
  try {
    if (!(await (deps.enabled ?? isMemoryEnabled)(args.userId))) return [];
    const rows = await (deps.list ?? listCreatorPreferences)(args.userId);
    return rows.filter(isCreatorPrefRow).map((r) => ({ kind: r.kind as CreatorPrefItem['kind'], content: r.content }));
  } catch {
    return [];
  }
}
