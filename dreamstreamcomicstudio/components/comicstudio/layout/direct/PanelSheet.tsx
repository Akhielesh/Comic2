// The Panel sheet's host (VIS-1; docs/features/direct.md): AdaptiveSheet presents DirectPanel as a popover beside the
// tapped panel on desktops and tablets with a fine pointer, a side sheet on touch tablets, and a bottom sheet on phones
// (half, then full). It holds which panel is open, so previous/next move the sheet without closing it.
//
// Lazy (React.lazy at every entry: the Pages board's "Change a panel", the page editor's "Camera, mood and people",
// the storyboard's "Direct this panel"): nothing here loads until someone opens a panel. Never in a public, shared or
// embedded reader.

import React, { useEffect, useState } from 'react';
import type { DirectTab } from '../../../../shared/comic/direct/profile';
import type { StudioController } from '../../types';
import { AdaptiveSheet } from '../../mobile/sheets/AdaptiveSheet';
import { DirectPanel } from './DirectPanel';

export interface PanelSheetProps {
  open: boolean;
  onClose: () => void;
  studio: StudioController;
  pageId: string;
  panelId: string;
  /** The tapped panel or button (the popover sits beside it; focus goes back to it on close). */
  anchorRef?: React.RefObject<HTMLElement | null>;
  /** The sheet moved to another panel (the host may move its anchor or highlight). */
  onPanelChange?: (panelId: string) => void;
  onOpenPage?: () => void;
  initialTab?: DirectTab;
  /** A translated edition is shown (the page editor): the Words tab leaves the lettering style to the original. */
  edition?: boolean;
}

export const PanelSheet: React.FC<PanelSheetProps> = ({ open, onClose, studio, pageId, panelId, anchorRef, onPanelChange, onOpenPage, initialTab, edition }) => {
  const [current, setCurrent] = useState(panelId);
  useEffect(() => setCurrent(panelId), [panelId]);
  const n = studio.doc?.pages.find((p) => p.id === pageId)?.panels.find((p) => p.id === current)?.n;
  const move = (id: string) => {
    setCurrent(id);
    onPanelChange?.(id);
  };
  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      label={n ? `Panel ${n}` : 'A panel'}
      anchorRef={anchorRef}
      placement="below"
      align="start"
      panel
      detents={['half', 'full']}
      className="w-[min(420px,calc(100vw-24px))]"
    >
      <div data-testid="panel-sheet">
        <DirectPanel studio={studio} pageId={pageId} panelId={current} onPanel={move} onClose={onClose} onOpenPage={onOpenPage} initialTab={initialTab} autoFocus edition={edition} />
      </div>
    </AdaptiveSheet>
  );
};

export default PanelSheet;
