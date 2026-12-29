// What every dataset shares: rows with ids. Stamping what changed, taking one change back without losing later
// ones, and merging two devices' copies. Pure; works on any of the shapes in types.ts.
import type { Dataset } from './types.js';

type Json = unknown;
type Obj = Record<string, Json>;
interface AnyRow { id: string; updatedAt?: string; [k: string]: Json }

const isObj = (v: Json): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
/** A list of rows (an empty list counts: it may be about to hold some). */
const isRows = (v: Json): v is AnyRow[] => Array.isArray(v) && v.every((r) => isObj(r) && typeof r.id === 'string');
const isRow = (v: Obj): v is AnyRow => typeof v.id === 'string';

export const sameValue = (a: Json, b: Json): boolean => {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameValue(x, b[i]));
  if (isObj(a) && isObj(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) if (!sameValue(a[k], b[k])) return false;
    return true;
  }
  return false;
};
const sameRow = (a: AnyRow, b: AnyRow) => sameValue({ ...a, updatedAt: null }, { ...b, updatedAt: null });

/** The next data with updatedAt set on every row that differs from before. Unchanged rows keep their identity. */
export const stampRows = <T>(before: T, after: T, now: string): T => {
  const walk = (prev: Json, next: Json): Json => {
    if (Object.is(prev, next)) return next;
    if (isRows(next) && next.length) {
      const old = new Map((isRows(prev) ? prev : []).map((r) => [r.id, r]));
      return next.map((r) => {
        const was = old.get(r.id);
        if (was && (Object.is(was, r) || sameRow(was, r))) return was;
        const inner: Obj = {};
        for (const [k, v] of Object.entries(r)) inner[k] = isRows(v) && (v as AnyRow[]).length ? walk(was?.[k], v) : v;
        return { ...inner, id: r.id, updatedAt: now };
      });
    }
    if (isObj(next)) return Object.fromEntries(Object.entries(next).map(([k, v]) => [k, walk(isObj(prev) ? prev[k] : undefined, v)]));
    return next;
  };
  return walk(before, after) as T;
};

/** Every row id in the data, nested rows included. */
export const rowIds = (data: Json, into = new Set<string>()): Set<string> => {
  if (Array.isArray(data)) for (const v of data) rowIds(v, into);
  else if (isObj(data)) {
    if (isRow(data)) into.add(data.id);
    for (const v of Object.values(data)) if (v && typeof v === 'object') rowIds(v, into);
  }
  return into;
};

/** `current` with the change from `before` to `after` taken back. Rows and fields touched since stay as they are. */
export const takeBack = <T>(before: T, after: T, current: T): T => {
  const walk = (b: Json, a: Json, c: Json): Json => {
    if (sameValue(b, a)) return c;
    if (isRows(b) && isRows(a) && isRows(c)) {
      const was = new Map(b.map((r) => [r.id, r]));
      const became = new Map(a.map((r) => [r.id, r]));
      const out: AnyRow[] = [];
      for (const row of c) {
        const old = was.get(row.id);
        const mid = became.get(row.id);
        if (!old && mid) continue; // the change added it
        out.push(old && mid ? (walk(old, mid, row) as AnyRow) : row);
      }
      const have = new Set(out.map((r) => r.id));
      b.forEach((r, i) => {
        if (!became.has(r.id) && !have.has(r.id)) out.splice(Math.min(i, out.length), 0, r);
      });
      // A reorder has the same rows in another order: put them back in the old one.
      if (b.length === a.length && b.every((r) => became.has(r.id)) && b.some((r, i) => a[i].id !== r.id)) {
        const order = new Map(b.map((r, i) => [r.id, i]));
        out.sort((x, y) => (order.get(x.id) ?? 1e9) - (order.get(y.id) ?? 1e9));
      }
      return out;
    }
    if (isObj(b) && isObj(a) && isObj(c)) {
      const out: Obj = { ...c };
      for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
        if (k === 'updatedAt' || sameValue(b[k], a[k])) continue;
        const v = walk(b[k], a[k], c[k]);
        if (v === undefined) delete out[k];
        else out[k] = v;
      }
      return out;
    }
    return b;
  };
  return walk(before, after, current) as T;
};

/** The parts of two versions that differ, small enough to keep beside an undo. Rows and fields that are the same are left out. */
export const changedParts = <T>(before: T, after: T): { before: Partial<T>; after: Partial<T> } => {
  const walk = (b: Json, a: Json): [Json, Json] => {
    if (isRows(b) && isRows(a)) {
      const was = new Map(b.map((r) => [r.id, r]));
      const is = new Set(a.map((r) => r.id));
      const out: [AnyRow[], AnyRow[]] = [b.filter((r) => !is.has(r.id)), []];
      for (const row of a) {
        const old = was.get(row.id);
        if (old && sameRow(old, row)) continue;
        const [x, y] = old ? walk(old, row) : [null, row];
        if (x) out[0].push(x as AnyRow);
        out[1].push(y as AnyRow);
      }
      return out;
    }
    if (isObj(b) && isObj(a)) {
      const x: Obj = 'id' in b ? { id: b.id } : {};
      const y: Obj = 'id' in a ? { id: a.id } : {};
      for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) if (k !== 'updatedAt' && !sameValue(b[k], a[k])) [x[k], y[k]] = walk(b[k], a[k]);
      return [x, y];
    }
    return [b, a];
  };
  const [b, a] = walk(before, after);
  return { before: b as Partial<T>, after: a as Partial<T> };
};

/** `takeBack` for a change made a while ago: what the person has changed since stays as it is, and `kept` says so. */
export const takeBackUntouched = <T>(before: Partial<T>, after: Partial<T>, current: T): { data: T; kept: boolean } => {
  let kept = false;
  // The `before` that leaves alone whatever differs from `after` by now.
  const spare = (b: Json, a: Json, c: Json): Json => {
    if (isRows(b) && isRows(a) && isRows(c)) {
      const was = new Map(b.map((r) => [r.id, r]));
      const now = new Map(c.map((r) => [r.id, r]));
      const extra: AnyRow[] = [];
      const same = new Map<string, AnyRow>();
      for (const mid of a) {
        const cur = now.get(mid.id);
        const old = was.get(mid.id);
        if (!cur) continue;
        if (old) same.set(mid.id, spare(old, mid, cur) as AnyRow);
        else if (!sameRow(mid, cur)) {
          kept = true;
          // Rows inside it that the change added still go.
          const bare = Object.fromEntries(Object.entries(mid).map(([k, v]) => [k, isRows(v) ? [] : v])) as AnyRow;
          extra.push(spare(bare, mid, cur) as AnyRow);
        }
      }
      const is = new Set(a.map((r) => r.id));
      // What the change replaced does not come back beside a row that stays.
      return [...b.filter((r) => !extra.length || is.has(r.id)).map((r) => same.get(r.id) ?? r), ...extra];
    }
    if (isObj(b) && isObj(a) && isObj(c)) {
      const out: Obj = { ...b };
      for (const k of Object.keys(a)) if (k !== 'updatedAt' && !sameValue(b[k], a[k])) out[k] = spare(b[k], a[k], c[k]);
      return out;
    }
    if (sameValue(a, c)) return b;
    kept = true;
    return a;
  };
  const from = spare(before, after, current);
  return { data: takeBack(from, after as Json, current as Json) as T, kept };
};

const KEEP_REMOVED = 1000;
/** The record of removed rows after a change: newly gone rows in, rows that came back out. */
export const removedAfter = (removed: Record<string, string> | undefined, before: Json, after: Json, now: string): Record<string, string> | undefined => {
  const was = rowIds(before);
  const is = rowIds(after);
  const next: Record<string, string> = {};
  for (const [id, at] of Object.entries(removed ?? {})) if (!is.has(id)) next[id] = at;
  for (const id of was) if (!is.has(id)) next[id] = now;
  const all = Object.entries(next);
  if (!all.length) return undefined;
  return all.length <= KEEP_REMOVED ? next : Object.fromEntries(all.sort((a, b) => b[1].localeCompare(a[1])).slice(0, KEEP_REMOVED));
};

const at = (r: { updatedAt?: string }) => r.updatedAt ?? '';

/** Two copies of one dataset, joined row by row: the newer edit of each row wins, and a removed row stays removed. */
export const mergeData = <T>(mine: T, theirs: T, o: { mineNewer: boolean; removed: Record<string, string> }): T => {
  const walk = (m: Json, t: Json): Json => {
    if (sameValue(m, t)) return m;
    if (isRows(m) && isRows(t)) {
      const [first, second] = o.mineNewer ? [m, t] : [t, m];
      const other = new Map(second.map((r) => [r.id, r]));
      const join = (a: AnyRow, b: AnyRow | undefined): AnyRow => {
        if (!b) return a;
        const [newer, older] = at(a) >= at(b) ? [a, b] : [b, a];
        // Rows inside a row (a deck's cards) merge on their own times.
        const out: AnyRow = { ...newer };
        for (const [k, v] of Object.entries(newer)) if (isRows(v) && isRows(older[k])) out[k] = walk(a[k], b[k]);
        return out;
      };
      const seen = new Set(first.map((r) => r.id));
      return [...first.map((r) => join(r, other.get(r.id))), ...second.filter((r) => !seen.has(r.id))].filter((r) => !(o.removed[r.id] && o.removed[r.id] >= at(r)));
    }
    if (isObj(m) && isObj(t) && !isRow(m)) return Object.fromEntries([...new Set([...Object.keys(m), ...Object.keys(t)])].map((k) => [k, k in m && k in t ? walk(m[k], t[k]) : k in m ? m[k] : t[k]]));
    return o.mineNewer ? m : t;
  };
  return walk(mine, theirs) as T;
};

export const mergeDatasets = <D extends Dataset>(mine: D, theirs: D): D => {
  const removed: Record<string, string> = { ...(mine.removed ?? {}) };
  for (const [id, when] of Object.entries(theirs.removed ?? {})) if (!removed[id] || removed[id] < when) removed[id] = when;
  const mineNewer = mine.updatedAt >= theirs.updatedAt;
  const data = mergeData(mine.data, theirs.data, { mineNewer, removed });
  const alive = rowIds(data);
  const gone = Object.fromEntries(Object.entries(removed).filter(([id]) => !alive.has(id)));
  const newer = mineNewer ? mine : theirs;
  const { removed: _drop, ...rest } = newer;
  return { ...rest, data, rev: Math.max(mine.rev, theirs.rev), updatedAt: newer.updatedAt, ...(Object.keys(gone).length ? { removed: gone } : {}) } as D;
};
