// The Panel sheet's Fix tab (VIS-1; docs/features/direct.md): dr-panelfix's quick fixes for this one drawn panel, as they
// were (hands, match the sheet, closer, brighter, an expression, say what's wrong). The Panel sheet is the one way in
// on the board; the page editor keeps them under its panel line too. A page not drawn yet, or a panel without checked
// edges, gets the fixes' own quiet line and "Open the page" (the editor marks an area there).

import React from 'react';
import { ExternalLink } from 'lucide-react';
import type { Page, Panel } from '../../../../shared/comic/doc';
import type { PriceBook } from '../../../../shared/comic/modelLock';
import type { StudioController } from '../../types';
import { GhostButton } from '../../board/ui';
import { panelFixBlocker } from '../panelFixModel';
import { PanelFixes } from '../PanelFixes';

export interface FixTabProps {
  studio: StudioController;
  page: Page;
  panel: Panel;
  byok: boolean;
  prices?: PriceBook;
  onOpenPage?: () => void;
}

export const FixTab: React.FC<FixTabProps> = ({ studio, page, panel, byok, prices, onOpenPage }) => {
  const blocked = panelFixBlocker(page, panel);
  return (
    <div data-testid="direct-fix">
      <PanelFixes studio={studio} pageId={page.id} panelId={panel.id} byok={byok} prices={prices} />
      {blocked && onOpenPage && (
        <GhostButton size="sm" className="mt-2" onClick={onOpenPage} data-testid="direct-open-page">
          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden /> Open the page
        </GhostButton>
      )}
    </div>
  );
};

export default FixTab;
