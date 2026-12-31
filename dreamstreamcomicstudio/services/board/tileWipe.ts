// Letting go of the cards a board keeps on this device (services/board/tileCache.ts). A saved card is filed under what its
// tile asked, which can be a medicine, a place or a person's holdings, so none of them outlives the session it was read in.
// AuthContext loads this at first paint, so it holds only the wipe; the cache registers what it has in memory when it loads.

export const TILE_DB = 'ds-board-tiles';
/** Where the cards were kept before: in localStorage. */
export const TILE_LEGACY_KEY = 'ds.dashboards.tileCache.v1';

const sweeps = new Set<() => void>();
/** Called at every wipe, before the disk is cleared. */
export const onTileWipe = (sweep: () => void): void => {
  sweeps.add(sweep);
};

let era = 0;
/** Goes up at every wipe: a card asked for before one is not kept after it. */
export const tileEra = (): number => era;

/** Forget every saved card, in memory and on disk. Never throws. */
export const wipeTiles = async (): Promise<void> => {
  era += 1;
  sweeps.forEach((sweep) => sweep());
  try {
    window.localStorage.removeItem(TILE_LEGACY_KEY);
  } catch {
    /* storage blocked: nothing was kept there */
  }
  await new Promise<void>((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(TILE_DB);
      // Blocked: it goes as soon as the other tabs have let go of it, which the cache does when it is asked.
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
};
