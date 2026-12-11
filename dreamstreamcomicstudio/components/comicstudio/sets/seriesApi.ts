// The series routes (PUB-2; server/src/routes/comicSets.ts), for the studio and My comics. Free: nothing here spends.
// Errors come back as the friendly ApiError the rest of the studio shows (services/apiClient.ts).

import { post, put } from '../../../services/apiClient';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { visibilityAtLeast } from '../../../shared/comic/release/set';
import { userFacingErrorMessage } from '../../../services/apiErrors';
import { getPublication, publishComic } from '../studioApi';

/** A series step's failure in calm words: the server's own sentence when it is one meant for people, else `fallback`. */
export const seriesErrorWords = (err: unknown, fallback: string): string => userFacingErrorMessage(err, fallback);

const projectPath = (id: string) => `/api/comic/projects/${encodeURIComponent(id)}`;

export interface StartedIssue {
  projectId: string;
  setId: string;
  n: number;
  doc?: ComicDoc;
}

/** Start issue N+1 from a comic (it becomes issue 1 of a series when it is in none). */
export async function startNextIssue(projectId: string): Promise<StartedIssue> {
  const res = await post<Record<string, never>, { projectId?: unknown; setId?: unknown; n?: unknown; doc?: unknown }>(`${projectPath(projectId)}/next-issue`, {});
  if (typeof res?.projectId !== 'string' || typeof res.setId !== 'string' || typeof res.n !== 'number') throw new Error('The new issue could not be opened. Try again.');
  return { projectId: res.projectId, setId: res.setId, n: res.n };
}

/** Make a series around one comic (issue 1). */
export async function makeSeries(fromProjectId: string): Promise<{ setId: string }> {
  const res = await post<{ fromProjectId: string }, { setId?: unknown }>('/api/comic/sets', { fromProjectId });
  if (typeof res?.setId !== 'string') throw new Error('The series could not be made. Try again.');
  return { setId: res.setId };
}

export type MembersChange = { add: string } | { remove: string } | { order: string[] };

/** Add, remove or reorder a series' issues. Returns the order the server keeps. */
export async function changeSeriesMembers(setId: string, change: MembersChange): Promise<{ projectId: string; n: number }[]> {
  const res = await put<MembersChange, { members?: unknown }>(`${projectPath(setId)}/set/members`, change);
  return Array.isArray(res?.members) ? (res.members as { projectId: string; n: number }[]) : [];
}

/** What a new collection starts as (PUB-3): the person's own comics, its wrapper, a family shelf, a masthead. */
export interface NewCollection {
  projectIds: string[];
  wrapper?: 'magazine' | 'anthology' | 'treasury' | 'zine';
  family?: boolean;
  masthead?: string;
}

/** Make a collection of the person's own comics (My comics' New collection, the Director's card). Free. */
export async function createCollection(input: NewCollection): Promise<{ setId: string }> {
  const res = await post<NewCollection & { kind: 'collection' }, { setId?: unknown }>('/api/comic/sets', { kind: 'collection', ...input });
  if (typeof res?.setId !== 'string') throw new Error('The collection could not be made. Try again.');
  return { setId: res.setId };
}

/** Before a delete (My comics): a comic leaves every set it is in, a set lets its members go. */
export async function leaveSeries(projectId: string): Promise<void> {
  await post<Record<string, never>, unknown>(`${projectPath(projectId)}/leave-sets`, {});
}

/**
 * "Also update the series page" (the Share sheet, after an issue publishes): the series' own publish, at the issue's
 * visibility or more (a public series stays public when an unlisted issue goes out; the server lists only issues at
 * least as public as the page).
 */
export async function updateSeriesPage(setId: string, issueVisibility: 'unlisted' | 'public'): Promise<PublicationOwnerView | null> {
  const current = await getPublication(setId).catch(() => null);
  const live = !!current?.slug && current.status === 'live';
  const visibility = live && visibilityAtLeast(current!.visibility, issueVisibility) ? (current!.visibility as 'unlisted' | 'public') : issueVisibility;
  return publishComic(setId, { visibility });
}
