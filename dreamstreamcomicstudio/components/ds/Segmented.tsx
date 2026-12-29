/**
 * Segmented — one choice out of a few, as a radio group (Atlas PanelTabs' look: SEGMENTED_TRACK with a
 * gliding SEGMENTED_PILL under the selected item). Selection follows focus, as radios do: the arrow keys
 * (mirrored right-to-left) move and choose, Home / End jump; only the chosen item is in the tab order
 * (the first enabled one while nothing is chosen, so the group is never unreachable). Each item is
 * 44 px tall under a coarse pointer, keeps a transparent edge for forced-colours mode and draws the
 * chosen one in the system highlight there. The items share the width equally; a label longer than its share takes the
 * room it needs from the others, and when there is not enough for all of them the track scrolls sideways with the chosen
 * item in view, so no choice is ever cut to "Compa…". `orientation="vertical"` stands the track up for a container too
 * narrow for the choices side by side (one full-width row per choice, its label free to wrap): the same radios and
 * keys, with the chosen row filled in place and checked instead of the gliding pill.
 */
import React, { useRef } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/utils';
import { DENSITY, FOCUS_RING_FLUSH, SEGMENTED_ACTIVE_FILL, SEGMENTED_ITEM, SEGMENTED_PILL, SEGMENTED_TRACK } from './recipes';
import { isRtl, nextRovingIndex } from './roving';
import { useGlidingPill } from './useGlidingPill';

export type SegmentedSize = 'sm' | 'default';
export type SegmentedOrientation = 'horizontal' | 'vertical';

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  /** A leading icon (decoration; the label names the item). */
  icon?: React.ReactNode;
  disabled?: boolean;
  /** Native tooltip, e.g. for an icon-only item (pair with an aria-label in `label`). */
  title?: string;
}

export interface SegmentedProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  /** The group's accessible name. */
  label: string;
  size?: SegmentedSize;
  /** Stretch across the container (items share the width). */
  fullWidth?: boolean;
  /** 'vertical': one full-width row per choice, labels wrap, the chosen row filled and checked (no gliding pill). */
  orientation?: SegmentedOrientation;
  disabled?: boolean;
  className?: string;
}

/** Item heights: 28 / 32 px (the track adds its 2 px inset and hairline), 44 px under a coarse pointer. */
export const SEGMENTED_SIZE: Record<SegmentedSize, string> = { sm: 'h-7 px-2.5', default: 'h-8' };
/** The item's own edge (transparent; forced colours draw it) and the chosen item in forced colours. */
export const SEGMENTED_ITEM_EDGE = 'border border-transparent disabled:pointer-events-none disabled:opacity-50 forced-colors:aria-checked:border-[Highlight] forced-colors:aria-selected:border-[Highlight]';
/** An item is never narrower than its words: equal widths while they fit, the words' own widths when they do not. */
export const SEGMENTED_ITEM_FIT = 'min-w-fit';
/** Under a finger the shortest word still makes a 44 px target: 22 px of label in a small item's own padding and edge. */
export const SEGMENTED_LABEL = 'min-w-0 truncate text-center coarse:min-w-[1.375rem]';
/** The last resort when even that does not fit: the track scrolls, fading at the edge that has more. */
export const SEGMENTED_TRACK_SCROLL = 'ds-fade-edge-x overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';
/** The track standing up: the full width, one row per choice. */
export const SEGMENTED_VERTICAL_TRACK = 'flex w-full flex-col';
/**
 * A standing row: start-aligned, as tall as its wrapped label (32 px at least, 44 px under a coarse pointer), the check at
 * the end. Its fill fades between rows, never under reduced motion: a card that measures itself narrow stands the track
 * up after its first layout, and the chosen row's fill must then land at once, not start a transition.
 */
export const SEGMENTED_VERTICAL_ITEM = 'h-auto min-h-8 w-full flex-none justify-between whitespace-normal py-1.5 text-start motion-reduce:transition-none';

export function Segmented<T extends string>({ value, onChange, options, label, size = 'default', fullWidth = false, orientation = 'horizontal', disabled = false, className }: SegmentedProps<T>) {
  const track = useRef<HTMLDivElement>(null);
  const items = useRef<Array<HTMLButtonElement | null>>([]);
  const vertical = orientation === 'vertical';
  // The pill glides sideways only; standing up, the chosen row is filled in place (the measure keys on the orientation
  // too, so the pill lands under the chosen item again when the track lies back down).
  const { rect, ready } = useGlidingPill(track, '[role="radio"][aria-checked="true"]', '[role="radio"]', `${value}|${options.length}|${orientation}`);
  const enabled = options.map((o) => !disabled && !o.disabled);
  const checkedIndex = options.findIndex((o, i) => o.value === value && enabled[i]);
  const tabStop = checkedIndex >= 0 ? checkedIndex : enabled.indexOf(true);

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    const next = nextRovingIndex(e.key, index, enabled, isRtl(track.current));
    if (next === null) return;
    e.preventDefault();
    items.current[next]?.focus();
    if (options[next].value !== value) onChange(options[next].value);
  };

  return (
    <div
      ref={track}
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      aria-orientation={vertical ? 'vertical' : undefined}
      data-slot="segmented"
      data-orientation={orientation}
      className={cn(SEGMENTED_TRACK, (fullWidth || vertical) && 'flex w-full', vertical ? SEGMENTED_VERTICAL_TRACK : SEGMENTED_TRACK_SCROLL, className)}
    >
      {rect && !vertical ? (
        <span
          aria-hidden="true"
          data-slot="segmented-pill"
          className={cn(SEGMENTED_PILL, !ready && 'transition-none')}
          style={{ width: rect.width, transform: `translateX(${rect.left}px)` }}
        />
      ) : null}
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              items.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={i === tabStop ? 0 : -1}
            disabled={!enabled[i]}
            title={o.title}
            data-state={on ? 'on' : 'off'}
            onClick={() => {
              if (!on) onChange(o.value);
            }}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={`${cn(SEGMENTED_ITEM, SEGMENTED_SIZE[size], SEGMENTED_ITEM_EDGE, DENSITY.coarse, vertical ? SEGMENTED_VERTICAL_ITEM : SEGMENTED_ITEM_FIT, vertical && on && SEGMENTED_ACTIVE_FILL)} ${FOCUS_RING_FLUSH}`}
          >
            {o.icon ? (
              <span aria-hidden="true" className="inline-flex shrink-0 [&_svg]:size-4">
                {o.icon}
              </span>
            ) : null}
            <span className={vertical ? 'min-w-0 flex-1' : SEGMENTED_LABEL}>{o.label}</span>
            {vertical && on ? <Check aria-hidden="true" data-mark="on" className="size-4 shrink-0" /> : null}
          </button>
        );
      })}
    </div>
  );
}
