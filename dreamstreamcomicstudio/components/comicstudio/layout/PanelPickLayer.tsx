// "Change a panel" on a drawn page card (docs/features/direct.md, VIS-1): a layer over the page's art with one target
// per panel (where its edges are checked, the checked rectangle, shown on its frame on a page shown in its frames;
// otherwise the best rectangle the page knows, panelBoxesFor). Tapping one opens that panel's Panel sheet beside it (a popover; a bottom sheet on phones, a side
// sheet on touch tablets): camera, mood and people as pictures, and the quick fixes as its Fix tab. A panel whose edges
// are not checked can still be directed (every pick is free); its sheet says why it can't be redrawn on its own and
// offers "Open the page" to mark an area there.
//
// Lazy (React.lazy in PagesTab): nothing here loads until someone picks "Change a panel".

import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import type { Page } from '../../../shared/comic/doc';
import type { DirectTab } from '../../../shared/comic/direct/profile';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { panelEditBounds, panelShownBox } from '../../../shared/comic/panelEdit';
import { panelBoxesFor } from '../../../shared/comic/pageGeometry';
import { FOCUS_RING, Z } from '../../chat/studioDesign';
import type { StudioController } from '../types';
import { PanelSheet } from './direct/PanelSheet';

export interface PanelPickLayerProps {
  studio: StudioController;
  page: Page;
  /** Kept for the board's call (the sheet reads the person's key and prices itself). */
  byok?: boolean;
  prices?: PriceBook;
  /** Leave pick mode (Escape on a target). The owner puts focus back on its "Change a panel" toggle. */
  onClose: () => void;
  /** Open this panel's sheet at once (the QA scenes), on this tab. */
  initialPanelId?: string;
  initialTab?: DirectTab;
  /** A compact board card (two columns on a phone): the hint is short, so it leaves the art visible. */
  compact?: boolean;
}

const pct = (v: number) => `${(v * 100).toFixed(3)}%`;

/** The one line over the art: what to do. */
export const pickHint = (total: number, compact = false): string => {
  if (!total) return compact ? 'No panels here.' : 'This page has no panels to change.';
  return compact ? 'Tap a panel.' : 'Tap a panel to change it.';
};

const PanelPickLayer: React.FC<PanelPickLayerProps> = ({ studio, page, onClose, initialPanelId, initialTab, compact = false }) => {
  const doc = studio.doc;
  const boxes = doc ? panelBoxesFor(doc, page) : [];
  const targets = page.panels
    .map((panel, i) => {
      const bounds = panelEditBounds(page, panel.n);
      // A checked panel on a page shown in its frames: the target sits on the frame (what the card shows), not on the
      // cut of the drawing. An unchecked one sits on the best rectangle the page knows (its frame there too).
      const box = bounds.ok ? panelShownBox(page, panel.n, bounds.box) : boxes[i];
      return box ? { panel, box, checked: bounds.ok } : null;
    })
    .filter((t): t is NonNullable<typeof t> => !!t);
  const [openId, setOpenId] = useState<string | null>(initialPanelId && page.panels.some((p) => p.id === initialPanelId) ? initialPanelId : null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Each target by panel: the open panel's target is the sheet's anchor from its first paint (a sheet opened at once,
  // or moved by previous/next, sits beside its panel; focus goes back to it on close).
  const targetEls = useRef(new Map<string, HTMLElement>());
  const targetOf = (id: string) => targetEls.current.get(id) ?? null;

  // Pick mode starts on the first target (keyboard and switch users land where the choice is).
  useEffect(() => {
    if (!initialPanelId) rootRef.current?.querySelector<HTMLButtonElement>('button[data-panel-target]')?.focus({ preventScroll: true });
    // Only when pick mode opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = () => {
    setOpenId(null);
    anchorRef.current?.focus({ preventScroll: true });
  };

  return (
    // The card under the art opens the editor on a click: nothing in pick mode (the sheet included, a React child
    // through its portal) reaches it.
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
      {targets.map(({ panel, box, checked }) => (
        <button
          key={panel.id}
          ref={(el) => {
            if (!el) {
              targetEls.current.delete(panel.id);
              return;
            }
            targetEls.current.set(panel.id, el);
            if (panel.id === openId) anchorRef.current = el;
          }}
          type="button"
          data-panel-target={panel.id}
          data-checked={checked || undefined}
          aria-label={`Change panel ${panel.n}`}
          aria-haspopup="dialog"
          aria-expanded={openId === panel.id}
          onClick={(e) => {
            anchorRef.current = e.currentTarget;
            setOpenId(panel.id);
          }}
          style={{ left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h) }}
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
      ))}
      <p
        role="status"
        data-testid="panel-pick-hint"
        className={cn(
          // A long hint wraps inside its own box (it grows up from the page's foot) instead of running past it.
          'pointer-events-none absolute m-0 min-w-0 rounded-[var(--ds-radius-sm)] bg-[var(--ds-surface-strong)] text-center leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]',
          compact ? 'inset-x-1 bottom-1 px-1.5 py-0.5 text-[11px]' : 'inset-x-2 bottom-2 px-2 py-1 text-[11.5px]'
        )}
      >
        {pickHint(page.panels.length, compact)}
      </p>
      {openId && (
        <PanelSheet
          open
          onClose={close}
          anchorRef={anchorRef}
          studio={studio}
          pageId={page.id}
          panelId={openId}
          {...(initialTab ? { initialTab } : {})}
          // Previous/next move the sheet: the target it now speaks for is the one focus goes back to.
          onPanelChange={(id) => {
            anchorRef.current = targetOf(id) ?? anchorRef.current;
            setOpenId(id);
          }}
          onOpenPage={() => {
            setOpenId(null);
            studio.openPage(page.id);
          }}
        />
      )}
    </div>
  );
};

export default PanelPickLayer;
