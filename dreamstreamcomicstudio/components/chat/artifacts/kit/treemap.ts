// Squarified treemap (Bruls, Huizing, van Wijk): every rect's area is its share of the whole, and each is as close to
// square as the row it lands in allows, so sizes can be compared and names fit.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How far from square the worst rect of a row is, for `areas` laid along a side of `side` px. */
const worst = (areas: number[], sum: number, side: number): number => {
  const s2 = side * side;
  const t2 = sum * sum;
  let bad = 0;
  for (const a of areas) bad = Math.max(bad, (s2 * a) / t2, t2 / (s2 * a));
  return bad;
};

/** One rect per weight, in the order given. Weights that are not above zero get an empty rect. */
export const squarify = (weights: readonly number[], w: number, h: number): Rect[] => {
  const out: Rect[] = weights.map(() => ({ x: 0, y: 0, w: 0, h: 0 }));
  const items = weights.map((weight, i) => ({ weight, i })).filter(({ weight }) => Number.isFinite(weight) && weight > 0);
  const total = items.reduce((sum, it) => sum + it.weight, 0);
  if (!(total > 0) || w <= 0 || h <= 0) return out;
  items.sort((a, b) => b.weight - a.weight || a.i - b.i);
  const scale = (w * h) / total;
  let free: Rect = { x: 0, y: 0, w, h };
  let at = 0;
  while (at < items.length) {
    const side = Math.min(free.w, free.h);
    const row: number[] = [];
    let sum = 0;
    while (at + row.length < items.length) {
      const area = items[at + row.length].weight * scale;
      if (row.length && worst([...row, area], sum + area, side) > worst(row, sum, side)) break;
      row.push(area);
      sum += area;
    }
    const wide = free.w >= free.h;
    const depth = sum / side;
    let along = 0;
    row.forEach((area, k) => {
      const length = area / depth;
      out[items[at + k].i] = wide ? { x: free.x, y: free.y + along, w: depth, h: length } : { x: free.x + along, y: free.y, w: length, h: depth };
      along += length;
    });
    free = wide ? { x: free.x + depth, y: free.y, w: free.w - depth, h: free.h } : { x: free.x, y: free.y + depth, w: free.w, h: free.h - depth };
    at += row.length;
  }
  return out;
};
