// The page's notice after a drawing into cells (LAY-2; docs/features/page-compositions.md § Drawn to the layout).
//
//   • Loose: "Panel 2 is cropped tight." · Reframe — opens the page in the editor on that panel (free).
//   • Off: "Page 3 didn't follow its layout. It's shown as drawn, and nothing more was spent." · Keep it as drawn (free:
//     the guide's cuts cleared, with Undo) · Redraw to the layout · price (the person's direct ask: it starts on the tap,
//     states its cost, and the balance check and a stale price still stop it at Approve).
//
// Ink only: no hue on the words, the price or the Redraw button. People on DreamStream's allowance read a share of their
// usage (cost.quote), never dollars. A phone gets a full-width card with 44 px buttons; wider screens one quiet row. It is
// a status (role="status"), every button is reachable by keyboard, and it runs no timer and makes no request of its own.

import React, { useId, useState } from 'react';
import { Crop, RotateCcw } from 'lucide-react';
import { youngCreatorOf } from '../../../shared/comic/capabilities';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { cn } from '../../../lib/utils';
import { MUTED, RADIUS_CONTROL } from '../../chat/studioDesign';
import { actOutcomeOf, mayBeDrawing, unsureWhy, whyNotDrawn } from '../actOutcome';
import { pageDrawUsd } from '../board/boardModel';
import { useCostFormat } from '../board/costFormat';
import { GhostButton, useClickGuard } from '../board/ui';
import type { StudioController } from '../types';
import { cellsNoticeView, keepAsDrawnOps } from '../board/cellsModel';

export interface CellsNoticeProps {
  studio: StudioController;
  pageId: string;
  /** The person's own key (prices in dollars, BYOK rates). */
  byok: boolean;
  prices?: PriceBook;
  /** A phone's compact card: a full-width block with 44 px buttons. */
  compact?: boolean;
  className?: string;
}

export const CellsNotice: React.FC<CellsNoticeProps> = ({ studio, pageId, byok, prices, compact = false, className }) => {
  const doc = studio.doc;
  const page = doc?.pages.find((p) => p.id === pageId);
  const cost = useCostFormat(studio.caps);
  const { busyKey, fire } = useClickGuard(2500);
  // What the last tap came to when it didn't go through (a refusal, a gate, a lost save). Kept as drawn, the notice goes
  // and the studio's Undo brings it back.
  const [note, setNote] = useState<string | null>(null);
  const priceId = useId();
  const view = cellsNoticeView(page, studio.caps);
  if (!doc || !page || !view) return null;

  const size = compact ? 'sm' : 'xs';
  const box = cn(
    'flex min-w-0 gap-x-2 gap-y-1.5 text-[12px] leading-snug text-[var(--ds-ink)]',
    compact ? cn('w-full flex-col items-stretch border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] p-2.5', RADIUS_CONTROL) : 'w-full flex-wrap items-center',
    className
  );

  if (view.kind === 'loose') {
    const reframe = () => {
      studio.setSelection({ pageId: page.id, lineIds: [], panelN: view.panelN, panelIds: [view.panelId], surface: 'page_editor' });
      studio.openPage(page.id);
    };
    return (
      <div role="status" aria-live="polite" className={box} data-testid="cells-notice" data-kind="loose">
        <span className="min-w-0 [overflow-wrap:anywhere]">{view.text}</span>
        <GhostButton size={size} onClick={reframe} aria-label={`Reframe panel ${view.panelN} on page ${page.n}`} className={compact ? 'w-full' : undefined}>
          <Crop className="h-3 w-3 shrink-0" aria-hidden /> {view.action}
        </GhostButton>
      </div>
    );
  }

  const usd = pageDrawUsd(doc, page.id, byok, prices);
  const keep = () =>
    fire('keep', async () => {
      const ops = keepAsDrawnOps(page);
      if (!ops.length) return;
      let saved = true;
      await studio.patch(ops, { label: `Undo keep page ${page.n} as drawn`, onFailed: () => (saved = false) });
      if (!saved) setNote("That didn't save. Try again.");
    });
  const redraw = () =>
    fire('redraw', async () => {
      const out = actOutcomeOf(await studio.act({ type: 'render_pages', pageIds: [page.id], force: true, quotedUsd: usd }));
      if (out?.gated) setNote('Waiting for your Approve in the chat.');
      else if (mayBeDrawing(out)) setNote(`${unsureWhy(out)} Page ${page.n} may still be drawing. It shows here when it lands.`);
      else if (out && !out.ok) setNote([whyNotDrawn(out, youngCreatorOf(studio.caps)), `Page ${page.n} wasn't redrawn.`].filter(Boolean).join(' '));
    });
  return (
    <div role="status" aria-live="polite" className={box} data-testid="cells-notice" data-kind="off">
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {view.text} <span className={MUTED}>{view.detail}</span>
      </span>
      <span className={cn('flex min-w-0 gap-1.5', compact ? 'flex-col items-stretch' : 'flex-wrap items-center')}>
        <GhostButton size={size} busy={busyKey === 'keep'} onClick={keep} aria-label={`${view.keep}: page ${page.n}, free`} className={compact ? 'w-full' : undefined}>
          {view.keep}
        </GhostButton>
        <GhostButton
          size={size}
          busy={busyKey === 'redraw'}
          onClick={redraw}
          // The name starts with the words on the button, price included, so a voice command that reads them reaches it.
          aria-label={`${view.redraw} · ${cost.quote(usd)}: page ${page.n}`}
          aria-describedby={priceId}
          // The words wrap rather than cut: on a narrow card the whole name and its price stay readable.
          className={cn(
            '!h-auto whitespace-normal py-1 text-left leading-snug',
            compact ? 'w-full min-h-8 coarse:min-h-11' : 'max-w-full min-h-7 coarse:min-h-10'
          )}
          data-testid="cells-redraw"
        >
          <RotateCcw className="h-3 w-3 shrink-0" aria-hidden /> <span className="min-w-0 [overflow-wrap:anywhere]">{view.redraw}</span>{' '}
          <span id={priceId} className="font-normal tabular-nums text-[var(--ds-muted)]">
            · {cost.quote(usd)}
          </span>
        </GhostButton>
      </span>
      {note && <span className={cn('w-full text-[11.5px]', MUTED)}>{note}</span>}
    </div>
  );
};

export default CellsNotice;
