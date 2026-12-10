// "Fix a panel" on a drawn page card (docs/features/pro-edit.md § Fix one panel): a layer over the page's art with one
// target per panel whose edges are checked (shared panelEditBounds: the rectangle a fix may change). Tapping one opens
// that panel's quick fixes in the thin host (a popover beside the panel; a bottom sheet on phones). A panel without
// checked edges gets no target, and the layer says so in one line: the page editor's "Mark an area" is the way there.
//
// Lazy (React.lazy in PagesTab): nothing here loads until someone picks "Fix a panel".

import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import type { Page } from '../../../shared/comic/doc';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { panelEditBounds, panelShownBox } from '../../../shared/comic/panelEdit';
import { FOCUS_RING, Z } from '../../chat/studioDesign';
import type { StudioController } from '../types';
import { PanelFixHost } from './PanelFixHost';

export interface PanelPickLayerProps {
  studio: StudioController;
  page: Page;
  byok: boolean;
  prices?: PriceBook;
  /** Leave pick mode (Escape on a target). The owner puts focus back on its "Fix a panel" toggle. */
  onClose: () => void;
  /** Open this panel's fixes at once (the QA scene). */
  initialPanelId?: string;
  /** A compact board card (two columns on a phone): the hint is short, so it leaves the art visible. */
  compact?: boolean;
}

const pct = (v: number) => `${(v * 100).toFixed(3)}%`;

/** The one line over the art: what to do, and which panels can't be fixed on their own yet ("Edit" is the card's button). */
export const pickHint = (missing: number[], total: number, compact = false): string => {
  if (!total) return compact ? 'No panels to fix.' : 'This page has no panels to fix.';
  if (missing.length >= total) {
    return compact ? 'No checked edges yet. Use Edit to mark an area.' : "No panel here has checked edges yet, so one can't be fixed on its own. Open the page and mark an area instead.";
  }
  if (!missing.length) return compact ? 'Tap a panel.' : 'Tap a panel to fix it.';
  const which = missing.length === 1 ? `Panel ${missing[0]}` : `Panels ${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}`;
  if (compact) return `Tap a panel. ${which}: use Edit.`;
  return `Tap a panel to fix it. ${which} can't be fixed on ${missing.length === 1 ? 'its' : 'their'} own yet; open the page to mark an area there.`;
};

const PanelPickLayer: React.FC<PanelPickLayerProps> = ({ studio, page, byok, prices, onClose, initialPanelId, compact = false }) => {
  const targets = page.panels.map((panel) => {
    const bounds = panelEditBounds(page, panel.n);
    // A page shown in its frames: the target sits on the frame (what the card shows), not on the cut of the drawing.
    return { panel, bounds, shown: bounds.ok ? panelShownBox(page, panel.n, bounds.box) : undefined };
  });
  const missing = targets.filter((t) => !t.bounds.ok).map((t) => t.panel.n);
  const [openId, setOpenId] = useState<string | null>(initialPanelId && page.panels.some((p) => p.id === initialPanelId) ? initialPanelId : null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Pick mode starts on the first target (keyboard and switch users land where the choice is).
  useEffect(() => {
    const first = rootRef.current?.querySelector<HTMLButtonElement>('button[data-panel-target]');
    if (initialPanelId) anchorRef.current = rootRef.current?.querySelector<HTMLElement>(`[data-panel-target="${initialPanelId}"]`) ?? null;
    else first?.focus({ preventScroll: true });
    // Only when pick mode opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = () => {
    setOpenId(null);
    anchorRef.current?.focus({ preventScroll: true });
  };

  return (
    // The card under the art opens the editor on a click: nothing in pick mode (the fixes' sheet included, a React
    // child through its portal) reaches it.
    <div
      ref={rootRef}
      data-testid="panel-pick"
      className={cn('absolute inset-0', Z.chrome)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !openId) {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      {targets.map(({ panel, shown }) =>
        shown ? (
          <button
            key={panel.id}
            type="button"
            data-panel-target={panel.id}
            aria-label={`Fix panel ${panel.n}`}
            aria-haspopup="dialog"
            aria-expanded={openId === panel.id}
            onClick={(e) => {
              anchorRef.current = e.currentTarget;
              setOpenId(panel.id);
            }}
            style={{ left: pct(shown.x), top: pct(shown.y), width: pct(shown.w), height: pct(shown.h) }}
            className={cn(
              'absolute rounded-[var(--ds-radius-sm)] border-2 border-dashed border-[var(--ds-ink)] bg-transparent hover:bg-[var(--ds-hover)]',
              openId === panel.id && 'border-solid bg-[var(--ds-hover)]',
              FOCUS_RING
            )}
          >
            <span className="absolute left-1 top-1 rounded-[var(--ds-radius-sm)] bg-[var(--ds-surface-strong)] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--ds-ink)]">
              {panel.n}
            </span>
          </button>
        ) : null
      )}
      <p
        role="status"
        data-testid="panel-pick-hint"
        className={cn(
          // A long hint wraps inside its own box (it grows up from the page's foot) instead of running past it.
          'pointer-events-none absolute m-0 min-w-0 rounded-[var(--ds-radius-sm)] bg-[var(--ds-surface-strong)] text-center leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]',
          compact ? 'inset-x-1 bottom-1 px-1.5 py-0.5 text-[11px]' : 'inset-x-2 bottom-2 px-2 py-1 text-[11.5px]'
        )}
      >
        {pickHint(missing, page.panels.length, compact)}
      </p>
      {openId && (
        <PanelFixHost open onClose={close} anchorRef={anchorRef} studio={studio} pageId={page.id} panelId={openId} byok={byok} prices={prices} />
      )}
    </div>
  );
};

export default PanelPickLayer;
