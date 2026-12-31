// What a person made or chose in this browser that is kept under one plain name, with no owner on it: study decks, a
// packing list, game scores. One account at a time has them in place. When the browser changes hands (AuthContext calls
// handOver at every sign-in and sign-out) the ones in place are put away under the account they belong to, and the new
// account's own come back. So nobody sees another person's, and deleting an account can take exactly what was theirs
// (erase.ts). AuthContext loads this at first paint: it holds the list and the swap, nothing else.
//
// A new store does not belong here: give its rows an owner instead (components/chat/artifacts/ownRows.ts).
import { getLocalOwner } from '../localOwner';

/** By name, or by how the name begins (`*`). */
export const PERSONAL = [
  'ds.packing.v1',
  'ds.monitor.v1',
  'ds.decks.v1',
  'ds.goal.v1',
  'ds.exercises.v1',
  'ds.learning.progress.v1',
  'ds.learning.pace.v1',
  'ds.game.scores.v1',
  'ds.game.2048.run.v1',
  'ds.game.snake.best',
  'ds.game.2048.best',
  'ds.game.memory.best.*',
  'ds.shortlist.v1',
  'ds.sky.v1',
  'ds.calendar.ways.v1',
  'ds.board.walk',
  'ds.flight.travel',
  'ds.flight.early',
  'ds.fx.fee',
  'ds.board.mailSnooze.v1',
  'ds.board.padNote.v1',
  'ds.board.chatUpdates.v1',
  'ds.dashboards.active.v1',
  'ds.dashboards.autoSaved.v2',
  'ds.dashboards.pendingOpen.v1',
  'ds.series.follow.v1',
  'ds.series.places.v1',
  'comicstudio.reader.pos.*',
  'comicstudio.handmade.kept.*',
  'comicstudio.breakdown.view',
  'comicstudio.tableRead.v1.*',
  'dreamstream.comic-panel.*',
  'dreamstream.comic-work.*',
  'ds.comicstudio.banner.dismissed:*',
  'ds_flashcards_*',
  'ds_quiz_*',
  'ds_dashboard_*',
  'dreamstream_allowance_dismissed_*',
  'dreamstream_comment_votes_*',
  'dreamstream_local_notifications',
  'dreamstream_mcp_servers',
  'dreamstream_model_feedback_v1',
  'dreamstream_tool_analytics',
  'dreamstream_chat_last_session',
  'dreamstream:freeOnly'
] as const;

export const matches = (entry: string, key: string): boolean => (entry.endsWith('*') ? key.startsWith(entry.slice(0, -1)) : key === entry);

/** Whose the ones in place are: an account, or DEVICE while nobody is signed in. */
const HOLDER = 'ds.own.holder.v1';
const DEVICE = 'device';
/** Put away: this, the account, a colon, and the store's own name. */
export const AWAY = 'ds.own.v1:';

export const keysOf = (store: Storage): string[] => Array.from({ length: store.length }, (_, i) => store.key(i)).filter((k): k is string => k !== null);
/** Everything on this page that remembers a stored value reads it again, as it does when another tab changed it. */
export const tellStorageChanged = (): void => void window.dispatchEvent(new StorageEvent('storage', { key: null }));

const holderIn = (store: Storage): string => store.getItem(HOLDER) ?? getLocalOwner() ?? DEVICE;
/** The account that has its own in place now, or null for a browser nobody is signed in to. */
export const holder = (): string | null => {
  const now = holderIn(window.localStorage);
  return now === DEVICE ? null : now;
};

/**
 * This browser is `to`'s from now on (null: nobody's). Safe to call again, and from two tabs: the first one moves and the
 * rest find it done. Call it while getLocalOwner() still says whose the browser was. What was made with nobody signed in
 * goes along with whoever signs in next, as it always has, except where they already have their own.
 */
export const handOver = (to: string | null): void => {
  try {
    const store = window.localStorage;
    const next = to?.toLowerCase() ?? DEVICE;
    const before = holderIn(store);
    if (before === next) return;
    // With no room left the name cannot be written yet. The old one goes, never stays: what is put away makes the room, and
    // until then the browser's owner (localOwner.ts) says whose the ones in place are.
    const name = (): boolean => {
      try {
        store.setItem(HOLDER, next);
        return true;
      } catch {
        store.removeItem(HOLDER);
        return false;
      }
    };
    const named = name();
    const sizeOf = (k: string) => k.length + (store.getItem(k)?.length ?? 0);
    // The smallest first: in a full browser a game score is lost before the study decks are.
    const keys = keysOf(store).sort((a, b) => sizeOf(a) - sizeOf(b));
    const mine = AWAY + next + ':';
    const back = keys.filter((k) => k.startsWith(mine)).map((k) => k.slice(mine.length));
    const stays = before === DEVICE ? (k: string) => !back.includes(k) : () => false;
    let moved = false;
    // The old value goes before the new one is written, so a nearly full browser still has the room. What cannot be put
    // away is lost rather than left in view.
    const move = (from: string, as: string) => {
      const value = store.getItem(from);
      store.removeItem(from);
      moved = true;
      try {
        if (value !== null) store.setItem(as, value);
      } catch {
        /* no room */
      }
    };
    for (const key of keys) if (PERSONAL.some((p) => matches(p, key)) && !stays(key)) move(key, `${AWAY}${before}:${key}`);
    for (const key of back) move(mine + key, key);
    if (!named) name();
    if (moved) tellStorageChanged();
  } catch {
    /* storage is blocked: nothing is kept in it */
  }
};

const OWED = 'ds.eraseAccount.v1';
export interface Owed {
  id: string;
  /** Stream Studio's data here was this account's. Signing out takes the note that says so. */
  stream: boolean;
}
/** The note, when the browser has no room for it: this page still finishes, only a reload cannot pick it up. */
let unwritten: Owed | null = null;
/** The account was deleted: write down what is to go before signing out, so a page closed too soon finishes next time. */
export const oweErase = (account: string): void => {
  const owed: Owed = { id: account.toLowerCase(), stream: false };
  try {
    owed.stream = window.localStorage.getItem('ds-live-owner')?.toLowerCase() === owed.id;
    window.localStorage.setItem(OWED, JSON.stringify(owed));
  } catch {
    unwritten = owed;
  }
};
export const eraseOwed = (): Owed | null => {
  if (unwritten) return unwritten;
  try {
    const owed = JSON.parse(window.localStorage.getItem(OWED) ?? 'null') as Partial<Owed> | null;
    // Stores are found by the id in their name, so a damaged note with next to nothing in it must not match them all.
    return owed && typeof owed.id === 'string' && owed.id.length > 8 ? { id: owed.id, stream: owed.stream === true } : null;
  } catch {
    return null;
  }
};
export const settleErase = (): void => {
  unwritten = null;
  window.localStorage.removeItem(OWED);
};

const sweeps = new Set<(account: string) => void>();
/** A store that holds rows in memory forgets a deleted account's here; the disk is erase.ts's. */
export const onAccountErased = (sweep: (account: string) => void): void => void sweeps.add(sweep);
export const forgetInMemory = (account: string): void => sweeps.forEach((sweep) => sweep(account));
