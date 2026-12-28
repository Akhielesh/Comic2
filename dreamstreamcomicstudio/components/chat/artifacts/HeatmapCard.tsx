import React, { useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { HeatmapArtifact, HeatmapCell, HeatmapGroup } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { FOCUS_RING_FLUSH, OVERLINE } from '../studioDesign';
import { BEAR, BULL, NEUTRAL, Surface, SurfaceTitle, SurfaceSubtitle, safeHref, useCompact, useMeasure } from './kit';
import { squarify, type Rect } from './kit/treemap';

// A market map: every tile's area is its weight (a market cap, a budget), its tint is its value. The tints are the
// diverging chart ramp, so rise and fall stay apart for a colour-blind reader and in the dark, and the words on them
// are always ink. Pressing a tile reads it out under the map, which is how a tile too small for its name is read.
//
// Two densities: compact lists the largest moves; detailed is the map.

const GAP = 2;
const GROUP_LABEL = 20;

const flatten = (data: HeatmapArtifact): HeatmapCell[] => (data.groups?.length ? data.groups.flatMap((g) => g.cells ?? []) : data.cells ?? []);
const isValue = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const signed = (v: number, unit: string): string => {
  const text = `${Math.abs(v).toFixed(Math.abs(v) >= 100 ? 0 : 2)}${unit}`;
  return Number(v.toFixed(2)) === 0 ? text : `${v > 0 ? '+' : '-'}${text}`;
};

/** The value the ramp ends at: the larger moves on the map, so a calm day and a wild one both show a difference. */
const reachOf = (cells: HeatmapCell[]): number => {
  const sizes = cells.map((c) => Math.abs(c.value ?? NaN)).filter(Number.isFinite).sort((a, b) => a - b);
  return sizes.length ? Math.max(sizes[Math.floor((sizes.length - 1) * 0.9)], 0.5) : 1;
};

const tintOf = (value: number | undefined, reach: number): string => {
  if (!isValue(value)) return 'var(--ds-well-strong)';
  const strength = Math.min(1, Math.abs(value) / reach);
  if (strength < 0.02) return 'var(--ds-well-strong)';
  return `color-mix(in srgb, var(--ds-chart-div-${value > 0 ? 7 : 1}) ${Math.round(12 + strength * 44)}%, var(--ds-surface))`;
};

interface Placed {
  cell: HeatmapCell;
  key: string;
  rect: Rect;
  share: number;
}

/** The map as rects: groups share the box by the weight in them, then each group's tiles share what is left of it. */
const layOut = (groups: HeatmapGroup[], width: number, height: number): { tiles: Placed[]; names: { name: string; rect: Rect }[] } => {
  const weighted = groups.flatMap((g) => g.cells).some((c) => isValue(c.weight) && c.weight > 0);
  const known = groups.flatMap((g) => g.cells).map((c) => c.weight).filter((w): w is number => isValue(w) && w > 0);
  // A tile with no weight on a weighted map is as small as the smallest one: it must stay on it.
  const least = known.length ? Math.min(...known) : 1;
  const weightOf = (c: HeatmapCell) => (weighted ? (isValue(c.weight) && c.weight > 0 ? c.weight : least) : 1);
  const totals = groups.map((g) => g.cells.reduce((sum, c) => sum + weightOf(c), 0));
  const all = totals.reduce((a, b) => a + b, 0) || 1;
  const boxes = squarify(totals, width, height);
  const tiles: Placed[] = [];
  const names: { name: string; rect: Rect }[] = [];
  groups.forEach((g, gi) => {
    const box = boxes[gi];
    const named = !!g.name && groups.length > 1 && box.h > GROUP_LABEL * 2;
    if (named && g.name) names.push({ name: g.name, rect: box });
    const top = named ? GROUP_LABEL : 0;
    squarify(g.cells.map(weightOf), box.w, box.h - top).forEach((r, i) =>
      tiles.push({ cell: g.cells[i], key: `${gi}:${i}`, rect: { x: box.x + r.x, y: box.y + top + r.y, w: r.w, h: r.h }, share: weightOf(g.cells[i]) / all })
    );
  });
  return { tiles, names };
};

// One row of the compact list: the name, then the move in its own ink.
const MoverRow: React.FC<{ cell: HeatmapCell; unit: string }> = ({ cell, unit }) => (
  <div className="flex items-center justify-between gap-2 text-xs">
    <span className="min-w-0 truncate font-medium text-[var(--ds-ink)]">{cell.label}</span>
    <span className="shrink-0 font-semibold tabular-nums" style={{ color: !cell.value ? NEUTRAL : cell.value > 0 ? BULL : BEAR }}>
      {isValue(cell.value) ? signed(cell.value, unit) : '—'}
    </span>
  </div>
);

const TreeMap: React.FC<{ groups: HeatmapGroup[]; unit: string; label: string }> = ({ groups, unit, label }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const [picked, setPicked] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const width = size.width;
  const height = width ? Math.round(width < 480 ? Math.min(460, width * 1.1) : Math.min(480, Math.max(240, width * 0.56))) : 280;
  const { tiles, names } = useMemo(() => (width > 0 ? layOut(groups, width, height) : { tiles: [], names: [] }), [groups, width, height]);
  const reach = useMemo(() => reachOf(groups.flatMap((g) => g.cells)), [groups]);
  const sized = groups.some((g) => g.cells.some((c) => isValue(c.weight)));
  const read = tiles.find((t) => t.key === (over ?? picked));
  const href = read?.cell.href ? safeHref(read.cell.href) : undefined;

  return (
    <div className="px-3 pb-3">
      <div ref={attach} role="group" aria-label={label} className="relative w-full" style={{ height }} onPointerLeave={() => setOver(null)}>
        {names.map(({ name, rect }) => (
          <div key={name} className={cn(OVERLINE, 'pointer-events-none absolute truncate')} style={{ left: rect.x, top: rect.y + 1, width: Math.max(0, rect.w - GAP * 2) }}>
            {name}
          </div>
        ))}
        {tiles.map(({ cell, key, rect, share }) => {
          const w = Math.max(0, rect.w - GAP);
          const h = Math.max(0, rect.h - GAP);
          const big = Math.min(w / 4.4, h / 3.2);
          const type = Math.max(10, Math.min(18, big));
          const said = `${cell.label}${isValue(cell.value) ? `, ${signed(cell.value, unit)}` : ''}${cell.sub ? `, ${cell.sub}` : ''}`;
          return (
            <button
              key={key}
              type="button"
              data-tile=""
              aria-pressed={picked === key}
              aria-label={sized ? `${said}, ${(share * 100).toFixed(1)}% of the map` : said}
              onClick={() => setPicked((p) => (p === key ? null : key))}
              onPointerEnter={(e) => e.pointerType !== 'touch' && setOver(key)}
              onFocus={() => setOver(key)}
              onBlur={() => setOver(null)}
              className={cn(
                'absolute flex flex-col items-start justify-between overflow-hidden rounded-[var(--ds-radius-sm)] p-1.5 text-left text-[var(--ds-ink)] transition-[background-color,box-shadow] duration-[var(--ds-motion-medium)] motion-reduce:transition-none',
                read?.key === key && 'shadow-[inset_0_0_0_1.5px_var(--ds-ink)]',
                FOCUS_RING_FLUSH
              )}
              style={{ left: rect.x, top: rect.y, width: w, height: h, backgroundColor: tintOf(cell.value, reach) }}
            >
              {w >= 34 && h >= 22 && (
                <span className="block w-full truncate font-semibold leading-tight" style={{ fontSize: type }}>
                  {cell.label}
                </span>
              )}
              {w >= 48 && h >= 40 && isValue(cell.value) && (
                <span className="block w-full truncate font-medium leading-tight tabular-nums" style={{ fontSize: Math.max(10, type * 0.8) }}>
                  {signed(cell.value, unit)}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="flex min-h-8 items-center justify-between gap-3 pt-2 text-[11px] text-[var(--ds-muted)] coarse:min-h-11" aria-live="polite">
        {read ? (
          <>
            <span className="min-w-0 truncate">
              <span className="font-semibold text-[var(--ds-ink)]">{read.cell.label}</span>
              {isValue(read.cell.value) && <span className="ml-1.5 font-semibold tabular-nums text-[var(--ds-ink)]">{signed(read.cell.value, unit)}</span>}
              {read.cell.sub && <span className="ml-1.5">{read.cell.sub}</span>}
              {sized && <span className="ml-1.5 tabular-nums">{(read.share * 100).toFixed(1)}% of the map</span>}
            </span>
            {href && (
              <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 font-semibold text-[var(--ds-ink)] underline-offset-2 hover:underline coarse:min-h-11">
                Open
                <ExternalLink aria-hidden="true" className="size-3" />
              </a>
            )}
          </>
        ) : (
          <>
            <span>{sized ? 'Size is weight, tint is change' : 'Tint is change'}</span>
            <span className="flex shrink-0 items-center gap-1.5 tabular-nums" aria-hidden="true">
              {signed(-reach, unit)}
              <span className="flex h-2 w-20 overflow-hidden rounded-full">
                {[-1, -0.5, 0, 0.5, 1].map((k) => (
                  <span key={k} className="flex-1" style={{ backgroundColor: tintOf(k * reach, reach) }} />
                ))}
              </span>
              {signed(reach, unit)}
            </span>
          </>
        )}
      </div>
    </div>
  );
};

export const HeatmapCard: React.FC<{ data: HeatmapArtifact }> = ({ data }) => {
  const compact = useCompact();
  const unit = data.unit ?? '%';
  const groups = useMemo<HeatmapGroup[]>(
    () => (data.groups?.length ? data.groups : data.cells?.length ? [{ cells: data.cells }] : []).filter((g) => g.cells?.length),
    [data.groups, data.cells]
  );
  if (!groups.length) return null;

  const header =
    data.title || data.subtitle ? (
      <>
        {data.title && <SurfaceTitle>{data.title}</SurfaceTitle>}
        {data.subtitle && <SurfaceSubtitle>{data.subtitle}</SurfaceSubtitle>}
      </>
    ) : undefined;

  if (compact) {
    const valued = flatten(data).filter((c) => isValue(c.value)).sort((a, b) => (b.value as number) - (a.value as number));
    const top = valued.slice(0, 3);
    // The other end of the list, never repeating the first (a small map is one column).
    const bottom = valued.slice(Math.max(top.length, valued.length - 3)).reverse();
    return (
      <Surface header={header}>
        {valued.length ? (
          <div className={cn('grid divide-x divide-[var(--ds-hairline-soft)] pb-2.5', bottom.length ? 'grid-cols-2' : 'grid-cols-1', !header && 'pt-2.5')}>
            {[
              { name: 'Top', list: top },
              { name: 'Bottom', list: bottom }
            ]
              .filter((c) => c.list.length)
              .map(({ name, list }) => (
                <div key={name} className="min-w-0 space-y-1 px-3">
                  <div className={OVERLINE}>{name}</div>
                  {list.map((c, i) => (
                    <MoverRow key={i} cell={c} unit={unit} />
                  ))}
                </div>
              ))}
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5 px-3 pb-2.5">
            {flatten(data)
              .slice(0, 6)
              .map((c, i) => (
                <span key={i} className="rounded-full bg-[var(--ds-well-strong)] px-2 py-0.5 text-[11px] font-medium text-[var(--ds-ink)]">
                  {c.label}
                </span>
              ))}
          </div>
        )}
      </Surface>
    );
  }

  return (
    <Surface header={header} footer={data.caption ? <div className="text-[11px] text-[var(--ds-muted)]">{data.caption}</div> : undefined}>
      {!header && <div className="pt-3" />}
      <TreeMap groups={groups} unit={unit} label={data.title ?? 'Map'} />
    </Surface>
  );
};
