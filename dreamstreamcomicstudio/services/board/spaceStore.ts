// What the account sync (services/board/sync.ts) can carry between devices. Each kind of saved thing (boards,
// datasets) registers one store; sync knows nothing about what is inside.

export interface SpaceDoc {
  id: string;
  /** 'board', 'signals' or a dataset kind. */
  kind: string;
  rev: number;
  updatedAt: string;
  deleted?: boolean;
  data: unknown;
}

export interface SpaceStore {
  owns(kind: string): boolean;
  /** This account's documents on this device, tombstones included. */
  list(ownerUserId: string): Promise<SpaceDoc[]>;
  /** Save a document that came from another device. */
  apply(ownerUserId: string, doc: SpaceDoc): Promise<void>;
  /**
   * Both devices changed it. Return the document to keep (and any copy to keep beside it). `base` holds the ids from
   * `items` when the two last agreed, so something missing on one side can be told apart: added since, or removed.
   * Its `edited` is the time of a person's last change back then.
   */
  merge(local: SpaceDoc, remote: SpaceDoc, base?: { items?: string[]; edited?: string }): { keep: SpaceDoc; also?: SpaceDoc };
  /** The ids of what is inside a document (a board's tiles). Optional: it only makes `merge` more precise. */
  items?(doc: SpaceDoc): string[];
  /**
   * When a person last changed what a document holds. Something a page does by itself (a board that tidies itself) does
   * not move it, so sync can tell the two apart and let the person's change win. Optional: without it every change counts.
   */
  edited?(doc: SpaceDoc): string | undefined;
  /** Tell sync that something changed here. */
  subscribe(onChange: (docId: string) => void): () => void;
}

const stores: SpaceStore[] = [];
const waiting = new Set<(store: SpaceStore) => void>();

export const registerSpaceStore = (store: SpaceStore): void => {
  if (stores.includes(store)) return;
  stores.push(store);
  for (const tell of waiting) tell(store);
};
export const spaceStores = (): readonly SpaceStore[] => stores;

/** Hear about a store whose module loads later than sync did. */
export const onSpaceStore = (tell: (store: SpaceStore) => void): (() => void) => {
  waiting.add(tell);
  return () => void waiting.delete(tell);
};
