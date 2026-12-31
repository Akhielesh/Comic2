import type { GameKind } from '../../../../apiTypes';

// What somebody has reached in the small games, kept on this device: the last tries, oldest first, and the best one.
// A memory game counts turns, so there the best is the lowest.

export type Level = 'easy' | 'normal' | 'hard';
export interface Tries { last: number[]; best: number | null }

const KEY = 'ds.game.scores.v1';
const MOST = 12;
const NONE: Tries = { last: [], best: null };
/** Where the best scores were before the tries were kept. */
const OLD_BEST: Partial<Record<string, string>> = { 'snake:normal': 'ds.game.snake.best', '2048:normal': 'ds.game.2048.best', 'memory:easy': 'ds.game.memory.best.easy', 'memory:normal': 'ds.game.memory.best.normal', 'memory:hard': 'ds.game.memory.best.hard' };

const idOf = (game: GameKind, level: Level): string => `${game}:${game === '2048' ? 'normal' : level}`;
const readAll = (): Record<string, Tries> => {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return all && typeof all === 'object' ? (all as Record<string, Tries>) : {};
  } catch {
    return {};
  }
};

/** Whether `a` beats `b` in this game. */
export const beats = (game: GameKind, a: number, b: number | null): boolean => b === null || (game === 'memory' ? a < b : a > b);

/** With one more try. Pure. */
export const withTry = (game: GameKind, tries: Tries, score: number): Tries => ({ last: [...tries.last, score].slice(-MOST), best: beats(game, score, tries.best) ? score : tries.best });

export const readTries = (game: GameKind, level: Level): Tries => {
  const id = idOf(game, level);
  const kept = readAll()[id];
  if (kept && Array.isArray(kept.last)) return { last: kept.last.filter((n) => Number.isFinite(n)).slice(-MOST), best: Number.isFinite(kept.best) ? kept.best : null };
  try {
    const old = Number(localStorage.getItem(OLD_BEST[id] ?? ''));
    return old > 0 ? { last: [], best: old } : NONE;
  } catch {
    return NONE;
  }
};

export const keepTry = (game: GameKind, level: Level, score: number): Tries => {
  // Nothing reached is no try: somebody only looked.
  if (score <= 0) return readTries(game, level);
  const next = withTry(game, readTries(game, level), score);
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [idOf(game, level)]: next }));
  } catch {
    /* A private window: the tries last as long as the card. */
  }
  return next;
};
