// Series on the reader's side (PUB-2): the device-local Follow list, where this device left off in a series (its own
// device-local places), and the next issue for an issue's End card. Read-only: the series payload is the same public snapshot every link serves, fetched
// once on an event (the reader reaching the last two pages), never on a timer.

import { useEffect, useRef, useState } from 'react';
import type { ComicDoc } from '../../../../shared/comic/doc';
import { nextMemberAfter, readPublicPointer, readPublicSeries, type PublicSeries, type PublicSetMember } from '../../../../shared/comic/release/set';
import { libraryReads } from '../../../../services/libraryDiscovery';
import { loadPublicComicBySlug } from '../../studioApi';

const FOLLOW_KEY = 'ds.series.follow.v1';
const FOLLOW_MAX = 24;
const SLUG = /^[A-Za-z0-9]{17}$/;

/** The series this device follows (no account; this browser only). */
export function followedSeries(): string[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(FOLLOW_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === 'string' && SLUG.test(s)).slice(0, FOLLOW_MAX) : [];
  } catch {
    return [];
  }
}

/** Follow or stop following a series on this device. Returns whether it is followed now. */
export function setFollowed(slug: string, on: boolean): boolean {
  if (!SLUG.test(slug)) return false;
  const next = [slug, ...followedSeries().filter((s) => s !== slug)].slice(0, FOLLOW_MAX);
  try {
    window.localStorage.setItem(FOLLOW_KEY, JSON.stringify(on ? next : next.filter((s) => s !== slug)));
  } catch {
    return false;
  }
  return on;
}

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
export function continueIn(series: PublicSeries | null, reads: { slug: string; page: number; lastPage: number; at: number }[] = deviceReads()): { member: PublicSetMember; page: number } | null {
  if (!series) return null;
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
        const series = readPublicSeries((payload?.doc as ComicDoc | undefined)?.series);
        const member = nextMemberAfter(series, pointer.n);
        if (!member) return;
        const cover = member.cover?.path ? (payload.urls as Record<string, string> | undefined)?.[member.cover.path] : undefined;
        setNext({ href: `/c/${member.slug}`, label: `Issue ${member.n}`, title: member.title, ...(cover ? { coverUrl: cover } : {}) });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [pointer?.slug, pointer?.n, nearEnd, load]);
  return next;
}
