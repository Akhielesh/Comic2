// Picture picker (KID-4, docs/features/simple-creation.md § The Book card): where the Book card's Look, Length,
// Characters and In your book rows open. One shell, two presentations, both existing primitives:
//  - a phone: the studio's BottomSheet at its half detent (dr-dock; snap.ts halfHeight: half the room, fitted to a short
//    picker, so Length's three tiles never sit in an empty half sheet) and full on a drag up, with its scrim, drag, Esc
//    and back gesture, and focus back on the tile that opened it;
//  - a tablet or a desktop: the ds Popover anchored to the tile (Esc and a press outside close it; focus returns to
//    the tile).
// Inside, the picker's choices are picture tiles (PickerTiles: one radiogroup, arrows move, Enter or Space picks,
// mirrored right to left) and whatever else a picker needs (the Characters picker's names). A pick is free: the caller
// patches the comic and closes the picker. Nothing here spends, and nothing is coloured: ink on paper, like the card.

import React, { useId, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { OVERLINE, RADIUS_ROUND, SHADOW_SOFT } from '../../chat/studioDesign';
import { Popover, PopoverContent, PopoverTrigger } from '../../ds/Popover';
import { BottomSheet, type SheetDetent } from '../../ds/sheet';
import { isPhoneLayout } from '../mobile/formFactor';
import { useFormFactor } from '../mobile/useFormFactor';
import { TILE_BASE, TILE_OFF, TILE_ON, isRtl } from '../conversation/cards/tiles';

export interface PicturePickerProps {
  /** The picker's title ("Pick a look", "How long", "Characters"); also its accessible name. */
  title: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  /**
   * The tile that opens it: rendered by the picker (a Popover needs its trigger), given the props a trigger carries.
   * On a phone it opens the sheet on a press; elsewhere it is the popover's trigger.
   */
  trigger: (props: { ref: React.Ref<HTMLButtonElement>; 'aria-haspopup': 'dialog'; 'aria-expanded': boolean; onClick?: () => void }) => React.ReactElement;
  children: React.ReactNode;
  /** Forces a presentation (the gallery and tests); by default the screen decides. */
  presentation?: 'sheet' | 'popover';
  /** A wider popover, for pictures that need the room (New comic's pages and looks). */
  wide?: boolean;
}

/** A phone's picker: the half detent (fitted when the picker is short), full on a drag up. */
const PICKER_DETENTS: SheetDetent[] = ['half', 'full'];

export const PicturePicker: React.FC<PicturePickerProps> = ({ title, open, onOpenChange, trigger, children, presentation, wide }) => {
  const ff = useFormFactor();
  const sheet = (presentation ?? (isPhoneLayout(ff.layout) ? 'sheet' : 'popover')) === 'sheet';
  const tileRef = useRef<HTMLButtonElement>(null);

  if (sheet) {
    return (
      <>
        {trigger({
          ref: tileRef,
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
          onClick: () => onOpenChange(!open)
        })}
        <BottomSheet open={open} onClose={() => onOpenChange(false)} label={title} title={title} anchorRef={tileRef} detents={PICKER_DETENTS} fitHalf>
          <div className="flex min-w-0 flex-col gap-3 px-4 pb-4 pt-1" data-picture-picker="sheet">
            {children}
          </div>
        </BottomSheet>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        {trigger({
          ref: tileRef,
          'aria-haspopup': 'dialog',
          'aria-expanded': open
        })}
      </PopoverTrigger>
      <PopoverContent role="dialog" aria-label={title} align="start" className={cn('p-3', wide ? 'max-h-[min(34rem,var(--radix-popover-content-available-height))] w-[min(35rem,calc(100vw-1rem))] overflow-y-auto overscroll-contain' : 'w-80')} data-picture-picker="popover">
        <p className={cn('mb-2', OVERLINE)}>{title}</p>
        <div className="flex min-w-0 flex-col gap-3">{children}</div>
      </PopoverContent>
    </Popover>
  );
};

export interface PickerTile {
  id: string;
  label: string;
  /** Under the label: what it is ("about 4 minutes", "Your drawing guides the look"). */
  line?: string;
  art: React.ReactNode;
  on: boolean;
  onPick(): void;
}

/** One radiogroup of picture tiles: a single tab stop (the checked tile, else the first); arrows move, Enter or Space picks. */
export const PickerTiles: React.FC<{
  label: string;
  tiles: readonly PickerTile[];
  columns?: number;
  disabled?: boolean;
}> = ({ label, tiles, columns = 3, disabled }) => {
  const groupRef = useRef<HTMLDivElement>(null);
  const labelId = useId();
  const [focusId, setFocusId] = useState<string | null>(null);
  const checked = tiles.find((t) => t.on)?.id;
  const tabStop = tiles.find((t) => t.id === focusId)?.id ?? checked ?? tiles[0]?.id;
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(e.key) || !tiles.length) return;
    e.preventDefault();
    const at = Math.max(
      0,
      tiles.findIndex((t) => t.id === tabStop)
    );
    const forward = e.key === 'ArrowDown' || e.key === (isRtl(groupRef.current) ? 'ArrowLeft' : 'ArrowRight');
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? tiles.length - 1 : (at + (forward ? 1 : -1) + tiles.length) % tiles.length;
    setFocusId(tiles[next].id);
    groupRef.current?.querySelector<HTMLButtonElement>(`[data-picker-tile="${tiles[next].id}"]`)?.focus();
  };
  return (
    <div className="min-w-0">
      <p id={labelId} className="sr-only">
        {label}
      </p>
      <div
        ref={groupRef}
        role="radiogroup"
        aria-labelledby={labelId}
        onKeyDown={onKeyDown}
        className="grid min-w-0 gap-2"
        style={{
          gridTemplateColumns: `repeat(${Math.min(columns, Math.max(1, tiles.length))}, minmax(0, 1fr))`
        }}
      >
        {tiles.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={t.on}
            aria-label={t.line ? `${t.label} · ${t.line}` : t.label}
            tabIndex={t.id === tabStop ? 0 : -1}
            disabled={disabled}
            data-picker-tile={t.id}
            onFocus={() => setFocusId(t.id)}
            onClick={t.onPick}
            className={cn(TILE_BASE, t.on ? TILE_ON : TILE_OFF, 'tap-target w-full')}
          >
            <span aria-hidden className="grid aspect-[4/3] w-full place-items-center overflow-hidden bg-[var(--ds-well)]">
              {t.art}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 px-2 py-1.5">
              <span className="line-clamp-2 text-[12.5px] font-medium leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">{t.label}</span>
              {t.line ? <span className="line-clamp-2 text-[11.5px] leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]">{t.line}</span> : null}
            </span>
            {t.on && (
              <span
                className={cn(
                  'absolute end-1.5 top-1.5 grid size-5 place-items-center border border-[var(--ds-hairline)] bg-[var(--ds-raised)] text-[var(--ds-ink)]',
                  RADIUS_ROUND,
                  SHADOW_SOFT
                )}
                aria-hidden
              >
                <Check className="size-3" strokeWidth={2.75} />
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
};

export default PicturePicker;
