// The thin host for one panel's quick fixes (docs/features/pro-edit.md § Fix one panel): AdaptiveSheet presents it as a
// popover anchored to the tapped panel on tablets and desktops and as a bottom sheet on phones. It holds nothing of its
// own: PanelFixes is the whole tool, and VIS-1's Panel sheet replaces this host with its Fix tab.

import React from 'react';
import type { PriceBook } from '../../../shared/comic/modelLock';
import type { StudioController } from '../types';
import { AdaptiveSheet } from '../mobile/sheets/AdaptiveSheet';
import { PanelFixes } from './PanelFixes';

export interface PanelFixHostProps {
  open: boolean;
  onClose: () => void;
  /** The tapped panel (the popover sits beside it). */
  anchorRef: React.RefObject<HTMLElement | null>;
  studio: StudioController;
  pageId: string;
  panelId: string;
  byok: boolean;
  prices?: PriceBook;
}

export const PanelFixHost: React.FC<PanelFixHostProps> = ({ open, onClose, anchorRef, studio, pageId, panelId, byok, prices }) => {
  const n = studio.doc?.pages.find((p) => p.id === pageId)?.panels.find((p) => p.id === panelId)?.n;
  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      label={n ? `Fix panel ${n}` : 'Fix a panel'}
      anchorRef={anchorRef}
      placement="below"
      align="start"
      strategy="fixed"
      detents={['content']}
      className="w-[min(360px,calc(100vw-24px))]"
    >
      <div className="p-3" data-testid="panel-fix-host">
        <PanelFixes studio={studio} pageId={pageId} panelId={panelId} byok={byok} prices={prices} autoFocus />
      </div>
    </AdaptiveSheet>
  );
};

export default PanelFixHost;
