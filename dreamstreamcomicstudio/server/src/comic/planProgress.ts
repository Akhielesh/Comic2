// Watch the plan (docs/features/comic-studio-v4.md § Watch the plan): the page plan as the writer writes it.
//
// Previews only. A reporter turns the writer's callbacks into `plan_progress` events; nothing here touches the document,
// so a plan that fails or is stopped leaves the comic exactly as it was, and the finished plan still lands in one commit.
// The latest state of a running plan is kept beside its session (never saved), so a tab that joins half-way draws every
// page written so far.

import { drawnLayoutBoxes } from '../../../shared/comic/pageGeometry.js';
import { newId, type ComicDoc, type Page } from '../../../shared/comic/doc.js';
import { PLAN_PROGRESS_LIMITS, planProgressLabel, type PlanPreviewPage, type PlanProgress, type StudioEvent } from '../../../shared/comic/events.js';
import { logger } from '../lib/logger.js';

/** What the writer says while it works (writePagePlan `progress`). Every call is a preview: it may come again, corrected. */
export interface PlanWatcher {
  onOutline?(outline: { title?: string; pages: { n: number; summary: string }[] }): void;
  /** Pages just finished (numbered as they will be in the book), how many are written, and how many there will be. */
  onPages?(pages: Page[], done: number, total: number): void;
}

/** A finished page as the board's wireframe reads it: the boxes it would be drawn in, its shots and how much is said. */
export const previewPageOf = (doc: Pick<ComicDoc, 'format'>, page: Page): PlanPreviewPage => {
  const boxes = drawnLayoutBoxes(doc, page);
  const count = (panel: Page['panels'][number], want: (kind: string) => boolean) => panel.lines.filter((l) => want(l.kind)).length;
  return {
    n: page.n,
    summary: (page.summary || '').slice(0, PLAN_PROGRESS_LIMITS.summaryChars),
    panels: page.panels.slice(0, PLAN_PROGRESS_LIMITS.panels).map((panel, i) => ({
      n: i + 1,
      box: boxes[i] ?? { x: 0, y: 0, w: 1, h: 1 },
      shot: panel.shot,
      speech: count(panel, (k) => k !== 'caption' && k !== 'sfx'),
      captions: count(panel, (k) => k === 'caption'),
      sfx: count(panel, (k) => k === 'sfx')
    }))
  };
};

type ProgressSession = { emit(event: StudioEvent): void; readonly doc: ComicDoc };

/** The plan being written on each live session, as a late tab needs it. */
const running = new WeakMap<object, PlanProgress>();

/** The plan being written on this comic right now, whole so far (an attach sends it after its hello); null when none is. */
export const runningPlanProgress = (session: object): PlanProgress | null => running.get(session) ?? null;

export interface PlanReporter extends Required<PlanWatcher> {
  /** Every page is written; the plan is being checked and committed. */
  checking(): void;
  /** The plan landed (true) or did not (false). Safe to call twice. */
  end(ok: boolean): void;
}

/**
 * Report one plan of `total` pages. `say` changes the words of the step's own activity line. `outlined`: the story is
 * paced first (a long book). Never throws: a preview that cannot be built is simply not shown.
 */
export function planReporter(session: ProgressSession, target: number, opts: { outlined: boolean; say?: (label: string) => void }): PlanReporter {
  const id = newId('plan');
  // The page count it is headed for; a plan with some leeway settles it when its outline (or its last page) is in.
  let total = target;
  const most = PLAN_PROGRESS_LIMITS.pages;
  let state: PlanProgress = { id, total, phase: opts.outlined ? 'outline' : 'pages', done: 0 };
  let ended = false;
  let label = '';
  const publish = (change: PlanProgress, delta: Partial<Pick<PlanProgress, 'outline' | 'pages'>> = {}) => {
    const next = { ...change, total };
    state = next;
    const live = next.phase !== 'done' && next.phase !== 'failed';
    if (live) running.set(session, next);
    else running.delete(session);
    session.emit({ type: 'plan_progress', id, total, phase: next.phase, done: next.done, ...delta });
    if (!live) return;
    const words = planProgressLabel(next);
    if (words !== label) opts.say?.(words);
    label = words;
  };
  const quietly = (what: string, run: () => void) => {
    if (ended) return;
    try {
      run();
    } catch (err) {
      logger.warn('comic_plan_progress_failed', { what, message: (err as Error)?.message });
    }
  };
  publish(state);
  return {
    onOutline: (outline) =>
      quietly('outline', () => {
        const rows = outline.pages.slice(0, PLAN_PROGRESS_LIMITS.pages).map((p) => ({ n: p.n, summary: p.summary.slice(0, PLAN_PROGRESS_LIMITS.summaryChars) }));
        total = rows.length || total;
        publish({ ...state, phase: 'pages', outline: rows }, { outline: rows });
      }),
    onPages: (pages, done, count) =>
      quietly('pages', () => {
        total = Math.min(most, Math.max(1, count, ...pages.map((p) => p.n)));
        const fresh = pages.filter((p) => p.n >= 1 && p.n <= total && p.panels.length).map((p) => previewPageOf(session.doc, p));
        const all = new Map((state.pages ?? []).map((p) => [p.n, p]));
        for (const p of fresh) all.set(p.n, p);
        publish(
          { ...state, phase: 'pages', done: Math.max(state.done, Math.min(total, done)), pages: [...all.values()].sort((a, b) => a.n - b.n) },
          fresh.length ? { pages: fresh } : {}
        );
      }),
    checking: () => quietly('checking', () => publish({ ...state, phase: 'checking', done: total })),
    end: (ok) => {
      quietly('end', () => publish({ ...state, phase: ok ? 'done' : 'failed' }));
      ended = true;
      running.delete(session);
    }
  };
}

// ── Pages out of a reply that is still streaming ─────────────────────────────

/**
 * Reads a strict-JSON reply as its text arrives and hands over each finished object of the top-level "pages" array (and
 * the newCast entries read so far). Only whole objects come out, so a page is never shown half-written. Text around the
 * JSON is ignored; anything malformed simply yields nothing (the finished reply is parsed and checked as always).
 */
export const streamedPages = (onPage: (page: Record<string, unknown>, newCast: Record<string, unknown>[]) => void): ((text: string) => void) => {
  const stack: ('{' | '[')[] = [];
  const newCast: Record<string, unknown>[] = [];
  let key = '';
  let word = '';
  let inString = false;
  let escaped = false;
  let item: string | null = null;
  return (text) => {
    for (const ch of text) {
      if (item !== null) item += ch;
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        else if (stack.length === 1) word += ch;
        continue;
      }
      if (ch === '"') {
        inString = true;
        if (stack.length === 1) word = '';
      } else if (ch === ':' && stack.length === 1) {
        key = word;
      } else if (ch === '{' || ch === '[') {
        if (!stack.length && ch === '[') continue;
        if (ch === '{' && stack.length === 2 && stack[1] === '[' && (key === 'pages' || key === 'newCast')) item = '{';
        stack.push(ch);
      } else if ((ch === '}' || ch === ']') && stack.length) {
        stack.pop();
        if (item === null || stack.length !== 2) continue;
        const raw = item;
        item = null;
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          continue;
        }
        if (key === 'newCast') newCast.push(parsed as Record<string, unknown>);
        else onPage(parsed as Record<string, unknown>, newCast);
      }
    }
  };
};
