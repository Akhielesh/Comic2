// A market map in words and in rects: how many rose, which group did best, and where each tile goes. Pure.
import type { HeatmapArtifact, HeatmapCell, HeatmapGroup } from '../../../../apiTypes';
import { squarify, type Rect } from '../kit/treemap';
import { plainName } from './model';

const known = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const groupsOf = (data: HeatmapArtifact): HeatmapGroup[] =>
  (data.groups?.length ? data.groups : data.cells?.length ? [{ cells: data.cells }] : []).map((g) => ({ ...g, cells: (g.cells ?? []).filter((c) => c && c.label) })).filter((g) => g.cells.length);

/** Values are moves unless the map says it shows something else. */
export const isMoves = (unit: string): boolean => unit === '%' || /point/i.test(unit);

export const valueText = (v: number, unit: string): string => {
  const size = Math.abs(v);
  const text = `${size.toLocaleString(undefined, { minimumFractionDigits: isMoves(unit) && size < 100 ? 2 : 0, maximumFractionDigits: size >= 100 ? 0 : 2 })}${unit}`;
  return Number(size.toFixed(2)) === 0 ? text : isMoves(unit) ? `${v > 0 ? '+' : '-'}${text}` : `${v < 0 ? '-' : ''}${text}`;
};

const weightKnown = (c: HeatmapCell): boolean => known(c.weight) && c.weight > 0;
export const isSized = (groups: readonly HeatmapGroup[]): boolean => groups.some((g) => g.cells.some(weightKnown));

/** A tile without a weight on a map that has them is as small as the smallest one: it must stay on it. */
export const weigher = (groups: readonly HeatmapGroup[], sized: boolean): ((c: HeatmapCell) => number) => {
  const all = groups.flatMap((g) => g.cells).filter(weightKnown).map((c) => c.weight!);
  const least = all.length ? Math.min(...all) : 1;
  return (c) => (sized ? (weightKnown(c) ? c.weight! : least) : 1);
};

export interface GroupMove {
  name: string;
  index: number;
  count: number;
  rose: number;
  weight: number;
  /** The average of its tiles that have a value, by size when there are sizes. */
  value?: number;
}
export const groupMoves = (groups: readonly HeatmapGroup[], sized: boolean): GroupMove[] => {
  const weigh = weigher(groups, sized);
  return groups.map((g, index) => {
    const read = g.cells.filter((c) => known(c.value));
    const total = read.reduce((s, c) => s + weigh(c), 0);
    return {
      name: g.name ?? '',
      index,
      count: g.cells.length,
      rose: read.filter((c) => c.value! > 0).length,
      weight: g.cells.reduce((s, c) => s + weigh(c), 0),
      value: read.length ? read.reduce((s, c) => s + c.value! * weigh(c), 0) / total : undefined
    };
  });
};

const nameOf = (c: HeatmapCell): string => (c.name ? plainName(c.name) : c.label);
/** "16 of 24 rose. Health care did best, +1.85%. Energy did worst, -0.87%." */
export const mapSentence = (groups: readonly HeatmapGroup[], unit: string, sized: boolean): string => {
  const cells = groups.flatMap((g) => g.cells).filter((c) => known(c.value));
  if (!cells.length) return 'No values were found for these.';
  const order = [...cells].sort((a, b) => b.value! - a.value!);
  const [top, bottom] = [order[0], order[order.length - 1]];
  if (!isMoves(unit)) return order.length < 2 ? `${nameOf(top)}: ${valueText(top.value!, unit)}.` : `Highest is ${nameOf(top)} at ${valueText(top.value!, unit)}, lowest ${nameOf(bottom)} at ${valueText(bottom.value!, unit)}.`;
  const up = cells.filter((c) => c.value! > 0).length;
  const down = cells.filter((c) => c.value! < 0).length;
  const count = up === cells.length ? `All ${cells.length} rose.` : down === cells.length ? `All ${cells.length} fell.` : `${up} of ${cells.length} rose.`;
  const named = groupMoves(groups, sized).filter((g): g is GroupMove & { value: number } => Boolean(g.name) && known(g.value)).sort((a, b) => b.value - a.value);
  if (named.length > 2) return `${count} ${named[0].name} did best, ${valueText(named[0].value, unit)}. ${named[named.length - 1].name} did worst, ${valueText(named[named.length - 1].value, unit)}.`;
  const most = Math.abs(top.value!) >= Math.abs(bottom.value!) ? top : bottom;
  return cells.length === 1 ? `${nameOf(top)} ${top.value! > 0 ? 'rose' : top.value! < 0 ? 'fell' : 'did not move'}${top.value ? ` ${valueText(Math.abs(top.value), unit).replace('+', '')}` : ''}.` : `${count} ${nameOf(most)} moved the most, ${valueText(most.value!, unit)}.`;
};

/** The value the tints end at: the larger moves on the map, so a calm day and a wild one both show a difference. */
export const reachOf = (cells: readonly HeatmapCell[]): number => {
  const sizes = cells.map((c) => Math.abs(c.value ?? NaN)).filter(Number.isFinite).sort((a, b) => a - b);
  if (!sizes.length) return 1;
  const at = Math.max(sizes[Math.floor((sizes.length - 1) * 0.9)], 0.5);
  // A round end is a figure people can hold: 1, 2, 3, 5.
  const step = 10 ** Math.floor(Math.log10(at));
  return [1, 2, 3, 5, 10].map((k) => k * step).find((k) => k >= at * 0.95) ?? at;
};

export interface Tile {
  key: string;
  cell: HeatmapCell;
  group: number;
  rect: Rect;
  /** Of everything on the map, 0 to 1. */
  share: number;
}
export const NAME_ROOM = 24;
/** Groups share the box by the weight in them, then each group's tiles share what is left of it. */
export const layOut = (groups: readonly HeatmapGroup[], sized: boolean, width: number, height: number, only: number | null): { tiles: Tile[]; names: { index: number; name: string; rect: Rect }[] } => {
  const weigh = weigher(groups, sized);
  const totals = groups.map((g) => g.cells.reduce((s, c) => s + weigh(c), 0));
  const all = totals.reduce((a, b) => a + b, 0) || 1;
  const boxes = only === null ? squarify(totals, width, height) : groups.map((_, i) => (i === only ? { x: 0, y: 0, w: width, h: height } : { x: 0, y: 0, w: 0, h: 0 }));
  const tiles: Tile[] = [];
  const names: { index: number; name: string; rect: Rect }[] = [];
  groups.forEach((g, gi) => {
    const box = boxes[gi];
    if (box.w <= 0 || box.h <= 0) return;
    const named = only === null && Boolean(g.name) && groups.length > 1 && box.h > NAME_ROOM * 2 && box.w > 56;
    if (named) names.push({ index: gi, name: g.name!, rect: box });
    const top = named ? NAME_ROOM : 0;
    squarify(g.cells.map(weigh), box.w, box.h - top).forEach((r, i) => tiles.push({ key: `${gi}:${i}`, cell: g.cells[i], group: gi, rect: { x: box.x + r.x, y: box.y + top + r.y, w: r.w, h: r.h }, share: weigh(g.cells[i]) / all }));
  });
  return { tiles, names };
};

/** The tile the arrow points at: the nearest one that lies that way. */
export const towards = (tiles: readonly Tile[], from: string, key: string): string | null => {
  const [dx, dy] = key === 'ArrowRight' ? [1, 0] : key === 'ArrowLeft' ? [-1, 0] : key === 'ArrowDown' ? [0, 1] : key === 'ArrowUp' ? [0, -1] : [0, 0];
  const now = tiles.find((t) => t.key === from);
  if (!now || (!dx && !dy)) return null;
  const mid = (t: Tile) => [t.rect.x + t.rect.w / 2, t.rect.y + t.rect.h / 2];
  const [x, y] = mid(now);
  let best: { key: string; cost: number } | null = null;
  for (const t of tiles) {
    if (t.key === from) continue;
    const [tx, ty] = mid(t);
    const ahead = (tx - x) * dx + (ty - y) * dy;
    if (ahead <= 1) continue;
    const cost = ahead + Math.abs((tx - x) * dy + (ty - y) * dx) * 2;
    if (!best || cost < best.cost) best = { key: t.key, cost };
  }
  return best?.key ?? null;
};
