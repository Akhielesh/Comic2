import React, { useMemo, useRef, useState } from 'react';
import type { HeatmapArtifact, HeatmapCell, HeatmapGroup } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { Icon } from '../../icons';
import { FOCUS_RING_FLUSH, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE } from '../studioDesign';
import { BEAR, BULL, Glance, GlanceMeta, Surface, SurfaceBody, SurfaceTitle, safeHref, useCompact, useMeasure, useWidgetView } from './kit';
import { labelWidth } from './kit/scale';
import { MissingLine, QuietLink, useStamp } from './MarketParts';
import { NAME_ROOM, groupMoves, groupsOf, isMoves, isSized, layOut, mapSentence, reachOf, towards, valueText } from './markets/mapWords';
import { plainName } from './markets/model';
import { MoveRows, Part, compose, finite, sentenceCase } from './markets/parts';

// A market map: a tile's area is what the source says it is worth, its tint is how far it moved, and its sign is always
// written, so rise and fall are never told by colour alone.
//  - compact: how many rose, which group did best and worst, and the groups themselves as one small map.
//  - detailed: the whole map. A group opens into the full width, a tile reads out under the map, all can be one size so
//    the small ones are seen, and the groups and the largest moves stand on one scale below.

const GAP = 2;
/** A label's width, a little over: half-bold letters are wider than the chart's own, and a cut "C…" says less than an arrow. */
const wide = (text: string, size: number): number => (labelWidth(text) * size * 1.12) / 10;

const tintOf = (value: number | undefined, reach: number): string => {
  if (!finite(value)) return 'var(--ds-well-strong)';
  const strength = Math.min(1, Math.abs(value) / reach);
  if (strength < 0.02) return 'var(--ds-well-strong)';
  return `color-mix(in srgb, ${value > 0 ? BULL : BEAR} ${Math.round(10 + strength * 42)}%, var(--ds-surface))`;
};

const nameOf = (c: HeatmapCell): string => (c.name ? plainName(c.name) : c.label);
const readOut = (c: HeatmapCell, unit: string): string => [c.name && c.name !== c.label ? `${plainName(c.name)} (${c.label})` : c.label, finite(c.value) ? valueText(c.value, unit) : 'move not known', c.sub].filter(Boolean).join(', ');

interface MapProps {
  groups: readonly HeatmapGroup[];
  unit: string;
  sized: boolean;
  label: string;
  height: (width: number) => number;
  only?: number | null;
  /** What the pointer or the arrow keys are on. */
  over: string | null;
  setOver: (key: string | null) => void;
  picked?: string | null;
  onPick: (key: string) => void;
  onGroup?: (index: number) => void;
  /** The words of a tile, where they are not a cell's own. */
  say?: (c: HeatmapCell) => string;
}

const TileMap: React.FC<MapProps> = ({ groups, unit, sized, label, height, only = null, over, setOver, picked = null, onPick, onGroup, say }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const root = useRef<HTMLDivElement | null>(null);
  const [home, setHome] = useState<string | null>(null);
  const width = size.width || 640;
  const H = Math.round(height(width));
  const { tiles, names } = useMemo(() => layOut(groups, sized, width, H, only), [groups, sized, width, H, only]);
  const reach = useMemo(() => reachOf(groups.flatMap((g) => g.cells)), [groups]);
  const stop = tiles.some((t) => t.key === home) ? home : tiles[0]?.key;
  return (
    <div
      ref={(el) => { root.current = el; attach(el); }}
      dir="ltr"
      role="group"
      aria-label={label}
      className="relative w-full"
      style={{ height: H }}
      onPointerLeave={() => setOver(null)}
      onKeyDown={(e) => {
        const at = (e.target as HTMLElement).dataset.tile;
        const next = at ? towards(tiles, at, e.key) : null;
        if (!next) return;
        e.preventDefault();
        setHome(next);
        root.current?.querySelector<HTMLElement>(`[data-tile="${next}"]`)?.focus();
      }}
    >
      {names.map(({ index, name, rect }) => {
        const style = { left: rect.x, top: rect.y, width: rect.w - GAP, height: NAME_ROOM };
        const look = cn('absolute flex items-center gap-1 px-0.5 text-start', WIDGET_CAPTION_SIZE, 'font-semibold');
        return onGroup ? (
          <button key={index} type="button" onClick={() => onGroup(index)} aria-label={`Open ${name}`} className={cn(look, 'can-hover:hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING_FLUSH)} style={style}>
            <span className="min-w-0 truncate">{name}</span>
            {rect.w > 90 ? <Icon name="chevron-right" size={12} className="shrink-0 text-[var(--ds-muted)]" /> : null}
          </button>
        ) : <span key={index} className={look} style={style}><span className="truncate">{name}</span></span>;
      })}
      {tiles.map(({ cell, key, rect }) => {
        const w = Math.max(0, rect.w - GAP);
        const h = Math.max(0, rect.h - GAP);
        const text = finite(cell.value) ? valueText(cell.value, unit) : 'Not known';
        const big = Math.round(Math.max(12, Math.min(20, Math.min(w / 4.6, h / 3))));
        const roomFor = (t: string, px: number) => wide(t, px) + 12 <= w;
        // The full name where it fits, else the short one, else only which way it went.
        const long = cell.name && roomFor(nameOf(cell), big) && h >= big * 2.6 ? nameOf(cell) : cell.label;
        const titled = h >= 20 && (roomFor(long, big) || roomFor(long, 12) || (w >= 72 && h >= 20));
        const type = roomFor(long, big) ? big : 12;
        const valued = titled && h >= type * 1.25 + 22 && roomFor(text, 12);
        return (
          <button
            key={key}
            type="button"
            data-tile={key}
            data-on={over === key || picked === key || undefined}
            tabIndex={key === stop ? 0 : -1}
            aria-pressed={picked === null && !onGroup ? undefined : picked === key}
            aria-label={say ? say(cell) : readOut(cell, unit)}
            onClick={() => { setHome(key); onPick(key); }}
            onPointerEnter={(e) => e.pointerType !== 'touch' && setOver(key)}
            onFocus={() => { setHome(key); setOver(key); }}
            onBlur={() => setOver(null)}
            className={cn('mk-tile', FOCUS_RING_FLUSH)}
            style={{ left: rect.x, top: rect.y, width: w, height: h, backgroundColor: tintOf(cell.value, reach) }}
          >
            {titled ? (
              <span className="absolute inset-x-1.5 top-1 truncate font-semibold" style={{ fontSize: type, lineHeight: 1.25 }}>{long}</span>
            ) : w >= 14 && h >= 14 && cell.value ? (
              <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center"><Icon name={cell.value > 0 ? 'chevron-up' : 'chevron-down'} size={12} /></span>
            ) : null}
            {/* A name alone would leave the way it went to the colour. */}
            {titled && !valued && cell.value && h >= 34 ? <span aria-hidden="true" className="absolute bottom-1 left-1.5"><Icon name={cell.value > 0 ? 'chevron-up' : 'chevron-down'} size={12} /></span> : null}
            {valued ? <span className="absolute inset-x-1.5 truncate tabular-nums" style={{ top: 4 + type * 1.25, fontSize: Math.max(12, type * 0.8), lineHeight: 1.3 }}>{text}</span> : null}
          </button>
        );
      })}
    </div>
  );
};

/** What the tints stand for, with figures at both ends and what has none. */
const Legend: React.FC<{ reach: number; unit: string; blank: boolean }> = ({ reach, unit, blank }) => (
  <span className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums', WIDGET_CAPTION)}>
    <span className="flex items-center gap-1.5">
      {valueText(-reach, unit)}
      <span aria-hidden="true" className="flex h-2.5 w-24 gap-px overflow-hidden rounded-[var(--ds-radius-sm)]">
        {[-1, -0.5, 0, 0.5, 1].map((k) => <span key={k} className="flex-1" style={{ backgroundColor: tintOf(k * reach, reach) }} />)}
      </span>
      {valueText(reach, unit)}
    </span>
    {blank ? <span>Grey: no move, or not known</span> : null}
  </span>
);

/** `brief` is the map inside a dashboard: the map alone, without the lists under it. */
export const HeatmapCard: React.FC<{ data: HeatmapArtifact; brief?: boolean }> = ({ data, brief = false }) => {
  const compact = useCompact();
  const unit = data.unit ?? '%';
  const stamp = useStamp(data.stamp);
  const groups = useMemo(() => groupsOf(data), [data]);
  const hasSizes = useMemo(() => isSized(groups), [groups]);
  const [even, setEven] = useWidgetView('even', false);
  const [open, setOpen] = useWidgetView<number | null>('group', null);
  const [over, setOver] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const sized = hasSizes && (compact || !even);
  const moves = useMemo(() => groupMoves(groups, hasSizes), [groups, hasSizes]);
  const named = moves.filter((g) => g.name && finite(g.value));
  // One small map: the groups when there are several, else the largest of the list.
  const small = useMemo((): HeatmapGroup[] => {
    if (named.length > 2) return [{ cells: named.map((g) => ({ label: g.name, value: g.value, weight: g.weight, sub: `${g.rose} of ${g.count} rose` })) }];
    const cells = groups.flatMap((g) => g.cells);
    return [{ cells: (hasSizes ? [...cells].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0)) : cells).slice(0, 12) }];
  }, [named, groups, hasSizes]);
  if (!groups.length) return data.missing?.length ? <Surface tone="plain"><SurfaceBody className="pt-[var(--widget-pad)]"><SurfaceTitle>{data.title ?? 'Market map'}</SurfaceTitle><MissingLine names={data.missing} /></SurfaceBody></Surface> : null;

  const title = data.title ?? 'Market map';
  const say = mapSentence(groups, unit, hasSizes);
  const size = !hasSizes ? null : data.sizedBy ? `The larger the tile, the higher the ${data.sizedBy}` : 'No source is given for the tile sizes';
  const average = named.length > 2 ? `A group’s move is the average of the ones shown${hasSizes ? `. Those with a ${data.sizedBy ? `higher ${data.sizedBy}` : 'larger tile'} count more` : ''}` : null;
  const cellAt = (key: string | null, from: readonly HeatmapGroup[]): HeatmapCell | undefined => {
    if (!key) return undefined;
    const [g, c] = key.split(':').map(Number);
    return from[g]?.cells[c];
  };

  if (compact) {
    const read = cellAt(over ?? picked, small);
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <SurfaceTitle>{title}</SurfaceTitle>
          {/* The words of a tile take the sentence's place, in its room. */}
          <p className={cn('relative m-0 mb-2 mt-0.5', WIDGET_BODY)}>
            <span className={read ? 'invisible' : undefined}>{say}</span>
            {read ? <span aria-hidden="true" className="absolute inset-0">{readOut(read, unit)}</span> : null}
          </p>
          <TileMap groups={small} unit={unit} sized={hasSizes} label={title} height={(w) => (small[0].cells.length <= Math.max(3, Math.floor(w / 150)) && !hasSizes ? 64 : Math.min(168, Math.max(112, w * 0.36)))} over={over} setOver={setOver} picked={picked} onPick={(k) => setPicked((p) => (p === k ? null : k))} />
          <GlanceMeta items={[size, small[0].cells.length < groups.flatMap((g) => g.cells).length && named.length <= 2 ? `The ${small[0].cells.length} largest are shown` : null, ...stamp]} className="mt-1.5" />
          <MissingLine names={data.missing} />
        </SurfaceBody>
      </Surface>
    );
  }

  const only = open !== null && groups[open] && groups.length > 1 ? open : null;
  const inside = only === null ? groups : [groups[only]];
  const cells = inside.flatMap((g) => g.cells);
  const chosen = cellAt(over ?? picked, groups);
  const groupName = chosen && groups.length > 1 && only === null ? groups[Number((over ?? picked)!.split(':')[0])]?.name : undefined;
  const href = chosen?.href ? safeHref(chosen.href) : undefined;
  const total = groups.flatMap((g) => g.cells).reduce((s, c) => s + (c.weight ?? 0), 0);
  const share = chosen && hasSizes && chosen.weight && total ? `${((chosen.weight / total) * 100).toFixed(1)}% of the ${data.sizedBy ? `${data.sizedBy} shown` : 'map'}` : null;
  const valued = cells.filter((c) => finite(c.value));
  const order = [...valued].sort((a, b) => b.value! - a.value!);
  const rise = order.filter((c) => c.value! > 0).slice(0, 4);
  const fall = [...order].reverse().filter((c) => c.value! < 0).slice(0, 4);
  const goTo = (i: number | null) => { setPicked(null); setOver(null); setOpen(i); };
  const row = (c: HeatmapCell, i: number) => ({ id: `${c.label}:${i}`, name: nameOf(c), value: c.value!, text: valueText(c.value!, unit), detail: readOut(c, unit) });

  return (
    <Surface
      className="flex min-h-full flex-col"
      header={<SurfaceTitle>{title}</SurfaceTitle>}
      footer={brief ? undefined : <><MissingLine names={data.missing} /><GlanceMeta items={[...stamp, data.stamp ? null : data.caption]} />{average ? <p className={cn('m-0', WIDGET_CAPTION)}>{average}.</p> : null}</>}
    >
      <SurfaceBody className="flex flex-col gap-5">
        <div>
          <p className={cn('m-0', WIDGET_BODY)}>{only === null ? say : `${groups[only].name}: ${mapSentence(inside, unit, hasSizes).replace(/^./, (c) => c.toLowerCase())}`}</p>
          <div className="mb-2 mt-3 flex min-h-8 flex-wrap items-center justify-between gap-2">
            {only !== null ? (
              <Button size="sm" variant="outline" onClick={() => goTo(null)}><Icon name="arrow-left" size={16} />All groups</Button>
            ) : <p className={cn('m-0 min-w-0 shrink grow basis-56', WIDGET_CAPTION)}>{groups.length > 1 && groups.some((g) => g.name) ? 'Press a group’s name to open it, a tile to read it.' : 'Press a tile to read it.'}</p>}
            {hasSizes ? <Segmented<'real' | 'even'> size="sm" label="Tile size" value={even ? 'even' : 'real'} onChange={(v) => setEven(v === 'even')} options={[{ value: 'real', label: data.sizedBy ? sentenceCase(data.sizedBy) : 'Given size' }, { value: 'even', label: 'Same size' }]} /> : null}
          </div>
          <TileMap
            groups={groups} unit={unit} sized={sized} label={title} only={only} over={over} setOver={setOver} picked={picked}
            height={(w) => (cells.length <= 6 && !sized ? Math.ceil(cells.length / Math.max(2, Math.floor(w / 180))) * 88 : brief && cells.length <= 8 ? Math.min(240, Math.max(180, w * 0.3)) : only === null ? (w < 480 ? Math.min(520, w * 1.35) : Math.min(520, Math.max(320, w * 0.58))) : Math.min(360, Math.max(240, w * 0.45)))}
            onPick={(k) => setPicked((p) => (p === k ? null : k))}
            onGroup={goTo}
          />
          <div className="mt-2 flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1">
            {chosen ? (
              <>
                <p className={cn('m-0 min-w-0 shrink grow basis-56', WIDGET_BODY)}>
                  <span className="font-semibold">{readOut(chosen, unit)}</span>
                  {groupName ? <span className={MUTED}>{`, ${groupName}`}</span> : null}
                  {share ? <span className={MUTED}>{`, ${share}`}</span> : null}
                  {href ? <> <QuietLink href={href}>Open the source</QuietLink></> : null}
                </p>
                {isMoves(unit) ? <Button size="sm" variant="outline" onClick={() => compose(`How is ${nameOf(chosen)}${chosen.name && chosen.name !== chosen.label ? ` (${chosen.label})` : ''} doing?`)}>Ask about it</Button> : null}
              </>
            ) : (
              <>
                <Legend reach={reachOf(groups.flatMap((g) => g.cells))} unit={unit} blank={cells.some((c) => !c.value)} />
                <span className={WIDGET_CAPTION}>{sized ? size : 'All tiles are the same size'}</span>
              </>
            )}
          </div>
        </div>

        {brief ? null : <Glance>
          <div className="mk-split">
            {only === null && named.length > 1 ? (
              <Part title="Groups" className="row-span-2">
                <MoveRows onPick={(id) => goTo(Number(id))} rows={[...named].sort((a, b) => b.value! - a.value!).map((g) => ({ id: String(g.index), name: g.name, value: g.value!, text: valueText(g.value!, unit) }))} />
              </Part>
            ) : null}
            {isMoves(unit) && order.length > 3 ? (
              <>
                {rise.length ? <Part title="Rose the most"><MoveRows rows={rise.map(row)} /></Part> : null}
                {fall.length ? <Part title="Fell the most"><MoveRows rows={fall.map(row)} /></Part> : null}
              </>
            ) : null}
          </div>
        </Glance>}
      </SurfaceBody>
    </Surface>
  );
};
