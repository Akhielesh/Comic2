// The story order of a handmade book's pages, found from the writing. Pure and deterministic.
//
//   1. Deterministic cues first. Handwritten page numbers on every page decide it outright (a skipped number is a
//      missing page). Otherwise the page that repeats the title goes first, the page that says "The End" and then the
//      mostly blank pages go last, the two halves
//      of a photographed spread stay together (left, then right), and a page that ends mid-sentence wants a page that
//      starts mid-sentence after it.
//   2. Continuity scores (one cheap text-only call reads each page's first and last words and scores every join) are
//      blended with the cues. Without them (the call failed) the order is the capture order, reversed when the cues run
//      against it (photos taken last page first).
//   3. The best path: dynamic programming over subsets up to 16 pages (Held-Karp), greedy plus 2-opt beyond.
//   4. A gap is marked where the best join is weak and the sentence before it is unfinished: "A page may be missing".
//   5. The result is checked to be a permutation of the pages; anything else falls back to the capture order.

import type { JoinWhy } from './types.js';

export interface OrderPage {
  photoId: string;
  /** Capture order (a rank; photos without one keep their upload order). */
  captureRank?: number;
  /** The page number the child wrote, as read ("3", "iv"). */
  pageNumberSeen?: string;
  startsMid: boolean;
  endsMid: boolean;
  /** The page repeats the book's title (a title page). */
  repeatsTitle?: boolean;
  /** Few or no words. */
  blank?: boolean;
  /** The page says "The End". */
  endsBook?: boolean;
  /** One half of a photographed spread: the halves of one photo share a key. */
  spread?: { key: string; half: 'left' | 'right' };
}

/** score[from][to] in 0..1: how well `to` continues `from` (the continuity call's answer). */
export type JoinScores = Record<string, Record<string, number>>;

export interface OrderResult {
  /** Photo ids in story order. */
  order: string[];
  /** Indexes k: a page may be missing between order[k] and order[k + 1]. */
  gaps: number[];
  /** Why each page (but the first) follows the one before it; the first page's reason too. */
  joins: Record<string, JoinWhy>;
  how: 'page_numbers' | 'writing' | 'capture' | 'capture_reversed';
}

/** Below this, a join is weak. */
export const GAP_SCORE = 0.35;
/** Exact search up to this many pages. */
export const DP_MAX = 16;

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50 };
/** "3", "p. 3", "page 3", "iv" → 3 / 4; null when it is not a number. */
export const pageNumberOf = (seen: string | undefined): number | null => {
  const s = (seen ?? '').toLowerCase().replace(/^(?:page|pg\.?|p\.?)\s*/, '').trim();
  if (/^\d{1,3}$/.test(s)) return Number(s);
  if (/^[ivxl]{1,6}$/.test(s)) {
    let n = 0;
    for (let i = 0; i < s.length; i += 1) {
      const v = ROMAN[s[i]];
      const next = ROMAN[s[i + 1]] ?? 0;
      n += v < next ? -v : v;
    }
    return n > 0 ? n : null;
  }
  return null;
};

/** The cue score of `b` following `a` (0..1), from the sentence ends alone. */
const cueScore = (a: OrderPage, b: OrderPage): number => {
  if (a.endsMid && b.startsMid) return 0.85;
  if (!a.endsMid && !b.startsMid) return 0.55;
  if (a.endsMid && !b.startsMid) return 0.15;
  return 0.25; // a finished, b starts mid-sentence
};

const byCapture = (pages: OrderPage[]): OrderPage[] =>
  pages
    .map((p, i) => ({ p, i }))
    .sort((x, y) => (x.p.captureRank ?? Number.MAX_SAFE_INTEGER) - (y.p.captureRank ?? Number.MAX_SAFE_INTEGER) || x.i - y.i)
    .map((x) => x.p);

/** A node of the solve: one page, or the two halves of a spread (left then right). */
interface Node {
  ids: string[];
  first: OrderPage;
  last: OrderPage;
}

const nodesOf = (pages: OrderPage[]): Node[] => {
  const out: Node[] = [];
  const used = new Set<string>();
  for (const p of pages) {
    if (used.has(p.photoId)) continue;
    if (p.spread) {
      const twin = pages.find((q) => q !== p && !used.has(q.photoId) && q.spread?.key === p.spread!.key && q.spread.half !== p.spread!.half);
      if (twin) {
        const [l, r] = p.spread.half === 'left' ? [p, twin] : [twin, p];
        used.add(l.photoId);
        used.add(r.photoId);
        out.push({ ids: [l.photoId, r.photoId], first: l, last: r });
        continue;
      }
    }
    used.add(p.photoId);
    out.push({ ids: [p.photoId], first: p, last: p });
  }
  return out;
};

const pathScore = (path: number[], w: number[][]): number => {
  let s = 0;
  for (let k = 1; k < path.length; k += 1) s += w[path[k - 1]][path[k]];
  return s;
};

/** The best path through every node (Held-Karp), optionally from a fixed start. */
const solveExact = (n: number, w: number[][], start: number | null): number[] => {
  if (n <= 1) return n ? [0] : [];
  const full = 1 << n;
  const best = new Float64Array(full * n).fill(-Infinity);
  const from = new Int8Array(full * n).fill(-1);
  for (let i = 0; i < n; i += 1) if (start === null || i === start) best[(1 << i) * n + i] = 0;
  for (let mask = 1; mask < full; mask += 1) {
    for (let last = 0; last < n; last += 1) {
      const v = best[mask * n + last];
      if (v === -Infinity || !(mask & (1 << last))) continue;
      for (let next = 0; next < n; next += 1) {
        if (mask & (1 << next)) continue;
        const m2 = mask | (1 << next);
        const cand = v + w[last][next];
        // Ties go to the lower index: the same input always gives the same order.
        if (cand > best[m2 * n + next] + 1e-12) {
          best[m2 * n + next] = cand;
          from[m2 * n + next] = last;
        }
      }
    }
  }
  const all = full - 1;
  let end = 0;
  for (let i = 1; i < n; i += 1) if (best[all * n + i] > best[all * n + end] + 1e-12) end = i;
  const path: number[] = [];
  let mask = all;
  let cur = end;
  while (cur >= 0) {
    path.push(cur);
    const prev = from[mask * n + cur];
    mask &= ~(1 << cur);
    cur = prev;
  }
  return path.reverse();
};

/** Greedy from the best start, then 2-opt (segment reversals) until nothing improves. */
const solveGreedy = (n: number, w: number[][], start: number | null): number[] => {
  let bestPath: number[] = [];
  let bestScore = -Infinity;
  const starts = start === null ? Array.from({ length: n }, (_, i) => i) : [start];
  for (const s0 of starts) {
    const path = [s0];
    const used = new Set(path);
    while (path.length < n) {
      const last = path[path.length - 1];
      let pick = -1;
      for (let j = 0; j < n; j += 1) if (!used.has(j) && (pick < 0 || w[last][j] > w[last][pick] + 1e-12)) pick = j;
      path.push(pick);
      used.add(pick);
    }
    const sc = pathScore(path, w);
    if (sc > bestScore + 1e-12) {
      bestScore = sc;
      bestPath = path;
    }
  }
  let improved = true;
  for (let guard = 0; improved && guard < 200; guard += 1) {
    improved = false;
    for (let i = start === null ? 0 : 1; i < n - 1; i += 1) {
      for (let k = i + 1; k < n; k += 1) {
        const cand = [...bestPath.slice(0, i), ...bestPath.slice(i, k + 1).reverse(), ...bestPath.slice(k + 1)];
        const sc = pathScore(cand, w);
        if (sc > bestScore + 1e-9) {
          bestScore = sc;
          bestPath = cand;
          improved = true;
        }
      }
    }
  }
  return bestPath;
};

const isPermutation = (order: string[], pages: OrderPage[]): boolean =>
  order.length === pages.length && new Set(order).size === order.length && pages.every((p) => order.includes(p.photoId));

/**
 * The story order. `scores` is the continuity call's answer, or null when it did not run (one page, the call failed):
 * then the capture order stands, reversed when the cues say the photos were taken last page first.
 */
export function solveOrder(pages: OrderPage[], scores: JoinScores | null): OrderResult {
  const capture = byCapture(pages);
  const ids = capture.map((p) => p.photoId);
  const joinsOf = (order: string[], why: JoinWhy): Record<string, JoinWhy> => Object.fromEntries(order.map((id) => [id, why]));
  if (pages.length <= 1) return { order: ids, gaps: [], joins: joinsOf(ids, 'capture'), how: 'capture' };

  // 1. Page numbers on every page decide it (a skipped number is a missing page).
  const numbers = capture.map((p) => pageNumberOf(p.pageNumberSeen));
  if (numbers.every((n): n is number => n !== null) && new Set(numbers).size === numbers.length) {
    const sorted = capture.map((p, i) => ({ id: p.photoId, n: numbers[i] })).sort((a, b) => a.n - b.n);
    const order = sorted.map((x) => x.id);
    const gaps: number[] = [];
    for (let k = 0; k + 1 < sorted.length; k += 1) if (sorted[k + 1].n - sorted[k].n > 1) gaps.push(k);
    return { order, gaps, joins: joinsOf(order, 'page_number'), how: 'page_numbers' };
  }

  // 2. Blank pages go last (in capture order); the rest is solved as nodes (a spread's halves are one node).
  const story = capture.filter((p) => !p.blank && !p.endsBook);
  const ends = capture.filter((p) => !p.blank && p.endsBook);
  const blanks = capture.filter((p) => p.blank);
  const storyNodes = nodesOf(story);
  const n = storyNodes.length;
  // "The End" pages follow the solved story (they are nodes too, for their joins and gaps).
  const nodes = [...storyNodes, ...nodesOf(ends)];
  const captureIndex = new Map(ids.map((id, i) => [id, i]));
  const cue = (a: Node, b: Node) => cueScore(a.last, b.first);
  // With the call's answer, a join it did not rank is one it does not believe in (score 0); without it, cues alone.
  const joinScore = (a: Node, b: Node): number => {
    const c = cue(a, b);
    if (!scores) return c;
    const s = scores[a.last.photoId]?.[b.first.photoId];
    return 0.7 * (typeof s === 'number' && Number.isFinite(s) ? Math.min(1, Math.max(0, s)) : 0) + 0.3 * c;
  };
  const titleNode = storyNodes.findIndex((nd) => nd.first.repeatsTitle);
  const start = titleNode >= 0 ? titleNode : null;

  let path: number[];
  let how: OrderResult['how'];
  if (!scores) {
    // 3a. No continuity call: the capture order, or its reverse when the cues agree better with it.
    const fwd = storyNodes.map((_, i) => i);
    const rev = [...fwd].reverse();
    const score = (p: number[]) => p.reduce((s, x, k) => (k ? s + cue(nodes[p[k - 1]], nodes[x]) : s), 0);
    const reversed = score(rev) > score(fwd) + 1e-9;
    path = reversed ? rev : fwd;
    // A title page still opens the book.
    if (start !== null) path = [start, ...path.filter((x) => x !== start)];
    how = reversed ? 'capture_reversed' : 'capture';
  } else {
    // 3b. The best path through the blended join scores. A hair of capture order breaks ties (never decides).
    const w = storyNodes.map((a) =>
      storyNodes.map((b) => {
        if (a === b) return -1e6;
        const step = (captureIndex.get(b.first.photoId) ?? 0) - (captureIndex.get(a.last.photoId) ?? 0);
        return joinScore(a, b) + (Math.abs(step) === 1 ? 0.001 : 0);
      })
    );
    path = n <= DP_MAX ? solveExact(n, w, start) : solveGreedy(n, w, start);
    how = 'writing';
  }
  for (let i = n; i < nodes.length; i += 1) path.push(i);

  const order: string[] = [];
  const nodeAt: number[] = [];
  path.forEach((ni) => nodes[ni].ids.forEach((id) => {
    order.push(id);
    nodeAt.push(ni);
  }));
  blanks.forEach((b) => {
    order.push(b.photoId);
    nodeAt.push(-1);
  });
  if (!isPermutation(order, pages)) return { order: ids, gaps: [], joins: joinsOf(ids, 'capture'), how: 'capture' };

  // 4. Gaps and reasons.
  const gaps: number[] = [];
  const joins: Record<string, JoinWhy> = {};
  for (let k = 0; k < order.length; k += 1) {
    const id = order[k];
    const ni = nodeAt[k];
    if (ni < 0) {
      joins[id] = 'blank_last';
      continue;
    }
    if (k === 0) {
      joins[id] = start !== null && ni === start ? 'title' : how === 'writing' ? 'story' : 'capture';
      continue;
    }
    const pi = nodeAt[k - 1];
    if (pi === ni) {
      joins[id] = 'sentence';
      continue; // the right half of a spread
    }
    const a = nodes[pi];
    const b = nodes[ni];
    const s = joinScore(a, b);
    if (a.last.endsMid && s < GAP_SCORE) gaps.push(k - 1);
    joins[id] = a.last.endsMid && b.first.startsMid ? 'sentence' : how === 'writing' ? 'story' : 'capture';
  }
  return { order, gaps, joins, how };
}

/** The words of the continuity call for one page: its first and last `n` words. */
export const pageEnds = (words: string[], n = 30): { first: string; last: string } => ({
  first: words.slice(0, n).join(' '),
  last: words.slice(-n).join(' ')
});
