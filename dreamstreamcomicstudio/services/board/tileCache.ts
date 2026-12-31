// The last good card of each tile, kept on this device so a board opens with content instead of a wall of
// skeletons. It lives in IndexedDB with a copy in memory: in localStorage it shared the few megabytes that boards
// are saved in, and a full cache made saving a board fail. Signing out wipes it (tileWipe.ts).
import { tileIdentityOf } from '../../shared/board/ops';
import type { BoardTile } from '../../shared/board/types';
import { savedCard } from '../../shared/products/keep';
import { onTileWipe, TILE_DB, TILE_LEGACY_KEY, tileEra, wipeTiles } from './tileWipe';

export interface CachedTile {
  artifact: { type: string; data: unknown };
  /** ISO time the data was read. */
  asOf: string;
}

type Entry = CachedTile & { key: string };
type TileKey = Pick<BoardTile, 'tool' | 'args' | 'datasetId' | 'view'>;

const STORE = 'cards';
export const TILE_CACHE_LIMITS = { entries: 200, entryChars: 400_000 } as const;

const memory = new Map<string, Entry>();
/** Keys already looked up on disk, found or not. */
const looked = new Set<string>();
let opening: Promise<IDBDatabase | null> | null = null;

const available = () => typeof indexedDB !== 'undefined' && indexedDB !== null;

const open = (): Promise<IDBDatabase | null> => {
  opening ??= new Promise((resolve) => {
    try {
      window.localStorage.removeItem(TILE_LEGACY_KEY);
    } catch {
      /* storage blocked: nothing to free */
    }
    if (!available()) return resolve(null);
    try {
      const request = indexedDB.open(TILE_DB, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'key' });
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          opening = null;
        };
        resolve(request.result);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
};

const isEntry = (v: unknown): v is Entry => {
  const e = v as Partial<Entry> | undefined;
  return !!e && typeof e.key === 'string' && typeof e.asOf === 'string' && typeof e.artifact?.type === 'string';
};

/** The card in memory for exactly this tile's tool and arguments. */
export const peekTile = (tile: TileKey): CachedTile | null => memory.get(tileIdentityOf(tile)) ?? null;

/** True once a disk lookup for this tile is done (or there is no disk), so a miss really is a miss. */
export const isTileLookedUp = (tile: TileKey): boolean => !available() || looked.has(tileIdentityOf(tile)) || memory.has(tileIdentityOf(tile));

/** Bring these tiles' cards into memory. Never throws: without a cache the board simply reads. */
export const loadTiles = async (tiles: readonly TileKey[]): Promise<void> => {
  const keys = [...new Set(tiles.map(tileIdentityOf))].filter((k) => !memory.has(k) && !looked.has(k));
  if (!keys.length) return;
  const asked = tileEra();
  const db = await open();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readonly');
        for (const key of keys) {
          const request = tx.objectStore(STORE).get(key);
          request.onsuccess = () => {
            // A read that finished meanwhile is newer than the disk.
            if (asked === tileEra() && isEntry(request.result) && !memory.has(key)) memory.set(key, request.result);
          };
        }
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  keys.forEach((k) => looked.add(k));
};

const prune = (store: IDBObjectStore) => {
  const all = store.getAll();
  all.onsuccess = () => {
    const entries = (all.result as unknown[]).filter(isEntry);
    if (entries.length <= TILE_CACHE_LIMITS.entries) return;
    entries
      .sort((a, b) => a.asOf.localeCompare(b.asOf))
      .slice(0, entries.length - TILE_CACHE_LIMITS.entries)
      .forEach((e) => store.delete(e.key));
  };
};

let writes = 0;

/** `asked`: the era (tileEra) this card was asked for in. One asked for before a wipe is not kept. */
export const putTile = (tile: TileKey, card: CachedTile, asked = tileEra()): void => {
  if (asked !== tileEra()) return;
  const entry: Entry = { key: tileIdentityOf(tile), artifact: { type: card.artifact.type, data: card.artifact.data }, asOf: card.asOf };
  memory.set(entry.key, entry);
  if (!available()) return;
  void open().then((db) => {
    if (!db || asked !== tileEra()) return;
    try {
      // Through JSON, so what is stored is plain data and its size is known.
      // Shop prices are not kept on the device (shared/products/keep.ts).
      const text = JSON.stringify({ ...entry, artifact: savedCard(entry.artifact) });
      if (text.length > TILE_CACHE_LIMITS.entryChars) return;
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(JSON.parse(text));
      writes += 1;
      if (writes % 20 === 1) prune(tx.objectStore(STORE));
    } catch {
      /* the card stays in memory for this visit */
    }
  });
};

onTileWipe(() => {
  memory.clear();
  looked.clear();
});

/** Forget every card, in memory and on disk. */
export const clearTileCache = wipeTiles;
