// Series membership (PUB-2; docs/features/series-and-collections.md). Every change here is free and server-written:
// Start issue N, add a comic to a series, remove one ("It stays in My comics"), reorder, and leave (before a delete).
//
// Ownership: every comic is loaded through getStudioSession(id, userId), which is owner-scoped, so another person's
// comic (or series) is a 404 like any missing one. Locks: the series is written under ITS session lock, then each issue's
// pointer under the issue's own lock, one at a time — never two locks held at once, so two tabs (or a publish holding an
// issue's lock) can't deadlock with a series change. A series whose page is live is refreshed after every change
// (refresh.ts), so readers see the new order or the missing issue at once.

import { randomUUID } from 'node:crypto';
import { createEmptyDoc, type ComicDoc } from '../../../../shared/comic/doc.js';
import type { DocOp } from '../../../../shared/comic/ops.js';
import {
  isIssueBadgeText,
  isSetDoc,
  issueBadgeText,
  issueTitleFor,
  nextIssueNumber,
  SET_LIMITS,
  seriesOf,
  seriesSoFar,
  type ComicSet,
  type SeriesPointer
} from '../../../../shared/comic/release/set.js';
import { logger } from '../../lib/logger.js';
import { getStudioSession, type StudioSession } from '../session.js';
import { StudioError, type AssetStore, type DocStore } from '../types.js';
import { copyIssueAssets, seedNextIssue } from './nextIssue.js';
import { refreshSet } from './refresh.js';

export interface SetsDeps {
  store: DocStore;
  assets: AssetStore;
  now?: () => number;
  /** The series page refresh after a change (tests swap it). */
  refresh?: (setId: string, userId: string) => Promise<void>;
}

const notFound = () => new StudioError('NOT_FOUND', "That comic doesn't exist or you don't have access to it.", { status: 404 });
const bad = (message: string, status = 400) => new StudioError(status === 409 ? 'CONFLICT' : 'BAD_REQUEST', message, { status });

/** One Start issue per person at a time (each copies up to 60 images): a second tap waits for the first to finish. */
const startingFor = new Set<string>();

const open = async (deps: SetsDeps, id: string, userId: string): Promise<StudioSession> => {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw notFound();
  return getStudioSession(id, userId, deps.store);
};
/** A series, or null when it is gone (deleted elsewhere). Never another person's: that is a 404 like a missing one. */
const openSeries = async (deps: SetsDeps, id: string, userId: string): Promise<StudioSession | null> => {
  try {
    const s = await open(deps, id, userId);
    return isSetDoc(s.doc) ? s : null;
  } catch (err) {
    if (err instanceof StudioError && err.status === 404) return null;
    throw err;
  }
};

const titleOf = (doc: ComicDoc): string => (doc.brief.title || '').trim().slice(0, SET_LIMITS.titleChars) || 'Untitled series';

/**
 * The ops that keep an issue in step with its place in a series: its pointer, and — when it still reads as the series
 * wrote it — its "Series · Issue N" title and its "No. N" badge. The person's own title or badge words are never touched.
 */
export const pointerOps = (doc: ComicDoc, pointer: SeriesPointer | null): DocOp[] => {
  const was = seriesOf(doc);
  const ops: DocOp[] = [];
  if (JSON.stringify(was) !== JSON.stringify(pointer)) ops.push({ op: 'member_of', value: pointer ? [pointer] : null });
  if (!pointer || !was || was.n === pointer.n) return ops;
  if (doc.brief.title === issueTitleFor(was.title, was.n)) ops.push({ op: 'brief', patch: { title: issueTitleFor(pointer.title, pointer.n) } });
  if (doc.cover.title === issueTitleFor(was.title, was.n)) ops.push({ op: 'cover', patch: { title: issueTitleFor(pointer.title, pointer.n) } });
  if (doc.cover.badge?.kind === 'text' && isIssueBadgeText(doc.cover.badge.text) && doc.cover.badge.text === issueBadgeText(was.n)) {
    ops.push({ op: 'cover', patch: { badge: { kind: 'text', text: issueBadgeText(pointer.n) } } });
  }
  return ops;
};

/** Write one issue's pointer under its own lock (skipped when it no longer exists or already points elsewhere). */
const writePointer = async (deps: SetsDeps, issueId: string, userId: string, setId: string, pointer: SeriesPointer | null): Promise<void> => {
  let session: StudioSession;
  try {
    session = await open(deps, issueId, userId);
  } catch (err) {
    if (err instanceof StudioError && err.status === 404) return;
    throw err;
  }
  await session.runExclusive(async () => {
    const current = seriesOf(session.doc);
    // Never take an issue away from another series it joined meanwhile.
    if (current && current.setId !== setId) return;
    const ops = pointerOps(session.doc, pointer);
    if (ops.length) session.commit(ops, { origin: 'job', label: pointer ? 'Series' : 'Left the series' });
  });
  await session.flush().catch(() => undefined);
};

/** Rewrite the series' members under its lock; returns the members before and after. */
const writeMembers = async (
  setSession: StudioSession,
  change: (set: ComicSet) => ComicSet['members']
): Promise<{ before: ComicSet['members']; after: ComicSet['members'] }> =>
  setSession.runExclusive(async () => {
    const set = setSession.doc.set!;
    const before = set.members.map((m) => ({ ...m }));
    const after = change(set).map((m, i) => ({ projectId: m.projectId, n: i + 1 }));
    if (after.length > SET_LIMITS.issues) throw bad(`A series holds up to ${SET_LIMITS.issues} issues.`);
    if (JSON.stringify(before) !== JSON.stringify(after)) setSession.commit([{ op: 'set', value: { v: 1, kind: 'series', members: after } }], { origin: 'job', label: 'Series' });
    return { before, after };
  });

/** Every issue whose number changed (or that joined) gets its pointer; every issue that left loses it. */
const syncPointers = async (deps: SetsDeps, userId: string, setSession: StudioSession, before: ComicSet['members'], after: ComicSet['members']) => {
  const title = titleOf(setSession.doc);
  const was = new Map(before.map((m) => [m.projectId, m.n]));
  for (const m of after) {
    if (was.get(m.projectId) === m.n) continue;
    await writePointer(deps, m.projectId, userId, setSession.projectId, { setId: setSession.projectId, kind: 'series', n: m.n, title });
  }
  const still = new Set(after.map((m) => m.projectId));
  for (const m of before) if (!still.has(m.projectId)) await writePointer(deps, m.projectId, userId, setSession.projectId, null);
};

const refreshAfter = async (deps: SetsDeps, setId: string, userId: string) => {
  try {
    await (deps.refresh ?? refreshSet)(setId, userId);
  } catch (err) {
    logger.warn('comic_series_refresh_failed', { setId, message: (err as Error)?.message });
  }
};

/** Make a series around one comic (issue 1). Returns the series' session. */
const createSeries = async (deps: SetsDeps, userId: string, first: StudioSession): Promise<StudioSession> => {
  const now = (deps.now ?? Date.now)();
  const id = randomUUID();
  const title = titleOf(first.doc);
  const doc = createEmptyDoc(id, title, now);
  doc.brief = { title, notes: [], ...(first.doc.brief.logline ? { logline: first.doc.brief.logline } : {}) };
  doc.set = { v: 1, kind: 'series', members: [{ projectId: first.projectId, n: 1 }] };
  // A series has no pages and no look of its own: its listing row says so plainly.
  doc.conversation = [];
  await deps.store.create({ projectId: id, userId, doc });
  await writePointer(deps, first.projectId, userId, id, { setId: id, kind: 'series', n: 1, title });
  logger.info('comic_series_created', { setId: id });
  return open(deps, id, userId);
};

export interface StartedIssue {
  projectId: string;
  setId: string;
  n: number;
  doc: ComicDoc;
}

/**
 * Start issue N+1 from a comic (one free tap). The comic becomes issue 1 of a new series when it is in none. The new
 * issue is seeded from the series' latest issue the person can open (else the comic tapped), its images copied into its
 * own lanes, and it joins the series at the end.
 */
export async function startNextIssue(deps: SetsDeps, args: { userId: string; projectId: string; kids?: boolean }): Promise<StartedIssue> {
  const { userId } = args;
  if (startingFor.has(userId)) throw bad('Another issue is being set up — try again in a moment.', 409);
  startingFor.add(userId);
  const copies: { paths: string[] } = { paths: [] };
  try {
    const tapped = await open(deps, args.projectId, userId);
    if (isSetDoc(tapped.doc)) throw bad('Open an issue of this series to start the next one, or use “+ Issue” in the series.');
    if (tapped.doc.handmade) throw bad('A handmade book can’t start a series yet. Start a new comic for the next story.');
    const pointer = seriesOf(tapped.doc);
    let setSession = pointer ? await openSeries(deps, pointer.setId, userId) : null;
    if (setSession && !setSession.doc.set!.members.some((m) => m.projectId === tapped.projectId)) setSession = null;
    if (!setSession) setSession = await createSeries(deps, userId, tapped);
    const set = setSession.doc.set!;
    if (set.members.length >= SET_LIMITS.issues) throw bad(`A series holds up to ${SET_LIMITS.issues} issues.`);
    const n = nextIssueNumber(set);
    const seriesTitle = titleOf(setSession.doc);

    // Seed from the latest issue (it carries the newest cast and look); the comic tapped when that one can't be opened.
    const latest = [...set.members].sort((a, b) => b.n - a.n)[0];
    let source = tapped;
    if (latest && latest.projectId !== tapped.projectId) {
      source = await open(deps, latest.projectId, userId).catch(() => tapped);
      if (isSetDoc(source.doc) || source.doc.handmade) source = tapped;
    }
    const now = (deps.now ?? Date.now)();
    const id = randomUUID();
    const seed = seedNextIssue(source.doc, { id, n, seriesTitle, now, kids: args.kids });
    const { doc: copied, copied: paths } = await copyIssueAssets(deps.assets, seed, { userId, from: source.projectId });
    copies.paths = paths;
    const prevN = seriesOf(source.doc)?.n ?? 1;
    const soFar = seriesSoFar(source.doc, prevN);
    const doc: ComicDoc = { ...copied, memberOf: [{ setId: setSession.projectId, kind: 'series', n, title: seriesTitle, ...(soFar ? { soFar } : {}) }] };
    await deps.store.create({ projectId: id, userId, doc });
    copies.paths = []; // the comic exists: its images are its own now
    await writeMembers(setSession, (s) => [...s.members.filter((m) => m.projectId !== id), { projectId: id, n }]);
    await setSession.flush().catch(() => undefined);
    logger.info('comic_issue_started', { setId: setSession.projectId, projectId: id, n, images: paths.length });
    await refreshAfter(deps, setSession.projectId, userId);
    return { projectId: id, setId: setSession.projectId, n, doc };
  } finally {
    if (copies.paths.length) await deps.assets.remove(copies.paths).catch(() => undefined);
    startingFor.delete(userId);
  }
}

/** Make a series from one comic ("Make it a series" without a new issue). Idempotent: an issue already in one returns it. */
export async function createSeriesFrom(deps: SetsDeps, args: { userId: string; projectId: string }): Promise<{ setId: string }> {
  const first = await open(deps, args.projectId, args.userId);
  if (isSetDoc(first.doc)) return { setId: first.projectId };
  const pointer = seriesOf(first.doc);
  const existing = pointer ? await openSeries(deps, pointer.setId, args.userId) : null;
  if (existing?.doc.set?.members.some((m) => m.projectId === first.projectId)) return { setId: existing.projectId };
  const series = await createSeries(deps, args.userId, first);
  await series.flush().catch(() => undefined);
  return { setId: series.projectId };
}

export type MembersChange = { add: string } | { remove: string } | { order: string[] };

/** Add, remove or reorder the issues of a series (the series studio). Returns the members after the change. */
export async function changeMembers(deps: SetsDeps, args: { userId: string; setId: string; change: MembersChange }): Promise<ComicSet['members']> {
  const { userId, change } = args;
  const setSession = await open(deps, args.setId, userId);
  if (!isSetDoc(setSession.doc)) throw bad('That comic isn’t a series.');
  let result: { before: ComicSet['members']; after: ComicSet['members'] };
  if ('add' in change) {
    const issue = await open(deps, change.add, userId);
    if (isSetDoc(issue.doc)) throw bad('A series can’t hold another series.');
    const other = seriesOf(issue.doc);
    if (other && other.setId !== setSession.projectId && (await openSeries(deps, other.setId, userId))?.doc.set?.members.some((m) => m.projectId === issue.projectId)) {
      throw bad(`“${issue.doc.brief.title || 'That comic'}” is already in “${other.title}”. Remove it there first.`, 409);
    }
    result = await writeMembers(setSession, (s) => (s.members.some((m) => m.projectId === issue.projectId) ? s.members : [...s.members, { projectId: issue.projectId, n: s.members.length + 1 }]));
  } else if ('remove' in change) {
    if (typeof change.remove !== 'string') throw bad('Pick an issue to remove.');
    result = await writeMembers(setSession, (s) => s.members.filter((m) => m.projectId !== change.remove));
  } else {
    const order = Array.isArray(change.order) ? change.order.filter((id): id is string => typeof id === 'string') : [];
    result = await writeMembers(setSession, (s) => {
      const ids = s.members.map((m) => m.projectId);
      if (order.length !== ids.length || new Set(order).size !== ids.length || order.some((id) => !ids.includes(id))) {
        throw bad('That order doesn’t match the series. Reopen it and try again.', 409);
      }
      return order.map((projectId, i) => ({ projectId, n: i + 1 }));
    });
  }
  await setSession.flush().catch(() => undefined);
  await syncPointers(deps, userId, setSession, result.before, result.after);
  await refreshAfter(deps, setSession.projectId, userId);
  return result.after;
}

/**
 * Before a comic is deleted (My comics' delete): an issue leaves its series (the others close up); a series lets its
 * issues go (each stays in My comics as a comic of its own). Idempotent; nothing to do is fine.
 */
export async function leaveSeries(deps: SetsDeps, args: { userId: string; projectId: string }): Promise<void> {
  const { userId } = args;
  const session = await open(deps, args.projectId, userId);
  if (isSetDoc(session.doc)) {
    const before = session.doc.set!.members;
    const { after } = await writeMembers(session, () => []);
    await session.flush().catch(() => undefined);
    await syncPointers(deps, userId, session, before, after);
    await refreshAfter(deps, session.projectId, userId);
    return;
  }
  const pointer = seriesOf(session.doc);
  if (!pointer) return;
  const setSession = await openSeries(deps, pointer.setId, userId);
  if (!setSession) {
    await writePointer(deps, session.projectId, userId, pointer.setId, null);
    return;
  }
  await changeMembers(deps, { userId, setId: setSession.projectId, change: { remove: session.projectId } });
}
