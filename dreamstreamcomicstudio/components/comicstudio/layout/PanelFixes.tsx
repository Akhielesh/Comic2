// Quick fixes for one drawn panel (docs/features/pro-edit.md § Fix one panel): hands, match the sheet, closer,
// brighter, an expression, say what's wrong. One tap is the person's direct ask, so it starts at once (fix_panel with
// the quote its line shows; the server's balance check and a stale price still stop it at Approve) and redraws only
// that panel in the same hand: a new version of the page, the lettering untouched. Then "Panel 2 fixed" with Undo (the
// earlier take back, free) and History.
//
// One reusable, self-contained component (props: studio, pageId, panelId, byok, prices) in a lazy chunk: the page
// editor shows it under its panel line, and VIS-1's Panel sheet (the board's "Change a panel") as its Fix tab. Prices in ink only (no colour on or beside a price or a control that spends); people on
// DreamStream's allowance read a share of their usage, never dollars. No timers, no requests of its own: the studio's
// doc says how the fix went (panelFixModel).

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { FIELD, MUTED, OVERLINE } from '../../chat/studioDesign';
import { estimateDocJobs } from '../../../shared/comic/plan';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { QUICK_FIX_DETAIL_MAX, panelFixJobs, quickFixInstruction, quickFixesFor, type QuickFix, type QuickFixId } from '../../../shared/comic/panelFix';
import type { StudioController } from '../types';
import { actOutcomeOf } from '../actOutcome';
import { useCostFormat } from '../board/costFormat';
import { VersionsButton } from '../board/ImageFrame';
import { GhostButton, useClickGuard } from '../board/ui';
import { useVoice } from '../voice/useVoice';
import {
  advancePanelFixRun,
  fixTargetOf,
  offersChips,
  panelFixKey,
  panelFixRunOf,
  panelFixView,
  rememberPanelFixRun,
  settlePanelFixRun,
  subscribePanelFixRuns,
  type PanelFixRun
} from './panelFixModel';

export interface PanelFixesProps {
  studio: StudioController;
  pageId: string;
  panelId: string;
  /** The person's own key (prices in dollars, BYOK rates). */
  byok: boolean;
  /** The person's PriceBook (useStudioPrices): the chips' price is the one the server's gate names. */
  prices?: PriceBook;
  /** Focus the first chip when it opens (a sheet or popover; the editor leaves focus where it is). */
  autoFocus?: boolean;
  className?: string;
}

/** The words around the chips, plain or kid (the person's voice profile; never "child", an age or a name). */
const copyFor = (kid: boolean, n: number) => ({
  heading: kid ? `Fix panel ${n}` : `Quick fixes · panel ${n}`,
  hint: kid ? `Only panel ${n} changes. The words stay.` : `Draws only panel ${n} again, in the same hand. The lettering stays.`,
  each: (price: string) => `Each fix: ${price}.`,
  fixing: (price: string) => `Fixing panel ${n} · ${price}`,
  gated: 'Waiting for your Approve in the chat.',
  landed: (price: string) => `Panel ${n} fixed · ${price}`,
  undone: kid ? 'Back to how it was.' : 'Back to the earlier take.',
  send: 'Fix it',
  cancel: 'Cancel'
});

export const PanelFixes: React.FC<PanelFixesProps> = ({ studio, pageId, panelId, byok, prices, autoFocus, className }) => {
  const doc = studio.doc;
  const cost = useCostFormat(studio.caps);
  const { profile } = useVoice(studio);
  const kid = profile.words === 'kid';
  const { busyKey, fire } = useClickGuard(2500);
  const priceId = useId();
  const fieldId = useId();
  const headingId = useId();
  const chipsRef = useRef<HTMLDivElement>(null);

  // The fix in hand: remembered per comic, page and panel (closing the sheet keeps Undo).
  const key = doc ? panelFixKey(doc.id, pageId, panelId) : '';
  const [run, setRunState] = useState<PanelFixRun | null>(() => (key ? panelFixRunOf(key) : null));
  const runRef = useRef(run);
  const setRun = useCallback(
    (next: PanelFixRun | null) => {
      runRef.current = next;
      if (key) rememberPanelFixRun(key, next);
      setRunState(next);
    },
    [key]
  );
  useEffect(() => {
    const remembered = key ? panelFixRunOf(key) : null;
    runRef.current = remembered;
    setRunState(remembered);
    // The same panel's run started elsewhere (the Panel sheet's Redraw, VIS-1) shows here too.
    return subscribePanelFixRuns((changed) => {
      if (changed !== key) return;
      const now = panelFixRunOf(key);
      if (now === runRef.current) return;
      runRef.current = now;
      setRunState(now);
    });
  }, [key]);
  // The doc says how it went: landed, seen drawing, or done with (an Approve declined).
  useEffect(() => {
    if (!doc) return;
    const next = advancePanelFixRun(doc, pageId, panelId, runRef.current);
    if (next !== runRef.current) setRun(next);
  }, [doc, pageId, panelId, setRun]);

  const [asking, setAsking] = useState<QuickFix | null>(null);
  const [detail, setDetail] = useState('');
  const [undoError, setUndoError] = useState<string | null>(null);

  const target = doc ? fixTargetOf(doc, pageId, panelId) : null;
  const panel0 = target?.panel;
  const fixes = useMemo(() => (doc && panel0 ? quickFixesFor(doc, panel0, profile.words) : []), [doc, panel0, profile.words]);
  // One panel job on this comic's model (the server prices fix_panel from the same list: shared panelFixJobs).
  const usd = useMemo(() => (doc ? estimateDocJobs(doc, panelFixJobs(), { byok, ...(prices ? { prices } : {}) }).usd : 0), [doc, byok, prices]);

  useEffect(() => {
    if (autoFocus) chipsRef.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus({ preventScroll: true });
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!doc || !target) return null;
  const { page, panel } = target;
  const copy = copyFor(kid, panel.n);
  const view = panelFixView(doc, pageId, panelId, run);
  const price = cost.quote(usd);
  const chips = offersChips(view);

  const nameOf = (castId?: string) => (castId ? doc.cast.find((c) => c.id === castId)?.name : undefined);

  const start = (fix: QuickFix, typed?: string) => {
    const from = page.render.asset?.path;
    const instruction = quickFixInstruction(fix.id, { name: nameOf(fix.castId), detail: typed });
    if (!from || !instruction || !chips) return;
    const sent: PanelFixRun = { fixId: fix.id, from, usd, errorBefore: page.render.error, updatedBefore: page.render.updatedAt };
    setRun(sent);
    setAsking(null);
    setDetail('');
    setUndoError(null);
    fire(fix.id, async () => {
      let outcome: ReturnType<typeof actOutcomeOf> = null;
      try {
        // The tap is the confirmation; the quote rides with it (a fresher price past it opens Approve instead).
        outcome = actOutcomeOf(await studio.act({ type: 'fix_panel', pageId, panelId, mode: fix.mode, instruction, quotedUsd: usd }));
      } catch {
        outcome = { ok: false, aborted: false, retryable: true, gated: false };
      }
      const now = runRef.current;
      if (now && now.from === sent.from && now.fixId === sent.fixId && !now.landed) setRun(settlePanelFixRun(now, outcome));
    });
  };

  const undo = () => {
    const now = runRef.current;
    if (!now?.landed || now.undone) return;
    setRun({ ...now, undone: true });
    setUndoError(null);
    fire('undo', async () => {
      let outcome: ReturnType<typeof actOutcomeOf> = null;
      try {
        outcome = actOutcomeOf(await studio.act({ type: 'restore_render', target: { kind: 'page', id: pageId }, path: now.from }));
      } catch {
        outcome = { ok: false, aborted: false, retryable: true, gated: false };
      }
      if (outcome && !outcome.ok && !outcome.aborted) {
        setUndoError(outcome.error?.trim() || 'Undo didn’t go through. Every version is still in History.');
        const later = runRef.current;
        if (later?.landed === now.landed) setRun({ ...later, undone: false });
      }
    });
  };

  const tap = (fix: QuickFix) => {
    if (fix.ask) {
      setAsking((open) => (open?.id === fix.id ? null : fix));
      setDetail('');
      return;
    }
    start(fix);
  };

  const askInstruction = asking ? quickFixInstruction(asking.id, { name: nameOf(asking.castId), detail }) : null;
  const pendingId: QuickFixId | 'direct' | null = (view.kind === 'fixing' || view.kind === 'gated') && run ? run.fixId : null;
  const statusLine =
    view.kind === 'unavailable'
      ? view.line
      : view.kind === 'fixing'
        ? copy.fixing(cost.quote(run?.usd ?? usd))
        : view.kind === 'gated'
          ? copy.gated
          : view.kind === 'failed'
            ? view.line
            : view.kind === 'landed'
              ? copy.landed(cost.quote(run?.usd ?? usd))
              : view.kind === 'undone'
                ? copy.undone
                : '';

  return (
    // Under reduced motion no button here eases (its focus ring or the sheet's reveal would otherwise transition when
    // the first chip takes focus as the sheet opens).
    <section aria-labelledby={headingId} data-testid="panel-fixes" data-view={view.kind} className={cn('min-w-0 motion-reduce:[&_button]:transition-none', className)}>
      <h3 id={headingId} className={cn('m-0', OVERLINE)}>
        {copy.heading}
      </h3>
      {chips && (
        <p id={priceId} className={cn('m-0 mt-1 text-[12px] leading-snug', MUTED)} data-testid="panel-fix-price">
          {copy.hint} <span className="tabular-nums">{copy.each(price)}</span>
        </p>
      )}
      {(chips || pendingId) && (
        <div ref={chipsRef} role="group" aria-label={`Fixes for panel ${panel.n}`} className="mt-2 flex min-w-0 flex-wrap gap-1.5">
          {fixes.map((fix) => (
            <GhostButton
              key={fix.id}
              size="sm"
              className="max-w-full min-w-0 coarse:min-h-11"
              data-fix={fix.id}
              aria-describedby={chips ? priceId : undefined}
              aria-expanded={fix.ask ? asking?.id === fix.id : undefined}
              aria-controls={fix.ask && asking?.id === fix.id ? fieldId : undefined}
              busy={pendingId === fix.id}
              keepFocusWhileBusy
              disabled={!chips && pendingId !== fix.id}
              onClick={() => tap(fix)}
            >
              <span className="truncate">{fix.label}</span>
            </GhostButton>
          ))}
        </div>
      )}
      {asking?.ask && chips && (
        <form
          className="mt-2 flex min-w-0 flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (askInstruction) start(asking, detail);
          }}
        >
          <label htmlFor={fieldId} className="text-[12px] font-medium text-[var(--ds-ink)]">
            {asking.ask.label}
          </label>
          <input
            id={fieldId}
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            value={detail}
            maxLength={QUICK_FIX_DETAIL_MAX}
            placeholder={asking.ask.placeholder}
            onChange={(e) => setDetail(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                // Close the field first; the sheet stays open.
                e.preventDefault();
                e.stopPropagation();
                setAsking(null);
              }
            }}
            className={cn('h-9 w-full min-w-0 px-3 text-[13px] coarse:h-11 coarse:text-[16px]', FIELD)}
          />
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <GhostButton type="submit" size="sm" disabled={!askInstruction} aria-describedby={priceId} className="min-w-0 coarse:min-h-11">
              <span className="shrink-0">{copy.send}</span>{' '}
              <span className={cn('min-w-0 truncate font-normal tabular-nums', MUTED)}>· {price}</span>
            </GhostButton>
            <GhostButton size="sm" className="coarse:min-h-11" onClick={() => setAsking(null)}>
              {copy.cancel}
            </GhostButton>
          </div>
        </form>
      )}
      <p role="status" aria-live="polite" data-testid="panel-fix-status" className={cn('m-0 mt-2 text-[12px] leading-snug empty:hidden', view.kind === 'unavailable' ? MUTED : 'text-[var(--ds-ink)]', '[overflow-wrap:anywhere]')}>
        {statusLine}
      </p>
      {view.kind === 'landed' && run?.landed && (
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5">
          <GhostButton
            size="sm"
            className="coarse:min-h-11"
            busy={busyKey === 'undo' && !!run.undone}
            keepFocusWhileBusy
            disabled={!!run.undone && busyKey !== 'undo'}
            aria-label={`Undo: put the earlier take of panel ${panel.n} back (free)`}
            onClick={undo}
            data-testid="panel-fix-undo"
          >
            <Undo2 className="h-3.5 w-3.5 shrink-0" aria-hidden /> Undo
          </GhostButton>
          <VersionsButton studio={studio} target={{ kind: 'page', id: page.id }} label={`Page ${page.n}`} always className="coarse:min-h-11" />
        </div>
      )}
      {undoError && (
        <p role="alert" className="m-0 mt-1.5 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
          {undoError}
        </p>
      )}
    </section>
  );
};

export default PanelFixes;
