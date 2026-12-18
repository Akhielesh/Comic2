// useModelStatus (reliability.md § Outages): what the banner, the outage card and the health dots read.
//
// Network rules (the container must stay sleepable; CLAUDE.md "nothing calls /api/* on a timer"):
//   - one request when a component starts watching (shared by every component through statusStore);
//   - never a timer. While a watched model is unsteady or paused, it is read again once per return: the resume
//     coordinator (services/resume.ts) hears the page come back once (visible again, focus after a real absence, the
//     network back, a restored page) and runs this in its `later` lane, after the studio's own catch-up read. No second
//     return listener;
//   - Check now (`refresh()`): one read on the person's tap;
//   - `poll: false` (side data such as switch candidates): read once, never again on a return.
//
// "Wait and retry" is not here: the wait lives on the outage card and the server tries it on the next request for the
// comic (dr-resume; server/src/comic/outageWait.ts).

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { HealthState, ModelHealth } from '../../../shared/comic/modelHealth';
import { onReturn } from '../../../services/resume';
import { STATUS_FRESH_MS, incidentSince, isTrouble, loadStatus, readStatus, statusError, statusVersion, subscribeStatus } from './statusStore';

const RANK: Record<HealthState, number> = { ok: 0, unknown: 1, degraded: 2, down: 3 };

/** The model answers again: only `ok` (unsteady may be a half-open probe; unknown is no data, never "back"). */
export const isBack = (state: HealthState | undefined): boolean => state === 'ok';

export interface ModelStatusView {
  /** Latest answer per watched id (undefined until the first answer, or for an id the server doesn't know). */
  byId: Record<string, ModelHealth | undefined>;
  /** When this page received each answer. */
  receivedAt: Record<string, number | undefined>;
  /** The earliest evidence of each id's current incident (statusStore.incidentSince; shown as "Seen since"). */
  since: Record<string, number | undefined>;
  /** The watched model in the worst state (down before degraded), when any is in trouble. */
  worst?: ModelHealth;
  /** No answer yet for at least one watched id. */
  loading: boolean;
  /** The last request failed (old answers stay). */
  error: string | null;
  /** A Check now is reading. */
  checking: boolean;
  /** Check now: one fresh read of the watched ids (resolves when it lands; never rejects). */
  refresh(): Promise<void>;
}

/**
 * Check now, the one behaviour of the outage card's button and the banner's: one fresh status read and, when this card's
 * "Wait and retry" is armed and the fresh status no longer reads as trouble, one comic read too. That read is a natural
 * request for the comic, so the server tries the wait at once; without it a recovered model would only hide the notice.
 */
export async function checkNow(
  status: Pick<ModelStatusView, 'refresh'>,
  card: { modelId: string; wait?: { state: string } } | undefined,
  readComic: () => Promise<unknown>
): Promise<void> {
  await status.refresh();
  if (card?.wait?.state === 'waiting' && !isTrouble(readStatus(card.modelId)?.health.state)) await readComic();
}

const sortedIds = (modelIds: readonly (string | null | undefined)[]): string[] =>
  [...new Set(modelIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))].sort();

export interface ModelStatusOptions {
  /** false: no request at all (default true). */
  enabled?: boolean;
  /** false: read once, never again on a return (side data such as switch candidates). Default true. */
  poll?: boolean;
}

export function useModelStatus(modelIds: readonly (string | null | undefined)[], opts: ModelStatusOptions = {}): ModelStatusView {
  const key = sortedIds(modelIds).join(',');
  const ids = useMemo(() => (key ? key.split(',') : []), [key]);
  useSyncExternalStore(subscribeStatus, statusVersion, statusVersion);
  const enabled = opts.enabled !== false && ids.length > 0;
  const rereads = enabled && opts.poll !== false;
  const [checking, setChecking] = useState(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    []
  );

  // The first read: one request (shared), nothing more while everything is fine.
  useEffect(() => {
    if (enabled) void loadStatus(ids);
  }, [enabled, ids]);

  // Coming back: one read while a watched model is in trouble (the coordinator hears the return once, however many
  // events the browser sends). A model that is fine is not asked about again.
  const idsRef = useRef(ids);
  idsRef.current = ids;
  useEffect(() => {
    if (!rereads) return undefined;
    return onReturn(() => {
      const watched = idsRef.current;
      if (!watched.some((id) => isTrouble(readStatus(id)?.health.state))) return undefined;
      return loadStatus(watched, { maxAgeMs: STATUS_FRESH_MS });
    });
  }, [rereads]);

  const refresh = useCallback(async (): Promise<void> => {
    if (!enabled) return;
    setChecking(true);
    try {
      await loadStatus(ids, { maxAgeMs: 0 });
    } finally {
      if (mounted.current) setChecking(false);
    }
  }, [enabled, ids]);

  const byId: Record<string, ModelHealth | undefined> = {};
  const receivedAt: Record<string, number | undefined> = {};
  const since: Record<string, number | undefined> = {};
  let worst: ModelHealth | undefined;
  let loading = false;
  for (const id of ids) {
    const entry = readStatus(id);
    byId[id] = entry?.health;
    receivedAt[id] = entry?.receivedAt;
    since[id] = incidentSince(id);
    if (!entry) loading = true;
    const h = entry?.health;
    if (h && isTrouble(h.state) && (!worst || RANK[h.state] > RANK[worst.state])) worst = h;
  }

  return {
    byId,
    receivedAt,
    since,
    ...(worst ? { worst } : {}),
    loading: enabled && loading,
    error: statusError(),
    checking,
    refresh
  };
}
