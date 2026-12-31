// One drawn look, large, with the others a key or a swipe away and "Use this look" under it: the same from the look card
// in the chat and from the Look tab. Its own chunk: loaded the first time a look is opened. Looking chooses nothing, and
// only pictures that may be shown get here (style/lookPick.ts lookPictureOf).

import React from 'react';
import type { StyleOption } from '../../../../shared/comic/doc';
import { Button } from '../../../ds/Button';
import { LightboxDialog, type LightboxItem } from '../../../ds/Lightbox';
import { INK } from '../../../chat/studioDesign';
import { cn } from '../../../../lib/utils';

export interface LookPicture {
  option: StyleOption;
  /** The larger copy (asked for only once the viewer is open) and the small one the card already shows. */
  src?: string;
  thumb?: string;
}

export interface LookViewerProps {
  label: string;
  looks: readonly LookPicture[];
  index: number;
  onIndex(index: number): void;
  onClose(): void;
  /** The look the book uses now. */
  chosenId: string | null;
  /** A choice on its way to the server. */
  busy: boolean;
  onUse(option: StyleOption): void;
  returnFocus?(): HTMLElement | null | undefined;
}

const LookViewer: React.FC<LookViewerProps> = ({ label, looks, index, onIndex, onClose, chosenId, busy, onUse, returnFocus }) => (
  <LightboxDialog
    open
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
    label={label}
    returnFocus={returnFocus}
    index={Math.min(index, looks.length - 1)}
    onIndexChange={onIndex}
    items={looks.map(
      ({ option, src, thumb }): LightboxItem => ({
        key: option.id,
        src,
        thumb,
        alt: option.name,
        width: option.render.asset?.w,
        height: option.render.asset?.h,
        caption: (
          <span className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 medium:justify-center">
            <span className={cn('min-w-0 text-[15px] font-semibold [overflow-wrap:anywhere]', INK)}>{option.name}</span>
            {option.id === chosenId ? (
              <span className={cn('inline-flex min-h-9 items-center text-[13px] font-medium coarse:min-h-11', INK)}>Your book uses this look</span>
            ) : (
              <Button loading={busy} onClick={() => onUse(option)}>
                Use this look
              </Button>
            )}
          </span>
        )
      })
    )}
  />
);

export default LookViewer;
