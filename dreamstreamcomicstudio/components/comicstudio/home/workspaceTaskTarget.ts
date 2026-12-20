import type { FinishedKind, WorkAttention } from '../../../shared/comic/workspaceActivity';
import type { ComicDoc, StudioTab } from '../../../shared/comic/doc';
import { bookComplete, premiereDue } from '../../../shared/comic/finish';

/**
 * Where a list sends a comic when it opens: a board tab, the conversation, the Share sheet, or a handmade book's Book
 * bench (My comics' next steps).
 */
export type TaskDestination = 'conversation' | 'share' | 'bench' | 'premiere' | Extract<StudioTab, 'story' | 'pages' | 'cast' | 'style' | 'languages' | 'read'>;
export const TASK_TARGET_EVENT = 'dreamstream:comic-task-target';
export const WORK_CHANGED_EVENT = 'dreamstream:comic-work-changed';
/**
 * A list that reads the comics' news (the side panel's Your comics, My comics' cards) reads again when the tab comes back
 * into view or gets focus this long after its last read (work done on another device), never on a timer. One value, so
 * the grid and the panel beside it change together.
 */
export const WORK_FOCUS_REFRESH_MS = 30_000;
// `premiere` (a Studio path, services/studioPaths.ts): a finished comic's "Your comic is ready" (ComicStudio's openTask).
const destinations = new Set<TaskDestination>(['conversation', 'share', 'bench', 'premiere', 'story', 'pages', 'cast', 'style', 'languages', 'read']);
let pending: { accountId: string; projectId: string; destination: TaskDestination } | undefined;

export function taskDestination(kind: FinishedKind | WorkAttention): TaskDestination {
  switch (kind) {
    case 'pages': case 'render_failed': return 'pages';
    case 'sheets': return 'cast';
    case 'looks': return 'style';
    case 'translation': return 'languages';
    case 'cover': case 'published': return 'read';
    default: return 'conversation';
  }
}

/**
 * The `premiere` task on this comic: `due` (finished and never premiered: the board's premiere host plays it), `again`
 * (premiered before and still whole: "Your comic is ready" once more, nothing written), or null (not finished, or a
 * handmade book, which has its own finale): the studio then opens plain.
 */
export const premiereTaskOf = (doc: Pick<ComicDoc, 'pages' | 'book' | 'handmade' | 'cover' | 'workPlan' | 'archive'>): 'due' | 'again' | null => {
  if (premiereDue(doc)) return 'due';
  return typeof doc.book?.premieredAt === 'number' && !doc.handmade && bookComplete(doc) ? 'again' : null;
};

export function requestTaskTarget(accountId: string, projectId: string, destination: TaskDestination) {
  pending = { accountId, projectId, destination };
  window.dispatchEvent(new Event(TASK_TARGET_EVENT));
}

export function consumeTaskTarget(accountId: string | undefined, projectId: string): TaskDestination | undefined {
  if (!accountId) return;
  if (pending?.accountId === accountId && pending.projectId === projectId) {
    const { destination } = pending;
    pending = undefined;
    return destination;
  }
  const url = new URL(window.location.href);
  const destination = url.searchParams.get('task') as TaskDestination;
  if (url.searchParams.get('id') !== projectId || !destinations.has(destination)) return;
  url.searchParams.delete('task');
  window.history.replaceState(window.history.state, '', url);
  return destination;
}
