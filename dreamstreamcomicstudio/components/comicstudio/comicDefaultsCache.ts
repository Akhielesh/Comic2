// The person's saved comic defaults as New comic reads them (dr-chatlink): GET /api/comic/preferences, once per account
// per page session, never on a timer. Kept apart from the components so Chat Settings' memory list can forget it when
// a Comic Studio row is removed, and the next New comic asks again. A failed read is not kept either.

import { get } from '../../services/apiClient';
import type { CreatorPrefItem } from '../../shared/comic/creatorPrefs';

const known = new Map<string, Promise<CreatorPrefItem[]>>();

/** The person's saved defaults, read once per page session (a failure is not kept: the next New comic asks again). */
export function fetchComicDefaults(accountId: string): Promise<CreatorPrefItem[]> {
  const hit = known.get(accountId);
  if (hit) return hit;
  const promise = get<{ items?: unknown }>('/api/comic/preferences')
    .then((res) => (Array.isArray(res?.items) ? (res.items as CreatorPrefItem[]).filter((i) => i && typeof i.content === 'string') : []))
    .catch(() => {
      known.delete(accountId);
      return [] as CreatorPrefItem[];
    });
  known.set(accountId, promise);
  return promise;
}

/** Drop what was read (one account, or every account in this tab), so the next New comic reads the defaults afresh. */
export function forgetComicDefaults(accountId?: string): void {
  if (accountId) known.delete(accountId);
  else known.clear();
}
