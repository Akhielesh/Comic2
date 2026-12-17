// Series and collections (PUB-2, PUB-3; docs/features/series-and-collections.md): a series or a collection (a magazine,
// an anthology, a treasury, a zine, a family shelf) is itself a comic project whose doc carries `set` (its pages stay
// []), and each member's doc carries a server-written pointer back to it (`memberOf`: at most one series and up to eight
// collections). Types, limits, normalizers, the visibility rule and the words every surface uses. Pure, no network.
// doc.ts imports the normalizers (this file imports only types from doc.ts, so there is no cycle).
//
// Membership is written only by the server (sets/service.ts, the `set` and `member_of` ops, never client-patchable); a
// collection's own design (its wrapper, masthead, issue line, editor's note, cover and cover lines) is the person's, through
// the `collection` op (release/collection.ts). What readers get is a public copy built at publish time: slugs, never
// project ids (PublicSeries, PublicSeriesPointer).

import type { AspectRatio } from '../doc.js';
import { isUnreleased, normalizeRhythm, readReleaseAt, type SetRhythm } from './schedule.js';

export type SetKind = 'series' | 'collection';
export const SET_KINDS: readonly SetKind[] = ['series', 'collection'];

/** One issue of a series or story of a collection: its project and its number (1 = the first). Server-written. */
export interface SetMember {
  projectId: string;
  n: number;
}

/** How a collection is dressed (PUB-3): a magazine, an anthology, a treasury (the kids' default) or a zine. */
export type SetWrapper = 'magazine' | 'anthology' | 'treasury' | 'zine';
export const SET_WRAPPERS: readonly SetWrapper[] = ['magazine', 'anthology', 'treasury', 'zine'];
/** The four ways a mosaic cover lays out the stories' covers. */
export type MosaicLayout = 'grid' | 'fan' | 'hero' | 'mosaic';
export const MOSAIC_LAYOUTS: readonly MosaicLayout[] = ['grid', 'fan', 'hero', 'mosaic'];
/** Where a collection's cover comes from: the stories' covers laid out (free), or one story's own cover. */
export type SetCoverFrom = { kind: 'mosaic'; layout: MosaicLayout } | { kind: 'member'; projectId: string };

/**
 * A set project's membership. The set's title and logline are its own brief.title and brief.logline. A collection also
 * keeps its design here (every field optional; absent on a series, where normalizeSet drops them).
 */
export interface ComicSet {
  v: 1;
  kind: SetKind;
  members: SetMember[];
  /** Collections: the wrapper (absent = the default: treasury for kids, magazine otherwise; collection.ts wrapperOf). */
  wrapper?: SetWrapper;
  /** Collections: a family shelf. Published by link only, whatever is asked (server-enforced), so never in the Library. */
  family?: true;
  /** Collections: the masthead over the cover (≤ 40; absent = the title). */
  masthead?: string;
  /** Collections: the issue line ("No. 1 · Winter 2026", ≤ 60). */
  issueLine?: string;
  /** Collections: the editor's note (≤ 600), a page of its own after the contents. */
  note?: string;
  /** Collections: where the cover comes from (absent = a grid mosaic). */
  cover?: SetCoverFrom;
  /** Collections: stories whose title is NOT a cover line (their project ids; the lines are the stories' public titles). */
  hiddenLines?: string[];
  /** PUB-5, series: how often it comes out (suggests the When chips and Release one a week; nothing runs on it). */
  rhythm?: SetRhythm;
  /** PUB-5, series: false hides issues that are not out yet from the series page (absent: they show as "Arrives …"). */
  showUpcoming?: false;
}

/** PUB-5: a series' own settings, cleaned (the rest of a series is its members). */
export const normalizeSeriesFields = (raw: Record<string, unknown>): Pick<ComicSet, 'rhythm' | 'showUpcoming'> => {
  const rhythm = normalizeRhythm(raw.rhythm);
  return { ...(rhythm ? { rhythm } : {}), ...(raw.showUpcoming === false ? { showUpcoming: false as const } : {}) };
};

/**
 * A member's pointer to a set it belongs to (server-written; at most one series and SET_LIMITS.collectionsPerComic
 * collections). `title` is the set's title when written.
 */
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
  /** Stories in one collection. */
  stories: 12,
  /** Collections one comic can be in (a series is one more). */
  collectionsPerComic: 8,
  /** A collection's masthead. */
  mastheadChars: 40,
  /** A collection's issue line ("No. 1 · Winter 2026"). */
  issueLineChars: 60,
  /** A collection's editor's note. */
  noteChars: 600,
  /** Cover lines a collection's cover shows (from its stories' titles). */
  coverLines: 5,
  /** One cover line. */
  coverLineChars: 60,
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

/** A short paragraph (an editor's note): line breaks kept (at most two in a row), other control characters out. */
const paragraph = (raw: unknown, max: number): string =>
  typeof raw === 'string'
    ? Array.from(
        raw
          .replace(/\r\n?/g, '\n')
          // eslint-disable-next-line no-control-regex
          .replace(/[\u0000-\u0009\u000B-\u001F\u007F\u2028\u2029]/g, ' ')
          .replace(/[ \t]+/g, ' ')
          .replace(/ *\n */g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim()
      )
        .slice(0, max)
        .join('')
        .trim()
    : '';

/** One line of the person's own words for a set (or '' when there are none). */
export const setWords = (raw: unknown, max: number): string => line(raw, max);

const normalizeCoverFrom = (raw: unknown, ids: ReadonlySet<string>): SetCoverFrom | null => {
  if (!isObj(raw)) return null;
  if (raw.kind === 'mosaic' && (MOSAIC_LAYOUTS as readonly unknown[]).includes(raw.layout)) return { kind: 'mosaic', layout: raw.layout as MosaicLayout };
  if (raw.kind === 'member' && typeof raw.projectId === 'string' && ids.has(raw.projectId)) return { kind: 'member', projectId: raw.projectId };
  return null;
};

/**
 * A collection's design fields, cleaned (each one optional; malformed ones are dropped). `ids` are the collection's
 * members: a cover from a story, or a hidden cover line, must name one of them.
 */
export const normalizeCollectionFields = (raw: Record<string, unknown>, ids: ReadonlySet<string>): Omit<ComicSet, 'v' | 'kind' | 'members'> => {
  const out: Omit<ComicSet, 'v' | 'kind' | 'members'> = {};
  if ((SET_WRAPPERS as readonly unknown[]).includes(raw.wrapper)) out.wrapper = raw.wrapper as SetWrapper;
  if (raw.family === true) out.family = true;
  const masthead = line(raw.masthead, SET_LIMITS.mastheadChars);
  if (masthead) out.masthead = masthead;
  const issueLine = line(raw.issueLine, SET_LIMITS.issueLineChars);
  if (issueLine) out.issueLine = issueLine;
  const note = paragraph(raw.note, SET_LIMITS.noteChars);
  if (note) out.note = note;
  const cover = normalizeCoverFrom(raw.cover, ids);
  if (cover) out.cover = cover;
  if (Array.isArray(raw.hiddenLines)) {
    const hidden = [...new Set(raw.hiddenLines.filter((id): id is string => typeof id === 'string' && ids.has(id)))].slice(0, SET_LIMITS.stories);
    if (hidden.length) out.hiddenLines = hidden;
  }
  return out;
};

/**
 * A stored set, cleaned: known kind, safe unique project ids, members renumbered 1..n in their stored order (the order
 * IS the reading order), capped (100 issues, 12 stories). A collection keeps its design fields; a series never carries
 * them. null when malformed (normalizeDoc then drops it).
 */
export const normalizeSet = (raw: unknown): ComicSet | null => {
  if (!isObj(raw) || !(SET_KINDS as readonly unknown[]).includes(raw.kind) || !Array.isArray(raw.members)) return null;
  const kind = raw.kind as SetKind;
  const cap = kind === 'collection' ? SET_LIMITS.stories : SET_LIMITS.issues;
  const seen = new Set<string>();
  const members: SetMember[] = [];
  const sorted = [...raw.members].filter(isObj).sort((a, b) => (isIssueNumber(a.n) ? a.n : 1e6) - (isIssueNumber(b.n) ? b.n : 1e6));
  for (const m of sorted) {
    if (typeof m.projectId !== 'string' || !SAFE_ID.test(m.projectId) || seen.has(m.projectId)) continue;
    seen.add(m.projectId);
    members.push({ projectId: m.projectId, n: members.length + 1 });
    if (members.length >= cap) break;
  }
  if (kind === 'series') return { v: 1, kind, members, ...normalizeSeriesFields(raw) };
  return { v: 1, kind, members, ...normalizeCollectionFields(raw, new Set(members.map((m) => m.projectId))) };
};

/**
 * A comic's stored pointers, cleaned: at most one series and SET_LIMITS.collectionsPerComic collections, one per set.
 * Empty → null (normalizeDoc drops the key).
 */
export const normalizeMemberOf = (raw: unknown): SeriesPointer[] | null => {
  if (!Array.isArray(raw)) return null;
  const out: SeriesPointer[] = [];
  const seen = new Set<string>();
  let collections = 0;
  for (const p of raw) {
    if (!isObj(p) || !(SET_KINDS as readonly unknown[]).includes(p.kind) || typeof p.setId !== 'string' || !SAFE_ID.test(p.setId) || !isIssueNumber(p.n) || seen.has(p.setId)) continue;
    if (p.kind === 'series' && out.some((o) => o.kind === 'series')) continue;
    if (p.kind === 'collection' && collections >= SET_LIMITS.collectionsPerComic) continue;
    seen.add(p.setId);
    if (p.kind === 'collection') collections += 1;
    const soFar = p.kind === 'series' && typeof p.soFar === 'string' ? p.soFar.trim().slice(-SET_LIMITS.soFarChars) : '';
    out.push({ setId: p.setId, kind: p.kind as SetKind, n: p.n, title: line(p.title, SET_LIMITS.titleChars), ...(soFar ? { soFar } : {}) });
  }
  return out.length ? out : null;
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

/** Whether a doc is a set project, a series or a collection (its own page in the studio, never drawn, never planned). */
export const isSetDoc = (doc: { set?: unknown } | null | undefined): boolean =>
  !!doc && isObj(doc.set) && (SET_KINDS as readonly unknown[]).includes((doc.set as { kind?: unknown }).kind);
/** Whether a doc is a collection (a magazine, anthology, treasury, zine or family shelf). */
export const isCollectionDoc = (doc: { set?: unknown } | null | undefined): boolean => !!doc && isObj(doc.set) && (doc.set as { kind?: unknown }).kind === 'collection';
/** Whether a doc is a series project. */
export const isSeriesDoc = (doc: { set?: unknown } | null | undefined): boolean => !!doc && isObj(doc.set) && (doc.set as { kind?: unknown }).kind === 'series';

/** The series an issue belongs to, if any. */
export const seriesOf = (doc: { memberOf?: SeriesPointer[] } | null | undefined): SeriesPointer | null => doc?.memberOf?.find((p) => p.kind === 'series') ?? null;
/** The collections a comic is in (PUB-3), in the order they were joined. */
export const collectionsOf = (doc: { memberOf?: SeriesPointer[] } | null | undefined): SeriesPointer[] => (doc?.memberOf ?? []).filter((p) => p.kind === 'collection');
/** Every set a comic is in: its series first, then its collections. */
export const setsOf = (doc: { memberOf?: SeriesPointer[] } | null | undefined): SeriesPointer[] => {
  const series = seriesOf(doc);
  return [...(series ? [series] : []), ...collectionsOf(doc)];
};

/**
 * A comic's pointers with the one for `setId` replaced by `next` (or removed when null), every other pointer kept: a
 * story's collections never lose each other when one of them changes. A new series pointer replaces the old one (one
 * series at most).
 */
export const withPointer = (memberOf: readonly SeriesPointer[] | undefined, setId: string, next: SeriesPointer | null): SeriesPointer[] | null => {
  const rest = (memberOf ?? []).filter((p) => p.setId !== setId && !(next?.kind === 'series' && p.kind === 'series'));
  const out = next ? (next.kind === 'series' ? [next, ...rest] : [...rest, next]) : rest;
  return normalizeMemberOf(out);
};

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
  const kept = seriesOf(prev)?.soFar;
  const before = kept ? `${kept} ` : '';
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
  /** PUB-5: when it comes out, while that is still ahead at the refresh (readers hide it, or show "Arrives …", till then). */
  releaseAt?: number;
}

/**
 * A collection's public front (PUB-3): the words and dress its page shows. Every word passed the publish text gate when
 * the page was published (the cover lines are the listed stories' own public titles).
 */
export interface PublicCollectionFront {
  wrapper: SetWrapper;
  masthead?: string;
  issueLine?: string;
  note?: string;
  lines?: string[];
  /** How the cover was laid out when published (a refresh redraws it the same way as stories come and go). */
  layout?: MosaicLayout;
  /** The story whose own cover is the collection's cover, by its slug (absent: a mosaic). */
  coverSlug?: string;
}

/** A set page's list (snapshot.series): a series' issues or a collection's stories, and a collection's front. */
export interface PublicSeries {
  kind: SetKind;
  count: number;
  members: PublicSetMember[];
  /** Collections only. */
  front?: PublicCollectionFront;
  /** PUB-5, series: false = issues not out yet stay off the page until they are (absent: shown as "Arrives …"). */
  showUpcoming?: false;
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

/** A collection's front, shape-checked (readers trust nothing). */
export const readPublicFront = (raw: unknown): PublicCollectionFront | null => {
  if (!isObj(raw)) return null;
  const front: PublicCollectionFront = { wrapper: (SET_WRAPPERS as readonly unknown[]).includes(raw.wrapper) ? (raw.wrapper as SetWrapper) : 'magazine' };
  const masthead = line(raw.masthead, SET_LIMITS.mastheadChars);
  if (masthead) front.masthead = masthead;
  const issueLine = line(raw.issueLine, SET_LIMITS.issueLineChars);
  if (issueLine) front.issueLine = issueLine;
  const note = paragraph(raw.note, SET_LIMITS.noteChars);
  if (note) front.note = note;
  if (Array.isArray(raw.lines)) {
    const lines = raw.lines.map((l) => line(l, SET_LIMITS.coverLineChars)).filter(Boolean).slice(0, SET_LIMITS.coverLines);
    if (lines.length) front.lines = lines;
  }
  if ((MOSAIC_LAYOUTS as readonly unknown[]).includes(raw.layout)) front.layout = raw.layout as MosaicLayout;
  if (typeof raw.coverSlug === 'string' && /^[A-Za-z0-9]{17}$/.test(raw.coverSlug)) front.coverSlug = raw.coverSlug;
  return front;
};

/** A set payload's list, shape-checked (readers trust nothing): bad cards are dropped, never guessed. */
export const readPublicSeries = (raw: unknown): PublicSeries | null => {
  if (!isObj(raw) || !(SET_KINDS as readonly unknown[]).includes(raw.kind) || !Array.isArray(raw.members)) return null;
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
    const releaseAt = readReleaseAt(m.releaseAt);
    if (releaseAt !== undefined) card.releaseAt = releaseAt;
    members.push(card);
  }
  members.sort((a, b) => a.n - b.n);
  if (raw.kind === 'collection') return { kind: 'collection', count: members.length, members, front: readPublicFront(raw.front) ?? { wrapper: 'magazine' } };
  return { kind: 'series', count: members.length, members, ...(raw.showUpcoming === false ? { showUpcoming: false as const } : {}) };
};

/**
 * PUB-5: the members a reader sees at `now`: those out, and (on a series that shows upcoming issues) the ones still to
 * come, marked by their releaseAt. A collection lists only what is out.
 */
export const visibleMembers = (series: PublicSeries | null, now: number): PublicSetMember[] =>
  (series?.members ?? []).filter((m) => !isUnreleased(m.releaseAt, now) || (series?.kind === 'series' && series.showUpcoming !== false));

/** PUB-5: the next issue after `n` a reader may see at `now` (an upcoming one only where the series shows them). */
export const nextVisibleAfter = (series: PublicSeries | null, n: number, now: number): PublicSetMember | null =>
  visibleMembers(series, now).find((m) => m.n > n) ?? null;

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
