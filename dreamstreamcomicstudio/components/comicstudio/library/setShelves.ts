// The Library's set shelves (PUB-3; docs/features/public-library.md): Series, Collections & magazines, and New from series
// you follow. Pure: listing rows in (public set rows, which the server mirrors with state.setKind / setCount /
// setMembers), shelves and issue labels out. A row is trusted only as far as the public listing rule and these shape
// checks: a malformed key drops the row (or the label), never guesses. Family shelves are never public, so never here.

import { SLUG_RE } from '../../../shared/comic/publication';
import { isContentRating, type ContentRating } from '../../../shared/comic/safety';

export interface SetShelfCard {
  id: string;
  slug: string;
  name: string;
  kind: 'series' | 'collection';
  count: number;
  /** The members the page lists now, by slug and number (newest last). */
  members: { s: string; n: number }[];
  coverPath?: string;
  rating?: ContentRating;
  publishedAt?: number;
}

const PATH = /^pub\/[A-Za-z0-9]{22}\/[A-Za-z0-9._/-]{1,200}$/;

/** One listing row as a shelf card, or null when it is not a well-formed public set row. */
export function setCardOf(row: Record<string, unknown>): SetShelfCard | null {
  const state = (row.state && typeof row.state === 'object' ? row.state : row) as Record<string, unknown>;
  const kind = state.setKind;
  const slug = state.shareSlug;
  if ((kind !== 'series' && kind !== 'collection') || typeof slug !== 'string' || !SLUG_RE.test(slug) || typeof row.id !== 'string' || typeof row.name !== 'string') return null;
  const members = (Array.isArray(state.setMembers) ? state.setMembers : [])
    .filter((m): m is { s: string; n: number } => !!m && typeof (m as { s?: unknown }).s === 'string' && SLUG_RE.test((m as { s: string }).s) && Number.isInteger((m as { n?: unknown }).n))
    .slice(0, 100);
  const count = Number.isInteger(state.setCount) ? (state.setCount as number) : members.length;
  if (count < 1) return null;
  const cover = typeof state.publicCover === 'string' && PATH.test(state.publicCover) && !state.publicCover.includes('..') ? state.publicCover : undefined;
  // The mirrored publish time (state.publishedAt); a row without it falls back to when the row was made.
  const at = typeof state.publishedAt === 'number' ? state.publishedAt : typeof row.created_at === 'string' ? Date.parse(row.created_at) : undefined;
  return {
    id: row.id,
    slug,
    name: row.name,
    kind,
    count,
    members,
    ...(cover ? { coverPath: cover } : {}),
    ...(isContentRating(row.content_rating) ? { rating: row.content_rating } : {}),
    ...(at && Number.isFinite(at) ? { publishedAt: at } : {})
  };
}

/** "Series · 4 issues", "Collection · 3 stories". */
export const setCardLine = (c: Pick<SetShelfCard, 'kind' | 'count'>): string =>
  c.kind === 'series' ? `Series · ${c.count} ${c.count === 1 ? 'issue' : 'issues'}` : `Collection · ${c.count} ${c.count === 1 ? 'story' : 'stories'}`;

/** A series card's fold: "+3 issues" past issue 1 (its issues fold under it). '' for one issue or a collection. */
export const foldLine = (c: Pick<SetShelfCard, 'kind' | 'count'>): string => (c.kind === 'series' && c.count > 1 ? `+${c.count - 1} ${c.count - 1 === 1 ? 'issue' : 'issues'}` : '');

/** The newest listed member's number (a series' latest issue). */
export const latestN = (c: Pick<SetShelfCard, 'members'>): number => c.members.reduce((max, m) => Math.max(max, m.n), 0);

/**
 * The shelves: Series, Collections & magazines, and New from series you follow (followed series, newest first; their
 * latest issue named). Kids-friendly keeps only G and PG sets (a set is rated as its most grown-up member).
 */
export function setShelves(rows: readonly SetShelfCard[], followed: readonly SetShelfCard[], kidsOnly = false) {
  const ok = (c: SetShelfCard) => !kidsOnly || c.rating === 'G' || c.rating === 'PG';
  const newest = (a: SetShelfCard, b: SetShelfCard) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0);
  return {
    series: rows.filter((c) => c.kind === 'series' && ok(c)).sort(newest),
    collections: rows.filter((c) => c.kind === 'collection' && ok(c)).sort(newest),
    following: followed.filter((c) => c.kind === 'series' && ok(c)).sort(newest)
  };
}

/** "Issue 2 · Moon Pirates" for an issue's card in the grid, keyed by the issue's slug (from the series rows). */
export function issueLabels(series: readonly SetShelfCard[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const c of series) if (c.kind === 'series') for (const m of c.members) if (!out.has(m.s)) out.set(m.s, `Issue ${m.n} · ${c.name}`);
  return out;
}
