// The looks a page is about to be drawn in, on the card that asks to draw them ("Page 1 in 4 looks"): each with its
// sample picture and its name, and each one tap from being another look. A swap keeps the page and the count, so the price
// on the card stays true; nothing is sent until Approve. Four looks stand in one row, so Approve is on the screen with
// them on a phone; a card as narrow as on a 320 px phone (or with much larger text) shows them two by two.

import React, { useMemo, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import type { ComicDoc } from '../../../../shared/comic/doc';
import { swapLook } from '../../../../shared/comic/pageLooks';
import { getStylePreset, rankPresets } from '../../../../shared/comic/stylePresets';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, INK, MUTED } from '../../../chat/studioDesign';
import { LookArt } from '../../library/LookArt';
import { hasLookArt } from '../../library/lookSources';
import { PicturePicker, PickerTiles } from '../../simple/PicturePicker';
import { TILE_BASE, TILE_OFF } from './tiles';

export interface LooksInGateProps {
  doc: ComicDoc;
  presetIds: readonly string[];
  disabled?: boolean;
  onChange(presetIds: string[]): void;
  presentation?: 'sheet' | 'popover';
}

/** Four looks fit in one row from this width of the card's inside: a 360 px phone has room for them, a 320 px one has not. */
const ROW_FROM = '17.5rem';

/**
 * The columns of the looks. Two, three, five or six of them need no switch. Four measure the card itself: the least a tile
 * may be is a quarter of a wide card and half of a narrow one, so the row is whole or two by two, never three and one.
 * What is taken off each is a little over its part of the space between the tiles (gap-1.5), in rem because that space
 * grows with the reader's text.
 */
export const looksColumns = (count: number): string => {
  if (count !== 4) return `repeat(${count === 2 ? 2 : 3}, minmax(0, 1fr))`;
  return `repeat(auto-fit, minmax(calc(clamp(25% - 0.3125rem, (${ROW_FROM} - 100%) * 999, 50% - 0.25rem)), 1fr))`;
};

export const LooksInGate: React.FC<LooksInGateProps> = ({ doc, presetIds, disabled, onChange, presentation }) => {
  const [open, setOpen] = useState<string | null>(null);
  // The ones with a real picture first, each group best fit first.
  const all = useMemo(() => {
    const ranked = rankPresets(doc);
    return [...ranked.filter((id) => hasLookArt(id)), ...ranked.filter((id) => !hasLookArt(id))];
  }, [doc]);
  return (
    <div className="mt-3 min-w-0">
      <ul aria-label="The looks" className="m-0 grid list-none gap-1.5 p-0" style={{ gridTemplateColumns: looksColumns(presetIds.length) }}>
        {presetIds.map((id) => {
          const name = getStylePreset(id)?.name ?? id;
          return (
            <li key={id} className="min-w-0">
              <PicturePicker
                title={`Instead of ${name}`}
                open={open === id}
                onOpenChange={(o) => setOpen(o ? id : null)}
                presentation={presentation}
                wide
                trigger={(t) => (
                  <button {...t} type="button" disabled={disabled} data-gate-look={id} className={cn(TILE_BASE, TILE_OFF, FOCUS_RING, 'tap-target h-full w-full')}>
                    <span aria-hidden className="relative block aspect-[4/3] w-full overflow-hidden bg-[var(--ds-well)]">
                      <LookArt presetId={id} size="tile" alt="" className="absolute inset-0" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5 px-1 py-1.5">
                      <span className={cn('line-clamp-3 text-[11.5px] font-medium leading-snug [overflow-wrap:anywhere]', INK)}>{name}</span>{' '}
                      <span className={cn('mt-auto inline-flex items-center gap-1 text-[11.5px]', MUTED)}>
                        <ArrowLeftRight className="size-3 shrink-0" aria-hidden /> Swap
                      </span>
                    </span>
                  </button>
                )}
              >
                <PickerTiles
                  label={`Looks to use instead of ${name}`}
                  tiles={all
                    .filter((other) => !presetIds.includes(other))
                    .map((other) => ({
                      id: other,
                      label: getStylePreset(other)?.name ?? other,
                      art: <LookArt presetId={other} size="tile" alt="" />,
                      on: false,
                      onPick: () => {
                        setOpen(null);
                        onChange(swapLook(doc, presetIds, id, other));
                      }
                    }))}
                />
              </PicturePicker>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
