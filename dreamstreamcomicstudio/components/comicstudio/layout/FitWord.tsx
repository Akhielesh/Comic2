// The honest fit words on a drawn page in Layout mode (LAY-3; docs/features/page-compositions.md § Shape it by hand):
// the chosen panel "Fits the drawing" or "Needs a redraw to fit", "May look soft" once its crop is enlarged past
// EDITOR_LIMITS.upscaleSoft (all $0, from the shared cropReach), and the two redraws a reshaped page can ask for:
//
//   • "Redraw panel 2 to fit" — fix_panel 'extend': only that panel is drawn again, grown to its new frame's shape, in
//     the same hand; the lettering stays;
//   • "Redraw page 3 to fit" — the whole page drawn again into its frames (render_pages followFrames), offered only where
//     this page draws into its frames (cellsMode for the page: cells pages on for this person and this book, and the
//     page has a layout; a page without one redraws from its sentence, so the ask would not follow the frames).
//
// Each is the person's direct ask: it starts at once with the quote its button shows (the server's balance check and a
// fresher price still stop it at Approve). Prices in ink only, never a colour on or beside them; people on DreamStream's
// allowance read a share of their usage, never dollars (useCostFormat). No timers and no requests of its own.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import type { Box, Page } from '../../../shared/comic/doc';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { estimateDocJobs } from '../../../shared/comic/plan';
import { panelFixJobs, PANEL_FIX_SAYS } from '../../../shared/comic/panelFix';
import { extendBox } from '../../../shared/comic/panelize/reach';
import { canServeToOwner } from '../../../shared/comic/safety';
import { MUTED } from '../../chat/studioDesign';
import { actOutcomeOf } from '../actOutcome';
import { isBusy, pageDrawUsd } from '../board/boardModel';
import { useCostFormat } from '../board/costFormat';
import { GhostButton, useClickGuard } from '../board/ui';
import type { StudioActOutcome, StudioController } from '../types';
import { fitViewOf, layoutWords, redrawAsksFor, redrawPageLabel, redrawPanelLabel } from './layoutModeModel';

export interface FitWordProps {
  studio: StudioController;
  /** The page as stored (the redraws act on it). */
  page: Page;
  /** The chosen panel, or null (then the page's own word: how many panels need a redraw). */
  panelId: string | null;
  /** The chosen panel's frame as a gesture leaves it, live (the word follows it; the redraws wait for the release). */
  previewBox?: Box;
  kids: boolean;
  /** This page draws into its frames (cellsMode for the page): "Redraw page N to fit" is offered. */
  cellsPage: boolean;
  byok: boolean;
  prices?: PriceBook;
  className?: string;
}

type Sent = { kind: 'panel' | 'page'; key: string; usd: number; outcome?: StudioActOutcome | null };

/** Why the page can't be redrawn now, or null. */
const pageBlocker = (page: Page): string | null => (isBusy(page.render) ? `Page ${page.n} is being drawn. Redraw it when it's done.` : null);

/** Why one panel can't be redrawn to fit now (the server's own words: fixPanelProblem, extendBox), or null. */
const panelBlocker = (doc: NonNullable<StudioController['doc']>, page: Page, panelId: string): string | null => {
  const busy = pageBlocker(page);
  if (busy) return busy;
  const asset = page.render.asset;
  if (page.render.status !== 'ready' || !asset?.path) return PANEL_FIX_SAYS.notDrawn(page.n);
  if (!canServeToOwner(asset)) return PANEL_FIX_SAYS.notServable(page.n);
  const r = extendBox(doc, page, panelId);
  return r.ok === false ? r.reason : null;
};

export const FitWord: React.FC<FitWordProps> = ({ studio, page, panelId, previewBox, kids, cellsPage, byok, prices, className }) => {
  const doc = studio.doc;
  const cost = useCostFormat(studio.caps);
  const { busyKey, fire } = useClickGuard(2500);
  const [sent, setSent] = useState<Sent | null>(null);
  const words = layoutWords(kids);

  // One panel job on this comic's model (the server prices fix_panel from the same list) and the page's draw.
  const panelUsd = useMemo(() => (doc ? estimateDocJobs(doc, panelFixJobs(), { byok, ...(prices ? { prices } : {}) }).usd : 0), [doc, byok, prices]);
  const pageUsd = useMemo(() => (doc && cellsPage ? pageDrawUsd(doc, page.id, byok, prices) : 0), [doc, cellsPage, page.id, byok, prices]);

  if (!doc) return null;
  const panel = panelId ? page.panels.find((p) => p.id === panelId) : undefined;
  // The live word follows the gesture; the stored frame decides the redraws.
  const live = panel ? fitViewOf(doc, page, panel.id, kids, previewBox) : null;
  const stored = panel ? (previewBox ? fitViewOf(doc, page, panel.id, kids) : live) : null;
  // Without a pick: the panels on this page that no longer fit their drawing.
  const unfit = panel ? [] : page.panels.filter((p) => fitViewOf(doc, page, p.id, kids)?.fits === false);
  if (!live && !unfit.length) return null;

  const asks = redrawAsksFor({ drawn: true, cellsPage, fits: panel ? (stored?.fits ?? null) : unfit.length ? false : null });
  const gesturing = !!previewBox;
  const blocker = pageBlocker(page);
  const askPanel = asks.panel && !!panel;
  const panelBlocked = panel && askPanel ? panelBlocker(doc, page, panel.id) : null;
  const panelKey = panel ? `panel:${page.id}:${panel.id}` : '';
  const pageKey = `page:${page.id}`;

  const run = (kind: Sent['kind'], key: string, usd: number, action: Parameters<StudioController['act']>[0]) => {
    setSent({ kind, key, usd });
    fire(key, async () => {
      let outcome: StudioActOutcome | null = null;
      try {
        // The tap is the confirmation; the quote rides with it (a fresher price or the balance check opens Approve).
        outcome = actOutcomeOf(await studio.act(action));
      } catch {
        outcome = { ok: false, aborted: false, retryable: true, gated: false };
      }
      setSent((now) => (now && now.key === key ? { ...now, outcome } : now));
    });
  };

  const panelPrice = cost.quote(panelUsd);
  const pagePrice = cost.quote(pageUsd);
  const status = (() => {
    if (!sent) return '';
    const o = sent.outcome;
    const price = cost.quote(sent.usd);
    if (o === undefined) return kids ? `Drawing it again · ${price}` : `Asked · ${price}`;
    if (o?.gated) return 'Waiting for your Approve in the chat.';
    if (o && !o.ok && !o.aborted) return o.error?.trim() || 'That didn’t go through. Nothing was charged; you can try again.';
    if (isBusy(page.render)) return sent.kind === 'panel' && panel ? `Redrawing panel ${panel.n} to fit · ${price}` : `Redrawing page ${page.n} to fit · ${price}`;
    return '';
  })();

  return (
    <div className={cn('min-w-0', className)} data-testid="layout-fit">
      {live && panel ? (
        <p className="m-0 text-[13px] leading-snug text-[var(--ds-ink)]" data-testid="layout-fit-word" data-fits={live.fits || undefined} data-soft={live.soft || undefined}>
          <span className="font-medium">{kids ? `Picture ${panel.n}` : `Panel ${panel.n}`}</span>
          <span className={MUTED}> · </span>
          {live.word}
          {live.soft && (
            <>
              <span className={MUTED}> · </span>
              <span data-testid="layout-fit-soft">{words.soft}</span>
            </>
          )}
        </p>
      ) : (
        <p className="m-0 text-[13px] leading-snug text-[var(--ds-ink)]" data-testid="layout-fit-word">
          {unfit.length === 1
            ? kids
              ? `Picture ${unfit[0].n} needs drawing again to fit.`
              : `Panel ${unfit[0].n} needs a redraw to fit.`
            : kids
              ? `${unfit.length} pictures need drawing again to fit.`
              : `${unfit.length} panels need a redraw to fit.`}
        </p>
      )}

      {!gesturing && (askPanel || asks.page) && (
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label={kids ? 'Draw it again' : 'Redraw to fit'}>
          {askPanel && panel && (
            <GhostButton
              size="sm"
              className="min-w-0 max-w-full coarse:min-h-11"
              data-testid="layout-redraw-panel"
              busy={busyKey === panelKey}
              keepFocusWhileBusy
              disabled={!!panelBlocked}
              title={panelBlocked ?? undefined}
              onClick={() => run('panel', panelKey, panelUsd, { type: 'fix_panel', pageId: page.id, panelId: panel.id, mode: 'extend', quotedUsd: panelUsd })}
            >
              <span className="shrink-0">{redrawPanelLabel(panel.n, kids)}</span>{' '}
              <span className={cn('min-w-0 truncate font-normal tabular-nums', MUTED)}>· {panelPrice}</span>
            </GhostButton>
          )}
          {asks.page && (
            <GhostButton
              size="sm"
              className="min-w-0 max-w-full coarse:min-h-11"
              data-testid="layout-redraw-page"
              busy={busyKey === pageKey}
              keepFocusWhileBusy
              disabled={!!blocker}
              title={blocker ?? undefined}
              onClick={() => run('page', pageKey, pageUsd, { type: 'render_pages', pageIds: [page.id], force: true, followFrames: true, quotedUsd: pageUsd })}
            >
              <span className="shrink-0">{redrawPageLabel(page.n, kids)}</span>{' '}
              <span className={cn('min-w-0 truncate font-normal tabular-nums', MUTED)}>· {pagePrice}</span>
            </GhostButton>
          )}
        </div>
      )}
      {!gesturing && askPanel && panelBlocked && (
        <p className={cn('m-0 mt-1 text-[12px] leading-snug', MUTED)} data-testid="layout-redraw-blocked">
          {panelBlocked}
        </p>
      )}
      <p role="status" aria-live="polite" className={cn('m-0 text-[12px] leading-snug empty:hidden', status && 'mt-1', MUTED)} data-testid="layout-redraw-status">
        {status}
      </p>
    </div>
  );
};

export default FitWord;
