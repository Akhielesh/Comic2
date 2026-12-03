import { describe, expect, it } from 'vitest';
import { DP_MAX, pageNumberOf, solveOrder, type JoinScores, type OrderPage } from './order';

/** Pages 1..n in story order: page k ends mid-sentence when `mid` says so and the next starts mid-sentence then. */
const story = (n: number, mid: (k: number) => boolean = () => true): OrderPage[] =>
  Array.from({ length: n }, (_, k) => ({ photoId: `p${k + 1}`, startsMid: k > 0 && mid(k - 1), endsMid: k < n - 1 && mid(k) }));

/** Scores that know the story: k → k+1 is strong, everything else weak. */
const truthScores = (pages: OrderPage[], skip?: number): JoinScores => {
  const out: JoinScores = {};
  for (const a of pages) {
    out[a.photoId] = {};
    for (const b of pages) {
      if (a === b) continue;
      const ka = Number(a.photoId.slice(1));
      const kb = Number(b.photoId.slice(1));
      out[a.photoId][b.photoId] = kb === ka + 1 && ka !== skip ? 0.95 : 0.05;
    }
  }
  return out;
};

const withRanks = (pages: OrderPage[], order: number[]): OrderPage[] => order.map((k, rank) => ({ ...pages[k], captureRank: rank }));

describe('solveOrder', () => {
  it('puts a book photographed last page first back in order', () => {
    const pages = story(7);
    const shot = withRanks(pages, [6, 5, 4, 3, 2, 1, 0]);
    const out = solveOrder(shot, truthScores(pages));
    expect(out.order).toEqual(pages.map((p) => p.photoId));
    expect(out.how).toBe('writing');
    expect(out.gaps).toEqual([]);
  });

  it('puts shuffled photos back in order, deterministically', () => {
    const pages = story(9);
    const shot = withRanks(pages, [3, 7, 0, 5, 8, 1, 6, 2, 4]);
    const a = solveOrder(shot, truthScores(pages));
    const b = solveOrder(shot, truthScores(pages));
    expect(a.order).toEqual(pages.map((p) => p.photoId));
    expect(b).toEqual(a);
  });

  it('marks a gap where a sentence breaks off and no page continues it', () => {
    // Page 6 ends mid-sentence; the page after it is missing, so page 7 starts a new sentence.
    const pages = story(7).map((p, i) => (i === 0 ? { ...p, repeatsTitle: true } : i === 6 ? { ...p, startsMid: false } : p));
    const out = solveOrder(withRanks(pages, [6, 5, 4, 3, 2, 1, 0]), truthScores(pages, 6));
    expect(out.order).toEqual(pages.map((p) => p.photoId));
    expect(out.gaps).toEqual([5]);
  });

  it('keeps the two halves of a spread together, left then right', () => {
    const pages = story(4);
    pages[1] = { ...pages[1], spread: { key: 'r1', half: 'left' } };
    pages[2] = { ...pages[2], spread: { key: 'r1', half: 'right' } };
    // The right half was sent first and the scores would rather split them: the halves still go left, right.
    const scores = truthScores(pages);
    scores.p1.p3 = 0.99;
    const out = solveOrder(withRanks(pages, [2, 1, 0, 3]), scores);
    const i = out.order.indexOf('p2');
    expect(out.order[i + 1]).toBe('p3');
  });

  it('"The End" closes the book after the story, even photographed first', () => {
    const pages = story(5).map((p, i) => (i === 4 ? { ...p, startsMid: false, endsBook: true } : p));
    const out = solveOrder(withRanks(pages, [4, 0, 1, 2, 3]), truthScores(pages, 4));
    expect(out.order).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
  });

  it('opens with the title page and ends with the blank ones', () => {
    const pages = story(5).map((p, i) => (i === 0 ? { ...p, repeatsTitle: true } : p));
    const blank: OrderPage = { photoId: 'blank', startsMid: false, endsMid: false, blank: true, captureRank: 0 };
    const shot = [blank, ...withRanks(pages, [4, 3, 2, 1, 0]).map((p) => ({ ...p, captureRank: (p.captureRank ?? 0) + 1 }))];
    const out = solveOrder(shot, truthScores(pages));
    expect(out.order[0]).toBe('p1');
    expect(out.joins.p1).toBe('title');
    expect(out.order[out.order.length - 1]).toBe('blank');
    expect(out.joins.blank).toBe('blank_last');
  });

  it('page numbers on every page decide, and a skipped number is a missing page', () => {
    const pages = story(5).map((p, i) => ({ ...p, pageNumberSeen: String(i < 3 ? i + 1 : i + 2) }));
    const out = solveOrder(withRanks(pages, [4, 2, 0, 1, 3]), null);
    expect(out.how).toBe('page_numbers');
    expect(out.order).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
    expect(out.gaps).toEqual([2]);
    expect(out.joins.p2).toBe('page_number');
  });

  it('without the call: capture order, reversed when the cues say so', () => {
    const pages = story(6);
    const forward = solveOrder(withRanks(pages, [0, 1, 2, 3, 4, 5]), null);
    expect(forward.how).toBe('capture');
    expect(forward.order).toEqual(pages.map((p) => p.photoId));
    const backward = solveOrder(withRanks(pages, [5, 4, 3, 2, 1, 0]), null);
    expect(backward.how).toBe('capture_reversed');
    expect(backward.order).toEqual(pages.map((p) => p.photoId));
  });

  it('beyond the exact search, greedy plus 2-opt still finds the story', () => {
    const n = DP_MAX + 6;
    const pages = story(n);
    const shot = withRanks(pages, Array.from({ length: n }, (_, i) => (i * 7) % n));
    const out = solveOrder(shot, truthScores(pages));
    expect(out.order).toEqual(pages.map((p) => p.photoId));
  });

  it('always returns a permutation of the pages', () => {
    const pages = story(8);
    for (let seed = 1; seed < 20; seed += 1) {
      const order = pages.map((_, i) => i).sort((a, b) => ((a * 31 + seed * 17) % 11) - ((b * 31 + seed * 17) % 11));
      const scores: JoinScores = {};
      for (const a of pages) scores[a.photoId] = Object.fromEntries(pages.filter((b) => b !== a).map((b, j) => [b.photoId, ((j * seed) % 10) / 10]));
      const out = solveOrder(withRanks(pages, order), scores);
      expect([...out.order].sort()).toEqual(pages.map((p) => p.photoId).sort());
    }
  });

  it('reads page numbers as written', () => {
    expect(pageNumberOf('3')).toBe(3);
    expect(pageNumberOf('page 12')).toBe(12);
    expect(pageNumberOf('iv')).toBe(4);
    expect(pageNumberOf('the end')).toBeNull();
    expect(pageNumberOf(undefined)).toBeNull();
  });
});
