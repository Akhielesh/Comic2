// The person's own data on this device. Memory first, so an edit shows at once; saved right behind it; every
// change can be taken back without losing later ones. One account never sees another's.
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { DATASET_TITLES, blankData, isEmptyDataset, safeDataset } from '../../shared/board/data/shapes';
import { changedParts, mergeDatasets, removedAfter, sameValue, stampRows, takeBack, takeBackUntouched } from '../../shared/board/data/rows';
import { DATASET_KINDS, type Dataset, type DatasetKind, type DatasetOf, type DatasetShapes } from '../../shared/board/data/types';
import { tripPhase } from '../../shared/board/data/trip';
import { dayOf } from '../../shared/board/data/dates';
import { idbStorage, memoryStorage, type DatasetStorage } from './datasetStorage';
import { BOARD_OWNER_CHANGED, boardOwner } from './owner';
import { onAccountErased } from '../deviceData/personal';
import { registerSpaceStore, type SpaceDoc, type SpaceStore } from './spaceStore';

export const DATASETS_CHANGED = 'dreamstream:datasets-changed';

interface Gone { id: string; kind: DatasetKind; deleted: true; rev: number; updatedAt: string; ownerUserId?: string }
type Kept = Dataset | Gone;
const isGone = (r: Kept): r is Gone => 'deleted' in r;
const GONE_FOR_MS = 120 * 86_400_000;

export interface DatasetChange { id: string; datasetId: string; label: string; before: unknown; after: unknown; at: string; /** Undo removes the dataset again, or brings it back. */ whole?: 'created' | 'removed'; record?: Dataset }
export type DatasetStatus = 'loading' | 'ready';

const records = new Map<string, Kept>();
const history: DatasetChange[] = [];
const listeners = new Set<(id: string) => void>();
let storage: DatasetStorage | null = null;
let loading: Promise<void> | null = null;
let loaded = false;
let version = 0;
let unsaved = false;
let channel: BroadcastChannel | null = null;

export const newRowId = (prefix = 'r'): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return prefix + [...bytes].map((b) => (b % 36).toString(36)).join('') + Date.now().toString(36).slice(-4);
};

const announce = (id: string) => {
  version++;
  for (const fn of listeners) fn(id);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(DATASETS_CHANGED, { detail: { id } }));
};

// Another account's rows, or nobody's, from here on.
if (typeof window !== 'undefined') window.addEventListener(BOARD_OWNER_CHANGED, () => announce(''));
onAccountErased((account) => {
  for (const r of [...records.values()]) if (r.ownerUserId === account) records.delete(r.id);
  history.length = 0;
  announce('');
});

const readRecord = (raw: unknown): Kept | null => {
  const r = raw as Partial<Gone> | null;
  if (r && typeof r === 'object' && r.deleted === true && typeof r.id === 'string' && DATASET_KINDS.includes(r.kind as DatasetKind)) return r as Gone;
  return safeDataset(raw);
};

const store = (): DatasetStorage => (storage ??= typeof indexedDB === 'undefined' ? memoryStorage() : idbStorage());

/** Read everything once. Safe to call often. */
export const loadDatasets = (): Promise<void> => {
  loading ??= (async () => {
    try {
      const now = Date.now();
      for (const raw of await store().all()) {
        const r = readRecord(raw);
        if (!r) continue;
        if (isGone(r) && now - Date.parse(r.updatedAt) > GONE_FOR_MS) {
          void store().drop(r.id).catch(() => undefined);
          continue;
        }
        if (!records.has(r.id)) records.set(r.id, r);
      }
    } catch {
      // Private windows can refuse storage: keep working in memory and say that nothing is kept.
      unsaved = true;
    }
    loaded = true;
    if (typeof BroadcastChannel !== 'undefined' && !channel) {
      channel = new BroadcastChannel('ds-board-data');
      channel.onmessage = (e: MessageEvent<{ id?: string }>) => {
        const id = e.data?.id;
        if (typeof id !== 'string') return;
        void store().get(id).then((raw) => {
          const r = readRecord(raw);
          if (r) records.set(id, r);
          announce(id);
        }).catch(() => undefined);
      };
    }
    announce('');
  })();
  return loading;
};

const queue = new Map<string, Promise<void>>();
/** Save behind the change, one write at a time per dataset, always the newest version. */
const save = (id: string): Promise<void> => {
  const run = async () => {
    await loadDatasets();
    const r = records.get(id);
    if (!r) return;
    try {
      await store().put(r);
      if (unsaved) {
        unsaved = false;
        announce(id);
      }
      channel?.postMessage({ id });
    } catch {
      if (!unsaved) {
        unsaved = true;
        announce(id);
      }
    }
  };
  const next = (queue.get(id) ?? Promise.resolve()).then(run);
  queue.set(id, next);
  return next;
};
/** Resolves when every change made so far has been written. */
export const settleDatasets = async (): Promise<void> => {
  await Promise.all(queue.values());
};
/** The last write was refused: changes live only in this tab until storage frees up. */
export const datasetsUnsaved = (): boolean => unsaved;

/**
 * Money, holdings and medicines are never sent to the account: they stay on the device they were added on. So does the
 * list of things a person owns, which can hold a medicine or a medical device.
 */
const STAYS_HERE: ReadonlySet<DatasetKind> = new Set<DatasetKind>(['ledger', 'holdings', 'medicines', 'belongings']);

const mine = (r: Kept): boolean => (r.ownerUserId ?? null) === boardOwner();
const alive = (): Dataset[] => [...records.values()].filter((r): r is Dataset => !isGone(r));

export const getDataset = (id: string): Dataset | null => {
  const r = records.get(id);
  return r && !isGone(r) && mine(r) ? r : null;
};
export const listDatasets = <K extends DatasetKind>(kind?: K): DatasetOf<K>[] =>
  alive().filter((r) => mine(r) && (!kind || r.kind === kind)).sort((a, b) => (a.createdAt ?? a.updatedAt).localeCompare(b.createdAt ?? b.updatedAt)) as DatasetOf<K>[];

/** The dataset a tile without its own shows: the first one made, or for trips the one happening now or next. */
export const defaultDataset = <K extends DatasetKind>(kind: K): DatasetOf<K> | null => {
  const all = listDatasets(kind);
  if (kind !== 'trip' || all.length < 2) return all[0] ?? null;
  const today = dayOf(new Date());
  const rank = (d: DatasetOf<K>) => ({ during: 0, before: 1, unset: 2, after: 3 })[tripPhase(d.data as DatasetShapes['trip'], today)];
  return [...all].sort((a, b) => rank(a) - rank(b) || (rank(a) === 3 ? -1 : 1) * (a.data as DatasetShapes['trip']).start.localeCompare((b.data as DatasetShapes['trip']).start))[0];
};

export const rowsStayHere = (kind: DatasetKind): boolean => STAYS_HERE.has(kind);
/** This device has rows of a kind that stays on it, so its tiles can be marked for the person's other devices. */
export const staysHereWithRows = (kind: DatasetKind): boolean => STAYS_HERE.has(kind) && listDatasets(kind).some((d) => !isEmptyDataset(d));
/** The rows a tile showed are on another device: it had some, and this one never held any for this account or for nobody yet. */
const isElsewhere = (kind: DatasetKind, hasRows?: boolean): boolean =>
  loaded && STAYS_HERE.has(kind) && !!hasRows && ![...records.values()].some((r) => r.kind === kind && (mine(r) || !r.ownerUserId));

/** Made on this device while signed out. Shown to nobody else and never uploaded until its maker brings it in. */
export const signedOutDatasets = (kind?: DatasetKind): Dataset[] => (boardOwner() ? alive().filter((r) => !r.ownerUserId && (!kind || r.kind === kind)) : []);
export const claimDatasets = (ids: readonly string[]): void => {
  const owner = boardOwner();
  if (!owner) return;
  for (const id of ids) {
    const r = records.get(id);
    if (!r || r.ownerUserId) continue;
    records.set(id, { ...r, ownerUserId: owner, rev: r.rev + 1, updatedAt: new Date().toISOString() });
    void save(id);
    announce(id);
  }
};

const remember = (c: Omit<DatasetChange, 'id' | 'at'>): DatasetChange => {
  const entry = { ...c, id: newRowId('u'), at: new Date().toISOString() };
  history.push(entry);
  if (history.length > 40) history.shift();
  return entry;
};

/** What this device's region pays in, until the person says otherwise. */
export const homeCurrency = (): string => {
  const region = typeof navigator === 'undefined' ? undefined : navigator.language?.split('-')[1]?.toUpperCase();
  const euro = 'AT BE HR CY EE FI FR DE GR IE IT LV LT LU MT NL PT SK SI ES';
  const map: Record<string, string> = { US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD', NZ: 'NZD', IN: 'INR', JP: 'JPY', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', BR: 'BRL', MX: 'MXN', SG: 'SGD', ZA: 'ZAR', KR: 'KRW', AE: 'AED' };
  return region ? (map[region] ?? (euro.includes(region) ? 'EUR' : 'USD')) : 'USD';
};

export interface NewDataset<K extends DatasetKind> { title?: string; data?: DatasetShapes[K]; source?: Dataset['source'] }
const make = <K extends DatasetKind>(kind: K, owner: string | null, o: NewDataset<K> = {}): DatasetOf<K> => {
  const now = new Date().toISOString();
  const blank = blankData(kind, homeCurrency());
  const dataset: DatasetOf<K> = {
    id: newRowId('ds'), kind, title: (o.title?.trim() || DATASET_TITLES[kind]).slice(0, 80),
    data: o.data ? stampRows(blank, o.data, now) : blank, rev: 1, updatedAt: now, createdAt: now,
    ...(owner ? { ownerUserId: owner } : {}), ...(o.source ? { source: o.source } : {})
  };
  records.set(dataset.id, dataset);
  void save(dataset.id);
  announce(dataset.id);
  return dataset;
};
export const createDataset = <K extends DatasetKind>(kind: K, o: NewDataset<K> = {}): { dataset: DatasetOf<K>; entry: DatasetChange } => {
  const dataset = make(kind, boardOwner(), o);
  return { dataset, entry: remember({ datasetId: dataset.id, label: `Added ${dataset.title}`, before: null, after: null, whole: 'created' }) };
};

type Extra = { title?: string; source?: Dataset['source'] };
const patch = <K extends DatasetKind>(r: Dataset, change: (data: DatasetShapes[K]) => DatasetShapes[K], label: string, extra: Extra): DatasetChange | null => {
  const { id } = r;
  const before = r.data as DatasetShapes[K];
  const now = new Date().toISOString();
  const after = stampRows(before, change(before), now);
  if (sameValue(before, after) && !extra.title) return null;
  const removed = removedAfter(r.removed, before, after, now);
  const { removed: _was, ...rest } = r;
  records.set(id, { ...rest, data: after, rev: r.rev + 1, updatedAt: now, ...(extra.title ? { title: extra.title.slice(0, 80) } : {}), ...(extra.source ? { source: extra.source } : {}), ...(removed ? { removed } : {}) });
  void save(id);
  announce(id);
  return remember({ datasetId: id, label, before, after });
};
/** Change a dataset. Returns the undo entry, or null when nothing changed. */
export const patchDataset = <K extends DatasetKind>(id: string, change: (data: DatasetShapes[K]) => DatasetShapes[K], label: string, extra: Extra = {}): DatasetChange | null => {
  const r = getDataset(id);
  return r && patch<K>(r, change, label, extra);
};

/** What one sentence in the board bar wrote, small enough to keep so it can be taken back after a reload too. */
export interface WrittenRows { datasetId: string; before: unknown; after: unknown; /** The dataset was made for it. */ made?: boolean }
export const writeRows = <K extends DatasetKind>(id: string, change: (data: DatasetShapes[K]) => DatasetShapes[K], label: string): WrittenRows | null => {
  const before = getDataset(id)?.data;
  if (!before || !patchDataset<K>(id, change, label)) return null;
  return { datasetId: id, ...changedParts(before, getDataset(id)!.data) };
};
/** Some of it has been changed since, so taking it back would leave that in place. */
export const rowsChangedSince = (w: WrittenRows): boolean => {
  const r = getDataset(w.datasetId);
  return !!r && takeBackUntouched(w.before as object, w.after as object, r.data as object).kept;
};
/** Take the rows out again, except what the person has changed since. False when there was nothing left to take. */
export const takeBackRows = (w: WrittenRows): boolean => {
  const r = getDataset(w.datasetId);
  if (!r) return false;
  const { data, kept } = takeBackUntouched(w.before as object, w.after as object, r.data as object);
  const done = patch<DatasetKind>(r, () => data as DatasetShapes[DatasetKind], 'Took a change back', {});
  const left = getDataset(w.datasetId)?.data;
  if (w.made && !kept && left && Object.values(left).every((v) => !Array.isArray(v) || !v.length)) removeDataset(w.datasetId);
  return !!done;
};

export const removeDataset = (id: string): DatasetChange | null => {
  const r = getDataset(id);
  if (!r) return null;
  const now = new Date().toISOString();
  records.set(id, { id, kind: r.kind, deleted: true, rev: r.rev + 1, updatedAt: now, ...(r.ownerUserId ? { ownerUserId: r.ownerUserId } : {}) });
  void save(id);
  announce(id);
  return remember({ datasetId: id, label: `Removed ${r.title}`, before: null, after: null, whole: 'removed', record: r });
};

/** Take one change back. Anything edited since stays. */
export const undoDatasetChange = (entryId: string): boolean => {
  const at = history.findIndex((h) => h.id === entryId);
  const entry = history[at];
  if (!entry) return false;
  const r = records.get(entry.datasetId);
  if (!r || !mine(r)) return false;
  history.splice(at, 1);
  const now = new Date().toISOString();
  if (entry.whole === 'removed' && entry.record) records.set(r.id, { ...entry.record, rev: r.rev + 1, updatedAt: now });
  else if (entry.whole === 'created') records.set(r.id, { id: r.id, kind: r.kind, deleted: true, rev: r.rev + 1, updatedAt: now, ...(r.ownerUserId ? { ownerUserId: r.ownerUserId } : {}) });
  else {
    if (isGone(r)) return false;
    const data = stampRows(r.data, takeBack(entry.before, entry.after, r.data), now);
    const removed = removedAfter(r.removed, r.data, data, now);
    const { removed: _was, ...rest } = r;
    records.set(r.id, { ...rest, data, rev: r.rev + 1, updatedAt: now, ...(removed ? { removed } : {}) });
  }
  void save(r.id);
  announce(r.id);
  return true;
};

// ---------------------------------------------------------------- React ------

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  void loadDatasets();
  return () => void listeners.delete(fn);
};
const snapshot = () => `${version}|${boardOwner() ?? ''}`;

/** For whoever reads every dataset at once (the board's brief and its suggestions). Changes with the account too. */
export const datasetReader = {
  /** The tile's own dataset, else the one a tile of this kind falls back to: the same choice the tile makes. */
  forTile: (kind: DatasetKind, id?: string): Dataset | null => {
    const own = id ? getDataset(id) : null;
    return own?.kind === kind ? own : defaultDataset(kind);
  },
  ready: (): boolean => loaded,
  subscribe,
  version: snapshot
};

/** Which kinds that stay on this device have rows here. Changes only when that does. */
export const useStayingRows = (): string => useSyncExternalStore(subscribe, () => [...STAYS_HERE].filter(staysHereWithRows).join(), () => '');

export const useDataset = <K extends DatasetKind>(kind: K, id?: string, hasRows?: boolean): { status: DatasetStatus; dataset: DatasetOf<K> | null; unsaved: boolean; waiting: Dataset[]; elsewhere: boolean } => {
  const key = useSyncExternalStore(subscribe, snapshot, () => 'server');
  return useMemo(() => {
    const own = id ? getDataset(id) : null;
    const dataset = (own?.kind === kind ? (own as DatasetOf<K>) : null) ?? defaultDataset(kind);
    return { status: loaded ? 'ready' : 'loading', dataset, unsaved, waiting: dataset ? [] : signedOutDatasets(kind), elsewhere: !dataset && isElsewhere(kind, hasRows) };
    // The key stands for everything the store holds and whose it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, id, kind, hasRows]);
};
export const useDatasets = <K extends DatasetKind>(kind: K): DatasetOf<K>[] => {
  const key = useSyncExternalStore(subscribe, snapshot, () => 'server');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => listDatasets(kind), [key, kind]);
};
/** Change the dataset a tile shows, making it first when there is none yet. */
export const useDatasetEdit = <K extends DatasetKind>(kind: K, dataset: DatasetOf<K> | null) => {
  const id = dataset?.id;
  const owner = boardOwner();
  return useCallback((change: (data: DatasetShapes[K]) => DatasetShapes[K], label: string, title?: string): DatasetChange | null => {
    const shown = id ? records.get(id) : undefined;
    // What was typed before the account changed is still saved for whoever typed it.
    const own = shown && !isGone(shown) && (shown.ownerUserId ?? null) === owner ? shown : null;
    return patch<K>(own ?? make(kind, owner), change, label, title ? { title } : {});
  }, [kind, id, owner]);
};

// ----------------------------------------------------------------- sync ------

const toDoc = (r: Kept): SpaceDoc => {
  if (isGone(r)) return { id: r.id, kind: r.kind, rev: r.rev, updatedAt: r.updatedAt, deleted: true, data: null };
  const { ownerUserId: _owner, ...data } = r;
  return { id: r.id, kind: r.kind, rev: r.rev, updatedAt: r.updatedAt, data };
};
const fromDoc = (doc: SpaceDoc, owner: string): Kept | null => {
  if (doc.deleted) return { id: doc.id, kind: doc.kind as DatasetKind, deleted: true, rev: doc.rev, updatedAt: doc.updatedAt, ownerUserId: owner };
  const d = safeDataset(doc.data);
  return d && d.id === doc.id && d.kind === doc.kind ? { ...d, rev: doc.rev, updatedAt: doc.updatedAt, ownerUserId: owner } : null;
};

export const datasetSpace: SpaceStore = {
  owns: (kind) => DATASET_KINDS.includes(kind as DatasetKind) && !STAYS_HERE.has(kind as DatasetKind),
  list: async (owner) => {
    await loadDatasets();
    return [...records.values()].filter((r) => r.ownerUserId === owner && !STAYS_HERE.has(r.kind)).map(toDoc);
  },
  apply: async (owner, doc) => {
    await loadDatasets();
    const was = records.get(doc.id);
    // Another account's data under the same id is never replaced.
    if (was && was.ownerUserId !== owner) return;
    const r = fromDoc(doc, owner);
    if (!r) return;
    records.set(r.id, r);
    await save(r.id);
    announce(r.id);
  },
  merge: (local, remote) => {
    if (local.deleted || remote.deleted) return { keep: local.updatedAt >= remote.updatedAt ? local : remote };
    const a = safeDataset(local.data);
    const b = safeDataset(remote.data);
    if (!a || !b) return { keep: a ? local : remote };
    const data = mergeDatasets({ ...a, updatedAt: local.updatedAt }, { ...b, updatedAt: remote.updatedAt });
    return { keep: { id: local.id, kind: local.kind, rev: Math.max(local.rev, remote.rev), updatedAt: data.updatedAt, data } };
  },
  subscribe: (onChange) => {
    const fn = (id: string) => {
      const r = id ? records.get(id) : undefined;
      if (r?.ownerUserId && !STAYS_HERE.has(r.kind)) onChange(id);
    };
    listeners.add(fn);
    return () => void listeners.delete(fn);
  }
};
registerSpaceStore(datasetSpace);

/** Tests only: start again with this storage. */
export const resetDatasetsForTests = (s: DatasetStorage = memoryStorage()): void => {
  records.clear();
  history.length = 0;
  queue.clear();
  storage = s;
  loading = null;
  loaded = false;
  unsaved = false;
  version++;
};
