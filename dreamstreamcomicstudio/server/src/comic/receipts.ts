// Work receipts on the server (docs/features/work-receipts.md): what one Director turn changed, recorded from the
// session's own `ops` events while each tool runs, then built into the reply's receipt (shared/comic/receipt.ts).
// No model call, no extra request: one listener per turn, released when the turn ends.

import { getRender, renderTargetKey, type ComicDoc } from '../../../shared/comic/doc.js';
import type { StudioEvent } from '../../../shared/comic/events.js';
import { buildReceipt, type Receipt, type ReceiptCommit, type ReceiptDrawInput, type ReceiptStep } from '../../../shared/comic/receipt.js';
import { STRUCTURE_ITEM } from '../../../shared/comic/structure/card.js';
import type { Voice } from '../../../shared/comic/voice.js';
import { logger } from '../lib/logger.js';

/** The label of a commit that takes the Director's own work back (tools/history.ts). It is on no receipt: "undo" said
 *  twice goes one step further back, never forward again. */
export const UNDO_COMMIT_LABEL = 'Undid';
/** The label of a commit that changed how the pages are built (tools/structure.ts): one receipt row in its own words,
 *  with one Undo. */
export const STRUCTURE_COMMIT_LABEL = 'Pages';

interface WatchedSession {
  readonly doc: ComicDoc;
  subscribe(listener: (event: StudioEvent) => void): () => void;
}

export interface TurnCommitWatch {
  /** Record the Director's commits and the drawings queued while `run` (one tool call) executes. */
  during<T>(run: () => Promise<T>): Promise<T>;
  /** The Director commits of the turn so far, each with the doc right before it. */
  readonly commits: readonly ReceiptCommit[];
  /** Drawings the turn's tools queued, with the picture each target had. */
  readonly draws: readonly ReceiptDrawInput[];
  /** Stop listening (idempotent). */
  stop(): void;
  /**
   * Record one more synchronous step of the turn's own (its last commit, after the tools ran: the drawings it decided),
   * stopped or not, so what it changes is on the receipt with its Undo like a tool's.
   */
  record<T>(run: () => T): T;
}

/**
 * One listener for the whole turn. Every `ops` event moves the tracked doc on (the creator's edits too); only the
 * Director's commits made while a tool runs are recorded. A commit is exact when its rev follows the tracked doc's and
 * nothing landed after it before the listener ran (a nested commit from another listener breaks that, and the item
 * then keeps its words without an Undo).
 */
export function watchTurnCommits(session: WatchedSession): TurnCommitWatch {
  let last = session.doc;
  let running = 0;
  let stopped = false;
  const commits: ReceiptCommit[] = [];
  const draws: ReceiptDrawInput[] = [];
  const queued = new Set<string>();
  const listen = (e: StudioEvent) => {
    if (e.type !== 'ops') return;
    const now = session.doc;
    if (running > 0) {
      const exact = e.rev === now.rev && last.rev + 1 === e.rev;
      for (const op of e.ops) {
        if (op.op !== 'render' || op.patch?.status !== 'queued' || !op.target) continue;
        const key = renderTargetKey(op.target);
        if (queued.has(key)) continue;
        queued.add(key);
        const prev = getRender(last, op.target)?.asset?.path;
        draws.push({ target: op.target, ...(prev ? { prev } : {}) });
      }
      if (e.origin === 'director' && !e.label?.startsWith(`${UNDO_COMMIT_LABEL}: `)) {
        const built = e.label?.startsWith(`${STRUCTURE_COMMIT_LABEL}: `) ? e.label.slice(STRUCTURE_COMMIT_LABEL.length + 2) : '';
        commits.push({ before: last, ops: e.ops, ...(exact ? {} : { exact: false }), ...(built ? { structure: built } : {}) });
      }
    }
    last = now;
  };
  const unsubscribe = session.subscribe(listen);
  const stop = () => {
    if (stopped) return;
    stopped = true;
    unsubscribe();
  };
  return {
    async during<T>(run: () => Promise<T>): Promise<T> {
      running += 1;
      try {
        return await run();
      } finally {
        running -= 1;
      }
    },
    record<T>(run: () => T): T {
      // Stopped, the tracked doc missed what landed since: start from the doc as it is now, listening for this step only.
      const off = stopped ? session.subscribe(listen) : undefined;
      if (stopped) last = session.doc;
      running += 1;
      try {
        return run();
      } finally {
        running -= 1;
        off?.();
      }
    },
    commits,
    draws,
    stop
  };
}

/**
 * The receipt of a finished turn, or undefined when it changed nothing and every step finished. Never throws: a
 * receipt that cannot be built leaves the reply as it was.
 */
export function turnReceipt(
  watch: Pick<TurnCommitWatch, 'commits' | 'draws'>,
  opts: { doc: ComicDoc; steps: readonly ReceiptStep[]; voice: Voice; words?: (text: string) => string; projectId?: string }
): Receipt | undefined {
  try {
    return buildReceipt({ commits: watch.commits, draws: watch.draws, doc: opts.doc, steps: opts.steps, voice: opts.voice, words: opts.words });
  } catch (err) {
    logger.warn('comic_receipt_failed', { projectId: opts.projectId, message: (err as Error)?.message });
    return undefined;
  }
}

/** Whether the row a structure change gets on the reply's receipt will carry its Undo, for the sentence that says so. */
export const structureHasUndo = (commit: ReceiptCommit, doc: ComicDoc): boolean => !!buildReceipt({ commits: [commit], doc })?.items.some((i) => i.id === STRUCTURE_ITEM && i.undoable);

/** The arguments that say which thing a tool call works on (a page, a panel, a line, a cast member, a language), not
 *  what it writes there. */
const TARGET_ARGS = ['page', 'pages', 'panel', 'line', 'pageId', 'panelId', 'lineId', 'id', 'name', 'characterId', 'placeId', 'target', 'targets', 'language', 'lang'] as const;

/** What a tool call works on, for telling a retry from a second call on something else (undefined: it names nothing). */
export function callTarget(args: Record<string, unknown> | undefined): string | undefined {
  if (!args || typeof args !== 'object') return undefined;
  const picked: Record<string, unknown> = {};
  for (const key of TARGET_ARGS) if (args[key] !== undefined && args[key] !== null) picked[key] = args[key];
  return Object.keys(picked).length ? JSON.stringify(picked) : undefined;
}

/**
 * The turn's steps for its receipt, from the tool log: each call the live line named, in order. A call that failed but
 * succeeded on a later try at the same thing in the same turn (the model fixing its own arguments) counts as finished;
 * a later success on something else (page 3 after page 2 failed) does not. A failed call that named nothing (broken
 * arguments) is retried by any later success of that tool. The question a reply asks is the reply, not a step.
 */
export function turnSteps(log: readonly { tool: string; ok: boolean; target?: string }[], nameOf: (tool: string) => string | undefined): ReceiptStep[] {
  const steps: ReceiptStep[] = [];
  log.forEach((entry, i) => {
    if (entry.tool === 'ask_user') return;
    const label = nameOf(entry.tool);
    if (!label) return;
    const ok = entry.ok || log.slice(i + 1).some((later) => later.tool === entry.tool && later.ok && (!entry.target || later.target === entry.target));
    steps.push({ label, ok });
  });
  return steps;
}
