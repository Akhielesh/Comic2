import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, Suspense } from 'react';
import { AlertTriangle, ArrowLeft, ArrowUpDown, Clock, Filter, Loader2, Plus, Search, Star, X } from 'lucide-react';
import { AppStep, Project } from '../types';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, Button, EmptyState, IconButton, Input, Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger, Select, Skeleton, announce } from './ds';
import { FIELD_LABEL } from './ds/Field';
import { FILTER_CHIP, FILTER_CHIP_ON } from './ds/FilterChips';
import {
  FOCUS_RING,
  HEADING,
  RADIUS_CONTROL,
  RADIUS_PANEL,
  RISE_IN,
  CANVAS_BG,
  SCRIM,
  SHADOW_SOFT,
  STATUS_INK,
  STATUS_SURFACE,
  TEXT_3XL,
  OVERLAY,
  TONE_TEXT,
  TRANSITION,
  Z
} from './chat/studioDesign';
import { cn } from '../lib/utils';
// Lazy load ProjectInfoModal
const ProjectInfoModal = React.lazy(() => import('./modals/ProjectInfoModal').then(module => ({ default: module.ProjectInfoModal })));
import { DataRescue } from './DataRescue';
import { ReadinessChecklist } from './ReadinessChecklist';
import { ErrorState } from './ds/ErrorState';
import { peekCaps, streamStudio } from './comicstudio/studioApi';
import { audienceOf } from './comicstudio/share/shareModel';
import { isStudioV4Project, studioPageProgress } from '../services/studioDeepLink';
import { ComicWorkspaceFrame, WORKSPACE_NAV_DRAWER_BELOW } from './comicstudio/ComicWorkspaceFrame';
import { ComicIdeaForm, SimpleStart, startForms } from './comicstudio/start/startForms';
import { useSimpleStart } from './comicstudio/start/useSimpleStart';
import type { PreparedImage } from './comicstudio/refs/downscale';
import { Segmented } from './ds/Segmented';
import { useFormFactor } from './comicstudio/mobile/useFormFactor';
import { useComicIdeaDraft } from './comicstudio/comicIdeaDraft';
import { SavedDefaultsLine } from './comicstudio/creatorDefaults';
import { youngCreatorOf } from '../shared/comic/capabilities';
import { ContinueCard } from './comicstudio/home/ContinueCard';
import { OwnKeyLimitLine } from './comicstudio/home/OwnKeyLimitLine';
import { MyComicCard, MyComicCardPlaceholder, type MyComicCardActions } from './comicstudio/home/MyComicCard';
import { MyComicsEmpty } from './comicstudio/home/MyComicsEmpty';
import { useComicStages } from './comicstudio/home/useComicStages';
import { requestTaskTarget, type TaskDestination } from './comicstudio/home/workspaceTaskTarget';
import {
  matchesStageFilter,
  myComicCard,
  orderMyComics,
  pageLocale,
  pickContinue,
  PROJECT_NAME_MAX,
  STAGE_FILTERS,
  type CardStageRow,
  type CardStageStatus,
  type MyComicCardModel,
  type MyComicsSort,
  type StageFilter
} from './comicstudio/home/homeModel';
import { STAGE_LABEL } from '../shared/comic/stage';
import { withLookBrief } from './comicstudio/library/originalLooks';
import { collectionCardModel, groupSeries, nextIssueEntry, seriesActivity, seriesCardModel } from './comicstudio/sets/setsModel';
import { NewCollectionMenu } from './comicstudio/sets/NewCollectionMenu';
import { NextIssueTransition, useStartNextIssue } from './comicstudio/sets/StartIssue';
import { leaveSeries } from './comicstudio/sets/seriesApi';
import { useOpenComicRequests } from './comicstudio/sets/openComic';
import { prefetchProps, whenSettled } from '../services/viewPrefetch';
import { keepPlace, keptPlace, scrollRootOf } from '../services/scrollMemory';

/** How a new comic starts: the conversational Comic Studio (default) or a classic pipeline. */
export type NewComicMode = 'studio' | 'classic' | 'pagestudio';

/** Cards shown at first, and added by each "Show more comics". */
const PAGE_SIZE = 24;
/** The first cards load their covers at once; the rest load as they come near. */
const PRIORITY_COVERS = 3;
/**
 * Until a stage read has answered (this tab remembers the last one), the grid waits this long at most once it has cards
 * to show (skeleton cards in the same footprint), so a comic that needs the person is placed first from the start
 * instead of jumping there after paint.
 */
const STAGE_WAIT_MS = 1200;

/** A filter toggle in the search bar (Featured, Recently updated, Has cover, Has comments): an outline chip, ink while on. */
const filterToggle = (on: boolean): string =>
  cn(FILTER_CHIP, on ? FILTER_CHIP_ON : 'border-[var(--ds-hairline)] bg-[var(--ds-canvas)] text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]', FOCUS_RING);

/** The Step filter: the studio's stages (from the saved summary) and the classic editor's steps. */
type StepFilter = 'all' | 'script' | 'style' | 'world' | 'cover' | 'layout' | 'build' | 'done' | `stage:${StageFilter}`;
const stageFilterOf = (step: StepFilter): StageFilter | null => (step.startsWith('stage:') ? (step.slice(6) as StageFilter) : null);

/** The grid: one column of row cards on a phone, then as many 16 rem cards as fit (the frame's sidebar may be open). */
const MY_COMICS_GRID = 'm-0 mb-8 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] sm:gap-4';

/**
 * The search bar is laid out by its own width, not the window's (the frame's sidebar takes a share of the window): the
 * search keeps 16 rem and grows; the filters sit beside it while they fit and wrap under it otherwise. Under 30 rem of
 * bar they are a two-column grid, so a phone's row reads aligned, not ragged.
 */
const TOOLBAR = '[container-type:inline-size]';
const TOOLBAR_ROW = 'flex flex-wrap items-center gap-3';
const TOOLBAR_SEARCH = 'min-w-0 grow basis-64';
const TOOLBAR_FILTERS = 'grid min-w-0 basis-full grid-cols-2 gap-2 [@container(min-width:30rem)]:flex [@container(min-width:30rem)]:basis-auto [@container(min-width:30rem)]:flex-wrap [@container(min-width:30rem)]:items-center';
const TOOLBAR_SELECT = 'w-full [@container(min-width:30rem)]:w-auto';
/** The page's gutters inside the safe areas (a phone held sideways puts the notch beside the content). */
const SAFE_AREA =
  'pl-[calc(1rem+var(--sa-left,0px))] pr-[calc(1rem+var(--sa-right,0px))] pb-[calc(1rem+var(--sa-bottom-eff,0px))] medium:pl-[calc(2rem+var(--sa-left,0px))] medium:pr-[calc(2rem+var(--sa-right,0px))] medium:pb-[calc(2rem+var(--sa-bottom-eff,0px))]';

type CardModelEntry = { project: Project; row: CardStageRow | undefined; status: CardStageStatus; now: number; locale: string | undefined; model: MyComicCardModel };

/**
 * Each card's words, kept per comic while its inputs are the same objects, so a star or a rename re-renders one card
 * (MyComicCard is memoised) and 150 cards stay smooth.
 */
function useCardModels(projects: readonly Project[], rows: ReadonlyMap<string, CardStageRow>, status: CardStageStatus, now: number) {
  // The edit times in the page's language, as on the Continue card (one formatter, homeModel's editedAgo).
  const locale = pageLocale();
  const cache = useRef(new Map<string, CardModelEntry>());
  return useMemo(() => {
    const next = new Map<string, MyComicCardModel>();
    const kept = new Map<string, CardModelEntry>();
    for (const project of projects) {
      const row = rows.get(project.id);
      // The read's status only matters to a comic it has no row for yet (its placeholder): a read starting or ending
      // leaves every other card as it was.
      const own: CardStageStatus = row ? 'settled' : status;
      const hit = cache.current.get(project.id);
      const entry = hit && hit.project === project && hit.row === row && hit.status === own && hit.now === now && hit.locale === locale
        ? hit
        : { project, row, status: own, now, locale, model: myComicCard(project, row, own, now, locale) };
      kept.set(project.id, entry);
      next.set(project.id, entry.model);
    }
    cache.current = kept;
    return next;
  }, [projects, rows, status, now, locale]);
}

/** Creation failures from the studio API carry user-safe messages; anything else gets ours. */
const friendlyCreateError = (err: unknown): string => {
  const e = (err && typeof err === 'object' ? err : {}) as { kind?: unknown; message?: unknown };
  if (typeof e.kind === 'string' && typeof e.message === 'string' && e.message.trim()) return e.message.trim();
  return "Couldn't create your comic. Check your connection and try again.";
};

/**
 * Keep a v4 comic's title in its studio document. The doc is the source of truth — the
 * server re-mirrors projects.name from it on every save — so renaming only the listing
 * row would be undone the next time the studio saves. Resolves to an error message (or
 * null) instead of throwing: the dashboard rename has already happened locally.
 */
export const syncStudioTitle = async (projectId: string, title: string): Promise<string | null> => {
  let failure: string | null = null;
  try {
    await streamStudio(
      projectId,
      { kind: 'action', action: { type: 'patch', ops: [{ op: 'brief', patch: { title } }] } },
      (event) => {
        if (event.type === 'error') failure = event.message;
      }
    );
  } catch (err) {
    failure = err instanceof Error && err.message ? err.message : 'the studio did not respond';
  }
  return failure;
};

interface ProjectDashboardProps {
  projects: Project[];
  projectsLoaded?: boolean;
  /** The list could not be read: say so (and offer Retry) instead of showing an account with no comics. */
  projectsFailed?: boolean;
  onReloadProjects?: () => void;
  /** This page is being shown on the way back to it (asked once, as it mounts): the search and the scroll are kept. */
  comingBack?: () => boolean;
  /** The comic on its way to opening: its card is busy while this page stays. */
  openingId?: string | null;
  /** One quiet line above the comics (App's profile nudge); never over the New comic form. */
  nudge?: React.ReactNode;
  /** One-shot navigation intent: show the existing creation form without creating a draft. */
  openNewComic?: boolean;
  initialLookBrief?: string;
  /** A Studio path's words for New comic (services/studioPaths.ts), with the request that opens it; never sent by itself. */
  initialIdea?: string;
  onNewComicOpened?: () => void;
  /** Whether the comics workspace shows its New comic form instead of My comics (App names the tab for it). */
  onNewComicFormChange?: (open: boolean) => void;
  /** The comics host's focused entry. Main-suite and classic dashboards retain their existing UI. */
  comicWorkspace?: boolean;
  accountId?: string;
  /** May return a promise: the dashboard shows progress and an inline error if it rejects. */
  /**
   * `start`: 'handmade' opens the Book bench; 'simple' is New comic's Make my comic (KID-4): the comic's first message
   * goes out on its own, with the `drawings` the Simple start made ready (App uploads them to the comic's inbox).
   */
  /** `fixed`: how many words typing help fixed in the Simple start's box (KID-5), the first message's hint.fixed. */
  onCreateProject: (name: string, mode: NewComicMode, initialIdea?: string, directorCreationId?: string, start?: 'handmade' | 'simple', drawings?: readonly PreparedImage[], fixed?: number) => void | Promise<void>;
  onOpenProject: (id: string) => void;
  onOpenStudioWork?: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onDuplicateProject: (id: string) => void;
  onReadProject: (id: string) => void;
  onUpdateProject: (id: string, updates: Partial<Project> | ((prev: Project) => Partial<Project>)) => void;
  /** Project info's Make private (an older public classic comic): settles once the save is answered. */
  onMakeProjectPrivate: (id: string) => Promise<void>;
  onNavigate?: (view: string, id?: string) => void;
}

/** What My comics was showing, kept for the way back to it. */
interface ListView {
  searchTerm: string;
  sortOption: MyComicsSort;
  filterFeatured: boolean;
  filterRecent: boolean;
  dateRange: 'all' | '7' | '30' | '90';
  advancedOpen: boolean;
  statusFilter: 'all' | 'generating' | 'completed' | 'draft';
  hasCoverFilter: boolean;
  hasCommentsFilter: boolean;
  stepFilter: StepFilter;
  visibleCount: number;
}

/** From this many comics the page has the full search and filter bar; below it, one search icon and a sort menu. */
export const FULL_TOOLBAR_FROM = 9;
/** The Material compact window (tailwind `medium`). */
const PHONE_BELOW = 600;
const SORT_LABEL: Record<MyComicsSort, string> = { updated: 'Needs you, then recent', created: 'Recently created', az: 'A–Z', za: 'Z–A' };
const SORTS = Object.keys(SORT_LABEL) as MyComicsSort[];

/**
 * New comic before its start is known (KID-4): the caps are on their way and no stored choice says Simple or Full, so
 * neither form shows yet (a young creator would otherwise see the Full form flash before Make my comic). Same
 * footprint as the starts, quiet shimmer, busy for a screen reader.
 */
const NewComicStartHold: React.FC = () => (
  <section aria-label="New comic, getting ready" aria-busy="true" data-new-comic-start="pending"
    className="mx-auto flex w-full min-w-0 max-w-[720px] flex-col gap-5 px-4 pb-6 pt-6 medium:px-8 medium:pt-10">
    <Skeleton shape="text" className="h-9 w-2/3" />
    <Skeleton shape="text" className="w-1/2" />
    <Skeleton className="h-40 w-full" />
    <Skeleton className="h-12 w-40" />
  </section>
);

/** The list on its way: the page's title and cards of the real footprint, so nothing moves when the comics land. */
const ComicsLoading: React.FC = () => (
  <>
    <h1 className={cn('mb-8', TEXT_3XL, HEADING)}>My comics</h1>
    <ul role="list" aria-label="Your comics, loading" aria-busy="true" className={MY_COMICS_GRID}>
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <li key={n} className="min-w-0">
          <MyComicCardPlaceholder />
        </li>
      ))}
    </ul>
  </>
);

export const ProjectDashboard: React.FC<ProjectDashboardProps> = ({
  projects, projectsLoaded = true, projectsFailed = false, onReloadProjects, comingBack, openingId = null, nudge, openNewComic = false, initialLookBrief, initialIdea, onNewComicOpened, onNewComicFormChange, comicWorkspace = false, accountId, onCreateProject, onOpenProject, onOpenStudioWork, onDeleteProject, onDuplicateProject, onReadProject, onUpdateProject, onMakeProjectPrivate, onNavigate
}) => {
  const [isCreating, setIsCreating] = useState(openNewComic || (comicWorkspace && projectsLoaded && !projectsFailed && !projects.length));
  const ff = useFormFactor();
  const initialEntryChosen = useRef(openNewComic || (projectsLoaded && !projectsFailed));
  const [classicForm, setClassicForm] = useState(false);
  // The frame's title says New comic (or Classic editor) while the form shows: the tab says so too.
  const newComicForm = isCreating;
  useEffect(() => {
    if (!onNewComicFormChange) return;
    onNewComicFormChange(newComicForm);
    return () => onNewComicFormChange(false);
  }, [newComicForm, onNewComicFormChange]);
  useEffect(() => {
    if (initialEntryChosen.current || !projectsLoaded || projectsFailed) return;
    initialEntryChosen.current = true;
    if (comicWorkspace && !projects.length) setIsCreating(true);
  }, [projectsLoaded, projectsFailed, comicWorkspace, projects.length]);
  const draft = useComicIdeaDraft(accountId);
  const requestOpened = useRef(false);
  useEffect(() => {
    if (!openNewComic) { requestOpened.current = false; return; }
    if (requestOpened.current) return;
    requestOpened.current = true;
    // "Start a comic like this": the look's Format and Art direction lines (any labelled line) replace the ones an
    // earlier look wrote, so a second pick never stacks a second pair.
    // A Studio path's words (services/studioPaths.ts) go first, with the words already here kept under them; the look's
    // lines then replace theirs as for any idea.
    let idea = draft.idea;
    const seeded = initialIdea?.trim();
    if (seeded && !idea.includes(seeded)) idea = idea.trim() ? `${seeded}\n\n${idea.trim()}` : seeded;
    if (initialLookBrief) idea = withLookBrief(idea, initialLookBrief);
    if (idea !== draft.idea) draft.setIdea(idea);
    initialEntryChosen.current = true;
    setIsCreating(true);
    setClassicForm(false);
    onNewComicOpened?.();
  }, [openNewComic, initialLookBrief, initialIdea, onNewComicOpened, draft.idea, draft.setIdea]);
  const { name: newProjectName, setName: setNewProjectName } = draft;
  // New comic's Simple start (KID-4): the account's caps are read only while the New comic form shows.
  const simpleStart = useSimpleStart(accountId, isCreating && !classicForm);
  const [createPending, setCreatePending] = useState<NewComicMode | null>(null);
  // Synchronous guard: Enter + click in the same tick must not create two comics.
  const createInFlightRef = useRef(false);
  const [createError, setCreateError] = useState<string | null>(null);
  useEffect(() => whenSettled(startForms.fetch), []);
  const beginNewComic = () => { initialEntryChosen.current = true; setClassicForm(false); setIsCreating(true); };
  // The frame's brand opens the member's own comics, never the visitor landing ('home' keeps meaning the landing):
  // My comics when there are comics, the idea form when there are none. While the list is still loading it shows the
  // loading state and lets the first-entry rule above choose once the list arrives. Ignored while a create runs (the
  // frame's other links are disabled then too).
  const showMyComics = () => {
    if (createInFlightRef.current) return;
    setClassicForm(false);
    setCreateError(null);
    if (!projectsLoaded || projectsFailed) {
      initialEntryChosen.current = false;
      setIsCreating(false);
      return;
    }
    initialEntryChosen.current = true;
    setIsCreating(projects.length === 0);
  };
  // The Continue comic is chosen once per list load, not on every change to `projects`: updateProject stamps updatedAt
  // on any change (a rename, the Featured star), so ranking live would move an old comic into the card on that click.
  // The card shows the chosen comic's live row (a rename shows); a new choice is made when a load finishes or when the
  // chosen comic is deleted. While a reload runs the last choice stays (adjusting state during render, no effect).
  const [continueChoice, setContinueChoice] = useState<{ id: string | null; loaded: boolean } | null>(null);
  if (comicWorkspace) {
    const choiceGone = !!continueChoice?.id && !projects.some((p) => p.id === continueChoice.id);
    if (projectsLoaded && (!continueChoice || !continueChoice.loaded || choiceGone)) {
      setContinueChoice({ id: pickContinue(projects, Date.now())?.id ?? null, loaded: true });
    } else if (!projectsLoaded && continueChoice?.loaded) {
      setContinueChoice({ id: continueChoice.id, loaded: false });
    }
  }
  const continueProject = comicWorkspace && continueChoice?.id ? projects.find((p) => p.id === continueChoice.id) ?? null : null;
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [infoProjectId, setInfoProjectId] = useState<string | null>(null);
  const infoProject = infoProjectId ? projects.find((p) => p.id === infoProjectId) : undefined;
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const deleteTarget = deleteId ? projects.find((p) => p.id === deleteId) : undefined;
  const placeKey = `my-comics:${accountId ?? ''}`;
  const [kept] = useState(() => (!openNewComic && comingBack?.() ? keptPlace<ListView>(placeKey) : undefined));
  const [searchTerm, setSearchTerm] = useState(kept?.view.searchTerm ?? '');
  const [searchOpen, setSearchOpen] = useState(false);
  const [sortOption, setSortOption] = useState<MyComicsSort>(kept?.view.sortOption ?? 'updated');
  const [filterFeatured, setFilterFeatured] = useState(kept?.view.filterFeatured ?? false);
  const [filterRecent, setFilterRecent] = useState(kept?.view.filterRecent ?? false);
  const [dateRange, setDateRange] = useState<ListView['dateRange']>(kept?.view.dateRange ?? 'all');
  const [advancedOpen, setAdvancedOpen] = useState(kept?.view.advancedOpen ?? false);
  const [statusFilter, setStatusFilter] = useState<ListView['statusFilter']>(kept?.view.statusFilter ?? 'all');
  const [hasCoverFilter, setHasCoverFilter] = useState(kept?.view.hasCoverFilter ?? false);
  const [hasCommentsFilter, setHasCommentsFilter] = useState(kept?.view.hasCommentsFilter ?? false);
  const [stepFilter, setStepFilter] = useState<StepFilter>(kept?.view.stepFilter ?? 'all');

  // Every card's stage and "Needs you" come from ONE read of the saved summaries (never a full comic, never a request
  // per card), made when the view opens and again when the list reloads; nothing refreshes on a timer.
  const stages = useComicStages(accountId, projectsLoaded);
  const hasStudioComics = useMemo(() => projects.some((p) => isStudioV4Project(p)), [projects]);
  const [stageWaitOver, setStageWaitOver] = useState(false);
  const waitingForStages = stages.status === 'loading' && !stages.known;
  // Counted from when there are cards to show, whether the list is still reloading or not (back from the studio, the
  // cards already in memory are on screen while it reloads).
  const hasCards = projects.length > 0;
  useEffect(() => {
    if (!waitingForStages || !hasCards) return;
    const timer = window.setTimeout(() => setStageWaitOver(true), STAGE_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [waitingForStages, hasCards]);
  const holdGrid = hasStudioComics && waitingForStages && !stageWaitOver;
  // The relative times ("edited 2 hours ago") are read once per list load and stage read, so a card's words only change
  // when its comic does.
  const now = useMemo(() => Date.now(), [projectsLoaded, stages.rows]);
  const models = useCardModels(projects, stages.rows, stages.status, now);
  // PUB-2: a young or simple creator's cards say "Make book 2" (and "Setting up Book 2"), from the caps this page session
  // already knows (a studio load or New comic's read; studioApi peekCaps). My comics alone never asks for them.
  const kidsWords = audienceOf((accountId ? peekCaps(accountId) : undefined) ?? simpleStart.caps ?? null) === 'kid';

  const filteredProjects = useMemo(() => {
    const now = Date.now();
    const maxAgeDays = dateRange === 'all' ? null : Number(dateRange);
    const recentCutoff = now - 7 * 24 * 60 * 60 * 1000;
    const dateCutoff = maxAgeDays ? now - maxAgeDays * 24 * 60 * 60 * 1000 : null;

    const matchesStep = (project: Project) => {
      if (stepFilter === 'all') return true;
      // A studio stage reads the saved summary; a comic without one matches no stage (never a guess).
      const stage = stageFilterOf(stepFilter);
      if (stage) return isStudioV4Project(project) && matchesStageFilter(stages.rows.get(project.id)?.stage, stage);
      // Wizard steps are a classic-editor concept; studio comics have no step.
      if (isStudioV4Project(project)) return false;
      const step = project.state.step;
      switch (stepFilter) {
        case 'script': return step === AppStep.SCRIPT_INPUT;
        case 'style': return step === AppStep.STYLE_SELECTION;
        case 'world': return step === AppStep.REFERENCE_BUILDER;
        case 'cover': return step === AppStep.COVER;
        case 'layout': return step === AppStep.LAYOUT_SELECTION;
        case 'build': return step === AppStep.FULL_GENERATION;
        case 'done': return step === AppStep.REVIEW_EXPORT;
        default: return true;
      }
    };

    const matchesStatus = (project: Project) => {
      if (statusFilter === 'all') return true;
      const studioProgress = studioPageProgress(project);
      if (studioProgress) {
        // Studio comics: done when every planned page is drawn; renders run server-side.
        const done = studioProgress.pages > 0 && studioProgress.rendered >= studioProgress.pages;
        if (statusFilter === 'completed') return done;
        if (statusFilter === 'draft') return !done;
        return false;
      }
      const isGenerating = !!project.state.generationStatus?.isActive;
      const hasRenderedPageStudioPage = !!project.state.pageStudio?.pages?.some((page) => !!page.imageUrl);
      const isCompleted = (project.state.panels.length > 0 || hasRenderedPageStudioPage) && !isGenerating;
      const isDraft = project.state.panels.length === 0 && !hasRenderedPageStudioPage && !isGenerating;
      if (statusFilter === 'generating') return isGenerating;
      if (statusFilter === 'completed') return isCompleted;
      if (statusFilter === 'draft') return isDraft;
      return true;
    };

    const matched = projects.filter((project) => {
      const search = searchTerm.trim().toLowerCase();
      const matchesSearch =
        !search ||
        project.name.toLowerCase().includes(search) ||
        (project.state.overview || '').toLowerCase().includes(search);

      const matchesFeatured = !filterFeatured || !!project.state.isFeatured;
      const matchesRecent = !filterRecent || project.updatedAt >= recentCutoff;
      const matchesDateRange = !dateCutoff || project.updatedAt >= dateCutoff;
      const matchesCover = !hasCoverFilter || !!project.state.coverImageUrl || !!project.state.coverImageId;
      const matchesComments = !hasCommentsFilter || (project.state.comments?.length || 0) > 0;

      return (
        matchesSearch &&
        matchesFeatured &&
        matchesRecent &&
        matchesDateRange &&
        matchesStatus(project) &&
        matchesCover &&
        matchesComments &&
        matchesStep(project)
      );
    });
    // The default order puts every comic that waits on the person first ("Needs you"), then the most recently edited. A
    // series' stacked card stands for the issues folded under it: it needs you when one of them does, and it was edited
    // when its newest issue was (PUB-2).
    const stacks = seriesActivity(matched, stages.rows, (id) => !!models.get(id)?.needsYou);
    return orderMyComics(
      matched,
      sortOption,
      (project) => !!models.get(project.id)?.needsYou || !!stacks.get(project.id)?.needsYou,
      (project) => Math.max(project.updatedAt, stacks.get(project.id)?.at ?? 0)
    );
  }, [projects, searchTerm, filterFeatured, filterRecent, dateRange, sortOption, statusFilter, hasCoverFilter, hasCommentsFilter, stepFilter, stages.rows, models]);

  const [visibleCount, setVisibleCount] = useState(kept?.view.visibleCount ?? PAGE_SIZE);

  // Another search or filter starts a list of its own (not the first render, which may have come back to one).
  const listShown = useRef(false);
  useEffect(() => {
    if (listShown.current) setVisibleCount(PAGE_SIZE);
    listShown.current = true;
  }, [searchTerm, filterFeatured, filterRecent, dateRange, sortOption, statusFilter, hasCoverFilter, hasCommentsFilter, stepFilter]);

  // PUB-2: one stacked card per series; its issues fold under it (an issue whose series is not listed stays on its own).
  const series = useMemo(() => groupSeries(filteredProjects, stages.rows), [filteredProjects, stages.rows]);
  // The Continue card stands for its comic, unless the person is looking for something or its series is stacked under it.
  const filtering = !!searchTerm.trim() || filterFeatured || filterRecent || dateRange !== 'all' || statusFilter !== 'all' || hasCoverFilter || hasCommentsFilter || stepFilter !== 'all';
  const onContinueCard = !filtering && !isCreating && continueProject && !series.groups.has(continueProject.id) && stages.rows.get(continueProject.id)?.set?.kind !== 'collection' ? continueProject.id : null;
  const listedProjects = useMemo(() => (onContinueCard ? series.top.filter((p) => p.id !== onContinueCard) : series.top), [series, onContinueCard]);
  const fullToolbar = projects.length >= FULL_TOOLBAR_FROM || (filtering && !searchTerm.trim());
  // Each card keeps its model object while its words are the same (MyComicCard is memoised): typing in the search
  // regroups the list, and only a card whose series words changed re-renders.
  const seriesCards = useRef(new Map<string, { base: MyComicCardModel; key: string; model: MyComicCardModel }>());
  const cardModels = useMemo(() => {
    const byId = new Map(projects.map((p) => [p.id, p] as const));
    const out = new Map(models);
    const kept = new Map<string, { base: MyComicCardModel; key: string; model: MyComicCardModel }>();
    for (const [id, model] of models) {
      if (model.kind !== 'studio') continue;
      const group = series.groups.get(id);
      let next: MyComicCardModel | null = null;
      const setFacts = stages.rows.get(id)?.set;
      if (group) {
        const stacked = seriesCardModel(model, group, byId, stages.rows);
        // An issue that waits on the person marks its series' card, which stands for it in the list.
        next = group.issues.some((issue) => models.get(issue.id)?.needsYou) ? { ...stacked, needsYou: true } : stacked;
      } else if (setFacts?.kind === 'collection') {
        // PUB-3: a collection is a stack of its stories, opened into its studio (its stories keep their own cards).
        next = collectionCardModel(model, setFacts);
      } else if (model.canRead && !stages.rows.get(id)?.set) {
        // A comic with a drawn page to continue from (a lone comic, or an issue whose series is not listed).
        const entry = nextIssueEntry(id, stages.rows.get(id));
        if (entry) next = { ...model, nextIssue: entry };
      }
      if (!next) continue;
      if (kidsWords && next.nextIssue) next = { ...next, nextIssue: { ...next.nextIssue, kids: true } };
      const key = JSON.stringify([next.status, next.stageWord, next.needsYou, next.series, next.nextIssue]);
      const hit = seriesCards.current.get(id);
      const entry = hit && hit.base === model && hit.key === key ? hit : { base: model, key, model: next };
      kept.set(id, entry);
      out.set(id, entry.model);
    }
    seriesCards.current = kept;
    return out;
  }, [models, series, projects, stages.rows, kidsWords]);
  // Leaving keeps the place; coming back returns to it before the page paints, once its cards are there.
  const pageRef = useRef<HTMLDivElement>(null);
  const listView = useRef<ListView | null>(null);
  listView.current = { searchTerm, sortOption, filterFeatured, filterRecent, dateRange, advancedOpen, statusFilter, hasCoverFilter, hasCommentsFilter, stepFilter, visibleCount };
  useLayoutEffect(() => () => {
    if (pageRef.current && listView.current) keepPlace<ListView>(placeKey, { top: scrollRootOf(pageRef.current).scrollTop, view: listView.current });
  }, [placeKey]);
  const topToRestore = useRef(kept?.top ?? 0);
  useLayoutEffect(() => {
    if (!topToRestore.current || !pageRef.current || holdGrid || !listedProjects.length) return;
    scrollRootOf(pageRef.current).scrollTop = topToRestore.current;
    topToRestore.current = 0;
  }, [holdGrid, listedProjects.length]);

  const displayedProjects = listedProjects.slice(0, visibleCount);
  const hasMore = visibleCount < listedProjects.length;
  const resetFilters = () => {
    setSearchTerm('');
    setSortOption('updated');
    setFilterFeatured(false);
    setFilterRecent(false);
    setDateRange('all');
    setStatusFilter('all');
    setHasCoverFilter(false);
    setHasCommentsFilter(false);
    setStepFilter('all');
  };

  // The studio asks for a title as before but doesn't require one ("Untitled comic" until
  // the user or the director names it). Creating talks to the server, so the form stays
  // open with a spinner and shows the failure inline (offline, expired session…).
  const handleCreate = async (mode: NewComicMode) => {
    if (createInFlightRef.current) return;
    createInFlightRef.current = true;
    setCreateError(null);
    setCreatePending(mode);
    try {
      await onCreateProject(newProjectName.trim().slice(0, PROJECT_NAME_MAX), mode);
      setNewProjectName('');
      setIsCreating(false);
    } catch (err) {
      setCreateError(friendlyCreateError(err));
    } finally {
      createInFlightRef.current = false;
      setCreatePending(null);
    }
  };

  // `drawings` (STY-2, style-from-drawings.md § New comic): the Full form's ready drawings, which go to the new comic's
  // Style and lead its look (only where caps.styleSamples showed the tray).
  const startIdea = async (intent: 'hands-on' | 'director' | 'blank' = 'hands-on', drawings?: readonly PreparedImage[]) => {
    const blank = intent === 'blank';
    if (createInFlightRef.current || (!blank && !draft.idea.trim())) return;
    createInFlightRef.current = true;
    setCreateError(null);
    setCreatePending('studio');
    try {
      const title = newProjectName.trim().slice(0, PROJECT_NAME_MAX);
      const withDrawings = !blank && drawings?.length ? drawings : undefined;
      if (intent === 'director') {
        await (withDrawings ? onCreateProject(title, 'studio', draft.idea, draft.directorCreationId(), undefined, withDrawings) : onCreateProject(title, 'studio', draft.idea, draft.directorCreationId()));
      } else if (withDrawings) {
        await onCreateProject(title, 'studio', draft.idea, undefined, undefined, withDrawings);
      } else {
        await onCreateProject(title, 'studio', blank ? undefined : draft.idea);
      }
      // Start blank leaves an unfinished idea available when the author returns.
      if (!blank) draft.clear();
      setIsCreating(false);
    } catch (err) {
      setCreateError(friendlyCreateError(err));
    } finally {
      createInFlightRef.current = false;
      setCreatePending(null);
    }
  };

  // Make my comic (KID-4, simple-creation.md § Make my comic): the comic opens and its first message (the words and the
  // ready drawings) goes out on its own; the Director sets the book up for free and ends on the Book card.
  const startSimple = async ({ text, drawings, fixed }: { text: string; drawings: readonly PreparedImage[]; fixed?: number }) => {
    if (createInFlightRef.current || !text.trim()) return;
    createInFlightRef.current = true;
    setCreateError(null);
    setCreatePending('studio');
    try {
      const name = newProjectName.trim().slice(0, PROJECT_NAME_MAX);
      // The count only when typing help fixed something (no trailing undefined for the common case).
      await (fixed ? onCreateProject(name, 'studio', text, undefined, 'simple', drawings, fixed) : onCreateProject(name, 'studio', text, undefined, 'simple', drawings));
      draft.clear();
      setIsCreating(false);
    } catch (err) {
      setCreateError(friendlyCreateError(err));
    } finally {
      createInFlightRef.current = false;
      setCreatePending(null);
    }
  };

  // "From a handmade book": a private comic that opens on its Book bench; nothing is spent.
  const startHandmade = async () => {
    if (createInFlightRef.current) return;
    createInFlightRef.current = true;
    setCreateError(null);
    setCreatePending('studio');
    try {
      await onCreateProject(newProjectName.trim().slice(0, PROJECT_NAME_MAX), 'studio', undefined, undefined, 'handmade');
      setIsCreating(false);
    } catch (err) {
      setCreateError(friendlyCreateError(err));
    } finally {
      createInFlightRef.current = false;
      setCreatePending(null);
    }
  };

  const commitRename = (project: Project, value: string | null) => {
    setRenamingId(null);
    if (value === null) return;
    const name = value.replace(/\s+/g, ' ').trim().slice(0, PROJECT_NAME_MAX);
    if (!name || name === project.name) return;
    onUpdateProject(project.id, { name });
    if (isStudioV4Project(project)) {
      void syncStudioTitle(project.id, name).then((failure) => {
        if (!failure) return;
        console.warn('[dashboard] studio title sync failed', failure);
        setNotice(`Renamed "${name}" here, but the studio couldn't save it (${failure}). Rename it inside the studio to keep the new title.`);
      });
    }
  };

  // One stable set of card handlers (every card is memoised): each reads the latest props and state through a ref.
  // PUB-2: the new issue opens in the studio (App's opener answers the open request); the steps show above the list.
  useOpenComicRequests(onOpenStudioWork);
  const nextIssue = useStartNextIssue();
  const [issueN, setIssueN] = useState(2);
  const startIssue = (from: string, n: number) => {
    setIssueN(n);
    return nextIssue.start(from);
  };
  const latest = useRef({ projects, accountId, onOpenProject, onReadProject, onUpdateProject, onDuplicateProject, commitRename, startIssue });
  latest.current = { projects, accountId, onOpenProject, onReadProject, onUpdateProject, onDuplicateProject, commitRename, startIssue };
  const cardActions = useMemo<MyComicCardActions>(() => ({
    // The next step deep-links: the studio opens at that place (task target), and never starts anything on arrival.
    open: (id: string, destination: TaskDestination | null) => {
      const { accountId: owner, onOpenProject: openProject } = latest.current;
      if (destination && owner) requestTaskTarget(owner, id, destination);
      openProject(id);
    },
    read: (id: string) => latest.current.onReadProject(id),
    startRename: (id: string) => setRenamingId(id),
    finishRename: (id: string, value: string | null) => {
      const project = latest.current.projects.find((p) => p.id === id);
      if (project) latest.current.commitRename(project, value);
      else setRenamingId(null);
    },
    toggleFeatured: (id: string) => latest.current.onUpdateProject(id, (prev) => ({ state: { ...prev.state, isFeatured: !prev.state.isFeatured } })),
    details: (id: string) => setInfoProjectId(id),
    duplicate: (id: string) => latest.current.onDuplicateProject(id),
    askDelete: (id: string) => setDeleteId(id),
    // PUB-2: Start issue N (free) makes the next issue and opens it in the studio.
    startIssue: (from: string, n: number) => void latest.current.startIssue(from, n)
  }), []);
  const openContinue = (id: string, destination?: TaskDestination | null) => cardActions.open(id, destination ?? null);

  // On a phone the comics come first: the collection menu sits under them there.
  const phone = ff.width < PHONE_BELOW;
  const collectionMenu = <NewCollectionMenu kids={kidsWords} onCreated={(setId) => (onOpenStudioWork ?? onOpenProject)(setId)} />;
  const continueModel = continueProject ? cardModels.get(continueProject.id) : undefined;

  const dashboard = (
    // Inside the comics workspace its content keeps the safe areas; the main dashboard keeps its own.
    <div ref={pageRef} className={cn('max-w-7xl mx-auto p-4 medium:p-8', !comicWorkspace && SAFE_AREA, RISE_IN)}>
      <DataRescue />
      {!isCreating && nudge}
      {/* Comic Studio members draw on the platform allowance: no setup checklist there (below, under the page's h1: the
          comic to continue and a line when their own key, if they added one, is over its limit). The main dashboard
          keeps the checklist. */}
      {!comicWorkspace && <ReadinessChecklist onNavigate={(v) => onNavigate?.(v)} />}
      {projects.length > 0 && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-4 medium:mb-8">
            <div className="min-w-0">
              <h1 className={cn(TEXT_3XL, HEADING)}>My comics</h1>
              <p className="mt-1 hidden medium:block text-[length:var(--ds-text-base)] leading-6 text-[var(--ds-muted)]">Where each comic stands, and what’s next</p>
            </div>
            {/* One New comic per screen: the open form owns Create; in the comics workspace the frame's sidebar owns it,
                and only where that sidebar folds into a drawer does the header keep a quiet outline one. */}
            {!isCreating && (!comicWorkspace || ff.width < WORKSPACE_NAV_DRAWER_BELOW) && (
              <div className="flex flex-wrap items-center gap-2">
                {comicWorkspace && onNavigate && <Button variant="outline" className="hidden medium:inline-flex" onClick={() => onNavigate('images')}>Create an image</Button>}
                <Button variant={comicWorkspace ? 'outline' : 'default'} onPointerEnter={startForms.fetch} onFocus={startForms.fetch} onClick={beginNewComic}><Plus aria-hidden /> New comic</Button>
              </div>
            )}
            {/* PUB-3: a collection of the person's own comics (Collection, Magazine, Family shelf). Free; it opens its studio. */}
            {!isCreating && comicWorkspace && !phone && collectionMenu}
          </div>

        </>
      )}

      {/* After the h1 so the page outline starts at "My comics"; still above the filters and the grid. */}
      {comicWorkspace && (
        <>
          {continueProject && !isCreating && (
            <ContinueCard project={continueProject} card={continueModel && { model: continueModel, actions: cardActions, renaming: renamingId === continueProject.id }} stageRow={stages.rows.get(continueProject.id)} stageStatus={stages.status} now={now} onOpen={openContinue} onRead={onReadProject} />
          )}
          <OwnKeyLimitLine onManageKeys={() => onNavigate?.('settings', 'settings')} />
        </>
      )}

      {projectsFailed && projects.length > 0 && (
        <p role="status" className="m-0 mb-6 flex flex-wrap items-center gap-x-2 text-[length:var(--ds-text-base)] leading-6 text-[var(--ds-muted)]">
          Showing your last saved list.
          {onReloadProjects && <Button variant="link" size="sm" className="px-0" onClick={onReloadProjects}>Retry</Button>}
        </p>
      )}

      {notice && (
        <div role="status" className={cn('mb-6 flex items-start gap-2 border px-4 py-3 text-[length:var(--ds-text-base)] leading-6 text-[var(--ds-ink)]', STATUS_SURFACE.attention, RADIUS_PANEL)}>
          <AlertTriangle className={cn('mt-1 h-4 w-4 shrink-0', STATUS_INK.attention)} aria-hidden />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{notice}</span>
          <IconButton label="Dismiss" size="sm" className="-my-1" onClick={() => setNotice(null)}>
            <X />
          </IconButton>
        </div>
      )}

      {isCreating && (
        <div className={cn('mb-12 mx-auto max-w-2xl border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-6 text-[var(--ds-ink)]', RADIUS_PANEL, SHADOW_SOFT)}>
          <label htmlFor="new-comic-title" className={cn(FIELD_LABEL, 'mb-2 block')}>Comic title</label>
          <Input
            id="new-comic-title"
            autoFocus
            type="text"
            value={newProjectName}
            maxLength={PROJECT_NAME_MAX}
            disabled={!!createPending}
            onChange={(e) => setNewProjectName(e.target.value)}
            placeholder="The Amazing Adventures of..."
            onKeyDown={(e) => e.key === 'Enter' && void handleCreate('classic')}
          />

          <p className="mt-3 text-[length:var(--ds-text-sm)] leading-5 text-[var(--ds-muted)]">
            The classic editor goes step by step: add your script, choose a style and build your pages.
          </p>

          {createError && (
            <div role="alert" className={cn('mt-4 flex items-start gap-2 border px-3 py-2 text-[length:var(--ds-text-base)] font-medium leading-6', STATUS_SURFACE.error, STATUS_INK.error, RADIUS_CONTROL)}>
              <AlertTriangle className="mt-1 h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0">{createError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 mt-5">
            <Button onClick={() => void handleCreate('classic')} loading={createPending === 'classic'} disabled={!!createPending}>
              {createPending === 'classic' ? 'Creating…' : 'Create'}
            </Button>
            <Button variant="outline" onClick={() => { setClassicForm(false); setCreateError(null); }} disabled={!!createPending}>Cancel</Button>
          </div>
        </div>
      )}

      {/* No comics yet: the empty state, until its Create opens the form above (the form is then the one action). */}
      {projects.length === 0 ? (!projectsLoaded ? <ComicsLoading /> : isCreating ? null : projectsFailed ? (
        <ErrorState title="Your comics could not be loaded" description="Your saved work is safe. Check your connection and try again." onRetry={onReloadProjects} />
      ) : <MyComicsEmpty onCreate={beginNewComic} />) : (
        <>
          {!fullToolbar ? (projects.length > 1 && (
            <div data-comics-toolbar="compact" className="mb-4 flex items-center justify-end gap-2">
              {searchOpen || searchTerm ? (
                <Input
                  autoFocus
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') { setSearchTerm(''); setSearchOpen(false); } }}
                  onBlur={() => { if (!searchTerm) setSearchOpen(false); }}
                  placeholder="Search comics…"
                  aria-label="Search comics"
                  className="min-w-0 flex-1 medium:max-w-xs"
                />
              ) : (
                <IconButton label="Search comics" onClick={() => setSearchOpen(true)}><Search /></IconButton>
              )}
              <Menu modal={false}>
                <MenuTrigger asChild>
                  <Button variant="ghost" size="sm" aria-label={`Sort by: ${SORT_LABEL[sortOption]}`}><ArrowUpDown aria-hidden /> {SORT_LABEL[sortOption]}</Button>
                </MenuTrigger>
                <MenuContent align="end">
                  <MenuRadioGroup value={sortOption} onValueChange={(value) => setSortOption(value as MyComicsSort)}>
                    {SORTS.map((sort) => <MenuRadioItem key={sort} value={sort}>{SORT_LABEL[sort]}</MenuRadioItem>)}
                  </MenuRadioGroup>
                </MenuContent>
              </Menu>
            </div>
          )) : <div data-comics-toolbar="" className={cn('mb-6 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-4', TOOLBAR, RADIUS_PANEL, SHADOW_SOFT)}>
            <div className={TOOLBAR_ROW}>
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search comics…"
                aria-label="Search comics"
                className={TOOLBAR_SEARCH}
              />
              <div data-comics-filters="" className={TOOLBAR_FILTERS}>
                <button
                  type="button"
                  aria-pressed={filterFeatured}
                  onClick={() => setFilterFeatured((prev) => !prev)}
                  className={cn(filterToggle(filterFeatured), 'justify-center')}
                >
                  <Star className="w-4 h-4" aria-hidden /> Featured
                </button>
                <button
                  type="button"
                  aria-pressed={filterRecent}
                  onClick={() => setFilterRecent((prev) => !prev)}
                  className={cn(filterToggle(filterRecent), 'justify-center')}
                >
                  <Clock className="w-4 h-4" aria-hidden /> Recently updated
                </button>
                <Select
                  size="sm"
                  aria-label="Date range"
                  wrapperClassName={TOOLBAR_SELECT}
                  value={dateRange}
                  onChange={(e) => setDateRange(e.target.value as any)}
                >
                  <option value="all">All dates</option>
                  <option value="7">Last 7 days</option>
                  <option value="30">Last 30 days</option>
                  <option value="90">Last 90 days</option>
                </Select>
                <Select
                  size="sm"
                  aria-label="Sort by"
                  wrapperClassName={TOOLBAR_SELECT}
                  value={sortOption}
                  onChange={(e) => setSortOption(e.target.value as MyComicsSort)}
                >
                  {SORTS.map((sort) => <option key={sort} value={sort}>{SORT_LABEL[sort]}</option>)}
                </Select>
                <Button
                  size="sm"
                  variant="outline"
                  aria-expanded={advancedOpen}
                  onClick={() => setAdvancedOpen((prev) => !prev)}
                  className="col-span-2"
                >
                  <Filter aria-hidden /> More filters
                </Button>
              </div>
            </div>
            {advancedOpen && (
              <div className="mt-4 grid grid-cols-1 gap-3 [@container(min-width:40rem)]:grid-cols-3">
                <Select
                  size="sm"
                  aria-label="Status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as any)}
                >
                  <option value="all">All statuses</option>
                  <option value="generating">Generating</option>
                  <option value="completed">Completed</option>
                  <option value="draft">Draft</option>
                </Select>
                <Select
                  size="sm"
                  aria-label="Step"
                  value={stepFilter}
                  onChange={(e) => setStepFilter(e.target.value as StepFilter)}
                >
                  <option value="all">All steps</option>
                  {/* The studio's stages read each comic's saved stage; a comic without one matches none of them. */}
                  <optgroup label="Studio stage">
                    {STAGE_FILTERS.map((stage) => (
                      <option key={stage} value={`stage:${stage}`}>{stage === 'published' ? 'Published' : STAGE_LABEL[stage]}</option>
                    ))}
                  </optgroup>
                  <optgroup label="Classic editor step">
                    <option value="script">Script</option>
                    <option value="style">Style</option>
                    <option value="world">World</option>
                    <option value="cover">Cover</option>
                    <option value="layout">Layout</option>
                    <option value="build">Build</option>
                    <option value="done">Done</option>
                  </optgroup>
                </Select>
                <div className="flex gap-2">
                  <button
                    type="button"
                    aria-pressed={hasCoverFilter}
                    onClick={() => setHasCoverFilter((prev) => !prev)}
                    className={cn(filterToggle(hasCoverFilter), 'flex-1 justify-center')}
                  >
                    Has cover
                  </button>
                  <button
                    type="button"
                    aria-pressed={hasCommentsFilter}
                    onClick={() => setHasCommentsFilter((prev) => !prev)}
                    className={cn(filterToggle(hasCommentsFilter), 'flex-1 justify-center')}
                  >
                    Has comments
                  </button>
                </div>
                <Button size="sm" variant="ghost" onClick={resetFilters}>
                  Reset filters
                </Button>
              </div>
            )}
          </div>}

          {(nextIssue.phase.kind === 'copying' || nextIssue.phase.kind === 'opening') && (
            <NextIssueTransition n={nextIssue.phase.kind === 'opening' ? nextIssue.phase.started.n : issueN} faces={[]} step={nextIssue.phase.kind} kids={kidsWords} />
          )}
          {(nextIssue.phase.kind === 'error' || nextIssue.phase.kind === 'ready') && (
            <p
              role={nextIssue.phase.kind === 'error' ? 'alert' : 'status'}
              data-part="next-issue-error"
              className={cn('mb-4 flex flex-wrap items-center gap-2 text-[length:var(--ds-text-sm)]', nextIssue.phase.kind === 'error' ? TONE_TEXT.danger : 'text-[var(--ds-muted)]')}
            >
              {nextIssue.phase.message}
              <Button type="button" variant="ghost" size="sm" onClick={nextIssue.reset}>
                OK
              </Button>
            </p>
          )}
          {listedProjects.length === 0 && onContinueCard ? null : listedProjects.length === 0 ? (
            <EmptyState
              variant="inline"
              title="No comics match"
              description="Try another search, or clear the filters to see every comic."
              action={{ label: 'Reset filters', onClick: resetFilters }}
              className="mb-8"
            />
          ) : holdGrid ? (
            // The first stage read is on its way: cards of the same footprint, so the real ones arrive in their final order.
            <ul role="list" aria-label="Your comics, loading" aria-busy="true" className={MY_COMICS_GRID}>
              {displayedProjects.map((project) => (
                <li key={project.id} className="min-w-0">
                  <MyComicCardPlaceholder />
                </li>
              ))}
            </ul>
          ) : (
            <ul role="list" aria-label="Your comics" className={MY_COMICS_GRID}>
              {displayedProjects.map((project, index) => {
                const model = cardModels.get(project.id);
                if (!model) return null;
                return (
                  <li key={project.id} {...prefetchProps('comicstudio')} aria-busy={openingId === project.id || undefined} className={cn('min-w-0', TRANSITION, openingId === project.id && 'pointer-events-none opacity-60')}>
                    <MyComicCard project={project} model={model} renaming={renamingId === project.id} priority={index < PRIORITY_COVERS} actions={cardActions} />
                  </li>
                );
              })}
            </ul>
          )}
          {hasMore && (
            <div className="flex justify-center mb-12">
              <Button
                variant="outline"
                data-show-more=""
                aria-label={`Show more comics, ${listedProjects.length - visibleCount} more`}
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="w-full max-w-xs"
              >
                Show more comics
              </Button>
            </div>
          )}
          {!isCreating && comicWorkspace && phone && <div className="mb-6 flex justify-center">{collectionMenu}</div>}
        </>
      )}
      {deleteTarget && (
        <AlertDialog open onOpenChange={(open) => { if (!open) setDeleteId(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete “{deleteTarget.name.trim() || 'Untitled comic'}”?</AlertDialogTitle>
              <AlertDialogDescription>This can't be undone.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  const name = deleteTarget.name.trim() || 'Untitled comic';
                  const id = deleteTarget.id;
                  const row = stages.rows.get(id);
                  // PUB-2: a series lets its issues go (they stay in My comics) and an issue leaves its series first, so
                  // no series page keeps a comic that is gone. Best effort: the comic is deleted either way.
                  if (row?.set || row?.series) void leaveSeries(id).catch(() => undefined).finally(() => onDeleteProject(id));
                  else onDeleteProject(id);
                  announce(`Deleted ${name}`);
                }}
              >
                Delete comic
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {infoProject && (
        <Suspense fallback={<div className={cn('fixed inset-0 flex items-center justify-center', SCRIM, Z.dialog)}><div className={cn(OVERLAY, 'p-4')}><Loader2 className="animate-spin motion-reduce:animate-none w-8 h-8" aria-hidden /></div></div>}>
          <ProjectInfoModal
            project={infoProject}
            onClose={() => setInfoProjectId(null)}
            onUpdateProject={onUpdateProject}
            onMakePrivate={onMakeProjectPrivate}
          />
        </Suspense>
      )}
    </div>
  );
  // New comic is one form on both sites. The start forms own the page while they show.
  const newComic = isCreating && !classicForm ? (
    <>
      {/* Simple | Full (KID-4): one remembered choice, above whichever start shows, so it keeps its focus when it switches. */}
      {simpleStart.available && <div className="mx-auto flex w-full max-w-[1080px] justify-end px-4 pt-4 medium:px-8" data-new-comic-start={simpleStart.on ? 'simple' : 'full'}>
        <Segmented label="How to start" size="sm" value={simpleStart.on ? 'simple' : 'full'} onChange={(v) => simpleStart.setOn(v === 'simple')} disabled={!!createPending}
          options={[{ value: 'simple', label: 'Simple' }, { value: 'full', label: 'Full' }]} />
      </div>}
      {/* dr-chatlink: what the next comic starts with, when the person saved defaults (never for a young creator). */}
      {!simpleStart.pending && <SavedDefaultsLine accountId={accountId} young={youngCreatorOf(simpleStart.caps ?? undefined)} />}
      <Suspense fallback={<NewComicStartHold />}>
      {simpleStart.pending ? <NewComicStartHold />
      : simpleStart.on ? <SimpleStart idea={draft.idea} onIdea={draft.setIdea} pending={!!createPending} error={createError} onMake={(make) => void startSimple(make)}
        ways={{ onDraft: () => void startIdea('director'), onStart: () => void startIdea(), onStartBlank: () => void startIdea('blank'), onClassic: () => setClassicForm(true),
          onHandmade: () => void startHandmade(), onImages: onNavigate && (() => onNavigate('images')) }} />
      : <ComicIdeaForm name={newProjectName} idea={draft.idea} pending={!!createPending} error={createError}
        onName={setNewProjectName} onIdea={draft.setIdea} onStart={(drawings) => void startIdea('hands-on', drawings)} onDraft={(drawings) => void startIdea('director', drawings)} onStartBlank={() => void startIdea('blank')}
        onImages={onNavigate && (() => onNavigate('images'))} onClassic={() => setClassicForm(true)} onLibrary={() => onNavigate?.('gallery')}
        onHandmade={() => void startHandmade()} caps={simpleStart.caps} />}
      </Suspense>
    </>
  ) : null;
  // The apex dashboard paints its own canvas and ink across the full width, so the page reads in both themes.
  if (!comicWorkspace) {
    return (
      <div className={cn('min-h-full text-[var(--ds-ink)]', CANVAS_BG)}>
        {newComic ? (
          <div className={cn('mx-auto max-w-[1080px]', SAFE_AREA, RISE_IN)}>
            <div className="px-4 pt-4 medium:px-8">
              <Button variant="ghost" size="sm" className="-ml-2" disabled={!!createPending} onClick={() => { setIsCreating(false); setCreateError(null); }}><ArrowLeft aria-hidden /> My comics</Button>
            </div>
            {newComic}
          </div>
        ) : dashboard}
      </div>
    );
  }
  return <ComicWorkspaceFrame title={isCreating ? (classicForm ? 'Classic editor' : 'New comic') : 'My comics'}
    onHome={showMyComics}
    navigation={{ projects, projectsLoaded: projectsLoaded || projects.length > 0, projectsFailed, accountId, onOpenStudioWork, activeView: isCreating ? 'new' : 'all', disabled: !!createPending,
      stageRows: stages.rows,
      onNewComic: beginNewComic,
      onImages: onNavigate && (() => onNavigate('images')),
      onChat: onNavigate && (() => onNavigate('chat')),
      onAllComics: () => { initialEntryChosen.current = true; setIsCreating(false); setCreateError(null); },
      onLibrary: () => onNavigate?.('gallery'), onOpenProject }}>
    {newComic ?? dashboard}
  </ComicWorkspaceFrame>;
};
