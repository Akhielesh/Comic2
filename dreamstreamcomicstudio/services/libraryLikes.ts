// The Library's likes, one record per comic (components/PublicGallery.tsx).
//
// A comic can be on the Library twice over: in the listing pages (`projects`) and in "earlier reading" (a liked or
// partly read comic from beyond the first page), and a ranked pick shows whichever copy it found. Each copy used
// to carry its own `isLiked` and count, and a like patched only the listing copy, so a card from earlier reading
// kept its old heart and count, and a second tap liked it again. Every card now reads its heart and count from one
// map keyed by the project id, and every like (its optimistic flip, the server's answer, or the revert after a
// failure) writes that one entry.

export interface LikeState {
  liked: boolean;
  count: number;
}
export type LikeMap = ReadonlyMap<string, LikeState>;

/** What a card carries about its likes when it arrives (a listing row, an earlier-reading row). */
export interface LikeCard {
  id: string;
  isLiked?: boolean;
  likesCount?: number;
}

const countOf = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);

/** A card's heart and count: the map's entry, or the card's own values until the map has one. */
export const likeOf = (map: LikeMap, card: LikeCard): LikeState => map.get(card.id) ?? { liked: !!card.isLiked, count: countOf(card.likesCount) };

/**
 * The map with the server's values for cards that just arrived. A comic whose like is in flight keeps the value the
 * reader sees (the optimistic one) until its own answer lands. Returns the same map when nothing changed, so a page
 * that brings nothing new never re-renders the Library.
 */
export function seedLikes(map: LikeMap, cards: readonly LikeCard[], inFlight: ReadonlySet<string> = new Set()): LikeMap {
  let next: Map<string, LikeState> | undefined;
  for (const card of cards) {
    if (typeof card.id !== 'string' || inFlight.has(card.id)) continue;
    const value = { liked: !!card.isLiked, count: countOf(card.likesCount) };
    const current = (next ?? map).get(card.id);
    if (current && current.liked === value.liked && current.count === value.count) continue;
    next ??= new Map(map);
    next.set(card.id, value);
  }
  return next ?? map;
}

/** The map with one comic's entry set. */
export function withLike(map: LikeMap, id: string, value: LikeState): LikeMap {
  const current = map.get(id);
  if (current && current.liked === value.liked && current.count === value.count) return map;
  const next = new Map(map);
  next.set(id, { liked: value.liked, count: Math.max(0, Math.floor(value.count)) });
  return next;
}

/** The optimistic state of a tap on the heart: the other way, the count one up or down. */
export const flipLike = (before: LikeState): LikeState => ({ liked: !before.liked, count: Math.max(0, before.count + (before.liked ? -1 : 1)) });

/**
 * The state after the server answered a tap made from `before`: the server's `liked`, and the count moved only when
 * that differs from `before` (a toggle the server refused, or found already done, leaves the count where it was).
 */
export const settleLike = (before: LikeState, liked: boolean): LikeState => ({
  liked,
  count: Math.max(0, before.count + (liked === before.liked ? 0 : liked ? 1 : -1))
});

/**
 * One card per comic, in first-seen order. A comic that came in twice (liked and also partly read) keeps the first
 * copy, liked if either copy was, so the dedupe never empties a heart.
 */
export function uniqueCards<T extends LikeCard>(cards: readonly T[]): T[] {
  const out = new Map<string, T>();
  for (const card of cards) {
    const seen = out.get(card.id);
    if (!seen) out.set(card.id, card);
    else if (card.isLiked && !seen.isLiked) out.set(card.id, { ...seen, isLiked: true });
  }
  return [...out.values()];
}
