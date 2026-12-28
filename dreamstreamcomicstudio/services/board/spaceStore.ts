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
  /** Both devices changed it. Return the document to keep (and, for boards, any copy to keep beside it). */
  merge(local: SpaceDoc, remote: SpaceDoc): { keep: SpaceDoc; also?: SpaceDoc };
  /** Tell sync that something changed here. */
  subscribe(onChange: (docId: string) => void): () => void;
}

const stores: SpaceStore[] = [];
export const registerSpaceStore = (store: SpaceStore): void => {
  if (!stores.includes(store)) stores.push(store);
};
export const spaceStores = (): readonly SpaceStore[] => stores;
