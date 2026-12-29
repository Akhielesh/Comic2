// The side panel's "Your comics" list (SH-C1): every comic once, in the group that needs the person most (Needs you,
// In progress, Finished, Recent), with its stage and one status line. Pure: the panel calls it with the project list
// App already has and the small activity rows the list loads (services/comicWorkspaceActivity.ts), so nothing here
// loads a full comic, starts work or shows a price.
//
// "Finished" means freshly finished: a finished work with a real time (the legacy fallback records an older comic's
// page count with `at: 0`, which is a count, not a completion), from the last week, that this viewer has not cleared.
// A Director reply is a message, not finished work (the conversation shows it; "Answer the Director" is the news when
// the Director asks). The comic you are in reads its news from its live doc and is never Finished: you are looking at it.
//
// App's project list says which comics exist and what they are called, once it has loaded: a comic deleted or renamed
// on My comics changes here at once, while the activity rows (cached, refetched only now and then) add the news.

import type { Project } from '../../../types';
import type { ComicActivityRow, ComicStageRow } from '../../../services/comicWorkspaceActivity';
import type { ComicWorkSummary, FinishedKind, FinishedWork, WorkAttention } from '../../../shared/comic/workspaceActivity';
import { STAGE_UNKNOWN, creditStepLabel, stageView, type StageFacts, type StageView } from '../../../shared/comic/stage';
import { isStudioV4Project, resolveProjectView } from '../../../services/studioDeepLink';
import { taskDestination, type TaskDestination } from '../home/workspaceTaskTarget';
import { issuesWord } from '../../../shared/comic/release/set';

export const PANEL_GROUPS = ['needs', 'working', 'finished', 'recent'] as const;
export type PanelGroup = (typeof PANEL_GROUPS)[number];

export const PANEL_GROUP_LABEL: Readonly<Record<PanelGroup, string>> = {
  needs: 'Needs you',
  working: 'In progress',
  finished: 'Finished',
  recent: 'Recent'
};

const DAY = 24 * 60 * 60 * 1000;
/** A finished work older than this is history, not news: the comic moves to Recent. */
export const FINISHED_FRESH_MS = 7 * DAY;
/** An "in progress" comic silent for this long reads "Check stalled progress". */
export const STALLED_MS = 15 * 60_000;
/** Recent comics shown (the open comic is always listed besides); "My comics" has the rest. */
export const RECENT_LIMIT = 5;
/** Finished comics shown before "Show all". */
export const FINISHED_SHOWN = 3;

export const ATTENTION_LABEL: Readonly<Record<WorkAttention, string>> = {
  approval: 'Review drawing estimate',
  question: 'Answer the Director',
  // Read with who pays when the stage says (attentionLabel): a top-up and a key switch are an own key's alone.
  credit: creditStepLabel(undefined),
  plan: 'Review page plan',
  style: 'Choose a look',
  interrupted: 'Resume interrupted draft',
  render_failed: 'Review drawing issue'
};

export function finishedLabel(work: FinishedWork): string {
  switch (work.kind) {
    case 'pages':
      return work.count === 1 ? '1 page drawn' : `${work.count ?? 0} pages drawn`;
    case 'plan':
      return 'Page plan ready';
    case 'cover':
      return 'Cover drawn';
    case 'sheets':
      return 'Reference art ready';
    case 'looks':
      return 'Style samples ready';
    case 'translation':
      return 'Translation updated';
    case 'published':
      return 'Comic published';
    case 'reply':
      return 'Director replied';
    default:
      // A kind a newer server writes: say it finished, never nothing.
      return 'Work finished';
  }
}

/** Words for a comic in progress with no readable stage (saved before stages). */
export const IN_PROGRESS_UNKNOWN = 'Last reported in progress';
export const STALLED_LABEL = 'Check stalled progress';
/** A comic made in the classic editor (or Page Studio) has no stages: its row names where it opens. */
export const CLASSIC_LABEL = 'Classic editor';
export const PAGE_STUDIO_LABEL = 'Page Studio';
/** Finished kinds that are not news in the list (a reply is a message; the conversation shows it). */
const NOT_NEWS: ReadonlySet<FinishedKind> = new Set<FinishedKind>(['reply']);
const UNTITLED = 'Untitled comic';

export interface PanelComic {
  id: string;
  title: string;
  group: PanelGroup;
  /** The line under the title; null while the activity is still loading (never a guess). */
  status: string | null;
  /** The same in the few words a panel row holds ("Drawing · 4 of 10"); the row's name keeps the full line. */
  short: string | null;
  /** Where the comic stands, when its saved (or, for the open comic, live) stage reads. */
  stage: StageView | null;
  /** Where opening it from this row goes (the old feed's task target); none for a plain Recent row. */
  task?: TaskDestination;
  /** A Comic Studio comic (opens in the studio); false for a classic comic. */
  studio: boolean;
  /** The fresh finished works this row stands for (Clear finished marks them seen). */
  fresh: FinishedWork[];
  /** The time the group orders by. */
  at: number;
  /** PUB-2: an issue listed right under its series in the same group (the row is indented beneath it). */
  nestedIn?: string;
}

export interface PanelComicsGroup {
  group: PanelGroup;
  label: string;
  comics: PanelComic[];
}

/** The comic open in the studio, read from its live doc. */
export interface PanelCurrentComic {
  id: string;
  title: string;
  facts: StageFacts | null;
  /**
   * Its live summary (summarizeComicWork(doc), what the server saves): whether it needs the person or is working right
   * now, without waiting for the activity rows to be fetched again.
   */
  summary?: ComicWorkSummary | null;
}

export interface PanelComicsInput {
  projects: readonly Project[];
  /**
   * App's project list has loaded (a reload in flight keeps the list it had): it is then the list of comics and their
   * names, and an activity row whose comic is not in it (deleted, or another account's cache) is left out.
   */
  projectsLoaded?: boolean;
  /** App's project list could not be read (offline, a failed request). */
  projectsFailed?: boolean;
  /** The loaded activity rows; null until the first page has loaded. */
  rows: readonly ComicActivityRow[] | null;
  /**
   * My comics' stage read (every comic, services/comicWorkspaceActivity.ts loadComicStages), on My comics only: the stage
   * and news of a comic without an activity row (the activity read covers the 25 most recently saved), so the panel's
   * Needs you holds the comics the grid beside it puts first. It has no finished news; an activity row wins.
   */
  stageRows?: ReadonlyMap<string, ComicStageRow>;
  now: number;
  /** True when this viewer cleared that finished work (or a later one of its kind). */
  isCleared?: (projectId: string, work: FinishedWork) => boolean;
  /** The comic open in the studio: always listed, with its live stage and news. */
  current?: PanelCurrentComic;
  recentLimit?: number;
}

export interface PanelComics {
  /** The non-empty groups, in PANEL_GROUPS order. */
  groups: PanelComicsGroup[];
  /** Comics left out of Recent (reachable from My comics). */
  hiddenRecent: number;
  /** No comic at all. */
  empty: boolean;
  /** 'loading': nothing to list yet, and App has not finished asking; 'failed': it asked and got no answer. */
  status: 'loading' | 'failed' | 'empty' | 'ready';
}

/** Fresh: a real finish time (never the fallback's 0), from the last FINISHED_FRESH_MS, not cleared. */
export const isFreshWork = (projectId: string, work: FinishedWork, now: number, isCleared?: PanelComicsInput['isCleared']): boolean =>
  Number.isFinite(work.at) && work.at > 0 && now - work.at <= FINISHED_FRESH_MS && !isCleared?.(projectId, work);

/** App's name for the comic (a rename on My comics shows at once); the doc's title only for a comic App has not listed. */
const titleOf = (row: ComicActivityRow | undefined, project: Project | undefined): string => {
  const fromProject = project?.name?.trim();
  if (fromProject && fromProject !== UNTITLED) return fromProject;
  return row?.title?.trim() || fromProject || UNTITLED;
};

/** Where a comic stands, short enough to be read whole in the panel's width: the count only while its pages are drawn. */
const shortStage = (facts: StageFacts, stage: StageView): string => (facts.stage === 'draw' && facts.pages > 0 ? `${stage.word} · ${facts.current} of ${facts.pages}` : stage.word);

/** What a comic without stages opens in. */
const unstagedLabel = (project: Project | undefined) => (resolveProjectView(project) === 'pagestudio' ? PAGE_STUDIO_LABEL : CLASSIC_LABEL);

const byAt = (a: PanelComic, b: PanelComic) => b.at - a.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * PUB-2: each issue right under its series when both sit in the same group, in issue order, marked `nestedIn` (the
 * row is indented). An issue whose series is elsewhere keeps its own place.
 */
function nestIssues(list: PanelComic[], issueOf: ReadonlyMap<string, { setId: string; n: number }>): PanelComic[] {
  const here = new Set(list.map((c) => c.id));
  const under = new Map<string, PanelComic[]>();
  const top: PanelComic[] = [];
  for (const comic of list) {
    const parent = issueOf.get(comic.id)?.setId;
    if (parent && parent !== comic.id && here.has(parent) && !issueOf.has(parent)) {
      const kids = under.get(parent) ?? [];
      kids.push({ ...comic, nestedIn: parent });
      under.set(parent, kids);
    } else top.push(comic);
  }
  if (!under.size) return list;
  const nOf = (c: PanelComic) => issueOf.get(c.id)?.n ?? 0;
  return top.flatMap((c) => [c, ...(under.get(c.id) ?? []).sort((a, b) => nOf(a) - nOf(b))]);
}

/** Every comic once, in the group that needs the person most, each group in its own order. */
export function panelComics({ projects, projectsLoaded, projectsFailed = false, rows, stageRows, now, isCleared, current, recentLimit = RECENT_LIMIT }: PanelComicsInput): PanelComics {
  const rowById = new Map<string, ComicActivityRow>();
  for (const row of rows ?? []) if (row?.id && !rowById.has(row.id)) rowById.set(row.id, row);
  const projectById = new Map<string, Project>();
  for (const project of projects) if (project?.id && !projectById.has(project.id)) projectById.set(project.id, project);

  const ids: string[] = [];
  const seen = new Set<string>();
  const add = (id: string) => {
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  };
  if (current?.id) add(current.id);
  for (const id of rowById.keys()) if (!projectsLoaded || projectById.has(id)) add(id);
  for (const id of projectById.keys()) add(id);

  const loaded = rows !== null;
  const issueOf = new Map<string, { setId: string; n: number }>();
  const comics: PanelComic[] = ids.map((id): PanelComic => {
    const row = rowById.get(id);
    const listed = row ? undefined : stageRows?.get(id);
    const project = projectById.get(id);
    const live = current?.id === id ? current : undefined;
    const studio = !!row || !!listed || !!live || isStudioV4Project(project);
    const facts = live ? live.facts : row?.stage ?? listed?.stage ?? null;
    const stage = facts ? stageView(facts) : null;
    const updatedAt = Math.max(row?.updatedAt ?? 0, project?.updatedAt ?? 0);
    const title = live?.title?.trim() || titleOf(row, project);
    // The open comic's news is its live doc's (the saved row can be a whole drawing run behind); it has no finished
    // news, since you are looking at it.
    const news: Pick<ComicActivityRow, 'attention' | 'working'> | undefined = live?.summary ?? row ?? listed;
    const fresh = live
      ? []
      : (row?.finished ?? []).filter((work) => !NOT_NEWS.has(work.kind) && isFreshWork(id, work, now, isCleared)).sort((a, b) => b.at - a.at);
    const saying = (status: string | null) => ({ status, short: facts && stage && status === stage.summary ? shortStage(facts, stage) : status });
    const base = { id, title, stage, studio, fresh };
    // PUB-2: a series has no stages of its own; its row says what it holds.
    const setFacts = row?.set ?? listed?.set ?? live?.summary?.set;
    const seriesFacts = row?.series ?? listed?.series ?? live?.summary?.series;
    if (seriesFacts) issueOf.set(id, seriesFacts);
    if (news?.attention) {
      // The credit step by who pays (and, for the open comic, who reads: its live facts), as the strip names it.
      const status = news.attention === 'credit' ? creditStepLabel(facts?.payer, facts?.young === true) : ATTENTION_LABEL[news.attention];
      return { ...base, group: 'needs', ...saying(status ?? STAGE_UNKNOWN), task: taskDestination(news.attention), at: updatedAt };
    }
    if (news?.working) {
      // Silence means stalled only for a saved row; the open comic's doc is live.
      const stalled = !live && !!row?.updatedAt && now - row.updatedAt > STALLED_MS;
      return { ...base, group: 'working', ...saying(stalled ? STALLED_LABEL : stage?.summary ?? IN_PROGRESS_UNKNOWN), task: 'conversation', at: updatedAt };
    }
    if (fresh.length) {
      const latest = fresh[0];
      return { ...base, group: 'finished', ...saying(finishedLabel(latest)), task: taskDestination(latest.kind), at: latest.at };
    }
    const status = setFacts ? `Series · ${issuesWord(setFacts.count)}` : stage ? stageWords(stage) : !studio ? unstagedLabel(project) : loaded || live ? STAGE_UNKNOWN : null;
    return { ...base, group: 'recent', ...saying(status), at: updatedAt };
  });

  const groups: PanelComicsGroup[] = [];
  let hiddenRecent = 0;
  for (const group of PANEL_GROUPS) {
    let list = comics.filter((c) => c.group === group).sort(byAt);
    if (group === 'recent' && list.length > recentLimit) {
      const shown = list.slice(0, recentLimit);
      const open = current?.id ? list.find((c) => c.id === current.id) : undefined;
      if (open && !shown.includes(open)) shown.push(open);
      hiddenRecent = list.length - shown.length;
      list = shown;
    }
    if (list.length) groups.push({ group, label: PANEL_GROUP_LABEL[group], comics: nestIssues(list, issueOf) });
  }
  const empty = comics.length === 0;
  const status = !empty ? 'ready' : projectsFailed ? 'failed' : projectsLoaded === false ? 'loading' : 'empty';
  return { groups, hiddenRecent, empty, status };
}

/** A finished comic is "Published"; the pages it has drawn are no longer news. */
const stageWords = (stage: StageView): string => (stage.complete ? stage.word : stage.summary);

/** A row's accessible name: the title, its status, and its stage when the status is not already the stage. */
export const comicRowName = (comic: Pick<PanelComic, 'title' | 'status' | 'stage'>): string =>
  [comic.title, comic.status, comic.stage && comic.status !== stageWords(comic.stage) ? stageWords(comic.stage) : null].filter(Boolean).join(' · ');
