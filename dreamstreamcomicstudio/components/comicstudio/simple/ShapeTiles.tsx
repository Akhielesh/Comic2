// Shape tiles (KID-3, docs/features/simple-creation.md § The right book): the Format panel as the young and simple
// voices first see it. Two radiogroups of picture tiles, then More options:
//  - Length: the book's own three lengths, short to long (shared/comic/bookShape.ts lengthTiles: a page stack,
//    "6 pages", "about 4 minutes"); the comic's own count joins as a fourth tile when it is none of the three.
//  - Kind: Picture book · Comic · Manga, each drawn as its page (LayoutGlyph).
//  - More options opens today's full panel in place (FormatPanel renders it; aria-expanded on the button, and
//    aria-controls only while the panel it names is there).
// Every pick is a free format patch through the panel's own `set` (so a page shape that would put drawn pages out of
// date is told first and can be switched back, as in the full panel). The price line under the tiles is the panel's
// calm one ("Drawing all 4 pages uses about …": no model name, no planning words), in ink, in the person's words (a
// share of the usage for governed people, never $), with nothing coloured beside it.
//
// Sizes follow the options card (cards/OptionsCard.tsx optionLayoutFor): 3 across at 88 px on a 320 phone and 104 px
// from 390, 128 px on a tablet (a 3 × 2 grid with the Kind row), 160 px on a desktop; a phone held sideways gets
// compact art so both rows fit in one view. Columns never pass the panel's width (they shrink with it). Arrow keys move
// between tiles (mirrored right to left), Enter or Space picks; each tile's name carries its reading minutes.

import React, { useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { lengthTiles, minutesWords, pagesWords } from '../../../shared/comic/bookShape';
import { DEFAULT_FORMAT, type AspectRatio, type ComicKind, type Format } from '../../../shared/comic/doc';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, MUTED, OVERLINE, SHADOW_SOFT, TRANSITION } from '../../chat/studioDesign';
import { LayoutGlyph } from '../library/procedural/LayoutGlyph';
import { useFormFactor } from '../mobile/useFormFactor';
import { PagesGlyph, TILE_BASE, TILE_OFF, TILE_ON, isRtl, optionLayoutFor } from '../conversation/cards/OptionsCard';

export type ShapeKind = Extract<ComicKind, 'storybook' | 'comic' | 'manga'>;

export interface ShapeKindTile {
  kind: ShapeKind;
  label: string;
  /** What it is, in a few words (under the label). */
  line: string;
  /** The page it draws (a picture book's is 3:4; a comic and a manga keep the default). */
  aspect: AspectRatio;
  /** Panels on its glyph. */
  panels: number;
}

/** The three kinds a young or simple voice is offered (webtoons and strips stay in More options). */
export const SHAPE_KINDS: readonly ShapeKindTile[] = [
  { kind: 'storybook', label: 'Picture book', line: 'Big pictures', aspect: '3:4', panels: 2 },
  { kind: 'comic', label: 'Comic', line: 'Panels and balloons', aspect: DEFAULT_FORMAT.pageAspect, panels: 4 },
  { kind: 'manga', label: 'Manga', line: 'Reads right to left', aspect: DEFAULT_FORMAT.pageAspect, panels: 5 }
];

/**
 * The free format patch a Kind tile makes: the kind, its page (a picture book's 3:4, else the default 2:3) and the
 * reading direction a manga needs (leaving a manga goes back to left to right). The kind it already is: nothing.
 */
export const shapeKindPatch = (format: Pick<Format, 'kind' | 'pageAspect' | 'readingDirection'>, kind: ShapeKind): Partial<Format> => {
  if (format.kind === kind) return {};
  const tile = SHAPE_KINDS.find((t) => t.kind === kind)!;
  const patch: Partial<Format> = { kind };
  if (format.pageAspect !== tile.aspect) patch.pageAspect = tile.aspect;
  if (kind === 'manga' && format.readingDirection !== 'rtl') patch.readingDirection = 'rtl';
  if (kind !== 'manga' && format.kind === 'manga' && format.readingDirection === 'rtl') patch.readingDirection = 'ltr';
  return patch;
};

interface TileItem {
  id: string;
  label: string;
  line: string;
  /** The accessible name: the visible words, then the reading minutes. */
  name: string;
  art: React.ReactNode;
  on: boolean;
  onPick(): void;
}

/** One radiogroup of tiles: a single tab stop (the checked tile, else the first); arrows move, Enter or Space picks. */
const TileGroup: React.FC<{ label: string; group: string; items: TileItem[]; tilePx: number; compact: boolean }> = ({ label, group, items, tilePx, compact }) => {
  const labelId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const checked = items.find((i) => i.on)?.id;
  const tabStop = items.find((i) => i.id === focusId)?.id ?? checked ?? items[0]?.id;
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(e.key) || !items.length) return;
    e.preventDefault();
    const at = Math.max(0, items.findIndex((i) => i.id === tabStop));
    const forward = e.key === 'ArrowDown' || e.key === (isRtl(ref.current) ? 'ArrowLeft' : 'ArrowRight');
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (at + (forward ? 1 : -1) + items.length) % items.length;
    setFocusId(items[next].id);
    ref.current?.querySelector<HTMLButtonElement>(`[data-shape-tile="${items[next].id}"]`)?.focus();
  };
  // Each column at most the screen's tile width, narrower when the panel is (a phone sheet, the narrow recap card).
  const columns = `repeat(${items.length}, minmax(0, ${compact ? '1fr' : `${tilePx}px`}))`;
  return (
    <div className="min-w-0">
      <p id={labelId} className={cn('mb-1.5', OVERLINE)}>
        {label}
      </p>
      <div
        ref={ref}
        role="radiogroup"
        aria-labelledby={labelId}
        data-shape-group={group}
        onKeyDown={onKeyDown}
        className="grid min-w-0 gap-2"
        style={{ gridTemplateColumns: columns }}
      >
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={item.on}
            aria-label={item.name}
            tabIndex={item.id === tabStop ? 0 : -1}
            data-shape-tile={item.id}
            onFocus={() => setFocusId(item.id)}
            onClick={item.onPick}
            className={cn(TILE_BASE, item.on ? TILE_ON : TILE_OFF, 'w-full')}
          >
            <span aria-hidden className={cn('grid w-full place-items-center overflow-hidden bg-[var(--ds-well)] p-1.5', compact ? 'h-11' : 'aspect-[4/3]')}>
              {item.art}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 px-2 py-1.5">
              <span className="line-clamp-2 text-[12.5px] font-medium leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">{item.label}</span>
              <span className={cn('line-clamp-2 text-[11.5px] leading-snug [overflow-wrap:anywhere]', MUTED)}>{item.line}</span>
            </span>
            {item.on && (
              <span className={cn('absolute end-1.5 top-1.5 grid size-5 place-items-center rounded-full border border-[var(--ds-hairline)] bg-[var(--ds-raised)] text-[var(--ds-ink)]', SHADOW_SOFT)} aria-hidden>
                <Check className="size-3" strokeWidth={2.75} />
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
};

export interface ShapeTilesProps {
  format: Pick<Format, 'kind' | 'pageCount' | 'pageAspect' | 'readingDirection'>;
  /** This book's three lengths, short to long (bookShape's lengths: a kids book's 4 · 6 · 8, else GROWN_LENGTHS). */
  lengths: readonly [number, number, number];
  /** A free format patch (FormatPanel's `set`: it tells before drawn pages go out of date). */
  onFormat(patch: Partial<Format>): void;
  /** Under the Length row: what drawing it would use, in the person's words. */
  note?: React.ReactNode;
  /** More options: today's full Format panel, opened in place by the caller. */
  more?: { open: boolean; onToggle(): void; controls?: string };
}

export const ShapeTiles: React.FC<ShapeTilesProps> = ({ format, lengths, onFormat, note, more }) => {
  const layout = optionLayoutFor(useFormFactor());
  // A phone held sideways (`across`): compact art, so both rows and More options fit in one view.
  const compact = layout.across !== null;
  const tilePx = layout.tilePx ?? 104;
  const glyph = compact ? 30 : Math.round(tilePx * 0.5);
  const page = compact ? 16 : Math.round(tilePx * 0.32);
  const minutes = minutesWords(format.pageCount);

  const lengthItems: TileItem[] = lengthTiles({ lengths, pages: format.pageCount }, format.pageCount).map((c) => {
    const count = c.visual?.kind === 'pages' ? Number(c.visual.count) || format.pageCount : format.pageCount;
    return {
      id: c.id,
      label: c.label,
      line: c.consequence || minutesWords(count),
      name: `${c.label} · ${c.consequence || minutesWords(count)}`,
      art: <PagesGlyph count={count} size={glyph} />,
      on: count === format.pageCount,
      onPick: () => {
        if (count !== format.pageCount) onFormat({ pageCount: count });
      }
    };
  });

  const kindItems: TileItem[] = SHAPE_KINDS.map((k) => ({
    id: `kind-${k.kind}`,
    label: k.label,
    line: k.line,
    name: `${k.label} · ${k.line} · ${pagesWords(format.pageCount)}, ${minutes}`,
    art: <LayoutGlyph panels={k.panels} aspect={k.aspect} size={page} />,
    on: format.kind === k.kind,
    onPick: () => {
      const patch = shapeKindPatch(format, k.kind);
      if (Object.keys(patch).length) onFormat(patch);
    }
  }));

  return (
    <div className={cn('flex min-w-0 flex-col', compact ? 'gap-2.5' : 'gap-4')} data-shape-tiles data-tile-px={compact ? undefined : tilePx} data-compact={compact || undefined}>
      <div className="min-w-0">
        <TileGroup label="Length" group="length" items={lengthItems} tilePx={tilePx} compact={compact} />
        {note ? <p className="mt-1.5 text-[11.5px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">{note}</p> : null}
      </div>
      <TileGroup label="Kind" group="kind" items={kindItems} tilePx={tilePx} compact={compact} />
      {more && (
        <button
          type="button"
          aria-expanded={more.open}
          aria-controls={more.open ? more.controls : undefined}
          onClick={more.onToggle}
          className={cn(
            'flex min-h-11 w-full items-center justify-between gap-2 rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-3 text-[12.5px] font-semibold text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]',
            TRANSITION,
            FOCUS_RING
          )}
        >
          {more.open ? 'Fewer options' : 'More options'}
          <ChevronDown className={cn('size-4 shrink-0 text-[var(--ds-muted)]', TRANSITION, more.open && 'rotate-180')} aria-hidden />
        </button>
      )}
    </div>
  );
};

export default ShapeTiles;
