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
import { panelEditBounds } from '../../../shared/comic/panelEdit';
import { FOCUS_RING, Z } from '../../chat/studioDesign';
import type { StudioController } from '../types';
import { PanelFixHost } from './PanelFixHost';

export interface PanelPickLayerProps {
  studio: StudioController;
  page: Page;
  byok: boolean;
  prices?: PriceBook;
  /** Leave pick mode (Escape on a target). */
  onClose: () => void;
  /** Open this panel's fixes at once (the QA scene). */
  initialPanelId?: string;
}

const pct = (v: number) => `${(v * 100).toFixed(3)}%`;

/** The one line over the art: what to do, and which panels can't be fixed on their own yet. */
export const pickHint = (missing: number[], total: number): string => {
  if (!total) return 'This page has no panels to fix.';
  if (missing.length >= total) return "No panel here has checked edges yet, so one can't be fixed on its own. Open the page and mark an area instead.";
  if (!missing.length) return 'Tap a panel to fix it.';
  const which = missing.length === 1 ? `Panel ${missing[0]}` : `Panels ${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}`;
  return `Tap a panel to fix it. ${which} can't be fixed on ${missing.length === 1 ? 'its' : 'their'} own yet; open the page to mark an area there.`;
};

const PanelPickLayer: React.FC<PanelPickLayerProps> = ({ studio, page, byok, prices, onClose, initialPanelId }) => {
  const targets = page.panels.map((panel) => ({ panel, bounds: panelEditBounds(page, panel.n) }));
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
      {targets.map(({ panel, bounds }) =>
        bounds.ok ? (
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
            style={{ left: pct(bounds.box.x), top: pct(bounds.box.y), width: pct(bounds.box.w), height: pct(bounds.box.h) }}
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
        className="pointer-events-none absolute inset-x-2 bottom-2 m-0 rounded-[var(--ds-radius-sm)] bg-[var(--ds-surface-strong)] px-2 py-1 text-center text-[11.5px] leading-snug text-[var(--ds-ink)]"
      >
        {pickHint(missing, page.panels.length)}
      </p>
      {openId && (
        <PanelFixHost open onClose={close} anchorRef={anchorRef} studio={studio} pageId={page.id} panelId={openId} byok={byok} prices={prices} />
      )}
    </div>
  );
};

export default PanelPickLayer;
