// How several cards of one answer share the room. Small cards stand beside each other when each has the width it needs;
// big ones follow each other down the page; and only a set too long for either becomes a row to swipe.

/** `glance`: the short version. `card`: a full card that reads well in a narrow column. `wide`: one that needs it all. */
export type CardSize = 'glance' | 'card' | 'wide';

/** The least width each size reads well at, in px. */
export const CARD_MIN: Record<CardSize, number> = { glance: 256, card: 320, wide: Infinity };
/** What a row of each costs in height. Two full rows, or four short ones, is as far as a set may push the answer down. */
const COST: Record<CardSize, number> = { glance: 2, card: 4, wide: 4 };
const BUDGET = 8;
export const CARD_GAP = 12;
/** Cards in a row that end within this many px of each other are drawn to one line. Past it the shorter one would be a box with a hole. */
const EVEN_WITHIN = 48;

export type CardSetLayout = { kind: 'rows'; rows: number[][] } | { kind: 'swipe' };

/** Lays out cards in reading order for a set this wide. An unmeasured set (0) is laid out as a column. */
export const layoutCards = (sizes: readonly CardSize[], width: number): CardSetLayout => {
  const rows: number[][] = [];
  let cost = 0;
  for (let i = 0; i < sizes.length; ) {
    if (sizes[i] === 'wide' || width <= 0) {
      rows.push([i]);
      cost += COST[sizes[i]];
      i += 1;
      continue;
    }
    // A run of small cards: as many to a row as fit, shared out evenly (four are two and two, not three and one).
    let end = i;
    while (end < sizes.length && sizes[end] !== 'wide') end += 1;
    const run = sizes.slice(i, end);
    const min = Math.max(...run.map((s) => CARD_MIN[s]));
    const fit = Math.min(4, Math.max(1, Math.floor((width + CARD_GAP) / (min + CARD_GAP))));
    const count = Math.ceil(run.length / fit);
    const per = Math.ceil(run.length / count);
    for (let at = i; at < end; at += per) {
      const row = Array.from({ length: Math.min(per, end - at) }, (_, k) => at + k);
      rows.push(row);
      cost += Math.max(...row.map((k) => COST[sizes[k]]));
    }
    i = end;
  }
  return cost <= BUDGET ? { kind: 'rows', rows } : { kind: 'swipe' };
};

/** Which cards of these rows to stretch to their row's height, from the heights they take on their own. */
export const evenCards = (rows: readonly (readonly number[])[], heights: readonly number[]): number[] =>
  rows.flatMap((row) => {
    const tall = row.map((i) => heights[i] ?? 0);
    return Math.max(...tall) - Math.min(...tall) <= EVEN_WITHIN ? [...row] : [];
  });
