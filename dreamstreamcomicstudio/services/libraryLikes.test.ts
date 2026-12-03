// The Library's one like record per comic (services/libraryLikes.ts): a card from "earlier reading" and the same
// comic in the listing read and write one entry, so a like shows on every copy and a second tap undoes it.
import { describe, expect, it } from 'vitest';
import { flipLike, likeOf, seedLikes, settleLike, uniqueCards, withLike, type LikeMap } from './libraryLikes';

const empty: LikeMap = new Map();

describe('likeOf', () => {
  it('reads the map first, the card until the map has an entry', () => {
    const card = { id: 'a', isLiked: false, likesCount: 3 };
    expect(likeOf(empty, card)).toEqual({ liked: false, count: 3 });
    expect(likeOf(new Map([['a', { liked: true, count: 4 }]]), card)).toEqual({ liked: true, count: 4 });
  });

  it('never shows a negative, fractional or missing count', () => {
    expect(likeOf(empty, { id: 'a' })).toEqual({ liked: false, count: 0 });
    expect(likeOf(empty, { id: 'a', likesCount: -2 })).toEqual({ liked: false, count: 0 });
    expect(likeOf(empty, { id: 'a', likesCount: 2.7 })).toEqual({ liked: false, count: 2 });
    expect(likeOf(empty, { id: 'a', likesCount: Number.NaN })).toEqual({ liked: false, count: 0 });
  });
});

describe('seedLikes', () => {
  it('takes the server values of cards that arrive', () => {
    const map = seedLikes(empty, [{ id: 'a', isLiked: true, likesCount: 5 }, { id: 'b', likesCount: 1 }]);
    expect(map.get('a')).toEqual({ liked: true, count: 5 });
    expect(map.get('b')).toEqual({ liked: false, count: 1 });
  });

  it('keeps the optimistic value of a comic whose like is in flight', () => {
    const optimistic = withLike(empty, 'a', { liked: true, count: 6 });
    const map = seedLikes(optimistic, [{ id: 'a', isLiked: false, likesCount: 5 }], new Set(['a']));
    expect(map.get('a')).toEqual({ liked: true, count: 6 });
  });

  it('returns the same map when nothing changed (no re-render)', () => {
    const map = seedLikes(empty, [{ id: 'a', isLiked: true, likesCount: 5 }]);
    expect(seedLikes(map, [{ id: 'a', isLiked: true, likesCount: 5 }])).toBe(map);
    expect(seedLikes(map, [])).toBe(map);
  });

  it('never changes the map it was given', () => {
    const map = seedLikes(empty, [{ id: 'a', likesCount: 1 }]);
    seedLikes(map, [{ id: 'a', isLiked: true, likesCount: 2 }]);
    expect(map.get('a')).toEqual({ liked: false, count: 1 });
  });
});

describe('a tap: flip, then the server', () => {
  it('flips the heart and moves the count by one', () => {
    expect(flipLike({ liked: false, count: 2 })).toEqual({ liked: true, count: 3 });
    expect(flipLike({ liked: true, count: 3 })).toEqual({ liked: false, count: 2 });
    expect(flipLike({ liked: true, count: 0 })).toEqual({ liked: false, count: 0 });
  });

  it('settles on what the server says, counting from the state before the tap', () => {
    const before = { liked: true, count: 4 };
    expect(settleLike(before, false)).toEqual({ liked: false, count: 3 });
    // The server found the like already gone (or refused): the count stays.
    expect(settleLike(before, true)).toEqual({ liked: true, count: 4 });
    expect(settleLike({ liked: false, count: 0 }, true)).toEqual({ liked: true, count: 1 });
  });

  it('a second tap reads the settled state, so it undoes the like instead of liking again', () => {
    let map: LikeMap = seedLikes(empty, [{ id: 'a', isLiked: true, likesCount: 4 }]);
    const first = likeOf(map, { id: 'a' });
    map = withLike(map, 'a', flipLike(first));
    map = withLike(map, 'a', settleLike(first, false));
    expect(likeOf(map, { id: 'a', isLiked: true, likesCount: 4 })).toEqual({ liked: false, count: 3 });
    const second = likeOf(map, { id: 'a', isLiked: true, likesCount: 4 });
    expect(flipLike(second)).toEqual({ liked: true, count: 4 });
  });
});

describe('uniqueCards', () => {
  it('keeps one card per comic, in first-seen order', () => {
    const cards = uniqueCards([{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'a', n: 3 }]);
    expect(cards).toEqual([{ id: 'a', n: 1 }, { id: 'b', n: 2 }]);
  });

  it('a comic that is liked and also partly read stays liked, whichever copy came first', () => {
    expect(uniqueCards([{ id: 'a', isLiked: true }, { id: 'a', isLiked: false }])).toEqual([{ id: 'a', isLiked: true }]);
    expect(uniqueCards([{ id: 'a', isLiked: false, likesCount: 2 }, { id: 'a', isLiked: true }])).toEqual([{ id: 'a', isLiked: true, likesCount: 2 }]);
  });
});
