// Fix one panel, the client's reading of it (docs/features/pro-edit.md § Fix one panel). Pure, so the states are tested
// without a screen: what a panel's quick fixes show (chips, a quiet reason, "Fixing panel 2", "Waiting for your
// Approve", the failure's words, "Panel 2 fixed" with Undo, "Back to the earlier take") from the doc and the one fix
// this panel has in hand.
//
// The fix in hand (PanelFixRun) is remembered per comic, page and panel while the studio stays open (a module map in
// this lazy chunk: closing the sheet or the popover keeps Undo; a reload forgets it, and History still has every
// version). Nothing here reads the network or runs a timer: the doc the studio already streams says how it went.

import type { ComicDoc, Gate, Page, Panel } from '../../../shared/comic/doc';
import type { StudioActOutcome } from '../types';
import { panelEditBounds } from '../../../shared/comic/panelEdit';
import { PANEL_FIX_SAYS, type QuickFixId } from '../../../shared/comic/panelFix';
import { canServeToOwner } from '../../../shared/comic/safety';

/** The one fix a panel has in hand. */
export interface PanelFixRun {
  /** The chip it came from (its button keeps the busy look); 'direct': the Panel sheet's "Redraw panel N" (VIS-1). */
  fixId: QuickFixId | 'direct';
  /** The drawing the fix started from: Undo puts it back. */
  from: string;
  /** The price the chip showed (the quote the action carried). */
  usd: number;
  /** The page's error and time when it was sent: a failure is a NEW error. */
  errorBefore?: string;
  updatedBefore?: number;
  /** The page was seen drawing for it. */
  sawBusy?: boolean;
  /** Its Approve opened (a stale quote or the budget). */
  gated?: boolean;
  /** The refusal's or the failure's words (or "didn't change"). */
  error?: string;
  /**
   * It is over for sure: the server refused it, or the doc showed it end without a new drawing. It keeps speaking while
   * the page shows the drawing it started from, and never reads a later change on the page (another panel's fix) as
   * its own. (An error the connection gave is not this: the fix may still be drawing, and the doc says.)
   */
  over?: boolean;
  /** The drawing it made, once it landed. */
  landed?: string;
  /** Undo was sent: the earlier take is (or is about to be) current again. */
  undone?: boolean;
}

export type PanelFixView =
  /** No fix can start: the page isn't drawn, its take is blocked, it is drawing, or the panel has no checked edges. */
  | { kind: 'unavailable'; line: string }
  | { kind: 'ready' }
  /** Ours is on its way or drawing. */
  | { kind: 'fixing' }
  /** Ours waits for Approve in the chat. */
  | { kind: 'gated' }
  | { kind: 'failed'; line: string }
  /** Ours is the current drawing: Undo and History. */
  | { kind: 'landed' }
  /** Undo put the earlier take back. */
  | { kind: 'undone' };

/** What a view offers: the chips (a fresh fix) where nothing of ours is pending. */
export const offersChips = (view: PanelFixView): boolean => view.kind === 'ready' || view.kind === 'failed' || view.kind === 'landed' || view.kind === 'undone';

const busyStatus = (page: Page): boolean => page.render.status === 'queued' || page.render.status === 'rendering';

/** The quiet line while the page draws (ours or anything else): nothing here may start then. */
const busyLine = (page: Page): string => `Page ${page.n} is being drawn. Fix a panel when it's done.`;

/** The line for a fix that went to the server and came back without a new drawing (stopped, or the check said no). */
const unchangedLine = (n: number): string => `Panel ${n} didn't change. Nothing on the page moved; you can try again.`;

/** The panel by id with its page (null when either is gone). */
export const fixTargetOf = (doc: Pick<ComicDoc, 'pages'>, pageId: string, panelId: string): { page: Page; panel: Panel } | null => {
  const page = doc.pages.find((p) => p.id === pageId);
  const panel = page?.panels.find((p) => p.id === panelId);
  return page && panel ? { page, panel } : null;
};

/** The status of the approval for this panel's fix, or null when the doc's approval is another one (or none). */
const ourGateStatus = (gate: Gate | null | undefined, pageId: string, panelId: string): Gate['status'] | null =>
  gate && gate.action.type === 'fix_panel' && gate.action.pageId === pageId && gate.action.panelId === panelId ? gate.status : null;

/** The open approval is this panel's fix. */
const ourGate = (gate: Gate | null | undefined, pageId: string, panelId: string): boolean => ourGateStatus(gate, pageId, panelId) === 'open';

/** The fix landed: the page's drawing is a new version made from the one it started on. */
const landedNow = (page: Page, run: PanelFixRun): boolean => {
  const path = page.render.asset?.path;
  return !!path && path !== run.from && page.render.parentPath === run.from;
};

/** A new error since it was sent (the page went back to its drawing with the failure's words). */
const newError = (page: Page, run: PanelFixRun): string | null => {
  const error = page.render.error;
  if (!error) return null;
  return error !== run.errorBefore || page.render.updatedAt !== run.updatedBefore ? error : null;
};

/** Why no fix can start on this panel now, or null (the same words the server would refuse with). */
export function panelFixBlocker(page: Page, panel: Panel): string | null {
  const asset = page.render.asset;
  if (busyStatus(page)) return busyLine(page);
  if (page.render.status !== 'ready' || !asset?.path) return PANEL_FIX_SAYS.notDrawn(page.n);
  if (!canServeToOwner(asset)) return PANEL_FIX_SAYS.notServable(page.n);
  const bounds = panelEditBounds(page, panel.n);
  return bounds.ok === false ? bounds.reason : null;
}

/**
 * A sent fix that is over without a new drawing: the failure's words, or "didn't change" once the page went back to
 * the drawing it started from — seen drawing, or (watched or not: the sheet may have been closed meanwhile) touched by
 * the run since it was sent (its time moved). Null while it is still on its way.
 */
const endedWithout = (page: Page, panel: Panel, run: PanelFixRun): string | null =>
  newError(page, run) ?? (run.sawBusy || page.render.updatedAt !== run.updatedBefore ? unchangedLine(panel.n) : null);

/**
 * The run as the doc now tells it (pure): landed recorded, seen drawing recorded, over recorded (its words), or dropped
 * (null) once it no longer speaks for the page (an Approve declined with nothing drawn, or the page moved on past what
 * it made or started from). The same object when nothing changed, so a caller can skip a state update.
 */
export function advancePanelFixRun(doc: Pick<ComicDoc, 'pages' | 'gate'>, pageId: string, panelId: string, run: PanelFixRun | null): PanelFixRun | null {
  if (!run) return null;
  const target = fixTargetOf(doc, pageId, panelId);
  if (!target) return null;
  const { page, panel } = target;
  const path = page.render.asset?.path;
  if (run.landed) {
    // Its drawing is current, or Undo put the earlier one back: it still speaks. Anything else moved the page on.
    return path === run.landed || (run.undone && path === run.from) ? run : null;
  }
  // Over: its words stay while the page shows the drawing it started from; a new drawing (whoever made it) ends them.
  if (run.over) return path === run.from ? run : null;
  if (landedNow(page, run)) return { ...run, landed: path, gated: false, error: undefined };
  // Drawing: ours (a connection error said nothing about the fix itself, so its words go).
  if (busyStatus(page)) return run.sawBusy && !run.error ? run : { ...run, sawBusy: true, error: undefined };
  // Still waiting, or approved and about to draw (the page goes busy next): it still speaks. Declined (or replaced by
  // another approval) with nothing drawn and nothing said: done with.
  const gate = ourGateStatus(doc.gate, pageId, panelId);
  if (run.gated && !run.sawBusy && gate !== 'open' && gate !== 'approved' && path === run.from && !newError(page, run)) return null;
  if (gate === 'open') return run;
  const ended = endedWithout(page, panel, run);
  return ended ? { ...run, error: ended, over: true } : run;
}

/** What this panel's quick fixes show (pure): the run first, then whether a fix can start at all. */
export function panelFixView(doc: Pick<ComicDoc, 'pages' | 'gate'>, pageId: string, panelId: string, run: PanelFixRun | null): PanelFixView {
  const target = fixTargetOf(doc, pageId, panelId);
  if (!target) return { kind: 'unavailable', line: 'That panel is no longer on the page.' };
  const { page, panel } = target;
  const path = page.render.asset?.path;
  // Our fix is current (or our run just ended): its line, Undo and the chips — unless the page is drawing again (another
  // panel's fix, a redraw), when the one quiet line says so and nothing here may start or undo.
  const settled = (view: PanelFixView): PanelFixView => (busyStatus(page) ? { kind: 'unavailable', line: busyLine(page) } : view);
  if (run) {
    if (run.landed) {
      if (path === run.landed) return settled({ kind: 'landed' });
      if (run.undone && path === run.from) {
        const blocker = panelFixBlocker(page, panel);
        return blocker ? { kind: 'unavailable', line: blocker } : { kind: 'undone' };
      }
    } else if (run.over) {
      // Over (refused, failed or stopped): its words with the chips again, while the page shows the drawing it started
      // from; a new drawing since (another panel's fix) is never read as ours.
      if (path === run.from) {
        const blocker = panelFixBlocker(page, panel);
        return blocker ? { kind: 'unavailable', line: blocker } : { kind: 'failed', line: run.error || unchangedLine(panel.n) };
      }
    } else {
      if (ourGate(doc.gate, pageId, panelId)) return { kind: 'gated' };
      if (landedNow(page, run)) return settled({ kind: 'landed' });
      if (busyStatus(page)) return { kind: 'fixing' };
      // Back without a new drawing: the failure's words, or it stopped (cancelled, or the page check said no) — seen
      // drawing, or touched since it was sent while nobody watched.
      const ended = endedWithout(page, panel, run);
      if (ended) return { kind: 'failed', line: ended };
      // The connection's words (the fix may still be drawing: the doc says when it does).
      if (run.error) return { kind: 'failed', line: run.error };
      // Sent and not yet drawing. A gated one whose Approve closed (declined, or approved and not drawing yet) shows the
      // chips: nothing of it is in flight that a fresh tap could double.
      if (!run.gated) return { kind: 'fixing' };
    }
  }
  const blocker = panelFixBlocker(page, panel);
  return blocker ? { kind: 'unavailable', line: blocker } : { kind: 'ready' };
}

/**
 * The run after `studio.act` resolved (null: the click never reached the server). A refusal the server reported (the
 * balance check, a missing key, a page it can't fix: the closing `done`'s `refused`) or any error that a retry would not
 * change ends it for sure; a connection's error keeps its words but lets the doc say whether the fix is drawing.
 */
export function settlePanelFixRun(run: PanelFixRun, outcome: StudioActOutcome | null): PanelFixRun | null {
  if (!outcome) return run; // A controller that resolves void (tests, the QA harness): the doc tells the rest.
  if (outcome.skipped) return null;
  if (outcome.gated) return { ...run, gated: true };
  if (!outcome.ok && !outcome.aborted) {
    return { ...run, error: outcome.error?.trim() || 'That fix didn’t start. Nothing was drawn.', ...(outcome.refused || !outcome.retryable ? { over: true } : {}) };
  }
  return run;
}

// ── The fix in hand, per comic, page and panel (while the studio stays open) ────────────────────────────────────────

const runs = new Map<string, PanelFixRun>();
/** Who shows a run (the Fix tab's chips and the Panel sheet's Redraw both speak for the same one, VIS-1). */
const listeners = new Set<(key: string) => void>();

export const panelFixKey = (docId: string, pageId: string, panelId: string): string => `${docId}/${pageId}/${panelId}`;

export const panelFixRunOf = (key: string): PanelFixRun | null => runs.get(key) ?? null;

export const rememberPanelFixRun = (key: string, run: PanelFixRun | null): void => {
  if ((runs.get(key) ?? null) === run) return;
  if (run) runs.set(key, run);
  else runs.delete(key);
  for (const listener of [...listeners]) listener(key);
};

/** Hear every change to a remembered run (the key that changed). Returns the unsubscribe. */
export const subscribePanelFixRuns = (listener: (key: string) => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Tests and the QA harness only. */
export const __resetPanelFixRuns = (): void => runs.clear();
