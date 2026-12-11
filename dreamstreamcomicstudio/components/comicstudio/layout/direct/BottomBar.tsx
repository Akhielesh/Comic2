// The Panel sheet's bottom bar (VIS-1; docs/features/direct.md): Undo of the last pick made here (free, the studio's
// own undo stack), the panel's state in words (directModel), and on a drawn page whose panel changed "Redraw panel N ·
// price": one fix_panel redraw of only that panel, carrying the change instruction compiled from its stale reasons
// and the picks it names. The tap is the person's direct ask: it starts at once with the quote shown (the server's
// balance check and a fresher price still stop it at Approve). Then the run reads as the quick fixes read it
// (panelFixModel, the same remembered run: the Fix tab shows it too) — redrawing, waiting for Approve, its failure's
// words, or "Panel N redrawn" with the earlier take back (free) and History.
//
// Prices in ink only (no colour on or beside a price or a control that spends); governed people read a share of their
// usage, never dollars (useCostFormat). No timers and no requests of its own: the doc says how it went.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, RotateCcw, Undo2 } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import type { ComicDoc, Page, Panel } from '../../../../shared/comic/doc';
import type { PriceBook } from '../../../../shared/comic/modelLock';
import { estimateDocJobs } from '../../../../shared/comic/plan';
import { panelFixJobs } from '../../../../shared/comic/panelFix';
import { compileChangeInstruction, redrawPicks } from '../../../../shared/comic/direct/instruction';
import { MUTED } from '../../../chat/studioDesign';
import type { StudioController } from '../../types';
import { actOutcomeOf } from '../../actOutcome';
import { normalizeUndoLabel } from '../../useUndo';
import { useCostFormat } from '../../board/costFormat';
import { VersionsButton } from '../../board/ImageFrame';
import { GhostButton, useClickGuard } from '../../board/ui';
import { advancePanelFixRun, panelFixKey, panelFixRunOf, panelFixView, rememberPanelFixRun, settlePanelFixRun, subscribePanelFixRuns, type PanelFixRun } from '../panelFixModel';
import { directBarOf } from './directModel';

export interface BottomBarProps {
  studio: StudioController;
  doc: ComicDoc;
  page: Page;
  panel: Panel;
  kid: boolean;
  byok: boolean;
  prices?: PriceBook;
  /** The label of the last pick made in this sheet: Undo shows while it is the studio's top undo entry. */
  lastLabel: string | null;
  onOpenPage?: () => void;
}

/** This panel's remembered run (shared with the Fix tab's quick fixes), kept current with the doc. */
function usePanelRun(doc: ComicDoc, pageId: string, panelId: string) {
  const key = panelFixKey(doc.id, pageId, panelId);
  const [run, setRunState] = useState<PanelFixRun | null>(() => panelFixRunOf(key));
  const runRef = useRef(run);
  const setRun = useCallback(
    (next: PanelFixRun | null) => {
      runRef.current = next;
      rememberPanelFixRun(key, next);
      setRunState(next);
    },
    [key]
  );
  useEffect(() => {
    const now = panelFixRunOf(key);
    runRef.current = now;
    setRunState(now);
    return subscribePanelFixRuns((changed) => {
      if (changed !== key) return;
      const next = panelFixRunOf(key);
      if (next === runRef.current) return;
      runRef.current = next;
      setRunState(next);
    });
  }, [key]);
  useEffect(() => {
    const next = advancePanelFixRun(doc, pageId, panelId, runRef.current);
    if (next !== runRef.current) setRun(next);
  }, [doc, pageId, panelId, setRun]);
  return { run, runRef, setRun };
}

export const BottomBar: React.FC<BottomBarProps> = ({ studio, doc, page, panel, kid, byok, prices, lastLabel, onOpenPage }) => {
  const cost = useCostFormat(studio.caps);
  const { busyKey, fire } = useClickGuard(2500);
  const { run, runRef, setRun } = usePanelRun(doc, page.id, panel.id);
  const [undoError, setUndoError] = useState<string | null>(null);
  const bar = directBarOf(doc, page, panel, { kid });
  // One panel job on this comic's model (the server prices fix_panel from the same list: shared panelFixJobs). A redraw
  // that carries the person's picks is a directed one: its longer page check is in its quote (owner decision 15), as in
  // the server's re-quote of the same action.
  const directed = bar.kind === 'changed' && redrawPicks(doc, page, panel, bar.reasons).length > 0;
  const usd = useMemo(() => estimateDocJobs(doc, panelFixJobs(), { byok, ...(prices ? { prices } : {}), ...(directed ? { directedCheck: true } : {}) }).usd, [doc, byok, prices, directed]);
  const price = cost.quote(usd);
  // Only a redraw sent from here speaks in this bar (a quick fix's chips speak in the Fix tab).
  const ours = run && run.fixId === 'direct' ? run : null;
  const view = ours ? panelFixView(doc, page.id, panel.id, ours) : null;
  const pending = view?.kind === 'fixing' || view?.kind === 'gated';
  // A pick after our redraw landed: the panel changed again, so the bar speaks for that change and offers Redraw again,
  // with the landed take's Earlier take still beside it.
  const changedAgain = view?.kind === 'landed' && bar.kind === 'changed';
  // A quick fix of this panel still on its way (or at Approve): no second ask for the same panel until it settles.
  const otherView = run && run.fixId !== 'direct' ? panelFixView(doc, page.id, panel.id, run).kind : null;
  const otherPending = otherView === 'fixing' || otherView === 'gated';
  const n = panel.n;

  const redraw = () => {
    const from = page.render.asset?.path;
    if (!from || !bar.canRedraw || pending || otherPending) return;
    const instruction = compileChangeInstruction(doc, page, panel, bar.reasons);
    const picks = redrawPicks(doc, page, panel, bar.reasons);
    const sent: PanelFixRun = { fixId: 'direct', from, usd, errorBefore: page.render.error, updatedBefore: page.render.updatedAt };
    setRun(sent);
    setUndoError(null);
    fire('redraw', async () => {
      let outcome: ReturnType<typeof actOutcomeOf> = null;
      try {
        outcome = actOutcomeOf(
          await studio.act({ type: 'fix_panel', pageId: page.id, panelId: panel.id, mode: 'redraw', instruction, ...(picks.length ? { picks } : {}), quotedUsd: usd })
        );
      } catch {
        outcome = { ok: false, aborted: false, retryable: true, gated: false };
      }
      const now = runRef.current;
      if (now && now.from === sent.from && now.fixId === 'direct' && !now.landed) setRun(settlePanelFixRun(now, outcome));
    });
  };

  const earlierTake = () => {
    const now = runRef.current;
    if (!now?.landed || now.undone) return;
    setRun({ ...now, undone: true });
    setUndoError(null);
    fire('earlier', async () => {
      let outcome: ReturnType<typeof actOutcomeOf> = null;
      try {
        outcome = actOutcomeOf(await studio.act({ type: 'restore_render', target: { kind: 'page', id: page.id }, path: now.from }));
      } catch {
        outcome = { ok: false, aborted: false, retryable: true, gated: false };
      }
      if (outcome && !outcome.ok && !outcome.aborted) {
        setUndoError(outcome.error?.trim() || 'That didn’t go through. Every version is still in History.');
        const later = runRef.current;
        if (later?.landed === now.landed) setRun({ ...later, undone: false });
      }
    });
  };

  const line =
    changedAgain
      ? bar.blocked
        ? `${bar.line}. ${bar.blocked}`
        : bar.line
      : view?.kind === 'fixing'
      ? `Redrawing panel ${n} · ${cost.quote(ours?.usd ?? usd)}`
      : view?.kind === 'gated'
        ? 'Waiting for your Approve in the chat.'
        : view?.kind === 'landed'
          ? `Panel ${n} redrawn · ${cost.quote(ours?.usd ?? usd)}`
          : view?.kind === 'undone'
            ? kid
              ? 'Back to how it was.'
              : 'Back to the earlier take.'
            : view?.kind === 'failed'
              ? view.line
              : bar.blocked
                ? `${bar.line}. ${bar.blocked}`
                : bar.line;

  // The studio's undo stack names an entry by its normalized label (useUndo normalizeUndoLabel): compare the same way.
  const showUndo = !!lastLabel && studio.canUndo && studio.undoLabel === normalizeUndoLabel(lastLabel);

  return (
    <div data-testid="direct-bar" data-state={changedAgain ? bar.kind : view?.kind ?? bar.kind} className="flex min-w-0 flex-col gap-2">
      <p
        role="status"
        aria-live="polite"
        data-testid="direct-bar-line"
        className={cn('m-0 min-w-0 text-[12px] leading-snug [overflow-wrap:anywhere]', bar.kind === 'changed' || bar.kind === 'page' || view ? 'text-[var(--ds-ink)]' : MUTED)}
      >
        {line}
      </p>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {showUndo && (
          <GhostButton size="sm" onClick={() => studio.undo()} aria-label={`Undo: ${lastLabel} (free)`} data-testid="direct-undo" className="min-w-0 max-w-full">
            <Undo2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="shrink-0">Undo</span>{' '}
            <span className={cn('min-w-0 truncate font-normal', MUTED)}>· {lastLabel}</span>
          </GhostButton>
        )}
        <span className="min-w-0 flex-1" />
        {view?.kind === 'landed' && ours?.landed && (
          <>
            <GhostButton
              size="sm"
              busy={busyKey === 'earlier' && !!ours.undone}
              keepFocusWhileBusy
              disabled={!!ours.undone && busyKey !== 'earlier'}
              onClick={earlierTake}
              aria-label={`Put the earlier take of panel ${n} back (free)`}
              data-testid="direct-earlier"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden /> Earlier take <span className={cn('font-normal', MUTED)}>· free</span>
            </GhostButton>
            <VersionsButton studio={studio} target={{ kind: 'page', id: page.id }} label={`Page ${page.n}`} always />
          </>
        )}
        {bar.kind === 'changed' && !bar.canRedraw && onOpenPage && (
          <GhostButton size="sm" onClick={onOpenPage} data-testid="direct-open-page">
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden /> Open the page
          </GhostButton>
        )}
        {((bar.kind === 'changed' && bar.canRedraw) || pending) && (
          <GhostButton
            size="sm"
            busy={pending}
            keepFocusWhileBusy
            disabled={pending || otherPending}
            onClick={redraw}
            data-testid="direct-redraw"
            className="min-w-0"
          >
            <span className="shrink-0">{kid ? 'Draw it again' : `Redraw panel ${n}`}</span> <span className={cn('min-w-0 truncate font-normal tabular-nums', MUTED)}>· {price}</span>
          </GhostButton>
        )}
      </div>
      {undoError && (
        <p role="alert" className="m-0 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
          {undoError}
        </p>
      )}
    </div>
  );
};

export default BottomBar;
