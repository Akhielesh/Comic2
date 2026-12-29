// Which live boards were handed over by an answer while this page is open. Only those act by themselves: a chat that
// is opened again, on this device or another, offers the same thing and waits for the person.
import type { ChatArtifact, LiveBoardArtifact } from '../../apiTypes';
import type { CustomDashboard } from '../customDashboards';
import { boardOwner } from './owner';

/** What a card did with its board while this page is open, so it can be taken back however often the card is drawn again. */
export interface CardSave {
  /** Set when the card made the board: the board as it was then. */
  made?: CustomDashboard;
  /** Set when the board was here already: the change in its history. */
  change?: { boardId: string; entryId: string };
  /** Set once that was undone. `board` is what was taken away, to put back exactly. */
  undone?: { board?: CustomDashboard };
  /** Why nothing was saved, in words. */
  problem?: string;
  /** Tiles a full board had no room for. */
  leftOut?: string[];
}

const here = new Set<string>();
/** Boards that arrived and have not been saved yet, and how many answers brought each. */
const waiting = new Map<string, number>();
const counted = new WeakMap<object, Set<string>>();
const saves = new Map<string, CardSave>();

const keyOf = (data: LiveBoardArtifact): string => data.update?.id ?? JSON.stringify([data.key, data.name, data.tiles]);

/**
 * Called where an answer comes in (services/chatApi, services/recipes), with the cards it carries. An answer that names
 * its cards more than once, early and again at the end, passes the same `answer` each time and counts once.
 */
export const boardsArrived = (artifacts: readonly (ChatArtifact | undefined)[] | undefined, answer: object = {}): void => {
  if (!Array.isArray(artifacts)) return;
  const told = counted.get(answer) ?? new Set<string>();
  counted.set(answer, told);
  for (const a of artifacts as readonly (ChatArtifact | undefined)[]) {
    if (a?.type !== 'live_board' || !a.data) continue;
    const key = keyOf(a.data as LiveBoardArtifact);
    here.add(key);
    if (told.has(key)) continue;
    told.add(key);
    waiting.set(key, (waiting.get(key) ?? 0) + 1);
  }
};

export const hasArrived = (data: LiveBoardArtifact): boolean => here.has(keyOf(data));

/** True once for each answer that brought this board: the caller saves it. */
export const takeArrival = (data: LiveBoardArtifact): boolean => {
  const key = keyOf(data);
  const left = waiting.get(key) ?? 0;
  if (left > 1) waiting.set(key, left - 1);
  else waiting.delete(key);
  return left > 0;
};

// Another account on this page starts with nothing saved.
const mineOf = (data: LiveBoardArtifact): string => `${boardOwner() ?? ''} ${keyOf(data)}`;
export const cardSave = (data: LiveBoardArtifact): CardSave | undefined => saves.get(mineOf(data));
export const keepCardSave = (data: LiveBoardArtifact, save: CardSave): void => void saves.set(mineOf(data), save);

export const resetArrivedForTests = (): void => {
  here.clear();
  waiting.clear();
  saves.clear();
};
