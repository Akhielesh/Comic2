// The Style page's wall of the comic's own pictures (cover and pages): one tight rectangle where every picture keeps its
// own shape and is shown whole. The first picture stands tall on the left, the rest sit in rows beside it; with no lead
// (or when that fills the room better) they are rows across. Pure numbers, so the sizes are known before a picture loads.

export interface MosaicTile {
  /** Which picture (its place in the list given). */
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Mosaic {
  width: number;
  height: number;
  tiles: MosaicTile[];
}

export interface MosaicRoom {
  width: number;
  height: number;
  gap: number;
  /** No picture is drawn narrower than this. */
  minTile: number;
}

/** Items shared over `rows`, as even as they go, the longer rows last (a row of three small under a row of two). */
const spread = (count: number, rows: number): number[] => {
  const base = Math.floor(count / rows);
  const extra = count % rows;
  return Array.from({ length: rows }, (_, i) => base + (i >= rows - extra ? 1 : 0));
};

interface Plan {
  /** 0 for rows alone. */
  lead: number;
  /** Aspects of the pictures in each row. */
  rows: number[][];
}

/** The plan at the largest size the room takes. A block's height grows straight with its width, so both ends solve. */
const fit = (plan: Plan, room: MosaicRoom): Mosaic | null => {
  const { gap } = room;
  const sums = plan.rows.map((r) => r.reduce((a, b) => a + b, 0));
  // The rows' height for a width r: slope * r + base.
  const slope = sums.reduce((a, s) => a + 1 / s, 0);
  const base = gap * (plan.rows.length - 1) - plan.rows.reduce((a, r, i) => a + ((r.length - 1) * gap) / sums[i], 0);
  const side = plan.lead > 0 ? gap : 0;
  const rowsAtWidth = (room.width - side - plan.lead * base) / (1 + plan.lead * slope);
  const rowsAtHeight = (room.height - base) / slope;
  const r = Math.min(rowsAtWidth, rowsAtHeight);
  if (!(r > 0)) return null;
  const height = slope * r + base;
  const leadW = plan.lead * height;
  const tiles: MosaicTile[] = [];
  let index = 0;
  if (plan.lead > 0) tiles.push({ index: index++, x: 0, y: 0, w: leadW, h: height });
  let y = 0;
  for (const [i, row] of plan.rows.entries()) {
    const h = (r - (row.length - 1) * gap) / sums[i];
    let x = plan.lead > 0 ? leadW + gap : 0;
    for (const a of row) {
      const w = a * h;
      if (w < room.minTile) return null;
      tiles.push({ index: index++, x, y, w, h });
      x += w + gap;
    }
    y += h + gap;
  }
  return { width: leadW + side + r, height, tiles };
};

/**
 * The best wall for these pictures (aspects = width / height, the lead first): the one that fills most of the room, a
 * little in favour of a tall lead, of showing more pictures and of leaving none out. Never crops, never overflows the
 * room, and leaves pictures out from the end of the list rather than drawing them too small to read.
 */
export const mosaicLayout = (aspects: readonly number[], room: MosaicRoom): Mosaic | null => {
  const list = aspects.map((a) => (Number.isFinite(a) && a > 0 ? Math.min(5, Math.max(0.2, a)) : 0.8));
  if (!list.length || !(room.width > 0) || !(room.height > 0)) return null;
  if (list.length === 1) {
    const w = Math.min(room.width, room.height * list[0]);
    return { width: w, height: w / list[0], tiles: [{ index: 0, x: 0, y: 0, w, h: w / list[0] }] };
  }
  let best: { score: number; mosaic: Mosaic } | null = null;
  const consider = (plan: Plan, count: number) => {
    const mosaic = fit(plan, room);
    if (!mosaic) return;
    const filled = (mosaic.width * mosaic.height) / (room.width * room.height);
    const score = filled + 0.12 * Math.min(1, count / 8) + (count === list.length ? 0.12 : 0) - (plan.lead > 0 ? 0 : 0.15);
    if (!best || score > best.score + 1e-6) best = { score, mosaic };
  };
  const rowsOf = (from: number, count: number, rows: number): number[][] => {
    let at = from;
    return spread(count, rows).map((n) => list.slice(at, (at += n)));
  };
  const most = Math.min(list.length, 13);
  for (let shown = 2; shown <= most; shown += 1) {
    for (let rows = 1; rows <= 4; rows += 1) {
      if (rows <= shown - 1) consider({ lead: list[0], rows: rowsOf(1, shown - 1, rows) }, shown);
      if (rows <= shown) consider({ lead: 0, rows: rowsOf(0, shown, rows) }, shown);
    }
  }
  if (best) return (best as { mosaic: Mosaic }).mosaic;
  return mosaicLayout(list.slice(0, 1), room);
};
