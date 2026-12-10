// Series (PUB-2; docs/features/series-and-collections.md): a series is itself a comic project whose doc carries `set`
// (its pages stay []), and each issue's doc carries a server-written pointer back to it (`memberOf`). Types, limits,
// normalizers, the visibility rule and the words every surface uses. Pure, no network. doc.ts imports the normalizers
// (this file imports only types from doc.ts, so there is no cycle).
//
// Membership is written only by the server (sets/service.ts, the `set` and `member_of` ops, never client-patchable).
// What readers get is a public copy built at publish time: slugs, never project ids (PublicSeries, PublicSeriesPointer).

import type { AspectRatio } from '../doc.js';

export type SetKind = 'series';

/** One issue of a series: its project and its number (1 = the first issue). Server-written. */
export interface SetMember {
  projectId: string;
  n: number;
}

/** A series project's membership. The series' title and logline are its own brief.title and brief.logline. */
export interface ComicSet {
  v: 1;
  kind: SetKind;
  members: SetMember[];
}

/** An issue's pointer to its series (server-written; at most one series). `title` is the series' title when written. */
export interface SeriesPointer {
  setId: string;
  kind: SetKind;
  n: number;
  title: string;
  /**
   * The series so far, written when the issue was started (seriesSoFar): the earlier issues' titles and loglines, how the
   * last one ended, and who is in it (≤ 600). The writer and the Director read it; never published.
   */
  soFar?: string;
}

export const SET_LIMITS = {
  /** Issues in one series. */
  issues: 100,
  /** A series' title as it is copied into an issue's pointer and title. */
  titleChars: 120,
  /** The "Previously…" plate's text. */
  previouslyChars: 300,
  /** The series payload's member card text. */
  memberDescriptionChars: 200,
  /** The series-so-far line the writer reads. */
  soFarChars: 600
} as const;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const isIssueNumber = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= SET_LIMITS.issues;

/** One line of plain text, cut to `max` characters (control characters out, spaces squashed). */
const line = (raw: unknown, max: number): string =>
  typeof raw === 'string'
    ? Array.from(
        raw
          // eslint-disable-next-line no-control-regex
          .replace(/[\u0000-\u001F\u007F\u2028\u2029]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      )
        .slice(0, max)
        .join('')
    : '';

/**
 * A stored series, cleaned: known kind, safe unique project ids, members renumbered 1..n in their stored order (the
 * order IS the reading order), capped. null when malformed (normalizeDoc then drops it).
 */
export const normalizeSet = (raw: unknown): ComicSet | null => {
  if (!isObj(raw) || raw.kind !== 'series' || !Array.isArray(raw.members)) return null;
  const seen = new Set<string>();
  const members: SetMember[] = [];
  const sorted = [...raw.members].filter(isObj).sort((a, b) => (isIssueNumber(a.n) ? a.n : 1e6) - (isIssueNumber(b.n) ? b.n : 1e6));
  for (const m of sorted) {
    if (typeof m.projectId !== 'string' || !SAFE_ID.test(m.projectId) || seen.has(m.projectId)) continue;
    seen.add(m.projectId);
    members.push({ projectId: m.projectId, n: members.length + 1 });
    if (members.length >= SET_LIMITS.issues) break;
  }
  return { v: 1, kind: 'series', members };
};

/** An issue's stored pointers, cleaned: at most one series. Empty → null (normalizeDoc drops the key). */
export const normalizeMemberOf = (raw: unknown): SeriesPointer[] | null => {
  if (!Array.isArray(raw)) return null;
  for (const p of raw) {
    if (!isObj(p) || p.kind !== 'series' || typeof p.setId !== 'string' || !SAFE_ID.test(p.setId) || !isIssueNumber(p.n)) continue;
    const soFar = typeof p.soFar === 'string' ? p.soFar.trim().slice(-SET_LIMITS.soFarChars) : '';
    return [{ setId: p.setId, kind: 'series', n: p.n, title: line(p.title, SET_LIMITS.titleChars), ...(soFar ? { soFar } : {}) }];
  }
  return null;
};

/** The "Previously…" plate (BookSettings.previously): on, with the text the person kept or wrote. */
export interface PreviouslyPlate {
  on: boolean;
  text?: string;
}
export const normalizePreviously = (raw: unknown): PreviouslyPlate | null => {
  if (!isObj(raw) || typeof raw.on !== 'boolean') return null;
  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, SET_LIMITS.previouslyChars) : '';
  return { on: raw.on, ...(text ? { text } : {}) };
};

/** The "Previously…" plate's words when it is in the book (on, with text), else ''. */
export const previouslyText = (doc: { book?: { previously?: PreviouslyPlate } } | null | undefined): string => {
  const p = doc?.book?.previously;
  return p?.on && typeof p.text === 'string' ? p.text.trim() : '';
};

/**
 * The series line a title page prints: "Issue 2 of Moon Pirates". Readers read the public pointer (issueOf); the studio
 * reads the owner's own (memberOf). '' when the comic is in no series.
 */
export const titlePlateSeriesLine = (doc: { issueOf?: unknown; memberOf?: SeriesPointer[] } | null | undefined): string => {
  const pub = readPublicPointer(doc?.issueOf);
  if (pub) return `Issue ${pub.n} of ${pub.title}`;
  const own = seriesOf(doc);
  return own && own.title ? `Issue ${own.n} of ${own.title}` : '';
};

/** Whether a doc is a series project (its own page in the studio, never drawn, never planned). */
export const isSetDoc = (doc: { set?: unknown } | null | undefined): boolean => !!doc && isObj(doc.set) && (doc.set as { kind?: unknown }).kind === 'series';

/** The series an issue belongs to, if any. */
export const seriesOf = (doc: { memberOf?: SeriesPointer[] } | null | undefined): SeriesPointer | null => doc?.memberOf?.find((p) => p.kind === 'series') ?? null;

export type Visibility = 'unlisted' | 'public';
const RANK: Record<string, number> = { unlisted: 1, public: 2 };

/**
 * The visibility rule (owner decision 17): `a` is at least as public as `b`. A public series lists public issues only;
 * an unlisted series lists unlisted and public ones; an issue links to its series only when the series is at least as
 * public as the issue.
 */
export const visibilityAtLeast = (a: string | null | undefined, b: string | null | undefined): boolean => (RANK[a ?? ''] ?? 0) >= (RANK[b ?? ''] ?? 99);

/**
 * The series so far, deterministic and free (no model call): the earlier issues' line (kept from the issue before), then
 * the issue just finished — its title, logline, how its last page ends, and who is in it. Cut from the front to
 * SET_LIMITS.soFarChars, so the most recent story is what stays.
 */
export const seriesSoFar = (
  prev: { brief: { title?: string; logline?: string }; pages: { n: number; summary?: string }[]; cast: { name?: string; tier?: string }[]; memberOf?: SeriesPointer[] },
  prevN: number
): string => {
  const before = prev.memberOf?.[0]?.soFar ? `${prev.memberOf[0].soFar} ` : '';
  const last = [...prev.pages].sort((a, b) => b.n - a.n)[0];
  const cast = prev.cast
    .filter((c) => c.tier !== 'extra')
    .map((c) => line(c.name, 40))
    .filter(Boolean)
    .slice(0, 6);
  const parts = [
    `Issue ${prevN}: "${line(prev.brief.title, 120) || 'Untitled'}"${prev.brief.logline ? ` — ${line(prev.brief.logline, 200)}` : ''}.`,
    last?.summary ? `It ended: ${line(last.summary, 200)}.` : '',
    cast.length ? `Cast: ${cast.join(', ')}.` : ''
  ].filter(Boolean);
  const text = `${before}${parts.join(' ')}`.replace(/\s+/g, ' ').trim();
  return text.length > SET_LIMITS.soFarChars ? `…${text.slice(-(SET_LIMITS.soFarChars - 1))}` : text;
};

/** The next issue's number in a series (one after the highest). */
export const nextIssueNumber = (set: ComicSet | null | undefined): number => (set?.members.length ? Math.max(...set.members.map((m) => m.n)) + 1 : 2);

/** "Moon Pirates · Issue 2": an issue's starting title (the person can rename it). */
export const issueTitleFor = (seriesTitle: string, n: number): string => `${line(seriesTitle, SET_LIMITS.titleChars) || 'Untitled series'} · Issue ${n}`;

/** The cover badge words for issue n ("No. 2"). */
export const issueBadgeText = (n: number): string => `No. ${n}`;
/** A badge the series wrote ("No. <n>"): renumbering may rewrite it; any other words are the person's and stay. */
export const isIssueBadgeText = (text: unknown): boolean => typeof text === 'string' && /^No\. \d{1,3}$/.test(text);

/** "Start issue 2", or "Make book 2" for kids. */
export const startIssueLabel = (n: number, kids = false): string => (kids ? `Make book ${n}` : `Start issue ${n}`);

/**
 * The Director's series card (start_next_issue / add_to_series): one free button. 'start' starts the next issue ('Start
 * issue 2', or 'Make book 2' for kids); 'series' makes this comic issue 1 of a series without a new issue yet.
 */
export interface NextIssueCard {
  type: 'next_issue';
  id: string;
  mode: 'start' | 'series';
  /** The new issue's number when it is known (a comic in no series starts issue 2). */
  n?: number;
  /** The series' title, when the comic is in one. */
  seriesTitle?: string;
  /** Kids' words ("Make book 2"). */
  kids?: true;
}

/** The card's button words. */
export const nextIssueCardLabel = (card: Pick<NextIssueCard, 'mode' | 'n' | 'kids'>): string =>
  card.mode === 'series' ? 'Make it a series' : card.n ? startIssueLabel(card.n, !!card.kids) : card.kids ? 'Make the next book' : 'Start the next issue';

/** "3 issues". */
export const issuesWord = (count: number): string => `${count} ${count === 1 ? 'issue' : 'issues'}`;

// ── Public shapes (publication snapshots; never project ids) ─────────────────

/** One issue as the series page lists it (built from the issue's live publication at refresh time). */
export interface PublicSetMember {
  slug: string;
  n: number;
  title: string;
  description?: string;
  pageCount: number;
  aspect?: AspectRatio;
  rating?: 'G' | 'PG' | 'PG-13';
  /** The issue's cover, copied into the series' own pub/<key>/m/ folder. */
  cover?: { path: string; w?: number; h?: number };
}

/** The series page's list (snapshot.set). */
export interface PublicSeries {
  kind: SetKind;
  count: number;
  members: PublicSetMember[];
}

/** An issue's pointer to its series page (snapshot.memberOf), present only when the series is at least as public. */
export interface PublicSeriesPointer {
  slug: string;
  title: string;
  n: number;
  count: number;
}

const SLUG = /^[A-Za-z0-9]{17}$/;
const RATINGS = new Set(['G', 'PG', 'PG-13']);
const ASPECTS = new Set(['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9', '9:21']);

/** A series payload's list, shape-checked (readers trust nothing): bad cards are dropped, never guessed. */
export const readPublicSeries = (raw: unknown): PublicSeries | null => {
  if (!isObj(raw) || raw.kind !== 'series' || !Array.isArray(raw.members)) return null;
  const members: PublicSetMember[] = [];
  for (const m of raw.members) {
    if (!isObj(m) || typeof m.slug !== 'string' || !SLUG.test(m.slug) || !isIssueNumber(m.n)) continue;
    const card: PublicSetMember = { slug: m.slug, n: m.n, title: line(m.title, 200) || `Issue ${m.n}`, pageCount: Number.isInteger(m.pageCount) && (m.pageCount as number) > 0 ? (m.pageCount as number) : 0 };
    const description = line(m.description, SET_LIMITS.memberDescriptionChars);
    if (description) card.description = description;
    if (typeof m.aspect === 'string' && ASPECTS.has(m.aspect)) card.aspect = m.aspect as AspectRatio;
    if (typeof m.rating === 'string' && RATINGS.has(m.rating)) card.rating = m.rating as PublicSetMember['rating'];
    if (isObj(m.cover) && typeof m.cover.path === 'string' && m.cover.path.startsWith('pub/')) {
      card.cover = { path: m.cover.path, ...(typeof m.cover.w === 'number' ? { w: m.cover.w } : {}), ...(typeof m.cover.h === 'number' ? { h: m.cover.h } : {}) };
    }
    members.push(card);
  }
  members.sort((a, b) => a.n - b.n);
  return { kind: 'series', count: members.length, members };
};

/** An issue snapshot's pointer, shape-checked. */
export const readPublicPointer = (raw: unknown): PublicSeriesPointer | null => {
  if (!isObj(raw) || typeof raw.slug !== 'string' || !SLUG.test(raw.slug) || !isIssueNumber(raw.n)) return null;
  const count = isIssueNumber(raw.count) ? Math.max(raw.count, raw.n) : raw.n;
  return { slug: raw.slug, title: line(raw.title, SET_LIMITS.titleChars) || 'Series', n: raw.n, count };
};

/** The issue after `n` on the series page (the End card's "Next: Issue 3"), if it is listed. */
export const nextMemberAfter = (series: PublicSeries | null, n: number): PublicSetMember | null =>
  series?.members.find((m) => m.n > n) ?? null;

/** "Moon Pirates · Issue 2 of 4" for the reader's top bar; "2/4" when it is narrow. */
export const issueHudLine = (p: PublicSeriesPointer, narrow = false): string =>
  narrow ? `${p.n}/${p.count}` : `${p.title} · Issue ${p.n}${p.count > 1 ? ` of ${p.count}` : ''}`;

/** The maximum of the members' ratings (a series is as grown-up as its most grown-up issue). */
export const maxRating = (ratings: readonly (string | undefined)[]): 'G' | 'PG' | 'PG-13' | undefined => {
  const order = ['G', 'PG', 'PG-13'] as const;
  let best = -1;
  for (const r of ratings) best = Math.max(best, order.indexOf(r as (typeof order)[number]));
  return best >= 0 ? order[best] : undefined;
};
