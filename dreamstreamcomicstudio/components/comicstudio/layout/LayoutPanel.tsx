// The page editor's Layout panel: the picked panel's own tools, then every layout this page can take, drawn with its own
// pictures. The page beside it is the preview. Lazy (React.lazy in PageEditor): the layout catalog stays out of the
// board's chunk.

import React from 'react';
import type { PriceBook } from '../../../shared/comic/modelLock';
import type { StudioController } from '../types';
import { LayoutPicker } from './LayoutSheet';
import { PanelTools } from './PanelTools';

export interface LayoutPanelProps {
  studio: StudioController;
  pageId: string;
  byok: boolean;
  prices?: PriceBook;
  panelId?: string;
  onPanelId: (id: string | undefined) => void;
  busy?: boolean;
  onDirect?: (panelId: string, anchor: HTMLElement) => void;
}

export const LayoutPanel: React.FC<LayoutPanelProps> = ({ studio, pageId, byok, prices, panelId, onPanelId, busy, onDirect }) => {
  const page = studio.doc?.pages.find((p) => p.id === pageId);
  if (!page) return null;
  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="layout-panel">
      <PanelTools key={pageId} studio={studio} page={page} panelId={panelId} onPanelId={onPanelId} busy={busy} {...(onDirect ? { onDirect } : {})} />
      <LayoutPicker key={`${pageId}-layouts`} studio={studio} pageId={pageId} byok={byok} {...(prices ? { prices } : {})} inline />
    </div>
  );
};

export default LayoutPanel;
