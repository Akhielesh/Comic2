// Series in My comics, the side panel and the series studio (PUB-2): pure grouping and words, from the list App already
// holds and the one stage read (services/comicWorkspaceActivity.ts: each summary's `set` / `series` facts). Never a doc
// load, never a request of its own.

import { outShort, readReleaseAt } from '../../../shared/comic/release/schedule';
import type { ComicStageRow } from '../../../services/comicWorkspaceActivity';
import { issuesWord } from '../../../shared/comic/release/set';
import { collectionLabel, storiesWord } from '../../../shared/comic/release/collection';
import type { SetWrapper } from '../../../shared/comic/release/set';

export interface SeriesGroup {
  /** The series project. */
  setId: string;
  /** Its issues present in the list, in issue order. */
  issues: { id: string; n: number }[];
}

/**
 * Fold issues under their series: each series appears once (its own project), and its issues leave the top level. An
 * issue whose series is not in the list (deleted, or not loaded yet) stays on its own, so nothing ever disappears.
 */
export function groupSeries<T extends { id: string }>(projects: readonly T[], rows: ReadonlyMap<string, Pick<ComicStageRow, 'set' | 'series'>>): { top: T[]; groups: Map<string, SeriesGroup> } {
  const present = new Set(projects.map((p) => p.id));
  const groups = new Map<string, SeriesGroup>();
  for (const p of projects) {
    const row = rows.get(p.id);
    // Only a series folds its issues: a story can be in several collections, so it always keeps its own card.
    if (row?.set?.kind === 'series') groups.set(p.id, groups.get(p.id) ?? { setId: p.id, issues: [] });
  }
  const folded = new Set<string>();
  for (const p of projects) {
    const series = rows.get(p.id)?.series;
    if (!series || !present.has(series.setId) || !groups.has(series.setId)) continue;
    groups.get(series.setId)!.issues.push({ id: p.id, n: series.n });
    folded.add(p.id);
  }
  for (const g of groups.values()) g.issues.sort((a, b) => a.n - b.n);
  return { top: projects.filter((p) => !folded.has(p.id)), groups };
}

/**
 * What a series' stacked card stands for in the list's order (My comics' orderMyComics): the newest edit among the
 * issues folded under it, and whether any of them needs the person. Only series present in `projects` (the issues that
 * fold), keyed by the series' project id.
 */
export function seriesActivity<T extends { id: string; updatedAt: number }>(
  projects: readonly T[],
  rows: ReadonlyMap<string, Pick<ComicStageRow, 'set' | 'series'>>,
  needsYou: (id: string) => boolean
): Map<string, { at: number; needsYou: boolean }> {
  const { groups } = groupSeries(projects, rows);
  const byId = new Map(projects.map((p) => [p.id, p] as const));
  const out = new Map<string, { at: number; needsYou: boolean }>();
  for (const g of groups.values()) {
    let at = 0;
    let needs = false;
    for (const issue of g.issues) {
      at = Math.max(at, byId.get(issue.id)?.updatedAt ?? 0);
      needs = needs || needsYou(issue.id);
    }
    out.set(g.setId, { at, needsYou: needs });
  }
  return out;
}

export type IssueStatus = 'draft' | 'drawing' | 'ready' | 'published';
export const ISSUE_STATUS_WORD: Record<IssueStatus, string> = { draft: 'Draft', drawing: 'Drawing', ready: 'Ready', published: 'Published' };

/** An issue's one status word, from what the list already knows. */
export function issueStatus(project: { isPublic?: boolean; state?: object } | undefined, row: Pick<ComicStageRow, 'working' | 'stage'> | undefined): IssueStatus {
  if (project?.isPublic || typeof (project?.state as { shareSlug?: unknown } | undefined)?.shareSlug === 'string') return 'published';
  if (row?.working) return 'drawing';
  const stage = row?.stage;
  if (stage && stage.planned > 0 && stage.drawn >= stage.planned) return 'ready';
  return 'draft';
}

/** PUB-5: "Scheduled Fri 18 Dec" for an issue whose link is still to come (its mirrored release time), else undefined. */
export const scheduledWord = (project: { state?: object } | undefined, now: number, tz: string): string | undefined => {
  const at = readReleaseAt((project?.state as { releaseAt?: unknown } | undefined)?.releaseAt);
  return at !== undefined && at > now ? `Scheduled ${outShort(at, tz).replace(/^Out /, '')}` : undefined;
};

/** "3 issues · Issue 3 drawing": the stacked card's line. */
export function stackLine(count: number, latest?: { n: number; status: IssueStatus }): string {
  const base = issuesWord(count);
  if (!latest) return base;
  return `${base} · Issue ${latest.n} ${ISSUE_STATUS_WORD[latest.status].toLowerCase()}`;
}

/** Move one id by `delta` places (keyboard Alt+arrows and the handles); the same array when it can't move. */
export function moveId(order: readonly string[], id: string, delta: number): string[] {
  const from = order.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= order.length || delta === 0) return [...order];
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

/** "Issue 3 moved to 2" (announced after a move). */
export const movedWords = (fromN: number, toN: number): string => `Issue ${fromN} moved to ${toN}`;

/** The parts of a My comics card the series facts change (homeModel's MyComicCardModel). */
interface CardWords {
  stage: unknown;
  pending: boolean;
  stageWord: string;
  status: string;
  /** The same in one short line: what the card in the grid shows. */
  brief: string;
  next: { label: string; destination: null | string; hint: string } | null;
  canRead: boolean;
  series?: { count: number };
  nextIssue?: { from: string; n: number; kids?: true };
}

/**
 * A series' own My comics card: a stack ("3 issues · Issue 3 drawing"), opened into the series studio, with "Start issue
 * N" from its latest issue in the menu. The issues' status words come from the same stage read as every other card.
 */
export function seriesCardModel<M extends CardWords>(
  model: M,
  group: SeriesGroup,
  projects: ReadonlyMap<string, { isPublic?: boolean; state?: object }>,
  rows: ReadonlyMap<string, Pick<ComicStageRow, 'working' | 'stage'>>
): M & Pick<CardWords, 'series' | 'nextIssue'> {
  const latest = group.issues[group.issues.length - 1];
  const status = latest ? issueStatus(projects.get(latest.id), rows.get(latest.id)) : undefined;
  const line = stackLine(group.issues.length, latest && status ? { n: latest.n, status } : undefined);
  return {
    ...model,
    stage: null,
    pending: false,
    stageWord: 'Series',
    status: line,
    brief: line,
    next: { label: 'Open series', destination: null, hint: 'Opens the series: its issues, their order and its page' },
    canRead: false,
    series: { count: group.issues.length },
    ...(latest ? { nextIssue: { from: latest.id, n: latest.n + 1 } } : {})
  };
}

/**
 * A collection's own My comics card (PUB-3): a stack ("Collection · 4 stories", "Family shelf · 2 stories"), opened into
 * its studio. Nothing to read or continue on it: its stories have their own cards.
 */
export function collectionCardModel<M extends CardWords>(model: M, set: { count: number; family?: true; wrapper?: SetWrapper }): M & Pick<CardWords, 'series'> {
  // "Magazine · 4 stories", "Zine · 2 stories", "Family shelf · 3 stories" (a summary written before the wrapper: "Collection").
  const word = set.family ? 'Family shelf' : set.wrapper ? collectionLabel({ wrapper: set.wrapper }) : 'Collection';
  return {
    ...model,
    stage: null,
    pending: false,
    stageWord: word,
    status: storiesWord(set.count),
    brief: storiesWord(set.count),
    next: { label: set.family ? 'Open shelf' : 'Open collection', destination: null, hint: 'Opens the collection: its stories, its look and its page' },
    canRead: false,
    series: { count: set.count }
  };
}

/** "Start issue N" for a comic's own card: issue 2 for a comic on its own, the next number for an unfolded issue. */
export const nextIssueEntry = (projectId: string, row: Pick<ComicStageRow, 'set' | 'series'> | undefined): { from: string; n: number } | undefined =>
  row?.set ? undefined : { from: projectId, n: row?.series ? row.series.n + 1 : 2 };
