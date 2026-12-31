// The person's own list of games to buy when the price is right. It lives in their saved data on this device. A check
// sends the game numbers and nothing else: no target, no name, no list.

import type { GameDeal, GameDealsArtifact } from '../../apiTypes.js';
import type { WishedGame, GamesData } from '../board/data/types.js';
import { verdictOf } from './deals.js';

/** One check asks about this many at most: what the source answers in one go. */
export const WISHES_AT_ONCE = 25;
export const MOST_WISHES = 100;

const row = (id: string, game: GameDeal, today: string, target?: number): WishedGame => ({
  id,
  game: game.id,
  title: game.title,
  ...(game.art ? { art: game.art } : {}),
  ...(target !== undefined ? { target } : {}),
  added: today,
  ...seenOf(game, today)
});
const seenOf = (game: GameDeal, today: string): Pick<WishedGame, 'seen'> => {
  // A price without a store name may be from one that has closed: it must never meet a target.
  const best = game.stores.find((s) => s.store);
  return best ? { seen: { price: best.price, on: today, ...(best.store ? { store: best.store } : {}), url: best.url, ...(game.lowest ? { lowest: game.lowest.price } : {}) } } : {};
};

export const isWished = (d: GamesData, game: string): WishedGame | undefined => d.wishes.find((w) => w.game === game);

export const addWish = (d: GamesData, game: GameDeal, id: string, today: string, target?: number): GamesData =>
  isWished(d, game.id) || d.wishes.length >= MOST_WISHES ? d : { ...d, wishes: [row(id, game, today, target), ...d.wishes] };
export const dropWish = (d: GamesData, game: string): GamesData => ({ ...d, wishes: d.wishes.filter((w) => w.game !== game) });
export const setTarget = (d: GamesData, game: string, target: number | undefined): GamesData => ({
  ...d,
  wishes: d.wishes.map((w) => {
    if (w.game !== game) return w;
    const { target: _old, ...rest } = w;
    return target !== undefined && Number.isFinite(target) && target >= 0 ? { ...rest, target: Math.round(target * 100) / 100 } : rest;
  })
});

/** What a check found, written beside each game. A game the answer does not name keeps what was seen before. */
export const keepSeen = (d: GamesData, answer: Pick<GameDealsArtifact, 'games'>, today: string): GamesData => {
  const by = new Map(answer.games.map((g) => [g.id, g]));
  return {
    ...d,
    wishes: d.wishes.map((w) => {
      const now = by.get(w.game);
      if (!now || (now.stores.length > 0 && !now.stores.some((s) => s.store))) return w;
      const { seen: _old, ...rest } = w;
      return { ...rest, title: now.title, ...(now.art ? { art: now.art } : {}), ...(now.stores.length ? seenOf(now, today) : { gone: today }) };
    })
  };
};

/** Costs the target or less at the last check. A target nobody set is never met. */
export const isMet = (w: WishedGame): boolean => w.target !== undefined && w.seen !== undefined && w.seen.price <= w.target + 0.005;

/** Met targets first, then the ones closest to theirs, then the rest as they were added. */
export const orderWishes = (d: GamesData): WishedGame[] => {
  const gap = (w: WishedGame): number => (w.target === undefined || !w.seen ? Infinity : w.seen.price - w.target);
  return d.wishes
    .map((w, i) => ({ w, i }))
    .sort((a, b) => Number(isMet(b.w)) - Number(isMet(a.w)) || (gap(a.w) === gap(b.w) ? 0 : gap(a.w) - gap(b.w)) || a.i - b.i)
    .map((x) => x.w);
};

/** The oldest check on the list, or null when something was never checked (or the list is empty). */
export const lastCheck = (d: GamesData): string | null => {
  const days = d.wishes.map((w) => w.seen?.on ?? w.gone);
  return days.length && days.every(Boolean) ? (days as string[]).sort()[0] : null;
};

/** A first target to suggest: the lowest it has ever been, or a quarter off when that is not known. */
export const suggestTarget = (game: Pick<GameDeal, 'stores' | 'lowest'>): number | undefined => {
  const v = verdictOf(game);
  if (game.lowest && game.lowest.price > 0) return game.lowest.price;
  return v.now !== undefined && v.now > 0 ? Math.round(v.now * 75) / 100 : undefined;
};
