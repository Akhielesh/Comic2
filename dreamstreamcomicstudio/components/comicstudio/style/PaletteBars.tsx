// The comic's palette as one bar of its colours, each with its name and code under it. Pressing a colour changes it or
// takes it out; the plus adds one. Colours found in the comic's own drawn pages are offered beneath (measured on this
// device; see colours.ts), and one tap takes one in. Every change is free and applied at once.

import React, { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { FIELD, FOCUS_RING, HAIRLINE, INK, MUTED, OVERLINE, RADIUS_CONTROL } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { Popover, PopoverContent, PopoverTrigger } from '../../ds/Popover';
import { HEX, colourName } from './colours';

export const PALETTE_MAX = 8;
/** Where the picker opens with nothing to start from. */
const NEUTRAL = '#888888';

const has = (palette: readonly string[], colour: string) => palette.some((c) => c.toLowerCase() === colour.toLowerCase());

/** The browser's own colour picker as a wide swatch: it shows as it is dragged and is kept when the picker closes. */
const ColourPick: React.FC<{ value: string; label: string; onDraft(hex: string): void; onDone(hex: string): void }> = ({ value, label, onDraft, onDone }) => {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(onDone);
  done.current = onDone;
  // React's onChange is the native `input` event (every step of a drag); the pick itself is the native `change`.
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const kept = () => done.current(el.value.toLowerCase());
    el.addEventListener('change', kept);
    return () => el.removeEventListener('change', kept);
  }, []);
  return (
    <input
      ref={ref}
      type="color"
      value={HEX.test(value) ? value : NEUTRAL}
      aria-label={label}
      onChange={(e) => onDraft(e.target.value.toLowerCase())}
      className={cn('block h-14 w-full cursor-pointer border-0 bg-transparent p-0 [&::-moz-color-swatch]:rounded-[var(--ds-radius-control)] [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-[var(--ds-radius-control)] [&::-webkit-color-swatch]:border-0', RADIUS_CONTROL, FOCUS_RING)}
    />
  );
};

/** Change one colour (or add one): the picker, its code to type, and the way out. */
const ColourEditor: React.FC<{ start: string; action: string; onKeep(hex: string): void; onRemove?(): void }> = ({ start, action, onKeep, onRemove }) => {
  const [draft, setDraft] = useState(start);
  const valid = HEX.test(draft);
  return (
    <div className="space-y-3">
      <ColourPick value={draft} label={action} onDraft={setDraft} onDone={(hex) => (onRemove ? onKeep(hex) : setDraft(hex))} />
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onKeep(draft.toLowerCase());
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value.trim().replace(/^([0-9a-f])/i, '#$1').slice(0, 7))}
          onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()}
          aria-label="Colour code"
          aria-invalid={!valid}
          spellCheck={false}
          autoComplete="off"
          className={cn(FIELD, 'h-9 w-full min-w-0 px-2.5 font-mono text-[13px] coarse:h-11 coarse:text-base')}
        />
        <Button type="submit" variant="outline" disabled={!valid}>
          {onRemove ? 'Set' : 'Add'}
        </Button>
      </form>
      <div className="flex items-center justify-between gap-2">
        <span className={cn('min-w-0 truncate text-[12.5px]', MUTED)}>{valid ? colourName(draft) : 'Six letters or digits after #'}</span>
        {onRemove && (
          <Button size="sm" variant="ghost" onClick={onRemove}>
            <Trash2 aria-hidden />
            Remove
          </Button>
        )}
      </div>
    </div>
  );
};

const Swatch: React.FC<{ colour: string; index: number; tall?: boolean; barHeight?: number; edges: string; onChange(hex: string): void; onRemove(): void }> = ({ colour, index, tall, barHeight, edges, onChange, onRemove }) => {
  const [open, setOpen] = useState(false);
  const name = colourName(colour);
  return (
    <li className="min-w-0 flex-1">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" aria-label={`Change ${name}, ${colour}`} data-colour={colour} className={cn('group block w-full min-w-0 text-left', RADIUS_CONTROL, FOCUS_RING)}>
            <span
              className={cn('block w-full border-y border-[color:color-mix(in_srgb,var(--ds-ink)_14%,transparent)] transition-[filter] duration-[var(--ds-motion-medium)] can-hover:group-hover:brightness-95 motion-reduce:transition-none', tall ? 'h-32 sm:h-52' : 'h-16 [@container(min-width:30rem)]:h-28', edges)}
              style={{ background: HEX.test(colour) ? colour : 'var(--ds-well)', ...(barHeight ? { height: barHeight } : {}) }}
            />
            <span className={cn('mt-1.5 block truncate pr-1 text-[12px] font-medium leading-4', INK)}>{name}</span>
            <span className={cn('block truncate pr-1 text-[11px] leading-4 tabular-nums', MUTED)}>{colour.toUpperCase()}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" aria-label={`${name}, colour ${index + 1}`} className="w-60 p-3">
          <ColourEditor
            start={colour}
            action={`Pick a colour instead of ${name}`}
            onKeep={(hex) => {
              setOpen(false);
              if (hex !== colour.toLowerCase()) onChange(hex);
            }}
            onRemove={() => {
              setOpen(false);
              onRemove();
            }}
          />
        </PopoverContent>
      </Popover>
    </li>
  );
};

export interface PaletteBarsProps {
  palette: readonly string[];
  onChange(next: string[], what: string): void;
  /** Colours measured in the comic's drawn pages that the palette lacks. */
  found?: readonly string[];
  /** The palette is the picture here (a look with nothing drawn yet). */
  tall?: boolean;
  /** The bars' own height in pixels, where the page around them knows how much room there is. */
  barHeight?: number;
  className?: string;
}

export const PaletteBars: React.FC<PaletteBarsProps> = ({ palette, onChange, found = [], tall, barHeight, className }) => {
  const [adding, setAdding] = useState(false);
  const room = palette.length < PALETTE_MAX;
  // Five or more: two bars, so every name keeps its room.
  const perRow = palette.length > 4 ? Math.ceil(palette.length / 2) : Math.max(1, palette.length);
  const rows = Array.from({ length: Math.ceil(palette.length / perRow) }, (_, r) => palette.slice(r * perRow, (r + 1) * perRow));
  const add = (hex: string) => {
    setAdding(false);
    if (HEX.test(hex) && !has(palette, hex) && room) onChange([...palette, hex.toLowerCase()], `${colourName(hex)} added to the palette`);
  };
  return (
    <div role="group" aria-label="Palette" className={cn('min-w-0', className)}>
      <div className="mb-2 flex min-h-7 items-center justify-between gap-2">
        <p className={OVERLINE}>Palette</p>
        {room && (
          <Popover open={adding} onOpenChange={setAdding}>
            <PopoverTrigger asChild>
              <Button size="sm" variant="ghost" className="-mr-2 h-7 px-2 text-[12.5px] coarse:h-11">
                <Plus aria-hidden />
                Add a colour
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" aria-label="Add a colour" className="w-60 p-3">
              <ColourEditor start={found[0] ?? NEUTRAL} action="Pick a colour to add" onKeep={add} />
            </PopoverContent>
          </Popover>
        )}
      </div>
      {rows.length ? (
        <div className="space-y-2.5">
          {rows.map((row, r) => (
            <ul key={r} className="flex min-w-0">
              {row.map((colour, i) => {
                const at = r * perRow + i;
                const edges = cn(i === 0 && 'rounded-l-[var(--ds-radius-control)] border-l', i === row.length - 1 && 'rounded-r-[var(--ds-radius-control)] border-r');
                return (
                  <Swatch
                    key={`${at}-${colour}`}
                    colour={colour}
                    index={at}
                    tall={tall}
                    barHeight={barHeight}
                    edges={edges}
                    onChange={(hex) => !has(palette.filter((_, j) => j !== at), hex) && onChange(palette.map((c, j) => (j === at ? hex : c)), `${colourName(colour)} changed to ${colourName(hex).toLowerCase()}`)}
                    onRemove={() => onChange(palette.filter((_, j) => j !== at), `${colourName(colour)} removed from the palette`)}
                  />
                );
              })}
            </ul>
          ))}
        </div>
      ) : (
        <p className={cn('m-0 text-[13px] leading-snug', MUTED)}>No colours chosen. Pages use whatever suits the scene.</p>
      )}
      {found.length > 0 && room && (
        <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5" role="group" aria-label="Colours in your pages">
          <span className={cn('text-[12.5px]', MUTED)}>Also in your pages</span>
          {found.map((colour) => (
            <button
              key={colour}
              type="button"
              onClick={() => add(colour)}
              aria-label={`Add ${colourName(colour)}, ${colour}, to the palette`}
              title={`${colourName(colour)} ${colour}`}
              className={cn('group relative grid h-7 w-7 place-items-center coarse:h-11 coarse:w-11', HAIRLINE, RADIUS_CONTROL, FOCUS_RING)}
              style={{ background: colour }}
            >
              <span className="grid h-4 w-4 place-items-center rounded-full bg-[var(--ds-surface-strong)] text-[var(--ds-ink)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 coarse:opacity-100 motion-reduce:transition-none" aria-hidden>
                <Plus className="h-3 w-3" />
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
