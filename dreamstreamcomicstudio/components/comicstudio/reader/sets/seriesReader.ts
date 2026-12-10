// Series on the reader's side (PUB-2): the device-local Follow list, where this device left off in a series, and the
// next issue for an issue's End card. Read-only: the series payload is the same public snapshot every link serves, fetched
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

/** Where this device left off in a series: the most recent issue read and its page (this tab's own history). */
export function continueIn(series: PublicSeries | null, reads = safeReads()): { member: PublicSetMember; page: number } | null {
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

function safeReads(): { slug: string; page: number; lastPage: number; at: number }[] {
  try {
    return libraryReads();
  } catch {
    return [];
  }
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
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!pointer || !nearEnd || asked.current === pointer.slug) return;
    asked.current = pointer.slug;
    const controller = new AbortController();
    void load(pointer.slug, { signal: controller.signal })
      .then((payload) => {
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
