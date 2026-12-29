// The account's side of the wire for tests, in memory: revisions, conflicts and tombstones exactly as
// server/src/routes/spaceDocs.ts answers. Stands in for services/apiClient.
export interface Stored { id: string; kind: string; rev: number; updatedAt: string; deleted?: boolean; data: unknown }

const fresh = () => ({
  docs: new Map<string, Map<string, Stored>>(),
  calls: [] as string[],
  disabled: false,
  fail: null as { status: number } | null,
  during: null as null | ((call: string) => void),
  /** Every answer waits for this: a server that is still waking up. */
  gate: null as null | Promise<void>,
  clock: 0
});
export const cloud = fresh();
export const resetCloud = (): void => void Object.assign(cloud, fresh());
export const storedFor = (who: string): Stored[] => [...(cloud.docs.get(who) ?? new Map<string, Stored>()).values()];

export class ApiError extends Error {
  constructor(message: string, public status: number, public details?: unknown) {
    super(message);
  }
}

interface As { expectedAccountId?: string }
const mine = (o?: As): Map<string, Stored> => {
  const who = o?.expectedAccountId ?? 'nobody';
  if (!cloud.docs.has(who)) cloud.docs.set(who, new Map());
  return cloud.docs.get(who)!;
};
const answer = async <T,>(call: string, fn: () => T): Promise<T | { ok: false; reason: string }> => {
  cloud.calls.push(call);
  await Promise.resolve();
  if (cloud.gate) await cloud.gate;
  cloud.during?.(call);
  if (cloud.fail) throw new ApiError('no', cloud.fail.status);
  if (cloud.disabled) return { ok: false, reason: 'storage_disabled' };
  return JSON.parse(JSON.stringify(fn())) as T;
};
const stamp = () => new Date(Date.UTC(2026, 11, 1) + (cloud.clock += 1000)).toISOString();
const idIn = (path: string) => decodeURIComponent(path.split('/').pop()!.split('?')[0]);
const conflict = (current?: Stored) => new ApiError('conflict', 409, { current: current ?? null, rev: current?.rev ?? 0 });

export const get = (_path: string, o?: As) => answer('list', () => ({ ok: true, docs: [...mine(o).values()].reverse().map(({ data: _data, ...head }) => head) }));
export const post = (_path: string, body: { ids: string[] }, o?: As) => answer(`read ${body.ids.length}`, () => ({ ok: true, docs: body.ids.map((x) => mine(o).get(x)).filter(Boolean) }));
export const put = (path: string, body: { kind: string; baseRev: number; data: unknown }, o?: As) =>
  answer(`save ${idIn(path)} ${body.baseRev}`, () => {
    const id = idIn(path);
    const now = mine(o).get(id);
    if ((now?.rev ?? 0) !== body.baseRev) throw conflict(now);
    mine(o).set(id, { id, kind: body.kind, rev: body.baseRev + 1, updatedAt: stamp(), data: body.data });
    return { ok: true, rev: body.baseRev + 1 };
  });
export const del = (path: string, o?: As) =>
  answer(`remove ${idIn(path)}`, () => {
    const now = mine(o).get(idIn(path));
    const rev = Number(path.split('rev=')[1]);
    if (!now || now.rev !== rev) throw conflict(now);
    mine(o).set(now.id, { ...now, rev: rev + 1, updatedAt: stamp(), deleted: true, data: null });
    return { ok: true, rev: rev + 1 };
  });
