// Series on the reader's side (PUB-2): the device-local Follow list, where this device left off in a series (its own
// device-local places), and the next issue for an issue's End card. Read-only: the series payload is the same public snapshot every link serves, fetched
// once on an event (the reader reaching the last two pages), never on a timer.

import { useEffect, useRef, useState } from 'react';
import type { ComicDoc } from '../../../../shared/comic/doc';
import { nextMemberAfter, nextVisibleAfter, readPublicPointer, readPublicSeries, visibleMembers, type PublicSeries, type PublicSetMember } from '../../../../shared/comic/release/set';
import { releasedMembers } from '../../../../shared/comic/release/schedule';
import { libraryReads } from '../../../../services/libraryDiscovery';
import { loadPublicComicBySlug } from '../../studioApi';

const SLUG = /^[A-Za-z0-9]{17}$/;

// Follow lives in services/seriesFollow.ts (the Library's shelf reads the same list).
export { followedSeries, setFollowed } from '../../../../services/seriesFollow';

/**
 * Where this device left off in each series' issues: the issue's slug, the page and how many pages it has, and when.
 * Device-local (this browser, every tab), slugs and page numbers only, the newest PLACES_MAX kept. Written by an issue's
 * reader whenever its snapshot links to a series, whatever the link's visibility (a family link included), for a reader
 * who is not signed in: a signed-in reader's places follow their Library history and its consent, never this list.
 */
const PLACES_KEY = 'ds.series.places.v1';
const PLACES_MAX = 48;
const PLACE_PAGE_MAX = 500;

export interface SeriesPlace {
  slug: string;
  page: number;
  lastPage: number;
  at: number;
}

const validPlace = (p: unknown): p is SeriesPlace => {
  const r = p as SeriesPlace;
  return (
    !!r &&
    typeof r.slug === 'string' &&
    SLUG.test(r.slug) &&
    Number.isInteger(r.page) &&
    Number.isInteger(r.lastPage) &&
    r.page >= 1 &&
    r.page <= r.lastPage &&
    r.lastPage <= PLACE_PAGE_MAX &&
    Number.isFinite(r.at)
  );
};

/** This device's places in series issues, newest first (empty when storage is off). */
export function seriesPlaces(): SeriesPlace[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PLACES_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter(validPlace).sort((a, b) => b.at - a.at).slice(0, PLACES_MAX) : [];
  } catch {
    return [];
  }
}

/** Remember this device's page in one issue (the newest place per issue; never more than PLACES_MAX). */
export function rememberSeriesPlace(slug: string, page: number, lastPage: number, now = Date.now()): void {
  const next: SeriesPlace = { slug, page, lastPage, at: now };
  if (!validPlace(next)) return;
  try {
    const old = seriesPlaces();
    if (old[0]?.slug === slug && old[0].page === page && old[0].lastPage === lastPage) return;
    window.localStorage.setItem(PLACES_KEY, JSON.stringify([next, ...old.filter((p) => p.slug !== slug)].slice(0, PLACES_MAX)));
  } catch {
    /* Storage can be off; the reader works the same without it. */
  }
}

/**
 * Where this device left off in a series: the most recent issue read and its page, from this device's series places
 * (and this tab's Library history, which a guest's public reading also keeps).
 */
export function continueIn(
  all: PublicSeries | null,
  reads: { slug: string; page: number; lastPage: number; at: number }[] = deviceReads(),
  now: number = Date.now()
): { member: PublicSetMember; page: number } | null {
  if (!all) return null;
  // PUB-5: only issues that are out can be continued into (one still to come is its Coming soon page).
  const series: PublicSeries = { ...all, members: releasedMembers(all.members, now) };
  const bySlug = new Map(series.members.map((m) => [m.slug, m]));
  const hit = reads.filter((r) => bySlug.has(r.slug)).sort((a, b) => b.at - a.at)[0];
  if (!hit) return null;
  const member = bySlug.get(hit.slug)!;
  // Finished it: the next issue from its start, when there is one.
  if (hit.page >= hit.lastPage) {
    const next = nextMemberAfter(series, member.n);
    return next ? { member: next, page: 1 } : null;
  }
  return { member, page: hit.page };
}

function deviceReads(): { slug: string; page: number; lastPage: number; at: number }[] {
  let tab: { slug: string; page: number; lastPage: number; at: number }[] = [];
  try {
    tab = libraryReads();
  } catch {
    tab = [];
  }
  return [...seriesPlaces(), ...tab];
}

export interface NextIssueLink {
  href: string;
  label: string;
  title: string;
  coverUrl?: string;
  /** PUB-5: the next issue is still to come (its time), and the series page to wait on. */
  availableAt?: number;
  seriesHref?: string;
}

/**
 * An issue's "Next: Issue 3": once the reader reaches the last two pages, the series page is read once (the edge's
 * public payload) and the next listed issue fills the End card's slot. Nothing for a comic without a series link.
 */
export function useNextIssue(doc: ComicDoc | null, nearEnd: boolean, load: typeof loadPublicComicBySlug = loadPublicComicBySlug): NextIssueLink | undefined {
  const pointer = readPublicPointer(doc?.issueOf);
  const [next, setNext] = useState<NextIssueLink | undefined>();
  // The series page this reader has READ (once is enough). A read cut short (the reader turned back, which ends this
  // effect; a backend waking; an offline moment) leaves it unset, so the next time the reader reaches the end — an event,
  // never a timer — it is read again.
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!pointer || !nearEnd || done.current === pointer.slug) return;
    const controller = new AbortController();
    const slug = pointer.slug;
    void load(slug, { signal: controller.signal })
      .then((payload) => {
        if (controller.signal.aborted) return;
        done.current = slug;
        const read = readPublicSeries((payload?.doc as ComicDoc | undefined)?.series);
        const series = read?.kind === 'series' ? read : null;
        // PUB-5: the next issue a reader may see now: one that is out, or one still to come where the series shows them.
        const now = Date.now();
        const member = nextVisibleAfter(series, pointer.n, now);
        if (!member) return;
        const cover = member.cover?.path ? (payload.urls as Record<string, string> | undefined)?.[member.cover.path] : undefined;
        const upcoming = typeof member.releaseAt === 'number' && member.releaseAt > now;
        setNext({
          href: `/c/${member.slug}`,
          label: `Issue ${member.n}`,
          title: member.title,
          ...(cover ? { coverUrl: cover } : {}),
          ...(upcoming ? { availableAt: member.releaseAt, seriesHref: `/c/${slug}` } : {})
        });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [pointer?.slug, pointer?.n, nearEnd, load]);
  return next;
}

/** The collection a story is being read in (PUB-3): its place there, the next story and the way back to the contents. */
export interface StoryPlace {
  slug: string;
  title: string;
  n: number;
  count: number;
  contentsHref: string;
  next?: { href: string; title: string; coverUrl?: string };
}

/** Where the collection a story was opened from is kept once it leaves the address bar: this history entry's state. */
export const IN_COLLECTION_STATE = 'inCollection';

/**
 * Read `?in=<collection>` once and take it out of the address bar, so a copied story link never carries a shelf. The slug
 * moves into this history entry's state, which a reload, a tab the browser discarded and reopened, and Back to this entry
 * all keep (owner decision 25: coming back is seamless), and which never travels with a copied link.
 */
let taken: { path: string; slug: string | null } | null = null;
export function takeInParam(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const inSlug = url.searchParams.get('in');
    if (inSlug === null) {
      // Asked again for the same page (React may run an initializer twice): the value already taken.
      if (taken && taken.path === url.pathname) return taken.slug;
      // Back on this entry after a reload or a discarded tab: the slug this entry kept.
      const kept = (window.history.state as Record<string, unknown> | null)?.[IN_COLLECTION_STATE];
      return typeof kept === 'string' && SLUG.test(kept) ? kept : null;
    }
    const slug = SLUG.test(inSlug) ? inSlug : null;
    taken = { path: url.pathname, slug };
    url.searchParams.delete('in');
    const state = window.history.state && typeof window.history.state === 'object' ? (window.history.state as Record<string, unknown>) : {};
    const next: Record<string, unknown> = { ...state };
    if (slug) next[IN_COLLECTION_STATE] = slug;
    else delete next[IN_COLLECTION_STATE];
    window.history.replaceState(next, '', `${url.pathname}${url.search}${url.hash}`);
    return slug;
  } catch {
    return null;
  }
}

/** Tests: forget the slug taken on this page (a fresh page load). */
export const __forgetTakenInParam = (): void => {
  taken = null;
};

/**
 * A story opened from a collection page: the collection is read once (an event: the reader opening with `?in=`), and only
 * when it lists this story does the reader show "Story 2 of 4 · Contents" and the End card's "Next story". Never a timer.
 */
export function useStoryPlace(slug: string | undefined, inSlug: string | null, load: typeof loadPublicComicBySlug = loadPublicComicBySlug): StoryPlace | undefined {
  const [place, setPlace] = useState<StoryPlace | undefined>();
  useEffect(() => {
    if (!slug || !inSlug || inSlug === slug) return;
    const controller = new AbortController();
    void load(inSlug, { signal: controller.signal })
      .then((payload) => {
        if (controller.signal.aborted) return;
        const doc = payload?.doc as ComicDoc | undefined;
        const read = readPublicSeries(doc?.series);
        if (!read || read.kind !== 'collection') return;
        // PUB-5: a collection lists the stories that are out (one still to come joins it at its time).
        const set = { ...read, members: visibleMembers(read, Date.now()) };
        const at = set.members.findIndex((m) => m.slug === slug);
        if (at < 0) return;
        const next = set.members[at + 1];
        const urls = (payload?.urls as Record<string, string> | undefined) ?? {};
        setPlace({
          slug: inSlug,
          title: doc?.brief?.title || 'Collection',
          n: at + 1,
          count: set.members.length,
          contentsHref: `/c/${inSlug}#contents`,
          ...(next ? { next: { href: `/c/${next.slug}?in=${inSlug}`, title: next.title, ...(next.cover?.path && urls[next.cover.path] ? { coverUrl: urls[next.cover.path] } : {}) } } : {})
        });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [slug, inSlug, load]);
  return place;
}
