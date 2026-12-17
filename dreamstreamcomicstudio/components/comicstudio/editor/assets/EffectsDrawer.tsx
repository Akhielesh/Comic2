// The Effects drawer (fn-effects; docs/features/pro-edit.md § Effects for everyone): the EffectsPicker in one adaptive
// sheet — a bottom sheet on phones, a side sheet on touch tablets, a popover under its button on desktops
// (mobile/sheets/AdaptiveSheet). Loaded on demand (editor/assets/index.ts loadEffectsDrawer; board/EffectsEntry.tsx),
// so the page editor's first load never carries it. VIS-1's Mood tab ("Add weather") opens it on its own panel through
// `panelId`. On a phone the sheet closes once something lands, so the page (and the new effect's handles) is in view.

import React, { useRef, useState } from 'react';
import { AdaptiveSheet } from '../../mobile/sheets/AdaptiveSheet';
import type { ResolvedPresentation } from '../../mobile/sheets/snap';
import type { StudioController } from '../../types';
import { EffectsPicker } from './EffectsPicker';

export interface EffectsDrawerProps {
  studio: StudioController;
  pageId: string;
  open: boolean;
  onClose: () => void;
  /** The button that opened it (the popover sits below it on wider screens). */
  anchorRef?: React.RefObject<HTMLElement | null>;
  /** The panel it opens on (else the selected balloon's, else panel 1). */
  panelId?: string;
  editionLang?: string;
  sourceName?: string;
  onSelectLayer?: (id: string) => void;
}

export const EffectsDrawer: React.FC<EffectsDrawerProps> = ({ studio, pageId, open, onClose, anchorRef, panelId, editionLang, sourceName, onSelectLayer }) => {
  const doc = studio.doc;
  const page = doc?.pages.find((p) => p.id === pageId);
  const shownAs = useRef<ResolvedPresentation>('popover');
  const [, setShown] = useState<ResolvedPresentation>('popover');
  if (!doc || !page) return null;
  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      label={`Effects for page ${page.n}`}
      title="Effects"
      panel
      {...(anchorRef ? { anchorRef, strategy: 'fixed' as const } : {})}
      placement="below"
      align="start"
      detents={['half', 'full']}
      className="w-[min(460px,calc(100vw-24px))]"
      onPresentation={(p) => {
        shownAs.current = p;
        setShown(p);
      }}
    >
      {/* No scroller of its own: the sheet scrolls it (the bottom sheet's body, the side sheet's, the popover's surface),
          so nothing nests a second scroll box that would cut its end off at the half detent. */}
      <div className="p-3" data-testid="effects-drawer" data-presentation={shownAs.current}>
        <EffectsPicker
          studio={studio}
          doc={doc}
          page={page}
          {...(panelId ? { panelId } : {})}
          {...(editionLang ? { editionLang } : {})}
          {...(sourceName ? { sourceName } : {})}
          {...(onSelectLayer ? { onSelectLayer } : {})}
          onPlaced={() => {
            if (shownAs.current === 'bottom') onClose();
          }}
        />
      </div>
    </AdaptiveSheet>
  );
};

export default EffectsDrawer;
