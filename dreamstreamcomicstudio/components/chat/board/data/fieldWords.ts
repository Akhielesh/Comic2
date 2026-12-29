// Words typed in the board bar that a tile could not read as they were. They wait here for the tile's own add
// field, which opens with them filled in. In memory only, and only for the account that typed them.
import { useSyncExternalStore } from 'react';
import { BOARD_OWNER_CHANGED } from '../../../../services/board/owner';

const waiting = new Map<string, string>();
const fans = new Set<() => void>();
const tell = () => { for (const fn of fans) fn(); };

export const putFieldWords = (tileId: string, words: string): void => { waiting.set(tileId, words); tell(); };
export const dropFieldWords = (tileId: string): void => { if (waiting.delete(tileId)) tell(); };
/** A new sentence in the bar: words nobody took are not filled in later. */
export const clearFieldWords = (): void => { if (waiting.size) { waiting.clear(); tell(); } };
export const fieldWordsWaiting = (tileId: string): boolean => waiting.has(tileId);

const subscribe = (fn: () => void) => { fans.add(fn); return () => void fans.delete(fn); };
/** Undefined when nothing waits. */
export const useFieldWords = (tileId: string | null): string | undefined => useSyncExternalStore(subscribe, () => (tileId ? waiting.get(tileId) : undefined), () => undefined);

if (typeof window !== 'undefined') window.addEventListener(BOARD_OWNER_CHANGED, clearFieldWords);
