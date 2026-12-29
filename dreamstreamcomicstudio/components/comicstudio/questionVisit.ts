// When this visit to a comic began, for the one rule that needs it (shared/comic/questions.ts): a question asked before
// this visit to an already published comic is over. A visit is a page load, or coming back after half an hour away. No
// timer and nothing stored: the newest message's own time is the mark.

import type { ComicDoc } from '../../shared/comic/doc';

/** Away longer than this and coming back is a new visit. */
export const VISIT_AWAY_MS = 30 * 60_000;

const visits = new Map<string, { from: number; leftAt?: number }>();

const newestAt = (doc: ComicDoc): number => (Array.isArray(doc.conversation) ? doc.conversation : []).reduce((n, m) => (typeof m?.at === 'number' && m.at > n ? m.at : n), 0);

/** The newest message's time when this visit to the comic began (the first call for a comic begins one). */
export function visitFromOf(doc: ComicDoc | null | undefined): number | undefined {
  if (!doc?.id) return undefined;
  const known = visits.get(doc.id);
  if (known) return known.from;
  const from = newestAt(doc);
  visits.set(doc.id, { from });
  return from;
}

/** The comic left the screen (another place in the app, a hidden tab). */
export function leaveVisit(docId: string | undefined, now = Date.now()): void {
  const known = docId ? visits.get(docId) : undefined;
  if (known) known.leftAt = now;
}

/** The comic is on screen again: after a long time away this is a new visit. Returns whether it is. */
export function returnToVisit(doc: ComicDoc | null | undefined, now = Date.now()): boolean {
  const known = doc?.id ? visits.get(doc.id) : undefined;
  if (!doc || !known || known.leftAt === undefined) return false;
  const away = now - known.leftAt;
  known.leftAt = undefined;
  if (away < VISIT_AWAY_MS) return false;
  known.from = newestAt(doc);
  return true;
}

export const resetVisitsForTests = (): void => visits.clear();
